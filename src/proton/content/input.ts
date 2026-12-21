import { isSaveClick, isSaving, isSecondaryDialogCancel, promptAnswer, SELECTORS } from '@/src/proton/editor';
import { readRecurringScope } from '@/src/proton/frequency-reader';
import { forgetDeletion, noticeDeletion, noticeDeletionPrompt } from './deletion';
import { dispatch, followed, snapshot } from './follow';
import { cancelGridDragPrompt, confirmGridDragPrompt } from './grid-drag';

// The page's submits, clicks and keys, listened to in the capture phase, turned
// into events of the followed editor's session (and into deletions).

function insideEditor(target: EventTarget | null): boolean {
  return followed !== null && target instanceof Node && followed.editor.contains(target);
}

function confirmPrompt(prompt: Element): void {
  noticeDeletionPrompt(prompt);
  confirmGridDragPrompt(prompt);
  if (followed !== null && followed.session.pendingSave !== null) {
    const scope = readRecurringScope(prompt);
    if (scope !== null) dispatch({ type: 'scope', scope });
  }
}

export function onSubmit(event: Event): void {
  if (!event.isTrusted) return;
  const prompt = event.target instanceof Element ? event.target.closest(SELECTORS.prompt) : null;
  if (prompt !== null) {
    confirmPrompt(prompt);
    return;
  }
  if (followed === null || !insideEditor(event.target)) return;
  dispatch({ type: 'submitted', snapshot: snapshot(followed.editor) });
}

// Clicks and keys in the editor (except while Proton is busy saving), plus
// cancelling a stacked confirmation dialog (e.g. "Send invitations?")
// or pressing Escape anywhere.
export function onClick(event: MouseEvent): void {
  // A click made up by a script of the page (a fake card, a fake confirmation)
  // must not delete a meeting: only the user's own clicks count.
  if (!event.isTrusted) return;
  noticeDeletion(event);
  const answer = promptAnswer(event.target);
  if (answer !== null && event.target instanceof Element) {
    if (answer.answer === 'cancel') {
      cancelGridDragPrompt();
    } else {
      const prompt = event.target.closest(SELECTORS.prompt);
      if (prompt !== null) confirmGridDragPrompt(prompt);
    }
  }
  if (followed === null) return;
  if (insideEditor(event.target)) {
    if (isSaving(followed.editor)) return;
    // "Save": a save, as its `submit` will say too (if Proton still sends one).
    if (isSaveClick(event.target, followed.editor)) dispatch({ type: 'submitted', snapshot: snapshot(followed.editor) });
    else dispatch({ type: 'interacted' });
    return;
  }
  if (isSecondaryDialogCancel(event.target, followed.editor)) {
    dispatch({ type: 'interacted' });
    return;
  }
  // "Update" in "Which event would you like to update?":
  // which occurrences the pending save is for, read before the prompt goes.
  // (No radio when Proton offers a single choice: the bridge still reads it.)
  if (answer?.answer === 'confirm' && followed.session.pendingSave !== null && event.target instanceof Element) {
    const prompt = event.target.closest(SELECTORS.prompt);
    const scope = prompt === null ? null : readRecurringScope(prompt);
    if (scope !== null) dispatch({ type: 'scope', scope });
  }
}

export function onKeydown(event: KeyboardEvent): void {
  // As for clicks: a key made up by a script of the page counts for nothing
  // (it could make a saved editor look changed, so that closing it deletes).
  if (!event.isTrusted) return;
  // Escape closes Proton's confirmation without deleting.
  if (event.key === 'Escape') {
    forgetDeletion();
    cancelGridDragPrompt();
    if (followed !== null) dispatch({ type: 'interacted' });
    return;
  }
  if (event.key === 'Enter' && event.target instanceof Element) {
    const prompt = event.target.closest(SELECTORS.prompt);
    if (prompt !== null) {
      const answer = promptAnswer(event.target);
      if (answer?.answer === 'cancel') {
        forgetDeletion();
        cancelGridDragPrompt();
        if (followed !== null && isSecondaryDialogCancel(event.target, followed.editor)) {
          dispatch({ type: 'interacted' });
        }
        return;
      }
      confirmPrompt(prompt);
      return;
    }
  }
  if (followed === null) return;
  if (insideEditor(event.target) && !isSaving(followed.editor)) {
    dispatch({ type: 'interacted' });
  }
}
