import type { GitHubAuth } from '../types/auth';
import { OAuthError, refreshOAuth } from './oauth';
import { githubAuth } from './auth-storage';
import { sendMessage } from './messages';

const AUTH_LOCK = 'github-auth';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

// Returns the saved credentials, refreshed first if they are about to expire. Only the background may call
// this: the popup can close mid-request, which would lose the new tokens after GitHub revoked the old ones.
export async function currentGitHubAuth(): Promise<GitHubAuth | null> {
  const saved = await githubAuth.getValue();
  if (!saved || !refreshTokenDue(saved)) return saved;

  // A refresh token works once, so concurrent uploads must not both use it.
  return navigator.locks.request(AUTH_LOCK, async () => {
    const auth = await githubAuth.getValue();
    const refreshToken = auth && refreshTokenDue(auth);
    if (!refreshToken) return auth;
    try {
      const refreshed = await refreshOAuth(refreshToken, auth.type === 'oauth' ? auth.login : null);
      await githubAuth.setValue(refreshed);
      return refreshed;
    } catch (error: unknown) {
      if (error instanceof OAuthError && error.code === 'bad_refresh_token') {
        throw new Error('Your GitHub sign-in expired. Sign in again in settings.');
      }
      throw error;
    }
  });
}

// The popup's way to get the saved credentials: the background refreshes them first if needed.
export async function requestGitHubAuth(): Promise<GitHubAuth | null> {
  await sendMessage({ type: 'refresh-github-auth' });
  return githubAuth.getValue();
}

// Takes the lock so a refresh in flight cannot overwrite the new credentials.
export async function saveGitHubAuth(auth: GitHubAuth | null): Promise<void> {
  await navigator.locks.request(AUTH_LOCK, () => githubAuth.setValue(auth));
}

function refreshTokenDue(auth: GitHubAuth): string | null {
  if (auth.type !== 'oauth' || !auth.expiresAt) return null;
  return auth.expiresAt - REFRESH_MARGIN_MS <= Date.now() ? auth.refreshToken : null;
}
