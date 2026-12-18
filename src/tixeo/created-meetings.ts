// The meetings this extension created, as the background saw them.
//
// `deleteMeeting` cancels a meeting without mailing anyone. Proton's script
// asks for it only for a meeting it just created (editor abandoned, block
// removed, "Remove meeting", the orphan message), but the background
// must not take its word for it: a script fooled by the page could name any
// meeting of the user's. The background therefore keeps the ids it created
// itself and deletes nothing else this way. A deleted Proton event goes
// through `eventDeleted`, with its own checks.

import { serial } from '../shared/serial';

/** Kept a day at most: a meeting made earlier is no longer "just created". */
export const CREATED_TTL_MS = 24 * 60 * 60 * 1000;
/** Tolerated backward clock step (e.g. NTP adjustment) before treating a timestamp as corrupted. */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** `server|id` (id in lower case) → when it was created, in ms. */
export type CreatedMeetings = Record<string, number>;

export interface CreatedMemory {
  readonly get: () => Promise<CreatedMeetings>;
  readonly set: (next: CreatedMeetings) => Promise<void>;
}

function keyOf(server: string, id: string): string {
  return `${server}|${id.trim().toLowerCase()}`;
}

function fresh(all: CreatedMeetings, now: number): CreatedMeetings {
  const kept: CreatedMeetings = {};
  for (const [key, at] of Object.entries(all)) {
    if (typeof at === 'number' && Number.isFinite(at) && at - now <= MAX_CLOCK_SKEW_MS && now - at < CREATED_TTL_MS) {
      kept[key] = at;
    }
  }
  return kept;
}

export function createdMeetings(memory: CreatedMemory, clock: () => number = Date.now) {
  // The background handles several messages at once: each change reads the
  // list then writes it whole, so reads and writes go one after the other.
  const inTurn = serial();
  const change = (apply: (all: CreatedMeetings) => CreatedMeetings): Promise<void> =>
    inTurn('created', async () => memory.set(apply(fresh(await memory.get(), clock()))));
  return {
    /** After a creation that went through. */
    note(server: string, id: string): Promise<void> {
      return change((all) => ({ ...all, [keyOf(server, id)]: clock() }));
    },
    /** Whether the extension created this meeting on this server, recently. */
    has(server: string, id: string): Promise<boolean> {
      return inTurn('created', async () => fresh(await memory.get(), clock())[keyOf(server, id)] !== undefined);
    },
    /** After it was deleted: it cannot be deleted twice. */
    forget(server: string, id: string): Promise<void> {
      return change((all) => {
        const kept = { ...all };
        delete kept[keyOf(server, id)];
        return kept;
      });
    },
    /** A removed server: its meetings go from the list. */
    forgetServer(server: string): Promise<void> {
      return change((all) => {
        const kept = { ...all };
        for (const key of Object.keys(kept)) if (key.startsWith(`${server}|`)) delete kept[key];
        return kept;
      });
    },
  };
}

export type CreatedRegistry = ReturnType<typeof createdMeetings>;
