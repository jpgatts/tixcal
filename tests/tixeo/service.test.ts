import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { untilFromLocalDate } from '../../src/calendar/rrule';
import type { MeetingDraft } from '../../src/shared/messages';
import { ApiError } from '../../src/tixeo/client';

const mocks = vi.hoisted(() => ({
  currentServer: vi.fn<() => Promise<string>>(),
  listServers: vi.fn<() => Promise<string[]>>(),
  addServer: vi.fn<(server: string) => Promise<string[]>>(),
  removeServer: vi.fn<(server: string) => Promise<string[]>>(),
  portalUrl: vi.fn<(server: string) => string>(),
  webSession: vi.fn<(server: string) => Promise<{ xsrf: string } | null>>(),
  getMe: vi.fn(),
  getPublicSettings: vi.fn(),
  listProfiles: vi.fn(),
  createMeeting: vi.fn(),
  getMeeting: vi.fn(),
  listOccurrences: vi.fn(),
  listMeetingsBetween: vi.fn(),
  updateMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
  refreshWebSession: vi.fn(),
  rememberWebSession: vi.fn(),
}));

vi.mock('../../src/tixeo/web-session', () => ({
  currentServer: mocks.currentServer,
  listServers: mocks.listServers,
  addServer: mocks.addServer,
  removeServer: mocks.removeServer,
  portalUrl: mocks.portalUrl,
  webSession: mocks.webSession,
}));

const settings = vi.hoisted(() => ({
  chosenOptions: vi.fn<(server: string, profileId: string) => Promise<string[] | undefined>>(),
  saveChosenOptions: vi.fn(),
  forgetServerOptions: vi.fn(),
}));

vi.mock('../../src/tixeo/meeting-settings', () => settings);

vi.mock('../../src/tixeo/client', async () => {
  const actual = await vi.importActual<typeof import('../../src/tixeo/client')>('../../src/tixeo/client');
  return {
    ...actual,
    getMe: mocks.getMe,
    getPublicSettings: mocks.getPublicSettings,
    listProfiles: mocks.listProfiles,
    createMeeting: mocks.createMeeting,
    getMeeting: mocks.getMeeting,
    listOccurrences: mocks.listOccurrences,
    listMeetingsBetween: mocks.listMeetingsBetween,
    updateMeeting: mocks.updateMeeting,
    deleteMeeting: mocks.deleteMeeting,
    refreshWebSession: mocks.refreshWebSession,
    rememberWebSession: mocks.rememberWebSession,
  };
});

import { en, fr } from '../../src/shared/i18n';
import {
  accounts,
  addAccount,
  createFromDraft,
  deleteById,
  deleteForDeletedEvent,
  removeAccount,
  status,
  updateFromDraft,
} from '../../src/tixeo/service';

const UPDATE_NOTICES = fr.update;
const EVENT_DELETED_NOTICES = fr.eventDeleted;

const draft: MeetingDraft = {
  subject: 'Point hebdo',
  startDate: '2026-12-11T09:00:00.000Z',
  durationMinutes: 30,
  timeZone: 'Europe/Paris',
  attendeesEmails: ['bob@example.com'],
};

beforeEach(() => {
  vi.clearAllMocks();
  // Before `draft`, so its meeting is not over.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-10T12:00:00.000Z') });
  mocks.currentServer.mockResolvedValue('cloud.tixeo.com');
  mocks.listServers.mockResolvedValue(['cloud.tixeo.com']);
  mocks.addServer.mockImplementation(async (server) => ['cloud.tixeo.com', server]);
  mocks.portalUrl.mockImplementation((server) => `https://${server}/meet/`);
  mocks.webSession.mockResolvedValue({ xsrf: 'xsrf-1' });
  mocks.getPublicSettings.mockResolvedValue({ applicationVersion: '18.2.1' });
  settings.chosenOptions.mockResolvedValue(undefined);
  // Tests that need profiles set them; the others see an account without any.
  mocks.listProfiles.mockResolvedValue({ profiles: [] });
  mocks.listMeetingsBetween.mockResolvedValue([]);
  // Calls without a `lang` answer in the worker's language: French here.
  vi.stubGlobal('navigator', { language: 'fr-FR' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('service', () => {
  describe('accounts', () => {
    it('rejects an invalid host without saving it', async () => {
      const answer = await addAccount('bad host:8443');
      expect(answer.ok).toBe(false);
      expect(mocks.addServer).not.toHaveBeenCalled();
    });

    it('normalises and adds a valid host, then checks every account', async () => {
      mocks.listServers.mockResolvedValue(['cloud.tixeo.com', 'tixeo.corp.example']);
      mocks.getMe.mockImplementation(async (server: string) =>
        server === 'tixeo.corp.example'
          ? { email: 'alice@corp.example', firstName: 'Alice', lastName: 'Martin' }
          : { email: 'alice@example.com' },
      );

      const answer = await addAccount('https://Tixeo.Corp.Example/meet/');
      expect(mocks.addServer).toHaveBeenCalledWith('tixeo.corp.example');
      expect(answer).toEqual({
        ok: true,
        accounts: [
          { signedIn: true, server: 'cloud.tixeo.com', version: '18.2.1', username: 'alice@example.com' },
          {
            signedIn: true,
            server: 'tixeo.corp.example',
            version: '18.2.1',
            username: 'alice@corp.example',
            fullName: 'Alice Martin',
          },
        ],
      });
    });

    it('lists a server that cannot be reached as signed out, with why', async () => {
      mocks.listServers.mockResolvedValue(['cloud.tixeo.com', 'test.tixeo.com']);
      mocks.webSession.mockImplementation(async (server: string) => {
        if (server === 'test.tixeo.com') throw new ApiError({ kind: 'network', endpoint: '/meet/' });
        return { xsrf: 'x' };
      });
      mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });

      const answer = await accounts('en');
      expect(answer.accounts[0]).toMatchObject({ signedIn: true, server: 'cloud.tixeo.com' });
      expect(answer.accounts[1]).toMatchObject({ signedIn: false, server: 'test.tixeo.com', error: expect.stringContaining(en.service.network) });
    });

    it('refuses to add a server older than 18.2, and one that is not Tixeo', async () => {
      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: '17.1.11' });
      expect(await addAccount('old.tixeo.example', 'fr')).toMatchObject({
        ok: false,
        message: fr.service.tooOld('old.tixeo.example', '17.1.11', '18.2'),
      });
      mocks.getPublicSettings.mockRejectedValueOnce(
        new ApiError({ kind: 'not-found', status: 404, endpoint: '/settings/WEB/public' }),
      );
      expect(await addAccount('www.example.com', 'fr')).toMatchObject({ ok: false, message: fr.service.noApi });
      expect(mocks.addServer).not.toHaveBeenCalled();
    });

    it('refuses to add a non-Tixeo server that answers 200 with no parseable applicationVersion', async () => {
      mocks.getPublicSettings.mockResolvedValueOnce({});
      expect(await addAccount('empty-json.example', 'fr')).toMatchObject({ ok: false, message: fr.service.noApi });

      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: '' });
      expect(await addAccount('blank-version.example', 'fr')).toMatchObject({ ok: false, message: fr.service.noApi });

      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: 'dev' });
      expect(await addAccount('unreadable-version.example', 'fr')).toMatchObject({ ok: false, message: fr.service.noApi });

      expect(mocks.addServer).not.toHaveBeenCalled();
    });

    it('blocks the calls to a server found too old, and still lists it', async () => {
      mocks.listServers.mockResolvedValue(['legacy.tixeo.example']);
      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: '18.1.4' });
      const listed = await accounts('fr');
      expect(listed.accounts[0]).toMatchObject({ signedIn: false, server: 'legacy.tixeo.example', version: '18.1.4' });
      expect(await createFromDraft(draft, 'fr', 'legacy.tixeo.example')).toMatchObject({
        ok: false,
        message: fr.service.tooOld('legacy.tixeo.example', '18.1.4', '18.2'),
      });
      expect(mocks.createMeeting).not.toHaveBeenCalled();
      // Read once, then remembered.
      expect(mocks.getPublicSettings).toHaveBeenCalledTimes(1);
    });

    it('does not block a call when the version cannot be read', async () => {
      mocks.getPublicSettings.mockRejectedValueOnce(new ApiError({ kind: 'network', endpoint: '/settings/WEB/public' }));
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      expect(await status('fr', 'flaky.tixeo.example')).toMatchObject({ ok: true, status: { signedIn: true } });
    });

    it('omits version when applicationVersion is empty, bypasses cache in strict addAccount, clears cache on removeAccount, and coalesces concurrent version fetches', async () => {
      // 1. Server answers 200 {} on non-strict status: version must NOT be emitted as "".
      mocks.getPublicSettings.mockResolvedValueOnce({});
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      const blank = await status('fr', 'noversion.tixeo.example');
      expect(blank).toEqual({
        ok: true,
        status: { signedIn: true, server: 'noversion.tixeo.example', username: 'alice@example.com' },
      });
      expect(blank.ok && 'version' in blank.status).toBe(false);

      // 2. Strict addAccount bypasses the cached '' and queries live.
      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: '18.2.2' });
      mocks.listServers.mockResolvedValueOnce(['noversion.tixeo.example']);
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      const added = await addAccount('noversion.tixeo.example', 'fr');
      expect(added).toEqual({
        ok: true,
        accounts: [{ signedIn: true, server: 'noversion.tixeo.example', version: '18.2.2', username: 'alice@example.com' }],
      });

      // 3. removeAccount clears the version cache so a subsequent check re-fetches.
      mocks.removeServer.mockResolvedValueOnce(['cloud.tixeo.com']);
      mocks.listServers.mockResolvedValueOnce(['cloud.tixeo.com']);
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      await removeAccount('noversion.tixeo.example', 'fr');
      mocks.getPublicSettings.mockClear();
      mocks.getPublicSettings.mockResolvedValueOnce({ applicationVersion: '18.3.0' });
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      const rechecked = await status('fr', 'noversion.tixeo.example');
      expect(rechecked).toMatchObject({ ok: true, status: { version: '18.3.0' } });
      expect(mocks.getPublicSettings).toHaveBeenCalledTimes(1);

      // 4. Coalesces concurrent getPublicSettings calls for the same uncached server.
      mocks.getPublicSettings.mockClear();
      let releaseSettings!: (value: { applicationVersion: string }) => void;
      mocks.getPublicSettings.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseSettings = resolve;
          }),
      );
      mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
      const p1 = status('fr', 'parallel-ver.tixeo.example');
      const p2 = status('fr', 'parallel-ver.tixeo.example');
      await vi.waitFor(() => expect(mocks.getPublicSettings).toHaveBeenCalledTimes(1));
      releaseSettings({ applicationVersion: '18.2.5' });
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toMatchObject({ ok: true, status: { version: '18.2.5' } });
      expect(r2).toMatchObject({ ok: true, status: { version: '18.2.5' } });
      expect(mocks.getPublicSettings).toHaveBeenCalledTimes(1);
    });

    it('lists the profiles, default first, with what their meetings get', async () => {
      mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
      mocks.listProfiles.mockResolvedValue({
        profiles: [
          { id: 'p2', name: 'Confidentiel', meetingOptions: { web: { enabled: true }, pinCode: { enabled: false } } },
          { id: 'p1', name: 'Default', isDefault: true, meetingOptions: { web: { enabled: true }, pinCode: { enabled: true } } },
        ],
      });
      settings.chosenOptions.mockImplementation(async (_server, profileId) => (profileId === 'p2' ? [] : undefined));
      const answer = await status('fr');
      expect(answer.ok && answer.status.profiles?.map((profile) => [profile.name, profile.isDefault, profile.selected])).toEqual([
        ['Default', true, ['pinCode', 'web']],
        ['Confidentiel', false, []],
      ]);
    });

    it('creates with the profile chosen in the menu and the accesses ticked for it', async () => {
      mocks.listProfiles.mockResolvedValue({
        profiles: [
          { id: 'p1', isDefault: true, meetingOptions: { web: { enabled: true }, pinCode: { enabled: true } } },
          { id: 'p2', meetingOptions: { web: { enabled: true }, pinCode: { enabled: true }, pstn: { enabled: true } } },
        ],
      });
      settings.chosenOptions.mockImplementation(async (_server, profileId) => (profileId === 'p2' ? ['pstn'] : undefined));
      mocks.createMeeting.mockResolvedValue({ id: 'm1', url: 'https://cloud.tixeo.com/meet/meeting/join?umi=m1' });
      await createFromDraft(draft, 'fr', 'cloud.tixeo.com', 'p2');
      expect(mocks.createMeeting).toHaveBeenLastCalledWith(
        'cloud.tixeo.com',
        expect.anything(),
        expect.objectContaining({ profileId: 'p2', options: ['PSTN'] }),
      );
      // An unknown profile falls back to the default one, with its default accesses.
      await createFromDraft(draft, 'fr', 'cloud.tixeo.com', 'gone');
      expect(mocks.createMeeting).toHaveBeenLastCalledWith(
        'cloud.tixeo.com',
        expect.anything(),
        expect.objectContaining({ profileId: 'p1', options: ['PIN_CODE', 'WEB'] }),
      );
    });

    it('runs each operation on the server it is given', async () => {
      mocks.listProfiles.mockResolvedValue({ profiles: [{ id: 'p1' }] });
      mocks.createMeeting.mockResolvedValue({ id: 'm1', url: 'https://test.tixeo.com/meet/meeting/join?umi=m1' });
      await createFromDraft(draft, 'fr', 'test.tixeo.com');
      expect(mocks.createMeeting).toHaveBeenCalledWith('test.tixeo.com', expect.anything(), expect.anything());
      mocks.deleteMeeting.mockResolvedValue(undefined);
      await deleteById('m1', false, 'fr', 'test.tixeo.com');
      expect(mocks.deleteMeeting).toHaveBeenCalledWith('test.tixeo.com', expect.anything(), 'm1', expect.anything());
    });
  });

  describe('language', () => {
    it('answers failures in the request’s language', async () => {
      mocks.webSession.mockResolvedValueOnce(null);
      expect(await createFromDraft(draft, 'en-US')).toEqual({
        ok: false,
        reason: 'signed-out',
        message: 'Sign in to the Tixeo web client in this browser, then try again.',
      });
      mocks.getMeeting.mockRejectedValueOnce(new ApiError({ kind: 'network', endpoint: '/meetings/m1' }));
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      expect(await updateFromDraft('m1', draft, undefined, 'en')).toMatchObject({ ok: false, message: en.service.network });
      expect(await addAccount('bad host:8443', 'en')).toMatchObject({ ok: false, message: en.service.invalidServer });
    });

    it('falls back on the worker’s language without one', async () => {
      mocks.webSession.mockResolvedValueOnce(null);
      expect(await deleteById('m1')).toMatchObject({ message: fr.service.signedOut });
      vi.stubGlobal('navigator', { language: 'de-DE' });
      mocks.webSession.mockResolvedValueOnce(null);
      expect(await deleteById('m1')).toMatchObject({ message: en.service.signedOut });
    });
  });

  describe('withSession & renewal', () => {
    it('renews via refresh-token on 403/1066 and retries with the rotated CSRF token', async () => {
      mocks.webSession
        .mockResolvedValueOnce({ xsrf: 'stale' })
        .mockResolvedValueOnce({ xsrf: 'stale' })
        .mockResolvedValueOnce({ xsrf: 'fresh' });
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'forbidden', status: 403, code: 1066, endpoint: '/users/me' }))
        .mockResolvedValueOnce({ email: 'alice@example.com' });
      mocks.refreshWebSession.mockResolvedValueOnce(undefined);

      const answer = await status();
      expect(answer).toEqual({
        ok: true,
        status: { signedIn: true, server: 'cloud.tixeo.com', version: '18.2.1', username: 'alice@example.com' },
      });
      expect(mocks.refreshWebSession).toHaveBeenCalledTimes(1);
      expect(mocks.rememberWebSession).not.toHaveBeenCalled();
      expect(mocks.getMe).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'fresh' });
    });

    it('retries directly without renewing when XSRF-TOKEN rotated before a 403/1066 response', async () => {
      // Another tab rotated the cookie while the initial call was in flight.
      mocks.webSession.mockResolvedValueOnce({ xsrf: 'old' }).mockResolvedValueOnce({ xsrf: 'rotated' });
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'forbidden', status: 403, code: 1066, endpoint: '/users/me' }))
        .mockResolvedValueOnce({ email: 'alice@example.com' });

      const answer = await status();
      expect(answer).toEqual({
        ok: true,
        status: { signedIn: true, server: 'cloud.tixeo.com', version: '18.2.1', username: 'alice@example.com' },
      });
      expect(mocks.refreshWebSession).not.toHaveBeenCalled();
      expect(mocks.rememberWebSession).not.toHaveBeenCalled();
      expect(mocks.getMe).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'rotated' });
    });

    it('uses the rotated XSRF-TOKEN to renew when a 403/1066 retry still hits 401', async () => {
      mocks.webSession
        .mockResolvedValueOnce({ xsrf: 'old' })
        .mockResolvedValueOnce({ xsrf: 'rotated' })
        .mockResolvedValueOnce({ xsrf: 'post-renew' });
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'forbidden', status: 403, code: 1066, endpoint: '/users/me' }))
        .mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }))
        .mockResolvedValueOnce({ email: 'alice@example.com' });
      mocks.refreshWebSession.mockResolvedValueOnce(undefined);

      const answer = await status();
      expect(answer.ok).toBe(true);
      expect(mocks.refreshWebSession).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'rotated' });
      expect(mocks.getMe).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'post-renew' });
    });

    it('reads 403/1016 with no session to renew as signed out (nobody signed in)', async () => {
      const refused = new ApiError({ kind: 'forbidden', status: 403, code: 1016, endpoint: '/users/me' });
      // The call, then the check that nobody is signed in.
      mocks.getMe.mockRejectedValueOnce(refused).mockRejectedValueOnce(refused);
      mocks.refreshWebSession.mockRejectedValueOnce(new ApiError({ kind: 'invalid', status: 400, code: 1004, endpoint: '/login/refresh-token' }));
      mocks.rememberWebSession.mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, code: 1014, endpoint: '/login/remember-me-token' }));

      expect(await status()).toEqual({ ok: true, status: { signedIn: false, server: 'cloud.tixeo.com', version: '18.2.1' } });
    });

    it('keeps 403/1016 as a refusal when the session does not renew but the account is still readable', async () => {
      mocks.deleteMeeting.mockRejectedValueOnce(new ApiError({ kind: 'forbidden', status: 403, code: 1016, endpoint: '/meetings/m1' }));
      mocks.refreshWebSession.mockRejectedValueOnce(new ApiError({ kind: 'invalid', status: 400, code: 1004, endpoint: '/login/refresh-token' }));
      mocks.rememberWebSession.mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, code: 1014, endpoint: '/login/remember-me-token' }));
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });

      expect(await deleteById('m1')).toMatchObject({ ok: false, reason: 'error' });
    });

    it('keeps 403/1016 as a refusal when the session renews and the call is refused again', async () => {
      const refused = new ApiError({ kind: 'forbidden', status: 403, code: 1016, endpoint: '/users/me' });
      mocks.getMe.mockRejectedValueOnce(refused).mockRejectedValueOnce(refused);
      mocks.refreshWebSession.mockResolvedValueOnce(undefined);

      const answer = await status();
      expect(answer).toMatchObject({ ok: false, reason: 'error' });
    });

    it('falls back to remember-me when refresh-token is refused', async () => {
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 403, code: 1069, endpoint: '/users/me' }))
        .mockResolvedValueOnce({ email: 'alice@example.com' });
      mocks.refreshWebSession.mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/login/refresh-token' }));
      mocks.rememberWebSession.mockResolvedValueOnce(undefined);

      const answer = await status();
      expect(answer.ok).toBe(true);
      expect(mocks.rememberWebSession).toHaveBeenCalledTimes(1);
    });

    it('reports a network failure during webSession as an error, not signed-out', async () => {
      mocks.webSession.mockRejectedValueOnce(new ApiError({ kind: 'network', endpoint: '/meet/', detail: '/meet/ — timeout' }));

      const answer = await status();
      expect(answer).toEqual({
        ok: false,
        reason: 'error',
        message: fr.service.network,
        retryable: true,
      });
    });

    it('reports a network failure during renewal as an error, not signed-out', async () => {
      mocks.getMe.mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }));
      mocks.refreshWebSession.mockRejectedValueOnce(new ApiError({ kind: 'network', endpoint: '/login/refresh-token', detail: 'offline' }));

      const answer = await status();
      expect(answer).toEqual({
        ok: false,
        reason: 'error',
        message: fr.service.network,
        retryable: true,
      });
      expect(mocks.rememberWebSession).not.toHaveBeenCalled();
    });

    it('coalesces concurrent renewals on the same server', async () => {
      let releaseRefresh!: () => void;
      mocks.refreshWebSession.mockImplementation(
        () => new Promise<void>((resolve) => {
          releaseRefresh = resolve;
        }),
      );
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }))
        .mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }))
        .mockResolvedValue({ email: 'alice@example.com' });

      const first = status();
      const second = status();
      await vi.waitFor(() => expect(mocks.refreshWebSession).toHaveBeenCalledTimes(1));
      releaseRefresh();

      const [a, b] = await Promise.all([first, second]);
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      expect(mocks.refreshWebSession).toHaveBeenCalledTimes(1);
    });

    it('skips a second renewal when a concurrent 401 arrives after another call already renewed the session', async () => {
      let rejectSecondCall!: (error: unknown) => void;
      mocks.getMe
        .mockRejectedValueOnce(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }))
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              rejectSecondCall = reject;
            }),
        )
        .mockResolvedValue({ email: 'alice@example.com' });
      mocks.refreshWebSession.mockResolvedValue(undefined);

      const first = status();
      const second = status();
      // First call finishes renewing and succeeds while second's initial call is still in flight.
      await expect(first).resolves.toMatchObject({ ok: true });
      expect(mocks.refreshWebSession).toHaveBeenCalledTimes(1);

      // Second call's stale request now fails with 401: generation counter avoids a redundant renewal.
      rejectSecondCall(new ApiError({ kind: 'unauthorized', status: 401, endpoint: '/users/me' }));
      await expect(second).resolves.toMatchObject({ ok: true });
      expect(mocks.refreshWebSession).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateFromDraft & deleteById', () => {
    it('refuses to update a meeting created by someone else', async () => {
      mocks.getMeeting.mockResolvedValueOnce({
        id: 'm1',
        creator: { email: 'other@example.com' },
      });
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });

      const answer = await updateFromDraft('m1', draft);
      expect(answer.ok).toBe(false);
      expect(mocks.updateMeeting).not.toHaveBeenCalled();
    });

    it('does not update a meeting that is over, and says why', async () => {
      mocks.getMeeting.mockResolvedValueOnce({
        id: 'm1',
        startDate: '2026-12-09T09:00:00.000Z',
        duration: 30,
        state: 'SCHEDULED',
        creator: { email: 'alice@example.com' },
      });
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });

      const answer = await updateFromDraft('m1', draft);
      expect(answer).toEqual({ ok: true, skipped: true, notice: expect.stringContaining('terminée') });
      expect(mocks.updateMeeting).not.toHaveBeenCalled();
    });

    it('keeps organizers out of attendeesEmails when updating a meeting with co-organizers', async () => {
      mocks.getMeeting.mockResolvedValueOnce({
        id: 'm1',
        subject: 'Ancien',
        startDate: draft.startDate,
        duration: 30,
        timeZone: 'Europe/Paris',
        mode: 'MEETING',
        options: ['WEB'],
        profileId: 'p1',
        creator: { email: 'alice@example.com' },
        attendees: [
          { userKey: 'alice@example.com', organizer: true },
          { userKey: 'carol@example.com', organizer: true },
          { userKey: 'bob@example.com', organizer: false },
        ],
      });
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      mocks.updateMeeting.mockResolvedValueOnce({
        id: 'm1',
        subject: draft.subject,
        startDate: draft.startDate,
        duration: 30,
      });

      const answer = await updateFromDraft(
        'm1',
        { ...draft, attendeesEmails: ['alice@example.com', 'CAROL@example.com', 'bob@example.com'] },
        undefined,
        undefined,
        undefined,
        draft.startDate,
      );
      expect(answer).toEqual({ ok: true });
      expect(mocks.updateMeeting).toHaveBeenCalledWith(
        'cloud.tixeo.com',
        { xsrf: 'xsrf-1' },
        'm1',
        expect.objectContaining({
          organizersEmails: ['alice@example.com', 'carol@example.com'],
          attendeesEmails: ['bob@example.com'],
        }),
      );
    });

    it('does not move a meeting that does not start when the event did (a link copied from another event)', async () => {
      const mine = { id: 'm1', startDate: '2026-12-20T09:00:00.000Z', duration: 30, state: 'SCHEDULED', creator: { email: 'alice@example.com' } };
      mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
      mocks.getMeeting.mockResolvedValue(mine);
      expect(await updateFromDraft('m1', draft, undefined, 'fr', undefined, '2026-12-11T09:00:00.000Z')).toEqual({
        ok: true,
        skipped: true,
        reason: 'mismatch',
        notice: fr.update.mismatch,
      });
      // Nothing known of the event's start: nothing goes either.
      expect(await updateFromDraft('m1', draft, undefined, 'fr')).toEqual({
        ok: true,
        skipped: true,
        reason: 'mismatch',
        notice: fr.update.mismatch,
      });
      expect(mocks.updateMeeting).not.toHaveBeenCalled();
    });

    it('refuses to update when the creator or the user is unknown', async () => {
      mocks.getMeeting.mockResolvedValueOnce({ id: 'm1', startDate: draft.startDate, duration: 30 });
      mocks.getMe.mockResolvedValueOnce({ email: 'alice@example.com' });
      expect(await updateFromDraft('m1', draft, undefined, 'fr', undefined, draft.startDate)).toMatchObject({ ok: false });
      mocks.getMeeting.mockResolvedValueOnce({ id: 'm1', startDate: draft.startDate, duration: 30, creator: { email: 'alice@example.com' } });
      mocks.getMe.mockResolvedValueOnce({});
      expect(await updateFromDraft('m1', draft, undefined, 'fr', undefined, draft.startDate)).toMatchObject({ ok: false });
      expect(mocks.updateMeeting).not.toHaveBeenCalled();
    });

    describe('deleteForDeletedEvent', () => {
      const own = { id: 'm1', startDate: '2026-12-11T09:00:00.000Z', duration: 30, state: 'SCHEDULED', creator: { email: 'Alice@example.com' } };

      beforeEach(() => {
        mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
      });

      it('cancels the user’s own upcoming meeting, without e-mail', async () => {
        mocks.getMeeting.mockResolvedValueOnce(own);
        mocks.deleteMeeting.mockResolvedValueOnce(undefined);
        expect(await deleteForDeletedEvent('m1', undefined, 'fr', undefined, own.startDate)).toEqual({ ok: true, deleted: true });
        expect(mocks.deleteMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'm1', { sendEmail: false });
      });

      it('leaves alone another of the user’s meetings whose link was put in the deleted event', async () => {
        // An invitation carrying the link of the user's 9:00 meeting, deleted from the 15:00 slot.
        mocks.getMeeting.mockResolvedValue(own);
        expect(await deleteForDeletedEvent('m1', undefined, 'fr', undefined, '2026-12-11T14:00:00.000Z')).toEqual({
          ok: true,
          deleted: false,
          notice: fr.eventDeleted.mismatch,
        });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false, notice: fr.eventDeleted.mismatch });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('leaves alone, quietly, a meeting that is someone else’s, over, or gone', async () => {
        mocks.getMeeting.mockResolvedValueOnce({ ...own, creator: { email: 'bob@example.com' } });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false });
        mocks.getMeeting.mockResolvedValueOnce({ ...own, creator: undefined });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false });
        mocks.getMeeting.mockResolvedValueOnce({ ...own, startDate: '2026-12-09T09:00:00.000Z' });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false });
        mocks.getMeeting.mockRejectedValueOnce(new ApiError({ kind: 'not-found', status: 404, endpoint: '/meetings/m1' }));
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('says why a running meeting stays', async () => {
        mocks.getMeeting.mockResolvedValueOnce({ ...own, state: 'STARTED' });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false, notice: expect.stringContaining('déjà commencé') });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('says it in the request’s language', async () => {
        mocks.getMeeting.mockResolvedValueOnce({ ...own, state: 'STARTED' });
        expect(await deleteForDeletedEvent('m1', undefined, 'en-GB')).toEqual({
          ok: true,
          deleted: false,
          notice: 'Tixeo meeting not deleted\nIt has already started: Tixeo no longer lets it be deleted. The event is deleted in Proton.',
        });
        mocks.getMeeting.mockResolvedValueOnce({ ...own, state: 'STARTED' });
        expect(await deleteForDeletedEvent('m1', undefined, 'fr-CA')).toEqual({ ok: true, deleted: false, notice: fr.eventDeleted.started });
      });

      it('leaves a series alone when Proton’s choice is unknown', async () => {
        mocks.getMeeting.mockResolvedValueOnce({ ...own, recurrence: 'FREQ=DAILY;' });
        expect(await deleteForDeletedEvent('m1')).toEqual({ ok: true, deleted: false, notice: expect.stringContaining('série') });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('deletes the occurrences Proton deleted, on the user’s own series', async () => {
        const occurrence = (id: string, start: string, creatorEmail = 'alice@example.com') => ({
          id,
          startDateTime: start,
          duration: 30,
          state: 'SCHEDULED',
          creatorEmail,
        });
        mocks.listOccurrences.mockResolvedValue([
          occurrence('o1', '2026-12-18T06:00:00.000Z'),
          occurrence('o2', '2026-12-21T06:00:00.000Z'),
        ]);
        mocks.deleteMeeting.mockResolvedValue(undefined);
        mocks.getMeeting.mockResolvedValueOnce({ ...own, id: 'o2', recurrence: 'FREQ=DAILY;' });

        // "This event": detached first (a PATCH of it alone), then deleted, so
        // that a later deletion does not bring it back (measured 2026-12-11).
        expect(await deleteForDeletedEvent('m1', { scope: 'single', occurrenceStart: '2026-12-21T06:00:00.000Z' })).toEqual({
          ok: true,
          deleted: true,
        });
        expect(mocks.updateMeeting).toHaveBeenLastCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'o2',
          expect.objectContaining({ updateAllAfter: false, recurrence: 'FREQ=DAILY;', sendEmail: false }),
        );
        expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'o2', { sendEmail: false });
        expect(mocks.updateMeeting.mock.invocationCallOrder[0]).toBeLessThan(mocks.deleteMeeting.mock.invocationCallOrder[0] ?? 0);
        expect(mocks.listOccurrences).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'm1');
        mocks.getMeeting.mockClear();

        // "All" from an occurrence the series lists: from its first one to come.
        await deleteForDeletedEvent('m1', { scope: 'all', occurrenceStart: '2026-12-21T06:00:00.000Z' });
        expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'o1', {
          sendEmail: false,
          updateAllAfter: true,
        });
        expect(mocks.getMeeting).not.toHaveBeenCalled();

        // Without the occurrence's start, nothing binds the series to the event.
        mocks.deleteMeeting.mockClear();
        expect(await deleteForDeletedEvent('m1', { scope: 'all' })).toEqual({
          ok: true,
          deleted: false,
          notice: fr.eventDeleted.unverified,
        });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();

        mocks.deleteMeeting.mockClear();
        mocks.listOccurrences.mockResolvedValueOnce([occurrence('x1', '2026-12-18T06:00:00.000Z', 'bob@example.com')]);
        expect(await deleteForDeletedEvent('m1', { scope: 'all' })).toEqual({ ok: true, deleted: false });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('reports a refused delete', async () => {
        mocks.getMeeting.mockResolvedValueOnce(own);
        mocks.deleteMeeting.mockRejectedValueOnce(new ApiError({ kind: 'invalid', status: 400, code: 1021, endpoint: '/meetings/m1' }));
        const answer = await deleteForDeletedEvent('m1', undefined, 'fr', undefined, own.startDate);
        expect(answer.ok).toBe(false);
      });
    });

    describe('updateFromDraft on a series', () => {
      const occurrence = (id: string, start: string) => ({ id, startDateTime: start, duration: 30, state: 'SCHEDULED', creatorEmail: 'alice@example.com' });
      const meeting = (id: string, start: string) => ({
        id,
        subject: 'Ancien',
        startDate: start,
        duration: 30,
        timeZone: 'Europe/Paris',
        mode: 'MEETING',
        options: ['WEB'],
        profileId: 'p1',
        // The series as listed below: daily, 15–17 December, 10:00 in Paris.
        recurrence: 'FREQ=DAILY;UNTIL=20261217T225959Z;',
        creator: { email: 'alice@example.com' },
        attendees: [{ userKey: 'alice@example.com', organizer: true }],
      });
      const weekly = { ...draft, startDate: '2026-12-16T10:00:00.000Z', recurrence: 'FREQ=WEEKLY;BYDAY=WE;' };

      beforeEach(() => {
        mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
        mocks.listOccurrences.mockResolvedValue([
          occurrence('o15', '2026-12-15T09:00:00.000Z'),
          occurrence('o16', '2026-12-16T09:00:00.000Z'),
          occurrence('o17', '2026-12-17T09:00:00.000Z'),
        ]);
        // The series id is its first occurrence's.
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) =>
          meeting(id, `2026-12-${id === 'm1' ? '15' : id.slice(1)}T09:00:00.000Z`),
        );
        mocks.updateMeeting.mockImplementation(async (_s: string, _x: unknown, id: string, body: { subject: string; startDate: string; duration: number }) => ({
          id,
          subject: body.subject,
          startDate: body.startDate,
          duration: body.duration,
        }));
      });

      it('« Cet événement »: that occurrence, detached', async () => {
        expect(await updateFromDraft('m1', weekly, { scope: 'single', occurrenceStart: '2026-12-16T09:00:00.000Z' })).toEqual({ ok: true });
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'o16',
          expect.objectContaining({ startDate: weekly.startDate, recurrence: weekly.recurrence, updateAllAfter: false }),
        );
      });

      it('« et les suivants »: from that occurrence, with Proton’s rule', async () => {
        await updateFromDraft('m1', weekly, { scope: 'future', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'o16',
          expect.objectContaining({ startDate: weekly.startDate, updateAllAfter: true }),
        );
      });

      it('« Tous »: from the first one to come, moved by what the edited one moved', async () => {
        await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'o15',
          expect.objectContaining({ startDate: '2026-12-15T10:00:00.000Z', updateAllAfter: true }),
        );
      });

      it('« Tous »: preserves wall-clock time when moving an occurrence across CET→CEST', async () => {
        // Daily series at 09:00 Europe/Paris from 26–29 March 2027 (DST switches 28 March 2027 02:00→03:00).
        // 26–27 March: 09:00 CET = 08:00Z; 28–29 March: 09:00 CEST = 07:00Z.
        mocks.listOccurrences.mockResolvedValue([
          occurrence('o26', '2027-03-26T08:00:00.000Z'),
          occurrence('o27', '2027-03-27T08:00:00.000Z'),
          occurrence('o28', '2027-03-28T07:00:00.000Z'),
          occurrence('o29', '2027-03-29T07:00:00.000Z'),
        ]);
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
          ...meeting(id, '2027-03-26T08:00:00.000Z'),
          recurrence: 'FREQ=DAILY;UNTIL=20270329T215959Z;',
        }));
        // User opens Saturday 27 March 09:00 CET (08:00Z) and moves it +2 calendar days to Monday 29 March 09:00 CEST (07:00Z).
        const movedAcrossDst = {
          ...draft,
          startDate: '2027-03-29T07:00:00.000Z',
          timeZone: 'Europe/Paris',
          recurrence: 'FREQ=DAILY;UNTIL=20270331T215959Z;',
        };
        expect(
          await updateFromDraft('m1', movedAcrossDst, { scope: 'all', occurrenceStart: '2027-03-27T08:00:00.000Z' }),
        ).toEqual({ ok: true });
        // First occurrence (26 March 09:00 CET) moves +2 calendar days to 28 March 09:00 CEST (07:00Z),
        // not 08:00 CEST (06:00Z) as naive UTC ms subtraction (+47h) would have done.
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'o26',
          expect.objectContaining({ startDate: '2027-03-28T07:00:00.000Z', updateAllAfter: true }),
        );
      });

      it('« Tous »: fails gracefully instead of throwing RangeError on invalid draft.startDate', async () => {
        const bad = { ...weekly, startDate: 'not-a-date' };
        const answer = await updateFromDraft('m1', bad, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(answer.ok).toBe(false);
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
      });

      it('clears the rule of an event that stopped repeating, and says when the occurrence is gone', async () => {
        await updateFromDraft('m1', draft, { scope: 'all', occurrenceStart: '2026-12-15T09:00:00.000Z' });
        expect(mocks.updateMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'o15', expect.objectContaining({ recurrence: '' }));
        mocks.updateMeeting.mockClear();
        const answer = await updateFromDraft('m1', weekly, { scope: 'single', occurrenceStart: '2026-12-20T09:00:00.000Z' });
        expect(answer).toEqual({ ok: true, skipped: true, notice: expect.stringContaining('introuvable') });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
      });

      it('« Tous »: refuses when an occurrence after the first to come left the series', async () => {
        mocks.listOccurrences.mockResolvedValue([occurrence('o15', '2026-12-15T09:00:00.000Z'), occurrence('o17', '2026-12-17T09:00:00.000Z')]);
        const answer = await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(answer).toEqual({ ok: true, skipped: true, notice: UPDATE_NOTICES.notWhole });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
        // The same refusal, asked in English.
        const recurring = { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' } as const;
        expect(await updateFromDraft('m1', weekly, recurring, 'en')).toEqual({
          ok: true,
          skipped: true,
          notice: en.update.notWhole,
        });
      });

      it('« Tous »: refuses on an endless series whose listed tail ends soon (split off)', async () => {
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
          ...meeting(id, '2026-12-15T09:00:00.000Z'),
          recurrence: 'FREQ=DAILY;',
        }));
        const answer = await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(answer).toEqual({ ok: true, skipped: true, notice: UPDATE_NOTICES.notWhole });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
      });

      it('« Tous »: refuses a rule it cannot expand, or a series gone from Tixeo', async () => {
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
          ...meeting(id, '2026-12-15T09:00:00.000Z'),
          recurrence: 'FREQ=MONTHLY;BYDAY=3MO',
        }));
        expect(await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' })).toEqual({
          ok: true,
          skipped: true,
          notice: UPDATE_NOTICES.notWhole,
        });
        mocks.getMeeting.mockRejectedValue(new ApiError({ kind: 'not-found', status: 404, endpoint: '/meetings/m1' }));
        expect(await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-16T09:00:00.000Z' })).toEqual({
          ok: true,
          skipped: true,
          notice: UPDATE_NOTICES.notWhole,
        });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
      });

      describe('an event whose occurrences are not the series’ (its link pasted from another event)', () => {
        // The series is the user's (15–17 December, 10:00 in Paris), but the
        // event carrying its link repeats on other days.
        it('« Tous » sends nothing for an occurrence the series does not have', async () => {
          const answer = await updateFromDraft('m1', weekly, { scope: 'all', occurrenceStart: '2026-12-22T09:00:00.000Z' });
          expect(answer).toEqual({ ok: true, skipped: true, reason: 'mismatch', notice: UPDATE_NOTICES.mismatch });
          expect(mocks.updateMeeting).not.toHaveBeenCalled();
        });

        it('« Tous » and « et les suivants » delete nothing either', async () => {
          expect(await deleteForDeletedEvent('m1', { scope: 'all', occurrenceStart: '2026-12-22T09:00:00.000Z' })).toEqual({
            ok: true,
            deleted: false,
            notice: EVENT_DELETED_NOTICES.mismatch,
          });
          // Before the series: "This and following" would have taken all of it.
          expect(await deleteForDeletedEvent('m1', { scope: 'future', occurrenceStart: '2026-12-01T09:00:00.000Z' })).toEqual({
            ok: true,
            deleted: false,
            notice: EVENT_DELETED_NOTICES.mismatch,
          });
          // Same day, another time.
          expect(await deleteForDeletedEvent('m1', { scope: 'future', occurrenceStart: '2026-12-16T15:00:00.000Z' })).toEqual({
            ok: true,
            deleted: false,
            notice: EVENT_DELETED_NOTICES.mismatch,
          });
          expect(mocks.deleteMeeting).not.toHaveBeenCalled();
        });

        it('a past occurrence, no longer listed, is checked against the series’ rule', async () => {
          // The series began on the 7th; Tixeo lists only the ones to come.
          mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => meeting(id, '2026-12-07T09:00:00.000Z'));
          mocks.deleteMeeting.mockResolvedValue(undefined);
          expect(await deleteForDeletedEvent('m1', { scope: 'all', occurrenceStart: '2026-12-08T09:00:00.000Z' })).toEqual({
            ok: true,
            deleted: true,
          });
          expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'o15', {
            sendEmail: false,
            updateAllAfter: true,
          });
          mocks.deleteMeeting.mockClear();
          expect(await deleteForDeletedEvent('m1', { scope: 'all', occurrenceStart: '2026-12-08T15:00:00.000Z' })).toEqual({
            ok: true,
            deleted: false,
            notice: EVENT_DELETED_NOTICES.mismatch,
          });
          expect(mocks.deleteMeeting).not.toHaveBeenCalled();
        });
      });

      describe('« après N occurrences », counted from the series’ first occurrence', () => {
        // Live case of 2026-12-11: daily, 5 times from Mon 14 December, 09:00 in
        // Paris; the editor opened on Thu 17, so its own UNTIL counts 17–21.
        const fiveFrom17 = {
          ...draft,
          startDate: '2026-12-17T08:00:00.000Z',
          recurrence: `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-21')};`,
          recurrenceCount: 5,
        };
        const days = ['14', '15', '16', '17', '18'];

        beforeEach(() => {
          mocks.listOccurrences.mockResolvedValue(days.map((day) => occurrence(`o${day}`, `2026-12-${day}T08:00:00.000Z`)));
          mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
            ...meeting(id, `2026-12-${id === 'm1' ? '14' : id.slice(1)}T08:00:00.000Z`),
            recurrence: `FREQ=DAILY;UNTIL=${untilFromLocalDate('2026-12-18')};`,
          }));
        });

        it('« et les suivants » on the 17th: ends on the 18th', async () => {
          expect(await updateFromDraft('m1', fiveFrom17, { scope: 'future', occurrenceStart: '2026-12-17T08:00:00.000Z' })).toEqual({ ok: true });
          expect(mocks.getMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'm1');
          expect(mocks.updateMeeting).toHaveBeenCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o17',
            expect.objectContaining({
              startDate: fiveFrom17.startDate,
              // The end of the 18th in Paris, the draft's zone.
              recurrence: 'FREQ=DAILY;UNTIL=20261218T225959Z;',
              updateAllAfter: true,
            }),
          );
        });

        it('« Tous » saved from a later occurrence: still five from the first, moved with it', async () => {
          // An hour later on the 17th: the whole series moves by an hour.
          const later = { ...fiveFrom17, startDate: '2026-12-17T09:00:00.000Z' };
          await updateFromDraft('m1', later, { scope: 'all', occurrenceStart: '2026-12-17T08:00:00.000Z' });
          expect(mocks.updateMeeting).toHaveBeenCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o14',
            expect.objectContaining({
              startDate: '2026-12-14T09:00:00.000Z',
              recurrence: 'FREQ=DAILY;UNTIL=20261218T225959Z;',
              updateAllAfter: true,
            }),
          );
          // The series is read once for both the check and the count, then the target by patchMeeting.
          expect(mocks.getMeeting.mock.calls.filter(([, , id]) => id === 'm1')).toHaveLength(1);
        });

        it('says so, without a PATCH, when the count ends before the occurrence', async () => {
          const three = { ...fiveFrom17, recurrenceCount: 3 };
          const answer = await updateFromDraft('m1', three, { scope: 'future', occurrenceStart: '2026-12-17T08:00:00.000Z' });
          expect(answer).toEqual({ ok: true, skipped: true, notice: UPDATE_NOTICES.countExhausted });
          expect(mocks.updateMeeting).not.toHaveBeenCalled();
        });

        it('counts from the earliest listed occurrence when the first is gone (404)', async () => {
          mocks.listOccurrences.mockResolvedValue(['15', '16', '17', '18'].map((day) => occurrence(`o${day}`, `2026-12-${day}T08:00:00.000Z`)));
          mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => {
            if (id === 'm1') throw new ApiError({ kind: 'not-found', status: 404, endpoint: '/meetings/m1' });
            return meeting(id, `2026-12-${id.slice(1)}T08:00:00.000Z`);
          });
          await updateFromDraft('m1', fiveFrom17, { scope: 'future', occurrenceStart: '2026-12-17T08:00:00.000Z' });
          // Five from the 15th: one day late rather than early.
          expect(mocks.updateMeeting).toHaveBeenCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o17',
            expect.objectContaining({ recurrence: 'FREQ=DAILY;UNTIL=20261219T225959Z;' }),
          );
        });

        it('counts the days in the event’s zone, not the browser’s', async () => {
          // Daily, 5 times from Mon 14 December at 23:30 in New York: 04:30Z the
          // next day, already the 15th in Paris (where the count would end late).
          const newYork = (day: number) => new Date(Date.UTC(2026, 11, day + 1, 4, 30)).toISOString();
          mocks.listOccurrences.mockResolvedValue([14, 15, 16, 17, 18].map((day) => occurrence(`o${day}`, newYork(day))));
          mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
            ...meeting(id, newYork(id === 'm1' ? 14 : Number(id.slice(1)))),
            timeZone: 'America/New_York',
            recurrence: 'FREQ=DAILY;UNTIL=20261219T045959Z;',
          }));
          const fromNewYork = { ...fiveFrom17, startDate: newYork(17), timeZone: 'America/New_York' };
          await updateFromDraft('m1', fromNewYork, { scope: 'future', occurrenceStart: newYork(17) });
          // The end of the 18th in New York.
          expect(mocks.updateMeeting).toHaveBeenCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o17',
            expect.objectContaining({ recurrence: 'FREQ=DAILY;UNTIL=20261219T045959Z;' }),
          );
        });

        it('leaves « Cet événement » and a rule without a count as they are', async () => {
          await updateFromDraft('m1', fiveFrom17, { scope: 'single', occurrenceStart: '2026-12-17T08:00:00.000Z' });
          expect(mocks.updateMeeting).toHaveBeenLastCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o17',
            expect.objectContaining({ recurrence: fiveFrom17.recurrence, updateAllAfter: false }),
          );
          const { recurrenceCount: _count, ...dated } = fiveFrom17;
          mocks.getMeeting.mockClear();
          await updateFromDraft('m1', dated, { scope: 'future', occurrenceStart: '2026-12-17T08:00:00.000Z' });
          expect(mocks.updateMeeting).toHaveBeenLastCalledWith(
            'cloud.tixeo.com',
            { xsrf: 'xsrf-1' },
            'o17',
            expect.objectContaining({ recurrence: fiveFrom17.recurrence }),
          );
          // No needless read of the series.
          expect(mocks.getMeeting.mock.calls.filter(([, , id]) => id === 'm1')).toHaveLength(0);
        });
      });

      it('« et les suivants » and « Cet événement » do not check the series', async () => {
        mocks.listOccurrences.mockResolvedValue([occurrence('o15', '2026-12-15T09:00:00.000Z'), occurrence('o17', '2026-12-17T09:00:00.000Z')]);
        await updateFromDraft('m1', weekly, { scope: 'future', occurrenceStart: '2026-12-17T09:00:00.000Z' });
        await updateFromDraft('m1', weekly, { scope: 'single', occurrenceStart: '2026-12-15T09:00:00.000Z' });
        expect(mocks.updateMeeting).toHaveBeenCalledTimes(2);
      });
    });

    describe('an occurrence that left the series of the event’s link', () => {
      // Live case of 2026-12-11: the link names series a38d (14 and 15
      // December); the 16th was changed on its own (detached, 09:00); "this and
      // following" from the 17th split off series 6b09 (17-21, 10:00), whose
      // Proton events still carry a38d's link.
      const split = 'FREQ=DAILY;UNTIL=20261221T225959Z;';
      const row = (id: string, start: string, recurrence: string | null, creatorEmail = 'alice@example.com') => ({
        id,
        startDateTime: start,
        duration: 30,
        state: 'SCHEDULED',
        creatorEmail,
        recurrence,
      });
      const original = [
        row('a38d', '2026-12-14T10:00:00.000Z', 'FREQ=DAILY;UNTIL=20261217T225959Z;'),
        row('a38e', '2026-12-15T10:00:00.000Z', 'FREQ=DAILY;UNTIL=20261217T225959Z;'),
      ];
      const detached = row('c16', '2026-12-16T09:00:00.000Z', '');
      const splitPart = [
        row('6b09', '2026-12-17T10:00:00.000Z', split),
        row('d342', '2026-12-18T10:00:00.000Z', split),
        row('e19', '2026-12-19T10:00:00.000Z', split),
        row('f20', '2026-12-20T10:00:00.000Z', split),
        row('g21', '2026-12-21T10:00:00.000Z', split),
      ];
      let everything: ReturnType<typeof row>[] = [];
      const weekly = { ...draft, startDate: '2026-12-18T11:00:00.000Z', recurrence: 'FREQ=WEEKLY;BYDAY=FR;' };

      beforeEach(() => {
        everything = [...original, detached, ...splitPart];
        mocks.getMe.mockResolvedValue({ email: 'alice@example.com' });
        // Only a head's id lists its series.
        mocks.listOccurrences.mockImplementation(async (_s: string, _x: unknown, id: string) =>
          id === 'a38d' ? original : id === '6b09' ? splitPart : [],
        );
        mocks.listMeetingsBetween.mockImplementation(async (_s: string, _x: unknown, after: string, before?: string) =>
          everything.filter(
            ({ startDateTime }) =>
              Date.parse(startDateTime) >= Date.parse(after) && (before === undefined || Date.parse(startDateTime) <= Date.parse(before)),
          ),
        );
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => {
          const listed = everything.find((occurrence) => occurrence.id === id);
          return {
            id,
            subject: 'Ancien',
            startDate: listed?.startDateTime,
            duration: 30,
            timeZone: 'Europe/Paris',
            mode: 'MEETING',
            options: ['WEB'],
            profileId: 'p1',
            recurrence: listed?.recurrence ?? null,
            creator: { email: 'alice@example.com' },
            attendees: [{ userKey: 'alice@example.com', organizer: true }],
          };
        });
        mocks.updateMeeting.mockImplementation(async (_s: string, _x: unknown, id: string, body: { subject: string; startDate: string; duration: number }) => ({
          id,
          subject: body.subject,
          startDate: body.startDate,
          duration: body.duration,
        }));
        mocks.deleteMeeting.mockResolvedValue(undefined);
      });

      it('« et les suivants » on the 18th: PATCHes the 18th in the split series', async () => {
        expect(await updateFromDraft('a38d', weekly, { scope: 'future', occurrenceStart: '2026-12-18T10:00:00.000Z' })).toEqual({ ok: true });
        expect(mocks.updateMeeting).toHaveBeenCalledTimes(1);
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'd342',
          expect.objectContaining({ startDate: weekly.startDate, recurrence: weekly.recurrence, updateAllAfter: true }),
        );
        // The user's meetings around the 18th, then from now to it for the head.
        expect(mocks.listMeetingsBetween).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          '2026-12-18T09:59:00.000Z',
          '2026-12-18T10:01:00.000Z',
        );
        expect(mocks.listMeetingsBetween).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          '2026-12-10T12:00:00.000Z',
          '2026-12-18T10:01:00.000Z',
        );
        expect(mocks.listOccurrences).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, '6b09');
      });

      it('« Tous » on the 19th: from the split series’ first occurrence to come, checked whole', async () => {
        const later = { ...weekly, startDate: '2026-12-19T11:00:00.000Z' };
        await updateFromDraft('a38d', later, { scope: 'all', occurrenceStart: '2026-12-19T10:00:00.000Z' });
        expect(mocks.getMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, '6b09');
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          '6b09',
          expect.objectContaining({ startDate: '2026-12-17T11:00:00.000Z', updateAllAfter: true }),
        );
      });

      it('deletes « Cet événement » on the 20th, and « Tous » from the 17th', async () => {
        expect(await deleteForDeletedEvent('a38d', { scope: 'single', occurrenceStart: '2026-12-20T10:00:00.000Z' })).toEqual({
          ok: true,
          deleted: true,
        });
        expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'f20', { sendEmail: false });
        await deleteForDeletedEvent('a38d', { scope: 'all', occurrenceStart: '2026-12-20T10:00:00.000Z' });
        expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, '6b09', {
          sendEmail: false,
          updateAllAfter: true,
        });
        // Without the occurrence's start, "All" is not sent at all.
        mocks.deleteMeeting.mockClear();
        expect(await deleteForDeletedEvent('a38d', { scope: 'all' })).toEqual({
          ok: true,
          deleted: false,
          notice: fr.eventDeleted.unverified,
        });
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('a detached occurrence goes alone, whatever the scope', async () => {
        await updateFromDraft('a38d', weekly, { scope: 'future', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(mocks.updateMeeting).toHaveBeenCalledWith(
          'cloud.tixeo.com',
          { xsrf: 'xsrf-1' },
          'c16',
          expect.objectContaining({ startDate: weekly.startDate, recurrence: '', updateAllAfter: false }),
        );
        await deleteForDeletedEvent('a38d', { scope: 'future', occurrenceStart: '2026-12-16T09:00:00.000Z' });
        expect(mocks.deleteMeeting).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'c16', {
          sendEmail: false,
          updateAllAfter: false,
        });
      });

      it('sends nothing when two of the user’s meetings start at that instant', async () => {
        everything.push(row('other', '2026-12-18T10:00:00.000Z', ''));
        expect(await updateFromDraft('a38d', weekly, { scope: 'future', occurrenceStart: '2026-12-18T10:00:00.000Z' })).toEqual({
          ok: true,
          skipped: true,
          notice: UPDATE_NOTICES.ambiguous,
        });
        expect(await deleteForDeletedEvent('a38d', { scope: 'single', occurrenceStart: '2026-12-18T10:00:00.000Z' })).toEqual({
          ok: true,
          deleted: false,
          notice: EVENT_DELETED_NOTICES.ambiguous,
        });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('sends nothing when the series found cannot be checked under its head', async () => {
        // The head was deleted: the next with the same rule lists nothing.
        everything = everything.filter(({ id }) => id !== '6b09');
        expect(await updateFromDraft('a38d', weekly, { scope: 'future', occurrenceStart: '2026-12-18T10:00:00.000Z' })).toEqual({
          ok: true,
          skipped: true,
          notice: UPDATE_NOTICES.ambiguous,
        });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
      });

      it('says « introuvable » when nothing of the user’s starts then', async () => {
        const answer = await updateFromDraft('a38d', weekly, { scope: 'single', occurrenceStart: '2026-12-22T10:00:00.000Z' });
        expect(answer).toEqual({ ok: true, skipped: true, notice: UPDATE_NOTICES.notFound });
        expect(await deleteForDeletedEvent('a38d', { scope: 'single', occurrenceStart: '2026-12-22T10:00:00.000Z' })).toEqual({
          ok: true,
          deleted: false,
        });
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('does not look beyond a link to someone else’s meeting', async () => {
        mocks.listOccurrences.mockResolvedValue([row('b1', '2026-12-14T10:00:00.000Z', 'FREQ=DAILY;', 'bob@example.com')]);
        mocks.getMeeting.mockResolvedValue({ id: 'b1', creator: { email: 'bob@example.com' } });
        await updateFromDraft('b1', weekly, { scope: 'single', occurrenceStart: '2026-12-18T10:00:00.000Z' });
        await deleteForDeletedEvent('b1', { scope: 'single', occurrenceStart: '2026-12-18T10:00:00.000Z' });
        expect(mocks.listMeetingsBetween).not.toHaveBeenCalled();
        expect(mocks.updateMeeting).not.toHaveBeenCalled();
        expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      });

      it('deduplicates occurrences of already-tested series when another series shares the exact same RRULE', async () => {
        // Unrelated series `other1` shares the exact `split` RRULE and has 4 occurrences
        // earlier than `6b09`: without deduplication, HEADS_TRIED (3) would be exhausted on
        // `other1`, `other2`, `other3` and never reach `6b09`.
        const colliding = [
          row('other1', '2026-12-11T08:00:00.000Z', split),
          row('other2', '2026-12-12T08:00:00.000Z', split),
          row('other3', '2026-12-13T08:00:00.000Z', split),
          row('other4', '2026-12-14T08:00:00.000Z', split),
        ];
        everything = [...colliding, ...original, detached, ...splitPart];
        mocks.listOccurrences.mockImplementation(async (_s: string, _x: unknown, id: string) =>
          id === 'a38d' ? original : id === 'other1' ? colliding : id === '6b09' ? splitPart : [],
        );

        expect(await updateFromDraft('a38d', weekly, { scope: 'future', occurrenceStart: '2026-12-18T10:00:00.000Z' })).toEqual({
          ok: true,
        });
        expect(mocks.updateMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'd342', expect.anything());
        // Tried `other1` (skipped `other2`, `other3`, `other4`), then immediately tried `6b09`.
        const triedHeads = mocks.listOccurrences.mock.calls.map(([, , id]) => id);
        expect(triedHeads).toEqual(['a38d', 'other1', '6b09']);
      });

      it('finds a split series whose head has already passed via the fallback past window', async () => {
        // Now is 18 Dec 12:00Z, so split head `6b09` (17 Dec 10:00Z) is in the past.
        vi.setSystemTime(Date.parse('2026-12-18T12:00:00.000Z'));
        const upcomingDraft = { ...draft, startDate: '2026-12-20T11:00:00.000Z', recurrence: 'FREQ=WEEKLY;BYDAY=SU;' };
        expect(
          await updateFromDraft('a38d', upcomingDraft, { scope: 'future', occurrenceStart: '2026-12-20T10:00:00.000Z' }),
        ).toEqual({ ok: true });
        expect(mocks.updateMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 'f20', expect.anything());
        expect(mocks.listOccurrences).toHaveBeenLastCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, '6b09');
      });

      it('finds a past split head via remembered linkId → splitHead even when listMeetingsBetween only lists future meetings', async () => {
        // Step 1: On 10 Dec, split `orig` from `s17` (17 Dec) onwards with scope 'future'.
        const origSeries = [
          row('orig', '2026-12-14T10:00:00.000Z', split),
          row('s17', '2026-12-17T10:00:00.000Z', split),
          row('s20', '2026-12-20T10:00:00.000Z', split),
        ];
        mocks.listOccurrences.mockImplementation(async (_s: string, _x: unknown, id: string) =>
          id === 'orig' ? origSeries : [],
        );
        mocks.getMeeting.mockImplementation(async (_s: string, _x: unknown, id: string) => ({
          id,
          subject: 'Ancien',
          startDate: origSeries.find((r) => r.id === id)?.startDateTime ?? '2026-12-17T10:00:00.000Z',
          duration: 30,
          timeZone: 'Europe/Paris',
          mode: 'MEETING',
          options: ['WEB'],
          profileId: 'p1',
          recurrence: split,
          creator: { email: 'alice@example.com' },
          attendees: [{ userKey: 'alice@example.com', organizer: true }],
        }));
        const splitDraft = { ...draft, startDate: '2026-12-17T10:00:00.000Z', recurrence: split };
        expect(await updateFromDraft('orig', splitDraft, { scope: 'future', occurrenceStart: '2026-12-17T10:00:00.000Z' })).toEqual({
          ok: true,
        });

        // Step 2: Move clock to 18 Dec 12:00Z (`s17` is now in the past).
        // Simulate TMMS `/meetings/actual` returning ONLY future occurrences (never `s17`).
        vi.setSystemTime(Date.parse('2026-12-18T12:00:00.000Z'));
        const futureSplit = [row('s20', '2026-12-20T10:00:00.000Z', split)];
        mocks.listOccurrences.mockImplementation(async (_s: string, _x: unknown, id: string) =>
          id === 'orig' ? [] : id === 's17' ? futureSplit : [],
        );
        mocks.listMeetingsBetween.mockImplementation(async (_s: string, _x: unknown, after: string, before?: string) =>
          futureSplit.filter(
            ({ startDateTime }) =>
              Date.parse(startDateTime) >= Date.parse(after) &&
              (before === undefined || Date.parse(startDateTime) <= Date.parse(before)),
          ),
        );

        // Editing 20 Dec under original link `orig` finds `s17` via remembered split mapping!
        mocks.updateMeeting.mockClear();
        const edit20 = { ...draft, startDate: '2026-12-20T11:00:00.000Z', recurrence: split };
        expect(await updateFromDraft('orig', edit20, { scope: 'single', occurrenceStart: '2026-12-20T10:00:00.000Z' })).toEqual({
          ok: true,
        });
        expect(mocks.updateMeeting).toHaveBeenCalledWith('cloud.tixeo.com', { xsrf: 'xsrf-1' }, 's20', expect.anything());
      });
    });

    it('gives a meeting-specific message when GET/DELETE returns 404', async () => {
      mocks.deleteMeeting.mockRejectedValueOnce(new ApiError({ kind: 'not-found', status: 404, endpoint: '/meetings/m1' }));

      const answer = await deleteById('m1');
      expect(answer).toEqual({
        ok: false,
        reason: 'error',
        message: fr.service.meetingNotFound,
      });
    });

    it('fails cleanly when createMeeting answers without a join URL', async () => {
      mocks.listProfiles.mockResolvedValueOnce({ profiles: [{ id: 'p1', isDefault: true }] });
      mocks.createMeeting.mockResolvedValueOnce({ id: 'm1' });

      const answer = await createFromDraft(draft);
      expect(answer).toEqual({
        ok: false,
        reason: 'error',
        message: fr.service.noLink,
        retryable: true,
      });
    });

    it('rejects untrusted meeting URLs and malformed id/pinCode/shortId from createMeeting', async () => {
      const validUrl = 'https://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001';
      const badUrls = [
        'javascript:alert(1)',
        'http://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001',
        'https://evil.example/meet/meeting/join?umi=00000000000000000000000000000001',
        'https://cloud.tixeo.com:8443/meet/meeting/join?umi=00000000000000000000000000000001',
        'https://user:pass@cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001',
        'https://cloud.tixeo.com/meet/meeting/join?umi=1\nInjected: line',
        123,
      ];
      for (const url of badUrls) {
        mocks.listProfiles.mockResolvedValueOnce({ profiles: [{ id: 'p1', isDefault: true }] });
        mocks.createMeeting.mockResolvedValueOnce({ id: 'm1', url });
        expect(await createFromDraft(draft), String(url)).toEqual({
          ok: false,
          reason: 'error',
          message: fr.service.noLink,
          retryable: true,
        });
      }

      const badPayloads = [
        { id: 42, url: validUrl },
        { id: '../x', url: validUrl },
        { id: 'm1\nline', url: validUrl },
        { id: 'm1', url: validUrl, pinCode: '1234\nEvil' },
        { id: 'm1', url: validUrl, pinCode: 123456 },
        { id: 'm1', url: validUrl, shortId: '987\r\nEvil' },
        { id: 'm1', url: validUrl, shortId: { raw: '987' } },
      ];
      for (const payload of badPayloads) {
        mocks.listProfiles.mockResolvedValueOnce({ profiles: [{ id: 'p1', isDefault: true }] });
        mocks.createMeeting.mockResolvedValueOnce(payload);
        expect(await createFromDraft(draft), JSON.stringify(payload)).toEqual({
          ok: false,
          reason: 'error',
          message: fr.service.unexpectedResponse,
          retryable: true,
        });
      }
    });

    it('never deletes or updates when both me.email and creator email are empty or absent', async () => {
      mocks.getMe.mockResolvedValue({ email: '' });
      mocks.getMeeting.mockResolvedValue({
        id: 'm1',
        startDate: draft.startDate,
        duration: 30,
        state: 'SCHEDULED',
        creator: { email: '' },
      });

      expect(await deleteForDeletedEvent('m1', undefined, 'fr', 'cloud.tixeo.com', draft.startDate)).toEqual({
        ok: true,
        deleted: false,
      });
      expect(await updateFromDraft('m1', draft, undefined, 'fr', 'cloud.tixeo.com', draft.startDate)).toEqual({
        ok: false,
        reason: 'error',
        message: fr.service.notOwner,
      });

      mocks.listOccurrences.mockResolvedValue([
        { id: 'm1', startDateTime: draft.startDate, duration: 30, state: 'SCHEDULED', creatorEmail: '' },
      ]);
      expect(
        await deleteForDeletedEvent('m1', { scope: 'single', occurrenceStart: draft.startDate }, 'fr', 'cloud.tixeo.com'),
      ).toEqual({
        ok: true,
        deleted: false,
      });

      mocks.getMe.mockResolvedValue({});
      mocks.listOccurrences.mockResolvedValue([
        { id: 'm1', startDateTime: draft.startDate, duration: 30, state: 'SCHEDULED' },
      ]);
      expect(
        await updateFromDraft('m1', draft, { scope: 'single', occurrenceStart: draft.startDate }, 'fr', 'cloud.tixeo.com'),
      ).toEqual({
        ok: true,
        skipped: true,
        notice: UPDATE_NOTICES.notFound,
      });

      expect(mocks.deleteMeeting).not.toHaveBeenCalled();
      expect(mocks.updateMeeting).not.toHaveBeenCalled();
    });
  });
});
