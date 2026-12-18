import { describe, expect, it } from 'vitest';
import { isSupportedVersion, parseVersion } from '../../src/tixeo/version';

describe('parseVersion', () => {
  it('reads the numbers', () => {
    expect(parseVersion('18.2.1')).toEqual([18, 2, 1]);
    expect(parseVersion('18.3.0-SNAPSHOT')).toEqual([18, 3, 0]);
  });

  it('is null for nothing readable', () => {
    expect(parseVersion(undefined)).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(parseVersion('dev')).toBeNull();
  });
});

describe('isSupportedVersion', () => {
  it('accepts 18.2 and later', () => {
    for (const version of ['18.2', '18.2.0', '18.2.1', '18.2.2', '18.3', '19.0.0', '20']) {
      expect(isSupportedVersion(version), version).toBe(true);
    }
  });

  it('refuses anything older', () => {
    for (const version of ['18.1.9', '18', '17.1.11', '16.4']) {
      expect(isSupportedVersion(version), version).toBe(false);
    }
  });

  it('gives an unreadable version the benefit of the doubt', () => {
    expect(isSupportedVersion(undefined)).toBe(true);
    expect(isSupportedVersion('dev')).toBe(true);
  });
});
