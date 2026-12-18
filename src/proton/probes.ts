// Noticing that Proton has changed, rather than failing without a word.
//
// Each probe looks at a part of Proton the extension depends on
// (Proton DOM invariants), but only when a sturdier landmark proves that
// part should be on screen: "the menu is missing" means nothing while no menu
// is open. A probe's verdict is taken once per occasion (an editor, a menu, a
// card), when it has been on screen for a moment, Proton drawing in steps; and
// a probe is said failing after two occasions in a row, back to working after
// one. Nothing here leaves the browser: the background keeps the verdicts for
// the popup.
//
// Pure (the DOM given, the time given): tested on the captures in tests/fixtures/.

import { findEditor, SELECTORS } from './editor';

/** What a probe watches over. */
export type ProbeId = 'editor' | 'save' | 'footer' | 'menu' | 'card' | 'state';

/** What the user loses when a probe fails. */
export type Feature = 'create' | 'follow' | 'join';

export const PROBE_FEATURE: Readonly<Record<ProbeId, Feature>> = {
  // The form cannot be read or written: no meeting can be added.
  editor: 'create',
  // The entry is not in the menu.
  menu: 'create',
  // A save or an abandon may be missed: meetings no longer follow their events.
  save: 'follow',
  footer: 'follow',
  // Proton's state cannot be read: recurrence, zones, organizer guard.
  state: 'follow',
  // The card's delete and times: deletions not followed, no "Join".
  card: 'join',
};

export const PROBE_IDS = Object.keys(PROBE_FEATURE) as ProbeId[];

/** The mark on the menu entries this extension adds (src/proton/content/menu.ts). */
export const MENU_ITEM_MARK = 'data-tixcal-item';

/** A probe on one occasion: `subject` is what it looked at, `ok` its verdict now. */
export interface Occasion {
  readonly id: ProbeId;
  readonly subject: Element;
  readonly ok: boolean;
}

/**
 * The probes whose landmark is on screen, and their verdict now. `readState`:
 * whether Proton's state can be read for the editor (the page script's
 * business, src/proton/frequency-reader.ts); left out when not given.
 */
export function probe(root: ParentNode = document, readState?: (editor: HTMLElement) => boolean): Occasion[] {
  const found: Occasion[] = [];
  const editor = editorOnScreen(root);
  if (editor !== null) {
    found.push({ id: 'editor', subject: editor, ok: formReadable(editor) });
    const save = editor.querySelector<HTMLButtonElement>(SELECTORS.saveButton);
    found.push({ id: 'save', subject: editor, ok: save !== null && save.type === 'submit' && save.form !== null });
    // The full editor (a dialog) has Cancel in its footer; the quick-create popover has neither.
    if (editor.tagName === 'DIALOG') {
      const footer = editor.querySelector(SELECTORS.modalFooter);
      found.push({ id: 'footer', subject: editor, ok: footer?.querySelector(SELECTORS.cancelButton) != null });
    }
    // The full editor only: there, the state's reading is measured.
    if (readState !== undefined && editor.tagName === 'DIALOG') {
      found.push({ id: 'state', subject: editor, ok: readState(editor) });
    }
    const menu = conferenceMenuOnScreen(root);
    if (menu !== null) {
      const ours = menu.closest(SELECTORS.conferenceMenu)?.querySelector(`[${MENU_ITEM_MARK}]`) ?? null;
      found.push({ id: 'menu', subject: menu, ok: ours !== null });
    }
  }
  const card = cardOnScreen(root);
  if (card !== null) {
    const ok =
      card.querySelector(SELECTORS.cardDelete) !== null &&
      card.querySelector('.eventpopover-header') !== null &&
      [...card.querySelectorAll('time[datetime]')].some((time) => /^\d{4}-\d{2}-\d{2}$/.test(time.getAttribute('datetime') ?? ''));
    found.push({ id: 'card', subject: card, ok });
  }
  return found;
}

/**
 * The event editor, by its title field or by its save button: two landmarks,
 * so that one of them changing is noticed through the other.
 */
function editorOnScreen(root: ParentNode): HTMLElement | null {
  return findEditor(root) ?? root.querySelector(SELECTORS.saveButton)?.closest<HTMLElement>(SELECTORS.editor) ?? null;
}

function formReadable(editor: HTMLElement): boolean {
  const allDay = editor.querySelector<HTMLInputElement>(SELECTORS.allDay)?.checked === true;
  const required = allDay
    ? [SELECTORS.title, SELECTORS.startDate, SELECTORS.endDate, SELECTORS.description, SELECTORS.location]
    : [
        SELECTORS.title,
        SELECTORS.startDate,
        SELECTORS.startTime,
        SELECTORS.endDate,
        SELECTORS.endTime,
        SELECTORS.description,
        SELECTORS.location,
      ];
  return required.every((selector) => editor.querySelector(selector) !== null);
}

/**
 * The open video-conference menu, by its entries rather than by Proton's
 * class: a list in a dropdown offering Proton Meet or Zoom (names Proton does
 * not translate). In a dropdown: a calendar named "Zoom" in the sidebar is
 * no menu.
 */
function conferenceMenuOnScreen(root: ParentNode): Element | null {
  for (const list of root.querySelectorAll('[class*="dropdown"] ul')) {
    const entries = [...list.querySelectorAll(':scope > li')];
    if (entries.some((entry) => /Proton Meet|Zoom/.test(entry.textContent ?? ''))) return list;
  }
  return null;
}

/** An event's card that the user may edit (and so delete): Proton's own buttons on it. */
function cardOnScreen(root: ParentNode): Element | null {
  const edit = root.querySelector('[data-testid="event-popover:edit"]');
  return edit?.closest(SELECTORS.card) ?? null;
}

// ---- Verdicts -------------------------------------------------------------------

/** How long an occasion is on screen before its verdict is taken. */
export const SETTLE_MS = 700;
/** Failed occasions in a row before a probe is said failing. */
export const FAILURES_TO_REPORT = 2;

export type ProbeStatus = 'ok' | 'failing';

export class ProbeTracker {
  private readonly seen = new Map<ProbeId, WeakMap<Element, number | 'done'>>();
  private readonly failures = new Map<ProbeId, number>();
  private readonly status = new Map<ProbeId, ProbeStatus>();

  /** Whether `subject` already received a final verdict for probe `id`. */
  isDone(id: ProbeId, subject: Element): boolean {
    return this.seen.get(id)?.get(subject) === 'done';
  }

  /**
   * Takes what the probes see now. Returns the probes whose status changed
   * (to tell the background), and when to look again for an occasion still
   * settling (null: nothing waiting).
   */
  observe(
    occasions: readonly Occasion[],
    now: number,
  ): { readonly changed: ReadonlyMap<ProbeId, ProbeStatus>; readonly nextAt: number | null } {
    const changed = new Map<ProbeId, ProbeStatus>();
    let nextAt: number | null = null;
    for (const { id, subject, ok } of occasions) {
      let subjects = this.seen.get(id);
      if (subjects === undefined) {
        subjects = new WeakMap();
        this.seen.set(id, subjects);
      }
      const since = subjects.get(subject);
      if (since === 'done') continue;
      if (since === undefined) subjects.set(subject, now);
      const first = since ?? now;
      // Settled, or already fine: a verdict now.
      if (!ok && now - first < SETTLE_MS) {
        nextAt = Math.min(nextAt ?? Number.POSITIVE_INFINITY, first + SETTLE_MS);
        continue;
      }
      subjects.set(subject, 'done');
      const failures = ok ? 0 : (this.failures.get(id) ?? 0) + 1;
      this.failures.set(id, failures);
      // Never emit `{ id, ok: true }` on a failure: wait until `FAILURES_TO_REPORT`
      // consecutive failures to mark failing, and keep the previous status meanwhile.
      const next: ProbeStatus | null = ok ? 'ok' : failures >= FAILURES_TO_REPORT ? 'failing' : null;
      if (next !== null && next !== this.status.get(id)) {
        this.status.set(id, next);
        changed.set(id, next);
      }
    }
    return { changed, nextAt };
  }
}

/** The features lost, from the probes said failing, in a fixed order. */
export function lostFeatures(failing: readonly ProbeId[]): Feature[] {
  const lost = new Set(failing.map((id) => PROBE_FEATURE[id]));
  return (['create', 'follow', 'join'] as const).filter((feature) => lost.has(feature));
}
