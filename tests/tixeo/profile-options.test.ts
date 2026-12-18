import { describe, expect, it } from 'vitest';
import type { AccessKey } from '../../src/tixeo/profile-options';
import {
  accessOptions,
  applyDependencies,
  defaultSelection,
  fromApiOptions,
  initialSelection,
  isForcedByPinCode,
  MEETING_MODES,
  preferredProfile,
  selectionFor,
  toApiOptions,
} from '../../src/tixeo/profile-options';
import type { MeetingOptions, UserProfile } from '../../src/tixeo/types';

const on = { enabled: true, value: true };
const off = { enabled: true, value: false };
const forbidden = { enabled: false, value: false };

function profile(meetingOptions: MeetingOptions): UserProfile {
  return { id: 'p1', name: 'Default', isDefault: true, meetingOptions };
}

function keysOf(options: readonly { key: AccessKey; available: boolean }[]): AccessKey[] {
  return options.filter((option) => option.available).map((option) => option.key);
}

describe('accessOptions', () => {
  it('offers exactly what the profile enables', () => {
    const options = accessOptions(profile({ pinCode: on, web: on, pstn: forbidden }));
    expect(keysOf(options)).toEqual(['pinCode', 'web']);
  });

  it('always renders every option, so an unavailable one shows its reason', () => {
    const options = accessOptions(profile({ web: on, sip: forbidden }));
    expect(options.map((option) => option.key)).toEqual(['pinCode', 'web', 'pstn', 'sip', 'waitingRoomAutoApprove']);
    const sip = options.find((option) => option.key === 'sip');
    expect(sip?.available).toBe(false);
    expect(sip?.unavailableReason).toBe('Requires feature Incoming SIP');
  });

  it('takes the initial state from the profile value, not from availability', () => {
    const options = accessOptions(profile({ web: on, pstn: off }));
    expect(options.find((option) => option.key === 'web')?.initial).toBe(true);
    expect(options.find((option) => option.key === 'pstn')?.initial).toBe(false);
  });

  it('never marks an unavailable option as initially on', () => {
    // A profile that says "you may not use this, and its default is true" is
    // contradictory; availability has to win or the form pre-ticks a box the
    // server will refuse.
    const options = accessOptions(profile({ web: on, pstn: { enabled: false, value: true } }));
    expect(options.find((option) => option.key === 'pstn')?.initial).toBe(false);
  });

  it('does not let the platform settings veto what the profile allows', () => {
    // Regression guard. cloud.tixeo.com (TMMS 18.1.1) answers `webRtc: false`
    // on GET /settings/WEB/public for a profile whose `web.enabled` is true and
    // whose features include Gateway_WebRTC. An earlier version treated that
    // boolean as a kill switch and greyed out an access the account holds.
    const options = accessOptions(profile({ pinCode: on, web: on, pstn: on }));
    expect(keysOf(options)).toEqual(['pinCode', 'web', 'pstn']);
  });

  it('falls back to web access when the profile reports no options at all', () => {
    // Undocumented whether every TMMS populates meetingOptions. An empty form
    // would be worse than the known-good default the prototype has been using.
    const options = accessOptions({ id: 'p1' });
    expect(keysOf(options)).toEqual(['web']);
    expect(options.find((option) => option.key === 'web')?.initial).toBe(true);
  });

  it('falls back the same way when meetingOptions is empty or null', () => {
    expect(keysOf(accessOptions(profile({})))).toEqual(['web']);
    expect(keysOf(accessOptions({ id: 'p1', meetingOptions: null as unknown as MeetingOptions }))).toEqual(['web']);
  });

  it('honours a profile where the admin explicitly disabled every option', () => {
    const options = accessOptions(profile({ web: forbidden, pstn: forbidden, sip: forbidden, pinCode: forbidden }));
    expect(keysOf(options)).toEqual([]);
  });
});

describe('initialSelection', () => {
  it('honours the options the profile flags on', () => {
    const options = accessOptions(profile({ web: on, pstn: off, sip: on }));
    expect([...initialSelection(options)].sort()).toEqual(['sip', 'web']);
  });

  it('ticks web access even when the profile value is false', () => {
    // cloud.tixeo.com returns `value: false` for every option, because
    // meetingOptions lists the subscription's accesses rather than curated
    // defaults. Web access is the floor a meeting should always offer.
    const options = accessOptions(profile({ pinCode: off, web: off, pstn: off, sip: off }));
    expect([...initialSelection(options)]).toEqual(['web']);
  });

  it('leaves web access off when the subscription does not include it', () => {
    const options = accessOptions(profile({ web: forbidden, pstn: on }));
    expect([...initialSelection(options)]).toEqual(['pstn']);
  });

  it('pulls in web access when the profile flags a PIN code on', () => {
    const options = accessOptions(profile({ pinCode: on, web: off }));
    expect([...initialSelection(options)].sort()).toEqual(['pinCode', 'web']);
  });

  it('is empty when the profile disables every option', () => {
    const options = accessOptions(profile({ web: forbidden, pstn: forbidden }));
    expect([...initialSelection(options)]).toEqual([]);
  });
});

describe('applyDependencies', () => {
  it('forces web access on whenever a PIN code is selected', () => {
    const options = accessOptions(profile({ pinCode: on, web: off }));
    const result = applyDependencies(new Set<AccessKey>(['pinCode']), options);
    expect([...result].sort()).toEqual(['pinCode', 'web']);
  });

  it('leaves the selection alone when web access is not available', () => {
    const options = accessOptions(profile({ pinCode: on, web: forbidden }));
    const result = applyDependencies(new Set<AccessKey>(['pinCode']), options);
    expect([...result]).toEqual(['pinCode']);
  });

  it('does not invent a PIN code from web access', () => {
    const options = accessOptions(profile({ pinCode: on, web: on }));
    const result = applyDependencies(new Set<AccessKey>(['web']), options);
    expect([...result]).toEqual(['web']);
  });
});

describe('isForcedByPinCode', () => {
  it('locks web access while a PIN code is selected', () => {
    expect(isForcedByPinCode(new Set<AccessKey>(['pinCode']), 'web')).toBe(true);
  });

  it('locks nothing else', () => {
    const selected = new Set<AccessKey>(['pinCode']);
    expect(isForcedByPinCode(selected, 'pinCode')).toBe(false);
    expect(isForcedByPinCode(selected, 'sip')).toBe(false);
  });

  it('leaves web access free when no PIN code is selected', () => {
    expect(isForcedByPinCode(new Set<AccessKey>(['web']), 'web')).toBe(false);
  });
});

describe('toApiOptions', () => {
  it('maps the selection to the API enum in declaration order', () => {
    const options = accessOptions(profile({ pinCode: on, web: on, pstn: on, sip: on }));
    const selected = new Set<AccessKey>(['sip', 'web', 'pinCode']);
    expect(toApiOptions(selected, options)).toEqual(['PIN_CODE', 'WEB', 'SIP_H323']);
  });

  it('drops a selected option the profile does not allow', () => {
    // Defence in depth: a stale selection must not reach the server.
    const options = accessOptions(profile({ web: on, pstn: forbidden }));
    expect(toApiOptions(new Set<AccessKey>(['web', 'pstn']), options)).toEqual(['WEB']);
  });

  it('is empty for an empty selection', () => {
    const options = accessOptions(profile({ web: on }));
    expect(toApiOptions(new Set<AccessKey>(), options)).toEqual([]);
  });
});

describe('preferredProfile', () => {
  it('prefers the default profile over the first one', () => {
    const profiles: UserProfile[] = [{ id: 'a' }, { id: 'b', isDefault: true }];
    expect(preferredProfile(profiles)?.id).toBe('b');
  });

  it('falls back to the first profile when none is flagged default', () => {
    expect(preferredProfile([{ id: 'a' }, { id: 'b' }])?.id).toBe('a');
  });

  it('returns undefined for an account with no profile', () => {
    expect(preferredProfile([])).toBeUndefined();
  });
});

describe('MEETING_MODES', () => {
  it('labels FUSION the way the Tixeo client does, not as "Fusion"', () => {
    expect(MEETING_MODES.find((mode) => mode.value === 'FUSION')?.label).toBe('Workspace');
  });

  it('covers every mode the API accepts', () => {
    expect(MEETING_MODES.map((mode) => mode.value)).toEqual(['MEETING', 'FUSION', 'CONFERENCE']);
  });
});

describe('fromApiOptions', () => {
  const permissive = accessOptions({
    id: 'p',
    meetingOptions: {
      web: { enabled: true, value: true },
      pinCode: { enabled: true, value: false },
      pstn: { enabled: true, value: false },
      sip: { enabled: true, value: false },
    },
  });
  const webOnly = accessOptions({
    id: 'p',
    meetingOptions: {
      web: { enabled: true, value: true },
      pinCode: { enabled: false, value: false },
      pstn: { enabled: false, value: false },
      sip: { enabled: false, value: false },
    },
  });

  it('maps the stored options back to their access keys', () => {
    expect([...fromApiOptions(['WEB', 'PSTN'], permissive)].sort()).toEqual(['pstn', 'web']);
  });

  it('is the inverse of toApiOptions', () => {
    const selected = fromApiOptions(['WEB', 'PIN_CODE'], permissive);
    expect(toApiOptions(selected, permissive).sort()).toEqual(['PIN_CODE', 'WEB']);
  });

  it('drops an option the profile does not offer', () => {
    // A ticked box the user cannot untick would misrepresent what is about to
    // be sent — and the meeting may predate the profile now selected.
    expect([...fromApiOptions(['WEB', 'PIN_CODE'], webOnly)]).toEqual(['web']);
  });

  it('still applies the PIN-implies-web rule', () => {
    expect([...fromApiOptions(['PIN_CODE'], permissive)].sort()).toEqual(['pinCode', 'web']);
  });

  it('reads an absent list as nothing selected', () => {
    expect([...fromApiOptions(undefined, permissive)]).toEqual([]);
    expect([...fromApiOptions([], permissive)]).toEqual([]);
  });
});

describe('defaultSelection', () => {
  it('ticks every access the profile allows, except the waiting room’s auto-approval', () => {
    // cloud.tixeo.com's Default profile, 2026-12-11: all allowed, all `value: false`.
    const cloud = accessOptions(profile({ pinCode: off, web: off, pstn: off, sip: off, waitingRoomAutoApprove: off }));
    expect([...defaultSelection(cloud)].sort()).toEqual(['pinCode', 'pstn', 'sip', 'web']);
  });

  it('leaves out what the profile does not allow', () => {
    // test.tixeo.com's Default profile: no phone, no SIP.
    const test = accessOptions(profile({ pinCode: off, web: off, pstn: forbidden, sip: forbidden }));
    expect([...defaultSelection(test)].sort()).toEqual(['pinCode', 'web']);
  });
});

describe('selectionFor', () => {
  const options = accessOptions(profile({ pinCode: off, web: off, pstn: off, sip: forbidden, waitingRoomAutoApprove: off }));

  it('is the default when the user chose nothing', () => {
    expect([...selectionFor(undefined, options)].sort()).toEqual(['pinCode', 'pstn', 'web']);
  });

  it('keeps the user’s choice, minus what the profile no longer allows, plus web for a PIN code', () => {
    expect([...selectionFor(['pinCode', 'sip', 'waitingRoomAutoApprove', 'bogus'], options)].sort()).toEqual([
      'pinCode',
      'waitingRoomAutoApprove',
      'web',
    ]);
  });

  it('keeps an empty choice', () => {
    expect([...selectionFor([], options)]).toEqual([]);
  });
});
