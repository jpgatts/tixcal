// When "Join meeting" shows, and what it opens.
//
// An event whose description carries the Tixeo block gets a join button on its
// card and a pill on its block in the grid, from a few minutes before its
// start until its end. Outside that window, Proton's own link is enough.
//
// Only a link to a server the user added: anyone can send an invitation with a
// block pointing elsewhere, and an orange "Join" button of ours would lend it
// our trust. Proton still shows that link as it is.

import { instantIn, isTimeZone } from '../calendar/zone';
import { parseServer } from '../tixeo/config';

/** How long before the start the buttons appear. */
export const JOIN_LEAD_MS = 5 * 60_000;

export interface EventTimes {
  readonly start: number;
  readonly end: number;
}

/** From `JOIN_LEAD_MS` before the start until the end. */
export function isJoinTime(times: EventTimes, now: number): boolean {
  return now >= times.start - JOIN_LEAD_MS && now < times.end;
}

const UMI_PATTERN = /^[0-9a-f]{32}$/i;

/** The link, when it is a Tixeo join link on one of the servers the user added; null otherwise. */
export function trustedLink(link: string | null, servers: readonly string[]): string | null {
  if (link === null) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.port !== '' || url.username !== '' || url.password !== '') return null;
  if (url.pathname !== '/meet/meeting/join') return null;
  const umis = url.searchParams.getAll('umi');
  if (umis.length !== 1 || !UMI_PATTERN.test(umis[0] ?? '')) return null;
  const host = url.hostname.toLowerCase();
  return servers.some((server) => parseServer(server) === host) ? url.href : null;
}

/**
 * The instant of a time Proton's grid keeps as a Date whose UTC fields are the
 * wall time in the view's zone (WebClients' `toUTCDate` of the zoned time,
 * which lets the grid place events with `getUTCHours`). NaN when unreadable.
 */
export function viewInstant(shifted: number, viewZone: string | null): number {
  if (!Number.isFinite(shifted)) return Number.NaN;
  const wall = new Date(shifted);
  return instantIn(
    {
      year: wall.getUTCFullYear(),
      month: wall.getUTCMonth() + 1,
      day: wall.getUTCDate(),
      hour: wall.getUTCHours(),
      minute: wall.getUTCMinutes(),
      second: wall.getUTCSeconds(),
    },
    isTimeZone(viewZone) ? viewZone : null,
  );
}
