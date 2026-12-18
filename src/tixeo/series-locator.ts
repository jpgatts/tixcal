// Locating the Tixeo series (or detached occurrence) corresponding to a Proton
// recurring event's occurrence, including across "This and following events" splits.

import { ApiError, getMeeting, listMeetingsBetween, listOccurrences, type WebSession } from './client';
import { listsStart, occurrenceStartingAt, sameEmail, seriesHeadCandidates } from './occurrences';
import type { MeetingInformation, MeetingSummary } from './types';

/** The series an occurrence belongs to in Tixeo, or that occurrence alone. */
export type Located =
  /** `head`: the series' first occurrence, whose id lists it (`listed`). */
  | { readonly kind: 'series'; readonly head: string; readonly listed: readonly MeetingSummary[] }
  /** Changed on its own (empty rule): a series of its own. */
  | { readonly kind: 'detached'; readonly occurrence: MeetingSummary }
  /** Not identified with certainty: nothing is sent. */
  | { readonly kind: 'ambiguous' };

/** Either side of the occurrence's start the user's meetings are listed. */
const NEARBY_MS = 60_000;
/** How many distinct candidate series heads are tried (one listing each). */
const HEADS_TRIED = 3;
/** Fallback lookback when a split series' head has already passed into the past. */
const PAST_HEAD_WINDOW_MS = 90 * 86_400_000;
const MAX_SPLIT_LINKS = 100;
const MAX_HEADS_PER_LINK = 10;

/** Known `server|linkId -> splitHead ids` created by "This and following" splits. */
const splitHeads = new Map<string, Set<string>>();

function splitKey(server: string, linkId: string): string {
  return `${server}|${linkId.toLowerCase()}`;
}

export function rememberSplitHead(server: string, linkId: string, head: string): void {
  const key = splitKey(server, linkId);
  let heads = splitHeads.get(key);
  if (heads === undefined) {
    if (splitHeads.size >= MAX_SPLIT_LINKS) {
      const oldest = splitHeads.keys().next().value;
      if (oldest !== undefined) splitHeads.delete(oldest);
    }
    heads = new Set<string>();
    splitHeads.set(key, heads);
  }
  heads.delete(head);
  heads.add(head);
  while (heads.size > MAX_HEADS_PER_LINK) {
    const oldest = heads.values().next().value;
    if (oldest === undefined) break;
    heads.delete(oldest);
  }
}

function dropSplitHead(server: string, linkId: string, head: string): void {
  const key = splitKey(server, linkId);
  const heads = splitHeads.get(key);
  if (heads === undefined) return;
  heads.delete(head);
  if (heads.size === 0) splitHeads.delete(key);
}

export function forgetServerSplits(server: string): void {
  const prefix = `${server}|`;
  for (const key of splitHeads.keys()) {
    if (key.startsWith(prefix)) splitHeads.delete(key);
  }
}

/** The series meeting (`id`, its first occurrence), or null when it is gone from Tixeo. */
export async function seriesMeeting(server: string, session: WebSession, id: string): Promise<MeetingInformation | null> {
  try {
    return await getMeeting(server, session, id);
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'not-found') return null;
    throw error;
  }
}

/**
 * Finds the occurrence a Proton event's occurrence stands for, in Tixeo.
 *
 * The event's link names the series it was created with. Measured on
 * cloud.tixeo.com 18.2.1, 2026-12-11: after "This and following events",
 * Proton's split part keeps that link, while in Tixeo it became a series of
 * its own (headed by the occurrence it was split at) that the link's listing
 * no longer shows; an occurrence changed on its own leaves the listing too.
 * So when the link's series has no occurrence at `occurrenceStart`, the
 * user's meetings at that instant are listed: exactly one must be the user's.
 * A detached one stands alone; one with a rule is listed under its head —
 * checked first among remembered split heads, then among the user's occurrences
 * sharing that exact rule (skipping occurrences already seen in other tested
 * series), falling back to a past window when the split head is already over.
 *
 * Only for a link to the user's own meeting: someone else's link must not
 * lead to one of the user's meetings that happens to be at the same time.
 * Nothing found: the link's series, as before.
 */
export async function locateSeries(
  server: string,
  session: WebSession,
  linkId: string,
  occurrenceStart: string | undefined,
  self: string | undefined,
): Promise<Located> {
  const listed = await listOccurrences(server, session, linkId);
  const linkSeries: Located = { kind: 'series', head: linkId, listed };
  if (occurrenceStart === undefined || self === undefined || self.trim() === '') return linkSeries;
  const at = Date.parse(occurrenceStart);
  if (Number.isNaN(at) || listsStart(listed, occurrenceStart)) return linkSeries;
  if (!(await linkIsOwn(server, session, linkId, listed, self))) return linkSeries;

  const nearby = await listMeetingsBetween(
    server,
    session,
    new Date(at - NEARBY_MS).toISOString(),
    new Date(at + NEARBY_MS).toISOString(),
  );
  const found = occurrenceStartingAt(nearby, occurrenceStart, self);
  switch (found.kind) {
    case 'none':
      return linkSeries;
    case 'ambiguous':
      return found;
    case 'detached':
      return found;
    case 'series': {
      const seen = new Set<string>([linkId]);
      for (const occurrence of listed) {
        if (occurrence.id !== undefined && occurrence.id !== '') seen.add(occurrence.id);
      }

      // 1. Try split heads already known for this link (covers past split heads even
      //    when `/meetings/actual` no longer lists past occurrences).
      const remembered = [...(splitHeads.get(splitKey(server, linkId)) ?? [])];
      for (const head of remembered) {
        if (seen.has(head)) continue;
        seen.add(head);
        const series = await listOccurrences(server, session, head);
        if (series.some((occurrence) => occurrence.id === found.occurrence.id)) {
          return { kind: 'series', head, listed: series };
        }
        if (series.length === 0) dropSplitHead(server, linkId, head);
        for (const occurrence of series) {
          if (occurrence.id !== undefined && occurrence.id !== '') seen.add(occurrence.id);
        }
      }

      const tryCandidates = async (candidates: readonly string[]): Promise<Located | null> => {
        let tried = 0;
        for (const head of candidates) {
          if (seen.has(head)) continue;
          if (tried >= HEADS_TRIED) break;
          tried += 1;
          seen.add(head);
          const series = await listOccurrences(server, session, head);
          if (series.some((occurrence) => occurrence.id === found.occurrence.id)) {
            return { kind: 'series', head, listed: series };
          }
          for (const occurrence of series) {
            if (occurrence.id !== undefined && occurrence.id !== '') seen.add(occurrence.id);
          }
        }
        return null;
      };

      // 2. Upcoming window from now (or `at` if earlier) up to `at`.
      const since = Math.min(Date.now(), at);
      const upcoming = await listMeetingsBetween(
        server,
        session,
        new Date(since).toISOString(),
        new Date(at + NEARBY_MS).toISOString(),
      );
      const fromUpcoming = await tryCandidates(seriesHeadCandidates([...upcoming, found.occurrence], found.recurrence, self, seen));
      if (fromUpcoming !== null) return fromUpcoming;

      // 3. Fallback lookback when the split head has already passed before `since`.
      const past = await listMeetingsBetween(
        server,
        session,
        new Date(since - PAST_HEAD_WINDOW_MS).toISOString(),
        new Date(since).toISOString(),
      );
      const fromPast = await tryCandidates(seriesHeadCandidates(past, found.recurrence, self, seen));
      if (fromPast !== null) return fromPast;

      return { kind: 'ambiguous' };
    }
  }
}

/** Whether the link names the user's own meeting: its listing, or the meeting itself, says so. */
async function linkIsOwn(
  server: string,
  session: WebSession,
  linkId: string,
  listed: readonly MeetingSummary[],
  self: string,
): Promise<boolean> {
  if (listed.some((occurrence) => sameEmail(occurrence.creatorEmail, self))) return true;
  const meeting = await seriesMeeting(server, session, linkId);
  return sameEmail(meeting?.creator?.email, self);
}
