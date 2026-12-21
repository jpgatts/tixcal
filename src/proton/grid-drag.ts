// Pure decision logic for following drag-and-drop and resizing of events in
// Proton Calendar's Day, Week and Month grids.
//
// The content script (src/proton/content/grid-drag.ts) captures the grabbed
// cell on pointer/mouse down, tracks any confirmation prompt (recurring scope
// or attendee notification), and hands the post-drop grid cells to
// `resolveDrag` here. Pure, so every case is unit-testable without a browser.

import { browserTimeZone, dayIn, isTimeZone } from '../calendar/zone';
import { protonMessagesFor } from '../shared/i18n/proton';
import type { MeetingDraft } from '../shared/messages';
import type { RecurringScope } from '../tixeo/occurrences';
import { viewInstant } from './join';
import { meetingIdFrom, meetingServerFrom } from './meeting-text';
import { type Ownership, ownershipOf } from './ownership';
import type { GridEvent } from './react-model';
import { fromVcalRrule, type ProtonVcalRrule } from './recurrence';
import type { ChangedField } from './sync';

/** Normalized view of one grid event cell carrying a Tixeo meeting. */
export interface GridCell {
  readonly meetingId: string;
  readonly server: string | null;
  readonly uniqueId: string | null;
  readonly uid: string | null;
  readonly isAllDay: boolean;
  readonly isTemporary: boolean;
  readonly isSaving: boolean;
  readonly isDeleted: boolean;
  readonly startMs: number;
  readonly endMs: number;
  readonly timeZone: string;
  readonly subject: string;
  readonly attendeesEmails: readonly string[];
  readonly recurring: boolean;
  readonly rrule: ProtonVcalRrule | null;
  readonly ownership: Ownership;
}

export interface PeerSlot {
  readonly uniqueId: string | null;
  readonly startMs: number;
  readonly endMs: number;
}

export interface ArmedDrag {
  readonly meetingId: string;
  readonly server: string | null;
  readonly uid: string | null;
  readonly uniqueId: string | null;
  readonly initialStartMs: number;
  readonly initialEndMs: number;
  readonly ownership: 'own' | 'unknown';
  readonly recurring: boolean;
  /** Non-temporary matching cells visible right before the drag started, sorted chronologically. */
  readonly beforePeers: readonly PeerSlot[];
  /** Chronological index of the grabbed cell inside `beforePeers`. */
  readonly beforeIndex: number;
  readonly startX: number;
  readonly startY: number;
  dragMoved: boolean;
  released: boolean;
  releasedAt: number;
  promptSeen: boolean;
  promptConfirmed: boolean;
  pendingScope: RecurringScope | null;
}

export type DragResolution =
  | { readonly kind: 'wait' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'notice'; readonly message: string }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly draft: MeetingDraft;
      readonly recurring?: { readonly scope: RecurringScope; readonly occurrenceStart: string };
      readonly expectedStart?: string;
      readonly changes: readonly ChangedField[];
    };

/** Converts a raw `GridEvent` from the React bridge into a `GridCell` if it carries a Tixeo block. */
export function toGridCell(event: GridEvent): GridCell | null {
  const meetingId = meetingIdFrom(event.description);
  if (meetingId === null) return null;
  const startMs = viewInstant(event.start, event.tzid);
  const endMs = viewInstant(event.end, event.tzid);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const timeZone = isTimeZone(event.eventTimeZone)
    ? event.eventTimeZone
    : isTimeZone(event.tzid)
      ? event.tzid
      : browserTimeZone();
  return {
    meetingId,
    server: meetingServerFrom(event.description),
    uniqueId: event.uniqueId,
    uid: event.uid,
    isAllDay: event.isAllDay,
    isTemporary: event.isTemporary,
    isSaving: event.isSaving,
    isDeleted: event.isDeleted,
    startMs,
    endMs,
    timeZone,
    subject: event.subject,
    attendeesEmails: event.attendeesEmails,
    recurring: event.recurring,
    rrule: event.rrule,
    ownership: ownershipOf(event.role),
  };
}

/** Whether `cell` belongs to the same Proton event (or recurring series) as `target`. */
export function matchesEvent(cell: GridCell, meetingId: string, uid: string | null): boolean {
  if (cell.meetingId !== meetingId) return false;
  if (uid !== null && cell.uid !== null) return cell.uid === uid;
  return true;
}

/** Arms a grid drag when the user presses down on a timed event carrying a Tixeo meeting. */
export function armDrag(
  grabbed: GridCell,
  allCells: readonly GridCell[],
  pointer: { readonly x: number; readonly y: number },
): ArmedDrag | null {
  if (grabbed.isAllDay || grabbed.isTemporary || grabbed.isDeleted) return null;
  // Someone else's invitation: never touch their Tixeo meeting.
  if (grabbed.ownership === 'other') return null;

  const peers = allCells
    .filter((cell) => !cell.isTemporary && !cell.isDeleted && !cell.isAllDay && matchesEvent(cell, grabbed.meetingId, grabbed.uid))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const beforePeers: PeerSlot[] = peers.map(({ uniqueId, startMs, endMs }) => ({ uniqueId, startMs, endMs }));
  let beforeIndex = peers.findIndex(
    (cell) =>
      (grabbed.uniqueId !== null && cell.uniqueId === grabbed.uniqueId) ||
      (cell.startMs === grabbed.startMs && cell.endMs === grabbed.endMs),
  );
  if (beforeIndex < 0) {
    beforePeers.push({ uniqueId: grabbed.uniqueId, startMs: grabbed.startMs, endMs: grabbed.endMs });
    beforeIndex = beforePeers.length - 1;
  }

  return {
    meetingId: grabbed.meetingId,
    server: grabbed.server,
    uid: grabbed.uid,
    uniqueId: grabbed.uniqueId,
    initialStartMs: grabbed.startMs,
    initialEndMs: grabbed.endMs,
    ownership: grabbed.ownership,
    recurring: grabbed.recurring,
    beforePeers,
    beforeIndex,
    startX: pointer.x,
    startY: pointer.y,
    dragMoved: false,
    released: false,
    releasedAt: 0,
    promptSeen: false,
    promptConfirmed: false,
    pendingScope: null,
  };
}

/**
 * Compares the post-drop grid cells against the pre-drag snapshot and decides
 * whether to wait, do nothing, warn, or patch Tixeo.
 */
export function resolveDrag(armed: ArmedDrag, allCells: readonly GridCell[], lang: string): DragResolution {
  const texts = protonMessagesFor(lang);
  const matching = allCells.filter((cell) => !cell.isDeleted && matchesEvent(cell, armed.meetingId, armed.uid));

  // Proton still has a temporary preview or an in-flight save request.
  if (matching.some((cell) => cell.isSaving || cell.isTemporary)) {
    return { kind: 'wait' };
  }

  // User dragged a timed event into the All-Day section: Tixeo requires start/end times.
  const allDay = matching.filter((cell) => cell.isAllDay);
  const timed = matching.filter((cell) => !cell.isAllDay).sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  if (allDay.length > 0) {
    const grabbedBecameAllDay =
      (armed.uniqueId !== null && allDay.some((cell) => cell.uniqueId === armed.uniqueId)) ||
      !timed.some((cell) => cell.startMs === armed.initialStartMs && cell.endMs === armed.initialEndMs);
    if (grabbedBecameAllDay) {
      return { kind: 'notice', message: texts.session.unreadable(texts.draft.allDay) };
    }
  }

  if (timed.length === 0) return { kind: 'unchanged' };

  const beforeKeys = new Set(armed.beforePeers.map((peer) => `${peer.startMs}|${peer.endMs}`));
  const newCells = timed.filter((cell) => !beforeKeys.has(`${cell.startMs}|${cell.endMs}`));
  if (newCells.length === 0) {
    // Check if the exact same cell's times stayed unchanged.
    return { kind: 'unchanged' };
  }

  let moved: GridCell | undefined;
  if (armed.uniqueId !== null) {
    moved = newCells.find((cell) => cell.uniqueId === armed.uniqueId);
  }
  if (moved === undefined && newCells.length === 1) {
    moved = newCells[0];
  }
  if (moved === undefined && timed.length === armed.beforePeers.length && armed.beforeIndex < timed.length) {
    const candidate = timed[armed.beforeIndex];
    if (candidate !== undefined && (candidate.startMs !== armed.initialStartMs || candidate.endMs !== armed.initialEndMs)) {
      moved = candidate;
    }
  }
  if (moved === undefined) {
    moved = [...newCells].sort(
      (a, b) => Math.abs(a.startMs - armed.initialStartMs) - Math.abs(b.startMs - armed.initialStartMs),
    )[0];
  }
  if (moved === undefined) return { kind: 'unchanged' };
  if (moved.startMs === armed.initialStartMs && moved.endMs === armed.initialEndMs) return { kind: 'unchanged' };

  if (armed.ownership !== 'own') {
    return { kind: 'notice', message: texts.session.notOrganizer };
  }

  const durationMinutes = Math.round((moved.endMs - moved.startMs) / 60_000);
  if (durationMinutes <= 0) {
    return { kind: 'notice', message: texts.session.unreadable(texts.draft.endBeforeStart) };
  }

  const startIso = new Date(moved.startMs).toISOString();
  const initialStartIso = new Date(armed.initialStartMs).toISOString();
  const baseDraft: MeetingDraft = {
    subject: moved.subject,
    startDate: startIso,
    durationMinutes,
    timeZone: moved.timeZone,
    attendeesEmails: moved.attendeesEmails,
  };

  if (armed.recurring || moved.recurring) {
    if (armed.pendingScope === null) {
      return { kind: 'notice', message: texts.session.scopeUnknown };
    }
    if (armed.pendingScope === 'single') {
      return {
        kind: 'update',
        id: armed.meetingId,
        draft: baseDraft,
        recurring: { scope: 'single', occurrenceStart: initialStartIso },
        changes: ['time'],
      };
    }
    const startDay = dayIn(startIso, moved.timeZone);
    const parsed =
      moved.rrule === null || startDay === null ? null : fromVcalRrule(moved.rrule, startDay, moved.timeZone, lang);
    if (parsed === null || parsed.kind !== 'rule') {
      return { kind: 'notice', message: texts.session.recurring };
    }
    const draft: MeetingDraft = {
      ...baseDraft,
      recurrence: parsed.rrule,
      ...(parsed.count === undefined ? {} : { recurrenceCount: parsed.count }),
    };
    return {
      kind: 'update',
      id: armed.meetingId,
      draft,
      recurring: { scope: armed.pendingScope, occurrenceStart: initialStartIso },
      changes: ['time'],
    };
  }

  return {
    kind: 'update',
    id: armed.meetingId,
    draft: baseDraft,
    expectedStart: initialStartIso,
    changes: ['time'],
  };
}
