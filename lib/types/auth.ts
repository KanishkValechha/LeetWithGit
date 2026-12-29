export interface TokenAuth {
  type: 'token';
  token: string;
}

export interface OAuthAuth {
  type: 'oauth';
  token: string;
  // Null when GitHub issued a token that does not expire.
  refreshToken: string | null;
  expiresAt: number | null;
  // The GitHub username, or null when it could not be loaded.
  login: string | null;
}

// A personal access token the user pasted, or the result of signing in with GitHub.
export type GitHubAuth = TokenAuth | OAuthAuth;

export interface PendingLogin {
  status: 'pending';
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  expiresAt: number;
  intervalMs: number;
  nextPollAt: number;
}

// A sign-in in progress. An authorized one replaces the saved credentials only once the popup has
// checked that it can write to the repository.
export type GitHubLogin =
  | { status: 'starting' }
  | PendingLogin
  | { status: 'authorized'; auth: OAuthAuth }
  | { status: 'failed'; message: string };
