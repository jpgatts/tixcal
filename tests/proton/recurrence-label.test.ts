import { describe, expect, it } from 'vitest';
import { repeats } from '../../src/proton/editor';

describe('repeats', () => {
  it('reads « Ne pas répéter » as a single event, whatever the spacing or accents', () => {
    expect(repeats('Ne pas répéter', 'fr')).toBe(false);
    expect(repeats('  ne  pas repeter ', 'fr-FR')).toBe(false);
    expect(repeats('Does not repeat', 'en-US')).toBe(false);
  });

  it('reads any other choice as recurring', () => {
    expect(repeats('Chaque semaine on jeudi', 'fr')).toBe(true);
    expect(repeats('Personnaliser...', 'fr')).toBe(true);
    expect(repeats('Every day', 'en')).toBe(true);
  });

  it('does not guess in an unknown language, or without a label', () => {
    expect(repeats('Jeden Tag', 'de')).toBe(false);
    expect(repeats('', 'fr')).toBe(false);
  });
});
