import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CookieLike,
  cookieReachesServer,
  isDefaultCookieStore,
  memoryInWorker,
  type SeenSessions,
  sessionFingerprint,
  sha256,
  watchSession,
} from '../../src/tixeo/session-watch';

const xsrf = (value: string, domain = 'cloud.tixeo.com'): CookieLike => ({ name: 'XSRF-TOKEN', value, domain });
const session = (value: string, domain = 'cloud.tixeo.com'): CookieLike => ({ name: 'SESSION', value, domain });

describe('cookieReachesServer', () => {
  it('matches the host and its parent domains', () => {
    expect(cookieReachesServer('cloud.tixeo.com', 'cloud.tixeo.com')).toBe(true);
    expect(cookieReachesServer('.tixeo.com', 'cloud.tixeo.com')).toBe(true);
    expect(cookieReachesServer('Cloud.Tixeo.com', 'cloud.tixeo.com')).toBe(true);
  });

  it('does not match another host or a lookalike', () => {
    expect(cookieReachesServer('test.tixeo.com', 'cloud.tixeo.com')).toBe(false);
    expect(cookieReachesServer('calendar.proton.me', 'cloud.tixeo.com')).toBe(false);
    expect(cookieReachesServer('eviltixeo.com', 'tixeo.com')).toBe(false);
    expect(cookieReachesServer('', 'cloud.tixeo.com')).toBe(false);
  });

  it('requires an exact host match when hostOnly is true', () => {
    expect(cookieReachesServer('cloud.tixeo.com', 'cloud.tixeo.com', true)).toBe(true);
    expect(cookieReachesServer('tixeo.com', 'cloud.tixeo.com', true)).toBe(false);
    expect(cookieReachesServer('.tixeo.com', 'cloud.tixeo.com', true)).toBe(false);
  });
});

describe('isDefaultCookieStore', () => {
  it('accepts default stores and rejects incognito, private and container stores', () => {
    expect(isDefaultCookieStore(undefined)).toBe(true);
    expect(isDefaultCookieStore('0')).toBe(true);
    expect(isDefaultCookieStore('firefox-default')).toBe(true);
    expect(isDefaultCookieStore('1')).toBe(false);
    expect(isDefaultCookieStore('firefox-private')).toBe(false);
    expect(isDefaultCookieStore('firefox-container-1')).toBe(false);
  });
});

describe('sessionFingerprint', () => {
  it('leaves out XSRF-TOKEN and other servers’ cookies, in a stable order', () => {
    const cookies = [
      { name: 'B', value: '2', domain: 'cloud.tixeo.com' },
      xsrf('x'),
      { name: 'A', value: '1', domain: '.tixeo.com' },
      session('other', 'test.tixeo.com'),
    ];
    expect(sessionFingerprint(cookies, 'cloud.tixeo.com')).toBe('A=1; B=2');
  });

  it('is empty when only XSRF-TOKEN is there (nobody signed in)', () => {
    expect(sessionFingerprint([xsrf('x')], 'cloud.tixeo.com')).toBe('');
  });

  it('excludes insecure cookies, non-default stores, and hostOnly parent-domain cookies', () => {
    const cookies: CookieLike[] = [
      { name: 'OK', value: '1', domain: 'cloud.tixeo.com', secure: true, hostOnly: true, storeId: '0' },
      { name: 'INSECURE', value: '2', domain: 'cloud.tixeo.com', secure: false, storeId: '0' },
      { name: 'INCOGNITO', value: '3', domain: 'cloud.tixeo.com', secure: true, storeId: '1' },
      { name: 'CONTAINER', value: '4', domain: 'cloud.tixeo.com', secure: true, storeId: 'firefox-container-2' },
      { name: 'PARENT_HOSTONLY', value: '5', domain: 'tixeo.com', secure: true, hostOnly: true, storeId: '0' },
    ];
    expect(sessionFingerprint(cookies, 'cloud.tixeo.com')).toBe('OK=1');
  });
});

describe('watchSession', () => {
  let cookies: CookieLike[];
  let onSessionChange: ReturnType<typeof vi.fn<(server: string) => Promise<void>>>;

  const watcher = () =>
    watchSession({
      servers: async () => ['cloud.tixeo.com', 'test.tixeo.com'],
      readCookies: async (server) => cookies.filter((cookie) => cookieReachesServer(cookie.domain, server)),
      onSessionChange,
      memory: memoryInWorker(),
      debounceMs: 100,
      // Immediate, so the fake timers see the whole check.
      hash: async (text) => text,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    cookies = [xsrf('x')];
    onSessionChange = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('checks once after a sign-in’s burst of changes', async () => {
    const watch = watcher();
    await watch.remember('cloud.tixeo.com');
    cookies = [xsrf('x'), session('s1'), { name: 'REMEMBER', value: 'r', domain: 'cloud.tixeo.com' }];
    watch.onCookieChanged(cookies[1] as CookieLike);
    watch.onCookieChanged(cookies[2] as CookieLike);
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
  });

  it('does not check again when the session is the one already seen', async () => {
    const watch = watcher();
    cookies = [xsrf('x'), session('s1')];
    await watch.remember('cloud.tixeo.com');
    // The server sets the same cookie again (a sliding expiry, say).
    watch.onCookieChanged(session('s1'));
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).not.toHaveBeenCalled();
  });

  it('notices a sign-out', async () => {
    const watch = watcher();
    cookies = [xsrf('x'), session('s1')];
    await watch.remember('cloud.tixeo.com');
    cookies = [xsrf('x')];
    watch.onCookieChanged(session('s1'));
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
  });

  it('keeps every server remembered at the same time', async () => {
    let stored: SeenSessions = {};
    const slow = () => new Promise((resolve) => setTimeout(resolve, 10));
    const watch = watchSession({
      servers: async () => ['cloud.tixeo.com', 'test.tixeo.com'],
      readCookies: async () => [],
      onSessionChange,
      memory: {
        get: async () => {
          await slow();
          return stored;
        },
        set: async (next) => {
          await slow();
          stored = next;
        },
      },
      hash: async (text) => text,
    });
    const both = Promise.all([watch.remember('cloud.tixeo.com'), watch.remember('test.tixeo.com')]);
    await vi.advanceTimersByTimeAsync(100);
    await both;
    expect(Object.keys(stored).sort()).toEqual(['cloud.tixeo.com', 'test.tixeo.com']);
    const gone = watch.forget('cloud.tixeo.com');
    await vi.advanceTimersByTimeAsync(100);
    await gone;
    expect(Object.keys(stored)).toEqual(['test.tixeo.com']);
  });

  it('ignores XSRF-TOKEN and other sites’ cookies', async () => {
    const watch = watcher();
    await watch.remember('cloud.tixeo.com');
    cookies = [xsrf('y')];
    watch.onCookieChanged(xsrf('y'));
    watch.onCookieChanged({ name: 'AUTH', value: 'p', domain: 'calendar.proton.me' });
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).not.toHaveBeenCalled();
  });

  it('checks the server whose session changed, and only that one', async () => {
    const watch = watcher();
    await watch.remember('cloud.tixeo.com');
    await watch.remember('test.tixeo.com');
    cookies = [xsrf('x'), session('t1', 'test.tixeo.com')];
    watch.onCookieChanged(session('t1', 'test.tixeo.com'));
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenCalledWith('test.tixeo.com');
  });

  it('ignores a server the user did not add', async () => {
    const watch = watcher();
    cookies = [session('e1', 'other.tixeo.example')];
    watch.onCookieChanged(session('e1', 'other.tixeo.example'));
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).not.toHaveBeenCalled();
  });

  it('checks on the first change when nothing was remembered (worker restarted by the change)', async () => {
    const watch = watcher();
    cookies = [xsrf('x'), session('s1')];
    watch.onCookieChanged(session('s1'));
    await vi.advanceTimersByTimeAsync(150);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
  });

  it('ignores non-default storeId, insecure cookies, and hostOnly parent cookies on onCookieChanged', async () => {
    const servers = vi.fn(async () => ['cloud.tixeo.com']);
    const watch = watchSession({
      servers,
      readCookies: async () => cookies,
      onSessionChange,
      memory: memoryInWorker(),
      debounceMs: 100,
      hash: async (text) => text,
    });
    cookies = [xsrf('x'), session('s1')];
    watch.onCookieChanged({ name: 'SESSION', value: 's1', domain: 'cloud.tixeo.com', storeId: '1', secure: true });
    watch.onCookieChanged({ name: 'SESSION', value: 's1', domain: 'cloud.tixeo.com', storeId: 'firefox-container-1', secure: true });
    watch.onCookieChanged({ name: 'SESSION', value: 's1', domain: 'cloud.tixeo.com', secure: false, storeId: '0' });
    await vi.advanceTimersByTimeAsync(150);
    expect(servers).not.toHaveBeenCalled();
    expect(onSessionChange).not.toHaveBeenCalled();
  });

  it('caches the server list to drop unrelated cookies immediately, and refreshes after invalidateServers()', async () => {
    let serverList = ['cloud.tixeo.com'];
    const servers = vi.fn(async () => serverList);
    const watch = watchSession({
      servers,
      readCookies: async (server) => cookies.filter((cookie) => cookieReachesServer(cookie.domain, server, cookie.hostOnly === true)),
      onSessionChange,
      memory: memoryInWorker(),
      debounceMs: 100,
      hash: async (text) => text,
    });
    // First settle populates the server cache.
    watch.onCookieChanged(session('s1'));
    await vi.advanceTimersByTimeAsync(150);
    expect(servers).toHaveBeenCalledTimes(1);

    // Unrelated site cookies no longer hit deps.servers() or trigger settle.
    watch.onCookieChanged({ name: 'SID', value: 'x', domain: 'unrelated.example', secure: true, storeId: '0' });
    await vi.advanceTimersByTimeAsync(150);
    expect(servers).toHaveBeenCalledTimes(1);

    // Adding a server and invalidating makes the watcher pick it up.
    serverList = ['cloud.tixeo.com', 'new.tixeo.example'];
    watch.invalidateServers();
    cookies = [xsrf('x'), session('n1', 'new.tixeo.example')];
    watch.onCookieChanged(session('n1', 'new.tixeo.example'));
    await vi.advanceTimersByTimeAsync(150);
    expect(servers).toHaveBeenCalledTimes(2);
    expect(onSessionChange).toHaveBeenLastCalledWith('new.tixeo.example');
  });

  it('does not drop cookie changes arriving while settle() awaits deps.servers()', async () => {
    let releaseServers!: (list: string[]) => void;
    const servers = vi
      .fn<() => Promise<string[]>>()
      .mockImplementationOnce(
        () =>
          new Promise<string[]>((resolve) => {
            releaseServers = resolve;
          }),
      )
      .mockResolvedValue(['cloud.tixeo.com', 'test.tixeo.com']);

    const watch = watchSession({
      servers,
      readCookies: async (server) => cookies.filter((cookie) => cookieReachesServer(cookie.domain, server)),
      onSessionChange,
      memory: memoryInWorker(),
      debounceMs: 100,
      hash: async (text) => text,
    });

    cookies = [xsrf('x'), session('c1', 'cloud.tixeo.com')];
    watch.onCookieChanged(session('c1', 'cloud.tixeo.com'));
    await vi.advanceTimersByTimeAsync(100);
    // While settle() is suspended awaiting deps.servers(), a cookie changes on test.tixeo.com.
    cookies = [xsrf('x'), session('c1', 'cloud.tixeo.com'), session('t1', 'test.tixeo.com')];
    watch.onCookieChanged(session('t1', 'test.tixeo.com'));
    releaseServers(['cloud.tixeo.com', 'test.tixeo.com']);
    await vi.advanceTimersByTimeAsync(150);

    expect(onSessionChange).toHaveBeenCalledWith('cloud.tixeo.com');
    expect(onSessionChange).toHaveBeenCalledWith('test.tixeo.com');
  });

  it('reads cookies inside the lock in remember() so a stale remember cannot overwrite a newer one', async () => {
    let stored: SeenSessions = {};
    let releaseFirstGet!: (val: SeenSessions) => void;
    let firstGet = true;
    let currentCookie = 'old';
    const watch = watchSession({
      servers: async () => ['cloud.tixeo.com'],
      readCookies: async () => [session(currentCookie)],
      onSessionChange,
      memory: {
        get: async () => {
          if (firstGet) {
            firstGet = false;
            return new Promise<SeenSessions>((resolve) => {
              releaseFirstGet = resolve;
            });
          }
          return stored;
        },
        set: async (next) => {
          stored = next;
        },
      },
      hash: async (text) => text,
    });

    const r1 = watch.remember('cloud.tixeo.com');
    const r2 = watch.remember('cloud.tixeo.com');
    // Let r1 enter the serial lock and pause at memory.get().
    await Promise.resolve();
    // Session changes while r1 is waiting to read storage; r2 runs strictly after r1
    // and reads the latest cookies inside the lock.
    currentCookie = 'new';
    releaseFirstGet({});
    await Promise.all([r1, r2]);
    expect(stored['cloud.tixeo.com']).toBe('SESSION=new');
  });
});

describe('sha256', () => {
  it('hashes, so the cookies’ values are not kept', async () => {
    expect(await sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256('SESSION=s1')).not.toContain('s1');
  });
});
