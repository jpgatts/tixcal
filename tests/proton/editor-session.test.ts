import { describe, expect, it } from 'vitest';
import type { Action, Session, SessionEvent, Snapshot } from '../../src/proton/editor-session';
import { open, step } from '../../src/proton/editor-session';
import { en, fr } from '../../src/shared/i18n';
import type { MeetingDraft } from '../../src/shared/messages';

const ID = '0123456789abcdef0123456789abcdef';

const draft: MeetingDraft = {
  subject: 'Point hebdo',
  startDate: '2026-12-11T09:00:00.000Z',
  durationMinutes: 30,
  timeZone: 'Europe/Paris',
  attendeesEmails: ['a@example.com'],
};
const moved: MeetingDraft = { ...draft, startDate: '2026-12-11T10:00:00.000Z' };

const NOTICES = fr.session;

const blank: Snapshot = { meetingId: null, draft, recurring: false, mode: 'create', ownership: 'own', lang: 'fr' };
const withBlock = (overrides: Partial<Snapshot> = {}): Snapshot => ({
  meetingId: ID,
  draft,
  recurring: false,
  mode: 'edit',
  ownership: 'own',
  lang: 'fr',
  ...overrides,
});
const start = (snapshot: Snapshot): Session => open(snapshot).session;

/** Runs events in order and gathers every action. */
function run(session: Session, ...events: SessionEvent[]): { session: Session; actions: Action[] } {
  const actions: Action[] = [];
  let current = session;
  for (const event of events) {
    const next = step(current, event);
    current = next.session;
    actions.push(...next.actions);
  }
  return { session: current, actions };
}

const created: SessionEvent = { type: 'created', meetingId: ID, draft };
const click: SessionEvent = { type: 'interacted' };
const save = (snapshot: Snapshot): SessionEvent => ({ type: 'submitted', snapshot });
const close: SessionEvent = { type: 'closed' };

describe('a meeting created in this editor', () => {
  it('is deleted when the user takes it back, and is then no longer followed', () => {
    const undone = run(start(blank), created, { type: 'undone' });
    expect(undone.actions).toEqual([{ type: 'delete', id: ID, reason: 'undone', series: false }]);
    expect(undone.session).toMatchObject({ meetingId: null, createdHere: false, baseline: null });
    // Closing the editor afterwards has nothing left to delete.
    expect(run(undone.session, click, close).actions).toEqual([]);
  });

  it('cannot be taken back when it was not made in this editor', () => {
    expect(run(start(withBlock()), { type: 'undone' }).actions).toEqual([]);
  });

  it('is deleted when the editor is abandoned', () => {
    expect(run(start(blank), created, click, close).actions).toEqual([{ type: 'delete', id: ID, reason: 'abandoned', series: false }]);
  });

  it('is kept when the event is saved, and not patched when nothing changed', () => {
    expect(run(start(blank), created, click, save(withBlock()), close).actions).toEqual([]);
  });

  it('is patched when the event was moved before saving', () => {
    expect(run(start(blank), created, click, save(withBlock({ draft: moved })), close).actions).toEqual([
      { type: 'update', id: ID, draft: moved, expectedStart: draft.startDate, changes: ['time'] },
    ]);
  });

  it('is deleted when a refused save is followed by more editing, then abandon', () => {
    // Proton refused the save (missing field); the user typed, then closed.
    expect(run(start(blank), created, save(withBlock()), click, close).actions).toEqual([
      { type: 'delete', id: ID, reason: 'abandoned', series: false },
    ]);
  });

  it('is deleted when its block is removed before saving', () => {
    const result = run(start(blank), created, save(withBlock({ meetingId: null })), close);
    expect(result.actions).toEqual([{ type: 'delete', id: ID, reason: 'removed', series: false }]);
  });

  it('does not patch before the editor closes, so a cancelled confirmation or refused save never touches Tixeo', () => {
    const mid = run(start(blank), created, save(withBlock({ draft: moved })));
    expect(mid.actions).toEqual([]);
    // Cancelled confirmation modal or validation refusal followed by abandon:
    // only deleted as abandoned, never patched first.
    const abandoned = run(mid.session, click, close);
    expect(abandoned.actions).toEqual([{ type: 'delete', id: ID, reason: 'abandoned', series: false }]);
  });

  it('does not delete a meeting whose block was removed if the save was refused and undone', () => {
    const result = run(start(blank), created, save(withBlock({ meetingId: null })), click, save(withBlock()), close);
    expect(result.actions).toEqual([]);
  });

  it('is patched once when retried after a refused save', () => {
    const result = run(start(blank), created, save(withBlock({ draft: moved })), click, save(withBlock({ draft: moved })), close);
    expect(result.actions).toEqual([{ type: 'update', id: ID, draft: moved, expectedStart: draft.startDate, changes: ['time'] }]);
  });
});

describe('an existing event carrying a meeting', () => {
  it('is never deleted by closing the editor', () => {
    expect(run(start(withBlock()), click, close).actions).toEqual([]);
  });

  it('is patched once the editor closes after a save that changed it', () => {
    expect(run(start(withBlock()), save(withBlock({ draft: moved })), close).actions).toEqual([
      { type: 'update', id: ID, draft: moved, expectedStart: draft.startDate, changes: ['time'] },
    ]);
  });

  it('is not patched when a confirmation modal is cancelled and the editor is closed', () => {
    expect(run(start(withBlock()), save(withBlock({ draft: moved })), click, close).actions).toEqual([]);
  });

  it('only gets a notice when its block is removed and saved', () => {
    expect(run(start(withBlock()), save(withBlock({ meetingId: null })), close).actions).toEqual([
      { type: 'notice', message: NOTICES.blockRemoved },
    ]);
  });

  it('is patched when its original form could not be read, without a start to check (the background then refuses)', () => {
    const opened = start(withBlock({ draft: null }));
    expect(run(opened, save(withBlock()), close).actions).toEqual([{ type: 'update', id: ID, draft }]);
  });
});

describe('what is not synchronised', () => {
  it('a recurring event whose rule Tixeo cannot say gets a notice instead of a patch', () => {
    expect(run(start(withBlock({ recurring: true })), save(withBlock({ draft: moved, recurring: true })), close).actions).toEqual([
      { type: 'notice', message: NOTICES.recurring },
    ]);
  });

  it('a recurring event saved unchanged says nothing', () => {
    expect(run(start(withBlock({ recurring: true })), save(withBlock({ recurring: true })), close).actions).toEqual([]);
  });

  it('an unreadable form gets a notice with the reason', () => {
    const result = run(start(withBlock()), save(withBlock({ draft: null, unreadable: 'Décochez « Toute la journée ».' })), close);
    expect(result.actions).toEqual([
      { type: 'notice', message: 'Réunion Tixeo non mise à jour\nDécochez « Toute la journée ». Votre événement est enregistré dans Proton.' },
    ]);
  });

  it('speaks the language Proton is shown in when the form was saved', () => {
    const english = run(start(withBlock()), save(withBlock({ meetingId: null, lang: 'en-GB' })), close);
    expect(english.actions).toEqual([{ type: 'notice', message: en.session.blockRemoved }]);
    const recurring = withBlock({ recurring: true, lang: 'en' });
    expect(run(start(recurring), save({ ...recurring, draft: moved }), close).actions).toEqual([
      { type: 'notice', message: en.session.recurring },
    ]);
  });

  it('an event without a meeting does nothing at all', () => {
    expect(run(start(blank), click, save(blank), close).actions).toEqual([]);
  });
});

describe('a copy of an event carrying a meeting', () => {
  const copy = withBlock({ mode: 'create' });

  it('warns at once and does not follow the original meeting', () => {
    const opened = open(copy);
    expect(opened.actions).toEqual([{ type: 'copy-warning', originalId: ID }]);
    expect(opened.session.meetingId).toBeNull();
  });

  it('never patches nor deletes the original, whatever the copy becomes', () => {
    expect(run(open(copy).session, click, save(withBlock({ mode: 'create', draft: moved })), close).actions).toEqual([]);
    expect(run(open(copy).session, click, close).actions).toEqual([]);
  });

  it('follows the meeting it is given of its own', () => {
    const own = 'ffffffffffffffffffffffffffffffff';
    const result = run(
      open(copy).session,
      { type: 'created', meetingId: own, draft },
      click,
      close,
    );
    expect(result.actions).toEqual([{ type: 'delete', id: own, reason: 'abandoned', series: false }]);
  });
});

describe('a recurring event', () => {
  const weekly: MeetingDraft = { ...draft, recurrence: 'FREQ=WEEKLY;BYDAY=FR;' };
  const series = (d: MeetingDraft = weekly) => withBlock({ draft: d, recurring: true });
  const scope = (value: 'single' | 'future' | 'all'): SessionEvent => ({ type: 'scope', scope: value });

  it('follows the choice made in Proton’s prompt, from the occurrence the editor opened on', () => {
    for (const value of ['single', 'future', 'all'] as const) {
      expect(run(start(series()), save(series({ ...weekly, startDate: moved.startDate })), scope(value), close).actions).toEqual([
        {
          type: 'update',
          id: ID,
          draft: { ...weekly, startDate: moved.startDate },
          recurring: { scope: value, occurrenceStart: draft.startDate },
          changes: ['time'],
        },
      ]);
    }
  });

  it('forgets the choice when the save is abandoned', () => {
    const after = run(start(series()), save(series({ ...weekly, subject: 'x' })), scope('single'), click);
    expect(after.session.pendingScope).toBeNull();
    expect(run(after.session, close).actions).toEqual([]);
  });

  it('does not guess when the choice could not be read', () => {
    expect(run(start(series()), save(series({ ...weekly, subject: 'x' })), close).actions).toEqual([
      { type: 'notice', message: NOTICES.scopeUnknown },
    ]);
  });

  it('changes the whole series when it is made to repeat, or was created in this editor', () => {
    const single = withBlock();
    expect(run(start(single), save(series()), close).actions).toEqual([
      { type: 'update', id: ID, draft: weekly, recurring: { scope: 'all', occurrenceStart: draft.startDate }, changes: ['recurrence'] },
    ]);
    const createdWeekly: SessionEvent = { type: 'created', meetingId: ID, draft: weekly };
    const later = { ...weekly, startDate: moved.startDate };
    expect(run(start(blank), createdWeekly, save(series(later)), close).actions).toEqual([
      { type: 'update', id: ID, draft: later, recurring: { scope: 'all', occurrenceStart: draft.startDate }, changes: ['time'] },
    ]);
  });

  it('deletes the whole series of a meeting created recurring and abandoned', () => {
    const createdWeekly: SessionEvent = { type: 'created', meetingId: ID, draft: weekly };
    expect(run(start(blank), createdWeekly, close).actions).toEqual([{ type: 'delete', id: ID, reason: 'abandoned', series: true }]);
  });
});

describe('an event the user does not organize', () => {
  // An invitation whose description carries the block of one of the user's
  // meetings, at its very time: Tixeo cannot tell it from the user's own event.
  it('leaves the meeting alone, without a word, when the event is someone else’s', () => {
    expect(run(start(withBlock({ ownership: 'other' })), click, save(withBlock({ ownership: 'other', draft: moved })), close).actions).toEqual([]);
  });

  it('says so when Proton could not tell whose event it is', () => {
    expect(run(start(withBlock()), click, save(withBlock({ ownership: 'unknown', draft: moved })), close).actions).toEqual([
      { type: 'notice', message: NOTICES.notOrganizer },
    ]);
  });

  it('says nothing when nothing changed', () => {
    expect(run(start(withBlock()), click, save(withBlock({ ownership: 'unknown' })), close).actions).toEqual([]);
  });

  it('still follows a meeting created in this very editor', () => {
    expect(run(start(blank), created, click, save(withBlock({ ownership: 'unknown', draft: moved })), close).actions).toEqual([
      { type: 'update', id: ID, draft: moved, expectedStart: draft.startDate, changes: ['time'] },
    ]);
  });

  it('normalizes an uppercase meeting id on created so saving matches the lowercase block id', () => {
    const upperCreated: SessionEvent = { type: 'created', meetingId: ID.toUpperCase(), draft };
    const result = run(start(blank), upperCreated, click, save(withBlock({ draft: moved })), close);
    expect(result.actions).toEqual([{ type: 'update', id: ID, draft: moved, expectedStart: draft.startDate, changes: ['time'] }]);
  });
});
