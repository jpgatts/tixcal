// Deciding when the Tixeo meeting must follow the Proton event.
//
// The content script keeps, for the open editor, the draft the meeting was last
// aligned with. On save it reads the form again and patches the meeting only if
// something Tixeo holds has changed. Pure, so the decision is testable.

import type { MeetingDraft } from '../shared/messages';
import { meetingSubject } from '../tixeo/meeting-request';

export type ChangedField = 'time' | 'subject' | 'attendees' | 'recurrence';

/** Which parts of the Tixeo meeting differ between `baseline` and `current`. */
export function changedFields(baseline: MeetingDraft, current: MeetingDraft): ChangedField[] {
  const fields: ChangedField[] = [];
  if (
    Date.parse(baseline.startDate) !== Date.parse(current.startDate) ||
    baseline.durationMinutes !== current.durationMinutes ||
    baseline.timeZone !== current.timeZone
  ) {
    fields.push('time');
  }
  if (meetingSubject(baseline) !== meetingSubject(current)) {
    fields.push('subject');
  }
  if (attendeeKey(baseline) !== attendeeKey(current)) {
    fields.push('attendees');
  }
  if (
    (baseline.recurrence ?? '') !== (current.recurrence ?? '') ||
    // The same RRULE may end differently once counted from the series' start
    // (an "after N occurrences" rule that lands on the date an "on date" rule had).
    baseline.recurrenceCount !== current.recurrenceCount
  ) {
    fields.push('recurrence');
  }
  return fields;
}

/** Whether the Tixeo meeting would differ from one built from `current`. */
export function draftChanged(baseline: MeetingDraft, current: MeetingDraft): boolean {
  return changedFields(baseline, current).length > 0;
}

function attendeeKey(draft: MeetingDraft): string {
  return [...new Set(draft.attendeesEmails.map((email) => email.trim().toLowerCase()).filter((e) => e !== ''))]
    .sort()
    .join('\n');
}
