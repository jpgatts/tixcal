// Single serialized wrapper over `browser.storage.session`, falling back to
// in-worker memory when `storage.session` is absent (e.g. Firefox MV2).

import { browser } from 'wxt/browser';
import { serial } from '@/src/shared/serial';

const fallback = new Map<string, Record<string, unknown>>();

/** Updates of a same storage key, one after the other (src/shared/serial.ts). */
export const inTurn = serial();

export async function readSession<T extends Record<string, unknown> = Record<string, unknown>>(key: string): Promise<T> {
  const area = browser.storage.session;
  if (area === undefined) return (fallback.get(key) ?? {}) as T;
  const stored = (await area.get(key)) as Record<string, unknown>;
  const value = stored[key];
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as T) : ({} as T);
}

export async function writeSession<T extends Record<string, unknown>>(key: string, value: T): Promise<void> {
  const area = browser.storage.session;
  if (area === undefined) fallback.set(key, value);
  else await area.set({ [key]: value });
}

/** Reads `key`, then writes back what `change` makes of it, with no other update of `key` in between. */
export function updateSession<T extends Record<string, unknown> = Record<string, unknown>>(
  key: string,
  change: (stored: T) => T,
): Promise<void> {
  return inTurn(key, async () => writeSession(key, change(await readSession<T>(key))));
}

/** `{ get, set }` adapter for collaborators such as `watchSession` and `createdMeetings`. */
export function sessionBucket<T extends Record<string, unknown>>(
  key: string,
): { get: () => Promise<T>; set: (next: T) => Promise<void> } {
  return {
    get: () => readSession<T>(key),
    set: (next) => writeSession(key, next),
  };
}
