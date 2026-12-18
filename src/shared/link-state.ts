// The state of the link the popup draws: Proton Calendar on one side, the
// Tixeo accounts on the other, and which side, if any, needs the user.
//
// Pure, so the choice of what the band says can be tested without a browser.

import type { Feature } from '../proton/probes';
import type { AccountStatus, CalendarTab } from './messages';

export type LinkState =
  /** Nothing known yet: the first check of this browser session is under way. */
  | { readonly kind: 'checking' }
  /** No account is signed in. `server`: the one to sign in to, when there is only one. */
  | { readonly kind: 'sign-in'; readonly server?: string }
  /** No account works and none can simply be signed in to: every one failed to check. `message` says why when common. */
  | { readonly kind: 'problem'; readonly message: string }
  /** Tixeo is fine, but Proton's tab predates this version of the extension. */
  | { readonly kind: 'reload' }
  /**
   * Some accounts work, others do not: `out` are signed out, `failed` could
   * not be checked. `working`: the servers that do work.
   */
  | { readonly kind: 'some-out'; readonly out: number; readonly failed: number; readonly working: readonly string[] }
  /** Proton's page no longer looks as expected (src/proton/probes.ts): `lost`, what no longer works. */
  | { readonly kind: 'proton-changed'; readonly lost: readonly Feature[] }
  | { readonly kind: 'ready' };

/**
 * One thing at a time, the most blocking first: without any Tixeo session
 * nothing works, so it comes before Proton's tab; then a change of Proton's,
 * which no reload or sign-in mends; an account signed out among others that
 * work comes last, as the menu still creates meetings. `lost`: what no longer
 * works on Proton's side (src/proton/probes.ts `lostFeatures`).
 */
export function linkState(
  accounts: readonly AccountStatus[] | null,
  tab: CalendarTab,
  lost: readonly Feature[] = [],
): LinkState {
  if (accounts === null) return { kind: 'checking' };
  const working = accounts.filter((account) => account.signedIn);
  if (working.length === 0) {
    if (accounts.length === 0) return { kind: 'problem', message: '' };
    if (accounts.every((account) => account.error !== undefined)) {
      const unique = [...new Set(accounts.map((account) => account.error as string))];
      return { kind: 'problem', message: unique.length === 1 ? (unique[0] as string) : '' };
    }
    const only = accounts.length === 1 ? accounts[0] : undefined;
    return only?.server === undefined ? { kind: 'sign-in' } : { kind: 'sign-in', server: only.server };
  }
  if (tab === 'stale') return { kind: 'reload' };
  if (lost.length > 0) return { kind: 'proton-changed', lost };
  if (working.length < accounts.length) {
    const failed = accounts.filter((account) => !account.signedIn && account.error !== undefined).length;
    return {
      kind: 'some-out',
      out: accounts.length - working.length - failed,
      failed,
      working: working.flatMap((account) => (account.server === undefined ? [] : [account.server])),
    };
  }
  return { kind: 'ready' };
}

/** Each side of the wire: whole, cut, or (Tixeo) partly cut or still unknown. */
export interface Wire {
  readonly proton: 'ok' | 'cut';
  readonly tixeo: 'ok' | 'partial' | 'cut' | 'pending';
}

export function wire(accounts: readonly AccountStatus[] | null, tab: CalendarTab, lost: readonly Feature[] = []): Wire {
  // Cut when no meeting can be added from Proton.
  const proton = tab === 'stale' || lost.includes('create') ? 'cut' : 'ok';
  if (accounts === null) return { proton, tixeo: 'pending' };
  const working = accounts.filter((account) => account.signedIn).length;
  return { proton, tixeo: working === accounts.length && working > 0 ? 'ok' : working === 0 ? 'cut' : 'partial' };
}
