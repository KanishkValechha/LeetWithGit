import { GITHUB_CLIENT_ID } from '../constants';
import { deviceCodeSchema, oauthErrorSchema, tokenResponseSchema } from '../schemas/auth';
import type { OAuthAuth, PendingLogin } from '../types/auth';

// Lets the extension commit to private repositories as well as public ones.
const SCOPE = 'repo';
const REQUEST_TIMEOUT_MS = 10_000;
// Giving up on a refresh that GitHub completed would sign the user out, so wait almost as long as the
// background script may stay alive for a response.
const REFRESH_TIMEOUT_MS = 25_000;

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly intervalMs = 0,
  ) {
    super(message);
  }
}

// Uses GitHub's device flow: unlike the redirect flow, it needs no client secret, which an extension cannot hide.
export async function requestDeviceCode(): Promise<PendingLogin> {
  const code = deviceCodeSchema.parse(await oauthRequest('device/code', { scope: SCOPE }));
  const intervalMs = code.interval * 1000;
  return {
    status: 'pending',
    deviceCode: code.device_code,
    userCode: code.user_code,
    verificationUrl: code.verification_uri,
    expiresAt: Date.now() + code.expires_in * 1000,
    intervalMs,
    nextPollAt: Date.now() + intervalMs,
  };
}

// Throws an OAuthError with code `authorization_pending` until the user approves the sign-in.
export async function exchangeDeviceCode(deviceCode: string): Promise<OAuthAuth> {
  return requestToken({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: deviceCode }, null);
}

export async function refreshOAuth(refreshToken: string, login: string | null): Promise<OAuthAuth> {
  return requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken }, login, REFRESH_TIMEOUT_MS);
}

async function requestToken(
  body: Record<string, string>,
  login: string | null,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<OAuthAuth> {
  const response = tokenResponseSchema.parse(await oauthRequest('oauth/access_token', body, timeoutMs));
  return {
    type: 'oauth',
    token: response.access_token,
    refreshToken: response.refresh_token ?? null,
    expiresAt: response.expires_in ? Date.now() + response.expires_in * 1000 : null,
    login,
  };
}

async function oauthRequest(path: string, body: Record<string, string>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  const response = await fetch(`https://github.com/login/${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, ...body }),
    credentials: 'omit',
    signal: AbortSignal.timeout(timeoutMs),
  });
  // An outage or rate limit says nothing about the sign-in itself, whatever its body contains.
  if (response.status >= 500 || response.status === 429) throw new Error(`GitHub sign-in returned HTTP ${response.status}.`);
  const data: unknown = await response.json().catch(() => null);
  // GitHub reports most failures with HTTP 200 and an error code.
  const failure = oauthErrorSchema.safeParse(data);
  if (failure.success) {
    const { error, error_description: description, interval = 0 } = failure.data;
    throw new OAuthError(error, description ?? `GitHub sign-in failed: ${error}.`, interval * 1000);
  }
  if (!response.ok) throw new Error(`GitHub sign-in returned HTTP ${response.status}.`);
  return data;
}
