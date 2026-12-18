// The accesses the user ticked in the popup, per server and per profile.
//
// Kept in storage.local as { [server]: { [profileId]: AccessKey[] } }. Absent
// for a profile means "never chosen": meetings then get the default
// (./profile-options.ts `defaultSelection`). Only option names are stored,
// nothing about the account itself.

import { browser } from 'wxt/browser';
import { serial } from '../shared/serial';
import type { AccessKey } from './profile-options';

const KEY = 'meetingOptions';
const inTurn = serial();

const ACCESS_KEYS: ReadonlySet<string> = new Set<AccessKey>(['pinCode', 'web', 'pstn', 'sip', 'waitingRoomAutoApprove']);

type Stored = Record<string, Record<string, AccessKey[]>>;

async function readAll(): Promise<Stored> {
  const stored = (await browser.storage.local.get(KEY)) as Record<string, unknown>;
  const value = stored[KEY];
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Stored) : {};
}

/** What the user chose for this profile, or undefined if nothing yet. */
export function chosenOptions(server: string, profileId: string): Promise<AccessKey[] | undefined> {
  return inTurn(KEY, async () => {
    const choice = (await readAll())[server]?.[profileId];
    return Array.isArray(choice) ? choice.filter((key) => ACCESS_KEYS.has(key)) : undefined;
  });
}

export function saveChosenOptions(server: string, profileId: string, keys: readonly string[]): Promise<void> {
  return inTurn(KEY, async () => {
    const all = await readAll();
    const prev = all[server];
    const current = typeof prev === 'object' && prev !== null && !Array.isArray(prev) ? prev : {};
    const clean = [...new Set(keys.filter((key): key is AccessKey => ACCESS_KEYS.has(key)))];
    all[server] = { ...current, [profileId]: clean };
    await browser.storage.local.set({ [KEY]: all });
  });
}

/** A removed server's choices go with it. */
export function forgetServerOptions(server: string): Promise<void> {
  return inTurn(KEY, async () => {
    const all = await readAll();
    if (!(server in all)) return;
    delete all[server];
    await browser.storage.local.set({ [KEY]: all });
  });
}
