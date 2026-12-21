// From a failed Tixeo call to a sentence a user can act on.
//
// The server's own message is English, technical and sometimes wrong for the
// user's situation (`Meeting parameter invalid - Meeting start or end date is
// invalid`); it is logged by ./service.ts, never shown. The TMMS error code
// says what happened, and is matched first; the HTTP status is the fallback.
// Codes follow the Tixeo TMMS v18 API ("Error code"). Measured on cloud.tixeo.com 18.2.1, 2026-12-11:
//
// - a meeting whose end is past -> 400 · 1042 "Meeting start or end date is
//   invalid"; one that started minutes ago but has not ended is created;
// - an attendee address Tixeo does not accept -> 400 · 1031 "Invalid email: x";
// - a recurrence rule it cannot read -> 400 · 1004 "Invalid recurrence parameter";
// - a subject over 100 characters, or an unknown profile → 500 · 1000 (the
//   subject is cut to 100 in ./meeting-request.ts).
//
// Pure, so every mapping is testable.

import type { Messages } from '../shared/i18n';
import type { ApiErrorShape } from './types';

/** The user's sentence for a failed call. */
export function messageFor(error: ApiErrorShape, texts: Messages['service']): string {
  const byCode = error.code === undefined ? undefined : codeMessage(error, texts);
  if (byCode !== undefined) return byCode;
  switch (error.kind) {
    case 'network':
      return texts.network;
    case 'unauthorized':
      return texts.signedOut;
    case 'captcha-needed':
      return texts.captcha;
    case 'forbidden':
      return texts.forbidden;
    case 'invalid':
      return texts.invalid;
    case 'not-found':
      return error.endpoint.startsWith('/meetings/') ? texts.meetingNotFound : texts.noApi;
    case 'server':
      return texts.serverError;
    case 'unexpected':
      return texts.unexpectedResponse;
  }
}

function codeMessage(error: ApiErrorShape, texts: Messages['service']): string | undefined {
  const detail = error.detail ?? '';
  switch (error.code) {
    case 1004: // INVALID_PARAMETER
      return /recurrence/i.test(detail) ? texts.recurrenceRefused : texts.invalid;
    case 1042: // MEETING_PARAMETER_INVALID
      return /date/i.test(detail) ? texts.ended : texts.invalid;
    case 1031: // INVALID_ADDRESS_EMAIL
    case 1032: // TECHNICAL_ADDRESS_EMAIL
      return texts.invalidEmail(refusedAddress(detail));
    case 1034: // EMAIL_DOMAIN_BLOCKED
    case 1037: // EMAIL_DOMAIN_NOT_AUTHORIZED
      return texts.domainRefused;
    case 1005: // INSUFFICIENT_RIGHTS
    case 1013: // SCOPE_NOT_AUTHORIZED
    case 1016: // FORBIDDEN_ACCESS (signed in: see ./service.ts isForbiddenAccess)
    case 1046: // INSUFFICIENT_RIGHTS_ON_WORKSPACE
      return texts.forbidden;
    case 1059: // USER_NOT_ORGANIZER_ON_PROFILE
    case 1065: // USER_NOT_MANAGER_ON_PROFILE
      return texts.notOrganizerOnProfile;
    case 1060: // PROFILE_DISABLED
    case 1061: // NO_PROFILE_FOR_USER
      return texts.noProfile;
    case 1024: // INVALID_LICENCE
    case 1025: // LICENSE_INTEGRITY
    case 1033: // NO_VALID_LICENSE
    case 1057: // NO_LICENSE_FOUND
    case 1062: // NO_LICENSE_FOR_CUSTOMER
      return texts.license;
    case 1012: // USER_DISABLED
    case 1067: // USER_NOT_REGISTERED
    case 1068: // USER_REVOKED
      return texts.accountDisabled;
    case 1014: // AUTHENTICATION_FAILED
    case 1038: // USER_CREDENTIALS_EXPIRED
    case 1066: // CSRF_TOKEN_INVALID
    case 1069: // SESSION_EXPIRED
    case 1101: // DEVICE_NOT_APPROVED
      return texts.signedOut;
    case 1021: // MEETING_CANNOT_BE_DELETED
      return texts.alreadyStarted;
    case 1041: // FEATURE_DISABLED
    case 1089: // GATEWAY_TYPE_NOT_ENABLED (telephone, SIP)
      return texts.optionDisabled;
    case 1063: // OPERATION_NOT_POSSIBLE
      return texts.notPossible;
    case 1064: // MEETING_SCHEDULE_DURING_MAINTENANCE
      return texts.maintenance;
    case 1007: // MEETING_IS_FULL
      return texts.meetingFull;
    case 1111: // WEB_CLIENT_NOT_INSTALLED
      return texts.webClientMissing;
    default:
      return undefined;
  }
}

/** The address named by `Invalid email: x` (measured), when there is one. */
function refusedAddress(detail: string): string | undefined {
  const address = /invalid email:\s*(\S+)/i.exec(detail)?.[1];
  return address === undefined || address === '' ? undefined : address;
}

/**
 * Whether retrying the exact same call right away may succeed: true only for
 * transient failures (network, server 5xx without a definitive TMMS code,
 * unexpected response). Definitive refusals (rights, license, disabled account,
 * already started, invalid settings…) return false so no pointless Retry button
 * is offered.
 */
export function isRetryableError(error: ApiErrorShape): boolean {
  if (error.code !== undefined && PERMANENT_CODES.has(error.code)) return false;
  return error.kind === 'network' || error.kind === 'server' || error.kind === 'unexpected';
}

const PERMANENT_CODES: ReadonlySet<number> = new Set([
  1004, 1005, 1007, 1012, 1013, 1014, 1016, 1021, 1024, 1025, 1031, 1032, 1033, 1034, 1037, 1038, 1041, 1042, 1046,
  1057, 1059, 1060, 1061, 1062, 1063, 1064, 1065, 1066, 1067, 1068, 1069, 1089, 1101, 1111,
]);

/** What goes to the console: everything the server said, for whoever investigates. */
export function technicalDetail(error: ApiErrorShape): string {
  return [
    error.endpoint,
    error.status === undefined ? '' : String(error.status),
    error.code === undefined ? '' : `code ${String(error.code)}`,
    error.detail ?? '',
  ]
    .filter((part) => part !== '')
    .join(' · ');
}
