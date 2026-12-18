import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/tixeo/client';

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
      remove: vi.fn(),
    },
  },
  cookies: {
    get: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  addServer,
  currentServer,
  isKnownServer,
  listServers,
  portalUrl,
  removeServer,
  webSession,
} from '../../src/tixeo/web-session';

const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.useRealTimers();
});

describe('web-session', () => {
  describe('currentServer', () => {
    it('falls back to cloud.tixeo.com when storage is empty or invalid', async () => {
      browserMock.storage.local.get.mockResolvedValueOnce({});
      await expect(currentServer()).resolves.toBe('cloud.tixeo.com');

      browserMock.storage.local.get.mockResolvedValueOnce({ server: 'bad host:8443' });
      await expect(currentServer()).resolves.toBe('cloud.tixeo.com');
    });

    it('returns the stored normalised host', async () => {
      browserMock.storage.local.get.mockResolvedValueOnce({ server: 'Tixeo.Corp.Example' });
      await expect(currentServer()).resolves.toBe('tixeo.corp.example');
    });
  });

  describe('server list', () => {
    it('reads the list, dropping invalid and repeated hosts, main one first', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['Cloud.Tixeo.com', 'bad host', 'test.tixeo.com', 'cloud.tixeo.com'] });
      await expect(listServers()).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
      await expect(currentServer()).resolves.toBe('cloud.tixeo.com');
    });

    it('takes over the single server stored before several accounts', async () => {
      browserMock.storage.local.get.mockResolvedValue({ server: 'test.tixeo.com' });
      await expect(listServers()).resolves.toEqual(['test.tixeo.com']);
    });

    it('prefers the list over the old key', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com'], server: 'old.example' });
      await expect(listServers()).resolves.toEqual(['cloud.tixeo.com']);
    });

    it('is cloud.tixeo.com when nothing is stored', async () => {
      browserMock.storage.local.get.mockResolvedValue({});
      await expect(listServers()).resolves.toEqual(['cloud.tixeo.com']);
    });

    it('adds at the end, once', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com'] });
      await expect(addServer('test.tixeo.com')).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com', 'test.tixeo.com'] });
      await expect(addServer('test.tixeo.com')).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
    });

    it('removes, falling back to cloud.tixeo.com when none is left', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com', 'test.tixeo.com'] });
      await expect(removeServer('cloud.tixeo.com')).resolves.toEqual(['test.tixeo.com']);
      browserMock.storage.local.get.mockResolvedValue({ servers: ['test.tixeo.com'] });
      await expect(removeServer('test.tixeo.com')).resolves.toEqual(['cloud.tixeo.com']);
    });

    it('removes a server however its address was written and ignores empty or invalid hosts', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com', 'test.tixeo.com'] });
      await expect(removeServer('https://Test.Tixeo.com/meet/')).resolves.toEqual(['cloud.tixeo.com']);
      await expect(removeServer('not a host')).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
      await expect(removeServer('')).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
      await expect(addServer('   ')).resolves.toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
    });

    it('knows only the servers the user added', async () => {
      browserMock.storage.local.get.mockResolvedValue({ servers: ['cloud.tixeo.com'] });
      await expect(isKnownServer('cloud.tixeo.com')).resolves.toBe(true);
      await expect(isKnownServer('evil.example')).resolves.toBe(false);
    });

    it('builds the portal HTTPS URL', () => {
      expect(portalUrl('cloud.tixeo.com')).toBe('https://cloud.tixeo.com/meet/');
    });

    it('serializes concurrent addServer and removeServer writes without losing servers', async () => {
      let stored: Record<string, unknown> = { servers: ['cloud.tixeo.com'] };
      const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
      browserMock.storage.local.get.mockImplementation(async () => {
        await tick();
        return structuredClone(stored);
      });
      browserMock.storage.local.set.mockImplementation(async (items: Record<string, unknown>) => {
        await tick();
        stored = { ...stored, ...structuredClone(items) };
      });
      browserMock.storage.local.remove.mockResolvedValue(undefined);

      await Promise.all([
        addServer('a.tixeo.example'),
        addServer('b.tixeo.example'),
        removeServer('a.tixeo.example'),
        addServer('c.tixeo.example'),
      ]);

      await expect(listServers()).resolves.toEqual(['cloud.tixeo.com', 'b.tixeo.example', 'c.tixeo.example']);
    });
  });

  describe('webSession', () => {
    it('returns the existing XSRF-TOKEN cookie without hitting the network', async () => {
      browserMock.cookies.get.mockResolvedValueOnce({ value: 'tok-123' });

      await expect(webSession('cloud.tixeo.com')).resolves.toEqual({ xsrf: 'tok-123' });
      expect(browserMock.cookies.get).toHaveBeenCalledWith({
        url: 'https://cloud.tixeo.com/meet/',
        name: 'XSRF-TOKEN',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fetches the portal once when the cookie is absent, refuses redirects, cancels body, and reads the fresh cookie', async () => {
      const cancel = vi.fn(async () => undefined);
      browserMock.cookies.get.mockResolvedValueOnce(null).mockResolvedValueOnce({ value: 'fresh-tok' });
      fetchMock.mockResolvedValueOnce({ ok: true, body: { cancel } });

      await expect(webSession('cloud.tixeo.com')).resolves.toEqual({ xsrf: 'fresh-tok' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://cloud.tixeo.com/meet/',
        expect.objectContaining({ credentials: 'include', redirect: 'error' }),
      );
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('returns null when the portal answers without setting a cookie', async () => {
      browserMock.cookies.get.mockResolvedValueOnce(null).mockResolvedValueOnce({ value: '' });
      fetchMock.mockResolvedValueOnce({ ok: true });

      await expect(webSession('cloud.tixeo.com')).resolves.toBeNull();
    });

    it('throws ApiError(network) when the portal fetch fails', async () => {
      browserMock.cookies.get.mockResolvedValueOnce(null);
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const error = (await webSession('cloud.tixeo.com').catch((cause: unknown) => cause)) as ApiError;
      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('network');
      expect(error.endpoint).toBe('/meet/');
      expect(error.detail).toContain('Failed to fetch');
    });

    it('throws ApiError(network) when the portal fetch times out', async () => {
      vi.useFakeTimers();
      browserMock.cookies.get.mockResolvedValueOnce(null);
      fetchMock.mockImplementation((_url: string, init: { signal?: AbortSignal }) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      });

      const pending = webSession('cloud.tixeo.com').catch((cause: unknown) => cause);
      await vi.advanceTimersByTimeAsync(10_000);

      const error = (await pending) as ApiError;
      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('network');
      expect(error.detail).toBe('/meet/ — no answer in 10s');
    });

    it('treats a cookies.get error as absent cookie and still probes the portal', async () => {
      browserMock.cookies.get.mockRejectedValueOnce(new Error('no permission')).mockResolvedValueOnce(null);
      fetchMock.mockResolvedValueOnce({ ok: true });

      await expect(webSession('cloud.tixeo.com')).resolves.toBeNull();
    });
  });
});
