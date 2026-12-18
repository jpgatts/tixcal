import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({
  session: undefined as
    | {
        get: ReturnType<typeof vi.fn>;
        set: ReturnType<typeof vi.fn>;
      }
    | undefined,
}));

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      get session() {
        return storageState.session;
      },
    },
  },
}));

describe('background/session-store', () => {
  beforeEach(() => {
    vi.resetModules();
    storageState.session = undefined;
  });

  it('falls back to in-worker memory when storage.session is absent', async () => {
    const { readSession, sessionBucket, updateSession, writeSession } = await import('../../src/background/session-store');
    expect(await readSession('missing')).toEqual({});
    await writeSession('signedIn', { 'cloud.tixeo.com': true });
    expect(await readSession('signedIn')).toEqual({ 'cloud.tixeo.com': true });

    await updateSession<Record<string, boolean>>('signedIn', (all) => ({ ...all, 'test.tixeo.com': false }));
    expect(await readSession('signedIn')).toEqual({ 'cloud.tixeo.com': true, 'test.tixeo.com': false });

    const bucket = sessionBucket<Record<string, string>>('seen');
    await bucket.set({ 'cloud.tixeo.com': 'hash' });
    expect(await bucket.get()).toEqual({ 'cloud.tixeo.com': 'hash' });
  });

  it('serializes concurrent updateSession writes on browser.storage.session and ignores malformed stored values', async () => {
    const map = new Map<string, unknown>([['bad', ['not-an-object']]]);
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    storageState.session = {
      get: vi.fn(async (key: string) => {
        await tick();
        return map.has(key) ? { [key]: structuredClone(map.get(key)) } : {};
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        await tick();
        for (const [k, v] of Object.entries(items)) map.set(k, structuredClone(v));
      }),
    };

    const { readSession, updateSession } = await import('../../src/background/session-store');
    expect(await readSession('bad')).toEqual({});

    await Promise.all([
      updateSession<Record<string, boolean>>('signedIn', (all) => ({ ...all, a: true })),
      updateSession<Record<string, boolean>>('signedIn', (all) => ({ ...all, b: false })),
      updateSession<Record<string, boolean>>('signedIn', (all) => ({ ...all, c: true })),
    ]);

    expect(await readSession('signedIn')).toEqual({ a: true, b: false, c: true });
  });
});
