import { describe, expect, it } from 'vitest';
import { isAccountsChanged, isBackgroundSender } from '../../src/shared/messages';

describe('isBackgroundSender', () => {
  const EXT_ID = 'ext-1';
  const EXT_ORIGIN = 'chrome-extension://ext-1/';

  it('accepts messages from the extension background worker or page', () => {
    expect(isBackgroundSender({ id: EXT_ID }, EXT_ID, EXT_ORIGIN)).toBe(true);
    expect(isBackgroundSender({ id: EXT_ID, url: `${EXT_ORIGIN}background.js` }, EXT_ID, EXT_ORIGIN)).toBe(true);
  });

  it('rejects content scripts, other extensions, and external URLs', () => {
    expect(isBackgroundSender({ id: EXT_ID, tab: { id: 1 }, url: 'https://calendar.proton.me/' }, EXT_ID, EXT_ORIGIN)).toBe(false);
    expect(isBackgroundSender({ id: EXT_ID, tab: { id: 1 }, url: `${EXT_ORIGIN}welcome.html` }, EXT_ID, EXT_ORIGIN)).toBe(false);
    expect(isBackgroundSender({ id: 'other-ext', url: `${EXT_ORIGIN}background.js` }, EXT_ID, EXT_ORIGIN)).toBe(false);
    expect(isBackgroundSender({ id: EXT_ID, url: 'https://evil.example/' }, EXT_ID, EXT_ORIGIN)).toBe(false);
  });
});

describe('isAccountsChanged', () => {
  const validProfile = {
    id: 'p1',
    name: 'Default',
    isDefault: true,
    options: [
      { key: 'pinCode', available: true },
      { key: 'web', available: true },
    ],
    selected: ['pinCode', 'web'],
  };

  it('accepts a well-formed accountsChanged payload', () => {
    expect(
      isAccountsChanged({
        type: 'accountsChanged',
        accounts: [
          {
            signedIn: true,
            server: 'cloud.tixeo.com',
            version: '18.2.1',
            username: 'alice@example.com',
            fullName: 'Alice Martin',
            profiles: [validProfile],
          },
          { signedIn: false, server: 'test.tixeo.com', error: 'Unreachable' },
        ],
      }),
    ).toBe(true);
  });

  it('rejects non-objects, wrong type, and malformed account fields', () => {
    expect(isAccountsChanged(null)).toBe(false);
    expect(isAccountsChanged([])).toBe(false);
    expect(isAccountsChanged({ type: 'other', accounts: [] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: 'not-array' })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: 'yes' }] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: true, server: 123 }] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: false, error: { msg: 'x' } }] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: true, version: 18 }] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: true, username: null }] })).toBe(false);
    expect(isAccountsChanged({ type: 'accountsChanged', accounts: [{ signedIn: true, fullName: [] }] })).toBe(false);
  });

  it('rejects malformed profiles, options, or selected access keys', () => {
    const withProfiles = (profiles: unknown) => ({
      type: 'accountsChanged',
      accounts: [{ signedIn: true, server: 'cloud.tixeo.com', profiles }],
    });

    expect(isAccountsChanged(withProfiles('bad'))).toBe(false);
    expect(isAccountsChanged(withProfiles([null]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, id: '' }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, id: 1 }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, name: 42 }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, isDefault: 'true' }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, options: 'bad' }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, options: [{ key: 'unknown', available: true }] }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, options: [{ key: 'web', available: 'yes' }] }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, selected: ['unknown'] }]))).toBe(false);
    expect(isAccountsChanged(withProfiles([{ ...validProfile, selected: 'web' }]))).toBe(false);
  });
});
