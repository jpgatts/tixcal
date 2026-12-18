import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serverAskedKey } from '../../src/tixeo/granted-servers';

const mocks = vi.hoisted(() => ({
  session: {
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
  } as { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> } | undefined,
  permissionsRequest: vi.fn(),
  send: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    get storage() {
      return { session: mocks.session };
    },
    permissions: {
      request: (...args: unknown[]) => mocks.permissionsRequest(...args),
    },
  },
}));

vi.mock('../../src/shared/send', () => ({
  send: (...args: unknown[]) => mocks.send(...args),
}));

import { addServerFromPage } from '../../src/shared/server-access';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session = {
    get: vi.fn(async () => ({})),
    set: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
  };
  mocks.permissionsRequest.mockResolvedValue(true);
  mocks.send.mockResolvedValue({ ok: true, accounts: [] });
});

describe('addServerFromPage', () => {
  it('writes serverAsked to storage.session synchronously before permissions.request without awaiting', async () => {
    const order: string[] = [];
    let finishSet!: () => void;
    mocks.session?.set.mockImplementation(() => {
      order.push('session.set');
      return new Promise<void>((resolve) => {
        finishSet = resolve;
      });
    });
    mocks.permissionsRequest.mockImplementation(async () => {
      order.push('permissions.request');
      // Finish the storage write while the permission dialog is open.
      finishSet();
      return true;
    });
    mocks.send.mockImplementation(async () => {
      order.push('send.addServer');
      return { ok: true, accounts: [] };
    });

    const result = await addServerFromPage('corp.tixeo.example', 'fr', ['cloud.tixeo.com']);
    expect(result).toEqual({ ok: true, accounts: [] });
    expect(order).toEqual(['session.set', 'permissions.request', 'send.addServer']);
    expect(mocks.session?.set).toHaveBeenCalledWith({
      [serverAskedKey('corp.tixeo.example')]: expect.objectContaining({ lang: 'fr' }),
    });
  });

  it('clears serverAsked when the user denies permission or the request throws', async () => {
    mocks.permissionsRequest.mockResolvedValueOnce(false);
    const denied = await addServerFromPage('denied.tixeo.example', 'fr', ['cloud.tixeo.com']);
    expect(denied.ok).toBe(false);
    expect(mocks.session?.remove).toHaveBeenCalledWith(serverAskedKey('denied.tixeo.example'));
    expect(mocks.send).not.toHaveBeenCalled();

    mocks.session?.remove.mockClear();
    mocks.permissionsRequest.mockRejectedValueOnce(new Error('gesture expired'));
    const failed = await addServerFromPage('failed.tixeo.example', 'fr', ['cloud.tixeo.com']);
    expect(failed.ok).toBe(false);
    expect(mocks.session?.remove).toHaveBeenCalledWith(serverAskedKey('failed.tixeo.example'));
  });

  it('falls back to serverAsked message and cancels on denial when storage.session is unavailable', async () => {
    mocks.session = undefined;
    mocks.permissionsRequest.mockResolvedValueOnce(false);

    const denied = await addServerFromPage('nosession.tixeo.example', 'fr', ['cloud.tixeo.com']);
    expect(denied.ok).toBe(false);
    expect(mocks.send).toHaveBeenNthCalledWith(1, { type: 'serverAsked', server: 'nosession.tixeo.example' }, 'fr');
    expect(mocks.send).toHaveBeenNthCalledWith(
      2,
      { type: 'serverAsked', server: 'nosession.tixeo.example', cancel: true },
      'fr',
    );
  });
});
