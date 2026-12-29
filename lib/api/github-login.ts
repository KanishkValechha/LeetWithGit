import { browser } from 'wxt/browser';
import type { GitHubLogin, PendingLogin } from '../types/auth';
import { errorMessage } from '../utils/helpers';
import { fetchViewer } from './github';
import { exchangeDeviceCode, OAuthError, requestDeviceCode } from './oauth';
import { githubLogin } from './auth-storage';

export const GITHUB_LOGIN_ALARM = 'poll-github-login';
// GitHub asks clients to add this to the polling interval after a slow_down response.
const SLOW_DOWN_MS = 5000;

let polling = false;

// Runs in the background: the popup closes as soon as the user switches to GitHub to enter the code.
export async function startGitHubLogin(): Promise<void> {
  await githubLogin.setValue({ status: 'starting' });
  const login = await requestDeviceCode().catch((error: unknown) => failed(errorMessage(error)));
  // The user may have cancelled in the meantime.
  if ((await githubLogin.getValue())?.status !== 'starting') return;
  await githubLogin.setValue(login);
  // Resumes polling if the browser suspends the background script.
  if (login.status === 'pending') await browser.alarms.create(GITHUB_LOGIN_ALARM, { periodInMinutes: 0.5 });
}

// Polls until the sign-in ends and returns whether this run saw it approved.
export async function pollGitHubLogin(): Promise<boolean> {
  if (polling) return false;
  polling = true;
  try {
    let authorized = false;
    for (;;) {
      const login = await githubLogin.getValue();
      if (login?.status !== 'pending') return authorized;

      const wait = login.nextPollAt - Date.now();
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        // Read again, in case the sign-in was cancelled or restarted while waiting.
        if (!(await isCurrent(login))) continue;
      }
      const next = await pollOnce(login);
      if (!(await isCurrent(login))) continue;
      await githubLogin.setValue(next);
      authorized = next.status === 'authorized';
    }
  } finally {
    polling = false;
  }
}

export async function stopLoginAlarmWhenDone(): Promise<void> {
  if ((await githubLogin.getValue())?.status !== 'pending') await browser.alarms.clear(GITHUB_LOGIN_ALARM);
}

async function isCurrent(login: PendingLogin): Promise<boolean> {
  const current = await githubLogin.getValue();
  return current?.status === 'pending' && current.deviceCode === login.deviceCode;
}

async function pollOnce(login: PendingLogin): Promise<GitHubLogin> {
  if (Date.now() >= login.expiresAt) return failed('The code expired. Sign in again to get a new one.');
  let { intervalMs } = login;
  try {
    const auth = await exchangeDeviceCode(login.deviceCode);
    const viewer = await fetchViewer(auth.token).catch(() => null);
    return { status: 'authorized', auth: { ...auth, login: viewer?.login ?? null } };
  } catch (error: unknown) {
    // Anything but an answer from GitHub, such as being offline, is worth another try until the code expires.
    if (error instanceof OAuthError && error.code !== 'authorization_pending') {
      if (error.code === 'expired_token') return failed('The code expired. Sign in again to get a new one.');
      if (error.code === 'access_denied') return failed('The sign-in was cancelled on GitHub.');
      if (error.code !== 'slow_down') return failed(error.message);
      intervalMs = Math.max(intervalMs + SLOW_DOWN_MS, error.intervalMs);
    }
    return { ...login, intervalMs, nextPollAt: Date.now() + intervalMs };
  }
}

function failed(message: string): GitHubLogin {
  return { status: 'failed', message };
}
