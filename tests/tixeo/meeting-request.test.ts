import { describe, expect, it } from 'vitest';
import { buildCreateRequest, hasEnded, meetingSubject } from '../../src/tixeo/meeting-request';

const draft = {
  subject: '  Point projet ',
  startDate: '2026-12-10T13:30:00.000Z',
  durationMinutes: 45,
  timeZone: 'Europe/Paris',
  attendeesEmails: ['a@example.com', 'A@example.com ', 'b@example.com', ''],
};

describe('buildCreateRequest', () => {
  it('lets Proton send the invitation: no Tixeo e-mail, attendees still declared', () => {
    const request = buildCreateRequest(draft, { iCalendarUid: 'uid@tixcal' });
    expect(request).toMatchObject({
      subject: 'Point projet',
      startDate: '2026-12-10T13:30:00.000Z',
      duration: 45,
      timeZone: 'Europe/Paris',
      meetingMode: 'MEETING',
      sendEmail: false,
      attendeesEmails: ['a@example.com', 'b@example.com'],
      organizersEmails: [],
      iCalendarUid: 'uid@tixcal',
    });
  });

  it('falls back to web access when the profile says nothing', () => {
    expect(buildCreateRequest(draft, { iCalendarUid: 'u' }).options).toEqual(['WEB']);
  });

  it('uses the stored profile and its accesses', () => {
    const request = buildCreateRequest(draft, {
      iCalendarUid: 'u',
      profileId: 'p2',
      profiles: [
        { id: 'p1', isDefault: true },
        {
          id: 'p2',
          meetingOptions: { web: { enabled: true, value: false }, pinCode: { enabled: true, value: true } },
        },
      ],
    });
    expect(request.profileId).toBe('p2');
    expect(request.options).toEqual(['PIN_CODE', 'WEB']);
  });

  it('creates with every allowed access but the waiting room’s by default, and with the user’s choice once made', () => {
    const profiles = [
      {
        id: 'p1',
        isDefault: true,
        meetingOptions: {
          pinCode: { enabled: true, value: false },
          web: { enabled: true, value: false },
          pstn: { enabled: true, value: false },
          sip: { enabled: true, value: false },
          waitingRoomAutoApprove: { enabled: true, value: false },
        },
      },
    ];
    expect(buildCreateRequest(draft, { iCalendarUid: 'u', profiles }).options).toEqual(['PIN_CODE', 'WEB', 'PSTN', 'SIP_H323']);
    expect(buildCreateRequest(draft, { iCalendarUid: 'u', profiles, selection: ['web'] }).options).toEqual(['WEB']);
  });

  it('names an untitled event', () => {
    expect(buildCreateRequest({ ...draft, subject: ' ' }, { iCalendarUid: 'u' }).subject).toBe('Réunion Tixeo');
  });
});

describe('buildCreateRequest and recurrence', () => {
  it('passes the RRULE through, and sends none for a single event', () => {
    const context = { iCalendarUid: 'uid-1' };
    expect(buildCreateRequest({ ...draft, recurrence: 'FREQ=WEEKLY;BYDAY=FR;' }, context).recurrence).toBe('FREQ=WEEKLY;BYDAY=FR;');
    expect(buildCreateRequest(draft, context)).not.toHaveProperty('recurrence');
  });
});

describe('meetingSubject', () => {
  const titled = (subject: string) => ({ ...draft, subject });

  it('names an untitled event', () => {
    expect(meetingSubject(titled('  '))).toBe('Réunion Tixeo');
  });

  it('cuts a title over 100 characters, Tixeo answering a longer one with a 500', () => {
    expect(meetingSubject(titled('x'.repeat(255)))).toBe('x'.repeat(100));
    expect(meetingSubject(titled('y'.repeat(100)))).toBe('y'.repeat(100));
  });

  it('counts an emoji as one character, and never splits it', () => {
    const cut = meetingSubject(titled('😀'.repeat(120)));
    expect(Array.from(cut)).toHaveLength(100);
    expect(cut).toBe('😀'.repeat(100));
  });

  it('never halves an emoji made of several code points, nor goes over 100 of them', () => {
    const family = '👨‍👩‍👧'; // 5 code points, one character on screen
    const cut = meetingSubject(titled(`${'a'.repeat(98)}${family}${'b'.repeat(10)}`));
    expect(cut).toBe('a'.repeat(98));
    const fits = meetingSubject(titled(`${'a'.repeat(95)}${family}${'b'.repeat(10)}`));
    expect(fits).toBe(`${'a'.repeat(95)}${family}`);
    expect(Array.from(fits)).toHaveLength(100);
  });

  it('never returns an empty subject when the first grapheme exceeds 100 code points', () => {
    const zalgo = `a${'\u0301'.repeat(120)}`;
    const cut = meetingSubject(titled(zalgo));
    expect(cut).not.toBe('');
    expect(Array.from(cut).length).toBeLessThanOrEqual(100);
    expect(cut.startsWith('a')).toBe(true);
  });
});

describe('hasEnded', () => {
  const at = (startDate: string, durationMinutes: number) => ({ ...draft, startDate, durationMinutes });
  const now = Date.parse('2026-12-11T15:00:00Z');

  it('is true once the end is past (Tixeo answers 1042)', () => {
    expect(hasEnded(at('2026-12-11T14:00:00Z', 30), now)).toBe(true);
    expect(hasEnded(at('2026-12-11T14:30:00Z', 30), now)).toBe(true);
  });

  it('is false for a meeting under way, which Tixeo accepts', () => {
    expect(hasEnded(at('2026-12-11T14:50:00Z', 30), now)).toBe(false);
  });

  it('is false for an upcoming meeting', () => {
    expect(hasEnded(at('2026-12-12T09:00:00Z', 30), now)).toBe(false);
  });
});
