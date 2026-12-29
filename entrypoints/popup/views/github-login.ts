import { browser } from 'wxt/browser';
import { setGitHubLogin } from '@/lib/api/auth';
import { githubLogin } from '@/lib/api/auth-storage';
import { sendMessage } from '@/lib/api/messages';
import type { GitHubLogin, OAuthAuth, PendingLogin } from '@/lib/types/auth';
import { errorMessage } from '@/lib/utils/helpers';
import { h } from '../dom';
import { icon } from '../icons';

interface LoginPanelOptions {
  label: string;
  variant: 'primary' | 'secondary';
  onAuthorized: (auth: OAuthAuth) => void;
}

// Shows the sign-in button, then the code to enter on GitHub. The background does the polling, so the
// panel only mirrors its state and picks up where it left off when the popup reopens.
export function githubLoginPanel({ label, variant, onAuthorized }: LoginPanelOptions): HTMLElement {
  const panel = h('div', { class: 'login' });
  let shown: string | undefined;
  // The attempt started from this panel, until it is cancelled.
  let attempt: string | null = null;
  let cancelled = false;

  function render(login: GitHubLogin | null): void {
    // An approval can reach the popup just after the user cancelled it.
    if (cancelled && login) return;
    // Each poll rewrites a pending sign-in, but only a new code changes what is visible.
    const key = login?.status === 'pending' ? login.userCode : login?.status === 'starting' ? 'starting' : JSON.stringify(login);
    if (key === shown) return;
    shown = key;

    if (login?.status === 'pending') panel.replaceChildren(...codeCard(login, cancel));
    else if (login?.status === 'starting') panel.replaceChildren(busyButton('Contacting GitHub'), cancelRow(cancel));
    else if (login?.status === 'authorized') {
      panel.replaceChildren(busyButton('Loading account'));
      onAuthorized(login.auth);
    } else {
      panel.replaceChildren(signInButton(), ...(login ? [h('p', { class: 'field-error', role: 'alert' }, login.message)] : []));
    }
  }

  function signInButton(): HTMLElement {
    return h('button', { type: 'button', class: `button ${variant}`, onclick: () => void signIn() }, icon('github'), label);
  }

  async function signIn(): Promise<void> {
    // Asked first, while the click still counts as a user gesture. Firefox does not grant hosts that an
    // update adds; where access is already granted this resolves without a prompt.
    const access = browser.permissions.request({ origins: ['https://github.com/*'] });
    const id = crypto.randomUUID();
    const starting: GitHubLogin = { status: 'starting', id };
    attempt = id;
    cancelled = false;
    render(starting);
    try {
      if (!(await access)) throw new Error('Allow access to github.com to sign in.');
      // The user may have cancelled or chosen a token while the prompt was open.
      if (attempt !== id || !panel.isConnected) return;
      await setGitHubLogin(starting);
      await sendMessage({ type: 'start-github-login', id });
    } catch (error: unknown) {
      if (attempt !== id) return;
      const failed: GitHubLogin = { status: 'failed', message: errorMessage(error) };
      render(failed);
      await setGitHubLogin(failed, (current) => current?.status === 'starting' && current.id === id);
    }
  }

  function cancel(): void {
    attempt = null;
    cancelled = true;
    // Nothing is stored yet while the permission prompt is open, so do not wait for a change to redraw.
    render(null);
    void setGitHubLogin(null);
  }

  function busyButton(text: string): HTMLElement {
    return h('button', { type: 'button', class: `button ${variant}`, disabled: true }, h('span', { class: 'spinner' }), text);
  }

  // Views have no unmount hook, so a panel that left the page stops listening at the next change.
  const unwatch = githubLogin.watch((login) => (panel.isConnected ? render(login) : unwatch()));
  void githubLogin.getValue().then((login) => {
    render(login);
    // The popup may have closed before its request was sent. Asking twice is harmless: only the first code is kept.
    if (login?.status === 'starting') sendMessage({ type: 'start-github-login', id: login.id }).catch(() => {});
  });
  return panel;
}

function codeCard(login: PendingLogin, cancel: () => void): HTMLElement[] {
  const hint = h('p', { class: 'field-hint' }, 'Enter this code on GitHub, then open LeetWithGit again.');

  async function copyAndOpen(): Promise<void> {
    // Copy first: opening the tab closes the popup. The code stays readable if copying fails.
    await navigator.clipboard.writeText(login.userCode).catch(() => {});
    await browser.tabs.create({ url: login.verificationUrl });
  }

  return [
    h('div', { class: 'code-card' }, h('span', { class: 'user-code mono' }, login.userCode), hint),
    h(
      'button',
      { type: 'button', class: 'button primary', onclick: () => void copyAndOpen() },
      'Copy code and open GitHub',
      icon('external', 'icon-sm'),
    ),
    cancelRow(cancel, h('span', { class: 'spinner sm' }), 'Waiting for approval'),
  ];
}

function cancelRow(cancel: () => void, ...status: (Node | string)[]): HTMLElement {
  return h(
    'div',
    { class: 'login-status' },
    ...status,
    h('button', { type: 'button', class: 'link', onclick: cancel }, 'Cancel'),
  );
}
