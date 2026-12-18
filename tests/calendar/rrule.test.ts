import { describe, expect, it } from 'vitest';
import type { Recurrence } from '../../src/calendar/rrule';
import {
  describeRecurrence,
  describeRRule,
  icsStamp,
  localDateFromUntil,
  parseRRule,
  toRRule,
  untilFromLocalDate,
  weekdayOf,
} from '../../src/calendar/rrule';

/**
 * The shapes in this block are transcribed from
 * docs/reference/outlook-addin-comparison.md, which read them off
 * `Src/Impl/TOARecurrence.pas`. They are the only evidence anyone has of what
 * the TMMS accepts in this field, so they are pinned literally — trailing
 * semicolon, `+` sign, part order and all. If one of these assertions is ever
 * "cleaned up", we stop sending what Tixeo's own client sends.
 */
describe('toRRule — the shapes Tixeo’s Outlook add-in emits', () => {
  it('writes a daily series', () => {
    expect(toRRule({ freq: 'DAILY' })).toBe('FREQ=DAILY;');
  });

  it('writes a weekly series as FREQ then a comma list of days', () => {
    expect(toRRule({ freq: 'WEEKLY', byDay: ['MO', 'WE'] })).toBe('FREQ=WEEKLY;BYDAY=MO,WE;');
  });

  it('writes BYMONTHDAY with the add-in’s explicit plus sign', () => {
    expect(toRRule({ freq: 'MONTHLY', byMonthDay: 15 })).toBe('FREQ=MONTHLY;BYMONTHDAY=+15;');
  });

  it('writes the nth-weekday monthly form as BYDAY plus BYSETPOS', () => {
    expect(toRRule({ freq: 'MONTHLY', byDay: ['FR'], bySetPos: 2 })).toBe(
      'FREQ=MONTHLY;BYDAY=FR;BYSETPOS=2;',
    );
  });

  it('writes "last" as -1, which is what the add-in converts Outlook’s 5 into', () => {
    expect(toRRule({ freq: 'MONTHLY', byDay: ['FR'], bySetPos: -1 })).toBe(
      'FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;',
    );
  });

  it('writes a yearly series as BYMONTH plus BYMONTHDAY', () => {
    expect(toRRule({ freq: 'YEARLY', byMonth: 9, byMonthDay: 4 })).toBe(
      'FREQ=YEARLY;BYMONTH=9;BYMONTHDAY=4;',
    );
  });

  it('puts INTERVAL after the BY* parts, not before them', () => {
    expect(toRRule({ freq: 'WEEKLY', byDay: ['TU'], interval: 2 })).toBe(
      'FREQ=WEEKLY;BYDAY=TU;INTERVAL=2;',
    );
  });

  it('omits INTERVAL when it is 1, as the add-in does', () => {
    expect(toRRule({ freq: 'WEEKLY', byDay: ['TU'], interval: 1 })).toBe('FREQ=WEEKLY;BYDAY=TU;');
  });

  /**
   * Not a quirk we are free to normalise away: the add-in deliberately omits
   * INTERVAL on both yearly variants, so an interval asked for here is dropped
   * rather than sent in a shape the server has never been given.
   */
  it('omits INTERVAL on a yearly series even when one is set', () => {
    expect(toRRule({ freq: 'YEARLY', byMonth: 3, byMonthDay: 1, interval: 2 })).toBe(
      'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=1;',
    );
  });

  it('puts UNTIL last', () => {
    expect(toRRule({ freq: 'DAILY', interval: 3, until: '20270101T225959Z' })).toBe(
      'FREQ=DAILY;INTERVAL=3;UNTIL=20270101T225959Z;',
    );
  });

  it('orders BYDAY by week position however the days were supplied', () => {
    expect(toRRule({ freq: 'WEEKLY', byDay: ['FR', 'MO', 'SU'] })).toBe(
      'FREQ=WEEKLY;BYDAY=SU,MO,FR;',
    );
  });
});

describe('parseRRule', () => {
  const cases: readonly Recurrence[] = [
    { freq: 'DAILY' },
    { freq: 'DAILY', interval: 4 },
    { freq: 'WEEKLY', byDay: ['MO', 'TH'] },
    { freq: 'WEEKLY', byDay: ['WE'], interval: 2, until: '20270101T225959Z' },
    { freq: 'MONTHLY', byMonthDay: 15 },
    { freq: 'MONTHLY', byDay: ['FR'], bySetPos: -1 },
    { freq: 'YEARLY', byMonth: 9, byMonthDay: 4 },
  ];

  it.each(cases)('round-trips %j', (recurrence) => {
    expect(parseRRule(toRRule(recurrence))).toEqual(recurrence);
  });

  it('accepts an RRULE: prefixed property', () => {
    expect(parseRRule('RRULE:FREQ=WEEKLY;BYDAY=MO')).toEqual({ freq: 'WEEKLY', byDay: ['MO'] });
  });

  it('accepts a full DTSTART/RRULE block, ignoring the DTSTART', () => {
    // DTSTART constrains the first occurrence, which `startDate` already
    // carries — so dropping it loses nothing we would have sent.
    expect(parseRRule('DTSTART:20260907T140000Z\r\nRRULE:FREQ=DAILY')).toEqual({ freq: 'DAILY' });
  });

  it('accepts lower case and stray whitespace', () => {
    expect(parseRRule('  freq=weekly ; byday=mo,we ; interval=2 ')).toEqual({
      freq: 'WEEKLY',
      byDay: ['MO', 'WE'],
      interval: 2,
    });
  });

  it('reads a date-only UNTIL as the end of that day', () => {
    // Midnight would drop the last day's occurrences.
    expect(parseRRule('FREQ=DAILY;UNTIL=20270101')?.until).toBe('20270101T235959Z');
  });

  it('refuses BYSETPOS=5 rather than rewriting it to -1 (last)', () => {
    expect(parseRRule('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=5')).toBeNull();
  });

  it('refuses calendar-overflow UNTIL stamps and date-only values', () => {
    expect(parseRRule('FREQ=DAILY;UNTIL=20260231T235959Z')).toBeNull();
    expect(parseRRule('FREQ=DAILY;UNTIL=20260231')).toBeNull();
    expect(parseRRule('FREQ=DAILY;UNTIL=20260229T120000Z')).toBeNull();
    expect(parseRRule('FREQ=DAILY;UNTIL=20261231T250000Z')).toBeNull();
    expect(parseRRule('FREQ=DAILY;UNTIL=20280229T120000Z')?.until).toBe('20280229T120000Z');
  });

  it('refuses EXDATE, RDATE, and multiple RRULE lines rather than dropping them', () => {
    expect(parseRRule('DTSTART:20260907T140000Z\r\nRRULE:FREQ=DAILY\r\nEXDATE:20260909T140000Z')).toBeNull();
    expect(parseRRule('RRULE:FREQ=DAILY\nRDATE:20260910T140000Z')).toBeNull();
    expect(parseRRule('RRULE:FREQ=DAILY\nRRULE:FREQ=WEEKLY;BYDAY=MO')).toBeNull();
    expect(parseRRule('EXDATE:20260909T140000Z')).toBeNull();
  });

  /**
   * The load-bearing group. A rule we only half-understand must parse as null so
   * the caller carries the original string through untouched. Parsing it as a
   * best effort would re-emit a different series than the one stored — the
   * occurrences would move, on a save the user thought only changed the subject.
   */
  describe('refuses anything it could not re-emit faithfully', () => {
    it.each([
      ['a part we do not model', 'FREQ=WEEKLY;BYDAY=MO;WKST=SU'],
      ['COUNT, which we have no field for', 'FREQ=DAILY;COUNT=10'],
      ['BYWEEKNO', 'FREQ=YEARLY;BYWEEKNO=20'],
      ['a numbered weekday', 'FREQ=MONTHLY;BYDAY=2FR'],
      ['a negative BYMONTHDAY counting from the month end', 'FREQ=MONTHLY;BYMONTHDAY=-1'],
      ['a BYSETPOS out of range', 'FREQ=MONTHLY;BYDAY=FR;BYSETPOS=9'],
      ['a missing FREQ', 'BYDAY=MO;INTERVAL=2'],
      ['an unknown FREQ', 'FREQ=HOURLY'],
      ['a part stated twice', 'FREQ=DAILY;INTERVAL=2;INTERVAL=3'],
      ['a malformed chunk', 'FREQ=DAILY;;;=;'],
      ['an unreadable UNTIL', 'FREQ=DAILY;UNTIL=next-year'],
      ['an out-of-range BYMONTH', 'FREQ=YEARLY;BYMONTH=13;BYMONTHDAY=1'],
      ['nothing at all', ''],
    ])('refuses %s', (_why, rule) => {
      expect(parseRRule(rule)).toBeNull();
    });

    it('refuses undefined', () => {
      expect(parseRRule(undefined)).toBeNull();
    });

    /**
     * The case the re-emission check exists for. Both parts are read; only the
     * BYSETPOS branch is written; so accepting this would silently drop the
     * BYMONTHDAY on the next save.
     */
    it('refuses a monthly rule carrying both a day and a position', () => {
      expect(parseRRule('FREQ=MONTHLY;BYMONTHDAY=+15;BYDAY=FR;BYSETPOS=2')).toBeNull();
    });
  });
});

describe('UNTIL is an instant, not a date', () => {
  /**
   * The bug this prevents: tagging the local date with `Z` ends the series at
   * 00:00 UTC on the last day, which east of Greenwich is before the last
   * occurrence. The stamp must be the *end* of the local day.
   */
  it('takes the local end of the chosen day', () => {
    const until = untilFromLocalDate('2027-01-01');
    expect(until).not.toBeNull();
    const expected = icsStamp(new Date(2027, 0, 1, 23, 59, 59));
    expect(until).toBe(expected);
  });

  it('round-trips back to the day the user picked', () => {
    const until = untilFromLocalDate('2027-03-15');
    expect(until).not.toBeNull();
    expect(localDateFromUntil(until ?? '')).toBe('2027-03-15');
  });

  it('refuses a day the calendar does not hold rather than rolling it over', () => {
    // `new Date(2027, 1, 31)` is silently 3 March, which would move the end of
    // the series without saying so.
    expect(untilFromLocalDate('2027-02-31')).toBeNull();
  });

  it('refuses a malformed date', () => {
    expect(untilFromLocalDate('15/03/2027')).toBeNull();
  });

  it('reads an unparseable stamp as no end date', () => {
    expect(localDateFromUntil('nonsense')).toBe('');
    expect(localDateFromUntil(undefined)).toBe('');
  });
});

describe('describeRecurrence', () => {
  it.each([
    [{ freq: 'DAILY' } as Recurrence, 'Every day'],
    [{ freq: 'DAILY', interval: 3 } as Recurrence, 'Every 3 days'],
    [{ freq: 'WEEKLY', byDay: ['MO'] } as Recurrence, 'Every week on Monday'],
    [
      { freq: 'WEEKLY', byDay: ['MO', 'WE', 'FR'], interval: 2 } as Recurrence,
      'Every 2 weeks on Monday, Wednesday and Friday',
    ],
    [{ freq: 'MONTHLY', byMonthDay: 15 } as Recurrence, 'Every month on day 15'],
    [
      { freq: 'MONTHLY', byDay: ['FR'], bySetPos: -1 } as Recurrence,
      'Every month on the last Friday',
    ],
    [
      { freq: 'MONTHLY', byDay: ['TU'], bySetPos: 2 } as Recurrence,
      'Every month on the second Tuesday',
    ],
    [{ freq: 'YEARLY', byMonth: 9, byMonthDay: 4 } as Recurrence, 'Every year on 4 September'],
  ])('describes %j', (recurrence, expected) => {
    expect(describeRecurrence(recurrence)).toBe(expected);
  });

  it('names the end date in local terms', () => {
    const until = untilFromLocalDate('2027-01-01') ?? '';
    expect(describeRecurrence({ freq: 'DAILY', until })).toContain('until');
    expect(describeRecurrence({ freq: 'DAILY', until })).toContain('2027');
  });
});

describe('describeRRule', () => {
  /**
   * Found in Thunderbird: cloud.tixeo.com sends `recurrence: null` for a
   * meeting that does not repeat, where the DTO types it as an optional string.
   * The TypeError this threw escaped the render and left the meeting detail
   * stuck on its loading line with no error shown anywhere.
   */
  it('reads an explicit null as no recurrence, the way the server sends it', () => {
    expect(describeRRule(null)).toBe('');
  });

  it('summarises a rule it understands', () => {
    expect(describeRRule('FREQ=WEEKLY;BYDAY=MO;')).toBe('Every week on Monday');
  });

  /**
   * The honest fallback: a rule another client wrote in a shape we do not model
   * still tells the user their meeting repeats, and shows the rule rather than
   * pretending to summarise it.
   */
  it('shows the raw rule when it cannot summarise it', () => {
    expect(describeRRule('FREQ=DAILY;COUNT=10')).toBe('FREQ=DAILY;COUNT=10');
  });

  it('is empty for no recurrence', () => {
    expect(describeRRule(undefined)).toBe('');
    expect(describeRRule('   ')).toBe('');
  });
});

describe('weekdayOf', () => {
  it('names the day a date falls on, so a new weekly series starts on it', () => {
    // 2026-09-07 is a Monday.
    expect(weekdayOf(new Date(2026, 8, 7))).toBe('MO');
    expect(weekdayOf(new Date(2026, 8, 13))).toBe('SU');
  });
});
