// Runtime validation of messages arriving at the background worker and trust
// boundary checks on their sender.

import { PROBE_IDS, type ProbeId } from '@/src/proton/probes';
import type { MeetingDraft, Request } from '@/src/shared/messages';
import { isValidMeetingId } from '@/src/tixeo/client';

export const PROTON_CALENDAR_URL = 'https://calendar.proton.me/';
export const PROTON_CALENDAR_PATTERN = 'https://calendar.proton.me/*';

const BRIDGE_TOKEN = /^[0-9a-f]{32}$/;

/** What only the extension's own pages may ask: it changes the accounts, or tells who they are. */
export const PAGES_ONLY: ReadonlySet<Request['type']> = new Set([
  'accounts',
  'addServer',
  'removeServer',
  'serverRefused',
  'serverAsked',
  'protonHealth',
  'saveOptions',
  'lastAccounts',
  'openCalendar',
  'calendarTab',
  'reloadCalendar',
  'activity',
]);

/** The popup or the welcome page, as opposed to a content script in a web page. */
export function fromExtensionPage(sender: { url?: string | undefined }, extensionOrigin: string): boolean {
  return sender.url?.startsWith(extensionOrigin) === true;
}

/** A content script running in Proton Calendar itself. */
export function fromProtonCalendar(sender: { url?: string | undefined }): boolean {
  return sender.url?.startsWith(PROTON_CALENDAR_URL) === true;
}

export function isRequest(value: unknown): value is Request {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.lang !== undefined && typeof record.lang !== 'string') return false;
  if (record.server !== undefined && typeof record.server !== 'string') return false;
  for (const field of ['expectedStart', 'eventStart', 'profileId'] as const) {
    if (record[field] !== undefined && typeof record[field] !== 'string') return false;
  }
  switch (record.type) {
    case 'accounts':
    case 'lastAccounts':
    case 'knownAccounts':
    case 'openSignIn':
    case 'openCalendar':
    case 'calendarTab':
    case 'reloadCalendar':
    case 'activity':
    case 'serverRefused':
    case 'protonHealth':
      return true;
    case 'protonChecks':
      return (
        Array.isArray(record.checks) &&
        record.checks.every((check: unknown) => {
          const { id, ok } = (typeof check === 'object' && check !== null ? check : {}) as Record<string, unknown>;
          return PROBE_IDS.includes(id as ProbeId) && typeof ok === 'boolean';
        })
      );
    case 'addServer':
    case 'removeServer':
      return typeof record.server === 'string';
    case 'serverAsked':
      return typeof record.server === 'string' && (record.cancel === undefined || typeof record.cancel === 'boolean');
    case 'saveOptions':
      return (
        typeof record.server === 'string' &&
        typeof record.profileId === 'string' &&
        record.profileId !== '' &&
        Array.isArray(record.options) &&
        record.options.every((option) => typeof option === 'string')
      );
    case 'createMeeting':
      return isDraft(record.draft) && (record.profileId === undefined || typeof record.profileId === 'string');
    case 'updateMeeting':
      return (
        isValidMeetingId(record.id) &&
        isDraft(record.draft) &&
        (record.recurring === undefined ||
          (isRecurringChoice(record.recurring) &&
            typeof (record.recurring as Record<string, unknown>).occurrenceStart === 'string'))
      );
    case 'deleteMeeting':
      return isValidMeetingId(record.id) && (record.series === undefined || typeof record.series === 'boolean');
    case 'eventDeleted':
      return isValidMeetingId(record.id) && isRecurringChoice(record.recurring);
    case 'injectBridge':
      return typeof record.token === 'string' && BRIDGE_TOKEN.test(record.token);
    default:
      return false;
  }
}

export function isRecurringChoice(value: unknown): boolean {
  if (value === undefined) return true;
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.scope === 'single' || record.scope === 'future' || record.scope === 'all') &&
    (record.occurrenceStart === undefined || typeof record.occurrenceStart === 'string')
  );
}

export function isDraft(value: unknown): value is MeetingDraft {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.subject === 'string' &&
    typeof record.startDate === 'string' &&
    Number.isFinite(Date.parse(record.startDate)) &&
    typeof record.durationMinutes === 'number' &&
    Number.isFinite(record.durationMinutes) &&
    record.durationMinutes > 0 &&
    typeof record.timeZone === 'string' &&
    Array.isArray(record.attendeesEmails) &&
    record.attendeesEmails.every((email) => typeof email === 'string') &&
    (record.recurrence === undefined || typeof record.recurrence === 'string') &&
    (record.recurrenceCount === undefined ||
      (typeof record.recurrenceCount === 'number' && Number.isInteger(record.recurrenceCount) && record.recurrenceCount >= 1))
  );
}
