import type { GitHubAuth, GitHubLogin } from '../types/auth';
import { githubAuth, githubLogin } from './auth-storage';
import { sendMessage } from './messages';
import { OAuthError, refreshOAuth } from './oauth';
import { branchName, repoName } from './storage';

// Everything that changes or refreshes the connection takes this lock, in the popup and the background,
// so the account, repository and branch always belong together.
const CONNECTION_LOCK = 'github-connection';
const LOGIN_LOCK = 'github-login';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export interface Connection {
  auth: GitHubAuth | null;
  repo: string;
  branch: string;
}

// Returns what uploads need, with the credentials refreshed if they are about to expire. Only the background
// may call this: the popup can close mid-request, which would lose the new tokens after GitHub revoked the old.
export async function loadConnection(): Promise<Connection> {
  return navigator.locks.request(CONNECTION_LOCK, async () => {
    const [auth, repo, branch] = await Promise.all([githubAuth.getValue(), repoName.getValue(), branchName.getValue()]);
    return { auth: auth && (await refreshIfDue(auth)), repo, branch };
  });
}

// The popup's way to get the saved credentials: the background refreshes them first if needed.
export async function requestGitHubAuth(): Promise<GitHubAuth | null> {
  await sendMessage({ type: 'refresh-github-auth' });
  return githubAuth.getValue();
}

// Without `auth` the saved credentials are kept. `isWanted` is asked once it is this save's turn, which can
// take a while during a refresh. Returns whether the connection was saved.
export async function saveConnection(
  { auth, repo, branch }: Connection,
  isWanted: () => boolean = () => true,
): Promise<boolean> {
  return navigator.locks.request(CONNECTION_LOCK, async () => {
    if (!isWanted()) return false;
    await Promise.all([auth && githubAuth.setValue(auth), repoName.setValue(repo), branchName.setValue(branch)]);
    return true;
  });
}

// Runs in the background, so closing the popup cannot leave credentials behind.
export async function clearConnection(): Promise<void> {
  await navigator.locks.request(CONNECTION_LOCK, () =>
    Promise.all([githubAuth.removeValue(), repoName.setValue(''), setGitHubLogin(null)]),
  );
}

// Moves the sign-in to its next state, unless `isExpected` rejects the state it is in by then, for example
// because the user cancelled. Returns whether it moved.
export async function setGitHubLogin(
  next: GitHubLogin | null,
  isExpected: (current: GitHubLogin | null) => boolean = () => true,
): Promise<boolean> {
  return navigator.locks.request(LOGIN_LOCK, async () => {
    if (!isExpected(await githubLogin.getValue())) return false;
    await githubLogin.setValue(next);
    return true;
  });
}

async function refreshIfDue(auth: GitHubAuth): Promise<GitHubAuth> {
  if (auth.type !== 'oauth' || !auth.refreshToken || !auth.expiresAt) return auth;
  if (auth.expiresAt - REFRESH_MARGIN_MS > Date.now()) return auth;
  try {
    const refreshed = await refreshOAuth(auth.refreshToken, auth.login);
    await githubAuth.setValue(refreshed);
    return refreshed;
  } catch (error: unknown) {
    if (error instanceof OAuthError && error.code === 'bad_refresh_token') {
      throw new Error('Your GitHub sign-in expired. Sign in again in settings.');
    }
    throw error;
  }
}
