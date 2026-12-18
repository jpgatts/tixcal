// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readEventZones: vi.fn(),
  readFrequencyModel: vi.fn(),
  send: vi.fn(() => Promise.resolve({ ok: true })),
}));

vi.mock('@/src/proton/frequency-reader', () => ({
  readEventZones: mocks.readEventZones,
  readFrequencyModel: mocks.readFrequencyModel,
}));
vi.mock('@/src/shared/send', () => ({ send: mocks.send }));
vi.mock('@/src/proton/content/page', () => ({ lang: () => 'fr' }));

import { resetChecks, runChecks } from '../../src/proton/content/checks';
import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { SETTLE_MS } from '../../src/proton/probes';

beforeEach(() => {
  bindLifecycle(null);
  resetChecks();
  document.body.innerHTML = readFileSync(
    resolve(import.meta.dirname, '../fixtures/proton-edit-editor-2026-12-10.html'),
    'utf8',
  );
  mocks.readEventZones.mockReset().mockReturnValue({ start: 'Europe/Paris', end: 'Europe/Paris' });
  mocks.readFrequencyModel.mockReset().mockReturnValue({ type: 'ONCE' });
  mocks.send.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  resetChecks();
  bindLifecycle(null);
  document.body.innerHTML = '';
});

describe('runChecks', () => {
  it('stops calling readEventZones and readFrequencyModel once the editor state probe is done', () => {
    runChecks(1_000);
    expect(mocks.readEventZones).toHaveBeenCalledTimes(1);
    expect(mocks.readFrequencyModel).toHaveBeenCalledTimes(1);

    // Subsequent DOM mutation frames must skip reading React state for the same editor.
    runChecks(1_100);
    runChecks(1_200);
    runChecks(2_000);
    expect(mocks.readEventZones).toHaveBeenCalledTimes(1);
    expect(mocks.readFrequencyModel).toHaveBeenCalledTimes(1);
  });

  it('ignores calls and pending settle timers once the lifecycle is invalidated', () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      bindLifecycle(controller.signal);
      mocks.readEventZones.mockReturnValue(null);
      runChecks(1_000);
      expect(mocks.readEventZones).toHaveBeenCalledTimes(1);

      controller.abort();
      vi.advanceTimersByTime(SETTLE_MS + 100);
      runChecks(2_000);
      expect(mocks.readEventZones).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
