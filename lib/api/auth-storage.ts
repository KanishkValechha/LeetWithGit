import { storage } from 'wxt/utils/storage';
import type { GitHubAuth, GitHubLogin } from '../types/auth';

// Separate from storage.ts because content scripts import that module, and they cannot read session storage.

// Versions before 1.8 stored a personal access token here as a plain string.
export const githubAuth = storage.defineItem<GitHubAuth | null>('local:githubToken', {
  fallback: null,
  version: 2,
  migrations: {
    2: (saved: string | GitHubAuth): GitHubAuth => (typeof saved === 'string' ? { type: 'token', token: saved } : saved),
  },
});
// Session storage keeps an unfinished sign-in only until the browser closes.
export const githubLogin = storage.defineItem<GitHubLogin | null>('session:githubLogin', { fallback: null });

// Versions before 1.6 stored the token in sync storage.
const legacySyncedToken = storage.defineItem<string>('sync:githubToken');

export async function migrateLegacyToken(): Promise<void> {
  const legacyToken = await legacySyncedToken.getValue();
  if (!legacyToken) return;
  if (!(await githubAuth.getValue())) await githubAuth.setValue({ type: 'token', token: legacyToken });
  await legacySyncedToken.removeValue();
}
