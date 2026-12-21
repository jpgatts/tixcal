// Runs TMMS calls on the browser's Tixeo web session: version gate, CSRF
// refresh, session renewal (coalesced per server) and error translation.

import type { Messages } from '../shared/i18n';
import type { Failure } from '../shared/messages';
import {
  ApiError,
  getMe,
  getPublicSettings,
  refreshWebSession,
  rememberWebSession,
  type WebSession,
} from './client';
import { isRetryableError, messageFor, technicalDetail } from './error-message';
import { isSupportedVersion, MIN_VERSION, parseVersion } from './version';
import { webSession } from './web-session';

export type Outcome<T> = { readonly ok: true; readonly value: T } | Failure;

/** `error` undefined: the renewal was refused, the user is signed out. */
type RenewalOutcome = { readonly ok: true } | { readonly ok: false; readonly error?: unknown };

// Coalesce concurrent renewals per server so parallel calls do not race on a
// single-use remember-me token. The outcome is put in words by each caller, in
// its own request's language.
const renewing = new Map<string, Promise<RenewalOutcome>>();
/** Incremented on each successful renewal per server so parallel calls that started before it skip a redundant renewal. */
const renewalGeneration = new Map<string, number>();

/** Each server's `applicationVersion` ('' when it gave none), read once per worker life. */
const versions = new Map<string, string>();
/** In-flight `/settings/WEB/public` lookups per server, coalesced across parallel calls. */
const versionChecks = new Map<string, Promise<string>>();

/** The request's language, else the worker's. */
export function languageOf(lang: string | undefined): string {
  return lang ?? navigator.language;
}

export function signedOut(texts: Messages): Failure {
  return { ok: false, reason: 'signed-out', message: texts.service.signedOut };
}

/**
 * A failure the user reads. `technical` (a code, the server's words, a stack
 * message) is never shown: it goes to the worker's console, where an
 * integration failure is investigated.
 */
export function failure(message: string, technical?: string, retryable = false): Failure {
  if (technical !== undefined && technical !== '') console.warn(`[tixeo] ${message} — ${technical}`);
  return { ok: false, reason: 'error', message, ...(retryable ? { retryable: true } : {}) };
}

export function failureFor(error: unknown, texts: Messages): Failure {
  if (!(error instanceof ApiError)) {
    return failure(texts.service.unexpected, error instanceof Error ? error.message : String(error), true);
  }
  return failure(messageFor(error, texts.service), technicalDetail(error), isRetryableError(error));
}

export function cachedVersion(server: string): string | undefined {
  const version = versions.get(server);
  return version === undefined || version === '' ? undefined : version;
}

/** Clears per-server cached version and renewal generation when a server is removed. */
export function forgetServerSessionState(server: string): void {
  versions.delete(server);
  renewalGeneration.delete(server);
}

/**
 * Null when the server may be used. A version below MIN_VERSION is refused.
 * `strict` (when adding a server) bypasses the cache and also refuses one
 * whose public settings cannot be read: unreachable, or not a Tixeo server.
 * Otherwise such a failure is let through, and the call itself will say what is wrong.
 */
export async function checkVersion(server: string, texts: Messages, strict: boolean): Promise<Failure | null> {
  let version = strict ? undefined : versions.get(server);
  if (version === undefined) {
    try {
      version = await fetchVersion(server);
      if (!strict) versions.set(server, version);
      else if (parseVersion(version) !== null && isSupportedVersion(version)) versions.set(server, version);
    } catch (error) {
      return strict ? failureFor(error, texts) : null;
    }
  }
  if (strict && parseVersion(version) === null) {
    return failure(
      texts.service.noApi,
      version === '' ? 'missing applicationVersion' : `unreadable applicationVersion: ${version}`,
    );
  }
  if (isSupportedVersion(version)) return null;
  return failure(texts.service.tooOld(server, version, MIN_VERSION));
}

/**
 * Runs a call on the web session; on an authentication refusal, renews the
 * session from its cookies and retries once — the web client's own recovery.
 */
export async function withSession<T>(
  server: string,
  texts: Messages,
  call: (session: WebSession) => Promise<T>,
): Promise<Outcome<T>> {
  const tooOld = await checkVersion(server, texts, false);
  if (tooOld !== null) return tooOld;
  const startGen = renewalGeneration.get(server) ?? 0;
  let session: WebSession | null;
  try {
    session = await webSession(server);
  } catch (error) {
    return failureFor(error, texts);
  }
  if (session === null) return signedOut(texts);
  let refused: unknown;
  try {
    return { ok: true, value: await call(session) };
  } catch (error) {
    if (!isUnauthenticated(error) && !isForbiddenAccess(error)) return failureFor(error, texts);
    refused = error;
  }
  // Re-read the CSRF cookie before renewing: if another tab or a concurrent
  // renewal already rotated `XSRF-TOKEN`, renewing with the stale token would
  // fail with 403 · 1066 and falsely look signed out.
  let latest: WebSession | null;
  try {
    latest = await webSession(server);
  } catch (error) {
    return failureFor(error, texts);
  }
  if (latest !== null && latest.xsrf !== session.xsrf) {
    session = latest;
    if (isCsrfMismatch(refused)) {
      try {
        return { ok: true, value: await call(session) };
      } catch (error) {
        if (!isUnauthenticated(error) && !isForbiddenAccess(error)) return failureFor(error, texts);
        refused = error;
      }
    }
  }
  const renewed = await renewSession(server, session, startGen);
  if (!renewed.ok) {
    if (renewed.error !== undefined) return failureFor(renewed.error, texts);
    // 1016 is also a genuine refusal for a signed-in account, whose session
    // may well not renew (no remember-me cookie): signed out only if the
    // account itself cannot be read either.
    if (isForbiddenAccess(refused) && (await canReadAccount(server, session))) return failureFor(refused, texts);
    return signedOut(texts);
  }
  // A renewal may rotate the CSRF cookie too.
  let fresh: WebSession;
  try {
    fresh = (await webSession(server)) ?? session;
  } catch (error) {
    return failureFor(error, texts);
  }
  try {
    return { ok: true, value: await call(fresh) };
  } catch (error) {
    return isUnauthenticated(error) ? signedOut(texts) : failureFor(error, texts);
  }
}

/** Whether `GET /users/me` goes through on this session: someone is signed in. */
async function canReadAccount(server: string, session: WebSession): Promise<boolean> {
  try {
    await getMe(server, session);
    return true;
  } catch {
    return false;
  }
}

function renewSession(server: string, session: WebSession, startGen: number): Promise<RenewalOutcome> {
  // Another call already renewed this server's session since our initial request started.
  if ((renewalGeneration.get(server) ?? 0) !== startGen) return Promise.resolve({ ok: true });
  const inflight = renewing.get(server);
  if (inflight !== undefined) return inflight;
  const run = doRenew(server, session)
    .then((outcome) => {
      if (outcome.ok) renewalGeneration.set(server, (renewalGeneration.get(server) ?? 0) + 1);
      return outcome;
    })
    .finally(() => {
      renewing.delete(server);
    });
  renewing.set(server, run);
  return run;
}

async function doRenew(server: string, session: WebSession): Promise<RenewalOutcome> {
  try {
    await refreshWebSession(server, session);
    return { ok: true };
  } catch (error) {
    // Only fall back to remember-me when the refresh token itself was rejected;
    // a network/server outage must not be misreported as "signed out".
    if (isTransient(error)) return { ok: false, error };
  }
  const next = (await webSession(server).catch(() => null)) ?? session;
  try {
    await rememberWebSession(server, next);
    return { ok: true };
  } catch (error) {
    return isTransient(error) ? { ok: false, error } : { ok: false };
  }
}

function fetchVersion(server: string): Promise<string> {
  const inflight = versionChecks.get(server);
  if (inflight !== undefined) return inflight;
  const run = getPublicSettings(server)
    .then(({ applicationVersion }) => (typeof applicationVersion === 'string' ? applicationVersion : ''))
    .finally(() => {
      versionChecks.delete(server);
    });
  versionChecks.set(server, run);
  return run;
}

function isTransient(error: unknown): boolean {
  return error instanceof ApiError && (error.kind === 'network' || error.kind === 'server');
}

function isCsrfMismatch(error: unknown): boolean {
  return error instanceof ApiError && error.code === 1066;
}

/** No session, an expired one (1069 arrives as 403), or a stale CSRF token (1066). */
function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && (error.kind === 'unauthorized' || error.code === 1066);
}

/**
 * 403 · 1016 FORBIDDEN_ACCESS: what cloud.tixeo.com 18.2.1 answers when no one
 * is signed in at all (measured 2026-12-11, `GET /users/me` with only the
 * portal's XSRF-TOKEN). It is also a genuine refusal for a signed-in account,
 * so it only leads to a renewal: if that fails there is no session (signed
 * out); if it works and the call is refused again, the refusal stands.
 */
function isForbiddenAccess(error: unknown): boolean {
  return error instanceof ApiError && error.code === 1016;
}
