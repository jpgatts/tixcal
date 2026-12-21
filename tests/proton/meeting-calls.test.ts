// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  showToast: vi.fn(),
  askSignIn: vi.fn(),
}));

vi.mock('@/src/shared/send', () => ({ send: mocks.send }));
vi.mock('@/src/proton/toast', () => ({ showToast: mocks.showToast }));
vi.mock('@/src/proton/content/sign-in', () => ({ askSignIn: mocks.askSignIn }));

import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { clearAllMismatched, isMismatched, runDelete, runUpdate, showOrphanToast } from '../../src/proton/content/meeting-calls';
import type { MeetingDraft } from '../../src/shared/messages';

const ID = '0123456789abcdef0123456789abcdef';
const draft: MeetingDraft = {
  subject: 'Point équipe',
  startDate: '2026-12-15T09:00:00.000Z',
  durationMinutes: 30,
  timeZone: 'Europe/Paris',
  attendeesEmails: ['alice@example.com'],
};

beforeEach(() => {
  bindLifecycle(null);
  clearAllMismatched();
  document.documentElement.lang = 'fr';
  mocks.send.mockReset();
  mocks.showToast.mockReset();
  mocks.askSignIn.mockReset();
});

afterEach(() => {
  bindLifecycle(null);
});

describe('meeting-calls', () => {
  it('shows a short success toast on every successful update, naming what changed', async () => {
    mocks.send.mockResolvedValueOnce({ ok: true });
    runUpdate(ID, draft, undefined, draft.startDate, ['time', 'subject']);
    await vi.waitFor(() => {
      expect(mocks.showToast).toHaveBeenCalledWith(
        'success',
        'Réunion Tixeo mise à jour\nMis à jour\u00a0: horaire et titre.',
      );
    });

    document.documentElement.lang = 'en';
    mocks.send.mockResolvedValueOnce({ ok: true });
    runUpdate(ID, draft, undefined, draft.startDate, ['time', 'attendees']);
    await vi.waitFor(() => {
      expect(mocks.showToast).toHaveBeenLastCalledWith('success', 'Tixeo meeting updated\nTime and attendees updated.');
    });
  });

  it('offers Retry only on retryable errors and Reload on extension reload', async () => {
    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Serveur injoignable', retryable: true });
    runUpdate(ID, draft, undefined, draft.startDate, ['time']);
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions).toHaveLength(1);
      expect(call?.[2]?.actions?.[0]?.label).toBe('Réessayer');
    });

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Créée par quelqu’un d’autre' });
    runUpdate(ID, draft, undefined, draft.startDate, ['time']);
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions).toBeUndefined();
    });

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Rechargée', reload: true });
    runDelete(ID, 'abandoned', false);
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions?.[0]?.label).toBe('Recharger');
    });
  });

  it('offers Retry on transient manual orphan deletion failures and omits it on permanent errors', async () => {
    showOrphanToast('Éditeur fermé', 'https://cloud.tixeo.com/meet/meeting/join?umi=1', ID);
    const deleteAction = mocks.showToast.mock.calls[0]?.[2]?.actions?.[1];
    expect(deleteAction).toBeDefined();

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Réseau', retryable: true });
    deleteAction?.run();
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions?.[0]?.label).toBe('Réessayer');
    });

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Déjà commencée' });
    deleteAction?.run();
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions).toBeUndefined();
    });
  });

  it('tracks mismatched meeting IDs so reopening the event offers replacement', async () => {
    mocks.send.mockResolvedValueOnce({
      ok: true,
      skipped: true,
      reason: 'mismatch',
      notice: 'Réunion Tixeo non mise à jour\nDésynchronisée.',
    });
    runUpdate(ID, draft, undefined, draft.startDate, ['time']);
    await vi.waitFor(() => {
      expect(isMismatched(ID)).toBe(true);
    });
    mocks.send.mockResolvedValueOnce({ ok: true });
    runUpdate(ID, draft, undefined, draft.startDate, ['time']);
    await vi.waitFor(() => {
      expect(isMismatched(ID)).toBe(false);
    });
  });
});
