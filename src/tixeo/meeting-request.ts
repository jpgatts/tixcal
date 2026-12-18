// From what was read in Proton's editor to the TMMS create request.
//
// Pure, so the payload can be checked without a browser. The choices that are
// specific to this integration, as opposed to the Thunderbird popup it was
// ported from:
//
// - `sendEmail: false`. Proton sends the invitation when the user saves the
//   event, and that invitation carries the join link. Letting Tixeo mail the
//   attendees as well would give each of them two invitations for one meeting.
// - The attendees are still declared to Tixeo, so the meeting knows who is
//   expected; only the e-mail is suppressed.
// - Accesses: those the user ticked for the profile in the popup, else every
//   access the profile allows except the waiting room's auto-approval
//   (./profile-options.ts `selectionFor`).

import type { MeetingDraft } from '../shared/messages';
import { dedupeEmails } from './emails';
import { accessOptions, preferredProfile, selectionFor, toApiOptions } from './profile-options';
import type { MeetingCreateRequest, UserProfile } from './types';

export interface RequestContext {
  readonly profiles?: readonly UserProfile[] | undefined;
  readonly profileId?: string | undefined;
  /** The accesses the user chose for that profile in the popup; the default when absent. */
  readonly selection?: readonly string[] | undefined;
  readonly iCalendarUid: string;
}

export function buildCreateRequest(draft: MeetingDraft, context: RequestContext): MeetingCreateRequest {
  const profiles = context.profiles ?? [];
  const profile =
    profiles.find((candidate) => candidate.id === context.profileId) ?? preferredProfile(profiles);
  const rows = accessOptions(profile);

  const request: MeetingCreateRequest = {
    subject: meetingSubject(draft),
    startDate: draft.startDate,
    duration: draft.durationMinutes,
    meetingMode: 'MEETING',
    options: toApiOptions(selectionFor(context.selection, rows), rows),
    attendeesEmails: dedupeEmails(draft.attendeesEmails),
    organizersEmails: [],
    sendEmail: false,
    timeZone: draft.timeZone,
    iCalendarUid: context.iCalendarUid,
  };
  if (draft.recurrence !== undefined && draft.recurrence !== '') request.recurrence = draft.recurrence;
  const profileId = profile?.id ?? context.profileId;
  if (profileId !== undefined && profileId !== '') request.profileId = profileId;
  return request;
}

/**
 * Tixeo's longest subject, in characters (emoji count as one): measured on
 * cloud.tixeo.com 18.2.1, 2026-12-11, a longer one is answered with a 500.
 * Proton allows 255.
 */
export const SUBJECT_MAX = 100;

/** The subject Tixeo is given: Proton allows an untitled event, Tixeo does not; a long title is cut. */
export function meetingSubject(draft: MeetingDraft): string {
  const subject = draft.subject.trim();
  if (subject === '') return 'Réunion Tixeo';
  if (Array.from(subject).length <= SUBJECT_MAX) return subject;
  // Tixeo counts code points (a plain emoji is one); the cut falls between
  // visible characters, so a family, a flag or a skin tone is never halved.
  let kept = '';
  let count = 0;
  for (const character of visibleCharacters(subject)) {
    const size = Array.from(character).length;
    if (count + size > SUBJECT_MAX) break;
    kept += character;
    count += size;
  }
  const trimmed = kept.trimEnd();
  if (trimmed !== '') return trimmed;
  // When the very first grapheme cluster exceeds SUBJECT_MAX code points (e.g.
  // Zalgo combining marks), fall back to a code-point cut so we never send "".
  const cut = Array.from(subject).slice(0, SUBJECT_MAX).join('').trimEnd();
  return cut === '' ? 'Réunion Tixeo' : cut;
}

/** The characters one sees, each of one or more code points; code points where `Intl.Segmenter` is missing. */
function visibleCharacters(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text);
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);
}

/**
 * Whether the event is over at `now`. Tixeo refuses such a meeting (400 ·
 * 1042), but accepts one that has started and not ended (measured 2026-12-11),
 * so only the end counts.
 */
export function hasEnded(draft: MeetingDraft, now: number): boolean {
  return Date.parse(draft.startDate) + draft.durationMinutes * 60_000 <= now;
}

export { dedupeEmails as dedupe } from './emails';
