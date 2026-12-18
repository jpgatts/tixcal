// iCalendar UID minting.
//
// `MeetingCreateUpdateDto.iCalendarUid` is the only place the TCC v18 spec
// mentions a calendar identifier: it is write-only (no response echoes it, no
// path or query accepts it). The `/meet/services/outlook/meetings/{uid}`
// operations are annotated "used by PluginOutlook" with an undocumented `{uid}`,
// which makes them the likely reader (unconfirmed).
//
// Minted here and sent on every create; nothing reads it back yet. The link
// between the Proton event and the meeting is the join link's `umi` (see
// src/proton/meeting-text.ts).

const UID_DOMAIN = 'tixcal';

/**
 * Returns an RFC 5545 §3.8.4.7 compatible UID: a unique token followed by a
 * domain, e.g. `f81d4fae-7dec-11d0-a765-00a0c91e6bf6@tixcal`.
 */
export function newICalendarUid(): string {
  return `${uniqueToken()}@${UID_DOMAIN}`;
}

function uniqueToken(): string {
  // Available in extension contexts and in Node 19+.
  const webCrypto: unknown = globalThis.crypto;
  if (isRandomUuidCapable(webCrypto)) return webCrypto.randomUUID();
  // Deterministic-enough fallback: never expected in production, but a missing
  // crypto global must not throw in a test or a stripped-down host.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRandomUuidCapable(value: unknown): value is { randomUUID: () => string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'randomUUID' in value &&
    typeof (value as { randomUUID: unknown }).randomUUID === 'function'
  );
}
