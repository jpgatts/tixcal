import { cardTimes, SELECTORS } from '@/src/proton/editor';
import { readCardTimes, readEventJoin, readViewZone } from '@/src/proton/frequency-reader';
import { type EventTimes, isJoinTime, trustedLink, viewInstant } from '@/src/proton/join';
import { meetingLinkFrom } from '@/src/proton/meeting-text';
import { showToast } from '@/src/proton/toast';
import { isAlive } from './lifecycle';
import { texts } from './page';
import { knownServers } from './servers';

// ---- "Join meeting" --------------------------------------------------------
//
// From a few minutes before an event with a Tixeo block starts until it ends
// (src/proton/join.ts), its card gets "Join meeting" and "Copy link"
// under its title, and its block in the week or day grid gets a
// "Join" pill. Outside that window nothing is added. Re-checked on every
// change of the page and every few seconds, so the buttons come and go on
// their own while the calendar stays open.
//
// The card's link and times are read from its DOM (the description's block,
// the `<time datetime>` of its header); the grid's from Proton's React state
// (src/proton/react-model.ts `findEventJoin`), since a block only shows the
// title and the times.

/** Marks the elements we add, to find and remove them. */
const MARK = 'data-tixcal-join';
/** A timed event's block in the week and day views (measured 2026-12-14). */
const GRID_EVENT = '.calendar-eventcell';
const CARD_HEADER = '.eventpopover-header';
/** Below this width, the pill shows its icon only. */
const PILL_TEXT_MIN_WIDTH = 120;
/**
 * How long a grid block's reading is kept. Its key (title, time, position)
 * does not change when only the description does, say when a Tixeo meeting is
 * added to an event or taken off it: read again now and then all the same.
 */
const BLOCK_READING_MS = 10_000;

interface Known {
  /** What the cached reading was taken from: read again when it changes. */
  readonly key: string;
  /** When it was taken (ms). */
  readonly at: number;
  readonly link: string | null;
  readonly times: EventTimes | null;
}

/** Last reading of each card and grid block, so that Proton's state is not asked on every frame. */
const readings = new WeakMap<Element, Known>();

/** What we added to a card or a block, kept by reference (the page could plant a look-alike). */
const added = new WeakMap<Element, { readonly host: HTMLElement; readonly link: string; compact?: boolean }>();

export function refreshJoin(now = Date.now()): void {
  if (!isAlive()) return;
  guardPills();
  // Read phase: measure all grid blocks' clientWidth before any DOM writes
  // so multiple blocks never trigger interleaved layout reflows.
  const toDrop: Element[] = [];
  const toMount: { readonly block: HTMLElement; readonly link: string; readonly compact: boolean }[] = [];
  for (const block of document.querySelectorAll(GRID_EVENT)) {
    const update = planBlock(block, now);
    if (update === 'drop') toDrop.push(block);
    else if (update !== null) toMount.push(update);
  }
  // Write phase: update card and grid blocks together.
  const card = document.querySelector(SELECTORS.card);
  if (card !== null) showOnCard(card, now);
  for (const block of toDrop) drop(block);
  for (const { block, link, compact } of toMount) {
    drop(block);
    const host = pill(link, compact);
    block.append(host);
    added.set(block, { host, link, compact });
  }
}

/** Removes everything this file added (the script is going away). */
export function removeJoin(): void {
  for (const host of document.querySelectorAll(`[${MARK}]`)) host.remove();
  for (const type of KEPT_FROM_PROTON) window.removeEventListener(type, onPillEvent, true);
  guarded = false;
}

// ---- The card ---------------------------------------------------------------

function showOnCard(card: Element, now: number): void {
  const key = card.textContent ?? '';
  let known = readings.get(card);
  if (known?.key !== key) {
    const link = meetingLinkFrom(key);
    // From Proton's state; else from the card's header, in the view's zone.
    const fromState = link === null ? null : readCardTimes(card);
    const zone = link === null || fromState !== null ? null : readViewZone(card);
    known = { key, at: now, link, times: link === null ? null : (fromState ?? cardTimes(card, zone)) };
    // Neither the state nor the view's zone readable yet (the page script not
    // there): the browser's zone stands in for now, and all is asked again next time.
    if (link === null || fromState !== null || zone !== null) readings.set(card, known);
  }
  const link = joinable(known, now);
  const header = card.querySelector(CARD_HEADER);
  if (link === null || header === null) {
    drop(card);
    return;
  }
  const current = added.get(card);
  if (current?.host.isConnected && current.link === link) return;
  drop(card);
  const host = cardButtons(link);
  header.after(host);
  added.set(card, { host, link });
}

// ---- The grid ---------------------------------------------------------------

function planBlock(
  block: Element,
  now: number,
): 'drop' | { readonly block: HTMLElement; readonly link: string; readonly compact: boolean } | null {
  // Over, as Proton drew it; or still being decrypted.
  if (block.classList.contains('isPast') || !block.classList.contains('isLoaded')) {
    return added.has(block) ? 'drop' : null;
  }
  const key = `${block.textContent ?? ''}|${block.getAttribute('style') ?? ''}`;
  let known = readings.get(block);
  if (known?.key !== key || now - known.at >= BLOCK_READING_MS) {
    const join = readEventJoin(block);
    if (join === null) {
      // Unreadable (the page script not there yet): asked again next time,
      // the last reading kept meanwhile if the block has not changed.
      if (known?.key !== key) return added.has(block) ? 'drop' : null;
    } else {
      const times = { start: viewInstant(join.start, join.tzid), end: viewInstant(join.end, join.tzid) };
      known = {
        key,
        at: now,
        link: join.link,
        times: Number.isFinite(times.start) && Number.isFinite(times.end) ? times : null,
      };
      readings.set(block, known);
    }
  }
  const link = joinable(known, now);
  if (link === null || !(block instanceof HTMLElement)) {
    return added.has(block) ? 'drop' : null;
  }
  const compact = block.clientWidth < PILL_TEXT_MIN_WIDTH;
  const current = added.get(block);
  if (current?.host.isConnected && current.link === link && current.compact === compact) return null;
  return { block, link, compact };
}

// ---- Shared -----------------------------------------------------------------

function joinable(known: Known, now: number): string | null {
  if (known.times === null || !isJoinTime(known.times, now)) return null;
  return trustedLink(known.link, knownServers());
}

function drop(container: Element): void {
  added.get(container)?.host.remove();
  added.delete(container);
}

function open(link: string): void {
  window.open(link, '_blank', 'noopener,noreferrer');
}

async function copy(link: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(link);
    if (isAlive()) showToast('success', texts().join.copied);
  } catch {
    if (isAlive()) showToast('warn', texts().join.copyFailed);
  }
}

/**
 * Proton must not see what happens on our buttons: a press on a grid block
 * starts dragging it, a click or Enter opens its card. On the card, stopping
 * them on our element is enough. On a grid block it is not: Proton reacts
 * before, in the capture phase (measured 2026-12-14, a click on the pill
 * opened the card). So pill events are caught on `window`, in the capture
 * phase, where every event passes first, and go no further; the pill's click
 * is handled there.
 */
const KEPT_FROM_PROTON = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup'];

/** Each pill's link, by its host: the element the page sees as the target of an event in it. */
const pillLinks = new WeakMap<EventTarget, string>();
let guarded = false;

function guardPills(): void {
  if (guarded) return;
  guarded = true;
  for (const type of KEPT_FROM_PROTON) window.addEventListener(type, onPillEvent, true);
}

/**
 * Escape is Proton's, even on our buttons: it closes the card (measured live,
 * 2026-12-14: once "Copy link" had focus, Escape no longer did).
 */
function isEscape(event: Event): boolean {
  return event instanceof KeyboardEvent && event.key === 'Escape';
}

function onPillEvent(event: Event): void {
  if (isEscape(event)) return;
  const target = event.target;
  if (target === null) return;
  const link = pillLinks.get(target);
  if (link === undefined) return;
  event.stopImmediatePropagation();
  if (event.type !== 'click') return;
  event.preventDefault();
  // Only the user's own click (or Enter on the focused pill).
  if (event.isTrusted) open(link);
}

function host(tag: 'div' | 'span', css: string): { host: HTMLElement; root: ShadowRoot } {
  const element = document.createElement(tag);
  element.setAttribute(MARK, '');
  for (const type of KEPT_FROM_PROTON) {
    element.addEventListener(type, (event) => {
      if (!isEscape(event)) event.stopPropagation();
    });
  }
  // Closed: the page can neither read the link nor click for the user.
  const root = element.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = css;
  root.append(style);
  return { host: element, root };
}

function button(className: string, label: string, icon: SVGSVGElement, run: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  const text = document.createElement('span');
  text.textContent = label;
  node.append(icon, text);
  node.addEventListener('click', (event) => {
    event.preventDefault();
    // Only the user's own click.
    if (event.isTrusted) run();
  });
  return node;
}

/** Orange for the one thing to do; the rest follows Proton's theme through its CSS variables. */
const BUTTON_CSS = `
  :host {
    --tixcal-accent: #ee861f;
    --tixcal-accent-hover: #f59432;
    --tixcal-accent-fg: #1e1202;
    --tixcal-pill-shadow: 0 1px 2px rgba(15, 20, 32, 0.25);
  }
  button {
    font: inherit; font-weight: 600; cursor: pointer; border-radius: 8px; border: 1px solid transparent;
    display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap;
    transition: background-color .12s ease;
  }
  button:focus-visible { outline: 2px solid var(--tixcal-accent); outline-offset: 2px; }
  svg { flex: none; }
  /* Dark ink on the orange: white there is under 3:1. */
  .join { color: var(--tixcal-accent-fg); background: var(--tixcal-accent); border-color: var(--tixcal-accent); }
  .join:hover { background: var(--tixcal-accent-hover); border-color: var(--tixcal-accent-hover); }
`;

const CARD_CSS = `
  ${BUTTON_CSS}
  :host { display: block; margin: 0 0 1rem; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  button { font-size: 14px; padding: 8px 14px; }
  .join { flex: 1 1 auto; }
  .copy {
    color: var(--text-norm, #0c0c14); background: var(--background-norm, #ffffff);
    border-color: var(--border-norm, #d1cfd9);
  }
  .copy:hover { background: var(--interaction-default-hover, #f0eff4); }
  .join svg, .copy svg { width: 16px; height: 16px; }
`;

function cardButtons(link: string): HTMLElement {
  const { host: element, root } = host('div', CARD_CSS);
  const row = document.createElement('div');
  row.className = 'row';
  row.append(
    button('join', texts().join.button, camera(), () => open(link)),
    button('copy', texts().join.copy, clipboard(), () => void copy(link)),
  );
  root.append(row);
  return element;
}

const PILL_CSS = `
  ${BUTTON_CSS}
  :host {
    position: absolute; top: clamp(0px, calc((100% - 24px) / 2), 2px); right: 2px; z-index: 1;
    height: 24px; min-height: 24px; min-width: 24px; display: flex; align-items: center;
  }
  button {
    height: 24px; min-height: 24px; min-width: 24px; font-size: 12px; line-height: 1; gap: 4px;
    padding: 0 9px 0 7px; border-radius: 999px;
    box-shadow: var(--tixcal-pill-shadow);
  }
  button.compact { padding: 0; width: 24px; }
  button.compact span { display: none; }
  svg { width: 13px; height: 13px; max-height: 100%; }
`;

function pill(link: string, compact: boolean): HTMLElement {
  const { host: element, root } = host('span', PILL_CSS);
  // Its click never reaches it: `onPillEvent` opens the link.
  const node = button(compact ? 'join compact' : 'join', texts().join.pill, camera(), () => undefined);
  node.title = texts().join.pillTitle;
  node.setAttribute('aria-label', texts().join.pillTitle);
  root.append(node);
  pillLinks.set(element, link);
  return element;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(paths: readonly string[], strokeWidth: number): SVGSVGElement {
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', '0 0 16 16');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('fill', 'none');
  node.setAttribute('stroke', 'currentColor');
  node.setAttribute('stroke-width', String(strokeWidth));
  node.setAttribute('stroke-linecap', 'round');
  node.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    node.append(path);
  }
  return node;
}

/** A video camera. */
function camera(): SVGSVGElement {
  return svg(['M2.5 4h7a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M10.5 7l4-2.2v6.4l-4-2.2'], 1.6);
}

/** Two sheets, the copy icon. */
function clipboard(): SVGSVGElement {
  return svg(
    ['M6.3 5h6.4c.7 0 1.3.6 1.3 1.3v6.4c0 .7-.6 1.3-1.3 1.3H6.3c-.7 0-1.3-.6-1.3-1.3V6.3C5 5.6 5.6 5 6.3 5z', 'M3 10.5V3.8c0-.7.6-1.3 1.3-1.3H11'],
    1.5,
  );
}
