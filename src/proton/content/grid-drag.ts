import { findEditor, hasOpenPrompt, SELECTORS } from '@/src/proton/editor';
import { readGridEvent, readRecurringScope } from '@/src/proton/frequency-reader';
import { type ArmedDrag, armDrag, type GridCell, resolveDrag, toGridCell } from '@/src/proton/grid-drag';
import { showToast } from '@/src/proton/toast';
import { isAlive } from './lifecycle';
import { openTixeoActions, runUpdate } from './meeting-calls';
import { lang } from './page';
import { noteLinkServer } from './servers';

// ---- Following drag-and-drop and resize in Proton's calendar grid ----------
//
// Captures a timed event carrying a Tixeo meeting on `mousedown` over
// `.calendar-eventcell` / `.calendar-dayeventcell` (Day, Week and Month views).
// Once dropped (and after any confirmation modal closes and Proton finishes
// saving), diffs the grid cells via the React bridge and updates Tixeo.

const GRID_CELLS = '.calendar-eventcell, .calendar-dayeventcell';
const JOIN_MARK = '[data-tixcal-join]';
/** Pointer movement threshold (px) that separates a drag/resize from a click. */
const DRAG_MIN_PX = 4;
/** How long we wait after a drop with no modal before treating it as unchanged/cancelled. */
const UNCHANGED_TIMEOUT_MS = 4_000;
/** Hard cap while waiting for Proton's save (`isSaving` / `isTemporary`) to settle. */
const SETTLE_MAX_MS = 15_000;
const SETTLE_POLL_MS = 250;

let armed: ArmedDrag | null = null;
let settleTimer: number | undefined;

function clearSettleTimer(): void {
  if (settleTimer !== undefined) {
    window.clearTimeout(settleTimer);
    settleTimer = undefined;
  }
}

/** Disarms any pending grid drag and cancels timers (script invalidation or test reset). */
export function forgetGridDrag(): void {
  armed = null;
  clearSettleTimer();
}

function readAllGridCells(): GridCell[] {
  const cells: GridCell[] = [];
  for (const el of document.querySelectorAll(GRID_CELLS)) {
    const raw = readGridEvent(el);
    if (raw === null) continue;
    const cell = toGridCell(raw);
    if (cell !== null) cells.push(cell);
  }
  return cells;
}

export function onGridMousedown(event: MouseEvent): void {
  if (!event.isTrusted || event.button !== 0 || !isAlive()) return;
  if (findEditor() !== null) return;
  if (!(event.target instanceof Element)) return;
  if (event.target.closest(JOIN_MARK) !== null) return;
  const cellEl = event.target.closest(GRID_CELLS);
  if (cellEl === null) return;

  const raw = readGridEvent(cellEl);
  if (raw === null) return;
  const grabbed = toGridCell(raw);
  if (grabbed === null) return;

  const next = armDrag(grabbed, readAllGridCells(), { x: event.clientX, y: event.clientY });
  if (next === null) return;
  if (next.ownership === 'own') noteLinkServer(next.meetingId, next.server);
  clearSettleTimer();
  armed = next;
}

export function onGridMousemove(event: MouseEvent): void {
  if (armed === null || armed.released || armed.dragMoved) return;
  if (Math.hypot(event.clientX - armed.startX, event.clientY - armed.startY) >= DRAG_MIN_PX) {
    armed.dragMoved = true;
  }
}

export function onGridMouseup(event: MouseEvent): void {
  if (armed === null || armed.released) return;
  if (!event.isTrusted) return;
  if (!armed.dragMoved) {
    // Plain click (opens event card): not a drag or resize.
    forgetGridDrag();
    return;
  }
  armed.released = true;
  armed.releasedAt = Date.now();
  scheduleSettle();
}

/** Records confirmation of a Proton prompt after a grid drop (recurring scope or attendee invite). */
export function confirmGridDragPrompt(prompt: Element): void {
  if (armed === null || !armed.released) return;
  armed.promptConfirmed = true;
  const scope = readRecurringScope(prompt);
  if (scope !== null) armed.pendingScope = scope;
  // Reset settle clock from the confirmation moment so slow saves still complete.
  armed.releasedAt = Date.now();
  scheduleSettle();
}

/** Cancels a pending grid drag when the user cancels a confirmation prompt or presses Escape. */
export function cancelGridDragPrompt(): void {
  if (armed === null) return;
  forgetGridDrag();
}

function scheduleSettle(): void {
  clearSettleTimer();
  settleTimer = window.setTimeout(() => {
    settleTimer = undefined;
    if (!isAlive()) {
      forgetGridDrag();
      return;
    }
    syncGridDrag();
    if (armed?.released === true) scheduleSettle();
  }, SETTLE_POLL_MS);
}

/** Checked on every MutationObserver frame and on the short settle timer after drop. */
export function syncGridDrag(): void {
  if (armed === null || !armed.released) return;
  if (!isAlive()) {
    forgetGridDrag();
    return;
  }
  // An editor opened instead of a grid drop: hand off to the editor session.
  if (findEditor() !== null) {
    forgetGridDrag();
    return;
  }
  const prompt = document.querySelector(SELECTORS.prompt);
  if (prompt !== null || hasOpenPrompt()) {
    armed.promptSeen = true;
    return;
  }
  // Prompt was shown and closed without confirming (e.g. backdrop click).
  if (armed.promptSeen && !armed.promptConfirmed) {
    forgetGridDrag();
    return;
  }

  const elapsed = Date.now() - armed.releasedAt;
  if (elapsed > SETTLE_MAX_MS) {
    forgetGridDrag();
    return;
  }

  const result = resolveDrag(armed, readAllGridCells(), lang());
  switch (result.kind) {
    case 'wait':
      return;
    case 'unchanged':
      if (elapsed > UNCHANGED_TIMEOUT_MS) forgetGridDrag();
      return;
    case 'notice': {
      const meetingId = armed.meetingId;
      forgetGridDrag();
      const actions = openTixeoActions(result.message, meetingId);
      showToast('warn', result.message, ...(actions.length > 0 ? [{ actions }] : []));
      return;
    }
    case 'update':
      forgetGridDrag();
      runUpdate(result.id, result.draft, result.recurring, result.expectedStart, result.changes);
      return;
  }
}

/** Exposed for unit tests inspecting armed state. */
export function hasArmedGridDrag(): boolean {
  return armed !== null;
}
