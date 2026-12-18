import { describe, expect, it } from 'vitest';
import { parseProtonDate, parseProtonTime } from '../../src/proton/date-parse';

describe('parseProtonDate', () => {
  it('reads the French format Proton shows (measured: "10 déc. 2026")', () => {
    expect(parseProtonDate('10 déc. 2026', 'fr-FR')).toEqual({ year: 2026, month: 11, day: 10 });
  });

  it.each([
    ['1 janv. 2027', 0],
    ['3 févr. 2027', 1],
    ['3 mars 2027', 2],
    ['3 mai 2027', 4],
    ['3 juin 2027', 5],
    ['3 juil. 2027', 6],
    ['3 août 2027', 7],
    ['3 sept. 2027', 8],
  ])('tells the French months apart: %s', (text, month) => {
    expect(parseProtonDate(text, 'fr-FR')?.month).toBe(month);
  });

  it('reads the English format', () => {
    expect(parseProtonDate('Dec 10, 2026', 'en-US')).toEqual({ year: 2026, month: 11, day: 10 });
  });

  it('falls back to English month names on a French page', () => {
    expect(parseProtonDate('Dec 10, 2026', 'fr-FR')).toEqual({ year: 2026, month: 11, day: 10 });
  });

  it('copes with non-breaking spaces', () => {
    expect(parseProtonDate('10 déc. 2026', 'fr')).toEqual({ year: 2026, month: 11, day: 10 });
  });

  it('does not confuse weekday prefix "mar." (mardi/martes) with March', () => {
    expect(parseProtonDate('mar. 15 déc. 2026', 'fr-FR')).toEqual({ year: 2026, month: 11, day: 15 });
    expect(parseProtonDate('mar., 15 déc. 2026', 'fr-FR')).toEqual({ year: 2026, month: 11, day: 15 });
    expect(parseProtonDate('mar. 15 dic. 2026', 'es-ES')).toEqual({ year: 2026, month: 11, day: 15 });
    expect(parseProtonDate('Tue, Dec 15, 2026', 'en-US')).toEqual({ year: 2026, month: 11, day: 15 });
    expect(parseProtonDate('Mar 15, 2026', 'en-US')).toEqual({ year: 2026, month: 2, day: 15 });
  });

  it('reads inflected / genitive month names (Czech, Russian)', () => {
    expect(parseProtonDate('15. prosince 2026', 'cs-CZ')).toEqual({ year: 2026, month: 11, day: 15 });
    expect(parseProtonDate('15 декабря 2026', 'ru-RU')).toEqual({ year: 2026, month: 11, day: 15 });
  });

  it('refuses what it cannot read rather than guessing', () => {
    expect(parseProtonDate('10/12/2026', 'fr-FR')).toBeNull();
    expect(parseProtonDate('', 'fr-FR')).toBeNull();
    expect(parseProtonDate('31 févr. 2027', 'fr-FR')).toBeNull();
  });
});

describe('parseProtonTime', () => {
  it.each([
    ['14:30', 14, 30],
    ['14.30', 14, 30],
    ['09.05', 9, 5],
    ['09:05', 9, 5],
    ['14 h 30', 14, 30],
    ['2:30 PM', 14, 30],
    ['2.30 p.m.', 14, 30],
    ['12:00 AM', 0, 0],
    ['12:15 p.m.', 12, 15],
  ])('%s', (text, hours, minutes) => {
    expect(parseProtonTime(text)).toEqual({ hours, minutes });
  });

  it('refuses nonsense', () => {
    expect(parseProtonTime('25:00')).toBeNull();
    expect(parseProtonTime('13:00 PM')).toBeNull();
    expect(parseProtonTime('14:3099')).toBeNull();
    expect(parseProtonTime('114:30')).toBeNull();
    expect(parseProtonTime('14:30 extra')).toBeNull();
    expect(parseProtonTime('')).toBeNull();
  });
});
