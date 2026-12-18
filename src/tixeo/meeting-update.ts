// Ported unchanged from jpgatts/tixeo-thunderbird-scheduler (src/api/meeting-update.ts),
// with its tests (tests/tixeo/meeting-update.test.ts).
//
// Building the payload that modifies an existing meeting.
//
// Story 2.5 in epics.md asks for "modify an existing meeting" against
// `PUT /v1/meetings/{uid}`, which is dead. The live operation is
// `PATCH /meet/services/meetings/{uid}` and it takes the whole
// `MeetingCreateUpdateDto` — the same body as a create.
//
// That shape is why this module exists rather than the caller sending a couple
// of changed fields:
//
//   1. **Collections are replaced; scalars merge.** Measured against
//      cloud.tixeo.com on 2026-09-04 by PATCHing one field and reading back:
//      `description`, `audioOnly` and `duration` survived untouched, while
//      `attendees` fell from two to one and `options` went from `WEB` to
//      absent. So an update that omits `attendeesEmails` **removes the
//      attendees**, and one that omits `options` **removes the accesses**.
//      A "send only what changed" payload would silently empty meetings.
//   2. **The meeting must keep at least one organizer.** `PATCH { subject }`
//      alone is refused with `code 1004 · Invalid parameter - attendeesEmails
//      or organizersEmails`, and so is `{ subject, attendeesEmails }` — which
//      makes sense once collections are known to be replaced: that payload
//      would leave the meeting organizer-less. `{ subject, organizersEmails }`
//      is accepted. That is the whole of the 1004 rule.
//   3. **A read may not contain everything a write needs.** The response
//      identifies attendees by `userKey`, with no `email` field anywhere
//      (`MeetingUser`). On cloud.tixeo.com `userKey` **is** an address — the
//      probe confirmed it, organizer included — so the round trip works there.
//      It is not documented to be an address, so this module still verifies it
//      rather than assuming, and refuses to build a payload it cannot fill.
//
// Those compound into the module's whole reason for existing: because the
// collections are replaced, every update must restate them; because they can
// only be restated by reading them back, a meeting whose participants cannot be
// read cannot be edited at all — not even to change its subject. That is why
// the result is a union. A caller that could not see the difference would
// quietly drop people.
//
// This replaces an earlier reading of the same endpoint. Between the second and
// third probe runs it looked as though PATCH merged outright, and a partial
// payload was briefly the plan on the grounds that omitting a list cannot lose
// anyone while a badly reconstructed one can. The third run measured the
// attendee list itself and found the opposite: omitting is exactly what loses
// people. Recorded because the reasoning was sound and the premise was wrong.
//
// Pure, and separate from the client, for the same reason meeting-draft.ts is:
// it is the consequential part, and it is decidable from a plain object.

import { dedupeEmails } from './emails';
import type {
  MeetingCreateRequest,
  MeetingInformation,
  MeetingMode,
  MeetingOption,
  MeetingUser,
} from './types';

/** The fields an edit may change. Anything absent is carried over unchanged. */
export interface MeetingEdits {
  subject?: string;
  /** ISO 8601 date-time. */
  startDate?: string;
  /** Minutes. */
  duration?: number;
  timeZone?: string;
  meetingMode?: MeetingMode;
  options?: readonly MeetingOption[];
  description?: string;
  recurrence?: string;
  /**
   * The full attendee list after the edit, not a delta. Supplying it is the only
   * way to be sure the list survives — see `attendees-unrecoverable`.
   *
   * An explicit empty array means **remove everyone**, and is measurably how
   * the server is told to.
   */
  attendeesEmails?: readonly string[];
  /**
   * The full organizer list after the edit.
   *
   * Note the asymmetry with `attendeesEmails`: an empty array here means
   * **unchanged**, not "remove them". A meeting must keep at least one
   * organizer — `PATCH` without one is refused with `code 1004` — so an empty
   * list cannot be an instruction and is read as the absence of one.
   */
  organizersEmails?: readonly string[];
  /**
   * Required, not defaulted: an update that silently does or does not re-mail
   * every attendee is not a decision this module should take for the caller.
   */
  sendEmail: boolean;
  /** True edits the whole series, false the single occurrence. */
  updateAllAfter?: boolean;
}

/**
 * Something the payload could not carry but which does not stop it being sent.
 * The caller decides whether to mention it.
 */
export type UpdateWarning =
  /** The read carried no `profileId`, so the update cannot restate it. */
  'profile-unknown';

/**
 * Why no payload could be built. Both cases are the same underlying problem —
 * the participant list is mandatory and could not be reconstructed — and both
 * are resolved the same way: the caller supplies `attendeesEmails` from
 * somewhere it does trust, such as what the user has in front of them.
 */
export type UpdateBlocker =
  /**
   * The meeting has attendees, the caller supplied no list, and none of their
   * `userKey`s looks like an address. The list cannot be restated, and an
   * update that does not restate it removes everyone.
   */
  | 'attendees-unrecoverable'
  /**
   * Some attendees were recovered and others were not. Sending the partial list
   * would silently drop the rest, which is worse than refusing.
   */
  | 'attendees-partial'
  /**
   * No organizer address could be produced — neither a `userKey` flagged
   * `organizer: true` nor `creator.email`. The server refuses an update that
   * would leave the meeting organizer-less, so there is no payload to send.
   */
  | 'organizer-unrecoverable';

export type UpdateRequestResult =
  | {
      readonly ok: true;
      readonly request: MeetingCreateRequest;
      readonly warnings: readonly UpdateWarning[];
    }
  | {
      readonly ok: false;
      readonly blocker: UpdateBlocker;
      /** How many of the meeting's attendees an address could be read for. */
      readonly recovered: number;
      readonly total: number;
    };

export function toUpdateRequest(
  meeting: MeetingInformation,
  edits: MeetingEdits,
): UpdateRequestResult {
  const warnings: UpdateWarning[] = [];
  const request: MeetingCreateRequest = { sendEmail: edits.sendEmail };

  // `mode` on the way in, `meetingMode` on the way out. The one rename in the
  // whole mapping, and the reason a spread would be wrong here.
  assign(request, 'subject', edits.subject ?? meeting.subject);
  assign(request, 'startDate', edits.startDate ?? meeting.startDate);
  assign(request, 'duration', edits.duration ?? meeting.duration);
  assign(request, 'timeZone', edits.timeZone ?? meeting.timeZone);
  assign(request, 'meetingMode', edits.meetingMode ?? meeting.mode);
  // Echoed back, never chosen. The popup dropped its "Audio only" control on
  // 2026-09-07 (JP: it earns nothing here), but the field is still the
  // server's and the Tixeo clients still set it — so an edit made from this
  // plugin must carry it through rather than quietly turn it off. That is why
  // this line reads only from `meeting` and `MeetingEdits` has no `audioOnly`
  // for a caller to supply.
  assign(request, 'audioOnly', meeting.audioOnly);
  assign(request, 'description', edits.description ?? meeting.description);
  assign(request, 'recurrence', edits.recurrence ?? meeting.recurrence);
  assign(request, 'updateAllAfter', edits.updateAllAfter);

  // Restating this is load-bearing, not defensive: `options` is a replaced
  // collection, and a PATCH that omits it was measured clearing `WEB` off the
  // meeting. It also carries the PIN through implicitly — the response exposes
  // the pin code as a string but the request has no field for one, so
  // `PIN_CODE` in `options` is what keeps it.
  const options = edits.options ?? meeting.options;
  if (Array.isArray(options)) request.options = [...options];

  if (meeting.profileId === undefined || meeting.profileId === null || meeting.profileId === '') {
    warnings.push('profile-unknown');
  } else {
    request.profileId = meeting.profileId;
  }

  const blocked = applyParticipants(request, meeting, edits);
  if (blocked !== null) return blocked;

  return { ok: true, request, warnings };
}

/**
 * Fills the participant arrays, or returns the reason it cannot. Returning the
 * blocked result rather than throwing keeps the whole outcome a value — the
 * caller's response is to change the screen, which is not exceptional.
 */
function applyParticipants(
  request: MeetingCreateRequest,
  meeting: MeetingInformation,
  edits: MeetingEdits,
): (UpdateRequestResult & { ok: false }) | null {
  const attendees = Array.isArray(meeting.attendees) ? meeting.attendees : [];
  const recovered = attendees.filter((user) => emailOf(user) !== undefined);

  // The organizer list is settled first, because it is the one the server
  // insists on and the one an edit is never allowed to empty.
  const organizers = organizersFor(meeting, edits, recovered);
  if (organizers.length === 0) {
    return { ok: false, blocker: 'organizer-unrecoverable', recovered: 0, total: attendees.length };
  }
  request.organizersEmails = organizers;

  // An explicit list is authoritative, empty included: a caller that says "no
  // attendees" means it, and an empty array is measurably how the server is
  // told to remove them.
  if (edits.attendeesEmails !== undefined) {
    request.attendeesEmails = [...edits.attendeesEmails];
    return null;
  }

  if (attendees.length === 0) {
    request.attendeesEmails = [];
    return null;
  }

  if (recovered.length < attendees.length) {
    return {
      ok: false,
      blocker: recovered.length === 0 ? 'attendees-unrecoverable' : 'attendees-partial',
      recovered: recovered.length,
      total: attendees.length,
    };
  }

  // The organizer is listed among `attendees` with `organizer: true` — observed
  // on cloud.tixeo.com, where a meeting created with one attendee read back two
  // entries. Splitting on the flag is what keeps them in the right array.
  request.attendeesEmails = emails(recovered.filter((user) => user.organizer !== true));
  return null;
}

/**
 * Every organizer the meeting has, and never an empty list if that can be
 * avoided.
 *
 * `creator.email` is unioned in rather than used as the source. JP confirmed
 * the creator is always an organizer, but `organizersEmails` carries the
 * **co-organizers** too — the crown a participant can be given in the TCC
 * client — and the array is replaced wholesale. Taking the creator alone would
 * therefore demote every co-organizer on any edit, including one that never
 * touched the participants. The creator is a guarantee against an empty array,
 * not a substitute for the list.
 */
function organizersFor(
  meeting: MeetingInformation,
  edits: MeetingEdits,
  recovered: readonly MeetingUser[],
): string[] {
  if (edits.organizersEmails !== undefined && edits.organizersEmails.length > 0) {
    return dedupeEmails(edits.organizersEmails);
  }
  const flagged = emails(recovered.filter((user) => user.organizer === true));
  const creator = meeting.creator?.email;
  return dedupeEmails(typeof creator !== 'string' || creator === '' ? flagged : [...flagged, creator]);
}

/**
 * `userKey` is the only handle the response gives, and nothing documents what it
 * contains — though on cloud.tixeo.com it is an address. It is read as one only
 * when it plainly looks like one: guessing wrong here would send a bogus address
 * to a real invitation.
 */
function emailOf(user: MeetingUser | null | undefined): string | undefined {
  const key = user?.userKey;
  if (typeof key !== 'string') return undefined;
  const trimmed = key.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return undefined;
  const at = trimmed.indexOf('@');
  if (at <= 0 || trimmed.indexOf('@', at + 1) !== -1) return undefined;
  const domain = trimmed.slice(at + 1);
  const dot = domain.indexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.endsWith('.') ? trimmed : undefined;
}

function emails(users: readonly MeetingUser[]): string[] {
  return users.flatMap((user) => {
    const email = emailOf(user);
    return email === undefined ? [] : [email];
  });
}

/** Omits rather than writes `undefined` or `null`, so the JSON body has no null-ish keys. */
function assign<K extends keyof MeetingCreateRequest>(
  request: MeetingCreateRequest,
  key: K,
  value: MeetingCreateRequest[K] | null | undefined,
): void {
  if (value !== undefined && value !== null) request[key] = value;
}
