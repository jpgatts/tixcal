import type { ProbeId } from '../proton/probes';
import { type AccessKey, isAccessKey } from '../tixeo/profile-options';
import type { ActivityEntry } from './activity';

// The messages exchanged between the popup, the Proton content script and the
// background service worker. The background owns every Tixeo call; a content
// script runs inside calendar.proton.me and never touches the Tixeo session.

/** What the content script reads from Proton's event editor. */
export interface MeetingDraft {
  readonly subject: string;
  /** ISO 8601 instant. */
  readonly startDate: string;
  readonly durationMinutes: number;
  /**
   * IANA zone of the event's start, e.g. `Europe/Paris`: Proton's, which may
   * differ from the browser's (and from the end's); the browser's when it
   * could not be read. The rule's days are in this zone too.
   */
  readonly timeZone: string;
  readonly attendeesEmails: readonly string[];
  /** RFC 5545 RRULE in the Outlook add-in's shapes (src/calendar/rrule.ts); absent when the event does not repeat. */
  readonly recurrence?: string;
  /**
   * Proton's "after N occurrences", when `recurrence` ends so. Its `UNTIL`
   * counts them from `startDate`; the background counts them again from the
   * series' first occurrence when the editor opened on a later one.
   */
  readonly recurrenceCount?: number;
}

/** The part of the created meeting the event needs. */
export interface CreatedMeeting {
  readonly id?: string;
  readonly url: string;
  readonly pinCode?: string;
  readonly shortId?: string;
}

/** An access option of a profile, as the popup shows it. */
export interface ProfileOption {
  readonly key: AccessKey;
  /** False when the profile does not allow it: shown greyed. */
  readonly available: boolean;
}

/** An organizer profile of an account, with the accesses its meetings get. */
export interface ProfileSummary {
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly options: readonly ProfileOption[];
  /** What meetings are created with: the user's choice, else the default. */
  readonly selected: readonly AccessKey[];
}

/** One account: the user's web session on one Tixeo server. */
export interface AccountStatus {
  readonly signedIn: boolean;
  readonly server?: string;
  /** Why the server could not be checked (unreachable, too old…), when it could not. */
  readonly error?: string;
  /** The server's Tixeo version (`applicationVersion`), when known. */
  readonly version?: string;
  /** The account's organizer profiles, default one first (when signed in and they could be read). */
  readonly profiles?: readonly ProfileSummary[];
  /** The account's e-mail address. */
  readonly username?: string;
  readonly fullName?: string;
}

/**
 * What every request carries besides its own fields: the sender's language
 * (src/shared/send.ts fills it in), which the background answers in. Without
 * it, the background's own `navigator.language`.
 */
interface Envelope {
  readonly lang?: string;
}

export type Request = Envelope &
  (
    /** Every account, each checked on its server (popup, welcome page). Extension pages only. */
    | { readonly type: 'accounts' }
    /** The added servers and what is known of their sessions, without calling them (Proton's menu). */
    | { readonly type: 'knownAccounts' }
    /**
     * The accounts as last checked, without calling any server: what the popup
     * shows while it checks again. Null before the first check. Extension pages only.
     */
    | { readonly type: 'lastAccounts' }
    /** Extension pages only, like `removeServer`. */
    | { readonly type: 'addServer'; readonly server: string }
    | { readonly type: 'removeServer'; readonly server: string }
    /**
     * A server refused after the popup that asked for it closed (the permission
     * prompt closes it): told once, to the next popup. Extension pages only.
     */
    | { readonly type: 'serverRefused' }
    /**
     * The page is about to ask for this server's access: only an access asked
     * so is taken, once granted, as a server to add. `cancel: true` disarms it
     * when the user denies or the prompt fails. Extension pages only.
     */
    | { readonly type: 'serverAsked'; readonly server: string; readonly cancel?: boolean }
    /**
     * The probes of Proton's page whose status changed (src/proton/probes.ts):
     * which one, and whether it works. From the content script.
     */
    | { readonly type: 'protonChecks'; readonly checks: readonly ProtonCheck[] }
    /** The probes now failing, for the popup. Extension pages only. */
    | { readonly type: 'protonHealth' }
    /** `server`: the account chosen in the menu; the main one when absent. */
    /** `profileId`: the profile chosen in the menu; the default one when absent. */
    | { readonly type: 'createMeeting'; readonly draft: MeetingDraft; readonly server?: string; readonly profileId?: string }
    /** The accesses ticked in the popup for one profile. Extension pages only. */
    | { readonly type: 'saveOptions'; readonly server: string; readonly profileId: string; readonly options: readonly string[] }
    /** Aligns an existing meeting with the event, as saved in Proton. */
    | {
        readonly type: 'updateMeeting';
        readonly id: string;
        /** The server in the meeting's link; the main one when absent. Refused unless the user added it. */
        readonly server?: string;
        /** For a single event: when the meeting should start (see editor-session's `expectedStart`). */
        readonly expectedStart?: string;
        readonly draft: MeetingDraft;
        /** For a recurring event: Proton's choice, and the start of the occurrence the editor opened on (ISO). */
        readonly recurring?: { readonly scope: 'single' | 'future' | 'all'; readonly occurrenceStart: string };
      }
    /** Cancels a meeting created for an event that was then abandoned. */
    /** `series`: a recurring meeting, deleted with every occurrence. */
    | { readonly type: 'deleteMeeting'; readonly id: string; readonly series?: boolean; readonly server?: string }
    /**
     * The Proton event carrying this meeting was deleted: cancel the meeting if
     * it is the user's own and Tixeo still allows it.
     */
    | {
        readonly type: 'eventDeleted';
        readonly id: string;
        readonly server?: string;
        /** The deleted event's (or occurrence's) start, as Proton showed it: the meeting must start then. */
        readonly eventStart?: string;
        /** For a recurring event: Proton's choice, and the deleted occurrence's start (ISO). */
        readonly recurring?: { readonly scope: 'single' | 'future' | 'all'; readonly occurrenceStart?: string };
      }
    /** Opens the Tixeo portal in a tab, to sign in there. */
    | { readonly type: 'openSignIn'; readonly server?: string }
    /** Focuses an open Proton Calendar tab, or opens a new one. Extension pages only. */
    | { readonly type: 'openCalendar' }
    /** Proton's side of the link: whether its tab is open and runs this version's script. Extension pages only. */
    | { readonly type: 'calendarTab' }
    /** Reloads the Proton Calendar tabs the script does not run in, and shows one. Extension pages only. */
    | { readonly type: 'reloadCalendar' }
    /** The last Tixeo operations, latest first (src/shared/activity.ts). Extension pages only. */
    | { readonly type: 'activity' }
    /**
     * Injects the page-world React reader into the calling Proton Calendar tab
     * (`world: 'MAIN'`, Chrome MV3), authenticated by a per-injection 32-hex nonce.
     */
    | { readonly type: 'injectBridge'; readonly token: string }
  );

/**
 * Proton Calendar in the browser's tabs: `open` with the extension's script
 * running, `stale` when it was opened before the extension was installed or
 * updated (the menu entry only appears after a reload), `absent`, or `unknown`
 * when the tabs cannot be read.
 */
export type CalendarTab = 'open' | 'stale' | 'absent' | 'unknown';

/** An added server, with its session as last seen: `signedIn` absent when not checked yet. */
export interface KnownAccount {
  readonly server: string;
  readonly signedIn?: boolean;
  /** The account's profiles as last read, default one first: one menu entry each when there are several. */
  readonly profiles?: readonly { readonly id: string; readonly name: string }[];
}

/**
 * Sent by the background to the extension's pages (popup, welcome page) when
 * an account changed on its own: a sign-in or sign-out on a Tixeo web client.
 * Not a request: nobody answers it.
 */
export interface AccountsChanged {
  readonly type: 'accountsChanged';
  readonly accounts: readonly AccountStatus[];
}

export interface MessageSenderLike {
  readonly id?: string | undefined;
  readonly tab?: unknown;
  readonly url?: string | undefined;
}

/** Whether a runtime message came from this extension's own background worker/page, never a content script. */
export function isBackgroundSender(sender: MessageSenderLike, extensionId: string, extensionOrigin: string): boolean {
  if (sender.id !== extensionId || sender.tab !== undefined) return false;
  return sender.url === undefined || sender.url.startsWith(extensionOrigin);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isProfileOption(value: unknown): value is ProfileOption {
  return isRecord(value) && isAccessKey(value.key) && typeof value.available === 'boolean';
}

function isProfileSummary(value: unknown): value is ProfileSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id !== '' &&
    typeof value.name === 'string' &&
    typeof value.isDefault === 'boolean' &&
    Array.isArray(value.options) &&
    value.options.every(isProfileOption) &&
    Array.isArray(value.selected) &&
    value.selected.every(isAccessKey)
  );
}

function isAccountStatus(value: unknown): value is AccountStatus {
  return (
    isRecord(value) &&
    typeof value.signedIn === 'boolean' &&
    isOptionalString(value.server) &&
    isOptionalString(value.error) &&
    isOptionalString(value.version) &&
    isOptionalString(value.username) &&
    isOptionalString(value.fullName) &&
    (value.profiles === undefined || (Array.isArray(value.profiles) && value.profiles.every(isProfileSummary)))
  );
}

export function isAccountsChanged(value: unknown): value is AccountsChanged {
  if (!isRecord(value)) return false;
  return value.type === 'accountsChanged' && Array.isArray(value.accounts) && value.accounts.every(isAccountStatus);
}

/**
 * Sent by the background to a Proton Calendar tab, to learn whether this
 * version's content script runs in it: it answers `{ ok: true }`. A tab opened
 * before the extension was installed or updated does not answer.
 */
export interface Ping {
  readonly type: 'ping';
}

/** The background, on the keyboard shortcut: the tab's content script moves the focus to its message. */
export interface FocusMessage {
  readonly type: 'focusMessage';
}

export function isFocusMessage(value: unknown): value is FocusMessage {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'focusMessage';
}

export function isPing(value: unknown): value is Ping {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'ping';
}

export interface ProtonCheck {
  readonly id: ProbeId;
  readonly ok: boolean;
}

export type Failure = {
  readonly ok: false;
  /** `signed-out` asks the caller to offer the sign-in, anything else is shown as is. */
  readonly reason: 'signed-out' | 'error';
  /**
   * What the user reads: what happened and what to do, never a code or the
   * server's words. Those go to the console where the failure is made.
   */
  readonly message: string;
  /** True when trying the same call again may succeed (network, server outage, worker hiccup). */
  readonly retryable?: boolean;
  /** True when the extension was reloaded under an open page: reloading the page fixes it. */
  readonly reload?: boolean;
};

export type Response<T> = ({ readonly ok: true } & T) | Failure;

export interface ResponseMap {
  accounts: Response<{ accounts: AccountStatus[] }>;
  lastAccounts: Response<{ accounts: AccountStatus[] | null }>;
  knownAccounts: Response<{ accounts: KnownAccount[] }>;
  addServer: Response<{ accounts: AccountStatus[] }>;
  removeServer: Response<{ accounts: AccountStatus[] }>;
  serverRefused: Response<{ refused: { server: string; message: string } | null }>;
  serverAsked: Response<object>;
  protonChecks: Response<object>;
  /** `failing`: each probe failing, and since when (ISO). */
  protonHealth: Response<{ failing: { id: ProbeId; since: string }[] }>;
  saveOptions: Response<object>;
  createMeeting: Response<{ meeting: CreatedMeeting }>;
  /**
   * `notice`: the update was skipped or partly applied. `skipped` is true when
   * nothing was changed in Tixeo; `reason: 'mismatch'` marks a start-time mismatch.
   */
  updateMeeting: Response<{ notice?: string; skipped?: boolean; reason?: 'mismatch' }>;
  deleteMeeting: Response<object>;
  /** `deleted` false: left alone on purpose; `notice` says why when it matters. */
  eventDeleted: Response<{ deleted: boolean; notice?: string }>;
  openSignIn: Response<object>;
  openCalendar: Response<object>;
  calendarTab: Response<{ tab: CalendarTab; lang?: string }>;
  reloadCalendar: Response<object>;
  activity: Response<{ entries: ActivityEntry[] }>;
  injectBridge: Response<object>;
}
