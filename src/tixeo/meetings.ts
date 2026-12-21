// Meeting create, update and delete operations driven from Proton Calendar drafts and events.

import { countedRule } from '../calendar/recurrence';
import { dayIn, instantOf, type WallTime, wallTime, zoneOf } from '../calendar/zone';
import { type Messages, messagesFor } from '../shared/i18n';
import type { CreatedMeeting, Failure, MeetingDraft } from '../shared/messages';
import {
  ApiError,
  createMeeting,
  deleteMeeting,
  getMe,
  getMeeting,
  isValidMeetingId,
  listProfiles,
  updateMeeting,
  type WebSession,
} from './client';
import { dedupeEmails } from './emails';
import { newICalendarUid } from './ical-uid';
import { buildCreateRequest, meetingSubject } from './meeting-request';
import { chosenOptions } from './meeting-settings';
import { toUpdateRequest } from './meeting-update';
import {
  listsStart,
  occurrenceToDelete,
  occurrenceToUpdate,
  type RecurringScope,
  ruleMakes,
  sameEmail,
  seriesIntactFrom,
} from './occurrences';
import { preferredProfile } from './profile-options';
import { locateSeries, rememberSplitHead, seriesMeeting } from './series-locator';
import { failure, languageOf, withSession } from './session-runner';
import type { MeetingInformation, MeetingSummary } from './types';
import { meetingIsOver, unappliedFields, unappliedMessage } from './update-check';
import { currentServer } from './web-session';

export async function createFromDraft(
  draft: MeetingDraft,
  lang?: string,
  chosen?: string,
  profileId?: string,
): Promise<{ ok: true; meeting: CreatedMeeting } | Failure> {
  const texts = messagesFor(languageOf(lang));
  const server = chosen ?? (await currentServer());
  const outcome = await withSession(server, texts, async (session) => {
    // Fetched each time rather than cached: one small call, and a profile the
    // administrator changed is picked up at once. `profileId` is required in
    // practice (without it the server answers 500).
    const profiles = (await listProfiles(server, session)).profiles ?? [];
    // The profile chosen in the menu if it still exists, else the default one.
    const profile = profiles.find((candidate) => candidate.id === profileId) ?? preferredProfile(profiles);
    const selection = profile?.id === undefined ? undefined : await chosenOptions(server, profile.id);
    const request = buildCreateRequest(draft, {
      profiles,
      ...(profile?.id === undefined ? {} : { profileId: profile.id }),
      selection,
      iCalendarUid: newICalendarUid(),
    });
    return createMeeting(server, session, request);
  });
  if (!outcome.ok) return outcome;
  const meeting = outcome.value;
  const url = validMeetingUrl(meeting.url, server);
  if (url === null) {
    return failure(
      texts.service.noLink,
      meeting.id === undefined ? 'invalid url' : `invalid url for meeting ${String(meeting.id)}`,
      true,
    );
  }
  const id = validMeetingIdField(meeting.id);
  const pinCode = validMeetingTextField(meeting.pinCode);
  const shortId = validMeetingTextField(meeting.shortId);
  if (id === null || pinCode === null || shortId === null) {
    return failure(texts.service.unexpectedResponse, 'malformed meeting fields', true);
  }
  return {
    ok: true,
    meeting: {
      url,
      ...(id === undefined ? {} : { id }),
      ...(pinCode === undefined ? {} : { pinCode }),
      ...(shortId === undefined ? {} : { shortId }),
    },
  };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Validates the join URL returned by Tixeo: HTTPS on `server`, no port, userinfo or control chars. */
function validMeetingUrl(raw: unknown, server: string): string | null {
  if (typeof raw !== 'string' || raw === '' || hasControlChars(raw)) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname.toLowerCase() !== server.toLowerCase()) return null;
  if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') return null;
  return parsed.href;
}

/** Optional meeting id: undefined if absent, string if valid, null if malformed. */
function validMeetingIdField(raw: unknown): string | undefined | null {
  if (raw === undefined) return undefined;
  return isValidMeetingId(raw) ? raw : null;
}

/** Optional display field (`pinCode`, `shortId`): undefined if absent/empty/null, string if clean, null if malformed. */
function validMeetingTextField(raw: unknown): string | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || hasControlChars(raw)) return null;
  return raw === '' ? undefined : raw;
}

/**
 * Aligns a meeting with the event as Proton is about to save it, if the
 * meeting is the user's own.
 *
 * The PATCH replaces collections (see ./meeting-update.ts), so the meeting is
 * read first and the payload restates everything; the attendees come from
 * Proton's list, which is the one the user has in front of them. No e-mail:
 * Proton sends the updated invitation itself.
 *
 * A recurring event says which occurrences changed (`recurring`). Measured on
 * cloud.tixeo.com 18.2.1, 2026-12-11: every occurrence is a meeting of its
 * own; a PATCH with `updateAllAfter: true` rebuilds the series from that
 * occurrence on, from the rule sent (so Proton's current rule is always sent),
 * and one with `false` detaches the occurrence. The series' join link follows
 * both, so the event's link stays right. An occurrence that left the link's
 * series (split off, or detached) is looked for elsewhere: see locateSeries.
 */
export async function updateFromDraft(
  id: string,
  draft: MeetingDraft,
  recurring?: { readonly scope: RecurringScope; readonly occurrenceStart: string },
  lang?: string,
  chosen?: string,
  expectedStart?: string,
): Promise<{ ok: true; notice?: string; skipped?: boolean; reason?: 'mismatch' } | Failure> {
  const language = languageOf(lang);
  const texts = messagesFor(language);
  const notices = texts.update;
  const server = chosen ?? (await currentServer());
  const outcome = await withSession(
    server,
    texts,
    async (session): Promise<{ ok: true; notice?: string; skipped?: boolean; reason?: 'mismatch' } | Failure> => {
      // A single event: the meeting must start when the event did (bound by time,
      // see below). A series is found by the occurrence's start already.
      if (recurring === undefined) return patchMeeting(server, session, id, draft, { bindTo: expectedStart ?? null }, language);
      const self = (await getMe(server, session)).email?.trim().toLowerCase();
      const located = await locateSeries(server, session, id, recurring.occurrenceStart, self);
      if (located.kind === 'ambiguous') return { ok: true, skipped: true, notice: notices.ambiguous };
      if (located.kind === 'detached') {
        // A series of its own, with nothing after it that we know of: whatever
        // the scope, that occurrence alone, left detached.
        const alone = occurrenceToUpdate([located.occurrence], 'single', located.occurrence.startDateTime ?? '', Date.now());
        if (alone.kind === 'started') return { ok: true, skipped: true, notice: notices.started };
        if (alone.kind !== 'update') return { ok: true, skipped: true, notice: notices.notFound };
        return patchMeeting(server, session, alone.id, draft, { recurrence: '', updateAllAfter: false }, language);
      }
      const { head, listed } = located;
      const mine = listed.filter((occurrence) => sameEmail(occurrence.creatorEmail, self));
      const target = occurrenceToUpdate(mine, recurring.scope, recurring.occurrenceStart, Date.now());
      if (target.kind === 'started') return { ok: true, skipped: true, notice: notices.started };
      if (target.kind !== 'update') return { ok: true, skipped: true, notice: notices.notFound };
      // The series meeting (its first occurrence), read once when needed: null when gone.
      const counting = recurring.scope !== 'single' && draft.recurrence !== undefined && draft.recurrenceCount !== undefined;
      const series = recurring.scope === 'all' || counting ? await seriesMeeting(server, session, head) : null;
      // "All events" changes the series from its first occurrence to
      // come, whichever one the editor opened on: that one must still be an
      // occurrence of the series, or the link came from elsewhere (see
      // hasOccurrenceAt). The other choices found it by its start already.
      if (
        recurring.scope === 'all' &&
        !listsStart(mine, recurring.occurrenceStart) &&
        (series === null || !ruleMakes(series, recurring.occurrenceStart))
      ) {
        return { ok: true, skipped: true, reason: 'mismatch', notice: notices.mismatch };
      }
      // "All events" would erase in Tixeo what Proton keeps apart
      // (see seriesIntactFrom): only on a series still whole from there on.
      if (recurring.scope === 'all' && (series === null || !seriesIntactFrom(series, listed, target.start, Date.now()))) {
        return { ok: true, skipped: true, notice: notices.notWhole };
      }
      if (!Number.isFinite(Date.parse(draft.startDate))) {
        return failure(texts.draft.unreadable, 'invalid startDate');
      }
      // "All events" from a later occurrence moves the series by
      // what the user moved that occurrence by, in wall-clock days and time so
      // crossing a DST boundary never shifts the series by an hour.
      const shift = wallShift(recurring.occurrenceStart, draft.startDate, draft.timeZone);
      let startDate = draft.startDate;
      if (recurring.scope === 'all') {
        const shifted = shift === null ? null : applyWallShift(Date.parse(target.start), shift, draft.timeZone);
        if (shifted === null) return failure(texts.draft.unreadable, 'unreadable shifted startDate');
        startDate = new Date(shifted).toISOString();
      }
      // No rule: the event stopped repeating.
      let recurrence = draft.recurrence ?? '';
      if (counting && draft.recurrence !== undefined && draft.recurrenceCount !== undefined) {
        const counted = recountedRule(
          draft.recurrence,
          draft.recurrenceCount,
          series,
          listed,
          shift,
          startDate,
          draft.timeZone,
        );
        if (counted?.kind === 'exhausted') return { ok: true, skipped: true, notice: notices.countExhausted };
        // Unreadable (not a rule fromProton writes): the editor's own count.
        if (counted !== null) recurrence = counted.rrule;
      }
      const patched = await patchMeeting(
        server,
        session,
        target.id,
        draft,
        { startDate, recurrence, updateAllAfter: recurring.scope !== 'single' },
        language,
      );
      // "This and following events" splits a new Tixeo series headed by `target.id`
      // while Proton's events keep the original `id` link: remember the split head so it
      // can still be found once `target.id` passes into the past.
      if (patched.ok && recurring.scope === 'future' && target.id !== id) {
        rememberSplitHead(server, id, target.id);
      }
      return patched;
    },
  );
  return outcome.ok ? outcome.value : outcome;
}

function wallMs(wall: WallTime): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
}

/** Wall-clock delta (ms in wall-time space) between two instants in `timeZone`. */
function wallShift(fromIso: string, toIso: string, timeZone: string): number | null {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const zone = zoneOf(timeZone);
  const fromWall = wallMs(wallTime(from, zone));
  const toWall = wallMs(wallTime(to, zone));
  return Number.isFinite(fromWall) && Number.isFinite(toWall) ? toWall - fromWall : null;
}

/** Shifts an instant by a wall-clock delta in `timeZone`, preserving wall time across DST. */
function applyWallShift(baseMs: number, deltaMs: number, timeZone: string): number | null {
  if (!Number.isFinite(baseMs) || !Number.isFinite(deltaMs)) return null;
  const zone = zoneOf(timeZone);
  const shiftedUtc = new Date(wallMs(wallTime(baseMs, zone)) + deltaMs);
  if (Number.isNaN(shiftedUtc.getTime())) return null;
  const shifted = instantOf(
    {
      year: shiftedUtc.getUTCFullYear(),
      month: shiftedUtc.getUTCMonth() + 1,
      day: shiftedUtc.getUTCDate(),
      hour: shiftedUtc.getUTCHours(),
      minute: shiftedUtc.getUTCMinutes(),
      second: shiftedUtc.getUTCSeconds(),
    },
    zone,
  );
  return Number.isFinite(shifted) ? shifted : null;
}

/**
 * Proton's rule, its "after N occurrences" counted from the series' first
 * occurrence rather than from the one the editor opened on (see countedRule),
 * moved by `shift` like the occurrences themselves. The first occurrence is
 * the series meeting's start; when that one is gone (deleted on its own, 404)
 * or has no readable start, the earliest occurrence still listed stands in —
 * later than the real first if earlier ones were detached or deleted, so the
 * series may then end late, never early. Days are counted in `timeZone`, the
 * event's start zone, the one Proton's rule follows.
 */
function recountedRule(
  rrule: string,
  count: number,
  series: MeetingInformation | null,
  listed: readonly MeetingSummary[],
  shift: number | null,
  from: string,
  timeZone: string,
): ReturnType<typeof countedRule> {
  if (shift === null) return null;
  let first = Date.parse(series?.startDate ?? '');
  if (Number.isNaN(first)) {
    const starts = listed.map((occurrence) => Date.parse(occurrence.startDateTime ?? '')).filter((start) => !Number.isNaN(start));
    if (starts.length === 0) return null;
    first = Math.min(...starts);
  }
  const shiftedFirst = applyWallShift(first, shift, timeZone);
  if (shiftedFirst === null) return null;
  const firstDay = dayIn(shiftedFirst, timeZone);
  const fromDay = dayIn(from, timeZone);
  return firstDay === null || fromDay === null ? null : countedRule(rrule, count, firstDay, fromDay, timeZone);
}

/** GET, check, PATCH one meeting (or occurrence) with the draft. */
async function patchMeeting(
  server: string,
  session: WebSession,
  id: string,
  draft: MeetingDraft,
  overrides: {
    startDate?: string;
    recurrence?: string;
    updateAllAfter?: boolean;
    /**
     * When the meeting must start for the patch to go: the event's start as
     * last seen in step with it. Null: unknown, so nothing goes. Absent: not
     * checked (an occurrence already found by its start).
     */
    bindTo?: string | null;
  },
  lang: string,
): Promise<{ ok: true; notice?: string; skipped?: boolean; reason?: 'mismatch' } | Failure> {
  const texts = messagesFor(lang);
  const [meeting, me] = await Promise.all([getMeeting(server, session, id), getMe(server, session)]);
  // The id comes from text anyone can write (an invitation's description):
  // only the user's own meetings follow their events.
  const creator = meeting.creator?.email?.trim().toLowerCase();
  // Unknown on either side is not "the user's own".
  if (!sameEmail(creator, me.email)) {
    return failure(texts.service.notOwner, `creator ${meeting.creator?.email ?? 'unknown'}`);
  }
  // Tixeo does not edit a meeting that is over: say so rather than send a
  // PATCH that would fail or be silently ignored.
  if (meetingIsOver(meeting, Date.now())) return { ok: true, skipped: true, notice: texts.update.over };
  // Being the user's is not enough: a link copied into another event (by the
  // user, or by whoever wrote an invitation) would move this meeting. It must
  // start when the event did.
  if (overrides.bindTo !== undefined && !sameStart(meeting.startDate, overrides.bindTo)) {
    return { ok: true, skipped: true, reason: 'mismatch', notice: texts.update.mismatch };
  }
  // Keep organizersEmails and attendeesEmails disjoint: co-organizers are
  // preserved in organizersEmails by toUpdateRequest.
  const organizerKeys = new Set<string>();
  if (creator !== undefined && creator !== '') organizerKeys.add(creator);
  for (const user of meeting.attendees ?? []) {
    if (user.organizer === true && user.userKey !== undefined) {
      organizerKeys.add(user.userKey.trim().toLowerCase());
    }
  }
  const attendeesEmails = dedupeEmails(draft.attendeesEmails).filter((email) => !organizerKeys.has(email.toLowerCase()));
  const built = toUpdateRequest(meeting, {
    subject: meetingSubject(draft),
    startDate: overrides.startDate ?? draft.startDate,
    duration: draft.durationMinutes,
    timeZone: draft.timeZone,
    attendeesEmails,
    sendEmail: false,
    ...(overrides.recurrence === undefined ? {} : { recurrence: overrides.recurrence }),
    ...(overrides.updateAllAfter === undefined ? {} : { updateAllAfter: overrides.updateAllAfter }),
  });
  if (!built.ok) return failure(texts.service.organizers, built.blocker);
  const kept = await updateMeeting(server, session, id, built.request);
  // A 200 is not proof: a started meeting keeps its subject without a word.
  const notice = unappliedMessage(unappliedFields(built.request, kept), (kept.state ?? meeting.state) === 'STARTED', lang);
  return notice === null ? { ok: true } : { ok: true, notice };
}

/** What a Proton deletion asks of a recurring event's meeting. */
export interface DeletedOccurrences {
  readonly scope: RecurringScope;
  /**
   * The deleted occurrence's start (ISO): the occurrence for "This event"
   * and "This and following events"; for "All events", only which series
   * (a part split off keeps the original's link, see locateSeries).
   */
  readonly occurrenceStart?: string;
}

/**
 * Cancels the meeting of a Proton event the user deleted.
 *
 * Read first: only the user's own meeting goes, and only while Tixeo still
 * allows it (a started or finished meeting answers 1021). A meeting that is
 * someone else's, over, or already gone is left alone without a word: deleting
 * an old or received event is ordinary calendar housekeeping. No e-mail:
 * Proton mails the cancellation to the attendees itself.
 *
 * A recurring event says which occurrences went (`recurring`); they are found
 * among the series' occurrences (./occurrences.ts). Without that, a series is
 * left alone rather than guessed at.
 */
export async function deleteForDeletedEvent(
  id: string,
  recurring?: DeletedOccurrences,
  lang?: string,
  chosen?: string,
  eventStart?: string,
): Promise<{ ok: true; deleted: boolean; notice?: string } | Failure> {
  const texts = messagesFor(languageOf(lang));
  const notices = texts.eventDeleted;
  const server = chosen ?? (await currentServer());
  type Deleted = { ok: true; deleted: boolean; notice?: string };
  const outcome = await withSession(server, texts, async (session): Promise<Deleted> => {
    const self = (await getMe(server, session)).email?.trim().toLowerCase();
    if (recurring !== undefined) return deleteOccurrences(server, session, id, recurring, self, notices);

    let meeting: Awaited<ReturnType<typeof getMeeting>>;
    try {
      meeting = await getMeeting(server, session, id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { ok: true, deleted: false };
      throw error;
    }
    if (!sameEmail(meeting.creator?.email, self)) return { ok: true, deleted: false };
    // A series, but Proton's choice could not be read: deleting this id
    // would cancel one occurrence and leave the others.
    if (meeting.recurrence !== undefined && meeting.recurrence !== null && meeting.recurrence.trim() !== '') {
      return { ok: true, deleted: false, notice: notices.scopeUnknown };
    }
    if (meeting.state === 'STARTED') return { ok: true, deleted: false, notice: notices.started };
    if (meetingIsOver(meeting, Date.now())) return { ok: true, deleted: false };
    // The user's own is not enough: an invitation whose description carries the
    // link of another of the user's meetings must not cancel it. The meeting
    // must start when the deleted event did.
    if (!sameStart(meeting.startDate, eventStart ?? null)) return { ok: true, deleted: false, notice: notices.mismatch };
    await deleteMeeting(server, session, id, { sendEmail: false });
    return { ok: true, deleted: true };
  });
  return outcome.ok ? outcome.value : outcome;
}

async function deleteOccurrences(
  server: string,
  session: WebSession,
  seriesId: string,
  recurring: DeletedOccurrences,
  self: string | undefined,
  notices: Messages['eventDeleted'],
): Promise<{ ok: true; deleted: boolean; notice?: string }> {
  const located = await locateSeries(server, session, seriesId, recurring.occurrenceStart, self);
  if (located.kind === 'ambiguous') return { ok: true, deleted: false, notice: notices.ambiguous };
  // A detached occurrence is a series of its own: whatever the scope, it goes alone.
  const occurrences = located.kind === 'detached' ? [located.occurrence] : located.listed;
  // The series is the user's own when its occurrences say so.
  const mine = occurrences.filter((occurrence) => sameEmail(occurrence.creatorEmail, self));
  if (mine.length === 0) return { ok: true, deleted: false };
  // "This and following" and "All" go from the first occurrence to come,
  // whichever one was deleted in Proton: that one must be an occurrence of
  // this series ("This event" is found by its start already).
  if (located.kind === 'series' && recurring.scope !== 'single') {
    if (recurring.occurrenceStart === undefined) return { ok: true, deleted: false, notice: notices.unverified };
    if (!(await hasOccurrenceAt(server, session, located.head, mine, recurring.occurrenceStart))) {
      return { ok: true, deleted: false, notice: notices.mismatch };
    }
  }
  const choice =
    located.kind === 'detached'
      ? occurrenceToDelete(mine, 'single', located.occurrence.startDateTime, Date.now())
      : occurrenceToDelete(mine, recurring.scope, recurring.occurrenceStart, Date.now());
  switch (choice.kind) {
    case 'none':
      return { ok: true, deleted: false };
    case 'started':
      return { ok: true, deleted: false, notice: notices.started };
    case 'unknown':
      return { ok: true, deleted: false, notice: notices.scopeUnknown };
    case 'delete':
      if (choice.allAfter || located.kind === 'detached') {
        await deleteMeeting(server, session, choice.id, { sendEmail: false, updateAllAfter: choice.allAfter });
      } else {
        await deleteOneOccurrence(server, session, choice.id);
      }
      return choice.startedKept
        ? { ok: true, deleted: true, notice: notices.startedKept }
        : { ok: true, deleted: true };
  }
}

/**
 * Whether the series has an occurrence at `start`: listed (one to come), or
 * made by its rule (a past one, no longer listed). The series being the
 * user's is not enough to act on it: an event of the user's carrying the link
 * of another of the user's series (a pasted description) would take that
 * series with it. Its occurrences must be the event's.
 */
async function hasOccurrenceAt(
  server: string,
  session: WebSession,
  head: string,
  listed: readonly MeetingSummary[],
  start: string,
): Promise<boolean> {
  if (listsStart(listed, start)) return true;
  const series = await seriesMeeting(server, session, head);
  return series !== null && ruleMakes(series, start);
}

/**
 * Deletes one occurrence of a series, so that it stays deleted.
 *
 * Measured on cloud.tixeo.com 18.2.1 (2026-12-11): a DELETE of an occurrence,
 * with `updateAllAfter` false or true, may bring back occurrences deleted
 * that way before it (new ids; once even the tail an "and following"
 * deletion had removed). An occurrence first detached from its series (a
 * PATCH of it alone, `updateAllAfter: false`, as an edit of "this event"
 * does) and then deleted never came back, through later deletions of any
 * kind. A PATCH with `updateAllAfter: true` brings everything back anyway
 * (see seriesIntactFrom). When the detaching PATCH cannot be built, the
 * plain DELETE is still better than nothing.
 */
async function deleteOneOccurrence(server: string, session: WebSession, id: string): Promise<void> {
  const meeting = await getMeeting(server, session, id);
  const inSeries = meeting.recurrence !== undefined && meeting.recurrence !== null && meeting.recurrence.trim() !== '';
  const built = inSeries ? toUpdateRequest(meeting, { sendEmail: false, updateAllAfter: false }) : null;
  if (built?.ok === true) await updateMeeting(server, session, id, built.request);
  await deleteMeeting(server, session, id, { sendEmail: false });
}

/**
 * Cancels a meeting without mailing anyone: nobody was invited to it yet. A
 * series goes whole: its id is its first occurrence's, and
 * `updateAllAfter` takes every one after it.
 */
export async function deleteById(
  id: string,
  series = false,
  lang?: string,
  chosen?: string,
): Promise<{ ok: true } | Failure> {
  const server = chosen ?? (await currentServer());
  const outcome = await withSession(server, messagesFor(languageOf(lang)), (session) =>
    deleteMeeting(server, session, id, series ? { sendEmail: false, updateAllAfter: true } : { sendEmail: false }),
  );
  return outcome.ok ? { ok: true } : outcome;
}

/** Whether a meeting starts at `expected` (to the minute). Unknown on either side is not a match. */
function sameStart(actual: string | undefined, expected: string | null): boolean {
  if (actual === undefined || expected === null) return false;
  const a = Date.parse(actual);
  const b = Date.parse(expected);
  return !Number.isNaN(a) && !Number.isNaN(b) && Math.abs(a - b) < 60_000;
}
