// Whether a Proton event is the user's own, before its Tixeo meeting follows it.
//
// The meeting an event carries is read from its description, which whoever
// wrote the event controls: an invitation received from anyone — an attendee
// of one of the user's meetings, say — may carry the block of that meeting,
// at its very time. Tixeo's checks (the meeting is the user's, it starts when
// the event does) cannot tell such a copy from the user's own event; Proton
// can. So a meeting only follows an event the user organizes: one without an
// organizer (a personal event, not an invitation) or whose organizer is one of
// the user's addresses — Proton's own verdict, read from its state
// (src/proton/react-model.ts `findEventRole`).

import type { EventRole } from './react-model';

/** `other`: someone else's invitation; `unknown`: Proton's state could not be read. */
export type Ownership = 'own' | 'other' | 'unknown';

export function ownershipOf(role: EventRole | null): Ownership {
  if (role === null) return 'unknown';
  if (!role.organizer) return 'own';
  return role.isOrganizer ? 'own' : 'other';
}
