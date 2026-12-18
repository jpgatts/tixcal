import { describe, expect, it } from 'vitest';
import type { MeetingEdits } from '../../src/tixeo/meeting-update';
import { toUpdateRequest } from '../../src/tixeo/meeting-update';
import type { MeetingInformation } from '../../src/tixeo/types';

/** A meeting as the server reports one: no attendee e-mails, `mode` not `meetingMode`. */
function meeting(overrides: Partial<MeetingInformation> = {}): MeetingInformation {
  return {
    id: 'm-1',
    subject: 'Weekly sync',
    startDate: '2026-10-01T09:00:00Z',
    duration: 60,
    timeZone: 'Europe/Paris',
    mode: 'MEETING',
    options: ['WEB', 'PIN_CODE'],
    audioOnly: false,
    description: 'Agenda in the invite',
    profileId: 'p-1',
    pinCode: '482913',
    url: 'https://cloud.tixeo.com/join/abc',
    // Every real read carries one, and it is the guarantee that
    // organizersEmails — which the server refuses to let go empty — can be
    // filled even when no attendee is flagged as an organizer.
    creator: { email: 'jp@example.com' },
    ...overrides,
  };
}

/**
 * Narrows the union at the call site. A test that meant to build a payload and
 * got a blocker fails on this assertion rather than on a property access.
 */
function built(meetingInfo: MeetingInformation, edits: MeetingEdits) {
  const result = toUpdateRequest(meetingInfo, edits);
  if (!result.ok) throw new Error(`expected a payload, got blocker ${result.blocker}`);
  return result;
}

describe('toUpdateRequest', () => {
  it('restates the whole meeting, not just the edit', () => {
    // A partial PATCH is refused outright by the server (code 1004), so the
    // payload has to carry everything the meeting already had.
    const { request } = built(meeting(), { subject: 'Renamed', sendEmail: true });
    expect(request).toMatchObject({
      subject: 'Renamed',
      startDate: '2026-10-01T09:00:00Z',
      duration: 60,
      timeZone: 'Europe/Paris',
      meetingMode: 'MEETING',
      description: 'Agenda in the invite',
      profileId: 'p-1',
      sendEmail: true,
      // Both restated because collections are replaced: omitting either clears it.
      options: ['WEB', 'PIN_CODE'],
      organizersEmails: ['jp@example.com'],
    });
  });

  // The popup dropped its "Audio only" control on 2026-09-07. The field did not
  // go anywhere: it is the server's, other Tixeo clients set it, and an edit
  // made here must not be how it gets silently turned off. So it is echoed
  // from the meeting, and there is no `audioOnly` on MeetingEdits for a caller
  // to override it with.
  it('carries the meeting’s own audioOnly through an edit that never mentions it', () => {
    expect(
      built(meeting({ audioOnly: true }), { subject: 'Renamed', sendEmail: false }).request,
    ).toMatchObject({ audioOnly: true });
    expect(built(meeting({ audioOnly: false }), { sendEmail: false }).request).toMatchObject({
      audioOnly: false,
    });
  });

  it('says nothing about audioOnly when the meeting does not', () => {
    // Absent, not `false`: writing a default would be this plugin deciding a
    // setting it deliberately stopped offering.
    // Deleted rather than set to `undefined`: under exactOptionalPropertyTypes
    // those are different things, and "the server never sent the field" is the
    // one being tested.
    const withoutAudioOnly = meeting();
    delete withoutAudioOnly.audioOnly;
    const { request } = built(withoutAudioOnly, { sendEmail: false });
    expect('audioOnly' in request).toBe(false);
  });

  it('renames mode to meetingMode', () => {
    const { request } = built(meeting(), { sendEmail: false });
    expect(request.meetingMode).toBe('MEETING');
    expect('mode' in request).toBe(false);
  });

  it('carries no response-only fields into the request', () => {
    const { request } = built(meeting(), { sendEmail: false });
    for (const key of ['id', 'url', 'pinCode', 'shortId', 'state', 'attendees']) {
      expect(key in request).toBe(false);
    }
  });

  it('keeps the PIN through the options list rather than a pin field', () => {
    const { request } = built(meeting(), { sendEmail: false });
    expect(request.options).toContain('PIN_CODE');
  });

  it('omits undefined fields instead of sending them null', () => {
    const { request } = built(
      { id: 'm-2', subject: 'Bare', profileId: 'p-1', creator: { email: 'jp@example.com' } },
      { sendEmail: false },
    );
    // The two participant arrays are always present: they are replaced
    // collections, so absent would mean "empty" rather than "unchanged".
    expect(Object.keys(request).sort()).toEqual([
      'attendeesEmails',
      'organizersEmails',
      'profileId',
      'sendEmail',
      'subject',
    ]);
  });

  it('handles explicit TMMS null fields without crashing or echoing nulls', () => {
    const withNulls = {
      id: 'm-null',
      subject: 'With nulls',
      startDate: '2026-10-01T09:00:00Z',
      duration: null,
      description: null,
      recurrence: null,
      options: null,
      profileId: null,
      attendees: null,
      creator: { email: null },
    } as unknown as MeetingInformation;
    // Creator email is null and no organizer flag: blocks cleanly instead of crashing.
    expect(toUpdateRequest(withNulls, { sendEmail: false })).toMatchObject({
      ok: false,
      blocker: 'organizer-unrecoverable',
    });
    // With a valid creator, nulls are omitted rather than echoed or crashing on spread.
    const { request, warnings } = built(
      { ...withNulls, creator: { email: 'jp@example.com' } },
      { sendEmail: false },
    );
    expect(warnings).toContain('profile-unknown');
    expect('recurrence' in request).toBe(false);
    expect('options' in request).toBe(false);
    expect('duration' in request).toBe(false);
    expect('description' in request).toBe(false);
    expect('profileId' in request).toBe(false);
    expect(request.attendeesEmails).toEqual([]);
    expect(request.organizersEmails).toEqual(['jp@example.com']);
  });

  it('requires sendEmail to be stated and passes it through', () => {
    expect(built(meeting(), { sendEmail: false }).request.sendEmail).toBe(false);
    expect(built(meeting(), { sendEmail: true }).request.sendEmail).toBe(true);
  });

  it('warns when the read carried no profileId, without blocking', () => {
    // The key is deleted rather than set to `undefined`: exactOptionalPropertyTypes
    // makes those genuinely different types, and absent is what a server that
    // does not echo the profile actually sends.
    const withoutProfile = meeting();
    delete withoutProfile.profileId;
    const { request, warnings } = built(withoutProfile, { sendEmail: false });
    expect(warnings).toContain('profile-unknown');
    expect('profileId' in request).toBe(false);
  });

  describe('attendees, which the response gives back as userKey rather than email', () => {
    it('takes an explicit list as authoritative', () => {
      const { request, warnings } = built(meeting({ attendees: [{ userKey: 'opaque-key-1' }] }), {
        attendeesEmails: ['bob@example.com'],
        sendEmail: true,
      });
      expect(request.attendeesEmails).toEqual(['bob@example.com']);
      expect(warnings).toEqual([]);
    });

    it('treats an explicitly empty list as "remove everyone"', () => {
      const { request } = built(meeting({ attendees: [{ userKey: 'a@b.com' }] }), {
        attendeesEmails: [],
        sendEmail: true,
      });
      expect(request.attendeesEmails).toEqual([]);
    });

    it('recovers addresses from userKey, splitting the organizer out', () => {
      // On cloud.tixeo.com userKey is an address and the organizer is listed
      // among the attendees with organizer: true — a meeting created with one
      // attendee reads back two entries.
      const { request, warnings } = built(
        meeting({
          attendees: [
            { userKey: 'alice@example.com', organizer: true },
            { userKey: 'bob@example.com' },
          ],
          creator: { email: 'alice@example.com' },
        }),
        { sendEmail: false },
      );
      expect(request.attendeesEmails).toEqual(['bob@example.com']);
      expect(request.organizersEmails).toEqual(['alice@example.com']);
      expect(warnings).toEqual([]);
    });

    it('keeps co-organizers instead of collapsing to the creator', () => {
      // The array is replaced wholesale, so taking creator.email alone would
      // demote every co-organizer on an edit that never touched participants.
      const { request } = built(
        meeting({
          attendees: [
            { userKey: 'alice@example.com', organizer: true },
            { userKey: 'carol@example.com', organizer: true },
            { userKey: 'bob@example.com' },
          ],
          creator: { email: 'alice@example.com' },
        }),
        { sendEmail: false },
      );
      expect(request.organizersEmails).toEqual(['alice@example.com', 'carol@example.com']);
    });

    it('unions the creator in when no attendee is flagged as organizer', () => {
      const { request } = built(meeting({ attendees: [{ userKey: 'bob@example.com' }] }), {
        sendEmail: false,
      });
      expect(request.organizersEmails).toEqual(['jp@example.com']);
      expect(request.attendeesEmails).toEqual(['bob@example.com']);
    });

    it('does not list the creator twice when they are also flagged', () => {
      const { request } = built(
        meeting({
          attendees: [{ userKey: 'JP@Example.com', organizer: true }],
          creator: { email: 'jp@example.com' },
        }),
        { sendEmail: false },
      );
      expect(request.organizersEmails).toEqual(['JP@Example.com']);
    });

    it('refuses to build when no organizer address can be produced', () => {
      // The server will not let a meeting end up organizer-less, so there is no
      // payload to send — not even for a subject change.
      const orphan = meeting({ attendees: [{ userKey: 'bob@example.com' }] });
      delete orphan.creator;
      const result = toUpdateRequest(orphan, { sendEmail: false });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.blocker).toBe('organizer-unrecoverable');
    });

    it('refuses to build anything when no userKey is an address', () => {
      // Not a warning: the participant list is mandatory, so there is no
      // payload to send. Omitting it is refused and emptying it removes people.
      const result = toUpdateRequest(
        meeting({ attendees: [{ userKey: 'opaque-1' }, { userKey: 'opaque-2' }] }),
        { sendEmail: false },
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.blocker).toBe('attendees-unrecoverable');
      expect(result).toMatchObject({ recovered: 0, total: 2 });
    });

    it('refuses to send a half-recovered list, and says how far it got', () => {
      const result = toUpdateRequest(
        meeting({ attendees: [{ userKey: 'alice@example.com' }, { userKey: 'opaque-2' }] }),
        { sendEmail: false },
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.blocker).toBe('attendees-partial');
      expect(result).toMatchObject({ recovered: 1, total: 2 });
    });

    it('sends an empty list when the meeting has no attendees at all', () => {
      const { request, warnings } = built(meeting({ attendees: [] }), { sendEmail: false });
      expect(request.attendeesEmails).toEqual([]);
      expect(request.organizersEmails).toEqual(['jp@example.com']);
      expect(warnings).toEqual([]);
    });

    it('does not mistake a name or a bare handle for an address', () => {
      const result = toUpdateRequest(
        meeting({ attendees: [{ userKey: 'Alice Martin', fullname: 'Alice Martin' }] }),
        { sendEmail: false },
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.blocker).toBe('attendees-unrecoverable');
    });
  });

  it('passes updateAllAfter through only when stated', () => {
    expect('updateAllAfter' in built(meeting(), { sendEmail: false }).request).toBe(false);
    expect(
      built(meeting(), { sendEmail: false, updateAllAfter: true }).request.updateAllAfter,
    ).toBe(true);
  });
});

/**
 * `onBehalfOfEmail` is documented in the spec itself as "Only honored on create
 * and validate; ignored on update", and the Outlook add-in carries the same
 * sentence as a comment. So an update must never carry it: sending it would look
 * like a re-assignment that silently does nothing, and a user who thought they
 * had moved a meeting to somebody else would have no way to tell.
 *
 * Pinned rather than trusted to the type: `MeetingEdits` has no such field, and
 * this asserts that stays true — a future edit adding one would break here
 * rather than shipping a field the server discards.
 */
describe('an update never re-assigns whose meeting it is', () => {
  it('omits onBehalfOfEmail even when the meeting was created on someone’s behalf', () => {
    const built = toUpdateRequest(
      {
        id: 'm1',
        subject: 'Board review',
        startDate: '2026-09-14T09:00:00.000Z',
        duration: 60,
        profileId: 'p1',
        options: ['WEB'],
        creator: { email: 'ceo@tixeo.com' },
        delegate: { email: 'alice@tixeo.com' },
        attendees: [{ userKey: 'ceo@tixeo.com', organizer: true }],
      },
      { sendEmail: false, subject: 'Board review, moved' },
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request).not.toHaveProperty('onBehalfOfEmail');
  });
});

/**
 * The series flag rides in the update body, so it has to survive the mapping —
 * and it has to stay absent when the caller says nothing, because a `false`
 * would be a decision about a series that the caller did not make.
 */
describe('updateAllAfter', () => {
  const meeting: MeetingInformation = {
    id: 'm1',
    subject: 'Weekly',
    startDate: '2026-09-14T09:00:00.000Z',
    duration: 60,
    profileId: 'p1',
    options: ['WEB'],
    recurrence: 'FREQ=WEEKLY;BYDAY=MO;',
    creator: { email: 'alice@tixeo.com' },
    attendees: [{ userKey: 'alice@tixeo.com', organizer: true }],
  };

  it('is carried through when the caller sets it', () => {
    const built = toUpdateRequest(meeting, { sendEmail: false, updateAllAfter: true });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request.updateAllAfter).toBe(true);
  });

  it('is omitted, not defaulted, when the caller says nothing', () => {
    const built = toUpdateRequest(meeting, { sendEmail: false });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request).not.toHaveProperty('updateAllAfter');
  });

  /**
   * `recurrence` is a replaced field like the collections, so an update that
   * omits it un-repeats a repeating meeting. Restating the meeting's own rule is
   * therefore load-bearing rather than defensive.
   */
  it('restates the meeting’s own recurrence when the edit does not change it', () => {
    const built = toUpdateRequest(meeting, { sendEmail: false, subject: 'Renamed' });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request.recurrence).toBe('FREQ=WEEKLY;BYDAY=MO;');
  });
});
