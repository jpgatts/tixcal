import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  createMeeting,
  deleteMeeting,
  getMeeting,
  getPublicSettings,
  listMeetingsBetween,
  updateMeeting,
} from '../../src/tixeo/client';

const SERVER = 'cloud.tixeo.com';
const SESSION = { xsrf: 'xsrf-abc' };

const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

/**
 * A 204, or a 200 whose body is empty — which is how a DELETE legitimately
 * answers, and what the JSON path chokes on.
 */
function emptyResponse(status = 204): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.reject(new Error('no body')),
  } as unknown as Response;
}

/** A response carrying the TIXEO_* error headers the live server sends. */
function errorResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  const lookup = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: false,
    status,
    json: () => Promise.resolve(body),
    headers: { get: (name: string) => lookup.get(name.toLowerCase()) ?? null },
  } as unknown as Response;
}

/** The subset of `RequestInit` the client uses — declared locally to stay lint-clean. */
interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  credentials?: string;
  signal?: { addEventListener: (type: string, listener: () => void) => void };
}

function lastCall(): { url: string; init: FetchInit } {
  const call = fetchMock.mock.calls[0];
  if (call === undefined) throw new Error('fetch was not called');
  return { url: call[0] as string, init: call[1] as FetchInit };
}

function headersOf(init: FetchInit): Record<string, string> {
  return init.headers ?? {};
}

beforeEach(() => {
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('api/client', () => {
  describe('createMeeting', () => {
    // The timeout lives in the shared request path, so any operation shows it.
    it('throws network when the request times out', async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementation((_url: string, init: FetchInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      });

      const pending = createMeeting(SERVER, SESSION, {}).catch((cause: unknown) => cause);
      await vi.advanceTimersByTimeAsync(10_000);

      const timedOut = (await pending) as ApiError;
      expect(timedOut.kind).toBe('network');
      // Distinguished from a fetch rejection: same kind, different sentence
      // under it, because they are not the same failure to diagnose.
      expect(timedOut.detail).toBe('/meetings — no answer in 10s');
    });

    it('logs handled network failures with console.warn rather than console.error', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

      const failure = (await getPublicSettings(SERVER).catch((cause: unknown) => cause)) as ApiError;
      expect(failure).toBeInstanceOf(ApiError);
      expect(failure.kind).toBe('network');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
    });

    it('sends the CSRF header with credentials and returns the meeting id and url', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(200, { id: 'meeting-1', url: 'https://cloud.tixeo.com/join/meeting-1' }),
      );

      const meeting = await createMeeting(SERVER, SESSION, {
        subject: 'Sprint review',
        duration: 30,
      });

      const { url, init } = lastCall();
      expect(url).toBe('https://cloud.tixeo.com/meet/services/meetings');
      expect(headersOf(init)['X-XSRF-TOKEN']).toBe('xsrf-abc');
      expect(init.credentials).toBe('include');
      expect(JSON.parse(init.body as string)).toEqual({ subject: 'Sprint review', duration: 30 });
      expect(meeting.id).toBe('meeting-1');
      expect(meeting.url).toBe('https://cloud.tixeo.com/join/meeting-1');
    });

    it('throws forbidden when the server answers 403', async () => {
      fetchMock.mockResolvedValue(jsonResponse(403, { code: 1005 }));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('forbidden');
      expect(error.endpoint).toBe('/meetings');
    });

    it('throws not-found when the server answers 404', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404, {}));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('not-found');
    });

    it('throws server when the server answers 503', async () => {
      fetchMock.mockResolvedValue(jsonResponse(503, {}));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('server');
    });

    it('throws unexpected on an unhandled status', async () => {
      fetchMock.mockResolvedValue(jsonResponse(418, {}));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('unexpected');
      expect(error.status).toBe(418);
    });

    it('throws unexpected when a successful response has an unparseable body', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('not json')),
      } as unknown as Response);

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('unexpected');
    });

    it('throws unexpected when a successful JSON response is an array instead of an object', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, []));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('unexpected');
    });

    it('classifies a timeout while reading response.json() as network, not unexpected', async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementation((_url: string, init: FetchInit) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener('abort', () => reject(new Error('body read aborted')));
            }),
        } as unknown as Response),
      );

      const pending = createMeeting(SERVER, SESSION, {}).catch((cause: unknown) => cause);
      await vi.advanceTimersByTimeAsync(10_000);

      const timedOut = (await pending) as ApiError;
      expect(timedOut).toBeInstanceOf(ApiError);
      expect(timedOut.kind).toBe('network');
      expect(timedOut.detail).toBe('/meetings — no answer in 10s');
    });

    it('rejects with an ApiError rather than a bare Error when the server host is unusable', async () => {
      const error = (await createMeeting('   ', SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('unexpected');
      expect(error.endpoint).toBe('/meetings');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  // Shapes below are copied from live cloud.tixeo.com responses (2026-09-04).
  describe('TMMS error shapes', () => {
    it('reads the code and message out of the nested exception envelope', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(500, {
          exception: { code: 1000, message: 'TMMS Internal server error' },
        }),
      );

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('server');
      expect(error.detail).toBe('TMMS Internal server error');
    });

    it('treats a 403 carrying code 1069 as an expired session, not a permission problem', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(403, {
          exception: { code: 1069, message: 'Session expired - JWT verification failed' },
        }),
      );

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('unauthorized');
    });

    it('falls back to the TIXEO_ERROR_CODE header when the body is not parseable', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(403, undefined, {
          TIXEO_ERROR_CODE: '1069',
          TIXEO_JSON_ERR_CLASS_HEADER: 'SessionExpiredException',
        }),
      );

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('unauthorized');
      expect(error.detail).toBe('SessionExpiredException');
    });

    it('maps a 400 to invalid rather than unexpected', async () => {
      // The live shape: a PATCH carrying too little answers 400 with code 1004.
      // "Something unexpected went wrong. Try again." would be a lie — an
      // identical retry cannot succeed.
      fetchMock.mockResolvedValue(
        errorResponse(400, {
          exception: { code: 1004, message: 'Invalid parameter - attendeesEmails' },
        }),
      );

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('invalid');
      expect(error.code).toBe(1004);
    });

    it('still maps a plain 403 with no code to forbidden', async () => {
      fetchMock.mockResolvedValue(errorResponse(403, {}));

      const error = (await createMeeting(SERVER, SESSION, {}).catch(
        (cause: unknown) => cause,
      )) as ApiError;

      expect(error.kind).toBe('forbidden');
    });
  });

  describe('getMeeting', () => {
    it('reads a meeting by id', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { id: 'm-1', subject: 'Sync' }));

      const meeting = await getMeeting(SERVER, SESSION, 'm-1');

      const { url, init } = lastCall();
      expect(url).toBe('https://cloud.tixeo.com/meet/services/meetings/m-1');
      expect(init.method).toBe('GET');
      expect(meeting.subject).toBe('Sync');
    });

    it('rejects dot segments, slashes, and empty meeting ids across GET/PATCH/DELETE without calling fetch', async () => {
      for (const badId of ['', '.', '..', '../x', 'a/b?c', 'id\nline']) {
        const getErr = (await getMeeting(SERVER, SESSION, badId).catch((cause: unknown) => cause)) as ApiError;
        expect(getErr).toBeInstanceOf(ApiError);
        expect(getErr.kind).toBe('unexpected');

        const patchErr = (await updateMeeting(SERVER, SESSION, badId, { subject: 'X' }).catch((cause: unknown) => cause)) as ApiError;
        expect(patchErr).toBeInstanceOf(ApiError);
        expect(patchErr.kind).toBe('unexpected');

        const delErr = (await deleteMeeting(SERVER, SESSION, badId, { sendEmail: false }).catch((cause: unknown) => cause)) as ApiError;
        expect(delErr).toBeInstanceOf(ApiError);
        expect(delErr.kind).toBe('unexpected');
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('listMeetingsBetween', () => {
    it('sends the window URL-encoded and reads every page', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, { totalPages: 2, items: [{ id: 'a' }] }))
        .mockResolvedValueOnce(jsonResponse(200, { totalPages: 2, items: [{ id: 'b' }] }));

      const items = await listMeetingsBetween(SERVER, SESSION, '2026-12-18T00:00:00.000Z', '2026-12-18T10:01:00.000Z');

      expect(items.map((item) => item.id)).toEqual(['a', 'b']);
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        'https://cloud.tixeo.com/meet/services/meetings/actual?showNextRecurring=true&afterDate=2026-12-18T00%3A00%3A00.000Z&beforeDate=2026-12-18T10%3A01%3A00.000Z&page=1&perPage=100',
      );
      expect(fetchMock.mock.calls[1]?.[0]).toContain('&page=2&');
    });

    it('leaves the upper bound out when there is none', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { items: [] }));

      await listMeetingsBetween(SERVER, SESSION, '2026-12-18T00:00:00.000Z');

      expect(lastCall().url).not.toContain('beforeDate');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rejects with ApiError("unexpected") when items is not an array and tolerates null items', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: null, totalPages: null }));
      expect(await listMeetingsBetween(SERVER, SESSION, '2026-12-18T00:00:00.000Z')).toEqual([]);

      fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: 'not-an-array' }));
      const error = (await listMeetingsBetween(SERVER, SESSION, '2026-12-18T00:00:00.000Z').catch(
        (cause: unknown) => cause,
      )) as ApiError;
      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('unexpected');
    });
  });

  describe('updateMeeting', () => {
    it('PATCHes the full payload and returns the updated meeting', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { id: 'm-1', subject: 'Renamed' }));

      const meeting = await updateMeeting(SERVER, SESSION, 'm-1', { subject: 'Renamed' });

      const { url, init } = lastCall();
      expect(url).toBe('https://cloud.tixeo.com/meet/services/meetings/m-1');
      expect(init.method).toBe('PATCH');
      expect(JSON.parse(init.body ?? '{}')).toEqual({ subject: 'Renamed' });
      expect(meeting.subject).toBe('Renamed');
    });
  });

  describe('deleteMeeting', () => {
    it('succeeds on an empty body, which the JSON path would reject', async () => {
      fetchMock.mockResolvedValue(emptyResponse(204));

      await expect(
        deleteMeeting(SERVER, SESSION, 'm-1', { sendEmail: true }),
      ).resolves.toBeUndefined();
    });

    it('sends both flags as query parameters, not as a body', async () => {
      fetchMock.mockResolvedValue(emptyResponse());

      await deleteMeeting(SERVER, SESSION, 'm-1', {
        sendEmail: true,
        updateAllAfter: false,
      });

      const { url, init } = lastCall();
      // updateAllAfter=false must survive: it is a meaningful value, not an absence.
      expect(url).toBe(
        'https://cloud.tixeo.com/meet/services/meetings/m-1?sendEmail=true&updateAllAfter=false',
      );
      expect(init.method).toBe('DELETE');
      expect(init.body).toBeUndefined();
    });

    it('omits updateAllAfter when the caller did not state it', async () => {
      fetchMock.mockResolvedValue(emptyResponse());

      await deleteMeeting(SERVER, SESSION, 'm-1', { sendEmail: false });

      expect(lastCall().url).toBe(
        'https://cloud.tixeo.com/meet/services/meetings/m-1?sendEmail=false',
      );
    });

    it('still maps an error body, which it reads only on failure', async () => {
      fetchMock.mockResolvedValue(errorResponse(404, { code: 1000, message: 'no such meeting' }));

      const error = (await deleteMeeting(SERVER, SESSION, 'gone', {
        sendEmail: false,
      }).catch((cause: unknown) => cause)) as ApiError;

      expect(error.kind).toBe('not-found');
      expect(error.detail).toBe('no such meeting');
    });
  });
});

/**
 * R18. `request` and `requestVoid` were one path duplicated, and had already
 * drifted: the JSON one sent `Content-Type: application/json` on a bodiless
 * GET. These pin the folded path's two visible behaviours so the fold cannot
 * quietly change one of them back.
 */
describe('the request path', () => {
  it('describes a content type only when there is a body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { items: [] }));
    await getMeeting(SERVER, SESSION, 'm-1');
    expect(headersOf(lastCall().init)['Content-Type']).toBeUndefined();
    expect(headersOf(lastCall().init).Accept).toBe('application/json');
  });

  it('accepts an empty body where the operation has none to give', async () => {
    fetchMock.mockResolvedValue(emptyResponse());
    await expect(
      deleteMeeting(SERVER, SESSION, 'm-1', { sendEmail: true }),
    ).resolves.toBeUndefined();
  });

  it('reads the error code from the header when the body is unparseable', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.reject(new Error('no body')),
      headers: {
        get: (name: string) => (name.toUpperCase() === 'TIXEO_ERROR_CODE' ? '1069' : null),
      },
    } as unknown as Response);
    await expect(getMeeting(SERVER, SESSION, 'm-1')).rejects.toMatchObject({
      kind: 'unauthorized',
      code: 1069,
    });
  });
});
