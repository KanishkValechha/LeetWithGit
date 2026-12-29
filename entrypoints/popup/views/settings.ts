import { browser } from 'wxt/browser';
import { GITHUB_CLIENT_ID, NEW_TOKEN_URL, REPOSITORY_PATTERN } from '@/lib/constants';
import { requestGitHubAuth, saveConnection, setGitHubLogin } from '@/lib/api/auth';
import { fetchViewer, GitHubError, listWritableRepositories, verifyRepository } from '@/lib/api/github';
import { sendMessage } from '@/lib/api/messages';
import type { GitHubAuth, OAuthAuth } from '@/lib/types/auth';
import { errorMessage, maskToken } from '@/lib/utils/helpers';
import { h } from '../dom';
import { icon } from '../icons';
import { githubLoginPanel } from './github-login';
import { repositoryPicker } from './repo-picker';

interface Settings {
  auth: GitHubAuth | null;
  repo: string;
  branch: string;
  // Whether a sign-in was started from here before the popup closed.
  signingIn: boolean;
}

export function settingsView(
  current: Settings,
  { onBack, onDisconnected }: { onBack: () => void; onDisconnected: () => void },
): HTMLElement {
  let { auth, repo } = current;
  // Signed in, but not saved until the repository is verified with the new account.
  let newLogin: OAuthAuth | null = null;
  // Set once the user leaves or disconnects, so a save still being verified is dropped.
  let closed = false;
  // Saves run one at a time: a sign-in can be approved while another save is being verified.
  let saves = Promise.resolve();
  const accountField = h('div', { class: 'field' });
  const repoField = h('div');
  const branchInput = textInput('branch', current.branch, 'main');
  const tokenInput = h('input', {
    id: 'token',
    class: 'input mono',
    type: 'password',
    placeholder: 'Paste a new token to replace it',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const feedback = h('p', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
  const save = h('button', { type: 'submit', class: 'button primary' }, 'Save changes');

  function show(message: string, tone: 'success' | 'error'): void {
    feedback.className = `feedback ${tone}`;
    feedback.replaceChildren(icon(tone === 'success' ? 'check' : 'retry', 'icon-xs'), message);
  }

  function showRepo(): void {
    repoField.replaceChildren(
      h(
        'div',
        { class: 'repo-current' },
        h('span', { class: 'mono', title: repo }, repo || 'No repository'),
        h('button', { type: 'button', class: 'link', onclick: () => void chooseRepo() }, 'Change'),
      ),
    );
  }

  function showAccount(method: 'login' | 'token'): void {
    const useLogin = method === 'login' && GITHUB_CLIENT_ID !== '';
    const connected = newLogin ?? auth;
    accountField.replaceChildren(
      h(
        'div',
        { class: 'label-row' },
        h('label', useLogin ? null : { for: 'token' }, useLogin ? 'GitHub account' : 'GitHub token'),
        useLogin
          ? h('button', { type: 'button', class: 'link', onclick: () => void switchTo('token') }, 'Use a token instead')
          : h('a', { class: 'link', href: NEW_TOKEN_URL, target: '_blank' }, 'New token', icon('external', 'icon-xs')),
      ),
      ...(connected ? [credentials(connected)] : []),
      ...(useLogin
        ? newLogin
          ? []
          : [githubLoginPanel({ label: loginLabel(), variant: 'secondary', onAuthorized: (login) => void useNewLogin(login) })]
        : [
            tokenInput,
            ...(GITHUB_CLIENT_ID
              ? [h('button', { type: 'button', class: 'link', onclick: () => void switchTo('login') }, 'Sign in with GitHub instead')]
              : []),
          ]),
    );
  }

  function loginLabel(): string {
    return auth?.type === 'oauth' ? 'Sign in again' : 'Sign in with GitHub';
  }

  async function switchTo(method: 'login' | 'token'): Promise<void> {
    newLogin = null;
    tokenInput.value = '';
    feedback.replaceChildren();
    const cleared = setGitHubLogin(null);
    // A new sign-in panel would pick the old sign-in up again. Leaving a panel must not wait, as removing
    // it is what stops a sign-in that has not been stored yet.
    if (method === 'login') await cleared;
    showAccount(method);
  }

  // If the new account cannot write to the repository, the user can still pick another one and save.
  async function useNewLogin(login: OAuthAuth): Promise<void> {
    newLogin = login;
    showAccount('login');
    await saveChanges();
  }

  // Credentials entered here but not saved yet.
  function replacement(): GitHubAuth | null {
    const token = tokenInput.value.trim();
    return token ? { type: 'token', token } : newLogin;
  }

  // Lists what the account or token can write to, so nobody has to remember OWNER/REPOSITORY.
  async function chooseRepo(): Promise<void> {
    feedback.replaceChildren();
    repoField.replaceChildren(h('div', { class: 'repo-current dim' }, h('span', { class: 'spinner sm' }), 'Loading repositories'));
    try {
      const access = replacement() ?? (await requestGitHubAuth());
      if (!access) throw new Error('Connect GitHub first.');
      const { token } = access;
      const first = await listWritableRepositories(token);
      if (!first.repositories.length && !first.next) throw new Error('No repository here can be written to.');
      repoField.replaceChildren(
        repositoryPicker({
          first,
          loadPage: (page) => listWritableRepositories(token, page),
          selected: repo,
          onSelect: (repository) => {
            repo = repository.full_name;
            branchInput.value = repository.default_branch;
            showRepo();
          },
        }),
      );
      repoField.querySelector('input')?.focus();
    } catch (error: unknown) {
      showRepo();
      show(errorMessage(error), 'error');
    }
  }

  function saveChanges(): Promise<void> {
    saves = saves.catch(() => {}).then(verifyAndSave);
    return saves;
  }

  async function verifyAndSave(): Promise<void> {
    if (closed) return;
    feedback.replaceChildren();
    const branch = branchInput.value.trim() || 'main';
    if (!REPOSITORY_PATTERN.test(repo)) return show('Use the owner/repository format.', 'error');

    save.setAttribute('disabled', '');
    save.replaceChildren(h('span', { class: 'spinner' }), 'Verifying');
    // What is saved must be exactly what was verified.
    setLocked(true);
    let changed = replacement();
    try {
      const access = changed ?? (await requestGitHubAuth());
      if (!access) throw new Error('Connect GitHub first.');
      await verifyRepository(access.token, repo, branch);
      if (changed?.type === 'oauth') {
        const viewer = await fetchViewer(changed.token).catch(() => null);
        changed = { ...changed, login: viewer?.login ?? null };
      }
      // Unchanged credentials are left alone: the background may have refreshed them since they were read.
      if (!(await saveConnection({ auth: changed, repo, branch }, () => !closed))) return;
      if (changed) {
        await setGitHubLogin(null);
        auth = changed;
        newLogin = null;
        tokenInput.value = '';
        showAccount(methodFor(changed));
      }
      sendMessage({ type: 'retry-now' }).catch(() => {});
      show('Connected and saved', 'success');
    } catch (error: unknown) {
      if (closed) return;
      if (changed?.type === 'oauth' && error instanceof GitHubError && error.status === 401) {
        newLogin = null;
        await setGitHubLogin({ status: 'failed', message: 'This sign-in is no longer valid. Sign in again.' });
        showAccount('login');
      } else {
        show(errorMessage(error), 'error');
      }
    } finally {
      setLocked(false);
      save.removeAttribute('disabled');
      save.replaceChildren('Save changes');
    }
  }

  function setLocked(locked: boolean): void {
    for (const element of [repoField, branchInput, accountField]) element.inert = locked;
  }

  async function disconnect(): Promise<void> {
    closed = true;
    try {
      await sendMessage({ type: 'disconnect' });
      onDisconnected();
    } catch (error: unknown) {
      closed = false;
      show(errorMessage(error), 'error');
    }
  }

  async function goBack(): Promise<void> {
    closed = true;
    await setGitHubLogin(null);
    onBack();
  }

  showRepo();
  showAccount(current.signingIn ? 'login' : methodFor(auth));
  return h(
    'div',
    { class: 'screen settings' },
    h(
      'header',
      { class: 'bar' },
      h(
        'button',
        { class: 'icon-button', type: 'button', 'aria-label': 'Back', onclick: () => void goBack() },
        icon('back'),
      ),
      h('span', { class: 'bar-title' }, 'Settings'),
      h('span', { class: 'bar-spacer' }),
    ),
    h(
      'form',
      { class: 'settings-body stagger', onsubmit: (event: Event) => (event.preventDefault(), void saveChanges()) },
      h('div', { class: 'field' }, h('label', null, 'Repository'), repoField),
      h('div', { class: 'field' }, h('label', { for: 'branch' }, 'Branch'), branchInput),
      accountField,
      save,
      feedback,
      h(
        'div',
        { class: 'danger-row' },
        h('span', { class: 'dim' }, `v${browser.runtime.getManifest().version}`),
        h('button', { type: 'button', class: 'link danger', onclick: () => void disconnect() }, 'Disconnect'),
      ),
    ),
  );
}

function methodFor(auth: GitHubAuth | null): 'login' | 'token' {
  return auth?.type === 'token' ? 'token' : 'login';
}

function credentials(auth: GitHubAuth): HTMLElement {
  if (auth.type === 'token') {
    return h(
      'div',
      { class: 'token-saved' },
      icon('key', 'icon-xs'),
      h('span', { class: 'mono' }, maskToken(auth.token)),
      h('span', { class: 'dim' }, 'Stored on this device'),
    );
  }
  return h(
    'div',
    { class: 'token-saved' },
    icon('github', 'icon-sm'),
    auth.login && h('span', { class: 'mono' }, `@${auth.login}`),
    h('span', { class: 'dim' }, 'Signed in with GitHub'),
  );
}

function textInput(id: string, value: string, placeholder: string): HTMLInputElement {
  const input = h('input', { id, class: 'input mono', placeholder, autocomplete: 'off', spellcheck: 'false' });
  input.value = value;
  return input;
}
