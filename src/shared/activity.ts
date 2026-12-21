// The journal of the last Tixeo operations, shown in the popup.
//
// A successful update says nothing in Proton, and a message missed over
// Proton leaves no trace: the popup keeps the last operations the background
// ran, and how each one went. Kept in storage.session (the browser session,
// read only by the extension's own pages and worker): titles are the user's
// own, they do not outlive the browser.

/** How many entries are kept. */
export const ACTIVITY_LIMIT = 20;

/** What was asked of Tixeo. */
export type ActivityOperation = 'create' | 'update' | 'delete';

/**
 * How it went: `done`; `partial` when Tixeo applied part of the change;
 * `skipped` when the meeting was left alone on purpose, with a reason;
 * `signed-out`; `failed`.
 */
export type ActivityOutcome = 'done' | 'partial' | 'skipped' | 'signed-out' | 'failed';

export interface ActivityEntry {
  /** When it ended, in ms. */
  readonly at: number;
  readonly operation: ActivityOperation;
  readonly outcome: ActivityOutcome;
  readonly server: string;
  /** The meeting's id, when known: a later entry finds its title by it. */
  readonly meetingId?: string;
  /** The event's title, when known. */
  readonly subject?: string;
  /** What the user was told (a refusal, a notice), in the language of the tab that asked. */
  readonly message?: string;
}

/** What the background answered, as far as the journal is concerned. */
export type Answer =
  | { readonly ok: true; readonly notice?: string; readonly deleted?: boolean; readonly skipped?: boolean }
  | { readonly ok: false; readonly reason: 'signed-out' | 'error'; readonly message: string };

/**
 * The entry for an operation, or null when there is nothing to tell: a
 * deleted event whose meeting was left alone without a word (someone else's,
 * already over, already gone) is not the user's business.
 */
export function entryFor(
  operation: ActivityOperation,
  answer: Answer,
  context: { readonly at: number; readonly server: string; readonly meetingId?: string; readonly subject?: string },
): ActivityEntry | null {
  const base = {
    at: context.at,
    operation,
    server: context.server,
    ...(context.meetingId === undefined ? {} : { meetingId: context.meetingId }),
    ...(context.subject === undefined || context.subject.trim() === '' ? {} : { subject: context.subject.trim() }),
  };
  if (!answer.ok) {
    return { ...base, outcome: answer.reason === 'signed-out' ? 'signed-out' : 'failed', message: answer.message };
  }
  if (answer.notice !== undefined) {
    const skipped = answer.skipped === true || answer.deleted === false;
    return { ...base, outcome: skipped ? 'skipped' : 'partial', message: answer.notice };
  }
  if (answer.deleted === false || answer.skipped === true) return null;
  return { ...base, outcome: 'done' };
}

/**
 * The journal with `entry` first, the oldest dropped past the limit. A
 * deletion knows only the meeting's id: it takes the title of the last entry
 * about the same meeting, when there is one.
 */
export function withEntry(journal: readonly ActivityEntry[], entry: ActivityEntry): ActivityEntry[] {
  let next = entry;
  if (next.subject === undefined && next.meetingId !== undefined) {
    const id = next.meetingId.toLowerCase();
    const earlier = journal.find(
      (item) => item.server === next.server && item.meetingId?.toLowerCase() === id && item.subject !== undefined,
    );
    if (earlier?.subject !== undefined) next = { ...next, subject: earlier.subject };
  }
  return [next, ...journal].slice(0, ACTIVITY_LIMIT);
}

/** What was stored, kept to well-formed entries (storage is not typed). */
export function readJournal(value: unknown): ActivityEntry[] {
  if (!Array.isArray(value)) return [];
  const operations: readonly string[] = ['create', 'update', 'delete'];
  const outcomes: readonly string[] = ['done', 'partial', 'skipped', 'signed-out', 'failed'];
  return value.filter((item): item is ActivityEntry => {
    if (typeof item !== 'object' || item === null) return false;
    const record = item as Record<string, unknown>;
    return (
      typeof record.at === 'number' &&
      Number.isFinite(record.at) &&
      typeof record.server === 'string' &&
      typeof record.operation === 'string' &&
      operations.includes(record.operation) &&
      typeof record.outcome === 'string' &&
      outcomes.includes(record.outcome) &&
      (record.subject === undefined || typeof record.subject === 'string') &&
      (record.message === undefined || typeof record.message === 'string') &&
      (record.meetingId === undefined || typeof record.meetingId === 'string')
    );
  });
}

/** Whether the journal has something the user should look at: its latest entry did not go through. */
export function needsAttention(journal: readonly ActivityEntry[]): boolean {
  const last = journal[0];
  return last !== undefined && last.outcome !== 'done';
}

/** Relative time ("3 min ago", "yesterday"...) in the locale's words; "just now" under a minute. */
export function ago(at: number, now: number, locale: string, justNow: string): string {
  const seconds = Math.round((now - at) / 1000);
  if (seconds < 60) return justNow;
  const format = (value: number, unit: Intl.RelativeTimeFormatUnit): string => {
    try {
      return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-value, unit);
    } catch {
      return `-${value} ${unit}`;
    }
  };
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return format(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return format(hours, 'hour');
  return format(Math.floor(hours / 24), 'day');
}
