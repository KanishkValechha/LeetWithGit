import { browser } from 'wxt/browser';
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

  function render(login: GitHubLogin | null): void {
    // Each poll rewrites a pending sign-in, but only a new code changes what is visible.
    const key = login?.status === 'pending' ? login.userCode : login?.status === 'starting' ? 'starting' : JSON.stringify(login);
    if (key === shown) return;
    shown = key;

    if (login?.status === 'pending') panel.replaceChildren(...codeCard(login));
    else if (login?.status === 'starting') panel.replaceChildren(busyButton('Contacting GitHub'), cancelRow());
    else if (login?.status === 'authorized') {
      panel.replaceChildren(busyButton('Signed in'));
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
    render({ status: 'starting', id: '' });
    try {
      if (!(await access)) throw new Error('Allow access to github.com to sign in.');
      await sendMessage({ type: 'start-github-login' });
    } catch (error: unknown) {
      render({ status: 'failed', message: errorMessage(error) });
    }
  }

  function busyButton(text: string): HTMLElement {
    return h('button', { type: 'button', class: `button ${variant}`, disabled: true }, h('span', { class: 'spinner' }), text);
  }

  // Views have no unmount hook, so a panel that left the page stops listening at the next change.
  const unwatch = githubLogin.watch((login) => (panel.isConnected ? render(login) : unwatch()));
  void githubLogin.getValue().then(render);
  return panel;
}

export async function cancelGitHubLogin(): Promise<void> {
  await githubLogin.setValue(null);
}

function codeCard(login: PendingLogin): HTMLElement[] {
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
    cancelRow(h('span', { class: 'spinner sm' }), 'Waiting for approval'),
  ];
}

function cancelRow(...status: (Node | string)[]): HTMLElement {
  return h(
    'div',
    { class: 'login-status' },
    ...status,
    h('button', { type: 'button', class: 'link', onclick: () => void cancelGitHubLogin() }, 'Cancel'),
  );
}
