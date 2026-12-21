import { readEventJoin } from '@/src/proton/frequency-reader';
import { parseMeetingLink } from '@/src/proton/meeting-text';
import { showToast } from '@/src/proton/toast';
import { isAlive } from './lifecycle';
import { openTixeoActions, runDelete } from './meeting-calls';
import { texts } from './page';

// Before deleting the meeting of an editor that closed without a save seen:
// is the event in the calendar all the same? Then it was saved, unseen (Proton
// has changed how it saves), and its meeting is kept, with a word.
//
// Looked for in the blocks of the grid, through Proton's state
// (src/proton/react-model.ts `findEventJoin`), now and once more a moment
// later, the grid drawing the saved event after the editor has gone. An event
// outside the view shown is not found: the meeting is deleted, as before.

/** The blocks of the week, day and month views. */
const BLOCKS = '.calendar-eventcell, .calendar-dayeventcell';
/** How long the grid is given to draw the saved event. */
export const SAVED_CHECK_MS = 1_500;

/** Whether an event of the grid carries this meeting's link. */
export function eventInGrid(meetingId: string, root: ParentNode = document): boolean {
  const wanted = meetingId.toLowerCase();
  for (const block of root.querySelectorAll(BLOCKS)) {
    const link = readEventJoin(block)?.link;
    if (link === null || link === undefined) continue;
    const umi = parseMeetingLink(link)?.id;
    if (umi === wanted) return true;
  }
  return false;
}

const pendingChecks = new Set<number>();

function scheduleCheck(run: () => void): void {
  const timer = window.setTimeout(() => {
    pendingChecks.delete(timer);
    if (isAlive()) run();
  }, SAVED_CHECK_MS);
  pendingChecks.add(timer);
}

/** Cancels every pending saved-check timer (the script is going away). */
export function cancelSavedChecks(): void {
  for (const timer of pendingChecks) window.clearTimeout(timer);
  pendingChecks.clear();
}

/** Deletes the meeting of an abandoned editor, unless its event turns out to be saved. */
export function deleteUnlessSaved(
  id: string,
  series: boolean,
  remove: (id: string, series: boolean) => void = (meeting, all) => runDelete(meeting, 'abandoned', all),
  wait: (run: () => void) => void = scheduleCheck,
): void {
  if (!isAlive() || keptIfSaved(id)) return;
  wait(() => {
    if (!isAlive()) return;
    if (!keptIfSaved(id)) remove(id, series);
  });
}

function keptIfSaved(id: string): boolean {
  if (!eventInGrid(id)) return false;
  console.warn(`[tixeo] meeting ${id} kept: its event is in the calendar, though no save was seen`);
  const notice = texts().page.savedUnseen;
  const actions = openTixeoActions(notice, id);
  showToast('warn', notice, ...(actions.length > 0 ? [{ actions }] : []));
  return true;
}
