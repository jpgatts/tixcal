// What a PATCH did not apply.
//
// Measured on cloud.tixeo.com 18.2.1, 2026-12-10: on a meeting in the
// `STARTED` state, a PATCH changing the subject and adding an attendee answers
// 200; the attendee is added, the subject silently stays. So success is
// checked field by field against the meeting the server sends back.

import { messagesFor } from '../shared/i18n';
import type { MeetingCreateRequest, MeetingInformation } from './types';

export type UnappliedField = 'subject' | 'startDate' | 'duration';

export function unappliedFields(sent: MeetingCreateRequest, kept: MeetingInformation): UnappliedField[] {
  const fields: UnappliedField[] = [];
  if (sent.subject !== undefined && typeof kept.subject === 'string' && sent.subject !== kept.subject) {
    fields.push('subject');
  }
  if (sent.startDate !== undefined && typeof kept.startDate === 'string') {
    const sentAt = Date.parse(sent.startDate);
    const keptAt = Date.parse(kept.startDate);
    if (Number.isFinite(sentAt) && Number.isFinite(keptAt) && sentAt !== keptAt) {
      fields.push('startDate');
    }
  }
  if (
    sent.duration !== undefined &&
    typeof kept.duration === 'number' &&
    Number.isFinite(kept.duration) &&
    sent.duration !== kept.duration
  ) {
    fields.push('duration');
  }
  return fields;
}

/** The sentence shown when the server kept some fields as they were, in `lang`. */
export function unappliedMessage(
  fields: readonly UnappliedField[],
  started: boolean,
  lang: string | undefined,
): string | null {
  if (fields.length === 0) return null;
  const texts = messagesFor(lang).update;
  const names = fields.map((field) => texts.fields[field]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ${texts.and} ${names[names.length - 1]}`;
  return texts.unapplied(list ?? '', started);
}

/**
 * Whether Tixeo still lets the meeting be edited. Tixeo refuses to modify a
 * meeting that is over (the user's account of the product; the API only lists
 * 1021 for a delete of a started or finished meeting), so the extension does
 * not try. A meeting still running past its planned end is `STARTED`, which is
 * left to the field-by-field check above.
 */
export function meetingIsOver(meeting: MeetingInformation, now: number): boolean {
  if (meeting.state === 'STOPPED' || meeting.state === 'WAITING_TO_END') return true;
  if (meeting.state === 'STARTED') return false;
  if (typeof meeting.startDate !== 'string' || typeof meeting.duration !== 'number' || !Number.isFinite(meeting.duration)) {
    return false;
  }
  const start = Date.parse(meeting.startDate);
  if (Number.isNaN(start)) return false;
  return start + meeting.duration * 60_000 <= now;
}
