// What the extension does with the Tixeo meeting while one Proton editor is
// open: a pure state machine, so every decision that ends in a DELETE or a
// PATCH can be tested without a browser.
//
// The content script turns DOM happenings into events (opened, meeting
// created, user interaction, save, closed) and carries out the actions this
// returns. One session covers one opening of the editor.

import { protonMessagesFor } from '../shared/i18n/proton';
import type { MeetingDraft } from '../shared/messages';
import type { RecurringScope } from '../tixeo/occurrences';
import type { Ownership } from './ownership';
import { type ChangedField, changedFields, draftChanged } from './sync';

/** What the editor shows at a given moment. */
export interface Snapshot {
  /** The meeting id written in the description's Tixeo block, if any. */
  readonly meetingId: string | null;
  /** The form as a meeting draft; null when it cannot be read. */
  readonly draft: MeetingDraft | null;
  /** Why `draft` is null, in words for the user. */
  readonly unreadable?: string;
  /**
   * The event repeats (Proton's frequency is not "Does not repeat"). When it
   * does and Tixeo can follow the rule, `draft.recurrence` carries it; a
   * recurring snapshot without one is a rule Tixeo cannot say.
   */
  readonly recurring: boolean;
  /**
   * `create` for a new event — duplicates included, which open as a creation
   * with the original's description — `edit` for an existing one.
   */
  readonly mode: 'create' | 'edit';
  /**
   * Whether the user organizes the event, by Proton's state
   * (src/proton/ownership.ts). Only the user's own events move their meeting:
   * an invitation may carry the block of one of the user's meetings.
   */
  readonly ownership: Ownership;
  /** Proton's language, for the notices this snapshot leads to. */
  readonly lang: string;
}

export interface Session {
  /** The meeting this event carries, once known. */
  readonly meetingId: string | null;
  /** Created during this opening of the editor: abandoning it deletes it. */
  readonly createdHere: boolean;
  /** What the meeting was last aligned with; null when unknown. */
  readonly baseline: MeetingDraft | null;
  /**
   * Snapshot captured on the last form submit, waiting for the editor to close
   * so we know Proton actually saved (not refused by validation or cancelled in
   * a confirmation dialog). Any later interaction clears it.
   */
  readonly pendingSave: Snapshot | null;
  /**
   * The editor opened as a copy of an event carrying this meeting. The copy
   * must not drive the original's meeting; it may get one of its own.
   */
  readonly copiedFrom: string | null;
  /** The event repeated when the editor opened: Proton will ask which occurrences a save is for. */
  readonly openedRecurring: boolean;
  /** Proton's answer to that question for the pending save. */
  readonly pendingScope: RecurringScope | null;
}

export type SessionEvent =
  | { readonly type: 'created'; readonly meetingId: string; readonly draft: MeetingDraft }
  /** "Remove meeting", right after creating it: the content script has taken its block out of the form. */
  | { readonly type: 'undone' }
  | { readonly type: 'interacted' }
  | { readonly type: 'submitted'; readonly snapshot: Snapshot }
  /** "Update" in Proton's "Which event..." prompt, after a submit. */
  | { readonly type: 'scope'; readonly scope: RecurringScope }
  | { readonly type: 'closed' };

export type Action =
  | {
      readonly type: 'update';
      readonly id: string;
      readonly draft: MeetingDraft;
      /** For a recurring event: which occurrences, from the one the editor opened on. */
      readonly recurring?: { readonly scope: RecurringScope; readonly occurrenceStart: string };
      /**
       * For a single event: its start as last seen in step with the meeting
       * (at opening, at creation, or at the last update). The background only
       * patches a meeting that starts then: a link copied from another event
       * must not move that event's meeting.
       */
      readonly expectedStart?: string;
      /** What changed compared to the baseline, for the short confirmation toast. */
      readonly changes?: readonly ChangedField[];
    }
  /**
   * `series`: the meeting was created recurring, so every occurrence goes.
   * `reason`: the editor closed unsaved, the block was removed before saving,
   * or the user took the meeting back from the message that announced it.
   */
  | {
      readonly type: 'delete';
      readonly id: string;
      readonly reason: 'abandoned' | 'removed' | 'undone';
      readonly series: boolean;
    }
  | { readonly type: 'notice'; readonly message: string }
  /** The editor is a copy: say so, and offer a meeting of its own. */
  | { readonly type: 'copy-warning'; readonly originalId: string };

export interface Step {
  readonly session: Session;
  readonly actions: readonly Action[];
}

/** The session of an editor that has just opened. */
export function open(snapshot: Snapshot): Step {
  if (snapshot.mode === 'create' && snapshot.meetingId !== null) {
    // "Duplicate event": the copy carries the original's block. Following
    // it would move the original's meeting when the copy is edited.
    return {
      session: {
        meetingId: null,
        createdHere: false,
        baseline: null,
        pendingSave: null,
        copiedFrom: snapshot.meetingId,
        openedRecurring: snapshot.recurring,
        pendingScope: null,
      },
      actions: [{ type: 'copy-warning', originalId: snapshot.meetingId }],
    };
  }
  return {
    session: {
      meetingId: snapshot.meetingId,
      createdHere: false,
      baseline: snapshot.meetingId === null ? null : snapshot.draft,
      pendingSave: null,
      copiedFrom: null,
      openedRecurring: snapshot.recurring,
      pendingScope: null,
    },
    actions: [],
  };
}

export function step(session: Session, event: SessionEvent): Step {
  switch (event.type) {
    case 'created':
      return {
        session: {
          ...session,
          meetingId: event.meetingId.toLowerCase(),
          createdHere: true,
          baseline: event.draft,
          pendingSave: null,
          copiedFrom: null,
          pendingScope: null,
        },
        actions: [],
      };
    case 'undone':
      // Only a meeting made in this opening of the editor can be taken back.
      if (!session.createdHere || session.meetingId === null) return { session, actions: [] };
      return {
        session: { ...session, meetingId: null, createdHere: false, baseline: null, pendingSave: null, pendingScope: null },
        actions: [{ type: 'delete', id: session.meetingId, reason: 'undone', series: isSeries(session) }],
      };
    case 'interacted':
      return {
        session: session.pendingSave !== null ? { ...session, pendingSave: null, pendingScope: null } : session,
        actions: [],
      };
    case 'submitted':
      // Wait for the editor to close before acting on Tixeo: Proton may still
      // refuse validation or open a confirmation modal that the user cancels.
      return { session: { ...session, pendingSave: event.snapshot, pendingScope: null }, actions: [] };
    case 'scope':
      return { session: session.pendingSave === null ? session : { ...session, pendingScope: event.scope }, actions: [] };
    case 'closed':
      return closed(session);
  }
}

function commitSave(session: Session, snapshot: Snapshot): Step {
  const cleared: Session = { ...session, pendingSave: null, pendingScope: null };
  const notices = protonMessagesFor(snapshot.lang).session;
  const id = cleared.meetingId;
  if (id === null) return { session: cleared, actions: [] };
  // (A copy that was given no meeting of its own has `meetingId` null: its
  // borrowed block is left alone, as the user was told when it opened.)

  // The block no longer names this meeting: the user removed it (or replaced
  // it). A meeting made a moment ago in this editor goes with it; an older one
  // may already be known to the attendees, so it is only mentioned.
  if (snapshot.meetingId !== id) {
    const after: Session = { ...cleared, meetingId: null, createdHere: false, baseline: null };
    return cleared.createdHere
      ? { session: after, actions: [{ type: 'delete', id, reason: 'removed', series: isSeries(cleared) }] }
      : { session: after, actions: [{ type: 'notice', message: notices.blockRemoved }] };
  }

  const draft = snapshot.draft;
  if (draft !== null && cleared.baseline !== null && !draftChanged(cleared.baseline, draft)) {
    return { session: cleared, actions: [] };
  }
  // Someone else's event (an invitation carrying one of the user's links) is
  // left alone without a word; one Proton could not vouch for is mentioned.
  // A meeting made in this very editor is the user's whatever the event says.
  if (!cleared.createdHere && snapshot.ownership !== 'own') {
    return snapshot.ownership === 'other'
      ? { session: cleared, actions: [] }
      : { session: cleared, actions: [{ type: 'notice', message: notices.notOrganizer }] };
  }
  if (draft === null) return { session: cleared, actions: [{ type: 'notice', message: notices.unreadable(snapshot.unreadable) }] };
  // A rule Tixeo cannot say: the meeting is left as it is.
  if (snapshot.recurring && draft.recurrence === undefined) {
    return { session: cleared, actions: [{ type: 'notice', message: notices.recurring }] };
  }
  const changes = cleared.baseline === null ? [] : changedFields(cleared.baseline, draft);
  if (!snapshot.recurring && !session.openedRecurring) {
    const expectedStart = cleared.baseline?.startDate;
    return {
      session: { ...cleared, baseline: draft },
      actions: [
        {
          type: 'update',
          id,
          draft,
          ...(expectedStart === undefined ? {} : { expectedStart }),
          ...(changes.length === 0 ? {} : { changes }),
        },
      ],
    };
  }
  // A series, or one in the making. Proton asks which occurrences when the
  // event already repeated; a new event, or one that did not repeat, has only
  // the whole series to change.
  const scope = session.pendingScope ?? (session.createdHere || !session.openedRecurring ? 'all' : null);
  const occurrenceStart = cleared.baseline?.startDate ?? draft.startDate;
  if (scope === null) return { session: cleared, actions: [{ type: 'notice', message: notices.scopeUnknown }] };
  return {
    session: { ...cleared, baseline: draft, openedRecurring: snapshot.recurring },
    actions: [
      {
        type: 'update',
        id,
        draft,
        recurring: { scope, occurrenceStart },
        ...(changes.length === 0 ? {} : { changes }),
      },
    ],
  };
}

function closed(session: Session): Step {
  if (session.pendingSave !== null) {
    return commitSave(session, session.pendingSave);
  }
  if (session.createdHere && session.meetingId !== null) {
    return {
      session: { ...session, meetingId: null, createdHere: false },
      actions: [{ type: 'delete', id: session.meetingId, reason: 'abandoned', series: isSeries(session) }],
    };
  }
  return { session, actions: [] };
}

/** The meeting made in this editor was made recurring (its draft carried a rule). */
function isSeries(session: Session): boolean {
  return session.createdHere && session.baseline?.recurrence !== undefined;
}
