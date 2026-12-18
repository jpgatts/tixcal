import { describe, expect, it } from 'vitest';
import { untilFromLocalDate } from '../../src/calendar/rrule';
import {
  listsStart,
  occurrenceStartingAt,
  occurrenceToDelete,
  ruleMakes,
  seriesHeadCandidates,
  seriesIntactFrom,
} from '../../src/tixeo/occurrences';

// Sample recurring series as listed on 2026-12-11 (the 28th had left the series).
const series = [
  { id: 'jan15', startDateTime: '2027-01-15T06:00:00.000Z', duration: 30, state: 'SCHEDULED' as const },
  { id: 'dec18', startDateTime: '2026-12-18T06:00:00.000Z', duration: 30, state: 'SCHEDULED' as const },
  { id: 'jan01', startDateTime: '2027-01-01T06:00:00.000Z', duration: 30, state: 'SCHEDULED' as const },
  { id: 'jan11', startDateTime: '2027-01-11T06:00:00.000Z', duration: 30, state: 'SCHEDULED' as const },
];
const now = Date.parse('2026-12-11T12:00:00.000Z');

describe('occurrenceToDelete', () => {
  it('« Cet événement »: that occurrence alone', () => {
    expect(occurrenceToDelete(series, 'single', '2027-01-01T06:00:00.000Z', now)).toEqual({
      kind: 'delete',
      id: 'jan01',
      allAfter: false,
      startedKept: false,
    });
  });

  it('« et les suivants »: that occurrence, and all after it', () => {
    expect(occurrenceToDelete(series, 'future', '2027-01-01T06:00:00.000Z', now)).toMatchObject({ id: 'jan01', allAfter: true });
  });

  it('« Tous les événements »: from the first one still to come', () => {
    expect(occurrenceToDelete(series, 'all', undefined, now)).toMatchObject({ id: 'dec18', allAfter: true });
    // Once the 18th is over, the series goes from the 1st.
    expect(occurrenceToDelete(series, 'all', undefined, Date.parse('2026-12-20T00:00:00Z'))).toMatchObject({ id: 'jan01' });
  });

  it('keeps a running occurrence, which Tixeo cannot delete', () => {
    const running = series.map((o) => (o.id === 'dec18' ? { ...o, state: 'STARTED' as const } : o));
    expect(occurrenceToDelete(running, 'single', '2026-12-18T06:00:00.000Z', now)).toEqual({ kind: 'started' });
    expect(occurrenceToDelete(running, 'all', undefined, now)).toEqual({ kind: 'delete', id: 'jan01', allAfter: true, startedKept: true });
  });

  it('does nothing for an occurrence that is gone or over, or without a date', () => {
    expect(occurrenceToDelete(series, 'single', '2026-12-28T07:00:00.000Z', now)).toEqual({ kind: 'none' });
    expect(occurrenceToDelete(series, 'future', '2027-02-01T00:00:00.000Z', now)).toEqual({ kind: 'none' });
    expect(occurrenceToDelete(series, 'single', undefined, now)).toEqual({ kind: 'unknown' });
  });
});

describe('seriesIntactFrom', () => {
  const at = (iso: string) => ({ id: iso, startDateTime: iso, duration: 30, state: 'SCHEDULED' as const });
  // Every other week on Monday and Friday, 09:00 in Paris, across the change
  // to summer time on 28 March 2027 (08:00Z, then 07:00Z).
  const biweekly = {
    startDate: '2027-03-01T08:00:00.000Z',
    timeZone: 'Europe/Paris',
    recurrence: 'FREQ=WEEKLY;BYDAY=MO,FR;INTERVAL=2;UNTIL=20270402T215959Z;',
  };
  const listed = [
    '2027-03-01T08:00:00.000Z',
    '2027-03-05T08:00:00.000Z',
    '2027-03-15T08:00:00.000Z',
    '2027-03-19T08:00:00.000Z',
    '2027-03-29T07:00:00.000Z',
    '2027-04-02T07:00:00.000Z',
  ].map(at);
  const without = (start: string) => listed.filter((o) => o.startDateTime !== start);

  it('is whole when every occurrence of the rule is listed, across DST', () => {
    expect(seriesIntactFrom(biweekly, listed, '2027-03-01T08:00:00.000Z', now)).toBe(true);
  });

  it('is not whole when one after the target left the series (detached, moved or deleted)', () => {
    expect(seriesIntactFrom(biweekly, without('2027-03-19T08:00:00.000Z'), '2027-03-01T08:00:00.000Z', now)).toBe(false);
    expect(seriesIntactFrom(biweekly, without('2027-04-02T07:00:00.000Z'), '2027-03-01T08:00:00.000Z', now)).toBe(false);
    // Moved to 10:00: listed elsewhere, so missing at its own time.
    const moved = [...without('2027-03-15T08:00:00.000Z'), at('2027-03-15T09:00:00.000Z')];
    expect(seriesIntactFrom(biweekly, moved, '2027-03-01T08:00:00.000Z', now)).toBe(false);
  });

  it('ignores what left the series before the target', () => {
    expect(seriesIntactFrom(biweekly, without('2027-03-05T08:00:00.000Z'), '2027-03-15T08:00:00.000Z', now)).toBe(true);
  });

  it('stops at UNTIL, even a cut one that is not the end of a day', () => {
    const cut = { ...biweekly, recurrence: 'FREQ=WEEKLY;BYDAY=MO,FR;INTERVAL=2;UNTIL=20270329T065959Z;' };
    const head = listed.slice(0, 4);
    expect(seriesIntactFrom(cut, head, '2027-03-01T08:00:00.000Z', now)).toBe(true);
  });

  describe('an endless series', () => {
    const daily = { startDate: '2026-12-15T08:00:00.000Z', timeZone: 'Europe/Paris', recurrence: 'FREQ=DAILY;' };
    const days = (count: number) => Array.from({ length: count }, (_, i) => at(new Date(Date.UTC(2026, 11, 15 + i, 8)).toISOString()));

    it('is whole up to the last listed occurrence, when that is far enough', () => {
      expect(seriesIntactFrom(daily, days(70), '2026-12-15T08:00:00.000Z', now)).toBe(true);
      expect(seriesIntactFrom(daily, days(70).filter((_, i) => i !== 40), '2026-12-15T08:00:00.000Z', now)).toBe(false);
    });

    it('is not whole when the listed ones end within 60 days (a tail split off)', () => {
      expect(seriesIntactFrom(daily, days(40), '2026-12-15T08:00:00.000Z', now)).toBe(false);
      expect(seriesIntactFrom(daily, [], '2026-12-15T08:00:00.000Z', now)).toBe(false);
    });
  });

  it('uses the browser’s zone when the series has none', () => {
    const local = (day: number) => new Date(2027, 0, day, 9).toISOString();
    const series = { startDate: local(4), recurrence: `FREQ=DAILY;UNTIL=${untilFromLocalDate('2027-01-07')};` };
    expect(seriesIntactFrom(series, [4, 5, 6, 7].map((day) => at(local(day))), local(4), now)).toBe(true);
    expect(seriesIntactFrom({ ...series, timeZone: 'Nowhere/Unknown' }, [4, 5, 7].map((day) => at(local(day))), local(4), now)).toBe(false);
  });

  it('cannot vouch for a rule it does not expand exactly', () => {
    for (const recurrence of ['FREQ=MONTHLY;BYDAY=3MO', 'FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=1;', 'FREQ=YEARLY;BYMONTH=6;BYMONTHDAY=1;', null]) {
      expect(seriesIntactFrom({ ...biweekly, recurrence }, listed, '2027-03-01T08:00:00.000Z', now)).toBe(false);
    }
  });
});

// The user's meetings around the split of 2026-12-11: the link's series
// (14–15), the 16th detached, the part split off from the 17th (17–21).
const split = 'FREQ=DAILY;UNTIL=20261221T225959Z;';
const mine = (id: string, startDateTime: string, recurrence: string | null) => ({
  id,
  startDateTime,
  recurrence,
  creatorEmail: 'Alice@Example.com',
  state: 'SCHEDULED' as const,
});
const head = mine('a38d', '2026-12-14T10:00:00.000Z', 'FREQ=DAILY;UNTIL=20261217T225959Z;');
const c16 = mine('c16', '2026-12-16T09:00:00.000Z', '');
const h17 = mine('6b09', '2026-12-17T10:00:00.000Z', split);
const d18 = mine('d342', '2026-12-18T10:00:00.000Z', split);
const e19 = mine('e19', '2026-12-19T10:00:00.000Z', split);
const nearby = [head, c16, h17, d18, e19];

describe('listsStart', () => {
  it('compares instants, not strings', () => {
    expect(listsStart(nearby, '2026-12-18T11:00:00+01:00')).toBe(true);
    expect(listsStart(nearby, '2026-12-18T10:01:00.000Z')).toBe(false);
    expect(listsStart(nearby, 'not a date')).toBe(false);
  });
});

describe('occurrenceStartingAt', () => {
  it('finds the user’s occurrence of a split series, with its rule', () => {
    expect(occurrenceStartingAt(nearby, '2026-12-18T10:00:00.000Z', 'alice@example.com')).toEqual({
      kind: 'series',
      occurrence: d18,
      recurrence: split,
    });
  });

  it('tells a detached occurrence by its empty rule', () => {
    expect(occurrenceStartingAt(nearby, '2026-12-16T09:00:00.000Z', 'alice@example.com')).toEqual({ kind: 'detached', occurrence: c16 });
    expect(occurrenceStartingAt([{ ...c16, recurrence: null }], '2026-12-16T09:00:00.000Z', 'alice@example.com')).toMatchObject({
      kind: 'detached',
    });
  });

  it('finds nothing of someone else’s, at another instant, or without a user', () => {
    expect(occurrenceStartingAt(nearby, '2026-12-18T10:00:00.000Z', 'bob@example.com')).toEqual({ kind: 'none' });
    expect(occurrenceStartingAt(nearby, '2026-12-18T10:00:30.000Z', 'alice@example.com')).toEqual({ kind: 'none' });
    expect(occurrenceStartingAt(nearby, '2026-12-18T10:00:00.000Z', undefined)).toEqual({ kind: 'none' });
  });

  it('refuses two of the user’s meetings at that instant, but not one listed twice', () => {
    const twice = [...nearby, d18];
    expect(occurrenceStartingAt(twice, '2026-12-18T10:00:00.000Z', 'alice@example.com')).toMatchObject({ kind: 'series' });
    const other = [...nearby, mine('x', '2026-12-18T10:00:00.000Z', '')];
    expect(occurrenceStartingAt(other, '2026-12-18T10:00:00.000Z', 'alice@example.com')).toEqual({ kind: 'ambiguous' });
  });
});

describe('seriesHeadCandidates', () => {
  it('the user’s occurrences sharing the exact rule, earliest first', () => {
    const shuffled = [e19, h17, head, d18, { ...h17, id: 'bob', creatorEmail: 'bob@example.com' }];
    expect(seriesHeadCandidates(shuffled, split, 'alice@example.com')).toEqual(['6b09', 'd342', 'e19']);
  });

  it('nothing for an empty rule or without a user', () => {
    expect(seriesHeadCandidates(nearby, '', 'alice@example.com')).toEqual([]);
    expect(seriesHeadCandidates(nearby, split, undefined)).toEqual([]);
  });

  it('omits ids present in the exclude set', () => {
    const shuffled = [e19, h17, head, d18];
    expect(seriesHeadCandidates(shuffled, split, 'alice@example.com', new Set(['6b09', 'e19']))).toEqual(['d342']);
  });
});

describe('ruleMakes', () => {
  // Mondays and Fridays at 10:00 in Paris, from Monday 23 March 2026 (CET, 09:00Z).
  const series = { startDate: '2026-03-23T09:00:00.000Z', timeZone: 'Europe/Paris', recurrence: 'FREQ=WEEKLY;BYDAY=MO,FR;' };

  it('knows the series’ own occurrences, the first one included', () => {
    expect(ruleMakes(series, '2026-03-23T09:00:00.000Z')).toBe(true);
    expect(ruleMakes(series, '2026-03-27T09:00:00.000Z')).toBe(true);
  });

  it('keeps the time of day across DST (10:00 in Paris is 08:00Z from the 29th)', () => {
    expect(ruleMakes(series, '2026-03-30T08:00:00.000Z')).toBe(true);
    expect(ruleMakes(series, '2026-03-30T09:00:00.000Z')).toBe(false);
  });

  it('refuses another day, another time, or before the first', () => {
    expect(ruleMakes(series, '2026-03-24T09:00:00.000Z')).toBe(false);
    expect(ruleMakes(series, '2026-03-27T10:00:00.000Z')).toBe(false);
    expect(ruleMakes(series, '2026-03-20T09:00:00.000Z')).toBe(false);
  });

  it('stops at UNTIL, and makes nothing of a rule it cannot read or expand exactly', () => {
    const bounded = { ...series, recurrence: 'FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20260328T225959Z;' };
    expect(ruleMakes(bounded, '2026-03-27T09:00:00.000Z')).toBe(true);
    expect(ruleMakes(bounded, '2026-03-30T08:00:00.000Z')).toBe(false);
    expect(ruleMakes({ ...series, recurrence: '' }, '2026-03-23T09:00:00.000Z')).toBe(false);
    expect(ruleMakes({ ...series, recurrence: null }, '2026-03-23T09:00:00.000Z')).toBe(false);
    expect(ruleMakes({ ...series, recurrence: 'FREQ=MONTHLY;BYDAY=MO,FR;BYSETPOS=1' }, '2026-03-23T09:00:00.000Z')).toBe(false);
    expect(ruleMakes({ timeZone: series.timeZone, recurrence: series.recurrence }, '2026-03-23T09:00:00.000Z')).toBe(false);
  });
});
