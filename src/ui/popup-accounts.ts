// Account list rows and per-account Popover menu for the popup.

import { initialsFor } from '@/src/shared/brand';
import type { PagesMessages } from '@/src/shared/i18n/pages';
import type { AccountStatus } from '@/src/shared/messages';
import { el, strokeIcon } from './dom';

const ICON_DOTS = 'M3.5 8h.01M8 8h.01M12.5 8h.01';

let menuCount = 0;

export interface AccountListActions {
  readonly texts: PagesMessages['popup'];
  readonly onSignIn: (server: string) => void;
  readonly onRemove: (server: string) => void;
}

/**
 * One account that is signed out is the band's business (its button, its
 * explanation): the list then has nothing to add. With several, each has its
 * row, its sign-in and its menu.
 */
export function renderAccountsList(
  accountList: HTMLUListElement,
  accounts: readonly AccountStatus[] | null,
  actions: AccountListActions,
): void {
  const known = accounts ?? [];
  const several = known.length > 1;
  const rows = known.filter((account) => several || account.signedIn).map((account) => accountRow(account, several, actions));
  accountList.replaceChildren(...rows);
  accountList.hidden = rows.length === 0;
}

function accountRow(account: AccountStatus, several: boolean, actions: AccountListActions): HTMLLIElement {
  const { texts, onSignIn, onRemove } = actions;
  const server = account.server ?? '';
  const row = el('li', 'account');
  row.dataset.state = account.signedIn ? 'signed-in' : account.error !== undefined ? 'failed' : 'signed-out';

  const avatar = el('span', 'avatar', account.signedIn ? initialsFor(account.fullName, account.username) : '?');
  avatar.setAttribute('aria-hidden', 'true');

  const who = el('div', 'who');
  const email = account.username?.trim() ?? '';
  const serverLine = [server, account.version ?? ''].filter((part) => part !== '').join(' · ');
  if (account.signedIn) {
    const name = account.fullName?.trim() || email || texts.account;
    who.append(el('p', 'who-name', name));
    // With several accounts the server tells them apart; the address is a hover away.
    const meta = el('p', 'who-meta', several ? serverLine : email === name ? serverLine : email);
    if (several && email !== '') meta.title = email;
    who.append(meta);
  } else {
    who.append(el('p', 'who-name', server));
    const state = account.error === undefined ? texts.ends.signedOut : texts.ends.failed;
    who.append(el('p', 'who-meta', [state, account.version ?? ''].filter((part) => part !== '').join(' · ')));
  }
  row.append(avatar, who);

  if (!account.signedIn && account.error === undefined) {
    const button = el('button', 'btn primary compact', texts.signInShort);
    button.type = 'button';
    button.addEventListener('click', () => onSignIn(server));
    row.append(button);
  }
  if (several) row.append(...moreMenu(server, texts, onSignIn, onRemove));
  if (account.error !== undefined) row.append(el('p', 'account-error', account.error));
  return row;
}

/** The "..." menu of an account: open web client or remove server. */
function moreMenu(
  server: string,
  texts: PagesMessages['popup'],
  onSignIn: (server: string) => void,
  onRemove: (server: string) => void,
): [HTMLButtonElement, HTMLDivElement] {
  const menu = el('div', 'menu');
  menu.id = `account-menu-${++menuCount}`;
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');

  const more = el('button', 'more');
  more.type = 'button';
  more.setAttribute('aria-label', texts.more(server));
  more.setAttribute('aria-haspopup', 'menu');
  more.append(strokeIcon(ICON_DOTS, 16, 2.6));
  more.popoverTargetElement = menu;

  const item = (label: string, run: () => void, danger = false): HTMLButtonElement => {
    const button = el('button', danger ? 'menu-item danger' : 'menu-item', label);
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.addEventListener('click', () => {
      menu.hidePopover();
      run();
    });
    return button;
  };
  menu.append(
    item(texts.openWebClient, () => onSignIn(server)),
    item(texts.removeServer, () => onRemove(server), true),
  );

  // Under the button, right edges aligned; above it when the popup ends too soon.
  menu.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return;
    const anchor = more.getBoundingClientRect();
    const below = anchor.bottom + 4;
    const fits = below + menu.offsetHeight + 8 <= window.innerHeight;
    menu.style.top = `${fits ? below : Math.max(8, anchor.top - menu.offsetHeight - 4)}px`;
    menu.style.left = `${Math.max(8, anchor.right - menu.offsetWidth)}px`;
    menu.querySelector<HTMLButtonElement>('button')?.focus();
  });
  return [more, menu];
}
