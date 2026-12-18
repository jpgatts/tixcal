// TMMS user-level API client, reduced to what the extension calls. Ported from
// jpgatts/tixeo-thunderbird-scheduler, which keeps the sign-in, OTP, list,
// occurrence and delegation calls if they are ever needed again. Every function
// rejects with an ApiError (never a bare Error) so callers can branch on `kind`
// without parsing messages.

import { apiUrl } from './config';
import type {
  ApiErrorKind,
  ApiErrorShape,
  MeetingCreateRequest,
  MeetingInformation,
  MeetingSummary,
  PagedMeetings,
  UserMe,
  UserProfiles,
} from './types';

/** Thrown by every client function. Carries the typed taxonomy from types.ts. */
export class ApiError extends Error implements ApiErrorShape {
  readonly kind: ApiErrorKind;
  readonly endpoint: string;
  readonly status?: number;
  readonly code?: number;
  readonly detail?: string;

  constructor(shape: ApiErrorShape) {
    super(`${shape.kind} on ${shape.endpoint}${shape.status ? ` (${shape.status})` : ''}`);
    this.name = 'ApiError';
    this.kind = shape.kind;
    this.endpoint = shape.endpoint;
    if (shape.status !== undefined) this.status = shape.status;
    if (shape.code !== undefined) this.code = shape.code;
    if (shape.detail !== undefined) this.detail = shape.detail;
  }
}

/**
 * Per **attempt**, not per user action. A popup open on a dead network can spend
 * this twice over — a refresh then a remember-me — before anything appears, and
 * an operation that renews and retries can spend it four times. Worth
 * remembering before raising it.
 */
const TIMEOUT_MS = 10_000;

/** TMMS error codes meaning "a CAPTCHA challenge is required" (see spec `errors`). */
const CAPTCHA_CODES = new Set([1011, 1029]);

/**
 * TMMS codes that mean "the session is no longer valid", regardless of the HTTP
 * status the server chose. Verified live 2026-09-04: cloud.tixeo.com answers a
 * stale session with 403 + code 1069 "Session expired - JWT verification failed",
 * which must drive a re-login rather than a dead-end "forbidden".
 */
const SESSION_EXPIRED_CODES = new Set([1069]);

// Code 1066 (CSRF token missing or stale) is not mapped here: it arrives as a
// 403 and ./service.ts treats it as an expired session (renew, then retry once).

/**
 * The server reports its own error code twice: in the JSON body as
 * `{ exception: { code, message } }`, and in these response headers. The headers
 * are the more reliable of the two — they survive an unparseable body.
 */
const ERROR_CODE_HEADER = 'TIXEO_ERROR_CODE';
const ERROR_CLASS_HEADER = 'TIXEO_JSON_ERR_CLASS_HEADER';

/**
 * POST /meet/services/login/refresh-token with no body — renews a web session
 * from its cookies, as the Tixeo web client does (`connectFromWebClient`).
 */
export async function refreshWebSession(server: string, session: WebSession): Promise<void> {
  return request<void>(server, '/login/refresh-token', { session, expect: 'none' });
}

/** POST /meet/services/login/remember-me-token with no body — the same, past the refresh horizon. */
export async function rememberWebSession(server: string, session: WebSession): Promise<void> {
  return request<void>(server, '/login/remember-me-token', { session, expect: 'none' });
}

/**
 * The upcoming occurrences still attached to a series, from GET
 * /meetings/actual?showNextRecurring=true&id=<series>. `id` is the id the
 * series was created with (its first occurrence's); an occurrence edited on
 * its own leaves the series and the list. Measured on cloud.tixeo.com 18.2.1.
 */
function pageItems(answer: PagedMeetings): MeetingSummary[] {
  if (answer.items === undefined || answer.items === null) return [];
  if (!Array.isArray(answer.items)) {
    throw new ApiError({ kind: 'unexpected', endpoint: '/meetings/actual', detail: 'unexpected items shape' });
  }
  return answer.items;
}

function pageTotal(answer: PagedMeetings): number {
  return typeof answer.totalPages === 'number' && Number.isFinite(answer.totalPages) ? answer.totalPages : 1;
}

const MAX_MEETING_PAGES = 20;

async function listPagedMeetings(
  server: string,
  session: WebSession,
  filter: Record<string, string>,
): Promise<MeetingSummary[]> {
  const all: MeetingSummary[] = [];
  for (let page = 1; page <= MAX_MEETING_PAGES; page += 1) {
    const answer = await request<PagedMeetings>(server, '/meetings/actual', {
      method: 'GET',
      session,
      query: { showNextRecurring: 'true', ...filter, page: String(page), perPage: '100' },
    });
    all.push(...pageItems(answer));
    if (page >= pageTotal(answer)) break;
  }
  return all;
}

export async function listOccurrences(server: string, session: WebSession, seriesId: string): Promise<MeetingSummary[]> {
  return listPagedMeetings(server, session, { id: seriesId });
}

/**
 * Every occurrence of the user's meetings (any series, detached occurrences,
 * plain meetings) starting between `afterDate` and `beforeDate` (ISO; no
 * upper bound when absent), from GET
 * /meetings/actual?showNextRecurring=true&afterDate=..&beforeDate=... The
 * dates must be URL-encoded (an unencoded `:` failed live); queryString does
 * it. Measured on cloud.tixeo.com 18.2.1, 2026-12-11.
 */
export async function listMeetingsBetween(
  server: string,
  session: WebSession,
  afterDate: string,
  beforeDate?: string,
): Promise<MeetingSummary[]> {
  return listPagedMeetings(server, session, {
    afterDate,
    ...(beforeDate === undefined ? {} : { beforeDate }),
  });
}

/**
 * GET /meet/services/users/me/profiles — the organizer profiles this account
 * can create meetings under. `MeetingCreateUpdateDto.profileId` is undeclared
 * in the spec but required in practice: without it the server answers 500.
 */
export async function listProfiles(server: string, session: WebSession): Promise<UserProfiles> {
  return getJson<UserProfiles>(server, '/users/me/profiles', session);
}

/**
 * POST /meet/services/meetings — returns the created meeting, including `id`
 * and join `url`.
 */
export async function createMeeting(
  server: string,
  session: WebSession,
  meeting: MeetingCreateRequest,
): Promise<MeetingInformation> {
  return postJson<MeetingInformation>(server, '/meetings', meeting, session);
}

const MEETING_ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** Whether `id` is a safe Tixeo meeting identifier (rejects `.`, `..`, slashes and control characters). */
export function isValidMeetingId(id: unknown): id is string {
  return typeof id === 'string' && MEETING_ID.test(id);
}

function meetingPath(uid: string): string {
  if (!isValidMeetingId(uid)) {
    throw new ApiError({ kind: 'unexpected', endpoint: '/meetings/{uid}', detail: 'invalid meeting id' });
  }
  return `/meetings/${encodeURIComponent(uid)}`;
}

/**
 * GET /meet/services/meetings/{uid} — the full meeting.
 *
 * Needed even when a list row is already in hand: `MeetingSummary` carries no
 * `url`, `pinCode`, `options` or `timeZone`, so neither a join link nor an edit
 * form can be built from a row alone.
 */
export async function getMeeting(
  server: string,
  session: WebSession,
  uid: string,
): Promise<MeetingInformation> {
  return getJson<MeetingInformation>(server, meetingPath(uid), session);
}

/**
 * PATCH /meet/services/meetings/{uid} — returns the updated meeting.
 *
 * **Collections are replaced; scalars merge.** Measured, not inferred: a PATCH
 * carrying one field left `description`, `audioOnly` and `duration` untouched
 * while the attendee list fell from two to one and `options` went from `WEB` to
 * absent. So a payload must restate every collection, and callers build one
 * with ./meeting-update.ts rather than assembling it themselves.
 */
export async function updateMeeting(
  server: string,
  session: WebSession,
  uid: string,
  meeting: MeetingCreateRequest,
): Promise<MeetingInformation> {
  return request<MeetingInformation>(server, meetingPath(uid), {
    method: 'PATCH',
    body: meeting,
    session,
  });
}

/**
 * DELETE /meet/services/meetings/{uid} — cancels a meeting.
 *
 * Both flags are query parameters, not body fields, and both default to `false`
 * server-side. `sendEmail` decides whether attendees are told; leaving it off
 * cancels silently, which is rarely what a user means, so the caller states it.
 * `updateAllAfter` is the series-versus-occurrence switch.
 *
 * Returns nothing: the response is `{}` in the OpenAPI, and an empty body is a
 * legitimate answer — hence requestVoid rather than the JSON path.
 */
export async function deleteMeeting(
  server: string,
  session: WebSession,
  uid: string,
  options: { sendEmail: boolean; updateAllAfter?: boolean },
): Promise<void> {
  const query: Record<string, string> = { sendEmail: String(options.sendEmail) };
  if (options.updateAllAfter !== undefined) {
    query.updateAllAfter = String(options.updateAllAfter);
  }
  return request<void>(server, meetingPath(uid), {
    method: 'DELETE',
    session,
    query,
    expect: 'none',
  });
}

/**
 * GET /meet/services/users/me — the signed-in user's own identity. Read for the
 * default meeting subject and the account's declared time zone.
 */
/**
 * GET /meet/services/settings/WEB/public — the server's public settings, read
 * without any session. Measured 2026-12-11: `applicationVersion` is `18.2.1` on
 * cloud.tixeo.com, `18.2.2` on test.tixeo.com (same answer for `WEB_TCC`).
 */
export async function getPublicSettings(server: string): Promise<{ applicationVersion?: string }> {
  return request<{ applicationVersion?: string }>(server, '/settings/WEB/public', { method: 'GET' });
}

export async function getMe(server: string, session: WebSession): Promise<UserMe> {
  return getJson<UserMe>(server, '/users/me', session);
}

async function getJson<T>(server: string, path: string, session: WebSession): Promise<T> {
  return request<T>(server, path, { method: 'GET', session });
}

async function postJson<T>(
  server: string,
  path: string,
  body: unknown,
  session: WebSession,
): Promise<T> {
  return request<T>(server, path, { body, session });
}

/**
 * How a call is authenticated: the browser's own Tixeo web session. Since TMMS 18.2 (measured 2026-12-10 on
 * cloud.tixeo.com 18.2.1) a sign-in from a browser answers with the tokens set
 * to `null` and hands the session over as cookies, and every call made with
 * those cookies — reads included — must echo the `XSRF-TOKEN` cookie in the
 * `X-XSRF-TOKEN` header (double-submit), or it is refused with code 1066.
 */
export interface WebSession {
  /** Value of the `XSRF-TOKEN` cookie of the Tixeo server. */
  readonly xsrf: string;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Absent for the few public routes: then no cookie is sent either. */
  session?: WebSession;
  query?: Record<string, string>;
  /**
   * `none` for operations that legitimately answer with no body at all.
   *
   * The JSON path insists on an object and reports `unexpected` otherwise,
   * which is right for every endpoint returning a DTO and wrong for a DELETE:
   * a 204, or a 200 with an empty body, is a success there. Errors are parsed
   * identically either way, so a failure looks the same to the caller
   * everywhere.
   */
  expect?: 'json' | 'none';
}

/**
 * The single request/parse/error path shared by every operation above.
 *
 * One path, not two. `request` and `requestVoid` used to duplicate the URL
 * build, the header assembly, the timeout, the abort and the error mapping —
 * and had already drifted once: the JSON one sent `Content-Type:
 * application/json` on a bodiless GET and the void one did not.
 */
async function request<T>(server: string, path: string, options: RequestOptions): Promise<T> {
  const { method = 'POST', body, session, query, expect = 'json' } = options;
  // Contract: callers only ever see an ApiError, so a malformed server host
  // becomes one here instead of escaping as a bare Error.
  let url: string;
  try {
    url = apiUrl(server, path) + queryString(query);
  } catch (cause) {
    throw new ApiError({
      kind: 'unexpected',
      endpoint: path,
      detail: cause instanceof Error ? cause.message : 'invalid server host',
    });
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  // Only when there is one to describe. A bodiless GET carrying a content type
  // is describing a body it does not have.
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session !== undefined) headers['X-XSRF-TOKEN'] = session.xsrf;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      headers,
      // The session is the cookies; the header echoes their CSRF token.
      credentials: session === undefined ? 'omit' : 'include',
      // An API call that redirects elsewhere is refused, rather than followed
      // with the session's cookies and its CSRF header.
      redirect: 'error',
      signal: controller.signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (expect === 'none') {
      if (response.ok) return undefined as T;
      // Read the body only on failure: that is where the error envelope is, and
      // a successful empty response has nothing worth parsing.
      throw errorFor(path, response.status, await readJson(response, controller.signal), response.headers);
    }
    const payload = await readJson(response, controller.signal);
    if (!response.ok) throw errorFor(path, response.status, payload, response.headers);
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new ApiError({ kind: 'unexpected', endpoint: path, status: response.status });
    }
    return payload as T;
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    // Everything else reaches the user as "server unreachable", which is right
    // for a fetch rejection and misleading for the two other things that land
    // here: a timeout, and a bug of ours thrown inside the try. During the first
    // Thunderbird run that message named the network on a machine whose network
    // was demonstrably fine, and the diagnostic line under it was empty because
    // nothing carried the cause. So the cause is now kept — in `detail`, which
    // the UI already prints, and on the console, which is where an integration
    // failure is actually read.
    const detail = describeFailure(cause, path, controller.signal.aborted);
    // Warn rather than error: Chrome MV3 surfaces every `console.error` from the
    // service worker as a red extension error on `chrome://extensions`, even for
    // expected network/offline/redirect failures that are already handled.
    console.warn(`[tixeo] ${method} ${path} failed:`, cause);
    throw new ApiError({ kind: 'network', endpoint: path, detail });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What to print under "Server unreachable" so the failure names itself: a
 * timeout and a fetch rejection share the `network` kind, but not the cause.
 */
function describeFailure(cause: unknown, path: string, aborted: boolean): string {
  if (aborted) return `${path} — no answer in ${TIMEOUT_MS / 1000}s`;
  const named = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
  return `${path} — ${named}`;
}

/** `?a=1&b=2`, or an empty string when there is nothing to append. */
function queryString(query: Record<string, string> | undefined): string {
  if (query === undefined) return '';
  const pairs = Object.entries(query).filter(([, value]) => value !== '');
  if (pairs.length === 0) return '';
  return `?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch (cause) {
    if (signal.aborted) throw cause;
    return undefined;
  }
}

function errorFor(endpoint: string, status: number, payload: unknown, headers?: Headers): ApiError {
  const { code, message } = envelope(payload, headers);
  const shape: ApiErrorShape = { kind: kindFor(status, code), endpoint, status };
  if (code !== undefined) shape.code = code;
  const detail = message ?? headers?.get(ERROR_CLASS_HEADER) ?? undefined;
  if (detail !== undefined && detail !== '') shape.detail = detail;
  return new ApiError(shape);
}

function kindFor(status: number, code: number | undefined): ApiErrorKind {
  if (code !== undefined && CAPTCHA_CODES.has(code)) return 'captcha-needed';
  if (code !== undefined && SESSION_EXPIRED_CODES.has(code)) return 'unauthorized';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status >= 500) return 'server';
  // A 400 is the server rejecting what we sent, which is worth telling apart
  // from "something odd happened": retrying the same request cannot succeed.
  // Observed as `code 1004 · Invalid parameter - attendeesEmails or
  // organizersEmails` on a PATCH carrying too little.
  if (status === 400) return 'invalid';
  return 'unexpected';
}

/**
 * The code and message out of an error body, whichever shape it came in.
 *
 * TMMS wraps errors as `{ exception: { code, message } }`. Older and other
 * shapes put them at the top level, so the wrapper is unwrapped once here and
 * both levels are read. The `TIXEO_ERROR_CODE` header wins when the body is
 * missing or unparseable — which is exactly when it earns its keep.
 */
function envelope(
  payload: unknown,
  headers?: Headers,
): { code?: number; message?: string | undefined } {
  const nested = field(payload, 'exception');
  const code =
    numberField(nested, 'code') ??
    numberField(payload, 'code') ??
    numberField(payload, 'errorCode') ??
    headerCode(headers);
  const message =
    stringField(nested, 'message') ??
    stringField(payload, 'message') ??
    stringField(payload, 'error');
  return code === undefined ? { message } : { code, message };
}

function headerCode(headers?: Headers): number | undefined {
  const raw = headers?.get(ERROR_CODE_HEADER);
  if (raw === null || raw === undefined || raw === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function field(payload: unknown, key: string): unknown {
  if (typeof payload !== 'object' || payload === null) return undefined;
  return (payload as Record<string, unknown>)[key];
}

function numberField(payload: unknown, key: string): number | undefined {
  const value = field(payload, key);
  return typeof value === 'number' ? value : undefined;
}

function stringField(payload: unknown, key: string): string | undefined {
  const value = field(payload, key);
  return typeof value === 'string' && value !== '' ? value : undefined;
}
