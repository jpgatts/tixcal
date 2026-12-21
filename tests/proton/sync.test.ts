import { describe, expect, it } from 'vitest';
import { changedFields, draftChanged } from '../../src/proton/sync';
import type { MeetingDraft } from '../../src/shared/messages';
import { meetingSubject } from '../../src/tixeo/meeting-request';

const base: MeetingDraft = {
  subject: 'Point hebdo',
  startDate: '2026-12-10T14:00:00.000Z',
  durationMinutes: 30,
  timeZone: 'Europe/Paris',
  attendeesEmails: ['a@example.com', 'b@example.com'],
};

describe('draftChanged', () => {
  it('sees no change in the same draft', () => {
    expect(draftChanged(base, { ...base })).toBe(false);
  });

  it('ignores attendee order, case and duplicates, and subject padding', () => {
    expect(
      draftChanged(base, { ...base, subject: ' Point hebdo ', attendeesEmails: ['B@example.com', 'a@example.com', 'a@example.com'] }),
    ).toBe(false);
  });

  it('compares instants, not spellings', () => {
    expect(draftChanged(base, { ...base, startDate: '2026-12-10T15:00:00+01:00' })).toBe(false);
  });

  it.each<[string, Partial<MeetingDraft>]>([
    ['subject', { subject: 'Autre' }],
    ['start', { startDate: '2026-12-10T15:00:00.000Z' }],
    ['duration', { durationMinutes: 45 }],
    ['zone', { timeZone: 'Europe/London' }],
    ['attendee added', { attendeesEmails: ['a@example.com', 'b@example.com', 'c@example.com'] }],
    ['attendee removed', { attendeesEmails: ['a@example.com'] }],
    // Same RRULE text, but counted again from the series' start by the background.
    ['repetition count', { recurrenceCount: 5 }],
  ])('sees a changed %s', (_, change) => {
    expect(draftChanged(base, { ...base, ...change })).toBe(true);
  });

  it('treats two untitled events as the same subject', () => {
    expect(draftChanged({ ...base, subject: '' }, { ...base, subject: 'Réunion Tixeo' })).toBe(false);
    expect(meetingSubject({ ...base, subject: '  ' })).toBe('Réunion Tixeo');
  });
});

describe('draftChanged and recurrence', () => {
  it('sees a rule added, changed or removed', () => {
    const weekly = { ...base, recurrence: 'FREQ=WEEKLY;BYDAY=TH;' };
    expect(draftChanged(base, weekly)).toBe(true);
    expect(draftChanged(weekly, { ...weekly, recurrence: 'FREQ=DAILY;' })).toBe(true);
    expect(draftChanged(weekly, base)).toBe(true);
    expect(draftChanged(weekly, { ...weekly })).toBe(false);
  });
});

describe('changedFields', () => {
  it('lists every changed part in display order', () => {
    expect(changedFields(base, { ...base })).toEqual([]);
    expect(
      changedFields(base, {
        ...base,
        startDate: '2026-12-10T15:00:00.000Z',
        subject: 'Nouveau titre',
        attendeesEmails: ['c@example.com'],
        recurrence: 'FREQ=WEEKLY;',
      }),
    ).toEqual(['time', 'subject', 'attendees', 'recurrence']);
  });
});
