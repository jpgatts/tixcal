// Types matching the Tixeo TMMS v18 API (the surface the live
// server actually serves). Only the operations this extension needs are modelled.
// Field names and optionality match the OpenAPI schemas exactly — do not
// "improve" them.

export type MeetingMode = 'MEETING' | 'FUSION' | 'CONFERENCE';

/** `MeetingOption`. The web client sends `['WEB']` for a standard meeting. */
export type MeetingOption = 'PIN_CODE' | 'WEB' | 'PSTN' | 'SIP_H323' | 'WAITING_ROOM_AUTO_APPROVE';

/**
 * `MeetingOptionDto`. `enabled` says whether the profile may use the option at
 * all; `value` is the profile's default for it. Both are optional in the spec,
 * so a missing field must never be read as `false` — see ./profile-options.ts.
 */
export interface MeetingOptionFlag {
  value?: boolean;
  enabled?: boolean;
}

/**
 * `MeetingOptionsDto`. One flag per access option, keyed by a name that differs
 * from the `MeetingOption` enum the create request takes — the mapping lives in
 * ./profile-options.ts.
 */
export interface MeetingOptions {
  pinCode?: MeetingOptionFlag;
  web?: MeetingOptionFlag;
  pstn?: MeetingOptionFlag;
  sip?: MeetingOptionFlag;
  waitingRoomAutoApprove?: MeetingOptionFlag;
}

/** `FeatureDto` — an opaque key/value capability flag. */
export interface Feature {
  key?: string;
  value?: string;
}

/**
 * `UserProfileDto`. A meeting belongs to an organizer profile, and the profile
 * is what decides which access options are allowed.
 */
export interface UserProfile {
  id?: string;
  name?: string;
  isDefault?: boolean;
  features?: Feature[];
  meetingOptions?: MeetingOptions;
}

/** `UserProfilesDto` — response of GET /meet/services/users/me/profiles. */
export interface UserProfiles {
  profiles?: UserProfile[];
}

/** `UserMeDto` — response of GET /meet/services/users/me. */
export interface UserMe {
  firstName?: string;
  lastName?: string;
  email?: string;
  timeZoneID?: string;
}

/** `MeetingCreateUpdateDto` — request body of POST/PATCH /meet/services/meetings. */
export interface MeetingCreateRequest {
  profileId?: string;
  subject?: string;
  /** ISO 8601 date-time. */
  startDate?: string;
  /** Minutes. */
  duration?: number;
  meetingMode?: MeetingMode;
  options?: MeetingOption[];
  organizersEmails?: string[];
  attendeesEmails?: string[];
  /** An RFC 5545 RRULE, e.g. `FREQ=WEEKLY;BYDAY=MO;`. */
  recurrence?: string;
  /** IANA zone, e.g. `Europe/Paris`. */
  timeZone?: string;
  sendEmail?: boolean;
  audioOnly?: boolean;
  description?: string;
  /**
   * The series-versus-occurrence switch on an update: true changes this
   * occurrence **and every one after it**, false changes only this one.
   */
  updateAllAfter?: boolean;
  /** The calendar event's iCalendar UID (write-only in the v18 spec). */
  iCalendarUid?: string;
  /** The delegator on whose behalf the meeting is created (create only). */
  onBehalfOfEmail?: string;
}

export interface UserEmailFullName {
  email?: string;
  fullName?: string;
}

/** `MeetingState`. A meeting we may still edit or cancel is `SCHEDULED`. */
export type MeetingState = 'SCHEDULED' | 'STARTED' | 'WAITING_TO_END' | 'STOPPED';

/** `MeetingOrigin` — which client created the meeting. */
export type MeetingOrigin = 'TCC' | 'OUTLOOK' | 'API';

/**
 * `MeetingUserDto` — an attendee as the server reports one.
 *
 * **Note what is absent: there is no `email`.** The create request takes
 * `attendeesEmails: string[]`, but the response identifies people by
 * `userKey` and `fullname`. On cloud.tixeo.com `userKey` is an address, which
 * ./meeting-update.ts verifies before reusing.
 */
export interface MeetingUser {
  userKey?: string;
  fullname?: string;
  organizer?: boolean;
  unauthenticated?: boolean;
  state?: string;
}

/**
 * `MeetingDto` — one entry of GET /meetings/actual. With `showNextRecurring`,
 * every occurrence of a series is its own entry, with its own `id` (and join
 * link); measured on cloud.tixeo.com 18.2.1, 2026-12-11.
 */
export interface MeetingSummary {
  id?: string;
  subject?: string;
  duration?: number;
  startDateTime?: string;
  creatorEmail?: string;
  state?: MeetingState;
  recurrence?: string | null;
}

export interface PagedMeetings {
  totalElements?: number;
  totalPages?: number;
  items?: MeetingSummary[];
}

/** `MeetingInformationDto` — response of POST/GET/PATCH /meet/services/meetings. */
export interface MeetingInformation {
  id?: string;
  subject?: string;
  startDate?: string;
  timeZone?: string;
  duration?: number;
  creator?: UserEmailFullName;
  serverAddress?: string;
  serverRelay?: string;
  state?: MeetingState;
  shortId?: string;
  pinCode?: string;
  /** `meetingMode` on the request; `mode` on the response. */
  mode?: MeetingMode;
  options?: MeetingOption[];
  /** Join URL. */
  url?: string;
  call?: boolean;
  audioOnly?: boolean;
  recurrence?: string;
  description?: string;
  lastUpdateDate?: string;
  strictDuration?: boolean;
  started?: boolean;
  attendees?: MeetingUser[];
  waitingList?: MeetingUser[];
  /** Echoed back, so a re-submitted update keeps the same organizer profile. */
  profileId?: string;
  origin?: MeetingOrigin;
  workspaceUid?: string;
  countAttachments?: number;
  delegate?: UserEmailFullName;
}

/** Error taxonomy the client distinguishes. Kept deliberately small. */
export type ApiErrorKind =
  | 'network' // fetch rejected — server unreachable, DNS, TLS, timeout
  // 401, and also 403 with code 1069: cloud.tixeo.com answers a stale session
  // with a forbidden rather than an unauthorized. See ./client.ts.
  | 'unauthorized'
  | 'captcha-needed' // login refused pending a CAPTCHA challenge
  | 'forbidden' // 403 — authenticated but not allowed
  | 'not-found' // 404
  | 'invalid' // 400 — the server understood and rejected the payload
  | 'server' // 5xx
  | 'unexpected'; // anything else, including unparseable bodies

export interface ApiErrorShape {
  kind: ApiErrorKind;
  /** HTTP status when there was a response. */
  status?: number;
  /**
   * The server's own numeric error code (the `exception.code` body field or the
   * `TIXEO_ERROR_CODE` header).
   */
  code?: number;
  /** Endpoint path. */
  endpoint: string;
  /** Raw server message when available. Never contains credentials. */
  detail?: string;
}
