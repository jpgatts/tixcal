// A small status bubble shown over Proton Calendar.
//
// Proton's own notification system is not reachable from an extension, so this
// is ours, in a shadow root so neither stylesheet leaks into the other.

import fontData from '@/assets/fonts/plus-jakarta-sans-latin.woff2?inline';
import { commonMessagesFor, documentLang, splitSaid } from '@/src/shared/i18n/core';
import { SELECTORS } from './editor';
import { type Box, EDGE, placeToast } from './toast-place';

/**
 * What a message is about: something under way, something done, something not
 * done or worth knowing, something that failed. The icon says which.
 */
export type ToastKind = 'busy' | 'success' | 'warn' | 'error';

export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

const HOST_ID = 'tixcal-toast-host';

/**
 * The extension's typeface, carried in the script (assets/fonts, OFL). Loaded
 * from bytes, not a URL: no request for Proton's CSP to refuse, nothing to make
 * web-accessible. Under a name of its own, so it never replaces a page font.
 */
const FONT_FAMILY = 'TixCal Plus Jakarta Sans';

const STYLE = `
  :host {
    all: initial;
    --tixcal-toast-bg: linear-gradient(180deg, #242f47 0%, #1a2235 100%);
    --tixcal-toast-fg: #ffffff;
    --tixcal-toast-muted: #bac6de;
    --tixcal-toast-border: rgba(255, 255, 255, 0.13);
    --tixcal-toast-shadow: 0 2px 6px rgba(10, 15, 28, 0.28), 0 14px 36px rgba(10, 15, 28, 0.42);
    --tixcal-accent: #ee861f;
    --tixcal-accent-hover: #f69738;
    --tixcal-accent-fg: #1e1202;
    --tixcal-ok: #34d399;
    --tixcal-ok-fg: #062519;
    --tixcal-error: #f87171;
    --tixcal-error-fg: #3a1018;
    --tixcal-error-bg: linear-gradient(180deg, #3a2430 0%, #281923 100%);
    --tixcal-error-border: rgba(248, 113, 113, 0.3);
    --tixcal-error-muted: #e6c9d0;
    --tixcal-action-bg: rgba(255, 255, 255, 0.1);
    --tixcal-action-hover: rgba(255, 255, 255, 0.2);
    --tixcal-action-border: rgba(255, 255, 255, 0.2);
    --tixcal-spinner-track: rgba(255, 255, 255, 0.22);
  }
  .toast {
    /* Where it goes: set by place() (./toast-place.ts), away from Proton's editor. */
    position: fixed; z-index: 2147483647;
    left: var(--left, 50%); right: var(--right, auto); top: var(--top, auto); bottom: var(--bottom, 24px);
    transform: translateX(var(--shift, -50%));
    width: var(--width, 440px); max-width: calc(100vw - 32px); box-sizing: border-box;
    display: flex; gap: 12px; align-items: flex-start;
    padding: 12px 12px 12px 15px; border-radius: 12px; overflow: hidden;
    font: 14px/1.45 "${FONT_FAMILY}", system-ui, -apple-system, "Segoe UI", sans-serif;
    color: var(--tixcal-toast-fg); background: var(--tixcal-toast-bg);
    border: 1px solid var(--tixcal-toast-border);
    box-shadow: var(--tixcal-toast-shadow);
    -webkit-font-smoothing: antialiased;
  }
  .toast::before {
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
    background: var(--tixcal-accent); pointer-events: none;
  }
  .toast[data-enter] { animation: enter .28s cubic-bezier(0.16, 1, 0.3, 1); }
  @keyframes enter {
    from { opacity: 0; transform: translate(var(--shift, -50%), 10px) scale(.98); }
  }
  .toast[data-kind="success"]::before { background: var(--tixcal-ok); }
  .toast[data-kind="warn"]::before,
  .toast[data-kind="busy"]::before { background: var(--tixcal-accent); }
  .toast[data-kind="error"] {
    background: var(--tixcal-error-bg);
    border-color: var(--tixcal-error-border);
  }
  .toast[data-kind="error"]::before { background: var(--tixcal-error); }
  .mark {
    flex: none; width: 20px; height: 20px; box-sizing: border-box; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
  }
  .mark svg { width: 12px; height: 12px; }
  .toast[data-kind="success"] .mark { background: var(--tixcal-ok); color: var(--tixcal-ok-fg); }
  .toast[data-kind="warn"] .mark { background: var(--tixcal-accent); color: var(--tixcal-accent-fg); }
  .toast[data-kind="error"] .mark { background: var(--tixcal-error); color: var(--tixcal-error-fg); }
  .toast[data-kind="busy"] .mark {
    width: 18px; height: 18px; margin: 1px;
    border: 2px solid var(--tixcal-spinner-track); border-top-color: var(--tixcal-accent);
    animation: spin .8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .body { flex: 1; min-width: 0; padding-top: 1px; }
  .title { font-weight: 700; letter-spacing: -0.01em; }
  /* Tinted from the navy, not grey: the second voice on a colored surface. */
  .next { margin-top: 2px; font-size: 13px; line-height: 1.48; color: var(--tixcal-toast-muted); overflow-wrap: anywhere; white-space: pre-line; }
  .toast[data-kind="error"] .next { color: var(--tixcal-error-muted); }
  .next + .next { margin-top: 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  button { font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; border-radius: 8px; }
  button:focus-visible { outline: 2px solid var(--tixcal-accent); outline-offset: 2px; }
  .action {
    color: var(--tixcal-toast-fg);
    background: var(--tixcal-action-bg);
    border: 1px solid var(--tixcal-action-border);
    padding: 6px 12px;
    transition: background-color .15s ease;
  }
  .action:hover { background: var(--tixcal-action-hover); }
  /* Dark ink on the orange: white there is under 3:1. */
  .action.primary { color: var(--tixcal-accent-fg); font-weight: 700; background: var(--tixcal-accent); border-color: var(--tixcal-accent); }
  .action.primary:hover { background: var(--tixcal-accent-hover); border-color: var(--tixcal-accent-hover); }
  .close {
    flex: none; display: flex; align-items: center; justify-content: center;
    width: 24px; height: 24px; margin: -2px -2px 0 0; padding: 0;
    color: var(--tixcal-toast-muted); background: none; border: 0; border-radius: 6px;
    transition: background-color .15s ease, color .15s ease;
  }
  .close:hover { color: var(--tixcal-toast-fg); background: var(--tixcal-action-bg); }
  .sr-only {
    position: fixed; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .toast[data-enter] { animation: none; }
    .toast[data-kind="busy"] .mark { animation-duration: 2.4s; }
  }
`;

/** How long a message that asks nothing stays: long enough to read its two lines. */
const DONE_MS = 6000;
/** The same with an action button ("Remove meeting"): time to change one's mind. */
const DONE_WITH_ACTION_MS = 12_000;

let hideTimer: ReturnType<typeof setTimeout> | undefined;
let autoHideRemaining = 0;
let autoHideStartedAt = 0;
let pointerInside = false;
let focusInside = false;
let currentTag: string | undefined;
let currentOnClose: (() => void) | undefined;
let currentOnReplace: (() => void) | undefined;
let currentCritical = false;
/** The buttons of the message shown, in order: what Tab goes through. */
let currentButtons: HTMLButtonElement[] = [];
/** Where the focus was before the shortcut brought it here: where Escape takes it back. */
let returnFocus: HTMLElement | null = null;

function clearAutoHide(): void {
  clearTimeout(hideTimer);
  hideTimer = undefined;
  autoHideRemaining = 0;
  autoHideStartedAt = 0;
  pointerInside = false;
  focusInside = false;
}

function startAutoHide(ms: number): void {
  clearTimeout(hideTimer);
  hideTimer = undefined;
  autoHideRemaining = ms;
  if (ms <= 0 || pointerInside || focusInside) return;
  autoHideStartedAt = Date.now();
  hideTimer = setTimeout(() => {
    hideTimer = undefined;
    autoHideRemaining = 0;
    hideToast();
  }, ms);
}

function pauseAutoHide(): void {
  if (hideTimer === undefined) return;
  clearTimeout(hideTimer);
  hideTimer = undefined;
  autoHideRemaining = Math.max(0, autoHideRemaining - (Date.now() - autoHideStartedAt));
}

function resumeAutoHide(): void {
  if (hideTimer !== undefined || autoHideRemaining <= 0 || pointerInside || focusInside) return;
  startAutoHide(autoHideRemaining);
}

function announce(live: HTMLElement, text: string): void {
  // Screen readers ignore identical text writes on a live region: alternate a
  // trailing zero-width space when the same message repeats consecutively.
  live.textContent = live.textContent === text ? `${text}\u200B` : text;
}

/**
 * Shows a message over the page, replacing the one before it.
 *
 * `message` is a title, or a title and what follows (src/shared/i18n.ts
 * `said`); `detail` comes after, on its own line: the reason of a failure, a
 * link to copy. The first action is the main one.
 *
 * Something done goes away by itself; something not done, a failure or a wait
 * stays until closed. `onClose` runs when the user closes it, `onReplace` runs
 * when another toast replaces it, and `closable` gives a busy message the close
 * button it does not have otherwise. Transient toasts (`success`, or plain
 * `warn` without actions) do not overwrite an active `error` or `critical`
 * toast unless `force` is true.
 */
export function showToast(
  kind: ToastKind,
  message: string,
  options: {
    detail?: string | undefined;
    actions?: readonly ToastAction[];
    tag?: string;
    closable?: boolean;
    onClose?: () => void;
    onReplace?: () => void;
    critical?: boolean;
    force?: boolean;
  } = {},
): void {
  const hasActions = options.actions !== undefined && options.actions.length > 0;
  const incomingCritical = kind === 'error' || options.critical === true;
  const existing = toastRoot?.root.querySelector('.toast') != null;
  const transient = (kind === 'success' || (kind === 'warn' && !hasActions && !incomingCritical)) && options.force !== true;
  if (existing && currentCritical && transient) return;

  const replaced = currentOnReplace;
  currentOnReplace = undefined;
  if (existing) replaced?.();

  const { root, slot, live } = shadowParts();
  loadFont();
  // Rises in only when nothing was shown: a busy toast turning into its result stays put.
  const entering = slot.querySelector('.toast') === null;
  // The keyboard was on the message it replaces: it stays on this one.
  const hadFocus = hasFocus();
  clearAutoHide();
  currentTag = options.tag;
  currentOnClose = options.onClose;
  currentOnReplace = options.onReplace;
  currentCritical = incomingCritical;
  currentButtons = [];

  const toast = element('div', 'toast');
  toast.dataset.kind = kind;
  if (entering) toast.dataset.enter = '';

  const mark = element('div', 'mark');
  if (kind === 'success') mark.append(icon('M3.5 8.5l3 3 6-7', 2.4));
  else if (kind === 'warn' || kind === 'error') mark.append(icon('M8 3.5v5.5M8 12.5v.01', 2.4));
  toast.append(mark);

  const { title, next } = splitSaid(message);
  const body = element('div', 'body');
  const heading = element('div', 'title');
  heading.textContent = title;
  body.append(heading);
  for (const text of [next, options.detail ?? '']) {
    if (text === '') continue;
    const line = element('div', 'next');
    line.textContent = text;
    body.append(line);
  }
  if (options.actions !== undefined && hasActions) {
    const actions = element('div', 'actions');
    options.actions.forEach((action, index) => {
      // Only a message that asks for something has an orange button.
      const main = index === 0 && (kind === 'warn' || kind === 'error');
      const button = element('button', main ? 'action primary' : 'action');
      button.type = 'button';
      button.textContent = action.label;
      button.addEventListener('click', () => {
        action.run();
      });
      actions.append(button);
      currentButtons.push(button);
    });
    body.append(actions);
  }
  toast.append(body);

  if (kind !== 'busy' || options.closable === true) {
    const close = element('button', 'close');
    close.type = 'button';
    close.setAttribute('aria-label', commonMessagesFor(documentLang()).close);
    close.append(icon('M4.5 4.5l7 7M11.5 4.5l-7 7', 1.6));
    close.addEventListener('click', () => {
      const onClose = currentOnClose;
      hideToast();
      onClose?.();
    });
    toast.append(close);
    currentButtons.push(close);
  }

  // Pause auto-dismiss while the pointer hovers or keyboard focus sits in the toast (WCAG 2.2.1).
  toast.addEventListener('mouseenter', () => {
    pointerInside = true;
    pauseAutoHide();
  });
  toast.addEventListener('mouseleave', () => {
    pointerInside = false;
    resumeAutoHide();
  });
  toast.addEventListener('focusin', () => {
    focusInside = true;
    pauseAutoHide();
  });
  toast.addEventListener('focusout', (event) => {
    const related = (event as FocusEvent).relatedTarget;
    if (related instanceof Node && toast.contains(related)) return;
    focusInside = false;
    resumeAutoHide();
  });

  slot.replaceChildren(toast);
  const spoken = [title, next, options.detail ?? ''].filter((part) => part !== '').join(' — ');
  announce(live, spoken);
  placed = '';
  naturalSize = null;
  lastGeometry = '';
  lastViewportWidth = 0;
  repositionToast();
  if (currentButtons.length > 0) guardKeyboard();
  else unguardKeyboard();
  if (hadFocus) {
    if (currentButtons.length > 0) {
      focusInside = true;
      currentButtons[0]?.focus();
    } else {
      giveFocusBack();
    }
  }
  if (kind === 'success') startAutoHide(hasActions ? DONE_WITH_ACTION_MS : DONE_MS);
  void root;
}

/** The placement last applied, so that an unchanged one is not written again. */
let placed = '';
/** Cached natural size of the current toast, invalidated on new toast or viewport width change. */
let naturalSize: { readonly width: number; readonly height: number } | null = null;
/** Last viewport + obstacle geometry, so unchanged frames skip layout reads/writes. */
let lastGeometry = '';
let lastViewportWidth = 0;

/**
 * Puts the message where it covers none of Proton's editor, prompts or card
 * (./toast-place.ts). Called when it is shown, and on each change of the page:
 * an editor may open under a message already there.
 */
export function repositionToast(): void {
  const toast = toastRoot?.root.querySelector<HTMLElement>('.toast');
  if (toast === null || toast === undefined) return;
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const boxes = obstacles();
  const geometry = `${screen.width}x${screen.height}|${boxes.map((b) => `${b.left},${b.top},${b.right},${b.bottom}`).join(';')}`;
  if (naturalSize !== null && geometry === lastGeometry) return;
  if (naturalSize === null || screen.width !== lastViewportWidth) {
    // Its own size, as the style alone would make it.
    const own = toast.style.getPropertyValue('--width');
    if (own !== '') toast.style.removeProperty('--width');
    const size = { width: toast.offsetWidth, height: toast.offsetHeight };
    if (own !== '') toast.style.setProperty('--width', own);
    if (size.width === 0) return;
    naturalSize = size;
    lastViewportWidth = screen.width;
  }
  lastGeometry = geometry;
  const place = placeToast(screen, naturalSize, boxes);
  const key = `${place.x} ${place.y} ${place.width ?? ''}`;
  if (key === placed) return;
  placed = key;
  const vars: Record<string, string> = {
    '--left': place.x === 'left' ? `${EDGE.side}px` : place.x === 'center' ? '50%' : 'auto',
    '--right': place.x === 'right' ? `${EDGE.side}px` : 'auto',
    '--shift': place.x === 'center' ? '-50%' : '0px',
    '--top': place.y === 'top' ? `${EDGE.top}px` : 'auto',
    '--bottom': place.y === 'bottom' ? `${EDGE.bottom}px` : 'auto',
  };
  for (const [name, value] of Object.entries(vars)) toast.style.setProperty(name, value);
  if (place.width === undefined) toast.style.removeProperty('--width');
  else toast.style.setProperty('--width', `${place.width}px`);
}

/** What the message must not cover: Proton's dialogs (editor, prompts) and popovers (quick editor, card). */
function obstacles(): Box[] {
  const found: Box[] = [];
  for (const element of document.querySelectorAll(`${SELECTORS.dialog}, ${SELECTORS.card}`)) {
    // Should a dialog span the screen as a backdrop, its box is its container.
    const target = element.querySelector('.modal-two-dialog-container') ?? element;
    const rect = target.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) found.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
  }
  return found;
}

export function hideToast(tag?: string): void {
  if (tag !== undefined && currentTag !== tag) return;
  clearAutoHide();
  if (hasFocus()) giveFocusBack();
  currentTag = undefined;
  currentOnClose = undefined;
  currentOnReplace = undefined;
  currentCritical = false;
  currentButtons = [];
  placed = '';
  naturalSize = null;
  lastGeometry = '';
  lastViewportWidth = 0;
  toastRoot?.slot.replaceChildren();
  if (toastRoot !== undefined) toastRoot.live.textContent = '';
  unguardKeyboard();
}

/** Removes the toast and its shadow host from the DOM (the script is going away). */
export function disposeToast(): void {
  hideToast();
  toastRoot?.host.remove();
  toastRoot = undefined;
}

// ---- The keyboard ----------------------------------------------------------------
//
// The message sits outside Proton's editor, which keeps the focus inside itself
// and reacts to keys (Escape closes it). The keyboard shortcut
// (manifest `commands`, entrypoints/background.ts) brings the focus to the
// message's first button; Tab goes through its buttons, Escape goes back to
// where the focus was. So that Proton neither takes the focus back nor acts on
// these keys, their events are caught on `window`, in the capture phase,
// before any of its handlers (as src/proton/content/join.ts does for the pill);
// a key's own effect (Enter or Space pressing the button) still happens.

/** Moves the focus to the message's first button; false when no message has one. */
export function focusToast(): boolean {
  const first = currentButtons[0];
  if (first === undefined || toastRoot === undefined || !toastRoot.host.isConnected) return false;
  if (!hasFocus()) {
    const active = document.activeElement;
    returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  guardKeyboard();
  focusInside = true;
  pauseAutoHide();
  first.focus();
  return true;
}

function hasFocus(): boolean {
  return toastRoot !== undefined && document.activeElement === toastRoot.host;
}

function giveFocusBack(): void {
  const back = returnFocus;
  returnFocus = null;
  focusInside = false;
  if (back?.isConnected === true) back.focus({ preventScroll: true });
  else if (document.activeElement instanceof HTMLElement && hasFocus()) document.activeElement.blur();
  resumeAutoHide();
}

const KEYBOARD_EVENTS = ['focusin', 'focusout', 'keydown', 'keyup', 'keypress'] as const;
let guarded = false;

function guardKeyboard(): void {
  if (guarded) return;
  guarded = true;
  for (const type of KEYBOARD_EVENTS) window.addEventListener(type, onKeyboardEvent, true);
}

/** Stops listening (the script is going away). */
export function unguardKeyboard(): void {
  for (const type of KEYBOARD_EVENTS) window.removeEventListener(type, onKeyboardEvent, true);
  guarded = false;
}

function onKeyboardEvent(event: Event): void {
  const host = toastRoot?.host;
  if (host === undefined) return;
  // Focus leaving the editor for the message (shortcut or mouse click): Proton's trap must not see it.
  if (event.type === 'focusout') {
    const next = (event as FocusEvent).relatedTarget;
    if (next === host || (next instanceof Node && toastRoot?.root.contains(next) === true)) {
      if (returnFocus === null) {
        const from = event.target;
        if (from instanceof HTMLElement && from !== document.body && from !== host) returnFocus = from;
      }
      event.stopImmediatePropagation();
    }
    return;
  }
  // From the message: the host is on the event's path (its target, seen from outside).
  if (!event.composedPath().includes(host)) return;
  event.stopImmediatePropagation();
  if (event.type !== 'keydown') return;
  const key = event as KeyboardEvent;
  if (key.key === 'Escape') {
    key.preventDefault();
    giveFocusBack();
  } else if (key.key === 'Tab') {
    key.preventDefault();
    const index = currentButtons.findIndex((button) => button === toastRoot?.root.activeElement);
    const count = currentButtons.length;
    if (count > 0) currentButtons[(index + (key.shiftKey ? count - 1 : 1) + count) % count]?.focus();
  }
}

// The host is ours, kept by reference rather than looked up by id (the page
// could plant an element with that id first), and its shadow root is closed:
// the page cannot read a toast (a meeting link, an error) or click its buttons.
// The stylesheet and the single live region (`role="status"`) are mounted once
// and kept in the DOM across messages (WCAG 4.1.3).
let toastRoot: { host: HTMLElement; root: ShadowRoot; slot: HTMLDivElement; live: HTMLDivElement } | undefined;

function shadowParts(): { host: HTMLElement; root: ShadowRoot; slot: HTMLDivElement; live: HTMLDivElement } {
  if (toastRoot === undefined || !toastRoot.host.isConnected) {
    const host = document.createElement('div');
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    const live = element('div', 'live sr-only');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    const slot = element('div', 'slot');
    root.append(style, live, slot);
    document.body.append(host);
    toastRoot = { host, root, slot, live };
  }
  return toastRoot;
}

let fontRequested = false;

/** Adds the typeface to the page once; until then (or if it fails) the system font shows. */
function loadFont(): void {
  if (fontRequested) return;
  fontRequested = true;
  try {
    const bytes = Uint8Array.from(atob(fontData.slice(fontData.indexOf(',') + 1)), (char) => char.charCodeAt(0));
    const face = new FontFace(FONT_FAMILY, bytes.buffer, { weight: '400 700' });
    void face
      .load()
      .then((loaded) => document.fonts.add(loaded))
      .catch(() => undefined);
  } catch {
    // No FontFace (or refused): the fallback fonts are fine.
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A 16-unit stroked icon, drawn in the current text color. */
function icon(d: string, strokeWidth: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', String(strokeWidth));
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
