import { describe, expect, it } from 'vitest';
import { ownershipOf } from '../../src/proton/ownership';

describe('ownershipOf', () => {
  it('takes an event without organizer (personal, not an invitation) as the user’s', () => {
    expect(ownershipOf({ organizer: false, isOrganizer: false })).toBe('own');
  });

  it('follows Proton on an event with an organizer', () => {
    expect(ownershipOf({ organizer: true, isOrganizer: true })).toBe('own');
    expect(ownershipOf({ organizer: true, isOrganizer: false })).toBe('other');
  });

  it('is unknown when Proton’s state could not be read', () => {
    expect(ownershipOf(null)).toBe('unknown');
  });
});
