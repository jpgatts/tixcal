// Ported from jpgatts/tixeo-thunderbird-scheduler (src/api/profile-options.ts);
// keep in step with that repo (`initialSelection`, `fromApiOptions`,
// `isForcedByPinCode`, `MEETING_MODES` stay exported for sync & tests and are
// tree-shaken out of extension bundles by Vite/WXT).
//
// What the scheduling form is allowed to offer.
//
// The organizer profile (`UserProfileDto.meetingOptions`) is the authority. It
// carries `{ value, enabled }` per option. `enabled` is the load-bearing one:
// it says the access is included in the organisation's subscription. `value` is
// treated as a weak hint only — see initialSelection for why.
//
// **Profiles are how an organisation restricts, and that is why this is derived
// per profile rather than fetched once.** A company whose subscription includes
// everything gets a default profile offering everything; it can then create
// tighter profiles — say, one for sensitive meetings where dialling in by phone
// must not even be offerable. So two profiles on the same account legitimately
// answer differently, and switching the profile picker has to re-derive the
// rows. Caching the first profile's answer, or hardcoding a checkbox, would
// hand the user an access their chosen profile forbids — and the server would
// then reject or silently drop it.
//
// `GET /settings/{platform}/public` deliberately does NOT gate anything here,
// and that is a correction, not an omission. An earlier version treated its
// `pinCode` and `webRtc` booleans as platform-wide kill switches above the
// profile. Verified against cloud.tixeo.com (TMMS 18.1.1) on 2026-09-04, that
// is wrong: the server answered `webRtc: false` for a profile whose
// `web.enabled` is true and whose feature list contains `Gateway_WebRTC`. The
// gate greyed out an access the account demonstrably holds. The `platform` path
// segment is a free-form string with no documented vocabulary, so what those
// booleans describe is unknown — and an unknown flag must not veto a known one.
// With nothing left gating anything, the endpoint had no reader at all, and the
// popup no longer calls it (R11).
//
// Unavailable options are shown disabled with the reason, not hidden — that is
// what the Tixeo web client itself does (its `meeting.option.*.warning-disable`
// strings read "Requires feature WebRTC / Incoming SIP / Incoming PSTN"), and a
// greyed row tells the user to ask their admin whereas a missing row tells them
// nothing.

import type { MeetingMode, MeetingOption, MeetingOptionFlag, UserProfile } from './types';

/** The `MeetingOptionsDto` field names, which differ from the API enum values. */
export type AccessKey = 'pinCode' | 'web' | 'pstn' | 'sip' | 'waitingRoomAutoApprove';

export const ACCESS_KEYS: ReadonlySet<string> = new Set<AccessKey>([
  'pinCode',
  'web',
  'pstn',
  'sip',
  'waitingRoomAutoApprove',
]);

export function isAccessKey(value: unknown): value is AccessKey {
  return typeof value === 'string' && ACCESS_KEYS.has(value);
}

export interface AccessOption {
  key: AccessKey;
  /** The value sent in `MeetingCreateUpdateDto.options`. */
  apiValue: MeetingOption;
  label: string;
  description: string;
  /** Whether the user may tick this box at all. */
  available: boolean;
  /** Shown when `available` is false. Wording follows the Tixeo web client. */
  unavailableReason: string;
  /**
   * The profile's own `value` flag, forced to false when unavailable. Not the
   * whole story of what the form starts with — see initialSelection, which puts
   * a floor under web access.
   */
  initial: boolean;
}

interface AccessDefinition {
  key: AccessKey;
  apiValue: MeetingOption;
  label: string;
  description: string;
  unavailableReason: string;
}

/** Declaration order is the order the form renders, matching the web client. */
const ACCESS_DEFINITIONS: readonly AccessDefinition[] = [
  {
    key: 'pinCode',
    apiValue: 'PIN_CODE',
    label: 'PIN code',
    description: 'Attendees can join with a numeric code. Also turns on web access.',
    unavailableReason: 'Requires PIN codes to be enabled',
  },
  {
    key: 'web',
    apiValue: 'WEB',
    label: 'Web access',
    description: 'Lets attendees join from a browser, without the application.',
    unavailableReason: 'Requires feature WebRTC',
  },
  {
    key: 'pstn',
    apiValue: 'PSTN',
    label: 'Phone (PSTN)',
    description: 'Lets attendees join from a phone line.',
    unavailableReason: 'Requires feature Incoming PSTN',
  },
  {
    key: 'sip',
    apiValue: 'SIP_H323',
    label: 'SIP / H.323',
    description: 'Lets meeting-room systems dial into the meeting.',
    unavailableReason: 'Requires feature Incoming SIP',
  },
  {
    key: 'waitingRoomAutoApprove',
    apiValue: 'WAITING_ROOM_AUTO_APPROVE',
    label: 'Waiting room auto-approval',
    description: 'Lets people in from the waiting room without asking a moderator.',
    unavailableReason: 'Requires feature Waiting room auto-approval',
  },
];

/**
 * Left unticked by default even when the profile allows it: it lets anyone
 * waiting in, which is a security choice the user makes on purpose.
 */
const NOT_BY_DEFAULT: ReadonlySet<AccessKey> = new Set(['waitingRoomAutoApprove']);

/**
 * The option the prototype has been creating meetings with since it first
 * worked. It is the fallback when the server tells us nothing, because a form
 * with no access at all is worse than one offering the known-good default.
 */
const FALLBACK_AVAILABLE: AccessKey = 'web';

/**
 * Derives the access rows from the organizer profile, and from nothing else.
 *
 * `profile.meetingOptions` being absent, `null`, or empty (no known option flag
 * present) falls back to the known-good default rather than to an empty form.
 * When the profile explicitly declares option flags and disables all of them,
 * that restriction is honoured rather than overridden.
 */
export function accessOptions(profile: UserProfile | undefined): AccessOption[] {
  const flags = profile?.meetingOptions;
  if (flags === undefined || flags === null || typeof flags !== 'object' || Array.isArray(flags)) {
    return fallbackRows();
  }
  const hasKnownFlag = ACCESS_DEFINITIONS.some((definition) => {
    const flag = flags[definition.key];
    return flag !== undefined && flag !== null && typeof flag === 'object';
  });
  if (!hasKnownFlag) return fallbackRows();

  return ACCESS_DEFINITIONS.map((definition) => {
    const flag: MeetingOptionFlag | null | undefined = flags[definition.key];
    return row(definition, flag?.enabled === true, flag?.value === true);
  });
}

/**
 * What the form opens with.
 *
 * **Web access is the floor.** It is ticked whenever the profile allows it, even
 * when the profile's own `value` is false — which is what `cloud.tixeo.com`
 * returns for every option. The reason is what `meetingOptions` actually means:
 * it is the list of accesses included in the organisation's *subscription*, not
 * a set of defaults an administrator curated. A company with a single profile
 * has one simply because it never created others, so reading `value: false`
 * there as "the admin wants nothing ticked" would be an over-reading. Web access
 * is the first access a meeting should offer, so the form starts with it on and
 * the user turns it off deliberately.
 *
 * Any option the profile does flag `value: true` is honoured on top of that.
 */
export function initialSelection(options: readonly AccessOption[]): Set<AccessKey> {
  const selected = new Set(options.filter((option) => option.initial).map((option) => option.key));
  if (isAvailable(options, 'web')) selected.add('web');
  return applyDependencies(selected, options);
}

/**
 * What a meeting is created with when the user chose nothing for the profile
 * (decided 2026-12-11): every access the profile allows, except the waiting
 * room's auto-approval. The profiles of cloud and test say `value: false`
 * everywhere, so their `value` is no guide here.
 */
export function defaultSelection(options: readonly AccessOption[]): Set<AccessKey> {
  const selected = new Set(
    options.filter((option) => option.available && !NOT_BY_DEFAULT.has(option.key)).map((option) => option.key),
  );
  return applyDependencies(selected, options);
}

/**
 * The selection a meeting is created with: the user's own for the profile
 * (`stored`, from the popup), kept to what the profile allows now; else the
 * default. An empty stored selection is a choice too, and is kept.
 */
export function selectionFor(stored: readonly string[] | undefined, options: readonly AccessOption[]): Set<AccessKey> {
  if (stored === undefined) return defaultSelection(options);
  const allowed = new Set(options.filter((option) => option.available).map((option) => option.key));
  const kept = new Set(stored.filter((key): key is AccessKey => allowed.has(key as AccessKey)) as AccessKey[]);
  return applyDependencies(kept, options);
}

/**
 * The one client-side rule between options: a PIN code also grants web access,
 * so ticking `pinCode` forces `web` on. The server does not infer this — if we
 * did not, a PIN-only meeting would offer a code that no browser can be used
 * with. `web` being unavailable on this profile leaves the set untouched.
 */
export function applyDependencies(
  selected: Set<AccessKey>,
  options: readonly AccessOption[],
): Set<AccessKey> {
  const result = new Set(selected);
  if (result.has('pinCode') && isAvailable(options, 'web')) result.add('web');
  return result;
}

/** True when `web` must stay ticked and read-only because `pinCode` is ticked. */
export function isForcedByPinCode(selected: ReadonlySet<AccessKey>, key: AccessKey): boolean {
  return key === 'web' && selected.has('pinCode');
}

/** Selection to the `options` array of `MeetingCreateUpdateDto`, in a stable order. */
export function toApiOptions(
  selected: ReadonlySet<AccessKey>,
  options: readonly AccessOption[],
): MeetingOption[] {
  return options
    .filter((option) => option.available && selected.has(option.key))
    .map((option) => option.apiValue);
}

/**
 * The inverse of toApiOptions: the access keys an existing meeting's `options`
 * correspond to.
 *
 * Needed to prefill the form when editing. Options the profile does not offer
 * are dropped rather than carried, because a ticked box the user cannot untick
 * would misrepresent what they are about to send — and the meeting may have
 * been created under a different profile from the one now selected.
 */
export function fromApiOptions(
  apiOptions: readonly MeetingOption[] | undefined,
  options: readonly AccessOption[],
): Set<AccessKey> {
  const present = new Set(Array.isArray(apiOptions) ? apiOptions : []);
  const selected = new Set(
    options
      .filter((option) => option.available && present.has(option.apiValue))
      .map((option) => option.key),
  );
  return applyDependencies(selected, options);
}

export interface MeetingModeChoice {
  value: MeetingMode;
  label: string;
}

/**
 * Labels taken from the Tixeo web client's own strings, not invented: `FUSION`
 * is presented to users as "Workspace", never as "Fusion".
 */
export const MEETING_MODES: readonly MeetingModeChoice[] = [
  { value: 'MEETING', label: 'Meeting' },
  { value: 'FUSION', label: 'Workspace' },
  { value: 'CONFERENCE', label: 'Conference' },
];

/** The profile a meeting is created under: the `isDefault` one, else the first. */
export function preferredProfile(profiles: readonly UserProfile[]): UserProfile | undefined {
  return profiles.find((profile) => profile.isDefault === true) ?? profiles[0];
}

function row(definition: AccessDefinition, available: boolean, value: boolean): AccessOption {
  return {
    key: definition.key,
    apiValue: definition.apiValue,
    label: definition.label,
    description: definition.description,
    unavailableReason: definition.unavailableReason,
    available,
    initial: available && value,
  };
}

function fallbackRows(): AccessOption[] {
  return ACCESS_DEFINITIONS.map((definition) => {
    const fallback = isFallback(definition.key);
    return row(definition, fallback, fallback);
  });
}

function isFallback(key: AccessKey): boolean {
  return key === FALLBACK_AVAILABLE;
}

function isAvailable(options: readonly AccessOption[], key: AccessKey): boolean {
  return options.some((option) => option.key === key && option.available);
}
