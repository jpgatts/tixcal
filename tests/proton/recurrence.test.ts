import { describe, expect, it } from 'vitest';
import { icsStamp, untilFromLocalDate } from '../../src/calendar/rrule';
import { dayIn } from '../../src/calendar/zone';
import { countedRule, fromProton, nthOccurrence, occurrenceDays, type ProtonFrequencyModel } from '../../src/proton/recurrence';

// Friday 11 December 2026, as in the live capture of 2026-12-11.
const friday = { year: 2026, month: 12, day: 11 };
const custom = (rest: object) => ({ type: 'CUSTOM', interval: 1, weekly: { days: [] }, monthly: { type: 0 }, ends: { type: 'NEVER' }, ...rest });
const rrule = (result: ReturnType<typeof fromProton>) => (result.kind === 'rule' ? result.rrule : result.kind);

describe('fromProton', () => {
  it('is no rule for « Ne pas répéter », or a count below one', () => {
    expect(fromProton({ type: 'ONCE' }, friday)).toEqual({ kind: 'none' });
    expect(fromProton(custom({ frequency: 'DAILY', ends: { type: 'COUNT', count: 0 } }), friday)).toEqual({ kind: 'none' });
  });

  it('makes the presets explicit from the start date', () => {
    expect(rrule(fromProton({ type: 'DAILY', frequency: 'DAILY' }, friday))).toBe('FREQ=DAILY;');
    expect(rrule(fromProton({ type: 'WEEKLY', frequency: 'WEEKLY', weekly: { days: [5] } }, friday))).toBe('FREQ=WEEKLY;BYDAY=FR;');
    expect(rrule(fromProton({ type: 'MONTHLY', frequency: 'MONTHLY', monthly: { type: 0 } }, friday))).toBe('FREQ=MONTHLY;BYMONTHDAY=+11;');
    expect(rrule(fromProton({ type: 'YEARLY', frequency: 'YEARLY' }, friday))).toBe('FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=11;');
  });

  it('ignores weekly days a preset carries from another frequency', () => {
    // Proton reads `weekly` only when `frequency` is WEEKLY.
    expect(rrule(fromProton({ type: 'WEEKLY', frequency: 'DAILY', weekly: { days: [1, 3] } }, friday))).toBe('FREQ=WEEKLY;BYDAY=FR;');
  });

  it('reads the live capture: every 2 weeks on Monday and Friday, 5 times', () => {
    const result = fromProton(
      { type: 'CUSTOM', frequency: 'WEEKLY', interval: 2, weekly: { days: [1, 5] }, monthly: { type: 0 }, ends: { type: 'COUNT', count: 5 } },
      friday,
    );
    // Weeks of 7 Dec, 21 Dec, 4 Jan: Fri 11 Dec, Mon 21, Fri 25, Mon 4 Jan, Fri 8 Jan.
    expect(rrule(result)).toBe(`FREQ=WEEKLY;BYDAY=MO,FR;INTERVAL=2;UNTIL=${untilFromLocalDate('2027-01-08')};`);
    expect(result.kind === 'rule' ? result.count : undefined).toBe(5);
  });

  it('exposes no count for a rule without one', () => {
    const result = fromProton(custom({ frequency: 'DAILY' }), friday);
    expect(result.kind === 'rule' && 'count' in result).toBe(false);
  });

  it('says the weekdays of a month: nth, and last', () => {
    expect(rrule(fromProton(custom({ frequency: 'MONTHLY', monthly: { type: 1 } }), friday))).toBe('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=2;');
    // 25 December 2026 is the last Friday of the month.
    const lastFriday = { year: 2026, month: 12, day: 25 };
    expect(rrule(fromProton(custom({ frequency: 'MONTHLY', monthly: { type: -1 } }), lastFriday))).toBe('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;');
  });

  it('turns an end date into the end of that local day', () => {
    const until = new Date(2027, 2, 31).toISOString(); // Proton: local midnight
    expect(rrule(fromProton(custom({ frequency: 'DAILY', interval: 3, ends: { type: 'UNTIL', until } }), friday))).toBe(
      `FREQ=DAILY;INTERVAL=3;UNTIL=${untilFromLocalDate('2027-03-31')};`,
    );
  });

  describe('a series Proton cut (« Cet événement et les suivants » on the 17th)', () => {
    // Proton ends the original series just before the 17th's occurrence (09:00
    // local), and its form shows that as the day of the 17th.
    const cutAt = new Date(2026, 11, 17, 8, 59, 59);
    const stored = {
      year: cutAt.getUTCFullYear(),
      month: cutAt.getUTCMonth() + 1,
      day: cutAt.getUTCDate(),
      hours: cutAt.getUTCHours(),
      minutes: cutAt.getUTCMinutes(),
      seconds: cutAt.getUTCSeconds(),
      isUTC: true,
    };
    const ending = (day: number, vcalRruleValue: object) =>
      custom({ frequency: 'DAILY', ends: { type: 'UNTIL', until: new Date(2026, 11, day).toISOString() }, vcalRruleValue });

    it('keeps the stored instant, which leaves the 17th out', () => {
      expect(rrule(fromProton(ending(17, { until: stored }), friday))).toBe(`FREQ=DAILY;UNTIL=${icsStamp(cutAt)};`);
    });

    it('reads a stored time without Z as local', () => {
      const floating = { year: 2026, month: 12, day: 17, hours: 8, minutes: 59, seconds: 59, isUTC: false };
      expect(rrule(fromProton(ending(17, { until: floating }), friday))).toBe(`FREQ=DAILY;UNTIL=${icsStamp(cutAt)};`);
    });

    it('takes the end of the day the user picked instead', () => {
      expect(rrule(fromProton(ending(20, { until: stored }), friday))).toBe(`FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-20')};`);
    });

    it('takes the end of the day without a stored time', () => {
      const endOf17 = `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-17')};`;
      expect(rrule(fromProton(ending(17, {}), friday))).toBe(endOf17);
      expect(rrule(fromProton(ending(17, { until: null }), friday))).toBe(endOf17);
      // A date-only UNTIL (an all-day series) already means the whole day.
      expect(rrule(fromProton(ending(17, { until: { year: 2026, month: 12, day: 17 } }), friday))).toBe(endOf17);
    });
  });

  it('refuses what the add-in’s shapes cannot say, rather than approximate it', () => {
    const kinds = [
      fromProton({ type: 'OTHER' }, friday),
      custom({ frequency: 'YEARLY', interval: 2 }),
      custom({ frequency: 'WEEKLY', weekly: { days: [1, 2] } }), // the start (Friday) is not one of them
      custom({ frequency: 'WEEKLY', interval: 1500, weekly: { days: [5] } }),
      custom({ frequency: 'MONTHLY', monthly: { type: -1 } }), // 11 Dec is not the last Friday
      custom({ frequency: 'DAILY', ends: { type: 'UNTIL', until: null } }),
    ].map((model) => ('kind' in model ? model : fromProton(model, friday)).kind);
    expect(kinds).toEqual(Array(6).fill('unsupported'));
    // The fifth Tuesday of a month (29 December 2026).
    expect(fromProton(custom({ frequency: 'MONTHLY', monthly: { type: 1 } }), { year: 2026, month: 12, day: 29 }).kind).toBe('unsupported');
  });
});

describe('fromProton, when Proton changes its model', () => {
  // Each part the reading depends on, renamed: a single meeting with a word, never another rule.
  it.each([
    ['no interval (every 2 weeks read as every week)', { interval: undefined }],
    ['no end (an end read as none)', { ends: undefined }],
    ['an end without its type', { ends: { kind: 'COUNT', count: 5 } }],
    ['a count end without its count (read as no rule at all)', { ends: { type: 'COUNT', number: 5 } }],
    ['weekly days renamed (the days read as the start’s)', { weekly: { weekdays: [1, 5] } }],
    ['weekly days of another kind', { weekly: { days: ['MO', 'FR'] } }],
  ])('refuses a custom weekly rule with %s', (_case, change) => {
    const model = { ...custom({ frequency: 'WEEKLY', interval: 2, weekly: { days: [1, 5] }, ends: { type: 'COUNT', count: 5 } }), ...change };
    expect(fromProton(model as ProtonFrequencyModel, friday, undefined, 'fr')).toEqual({
      kind: 'unsupported',
      why: 'la règle de répétition de Proton est illisible',
    });
  });

  it('refuses a custom monthly rule without its type (an nth weekday read as a date)', () => {
    expect(fromProton(custom({ frequency: 'MONTHLY', monthly: {} }), friday).kind).toBe('unsupported');
  });

  it('still reads the presets, which carry no custom parts', () => {
    expect(rrule(fromProton({ type: 'WEEKLY', frequency: 'WEEKLY' }, friday))).toBe('FREQ=WEEKLY;BYDAY=FR;');
  });
});

describe('nthOccurrence', () => {
  it('counts the start as the first', () => {
    expect(nthOccurrence({ freq: 'DAILY' }, friday, 1)).toEqual(friday);
    expect(nthOccurrence({ freq: 'DAILY', interval: 2 }, friday, 3)).toEqual({ year: 2026, month: 12, day: 15 });
  });

  it('skips the months without the day', () => {
    const jan31 = { year: 2027, month: 1, day: 31 };
    // 31 Jan, (Feb), 31 Mar, (Apr), 31 May.
    expect(nthOccurrence({ freq: 'MONTHLY', byMonthDay: 31 }, jan31, 3)).toEqual({ year: 2027, month: 5, day: 31 });
    // 29 Feb 2028, then 2032.
    expect(nthOccurrence({ freq: 'YEARLY', byMonth: 2, byMonthDay: 29 }, { year: 2028, month: 2, day: 29 }, 2)).toEqual({ year: 2032, month: 2, day: 29 });
  });

  it('finds the nth and the last weekday of later months', () => {
    expect(nthOccurrence({ freq: 'MONTHLY', byDay: ['FR'], bySetPos: 2 }, friday, 2)).toEqual({ year: 2027, month: 1, day: 8 });
    expect(nthOccurrence({ freq: 'MONTHLY', byDay: ['FR'], bySetPos: -1 }, { year: 2026, month: 12, day: 25 }, 3)).toEqual({ year: 2027, month: 2, day: 26 });
  });

  it('walks weeks from Monday, skipping the off weeks', () => {
    const sunday = { year: 2026, month: 12, day: 13 };
    // Week of Mon 7 Dec: Sun 13. Week of 21 Dec: Mon 21, Sun 27. Week of 4 Jan: Mon 4.
    expect(nthOccurrence({ freq: 'WEEKLY', interval: 2, byDay: ['SU', 'MO'] }, sunday, 4)).toEqual({ year: 2027, month: 1, day: 4 });
  });

  it('rejects NaN, non-integer and out-of-range counts immediately', () => {
    expect(nthOccurrence({ freq: 'DAILY' }, friday, Number.NaN)).toBeNull();
    expect(nthOccurrence({ freq: 'DAILY' }, friday, 1.5)).toBeNull();
    expect(nthOccurrence({ freq: 'DAILY' }, friday, Number.POSITIVE_INFINITY)).toBeNull();
    expect(nthOccurrence({ freq: 'DAILY' }, friday, 1001)).toBeNull();
    expect(countedRule('FREQ=DAILY;', Number.NaN, friday, friday)).toBeNull();
    expect(countedRule('FREQ=DAILY;', 2.5, friday, friday)).toBeNull();
    expect(fromProton(custom({ frequency: 'DAILY', ends: { type: 'COUNT', count: Number.NaN } }), friday).kind).toBe('unsupported');
    expect(fromProton(custom({ frequency: 'DAILY', ends: { type: 'COUNT', count: 2.5 } }), friday).kind).toBe('unsupported');
  });

  it('refuses rules whose last occurrence overflows ICS year 9999 (INTERVAL=999 + COUNT=1000)', () => {
    expect(
      fromProton(custom({ frequency: 'MONTHLY', interval: 999, ends: { type: 'COUNT', count: 1000 } }), friday).kind,
    ).toBe('unsupported');
    expect(nthOccurrence({ freq: 'MONTHLY', interval: 999, byMonthDay: 11 }, friday, 1000)).toBeNull();
  });

  it('never yields days before start in MONTHLY/YEARLY and respects byMonth and interval in YEARLY', () => {
    const midMonth = { year: 2026, month: 12, day: 15 };
    const take = (gen: Generator<{ year: number; month: number; day: number }>, n: number) => {
      const out = [];
      for (const item of gen) {
        out.push(item);
        if (out.length === n) break;
      }
      return out;
    };
    // MONTHLY day 10 from Dec 15 must skip Dec 10 and start at Jan 10, 2027.
    expect(take(occurrenceDays({ freq: 'MONTHLY', byMonthDay: 10 }, midMonth), 2)).toEqual([
      { year: 2027, month: 1, day: 10 },
      { year: 2027, month: 2, day: 10 },
    ]);
    // MONTHLY 1st Monday from Dec 15 must skip Dec 7 and start at Jan 4, 2027.
    expect(take(occurrenceDays({ freq: 'MONTHLY', byDay: ['MO'], bySetPos: 1 }, midMonth), 1)).toEqual([
      { year: 2027, month: 1, day: 4 },
    ]);
    // YEARLY with byMonth earlier than start.month and interval: 2 skips 2026 and starts at 2028.
    expect(take(occurrenceDays({ freq: 'YEARLY', byMonth: 3, byMonthDay: 10, interval: 2 }, midMonth), 2)).toEqual([
      { year: 2028, month: 3, day: 10 },
      { year: 2030, month: 3, day: 10 },
    ]);
  });
});

describe('countedRule', () => {
  const monday14 = { year: 2026, month: 12, day: 14 };
  const thursday17 = { year: 2026, month: 12, day: 17 };
  // What fromProton writes for "every day, 5 times" opened on the 17th.
  const daily = `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-21')};`;

  it('counts from the series’ first occurrence (live case of 2026-12-11)', () => {
    expect(countedRule(daily, 5, monday14, thursday17)).toEqual({ kind: 'rule', rrule: `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-18')};` });
  });

  it('keeps the rest of the rule', () => {
    const weekly = `FREQ=WEEKLY;BYDAY=MO,FR;INTERVAL=2;UNTIL=${untilFromLocalDate('2027-01-22')};`;
    // From Mon 14 Dec: 14, 18, 28 Dec, 1 Jan.
    expect(countedRule(weekly, 4, monday14, thursday17)).toEqual({
      kind: 'rule',
      rrule: `FREQ=WEEKLY;BYDAY=MO,FR;INTERVAL=2;UNTIL=${untilFromLocalDate('2027-01-01')};`,
    });
  });

  it('is exhausted when the last occurrence comes before the one edited, and the day itself still counts', () => {
    expect(countedRule(daily, 3, monday14, thursday17)).toEqual({ kind: 'exhausted' });
    expect(countedRule(daily, 4, monday14, thursday17)).toEqual({ kind: 'rule', rrule: `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-17')};` });
  });

  it('is null for a rule it cannot read', () => {
    expect(countedRule('nonsense', 5, monday14, thursday17)).toBeNull();
    expect(countedRule(daily, 0, monday14, thursday17)).toBeNull();
  });
});

describe('in the event’s zone', () => {
  // 23:30 in New York on Thu 17 December 2026 is 04:30Z on the 18th, a Friday in Paris.
  const start = '2026-12-18T04:30:00.000Z';
  const inNewYork = dayIn(start, 'America/New_York') as { year: number; month: number; day: number };
  const inParis = dayIn(start, 'Europe/Paris') as { year: number; month: number; day: number };
  const daily = (ends: object, vcalRruleValue?: object) => custom({ frequency: 'DAILY', ends, ...(vcalRruleValue === undefined ? {} : { vcalRruleValue }) });

  it('takes the weekday and the end of the last day where the event is', () => {
    const weekly = { type: 'WEEKLY', frequency: 'WEEKLY', weekly: { days: [] } };
    expect(rrule(fromProton(weekly, inNewYork, 'America/New_York'))).toBe('FREQ=WEEKLY;BYDAY=TH;');
    expect(rrule(fromProton(weekly, inParis, 'Europe/Paris'))).toBe('FREQ=WEEKLY;BYDAY=FR;');
    // Three times: 17–19 in New York, 18–20 in Paris, each to the end of its day there.
    expect(rrule(fromProton(daily({ type: 'COUNT', count: 3 }), inNewYork, 'America/New_York'))).toBe('FREQ=DAILY;UNTIL=20261220T045959Z;');
    expect(rrule(fromProton(daily({ type: 'COUNT', count: 3 }), inParis, 'Europe/Paris'))).toBe('FREQ=DAILY;UNTIL=20261220T225959Z;');
  });

  it('ends a day picked in the form at the end of that day in the zone', () => {
    // The form's day is a browser-local midnight, whatever the event's zone.
    const until = { type: 'UNTIL', until: new Date(2026, 11, 20).toISOString() };
    expect(rrule(fromProton(daily(until), inNewYork, 'America/New_York'))).toBe('FREQ=DAILY;UNTIL=20261221T045959Z;');
    expect(rrule(fromProton(daily(until), inNewYork, 'Asia/Vladivostok'))).toBe('FREQ=DAILY;UNTIL=20261220T135959Z;');
  });

  it('reads a stored floating UNTIL, and its day, in the zone', () => {
    const form17 = { type: 'UNTIL', until: new Date(2026, 11, 17).toISOString() };
    const floating = { until: { year: 2026, month: 12, day: 17, hours: 8, minutes: 59, seconds: 59, isUTC: false } };
    expect(rrule(fromProton(daily(form17, floating), inNewYork, 'America/New_York'))).toBe('FREQ=DAILY;UNTIL=20261217T135959Z;');
    // 22:59:59 on the 17th in New York, already the 18th in Paris.
    const utc = { until: { year: 2026, month: 12, day: 18, hours: 3, minutes: 59, seconds: 59, isUTC: true } };
    expect(rrule(fromProton(daily(form17, utc), inNewYork, 'America/New_York'))).toBe('FREQ=DAILY;UNTIL=20261218T035959Z;');
    // Not the 17th in Paris: the end of the form's day there.
    expect(rrule(fromProton(daily(form17, utc), inNewYork, 'Europe/Paris'))).toBe('FREQ=DAILY;UNTIL=20261217T225959Z;');
  });

  it('counts the rule again in the zone', () => {
    const monday14 = { year: 2026, month: 12, day: 14 };
    const thursday17 = { year: 2026, month: 12, day: 17 };
    expect(countedRule('FREQ=DAILY;', 5, monday14, thursday17, 'America/New_York')).toEqual({
      kind: 'rule',
      rrule: 'FREQ=DAILY;UNTIL=20261219T045959Z;',
    });
    expect(countedRule('FREQ=DAILY;', 5, monday14, thursday17, 'Asia/Vladivostok')).toEqual({
      kind: 'rule',
      rrule: 'FREQ=DAILY;UNTIL=20261218T135959Z;',
    });
  });
});
