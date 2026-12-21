import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ value: undefined as { id?: string; sendMessage?: unknown } | undefined }));

vi.mock('wxt/browser', () => ({
  browser: {
    get runtime() {
      return runtime.value;
    },
  },
}));

import { fr } from '../../src/shared/i18n';
import { send } from '../../src/shared/send';

const reloaded = {
  ok: false,
  reason: 'error',
  message: 'TixCal a été rechargé\u00a0: rechargez la page Proton Calendar.',
  reload: true,
};

describe('send', () => {
  beforeEach(() => {
    runtime.value = undefined;
  });

  it('says to reload the page when the script was orphaned (no runtime at all)', async () => {
    expect(await send({ type: 'accounts' }, 'fr')).toEqual(reloaded);
  });

  it('says the same when the runtime lost its id', async () => {
    runtime.value = { sendMessage: vi.fn() };
    expect(await send({ type: 'accounts' }, 'fr')).toEqual(reloaded);
  });

  it('says the same when Chrome reports an invalidated context', async () => {
    runtime.value = { id: 'x', sendMessage: vi.fn().mockRejectedValue(new Error('Extension context invalidated.')) };
    expect(await send({ type: 'accounts' }, 'fr')).toEqual(reloaded);
  });

  it('passes the answer through, and keeps the cause of other failures out of the message', async () => {
    runtime.value = { id: 'x', sendMessage: vi.fn().mockResolvedValue({ ok: true }) };
    expect(await send({ type: 'openSignIn' }, 'fr')).toEqual({ ok: true });
    runtime.value = { id: 'x', sendMessage: vi.fn().mockRejectedValue(new Error('boom')) };
    expect(await send({ type: 'accounts' }, 'fr')).toEqual({ ok: false, reason: 'error', message: fr.send.noAnswer, retryable: true });
  });

  it('tells the background the sender’s language', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true });
    runtime.value = { id: 'x', sendMessage };
    await send({ type: 'deleteMeeting', id: 'm1' }, 'en-US');
    expect(sendMessage).toHaveBeenCalledWith({ type: 'deleteMeeting', id: 'm1', lang: 'en-US' });
  });

  it('fails in the sender’s language', async () => {
    expect(await send({ type: 'accounts' }, 'en')).toEqual({
      ok: false,
      reason: 'error',
      message: 'TixCal was reloaded: reload the Proton Calendar page.',
      reload: true,
    });
  });

  it('rejects malformed or non-object replies as noAnswer', async () => {
    const malformed = [undefined, null, 'ok', 42, [], {}, { ok: 'yes' }, { ok: false }, { ok: false, message: 123 }];
    for (const value of malformed) {
      runtime.value = { id: 'x', sendMessage: vi.fn().mockResolvedValue(value) };
      expect(await send({ type: 'accounts' }, 'fr'), JSON.stringify(value)).toEqual({
        ok: false,
        reason: 'error',
        message: fr.send.noAnswer,
        retryable: true,
      });
    }
    const validFailure = { ok: false, reason: 'error', message: 'nope' };
    runtime.value = { id: 'x', sendMessage: vi.fn().mockResolvedValue(validFailure) };
    expect(await send({ type: 'accounts' }, 'fr')).toEqual(validFailure);
  });

  it('uses a page-appropriate reload message outside Proton (extension pages)', async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
    try {
      for (const protocol of ['chrome-extension:', 'moz-extension:']) {
        Object.defineProperty(globalThis, 'location', { value: { protocol }, configurable: true });
        runtime.value = undefined;
        expect(await send({ type: 'accounts' }, 'fr')).toEqual({
          ok: false,
          reason: 'error',
          message: fr.send.reloadedPage,
          reload: true,
        });
        runtime.value = { id: 'x', sendMessage: vi.fn().mockRejectedValue(new Error('Extension context invalidated.')) };
        expect(await send({ type: 'accounts' }, 'en')).toEqual({
          ok: false,
          reason: 'error',
          message: 'TixCal was reloaded: reload this page.',
          reload: true,
        });
      }
    } finally {
      if (previous === undefined) delete (globalThis as { location?: unknown }).location;
      else Object.defineProperty(globalThis, 'location', previous);
    }
  });
});
