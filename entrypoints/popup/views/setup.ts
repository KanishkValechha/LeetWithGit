import { GITHUB_CLIENT_ID, NEW_TOKEN_URL, REPOSITORY_PATTERN } from '@/lib/constants';
import { saveGitHubAuth } from '@/lib/api/auth';
import { fetchViewer, GitHubError, listWritableRepositories, verifyRepository } from '@/lib/api/github';
import { sendMessage } from '@/lib/api/messages';
import { githubLogin } from '@/lib/api/auth-storage';
import { branchName, repoName } from '@/lib/api/storage';
import type { GitHubAuth } from '@/lib/types/auth';
import type { Viewer } from '@/lib/types/github';
import { errorMessage } from '@/lib/utils/helpers';
import { h } from '../dom';
import { icon } from '../icons';
import { cancelGitHubLogin, githubLoginPanel } from './github-login';
import { repositoryPicker } from './repo-picker';

interface SetupState {
  step: 'login' | 'token' | 'repository';
  // The personal access token being typed.
  token: string;
  auth: GitHubAuth | null;
  viewer: Viewer | null;
  repo: string;
  branch: string;
  busy: boolean;
  error: string;
}

const FIRST_STEP = GITHUB_CLIENT_ID ? 'login' : 'token';

export function setupView({ onConnected }: { onConnected: () => void }): HTMLElement {
  const state: SetupState = {
    step: FIRST_STEP,
    token: '',
    auth: null,
    viewer: null,
    repo: '',
    branch: 'main',
    busy: false,
    error: '',
  };
  // Kept outside state so loaded pages and the filter survive re-renders.
  let picker: HTMLElement | null = null;
  // Counts attempts to connect, so a slow one cannot act after the user moved on.
  let attempt = 0;
  const body = h('div', { class: 'setup-body' });
  const hero = h(
    'div',
    { class: 'hero' },
    h('div', { class: 'hero-mark' }, icon('logo', 'logo-lg')),
    h('h1', null, 'Sync LeetCode to GitHub'),
    h('p', { class: 'muted' }, 'Every accepted solution, committed automatically.'),
  );
  const view = h('div', { class: 'screen setup' }, hero, body);

  function update(patch: Partial<SetupState>, rerender = true): void {
    Object.assign(state, patch);
    if (rerender) render();
  }

  function render(): void {
    hero.classList.toggle('compact', state.step === 'repository');
    const steps = { login: loginStep, token: tokenStep, repository: repositoryStep };
    body.replaceChildren(stepper(state.step), steps[state.step]());
    // Nothing may change while a request is checking what was entered.
    body.inert = state.busy;
  }

  function loginStep(): HTMLElement {
    const { auth, error } = state;
    return h(
      'div',
      { class: 'step' },
      // The sign-in was approved, but loading the account failed; it need not be approved again.
      auth && error
        ? h(
            'div',
            { class: 'login' },
            h('button', { type: 'button', class: 'button primary', onclick: () => void retryLogin(auth) }, icon('retry'), 'Try again'),
            h('p', { class: 'field-error', role: 'alert' }, error),
          )
        : githubLoginPanel({
            label: 'Sign in with GitHub',
            variant: 'primary',
            onAuthorized: (authorized) => void continueWithLogin(authorized),
          }),
      h(
        'button',
        { type: 'button', class: 'link switch', onclick: () => switchTo('token') },
        'Use a personal access token instead',
      ),
    );
  }

  function switchTo(step: 'login' | 'token'): void {
    attempt += 1;
    void cancelGitHubLogin();
    update({ step, token: '', auth: null, error: '' });
  }

  async function continueWithLogin(auth: GitHubAuth): Promise<void> {
    const current = ++attempt;
    try {
      await loadRepositories(auth, current);
    } catch (error: unknown) {
      if (attempt !== current) return;
      if (error instanceof GitHubError && error.status === 401) {
        // Replace the stored sign-in first, or the new panel would pick the rejected one up again.
        await githubLogin.setValue({ status: 'failed', message: 'This sign-in is no longer valid. Sign in again.' });
        update({ auth: null, error: '' });
      } else {
        update({ auth, error: errorMessage(error) });
      }
    }
  }

  async function retryLogin(auth: GitHubAuth): Promise<void> {
    update({ busy: true });
    await continueWithLogin(auth);
    update({ busy: false });
  }

  function tokenStep(): HTMLElement {
    const input = h('input', {
      id: 'token',
      class: 'input mono',
      type: 'password',
      placeholder: 'github_pat_…',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-invalid': state.error ? 'true' : undefined,
    });
    input.value = state.token;
    input.addEventListener('input', () => update({ token: input.value.trim(), error: '' }, false));
    queueMicrotask(() => input.focus());

    return h(
      'form',
      { class: 'step', onsubmit: (event: Event) => (event.preventDefault(), void continueWithToken()) },
      h(
        'div',
        { class: 'field' },
        h(
          'div',
          { class: 'label-row' },
          h('label', { for: 'token' }, 'GitHub token'),
          h('a', { class: 'link', href: NEW_TOKEN_URL, target: '_blank' }, 'Create one', icon('external', 'icon-xs')),
        ),
        input,
        state.error
          ? h('p', { class: 'field-error', role: 'alert' }, state.error)
          : h('p', { class: 'field-hint' }, 'Fine-grained · ', h('span', { class: 'kbd' }, 'Contents: Read and write')),
      ),
      submitButton(state.busy ? 'Checking' : 'Continue'),
      GITHUB_CLIENT_ID &&
        h('button', { type: 'button', class: 'link switch', onclick: () => switchTo('login') }, 'Sign in with GitHub instead'),
    );
  }

  async function continueWithToken(): Promise<void> {
    if (!state.token) return update({ error: 'Paste a token to continue.' });
    update({ busy: true, error: '' });
    try {
      await loadRepositories({ type: 'token', token: state.token }, ++attempt);
    } catch (error: unknown) {
      update({ busy: false, error: errorMessage(error) });
    }
  }

  async function loadRepositories(auth: GitHubAuth, current: number): Promise<void> {
    const { token } = auth;
    const viewer = await fetchViewer(token);
    const first = await listWritableRepositories(token).catch(() => null);
    if (attempt !== current) return;
    const [top] = first?.repositories ?? [];
    picker =
      first && (top || first.next)
        ? repositoryPicker({
            first,
            loadPage: (page) => listWritableRepositories(token, page),
            selected: top?.full_name ?? '',
            onSelect: (repository) => update({ repo: repository.full_name, branch: repository.default_branch, error: '' }),
          })
        : null;
    update({
      step: 'repository',
      auth: auth.type === 'oauth' ? { ...auth, login: viewer.login } : auth,
      viewer,
      repo: top?.full_name ?? '',
      branch: top?.default_branch ?? 'main',
      busy: false,
      error: '',
    });
  }

  function repositoryStep(): HTMLElement {
    const branchInput = h('input', {
      id: 'branch',
      class: 'input mono',
      placeholder: 'main',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    branchInput.value = state.branch;
    branchInput.addEventListener('input', () => update({ branch: branchInput.value.trim(), error: '' }, false));

    return h(
      'form',
      { class: 'step', onsubmit: (event: Event) => (event.preventDefault(), void connect()) },
      state.viewer &&
        h(
          'div',
          { class: 'account' },
          h('img', { class: 'avatar', src: avatarUrl(state.viewer.avatar_url), alt: '' }),
          h('span', { class: 'mono' }, `@${state.viewer.login}`),
          h(
            'button',
            { type: 'button', class: 'link', onclick: () => switchTo(state.auth?.type === 'oauth' ? 'login' : 'token') },
            'Change',
          ),
        ),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'repo' }, 'Repository'),
        picker ?? repositoryInput(),
      ),
      h('div', { class: 'field' }, h('label', { for: 'branch' }, 'Branch'), branchInput),
      state.error && h('p', { class: 'field-error', role: 'alert' }, state.error),
      submitButton(state.busy ? 'Verifying' : 'Connect repository'),
    );
  }

  function repositoryInput(): HTMLElement {
    const input = h('input', {
      id: 'repo',
      class: 'input mono',
      placeholder: state.viewer ? `${state.viewer.login}/leetcode` : 'owner/repository',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    input.value = state.repo;
    input.addEventListener('input', () => update({ repo: input.value.trim(), error: '' }, false));
    queueMicrotask(() => input.focus());
    return input;
  }

  async function connect(): Promise<void> {
    const { auth } = state;
    if (!auth) return;
    const branch = state.branch || 'main';
    if (!REPOSITORY_PATTERN.test(state.repo)) return update({ error: 'Use the owner/repository format.' });
    update({ busy: true, error: '' });
    try {
      await verifyRepository(auth.token, state.repo, branch);
      await saveGitHubAuth(auth);
      await Promise.all([repoName.setValue(state.repo), branchName.setValue(branch), githubLogin.setValue(null)]);
      sendMessage({ type: 'retry-now' }).catch(() => {});
      onConnected();
    } catch (error: unknown) {
      update({ busy: false, error: errorMessage(error) });
    }
  }

  function submitButton(label: string): HTMLElement {
    return h(
      'button',
      { type: 'submit', class: 'button primary', disabled: state.busy, 'aria-busy': String(state.busy) },
      state.busy ? h('span', { class: 'spinner' }) : null,
      label,
      state.busy ? null : icon('arrow', 'icon-sm'),
    );
  }

  render();
  return view;
}

function stepper(step: SetupState['step']): HTMLElement {
  const done = step === 'repository';
  return h(
    'ol',
    { class: 'stepper' },
    h('li', { class: done ? 'done' : 'current' }, h('span', { class: 'step-dot' }, done ? icon('check', 'icon-xs') : '1'), 'GitHub'),
    h('li', { class: 'step-line' + (done ? ' done' : '') }),
    h('li', { class: done ? 'current' : '' }, h('span', { class: 'step-dot' }, '2'), 'Repository'),
  );
}

function avatarUrl(url: string): string {
  const avatar = new URL(url);
  avatar.searchParams.set('s', '48');
  return avatar.href;
}
