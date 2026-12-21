import { findEditor, SELECTORS } from '@/src/proton/editor';
import { menuChoices } from '@/src/proton/menu-choices';
import { MENU_ITEM_MARK } from '@/src/proton/probes';
import { createTixeoRosaceSvg } from '@/src/shared/brand';
import type { KnownAccount } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { addTixeoMeeting, CHOICE_TAG } from './follow';
import { isAlive } from './lifecycle';
import { lang, texts } from './page';
import { setKnownServers } from './servers';
import { dropSignIn } from './sign-in';

const ITEM_MARK = MENU_ITEM_MARK;

// ---- Accounts --------------------------------------------------------------
//
// One entry in the menu per Tixeo server the user added, and per profile on an
// account with several (src/proton/menu-choices.ts); just "Tixeo meeting" in
// the common case. The list, whether each account was signed in and its
// profiles, as last checked, come from the background without calling any
// server; they are asked again each time the menu opens.

let accounts: readonly KnownAccount[] = [];

/** Removes every menu entry injected by this script (on update / invalidation). */
export function removeMenuItems(): void {
  for (const item of document.querySelectorAll(`[${ITEM_MARK}]`)) item.remove();
}

export async function refreshAccounts(): Promise<void> {
  const answer = await send({ type: 'knownAccounts' }, lang());
  if (!isAlive() || !answer.ok) return;
  const changed = JSON.stringify(answer.accounts) !== JSON.stringify(accounts);
  accounts = answer.accounts;
  setKnownServers(accounts.map((account) => account.server));
  if (!changed) return;
  // Redraw an open menu with the fresh list.
  removeMenuItems();
  injectMenuItem();
}

export function injectMenuItem(): void {
  if (!isAlive()) return;
  const menu = document.querySelector<HTMLElement>(SELECTORS.conferenceMenu);
  if (menu === null || menu.querySelector(`[${ITEM_MARK}]`) !== null) return;
  // Only the event editor's menu: the same component could appear elsewhere.
  if (findEditor() === null) return;
  const list = menu.querySelector('ul');
  const model = list?.querySelector('li');
  if (list === null || list === undefined || model === null || model === undefined) return;
  // The menu has just opened: the user is choosing again. What the last choice
  // left on screen goes (it would cover the menu's last entries), and so does a
  // creation still waiting for its sign-in, on another server perhaps.
  dropSignIn(CHOICE_TAG);

  const choices = menuChoices(accounts, texts());
  if (choices.length > 1) {
    const heading = document.createElement('li');
    heading.setAttribute(ITEM_MARK, 'heading');
    heading.setAttribute('role', 'presentation');
    heading.style.cssText =
      'padding: 6px 14px 3px; font-size: 0.75rem; font-weight: 600; color: var(--text-weak, inherit); pointer-events: none; user-select: none;';
    heading.textContent = texts().menuItem;
    list.append(heading);
  }

  for (const choice of choices) {
    // A copy of Proton's own entry, so it inherits their layout and theme.
    const item = model.cloneNode(true) as HTMLLIElement;
    item.setAttribute(ITEM_MARK, choice.server ?? '');
    const button = item.querySelector('button');
    const label = button?.querySelector('div');
    if (button === null || button === undefined || label === null || label === undefined) return;
    if (choice.ariaLabel !== undefined) button.setAttribute('aria-label', choice.ariaLabel);
    const iconClass = label.querySelector('svg')?.getAttribute('class') ?? '';
    const icon = tixeoIcon(iconClass);
    const text = document.createElement('span');
    text.style.minWidth = '0';
    text.style.display = 'flex';
    text.style.flexDirection = 'column';
    text.style.alignItems = 'flex-start';
    text.style.lineHeight = '1.3';
    const primary = document.createElement('span');
    primary.textContent = choice.label;
    if (choice.monoLabel === true) {
      primary.style.fontFamily = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
      primary.style.fontSize = '0.92em';
    }
    text.append(primary);
    if (choice.detail !== undefined) {
      const sub = document.createElement('span');
      sub.textContent = choice.detail;
      sub.style.fontSize = '0.82em';
      sub.style.color = 'var(--text-weak, inherit)';
      text.append(sub);
    }
    label.replaceChildren(icon, text);
    // Proton's entry is one line high, and its `flex` wraps: a long label
    // went under the icon and over the next entry. The icon stays on the left,
    // the label stacks beside it, and the entry grows with it.
    label.style.flexWrap = 'nowrap';
    label.style.alignItems = 'center';
    icon.style.flexShrink = '0';
    button.style.height = 'auto';
    button.style.minHeight = 'var(--h-custom, 3.125rem)';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Only the user's own click, while this script instance is still alive.
      if (!event.isTrusted || !isAlive()) return;
      void addTixeoMeeting(choice.server, choice.profileId);
    });
    list.append(item);
  }
  // A sign-in or a server added since the last look shows at the next opening.
  void refreshAccounts();
}

/** Tixeo 5-person rosace sized like Proton's menu icons (adapts to light & dark themes). */
function tixeoIcon(className: string): SVGSVGElement {
  return createTixeoRosaceSvg({
    className: className === '' ? 'icon-size-4' : className,
    secondaryFill: 'currentColor',
  });
}
