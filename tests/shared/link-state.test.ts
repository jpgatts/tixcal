import { describe, expect, it } from 'vitest';
import { linkState, wire } from '../../src/shared/link-state';
import type { AccountStatus } from '../../src/shared/messages';

const cloud: AccountStatus = { signedIn: true, server: 'cloud.tixeo.com', version: '18.2.1', fullName: 'Camille Morel' };
const test: AccountStatus = { signedIn: true, server: 'test.tixeo.com', version: '18.2.2' };
const out = (account: AccountStatus): AccountStatus => ({ signedIn: false, server: account.server as string });

describe('linkState', () => {
  it('is still checking while nothing is known', () => {
    expect(linkState(null, 'open')).toEqual({ kind: 'checking' });
    expect(wire(null, 'open')).toEqual({ proton: 'ok', tixeo: 'pending' });
  });

  it('is ready when every account is signed in, whether or not Proton is open', () => {
    for (const tab of ['open', 'absent', 'unknown'] as const) {
      expect(linkState([cloud, test], tab)).toEqual({ kind: 'ready' });
      expect(wire([cloud, test], tab)).toEqual({ proton: 'ok', tixeo: 'ok' });
    }
  });

  it('asks for the sign-in of the only account, on its server', () => {
    expect(linkState([out(cloud)], 'open')).toEqual({ kind: 'sign-in', server: 'cloud.tixeo.com' });
    expect(wire([out(cloud)], 'open')).toEqual({ proton: 'ok', tixeo: 'cut' });
  });

  it('names no server when several accounts are all signed out: each row has its button', () => {
    expect(linkState([out(cloud), out(test)], 'open')).toEqual({ kind: 'sign-in' });
  });

  it('says why the only account could not be checked', () => {
    const failed: AccountStatus = { ...out(cloud), error: 'Le serveur Tixeo ne répond pas.' };
    expect(linkState([failed], 'open')).toEqual({ kind: 'problem', message: 'Le serveur Tixeo ne répond pas.' });
  });

  it('asks to reload a tab that predates the extension, once Tixeo is fine', () => {
    expect(linkState([cloud], 'stale')).toEqual({ kind: 'reload' });
    expect(wire([cloud], 'stale')).toEqual({ proton: 'cut', tixeo: 'ok' });
  });

  it('puts the missing session before the tab to reload: nothing works without it', () => {
    expect(linkState([out(cloud)], 'stale')).toEqual({ kind: 'sign-in', server: 'cloud.tixeo.com' });
    expect(wire([out(cloud)], 'stale')).toEqual({ proton: 'cut', tixeo: 'cut' });
  });

  it('counts the accounts to sign in again, and names the servers that still work', () => {
    expect(linkState([cloud, out(test)], 'open')).toEqual({ kind: 'some-out', out: 1, failed: 0, working: ['cloud.tixeo.com'] });
    expect(wire([cloud, out(test)], 'open')).toEqual({ proton: 'ok', tixeo: 'partial' });
  });

  it('tells an account that could not be checked from one that is signed out', () => {
    const tooOld: AccountStatus = { ...out(test), error: 'test.tixeo.com est en version 18.1.2.' };
    expect(linkState([cloud, tooOld], 'open')).toEqual({ kind: 'some-out', out: 0, failed: 1, working: ['cloud.tixeo.com'] });
  });

  it('reports a problem when every server failed, sharing the message only when identical', () => {
    const offlineA: AccountStatus = { ...out(cloud), error: 'Le serveur Tixeo ne répond pas.' };
    const offlineB: AccountStatus = { ...out(test), error: 'Le serveur Tixeo ne répond pas.' };
    const tooOld: AccountStatus = { ...out(test), error: 'test.tixeo.com est en version 18.1.2.' };
    expect(linkState([offlineA, offlineB], 'open')).toEqual({
      kind: 'problem',
      message: 'Le serveur Tixeo ne répond pas.',
    });
    expect(linkState([offlineA, tooOld], 'open')).toEqual({ kind: 'problem', message: '' });
    expect(wire([offlineA, tooOld], 'open')).toEqual({ proton: 'ok', tixeo: 'cut' });
  });

  it('still asks to sign in when one server failed and another can be signed in to', () => {
    const tooOld: AccountStatus = { ...out(test), error: 'test.tixeo.com est en version 18.1.2.' };
    expect(linkState([out(cloud), tooOld], 'open')).toEqual({ kind: 'sign-in' });
  });

  it('reports a problem (with retry) when no server is listed at all', () => {
    expect(linkState([], 'open')).toEqual({ kind: 'problem', message: '' });
    expect(wire([], 'open')).toEqual({ proton: 'ok', tixeo: 'cut' });
  });

  it('says Proton has changed once Tixeo and the tab are fine, before an account signed out', () => {
    expect(linkState([cloud, out(test)], 'open', ['create'])).toEqual({ kind: 'proton-changed', lost: ['create'] });
    expect(linkState([cloud], 'stale', ['create'])).toEqual({ kind: 'reload' });
    expect(linkState([out(cloud)], 'open', ['create'])).toEqual({ kind: 'sign-in', server: 'cloud.tixeo.com' });
    expect(wire([cloud], 'open', ['create'])).toEqual({ proton: 'cut', tixeo: 'ok' });
    expect(wire([cloud], 'open', ['join'])).toEqual({ proton: 'ok', tixeo: 'ok' });
  });
});
