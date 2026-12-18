import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in store.data ? { [key]: store.data[key] } : {})),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store.data, structuredClone(items));
        }),
      },
    },
  },
}));

import { chosenOptions, forgetServerOptions, saveChosenOptions } from '../../src/tixeo/meeting-settings';

beforeEach(() => {
  store.data = {};
});

describe('meeting-settings', () => {
  it('is undefined for a profile never chosen for', async () => {
    await expect(chosenOptions('cloud.tixeo.com', 'p1')).resolves.toBeUndefined();
  });

  it('keeps each server’s and each profile’s choice apart, without unknown names or repeats', async () => {
    await saveChosenOptions('cloud.tixeo.com', 'p1', ['web', 'pinCode', 'web', 'bogus']);
    await saveChosenOptions('cloud.tixeo.com', 'p2', []);
    await saveChosenOptions('test.tixeo.com', 'p1', ['sip']);
    await expect(chosenOptions('cloud.tixeo.com', 'p1')).resolves.toEqual(['web', 'pinCode']);
    await expect(chosenOptions('cloud.tixeo.com', 'p2')).resolves.toEqual([]);
    await expect(chosenOptions('test.tixeo.com', 'p1')).resolves.toEqual(['sip']);
  });

  it('forgets a removed server', async () => {
    await saveChosenOptions('test.tixeo.com', 'p1', ['sip']);
    await forgetServerOptions('test.tixeo.com');
    await expect(chosenOptions('test.tixeo.com', 'p1')).resolves.toBeUndefined();
  });

  it('serializes concurrent saveChosenOptions and forgetServerOptions calls without losing updates', async () => {
    const { browser } = await import('wxt/browser');
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const getMock = vi.mocked(browser.storage.local.get);
    const setMock = vi.mocked(browser.storage.local.set);
    const origGet = getMock.getMockImplementation();
    const origSet = setMock.getMockImplementation();
    getMock.mockImplementation(async (key: unknown) => {
      await tick();
      const k = String(key);
      return k in store.data ? { [k]: structuredClone(store.data[k]) } : {};
    });
    setMock.mockImplementation(async (items: Record<string, unknown>) => {
      await tick();
      Object.assign(store.data, structuredClone(items));
    });
    try {
      await Promise.all([
        saveChosenOptions('cloud.tixeo.com', 'p1', ['web']),
        saveChosenOptions('cloud.tixeo.com', 'p2', ['pinCode']),
        saveChosenOptions('test.tixeo.com', 'p1', ['sip']),
        forgetServerOptions('test.tixeo.com'),
      ]);
      await expect(chosenOptions('cloud.tixeo.com', 'p1')).resolves.toEqual(['web']);
      await expect(chosenOptions('cloud.tixeo.com', 'p2')).resolves.toEqual(['pinCode']);
      await expect(chosenOptions('test.tixeo.com', 'p1')).resolves.toBeUndefined();
    } finally {
      if (origGet) getMock.mockImplementation(origGet);
      if (origSet) setMock.mockImplementation(origSet);
    }
  });
});
