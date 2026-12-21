import { describe, expect, it } from 'vitest';
import { meetingIsOver, unappliedFields, unappliedMessage } from '../../src/tixeo/update-check';

const sent = { subject: 'Nouveau', startDate: '2026-12-10T14:00:00.000Z', duration: 30, sendEmail: false };

describe('unappliedFields', () => {
  it('finds nothing when the server kept what was sent', () => {
    expect(unappliedFields(sent, { subject: 'Nouveau', startDate: '2026-12-10T15:00:00+01:00', duration: 30 })).toEqual([]);
  });

  it('sees a subject a started meeting kept', () => {
    expect(unappliedFields(sent, { subject: 'Ancien', startDate: sent.startDate, duration: 30, state: 'STARTED' })).toEqual(['subject']);
  });

  it('sees time and duration too, and ignores what the server did not echo', () => {
    expect(unappliedFields(sent, { startDate: '2026-12-10T13:00:00.000Z', duration: 60 })).toEqual(['startDate', 'duration']);
  });

  it('ignores null fields and unparseable NaN dates rather than flagging false mismatches', () => {
    expect(
      unappliedFields(sent, {
        subject: null as unknown as string,
        startDate: null as unknown as string,
        duration: null as unknown as number,
      }),
    ).toEqual([]);
    expect(unappliedFields(sent, { startDate: 'not-a-date' })).toEqual([]);
    expect(unappliedFields({ ...sent, startDate: 'not-a-date' }, { startDate: 'also-invalid' })).toEqual([]);
  });
});

describe('unappliedMessage', () => {
  it('says nothing when everything applied', () => {
    expect(unappliedMessage([], true, 'fr')).toBeNull();
  });

  it('names the fields, and why when the meeting has started', () => {
    expect(unappliedMessage(['subject'], true, 'fr')).toBe(
      'Réunion Tixeo mise à jour en partie\nElle a déjà commencé\u00a0: Tixeo n’a pas mis à jour le titre. Vérifiez la réunion dans le client web Tixeo.',
    );
    expect(unappliedMessage(['subject', 'startDate', 'duration'], false, 'fr')).toBe(
      'Réunion Tixeo mise à jour en partie\nTixeo n’a pas mis à jour le titre, l’horaire et la durée. Vérifiez la réunion dans le client web Tixeo.',
    );
  });

  it('speaks English on an English request', () => {
    expect(unappliedMessage(['subject', 'duration'], false, 'en-US')).toBe(
      'Tixeo meeting partly updated\nTixeo did not update its title and duration. Check the meeting in the Tixeo web client.',
    );
    expect(unappliedMessage(['startDate'], true, 'en')).toBe(
      'Tixeo meeting partly updated\nIt has already started: Tixeo did not update its time. Check the meeting in the Tixeo web client.',
    );
  });
});

describe('meetingIsOver', () => {
  const now = Date.parse('2026-12-11T10:00:00.000Z');
  const meeting = { startDate: '2026-12-11T09:00:00.000Z', duration: 30 };

  it('is over once the planned end has passed', () => {
    expect(meetingIsOver({ ...meeting, state: 'SCHEDULED' }, now)).toBe(true);
    expect(meetingIsOver(meeting, now)).toBe(true);
  });

  it('is not over before its end, or while it is still running', () => {
    expect(meetingIsOver({ ...meeting, duration: 90 }, now)).toBe(false);
    expect(meetingIsOver({ ...meeting, state: 'STARTED' }, now)).toBe(false);
  });

  it('is over when the server says it stopped, whatever the schedule', () => {
    expect(meetingIsOver({ startDate: '2027-01-01T09:00:00.000Z', duration: 30, state: 'STOPPED' }, now)).toBe(true);
    expect(meetingIsOver({ ...meeting, duration: 90, state: 'WAITING_TO_END' }, now)).toBe(true);
  });

  it('does not guess without a usable schedule', () => {
    expect(meetingIsOver({ duration: 30 }, now)).toBe(false);
    expect(meetingIsOver({ startDate: 'n/a', duration: 30 }, now)).toBe(false);
    expect(meetingIsOver({ startDate: '2026-12-11T09:59:00.000Z', duration: null as unknown as number }, now)).toBe(false);
  });
});
