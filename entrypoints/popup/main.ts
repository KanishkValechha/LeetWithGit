import './style.css';
import { browser } from 'wxt/browser';
import { githubAuth, githubLogin } from '@/lib/api/auth-storage';
import {
  activeUpload,
  branchName,
  dailyQuestion,
  lastSyncStatus,
  leetCodeProfile,
  pendingSubmissions,
  recentSolutions,
  repoName,
} from '@/lib/api/storage';
import { errorMessage, utcDate } from '@/lib/utils/helpers';
import { h } from './dom';
import { homeView, type HomeData } from './views/home';
import { settingsView } from './views/settings';
import { setupView } from './views/setup';

type Screen = 'setup' | 'home' | 'settings';

const root = document.getElementById('app');
if (!root) throw new Error('Popup root is missing.');
let screen: Screen = 'setup';

function mount(view: Node, animate = true): void {
  // Live refreshes that change nothing visible would only restart running animations.
  if (!animate && root!.firstChild?.isEqualNode(view)) return;
  root!.replaceChildren(view);
  root!.classList.toggle('enter', animate);
}

async function start(): Promise<void> {
  const [auth, repo, login] = await Promise.all([githubAuth.getValue(), repoName.getValue(), githubLogin.getValue()]);
  if (!auth || !repo) showSetup();
  // Return to a sign-in started from settings; the popup closed when the user switched to GitHub.
  else if (login) await showSettings();
  else await showHome();
}

function showSetup(): void {
  screen = 'setup';
  mount(setupView({ onConnected: () => void showHome() }));
}

async function showHome(animate = true): Promise<void> {
  screen = 'home';
  const data = await loadHomeData();
  if (screen !== 'home') return;
  mount(homeView(data, { onSettings: () => void showSettings() }), animate);
}

async function showSettings(): Promise<void> {
  screen = 'settings';
  const [auth, repo, branch, login] = await Promise.all([
    githubAuth.getValue(),
    repoName.getValue(),
    branchName.getValue(),
    githubLogin.getValue(),
  ]);
  mount(
    settingsView(
      { auth, repo, branch, signingIn: login !== null },
      {
        onBack: () => void showHome(),
        onDisconnected: showSetup,
      },
    ),
  );
}

async function loadHomeData(): Promise<HomeData> {
  const [repo, branch, recent, profile, queue, active, status, tabProblem, storedDaily] = await Promise.all([
    repoName.getValue(),
    branchName.getValue(),
    recentSolutions.getValue(),
    leetCodeProfile.getValue(),
    pendingSubmissions.getValue(),
    activeUpload.getValue(),
    lastSyncStatus.getValue(),
    currentLeetCodeProblem(),
    dailyQuestion.getValue(),
  ]);
  // Yesterday's question is stale until the background refresh replaces it.
  const daily = storedDaily?.date === utcDate() ? storedDaily : null;
  return { repo, branch, recent, profile, queue, active, status, tabProblem, daily };
}

// The extension has host access to leetcode.com, so the active tab's URL is visible there.
async function currentLeetCodeProblem(): Promise<string | null> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const url = URL.parse(tab?.url ?? '');
    if (url?.hostname !== 'leetcode.com') return null;
    return url.pathname.match(/^\/problems\/([^/]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function refreshHome(): void {
  if (screen === 'home') void showHome(false);
}

for (const item of [pendingSubmissions, activeUpload, recentSolutions, leetCodeProfile, lastSyncStatus, dailyQuestion]) item.watch(refreshHome);
// Keeps relative times and retry countdowns current while the popup stays open.
setInterval(refreshHome, 10_000);

start().catch((error: unknown) => {
  mount(h('p', { class: 'fatal' }, `Could not load LeetWithGit: ${errorMessage(error)}`));
});
