import { z } from 'zod';
import { errorResponseSchema, fileSchema, repositorySchema, uploadResponseSchema, viewerSchema } from '../schemas/github';
import type { RepositoryPage, Viewer } from '../types/github';
import type { Submission } from '../types/submission';
import { toBase64 } from '../utils/helpers';
import { buildFileContent, buildFileName } from '../utils/solution-file';

const REPOSITORIES_PER_PAGE = 100;
const READ_TIMEOUT_MS = 15_000;

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function githubRequest(
  token: string,
  path: string,
  { method = 'GET', body }: { method?: 'GET' | 'PUT' | 'DELETE'; body?: object } = {},
): Promise<unknown> {
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : null,
    // Writes are left to finish: GitHub may have applied one whose response is late.
    signal: method === 'GET' ? AbortSignal.timeout(READ_TIMEOUT_MS) : null,
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new GitHubError(response.status, describeFailure(response.status, data));
  return data;
}

function describeFailure(status: number, data: unknown): string {
  const parsed = errorResponseSchema.safeParse(data);
  const message = parsed.success ? parsed.data.message : `GitHub returned HTTP ${status}.`;
  if (status === 401) return 'GitHub rejected the credentials. Sign in again or replace the token in settings.';
  // Rate limits and organization policies also answer 403, and their messages already explain themselves.
  if (status === 403 && !/rate limit|OAuth App|SAML/i.test(message)) {
    return 'GitHub denied the request. LeetWithGit needs write access to the repository contents.';
  }
  if (status === 404) return 'Repository or branch was not found, or LeetWithGit cannot access it.';
  return message;
}

export async function fetchViewer(token: string): Promise<Viewer> {
  return viewerSchema.parse(await githubRequest(token, '/user'));
}

// Recently pushed first, so the repository someone wants is usually on the first page.
// A fine-grained token only lists the repositories it was granted.
export async function listWritableRepositories(token: string, page = 1): Promise<RepositoryPage> {
  const batch = z
    .array(repositorySchema)
    .parse(await githubRequest(token, `/user/repos?per_page=${REPOSITORIES_PER_PAGE}&sort=pushed&page=${page}`));
  return {
    repositories: batch.filter((repository) => repository.permissions?.push !== false),
    next: batch.length === REPOSITORIES_PER_PAGE ? page + 1 : null,
  };
}

export async function verifyRepository(token: string, repo: string, branch: string): Promise<void> {
  const repository = repositorySchema.parse(await githubRequest(token, `/repos/${repo}`));
  await githubRequest(token, `/repos/${repo}/branches/${encodeURIComponent(branch)}`);
  if (repository.permissions?.push === false) {
    throw new Error('LeetWithGit can read this repository but cannot write to it.');
  }
}

// Saves the solution under leetcode/ and returns the file's URL on GitHub.
export async function uploadSolution(token: string, repo: string, branch: string, payload: Submission): Promise<string> {
  const fileName = buildFileName(payload);
  const path = `/repos/${repo}/contents/leetcode/${encodeURIComponent(fileName)}`;
  const upload = {
    message: `Add LeetCode solution: ${fileName}`,
    content: toBase64(buildFileContent(payload)),
    branch,
  };

  const put = async () => {
    const response = uploadResponseSchema.safeParse(await githubRequest(token, path, { method: 'PUT', body: upload }));
    return response.success
      ? response.data.content.html_url
      : `https://github.com/${repo}/blob/${branch}/leetcode/${encodeURIComponent(fileName)}`;
  };

  try {
    return await put();
  } catch (error: unknown) {
    // GitHub answers 422 when the file already exists. It is deleted and re-created; see README.
    if (!(error instanceof GitHubError && error.status === 422)) throw error;

    const { sha } = fileSchema.parse(await githubRequest(token, path));
    await githubRequest(token, path, {
      method: 'DELETE',
      body: { message: `Delete existing LeetCode solution: ${fileName}`, sha, branch },
    });
    return put();
  }
}
