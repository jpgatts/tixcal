import { browser } from 'wxt/browser';
import { lostFeatures, type ProbeId } from '@/src/proton/probes';
import type { ActivityEntry } from '@/src/shared/activity';
import { createTixeoRosaceSvg } from '@/src/shared/brand';
import { commonMessagesFor, pickLocale, splitSaid } from '@/src/shared/i18n/core';
import { popupMessagesFor } from '@/src/shared/i18n/pages';
import { type LinkState, linkState, wire } from '@/src/shared/link-state';
import { type AccountStatus, type CalendarTab, isAccountsChanged, isBackgroundSender } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { applyPageTexts, byId, strokeIcon } from '@/src/ui/dom';
import { renderAccountsList } from '@/src/ui/popup-accounts';
import { renderActivitySection } from '@/src/ui/popup-activity';
import { createOptionsController } from '@/src/ui/popup-options';
import { bindServerForm } from '@/src/ui/server-form';

// The popup starts in the browser's language and aligns with Proton Calendar's
// language as soon as `calendarTab` reports it (F43).
let currentLang = navigator.language;
let common = commonMessagesFor(currentLang);
let texts = popupMessagesFor(currentLang);

const GITHUB_ISSUES_URL = 'https://github.com/jpgatts/tixcal/issues/new';

const band = byId('band');
const protonState = byId('proton-state');
const tixeoName = byId('tixeo-name');
const tixeoState = byId('tixeo-state');
const sayTitle = byId('say-title');
const sayNext = byId('say-next');
const bandAction = byId<HTMLButtonElement>('band-action');
const bandSecondary = byId<HTMLButtonElement>('band-secondary');
const recheckButton = byId<HTMLButtonElement>('recheck');
const accountList = byId<HTMLUListElement>('account-list');
const optionsSection = byId('options');
const optionsPick = byId<HTMLSelectElement>('options-pick');
const optionsList = byId<HTMLUListElement>('options-list');
const activityBox = byId<HTMLDetailsElement>('activity');
const activityLast = byId('activity-last');
const activityList = byId<HTMLOListElement>('activity-list');
const errorBox = byId('error');

byId('tixeo-node').append(createTixeoRosaceSvg({ size: 22, secondaryFill: 'currentColor' }));

function applyLanguage(nextLang: string): void {
  currentLang = nextLang;
  common = commonMessagesFor(currentLang);
  texts = popupMessagesFor(currentLang);
  applyPageTexts(texts.page, pickLocale(currentLang));
  byId('options-title').textContent = texts.optionsTitle;
  byId('activity-title').textContent = texts.activity.title;
  optionsPick.setAttribute('aria-label', texts.optionsFor);
}

applyLanguage(currentLang);

function showError(message: string, detail?: string): void {
  errorBox.textContent = detail === undefined ? message : `${message}\n${detail}`;
  errorBox.hidden = false;
}

const ICON_CALENDAR = 'M4 3h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM2 6.5h12M5.5 1.5v3M10.5 1.5v3';
const ICON_OUT = 'M6.5 3.5h-3v9h9v-3M9.5 3h3.5v3.5M13 3L7.5 8.5';

// ---- What is shown ---------------------------------------------------------

/** The accounts as last heard: null until the first answer of this browser session. */
let accounts: readonly AccountStatus[] | null = null;
/** Proton's side of the link. */
let calendarTab: CalendarTab = 'unknown';
/** The servers shown, for duplicate-server checks. */
let shownServers: string[] = [];
/** The probes of Proton's page now failing, and since when (src/proton/probes.ts). */
let protonFailing: readonly { readonly id: ProbeId; readonly since: string }[] = [];
/** The journal as last read, latest first. */
let activity: readonly ActivityEntry[] = [];

const optionsController = createOptionsController({
  section: optionsSection,
  pick: optionsPick,
  list: optionsList,
  texts: () => texts,
  lang: () => currentLang,
  getAccounts: () => accounts,
  onError: showError,
  onClearError: () => {
    errorBox.hidden = true;
  },
});

const serverFormController = bindServerForm({
  panel: byId('server-panel'),
  form: byId<HTMLFormElement>('server-form'),
  toggle: byId<HTMLButtonElement>('server-toggle'),
  cancel: byId<HTMLButtonElement>('server-cancel'),
  input: byId<HTMLInputElement>('server'),
  error: byId('server-error'),
  lang: () => currentLang,
  existingServers: () => shownServers,
  onAdded: (next) => {
    applyAccounts(next, -1);
    render();
  },
});

function applyAccounts(next: readonly AccountStatus[], startedAt = -1): void {
  optionsController.reconcile(next, startedAt);
  accounts = next;
}

function renderCurrentBand(): void {
  renderBand(linkState(accounts, calendarTab, lostFeatures(protonFailing.map((probe) => probe.id))));
}

function render(): void {
  shownServers = (accounts ?? []).flatMap((account) => (account.server === undefined ? [] : [account.server]));
  renderCurrentBand();
  renderAccountsList(accountList, accounts, {
    texts,
    onSignIn: signIn,
    onRemove: (server) => void removeServer(server),
  });
  optionsController.render();
  renderActivitySection(
    { box: activityBox, last: activityLast, list: activityList, texts: texts.activity, lang: currentLang },
    activity,
    accounts?.length ?? 0,
  );
}

// ---- The band ---------------------------------------------------------------

/** What the band's buttons do, set with their labels. */
let bandRun: (() => void) | null = null;
let bandSecondaryRun: (() => void) | null = null;

function setBandAction(label: string | null, kind: 'primary' | 'ghost', run: (() => void) | null, iconPath?: string): void {
  bandRun = run;
  bandAction.hidden = label === null;
  if (label === null) return;
  bandAction.className = `btn ${kind}`;
  bandAction.replaceChildren(
    ...(iconPath !== undefined && kind === 'ghost' ? [strokeIcon(iconPath, 14)] : []),
    document.createTextNode(label),
    ...(iconPath !== undefined && kind === 'primary' ? [strokeIcon(iconPath, 13)] : []),
  );
}

function setBandSecondary(label: string | null, run: (() => void) | null): void {
  bandSecondaryRun = run;
  bandSecondary.hidden = label === null;
  bandSecondary.textContent = label ?? '';
}

function setSay(message: string, detail?: string): void {
  const { title, next } = splitSaid(message);
  sayTitle.textContent = title;
  const rest = detail ?? next;
  sayNext.textContent = rest;
  sayNext.hidden = rest === '';
}

function setEnd(node: HTMLElement, text: string, warn = false): void {
  node.textContent = text;
  node.hidden = text === '';
  node.classList.toggle('warn', warn);
}

/** The servers that work, as a sentence would list them. */
function listOf(servers: readonly string[]): string {
  try {
    return new Intl.ListFormat(pickLocale(currentLang), { type: 'conjunction' }).format(servers);
  } catch {
    return servers.join(', ');
  }
}

function renderBand(state: LinkState): void {
  const lost = lostFeatures(protonFailing.map((probe) => probe.id));
  const sides = wire(accounts, calendarTab, lost);
  band.dataset.proton = sides.proton;
  band.dataset.tixeo = sides.tixeo;

  // Proton's end.
  if (lost.length > 0 && calendarTab !== 'stale') setEnd(protonState, texts.ends.protonChanged, true);
  else setEnd(protonState, calendarTab === 'unknown' ? '' : texts.ends.proton[calendarTab], calendarTab === 'stale');

  // Tixeo's end: the server and its session with one account, a count with several.
  const known = accounts ?? [];
  const out = known.filter((account) => !account.signedIn).length;
  const only = known.length === 1 ? known[0] : undefined;
  if (accounts === null) {
    tixeoName.textContent = texts.ends.tixeo;
    setEnd(tixeoState, texts.ends.checking);
  } else if (known.length === 0) {
    tixeoName.textContent = texts.ends.tixeo;
    setEnd(tixeoState, texts.ends.failed, true);
  } else if (only !== undefined) {
    tixeoName.textContent = only.server ?? texts.ends.tixeo;
    const version = only.version === undefined ? [] : [texts.ends.version(only.version)];
    if (only.signedIn) setEnd(tixeoState, [...version, texts.ends.active].join(' · '));
    else setEnd(tixeoState, only.error === undefined ? texts.ends.signedOut : texts.ends.failed, true);
  } else {
    tixeoName.textContent = texts.ends.accounts(known.length);
    const failedCount = known.filter((account) => !account.signedIn && account.error !== undefined).length;
    const signedOutCount = out - failedCount;
    const summary =
      out === 0
        ? texts.ends.allActive
        : failedCount > 0 && signedOutCount === 0
          ? texts.ends.toCheck(failedCount)
          : failedCount === 0
            ? texts.ends.toReconnect(signedOutCount)
            : `${texts.ends.toReconnect(signedOutCount)} · ${texts.ends.toCheck(failedCount)}`;
    setEnd(tixeoState, summary, out > 0);
  }

  const toCalendar = (): void => {
    void send({ type: 'openCalendar' }, currentLang).then((answer) => {
      if (answer.ok) window.close();
      else showError(answer.message);
    });
  };
  const calendarLabel = calendarTab === 'open' ? texts.goToCalendar : texts.openCalendar;
  // A sign-in is noticed on its own; this is for one the watcher missed.
  recheckButton.hidden = !known.some((account) => !account.signedIn && account.error === undefined);
  setBandSecondary(null, null);

  switch (state.kind) {
    case 'checking':
      setSay(texts.say.checking);
      setBandAction(null, 'ghost', null);
      return;
    case 'sign-in': {
      setSay(texts.say.signIn);
      // With several accounts, each row has its own button.
      const server = state.server;
      if (server === undefined) setBandAction(null, 'primary', null);
      else setBandAction(texts.signInWeb, 'primary', () => signIn(server), ICON_OUT);
      return;
    }
    case 'problem':
      setSay(texts.say.problem, state.message);
      setBandAction(common.retry, 'ghost', () => void refresh());
      return;
    case 'reload':
      setSay(texts.say.reload);
      setBandAction(texts.reloadTab, 'primary', () => {
        void send({ type: 'reloadCalendar' }, currentLang).then((answer) => {
          if (answer.ok) window.close();
          else showError(answer.message);
        });
      });
      return;
    case 'proton-changed':
      setSay(texts.say.protonChanged(state.lost));
      setBandAction(texts.copyDiagnostic, 'ghost', () => void copyDiagnostic());
      setBandSecondary(texts.reportIssue, () => void reportIssue());
      return;
    case 'some-out':
      setSay(texts.say.someOut(state.out + state.failed, state.failed, listOf(state.working)));
      setBandAction(calendarLabel, 'ghost', toCalendar, ICON_CALENDAR);
      return;
    case 'ready':
      setSay(texts.say.ready);
      setBandAction(calendarLabel, 'ghost', toCalendar, ICON_CALENDAR);
      return;
  }
}

/** What to send to whoever maintains the extension: versions, and the probes failing. Nothing of the user's. */
function diagnosticLines(): string[] {
  return [
    `${texts.diagnostic.title} ${browser.runtime.getManifest().version}`,
    new Date().toISOString(),
    navigator.userAgent,
    texts.diagnostic.failing,
    ...protonFailing.map((probe) => `- ${probe.id} (${texts.diagnostic.since(probe.since)})`),
  ];
}

async function copyDiagnostic(): Promise<void> {
  const lines = diagnosticLines();
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    setBandAction(texts.diagnosticCopied, 'ghost', () => void copyDiagnostic());
  } catch {
    showError(lines.join('\n'));
  }
}

async function reportIssue(): Promise<void> {
  const params = new URLSearchParams({
    title: `${texts.diagnostic.title}: Proton Calendar`,
    body: diagnosticLines().join('\n'),
  });
  await browser.tabs.create({ url: `${GITHUB_ISSUES_URL}?${params.toString()}` });
  window.close();
}

function signIn(server: string): void {
  void send({ type: 'openSignIn', server }, currentLang).then((answer) => {
    if (answer.ok) window.close();
    else showError(answer.message);
  });
}

// Opened at the bottom of a full popup: brought into view.
activityBox.addEventListener('toggle', () => {
  if (activityBox.open) activityBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

// ---- Checking ----------------------------------------------------------------

async function readActivity(): Promise<void> {
  const answer = await send({ type: 'activity' }, currentLang);
  if (answer.ok) activity = answer.entries;
}

async function readCalendarTab(): Promise<boolean> {
  const answer = await send({ type: 'calendarTab' }, currentLang);
  calendarTab = answer.ok ? answer.tab : 'unknown';
  if (answer.ok && typeof answer.lang === 'string' && answer.lang !== '' && pickLocale(answer.lang) !== pickLocale(currentLang)) {
    applyLanguage(answer.lang);
    return true;
  }
  return false;
}

async function readProtonHealth(): Promise<void> {
  const answer = await send({ type: 'protonHealth' }, currentLang);
  protonFailing = answer.ok && Array.isArray(answer.failing) ? answer.failing : [];
}

/**
 * Shows at once what was known the last time, then checks: the popup opens on
 * an answer rather than on a wait.
 */
async function start(): Promise<void> {
  render();
  // Apart: it waits for a server being checked, which can take a while.
  void showRefusal();
  const [last] = await Promise.all([
    send({ type: 'lastAccounts' }, currentLang),
    readCalendarTab(),
    readActivity(),
    readProtonHealth(),
  ]);
  // Unless the check below has already answered.
  if (accounts === null && last.ok && last.accounts !== null) applyAccounts(last.accounts, -1);
  render();
}

/**
 * A server refused after the permission prompt closed the popup: said under
 * its field, unless the user has started typing another one meanwhile.
 */
async function showRefusal(): Promise<void> {
  const answer = await send({ type: 'serverRefused' }, currentLang);
  if (!answer.ok || answer.refused === null) return;
  serverFormController.showRefusal(answer.refused.server, answer.refused.message);
}

async function refresh(withPageState = true): Promise<void> {
  recheckButton.disabled = true;
  errorBox.hidden = true;
  const startedAt = optionsController.currentSeq();
  try {
    const [answer] = withPageState
      ? await Promise.all([send({ type: 'accounts' }, currentLang), readCalendarTab(), readProtonHealth()])
      : [await send({ type: 'accounts' }, currentLang)];
    if (answer.ok) {
      applyAccounts(answer.accounts, startedAt);
    } else {
      accounts = accounts ?? [];
      showError(answer.message);
    }
    render();
  } finally {
    recheckButton.disabled = false;
  }
}

async function removeServer(server: string): Promise<void> {
  errorBox.hidden = true;
  const answer = await send({ type: 'removeServer', server }, currentLang);
  if (answer.ok) {
    applyAccounts(answer.accounts, -1);
    render();
  } else {
    showError(answer.message);
  }
}

bandAction.addEventListener('click', () => bandRun?.());
bandSecondary.addEventListener('click', () => bandSecondaryRun?.());

recheckButton.addEventListener('click', () => {
  void refresh();
});

byId('open-guide').addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') }).then(() => window.close());
});

// A sign-in or sign-out on a Tixeo web client, noticed by the background.
browser.runtime.onMessage.addListener((message: unknown, sender) => {
  if (isBackgroundSender(sender, browser.runtime.id, browser.runtime.getURL('/')) && isAccountsChanged(message)) {
    applyAccounts(message.accounts, -1);
    render();
  }
  return undefined;
});

// A Proton tab opened, loaded, reloaded or closed while the popup is open (a
// sign-in passing through account.proton.me lands on the calendar after it
// opened): its state is asked again rather than left as first seen.
let tabTimer: number | undefined;
function onTabsChanged(): void {
  window.clearTimeout(tabTimer);
  tabTimer = window.setTimeout(() => {
    void readCalendarTab().then((langChanged) => {
      if (langChanged) render();
      else renderCurrentBand();
    });
  }, 300);
}
browser.tabs.onUpdated.addListener((_id, change) => {
  if (change.status === 'complete' || change.url !== undefined) onTabsChanged();
});
browser.tabs.onRemoved.addListener(onTabsChanged);

void start();
void refresh(false);
