import { describe, expect, it } from 'vitest';
import { browserTimeZone, dayIn, instantIn, instantOf, isTimeZone, wallTime, zoneOf } from '../../src/calendar/zone';

const wall = (year: number, month: number, day: number, hour: number, minute = 0) => ({ year, month, day, hour, minute, second: 0 });
const iso = (at: number) => new Date(at).toISOString();

describe('isTimeZone', () => {
  it('takes IANA names the engine knows', () => {
    for (const zone of ['Europe/Paris', 'America/New_York', 'Asia/Vladivostok', 'America/Argentina/Buenos_Aires', 'UTC', 'Etc/GMT+5']) {
      expect(isTimeZone(zone)).toBe(true);
    }
  });

  it('refuses anything else, offsets included', () => {
    for (const zone of ['', 'Nowhere/Unknown', '+01:00', 'GMT-5 • America/New_York', null, undefined, 42]) {
      expect(isTimeZone(zone)).toBe(false);
    }
  });
});

describe('instantIn', () => {
  it('reads a wall time in the named zone (the live case of 2026-12-11)', () => {
    expect(iso(instantIn(wall(2026, 12, 17, 6), 'America/New_York'))).toBe('2026-12-17T11:00:00.000Z');
    expect(iso(instantIn(wall(2026, 12, 17, 21, 30), 'Asia/Vladivostok'))).toBe('2026-12-17T11:30:00.000Z');
  });

  it('follows DST', () => {
    // Paris: UTC+1 in winter, UTC+2 from 28 March 2027, 02:00 → 03:00.
    expect(iso(instantIn(wall(2027, 3, 27, 9), 'Europe/Paris'))).toBe('2027-03-27T08:00:00.000Z');
    expect(iso(instantIn(wall(2027, 3, 28, 1, 30), 'Europe/Paris'))).toBe('2027-03-28T00:30:00.000Z');
    expect(iso(instantIn(wall(2027, 3, 28, 3, 30), 'Europe/Paris'))).toBe('2027-03-28T01:30:00.000Z');
    expect(iso(instantIn(wall(2027, 3, 29, 9), 'Europe/Paris'))).toBe('2027-03-29T07:00:00.000Z');
    // New York: 14 March 2027.
    expect(iso(instantIn(wall(2027, 3, 15, 6), 'America/New_York'))).toBe('2027-03-15T10:00:00.000Z');
    // A repeated wall time (31 October 2027, 02:30 twice in Paris) is one of its two instants.
    expect(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z']).toContain(iso(instantIn(wall(2027, 10, 31, 2, 30), 'Europe/Paris')));
  });

  it('advances spring-forward gap wall times across both negative and positive UTC offsets', () => {
    // Negative offsets: must advance forward across the gap, never jump backward.
    // America/New_York: 2026-03-08 02:00 EST -> 03:00 EDT; 02:30 -> 03:30 EDT = 07:30Z.
    expect(iso(instantIn(wall(2026, 3, 8, 2, 30), 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z');
    // America/Sao_Paulo: 2018-11-04 00:00 BRT (-3) -> 01:00 BRST (-2); 00:30 -> 01:30 BRST = 03:30Z.
    expect(iso(instantIn(wall(2018, 11, 4, 0, 30), 'America/Sao_Paulo'))).toBe('2018-11-04T03:30:00.000Z');
    // Positive offsets: Europe/Paris 2026-03-29 02:30 -> 03:30 CEST = 01:30Z.
    expect(iso(instantIn(wall(2026, 3, 29, 2, 30), 'Europe/Paris'))).toBe('2026-03-29T01:30:00.000Z');
    // Southern hemisphere positive offset: Australia/Sydney 2026-10-04 02:30 -> 03:30 AEDT = 2026-10-03T16:30Z.
    expect(iso(instantIn(wall(2026, 10, 4, 2, 30), 'Australia/Sydney'))).toBe('2026-10-03T16:30:00.000Z');
    // Fall-back in a negative offset: America/New_York 2026-11-01 01:30 (EDT 05:30Z or EST 06:30Z).
    expect(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']).toContain(
      iso(instantIn(wall(2026, 11, 1, 1, 30), 'America/New_York')),
    );
  });

  it('returns NaN instead of throwing RangeError on non-finite or out-of-range inputs', () => {
    const paris = zoneOf('Europe/Paris');
    expect(instantOf(wall(Number.NaN, 3, 8, 2, 30), paris)).toBeNaN();
    expect(instantOf(wall(300_000, 1, 1, 0, 0), paris)).toBeNaN();
    expect(wallTime(Number.NaN, paris).year).toBeNaN();
    expect(wallTime(Number.POSITIVE_INFINITY, paris).year).toBeNaN();
    expect(wallTime(9e15, paris).year).toBeNaN();
    expect(dayIn(Number.NaN, 'Europe/Paris')).toBeNull();
    expect(dayIn(9e15, 'Europe/Paris')).toBeNull();
  });

  it('uses the browser’s zone when the zone is missing or unknown', () => {
    const local = new Date(2026, 11, 17, 6).getTime();
    expect(instantIn(wall(2026, 12, 17, 6), undefined)).toBe(local);
    expect(instantIn(wall(2026, 12, 17, 6), 'Nowhere/Unknown')).toBe(local);
    expect(instantIn(wall(2026, 12, 17, 6), browserTimeZone())).toBe(local);
  });
});

describe('dayIn', () => {
  it('is the day the instant falls on in the zone', () => {
    // 23:30 in New York on the 17th: already the 18th in Paris.
    const late = '2026-12-18T04:30:00.000Z';
    expect(dayIn(late, 'America/New_York')).toEqual({ year: 2026, month: 12, day: 17 });
    expect(dayIn(late, 'Europe/Paris')).toEqual({ year: 2026, month: 12, day: 18 });
    expect(dayIn(Date.parse(late), 'Asia/Vladivostok')).toEqual({ year: 2026, month: 12, day: 18 });
  });

  it('uses the browser’s zone when the zone is missing or unknown, and is null for no instant', () => {
    const at = new Date(2026, 11, 17, 23, 30);
    const local = { year: 2026, month: 12, day: 17 };
    expect(dayIn(at.toISOString(), undefined)).toEqual(local);
    expect(dayIn(at.getTime(), 'Nowhere/Unknown')).toEqual(local);
    expect(dayIn('not a date', 'Europe/Paris')).toBeNull();
  });
});
