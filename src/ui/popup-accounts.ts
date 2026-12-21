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
  if (several) row.append(...moreMenu(row, server, texts, onSignIn, onRemove));
  if (account.error !== undefined) row.append(el('p', 'account-error', account.error));
  return row;
}

/** Inline confirmation explaining the consequence before removing a server. */
function showRemoveConfirm(
  row: HTMLLIElement,
  more: HTMLButtonElement,
  server: string,
  texts: PagesMessages['popup'],
  onRemove: (server: string) => void,
): void {
  const existing = row.querySelector<HTMLElement>('.account-confirm');
  if (existing !== null) {
    existing.querySelector<HTMLButtonElement>('button')?.focus();
    return;
  }
  const box = el('div', 'account-confirm');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', texts.removeServer);
  box.append(el('p', 'account-confirm-text', texts.removeServerConfirm(server)));

  const actions = el('div', 'account-confirm-actions');
  const close = (): void => {
    box.remove();
    more.focus();
  };
  const cancel = el('button', 'btn secondary compact', texts.page.cancel);
  cancel.type = 'button';
  cancel.addEventListener('click', close);

  const confirm = el('button', 'btn danger compact', texts.removeConfirmAction);
  confirm.type = 'button';
  confirm.addEventListener('click', () => {
    box.remove();
    onRemove(server);
  });

  actions.append(cancel, confirm);
  box.append(actions);
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  row.append(box);
  cancel.focus();
}

/** The "..." menu of an account: open web client or remove server (with keyboard navigation). */
function moreMenu(
  row: HTMLLIElement,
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
  more.setAttribute('aria-expanded', 'false');
  more.append(strokeIcon(ICON_DOTS, 16, 2.6));
  more.popoverTargetElement = menu;

  let focusOnOpen: 'first' | 'last' = 'first';
  let keepFocusOut = false;

  const items = (): HTMLButtonElement[] => [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

  const hideMenu = (restoreFocus: boolean): void => {
    keepFocusOut = !restoreFocus;
    if (typeof menu.hidePopover === 'function') {
      try {
        menu.hidePopover();
      } catch {
        // Ignore when already closed or unsupported in a test environment.
      }
    }
    more.setAttribute('aria-expanded', 'false');
    if (restoreFocus) more.focus();
  };

  const item = (label: string, run: () => void, danger = false): HTMLButtonElement => {
    const button = el('button', danger ? 'menu-item danger' : 'menu-item', label);
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.addEventListener('click', () => {
      hideMenu(false);
      run();
    });
    return button;
  };
  menu.append(
    item(texts.openWebClient, () => onSignIn(server)),
    item(texts.removeServer, () => showRemoveConfirm(row, more, server, texts, onRemove), true),
  );

  more.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    focusOnOpen = event.key === 'ArrowUp' ? 'last' : 'first';
    if (typeof menu.showPopover === 'function') {
      try {
        menu.showPopover();
      } catch {
        // Fallback when Popover API is unavailable.
      }
    }
    const list = items();
    (focusOnOpen === 'last' ? list.at(-1) : list[0])?.focus();
  });

  menu.addEventListener('keydown', (event) => {
    const list = items();
    if (list.length === 0) return;
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        list[(current + 1 + list.length) % list.length]?.focus();
        break;
      case 'ArrowUp':
        event.preventDefault();
        list[(current - 1 + list.length) % list.length]?.focus();
        break;
      case 'Home':
        event.preventDefault();
        list[0]?.focus();
        break;
      case 'End':
        event.preventDefault();
        list.at(-1)?.focus();
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        hideMenu(true);
        break;
      case 'Tab':
        hideMenu(false);
        break;
    }
  });

  // Under the button, right edges aligned; above it when the popup ends too soon.
  menu.addEventListener('toggle', (event) => {
    const open = (event as ToggleEvent).newState === 'open';
    more.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) {
      const shouldRestore = !keepFocusOut && menu.contains(document.activeElement);
      keepFocusOut = false;
      if (shouldRestore) more.focus();
      return;
    }
    const anchor = more.getBoundingClientRect();
    const below = anchor.bottom + 4;
    const fits = below + menu.offsetHeight + 8 <= window.innerHeight;
    menu.style.top = `${fits ? below : Math.max(8, anchor.top - menu.offsetHeight - 4)}px`;
    menu.style.left = `${Math.max(8, anchor.right - menu.offsetWidth)}px`;
    const list = items();
    (focusOnOpen === 'last' ? list.at(-1) : list[0])?.focus();
    focusOnOpen = 'first';
  });
  return [more, menu];
}
