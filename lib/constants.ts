// Kept free of imports so the MAIN-world content scripts stay small.
export const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const PAGE_SUBMISSION_MESSAGE = 'leetwithgit:submission';
export const PAGE_PROFILE_MESSAGE = 'leetwithgit:profile';
// Client ID of the GitHub OAuth app behind "Sign in with GitHub". It is public, not a secret.
// If it is empty the popup offers only personal access tokens. See README.
export const GITHUB_CLIENT_ID: string = 'Ov23liwZU7lwiLnXl5Vp';
export const NEW_TOKEN_URL =
  'https://github.com/settings/personal-access-tokens/new?name=LeetWithGit&description=Saves%20accepted%20LeetCode%20solutions&contents=write';
