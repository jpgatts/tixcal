// The Tixeo server versions the extension works with.
//
// Everything here rests on TMMS 18.2: the browser's web session in cookies,
// the double-submit CSRF token, the meeting routes as measured on
// cloud.tixeo.com 18.2.1 (see ./web-session.ts). An older server answers
// differently, so it is refused with a clear message rather than half-working.

export const MIN_VERSION = '18.2';

/** `18.2.1` → [18, 2, 1]; null for anything that does not start with numbers. */
export function parseVersion(text: string | undefined): number[] | null {
  const match = /^\s*(\d+(?:\.\d+)*)/.exec(text ?? '');
  if (match?.[1] === undefined) return null;
  return match[1].split('.').map(Number);
}

/** Whether `version` is at least MIN_VERSION. Unknown (unreadable) versions are given the benefit of the doubt. */
export function isSupportedVersion(version: string | undefined): boolean {
  const parts = parseVersion(version);
  if (parts === null) return true;
  const min = parseVersion(MIN_VERSION) ?? [];
  for (let i = 0; i < Math.max(parts.length, min.length); i++) {
    const have = parts[i] ?? 0;
    const need = min[i] ?? 0;
    if (have !== need) return have > need;
  }
  return true;
}
