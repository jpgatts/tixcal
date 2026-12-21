// The welcome page, opened once at installation (entrypoints/background.ts)
// and again from the popup's "Guide" button. It follows the accounts live: the
// background tells it when a sign-in or sign-out is noticed, and it checks
// again whenever the tab comes back to the front.

import { browser } from 'wxt/browser';
import { meetingBlock } from '@/src/proton/meeting-text';
import { createTixeoBadgeSvg, createTixeoRosaceSvg } from '@/src/shared/brand';
import { pickLocale } from '@/src/shared/i18n/core';
import { welcomeMessagesFor } from '@/src/shared/i18n/pages';
import { type AccountStatus, isAccountsChanged, isBackgroundSender } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { applyPageTexts, byId, el, strokeIcon } from '@/src/ui/dom';
import { bindServerForm } from '@/src/ui/server-form';

const LANG = navigator.language;
const texts = welcomeMessagesFor(LANG);
applyPageTexts(texts.page, pickLocale(LANG));

const step = byId('step');
const stepTitle = byId('step-title');
const stepText = byId('step-text');
const serversLabel = byId('servers-label');
const serverList = byId('server-list');
const sessionList = byId<HTMLUListElement>('session-list');
const errorBox = byId('error');
const calendarButton = byId<HTMLButtonElement>('open-calendar');
const topBadge = byId('top-badge');
const topBadgeText = byId('top-badge-text');

byId('brand-logo').replaceWith(createTixeoBadgeSvg({ className: 'brand-logo', size: 28 }));

/** Turns known keyboard shortcuts in the tip sentence into `<kbd>` elements. */
function highlightShortcuts(container: HTMLElement): void {
  const source = container.textContent ?? '';
  const pattern = /(Alt\+Maj\+M|Alt\+Shift\+M|⌥⇧M|Échap|Escape)/g;
  const nodes: (string | HTMLElement)[] = [];
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(source.slice(cursor, start));
    nodes.push(el('kbd', undefined, match[0]));
    cursor = start + match[0].length;
  }
  if (cursor < source.length) nodes.push(source.slice(cursor));
  container.replaceChildren(...nodes);
}
highlightShortcuts(byId('tip-text'));

// ---- The illustration --------------------------------------------------------

const SAMPLE_URL = 'https://cloud.tixeo.com/meet/meeting/join?umi=…';

byId('menu-logo').append(createTixeoRosaceSvg({ size: 16, className: 'menu-logo' }));
byId('sample-event').textContent = texts.sampleEvent;
byId('sample-day').textContent = sampleDay();
byId('sample-location').textContent = SAMPLE_URL;
byId('sample-block').append(
  ...meetingBlock({ url: SAMPLE_URL, pinCode: '482913', shortId: '916204771' }, LANG)
    .split('\n')
    .flatMap((line) => {
      const urlAt = line.indexOf('https://');
      if (urlAt > 0) {
        return [
          el('span', 'block-line', line.slice(0, urlAt).trimEnd()),
          el('span', 'block-line block-line-url', line.slice(urlAt)),
        ];
      }
      return [el('span', urlAt === 0 ? 'block-line block-line-url' : 'block-line', line)];
    }),
);

/** The next working day, as a calendar would write it: the example never looks stale. */
function sampleDay(): string {
  const day = new Date();
  do day.setDate(day.getDate() + 1);
  while (day.getDay() === 0 || day.getDay() === 6);
  try {
    return new Intl.DateTimeFormat(pickLocale(LANG), { weekday: 'short', day: 'numeric', month: 'short' }).format(day);
  } catch {
    return day.toDateString();
  }
}

// ---- The accounts --------------------------------------------------------------

let checking = false;
let recheck = false;
/** The servers shown, for duplicate-server checks. */
let shownServers: string[] = [];
/** Servers for which the user clicked Sign in and we are now waiting for their session. */
const waitingServers = new Set<string>();

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

const ICON_CHECK = 'M3.5 8.5l3 3 6-7';
const ICON_ALERT = 'M8 3.5v5.5M8 12.5v.01';
const ICON_OUT = 'M6.5 3.5h-3v9h9v-3M9.5 3h3.5v3.5M13 3L7.5 8.5';

/** One account's line: who is signed in, or the button to sign in and its state. */
function sessionLine(account: AccountStatus, several: boolean): HTMLLIElement {
  const server = account.server ?? '';
  if (account.signedIn) waitingServers.delete(server);
  const waiting = !account.signedIn && account.error === undefined && waitingServers.has(server);
  const line = el('li', 'session-line');
  line.dataset.state = account.signedIn
    ? 'signed-in'
    : account.error !== undefined
      ? 'failed'
      : waiting
        ? 'waiting'
        : 'signed-out';

  const icon = el('span', 'session-icon');
  if (account.signedIn) icon.append(strokeIcon(ICON_CHECK, 10, 2.6));
  else if (account.error !== undefined) icon.append(strokeIcon(ICON_ALERT, 10, 2.6));

  const who = el(
    'span',
    'session-who',
    account.signedIn
      ? (() => {
          const name = account.fullName?.trim() || account.username?.trim() || '';
          return name === '' ? texts.signedIn : texts.signedInAs(name);
        })()
      : (account.error ?? (waiting ? texts.waiting : texts.signedOut)),
  );

  if (!account.signedIn && account.error === undefined) {
    const button = el('button', 'btn primary');
    button.type = 'button';
    const label = several && server !== '' ? texts.signInServer(server) : texts.signIn;
    button.append(document.createTextNode(label), strokeIcon(ICON_OUT, 13));
    button.addEventListener('click', () => {
      waitingServers.add(server);
      line.dataset.state = 'waiting';
      who.textContent = texts.waiting;
      void send({ type: 'openSignIn', server }, LANG).then((answer) => {
        if (!answer.ok) showError(answer.message);
      });
    });
    line.append(button);
  }

  const text = el('span', 'session-text');
  const meta: string[] = [];
  if (account.signedIn) {
    const name = account.fullName?.trim() || account.username?.trim() || '';
    const email = account.username?.trim() ?? '';
    if (email !== '' && email !== name) meta.push(email);
  }
  text.append(who);
  if (several) meta.push(server);
  if (meta.length > 0) text.append(el('span', 'session-meta', meta.join(' · ')));

  // The icon and its words stay together when the line wraps under the button.
  const status = el('span', 'session-status');
  status.append(icon, text);
  line.append(status);
  return line;
}

function render(accounts: readonly AccountStatus[]): void {
  shownServers = accounts.flatMap((account) => (account.server === undefined ? [] : [account.server]));
  serversLabel.textContent = texts.servers(accounts.length);
  serverList.replaceChildren(
    ...accounts.map((account) => {
      const chip = el('span', 'server-item');
      chip.append(el('span', 'server-host', account.server ?? ''));
      if (account.version) chip.append(el('span', 'server-version', `Tixeo ${account.version}`));
      return chip;
    }),
  );
  const several = accounts.length > 1;
  sessionList.replaceChildren(...accounts.map((account) => sessionLine(account, several)));
  const anyIn = accounts.some((account) => account.signedIn);
  const allIn = accounts.length > 0 && accounts.every((account) => account.signedIn);
  step.dataset.state = allIn ? 'done' : 'todo';
  stepTitle.textContent = allIn ? texts.doneTitle : texts.todoTitle;
  stepText.textContent = allIn ? texts.doneText : texts.todoText;
  // Once an account is in, Proton is where to go; once all are, it is the thing to do.
  calendarButton.hidden = !anyIn;
  calendarButton.classList.toggle('primary', allIn);
  calendarButton.classList.toggle('secondary', !allIn);

  if (accounts.length === 0) {
    topBadge.hidden = true;
  } else {
    topBadge.hidden = false;
    topBadge.dataset.state = allIn ? 'ready' : 'out';
    const only = accounts.length === 1 ? accounts[0] : undefined;
    topBadgeText.textContent = allIn
      ? only !== undefined
        ? [only.server ?? '', only.version ?? ''].filter((part) => part !== '').join(' · ')
        : texts.badgeActive(accounts.length)
      : texts.badgeRequired;
  }
}

async function refresh(): Promise<void> {
  if (checking) {
    recheck = true;
    return;
  }
  checking = true;
  recheck = false;
  try {
    const answer = await send({ type: 'accounts' }, LANG);
    if (answer.ok) {
      errorBox.hidden = true;
      render(answer.accounts);
    } else {
      showError(answer.message);
    }
  } finally {
    checking = false;
    if (recheck) {
      recheck = false;
      void refresh();
    }
  }
}

bindServerForm({
  panel: byId<HTMLFormElement>('server-form'),
  form: byId<HTMLFormElement>('server-form'),
  toggle: byId<HTMLButtonElement>('server-toggle'),
  cancel: byId<HTMLButtonElement>('server-cancel'),
  input: byId<HTMLInputElement>('server'),
  error: byId('server-error'),
  lang: LANG,
  existingServers: () => shownServers,
  onAdded: render,
});

calendarButton.addEventListener('click', () => {
  void send({ type: 'openCalendar' }, LANG).then((answer) => {
    if (!answer.ok) showError(answer.message);
  });
});

// A sign-in or sign-out on a Tixeo web client, noticed by the background.
browser.runtime.onMessage.addListener((message: unknown, sender) => {
  if (isBackgroundSender(sender, browser.runtime.id, browser.runtime.getURL('/')) && isAccountsChanged(message)) {
    errorBox.hidden = true;
    render(message.accounts);
  }
  return undefined;
});

// Back from the web client's tab: check, in case the cookie change was missed.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refresh();
});

{
  stepTitle.textContent = texts.todoTitle;
  stepText.textContent = texts.todoText;
  const status = el('span', 'session-status');
  status.append(el('span', 'session-icon spinner'), el('span', 'session-text', texts.checking));
  const pending = el('li', 'session-line');
  pending.dataset.state = 'loading';
  pending.append(status);
  sessionList.replaceChildren(pending);
}
void refresh();
