// What is written into the Proton event once the Tixeo meeting exists.
//
// Proton has no field for a third-party conference (its Zoom and Proton Meet
// integrations use a private one), so the join link goes where every calendar
// client and every invitee will see it: the location, and a block appended to
// the description. The block is delimited so it can be found again — to avoid
// adding a second meeting, and later to update or remove it.

import { pickLocale } from '../shared/i18n/core';
import type { CreatedMeeting } from '../shared/messages';
import { parseServer } from '../tixeo/config';

export const BLOCK_START = '———— Réunion Tixeo ————';
const BLOCK_START_EN = '———— Tixeo meeting ————';
const BLOCK_END = '————————————————';

interface Labels {
  readonly start: string;
  readonly join: string;
  readonly pin: string;
  readonly id: string;
}

const FR: Labels = { start: BLOCK_START, join: 'Rejoindre la réunion', pin: 'Code PIN', id: 'ID de réunion' };
const EN: Labels = { start: BLOCK_START_EN, join: 'Join the meeting', pin: 'PIN code', id: 'Meeting ID' };

export function labelsFor(lang: string): Labels {
  return pickLocale(lang) === 'fr' ? FR : EN;
}

export function meetingBlock(meeting: CreatedMeeting, lang: string): string {
  const labels = labelsFor(lang);
  const lines = [labels.start, `${labels.join} : ${meeting.url}`];
  if (meeting.pinCode !== undefined) lines.push(`${labels.pin} : ${meeting.pinCode}`);
  if (meeting.shortId !== undefined) lines.push(`${labels.id} : ${meeting.shortId}`);
  lines.push(BLOCK_END);
  return lines.join('\n');
}

/** The existing description with the block appended after a blank line. */
export function withMeetingBlock(description: string, meeting: CreatedMeeting, lang: string): string {
  const block = meetingBlock(meeting, lang);
  const existing = description.trimEnd();
  return existing === '' ? block : `${existing}\n\n${block}`;
}

/** Whether a Tixeo meeting was already added to this event. */
export function hasMeetingBlock(description: string): boolean {
  return description.includes(BLOCK_START) || description.includes(BLOCK_START_EN);
}

/**
 * The location after adding the meeting: the join link when the field was
 * empty, untouched otherwise — a room name the user typed is worth more than a
 * second copy of a link already in the description.
 */
export function locationAfter(current: string, meeting: CreatedMeeting): string {
  return current.trim() === '' ? meeting.url : current;
}

const UMI_PATTERN = /^[0-9a-f]{32}$/i;
const HTTPS_TOKEN = /https:\/\/[^\s]+/gi;
const HTTP_OR_HTTPS_TOKEN = /https?:\/\/[^\s]+/gi;
const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?', ')', ']', '>', "'", '"']);
const LOCATION_SEPARATORS = new Set(['—', '–', '-', '·', '|', ',', ';', ':']);
const BLOCK_LINE_PREFIXES = [FR.join, EN.join, FR.pin, EN.pin, FR.id, EN.id] as const;
const MAX_UNCLOSED_LINES = 4;

export interface ParsedMeetingLink {
  readonly id: string;
  readonly server: string;
  readonly link: string;
}

function trimTrailingPunctuation(token: string): string {
  let end = token.length;
  while (end > 0 && TRAILING_PUNCTUATION.has(token[end - 1] ?? '')) end -= 1;
  return token.slice(0, end);
}

function parseCandidateUrl(raw: string): ParsedMeetingLink | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.port !== '' || url.username !== '' || url.password !== '') return null;
  if (url.pathname !== '/meet/meeting/join') return null;
  const server = parseServer(url.hostname);
  if (server === null) return null;
  const umis = url.searchParams.getAll('umi');
  if (umis.length !== 1) return null;
  const id = umis[0] ?? '';
  if (!UMI_PATTERN.test(id)) return null;
  return { id: id.toLowerCase(), server, link: url.href };
}

/**
 * Linear-time extractor for a Tixeo join link (`https://<server>/meet/meeting/join?umi=<32 hex>`).
 * Single source of truth for `meetingIdFrom`, `meetingServerFrom`, `meetingLinkFrom` and `saved-check`.
 */
export function parseMeetingLink(text: string): ParsedMeetingLink | null {
  HTTPS_TOKEN.lastIndex = 0;
  for (let match = HTTPS_TOKEN.exec(text); match !== null; match = HTTPS_TOKEN.exec(text)) {
    const token = match[0];
    const parsed = parseCandidateUrl(token) ?? parseCandidateUrl(trimTrailingPunctuation(token));
    if (parsed !== null) return parsed;
  }
  return null;
}

function findLocationLink(current: string, id: string): { readonly start: number; readonly end: number } | null {
  const wanted = id.toLowerCase();
  if (wanted === '') return null;
  HTTP_OR_HTTPS_TOKEN.lastIndex = 0;
  for (let match = HTTP_OR_HTTPS_TOKEN.exec(current); match !== null; match = HTTP_OR_HTTPS_TOKEN.exec(current)) {
    const token = match[0];
    const candidate = trimTrailingPunctuation(token);
    try {
      const url = new URL(candidate);
      if (url.searchParams.getAll('umi').some((value) => value.toLowerCase() === wanted)) {
        return { start: match.index, end: match.index + candidate.length };
      }
    } catch {
      // Ignore malformed URLs.
    }
  }
  return null;
}

function isSeparator(ch: string): boolean {
  return ch.trim() === '' || LOCATION_SEPARATORS.has(ch);
}

/**
 * The location without the join link of meeting `id`, for a meeting taken back
 * right after it was added. A room name typed around the link stays.
 */
export function locationWithout(current: string, id: string): string {
  const found = findLocationLink(current, id);
  if (found === null) return current.trim();
  // A separator typed between the room and the link ("Room Everest — https://...") goes with the link.
  let cutStart = found.start;
  while (cutStart > 0 && isSeparator(current[cutStart - 1] ?? '')) cutStart -= 1;
  return `${current.slice(0, cutStart)}${current.slice(found.end)}`.trim();
}

interface BlockRange {
  readonly start: number;
  readonly end: number;
}

function isBlockLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === '') return false;
  if (BLOCK_LINE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) return true;
  return parseMeetingLink(trimmed) !== null;
}

function findUnclosedBlockEnd(description: string, afterStart: number): number {
  const firstNewline = description.indexOf('\n', afterStart);
  if (firstNewline < 0) return description.length;
  let end = firstNewline;
  if (end > afterStart && description[end - 1] === '\r') end -= 1;
  let pos = firstNewline + 1;
  for (let count = 0; count < MAX_UNCLOSED_LINES && pos < description.length; count += 1) {
    const nextNewline = description.indexOf('\n', pos);
    const lineEnd = nextNewline < 0 ? description.length : nextNewline;
    const rawLine = description.slice(pos, lineEnd);
    if (!isBlockLine(rawLine)) break;
    end = lineEnd;
    if (end > pos && description[end - 1] === '\r') end -= 1;
    if (nextNewline < 0) break;
    pos = nextNewline + 1;
  }
  return end;
}

function findBlock(description: string): BlockRange | null {
  let start = -1;
  let markerLength = 0;
  for (const marker of [BLOCK_START, BLOCK_START_EN]) {
    const index = description.indexOf(marker);
    if (index >= 0 && (start < 0 || index < start)) {
      start = index;
      markerLength = marker.length;
    }
  }
  if (start < 0) return null;
  const endMarker = description.indexOf(BLOCK_END, start + markerLength);
  const end = endMarker < 0 ? findUnclosedBlockEnd(description, start + markerLength) : endMarker + BLOCK_END.length;
  return { start, end };
}

function blockLink(description: string): ParsedMeetingLink | null {
  const block = findBlock(description);
  if (block === null) return null;
  return parseMeetingLink(description.slice(block.start, block.end));
}

/**
 * The Tixeo meeting id written in the event's block, read from the join link's
 * `umi` parameter. Measured on cloud.tixeo.com 18.2.1, 2026-12-10: the `umi` is
 * the API's meeting `id` (`GET /meetings/{umi}` answers with that same `id`).
 * Null when the description has no block, or a block without a recognisable link.
 */
export function meetingIdFrom(description: string): string | null {
  return blockLink(description)?.id ?? null;
}

/**
 * The Tixeo server of the meeting written in the event's block: the host of
 * its join link (`https://<server>/meet/meeting/join?umi=…`). Null when there
 * is no such link. Anyone who can edit the event can write it, so the
 * background only acts on a server the user added.
 */
export function meetingServerFrom(description: string): string | null {
  return blockLink(description)?.server ?? null;
}

/**
 * The join link written in the event's block, as written
 * (`https://<server>/meet/meeting/join?umi=...`): what "Join meeting"
 * opens. Null when the description has no block, or a block without one.
 */
export function meetingLinkFrom(description: string): string | null {
  return blockLink(description)?.link ?? null;
}

/**
 * The description without its Tixeo block (and the blank line before it), for
 * a copied event that gets a meeting of its own. Text around the block stays.
 */
export function withoutMeetingBlock(description: string): string {
  const block = findBlock(description);
  if (block === null) return description;
  const before = description.slice(0, block.start).trimEnd();
  const after = description.slice(block.end).trimStart();
  return before === '' ? after : after === '' ? before : `${before}\n\n${after}`;
}

/**
 * The location of a copied or replaced event: swaps the old join URL for the
 * new one while preserving any room name or text written around it.
 */
export function locationReplacing(current: string, oldId: string, meeting: CreatedMeeting): string {
  const found = findLocationLink(current, oldId);
  if (found !== null) return `${current.slice(0, found.start)}${meeting.url}${current.slice(found.end)}`;
  return locationAfter(current, meeting);
}
