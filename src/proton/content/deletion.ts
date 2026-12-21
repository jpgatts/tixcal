import { deleteClick, hasOpenPrompt, promptAnswer, SELECTORS } from '@/src/proton/editor';
import { readCardTimes, readOwnership, readRecurringScope, readViewZone } from '@/src/proton/frequency-reader';
import { meetingIdFrom, meetingServerFrom } from '@/src/proton/meeting-text';
import type { Ownership } from '@/src/proton/ownership';
import { hideToast, showToast } from '@/src/proton/toast';
import type { Request } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { followed } from './follow';
import { isAlive } from './lifecycle';
import { errorActions, formatShortDate, openTixeoActions } from './meeting-calls';
import { lang, texts } from './page';
import { noteLinkServer, serverField, serverOf } from './servers';
import { askSignIn } from './sign-in';

// ---- Deleting the event ---------------------------------------------------
//
// "Delete event" (card or edit form) only opens Proton's prompt; the
// meeting goes once the prompt is confirmed and has closed. Only for an event
// the user organizes (src/proton/ownership.ts): deleting or declining someone
// else's invitation never touches Tixeo, whatever link it carries. The
// background then reads the meeting and leaves alone one that is not the
// user's, has started or is over.

/** How long a click on "Delete" waits for its confirmation. */
const DELETE_ARMED_MS = 5 * 60_000;
/** Marks the notice we append to Proton's delete confirmation prompt. */
const DELETE_NOTE_MARK = 'data-tixcal-delete-note';

type Recurring = Extract<Request, { type: 'eventDeleted' }>['recurring'];

let deleting: {
  readonly id: string;
  readonly at: number;
  readonly occurrenceStart: string | null;
  /** Read at the click, while the card or the editor is still there. */
  readonly ownership: Ownership;
  /** True once Proton's confirmation prompt has been observed open. */
  promptSeen: boolean;
} | null = null;

let promptTimer: number | undefined;

function cancelPromptWait(): void {
  if (promptTimer !== undefined) {
    window.clearTimeout(promptTimer);
    promptTimer = undefined;
  }
}

function removeDeletionNote(): void {
  for (const node of document.querySelectorAll(`[${DELETE_NOTE_MARK}]`)) node.remove();
}

/** Disarms a click on "Delete" waiting for its confirmation and cancels any pending wait. */
export function forgetDeletion(): void {
  deleting = null;
  cancelPromptWait();
  removeDeletionNote();
}

/**
 * Tracks Proton's confirmation prompt across DOM changes: once the prompt has
 * appeared, notes inside it that TixCal will also delete the Tixeo meeting
 * (when the user organizes the event); once it closes without confirming
 * (e.g. clicking the backdrop), disarms `deleting` so a later unrelated prompt
 * cannot fire it.
 */
export function syncDeletionPrompt(): void {
  if (deleting === null) return;
  if (Date.now() - deleting.at > DELETE_ARMED_MS) {
    deleting = null;
    removeDeletionNote();
    return;
  }
  const prompt = document.querySelector(SELECTORS.prompt);
  if (prompt !== null) {
    deleting.promptSeen = true;
    if (deleting.ownership === 'own' && prompt.querySelector(`[${DELETE_NOTE_MARK}]`) === null) {
      const content = prompt.querySelector('.modal-two-content');
      if (content !== null) {
        const note = document.createElement('p');
        note.setAttribute(DELETE_NOTE_MARK, '');
        note.style.cssText = 'margin: 0.75rem 0 0; font-size: 0.875rem; line-height: 1.4; color: var(--text-weak, inherit);';
        note.textContent =
          prompt.querySelector('input[type="radio"]') !== null
            ? texts().page.deleteConfirmNoticeRecurring
            : texts().page.deleteConfirmNotice;
        content.append(note);
      }
    }
  } else if (deleting.promptSeen) {
    deleting = null;
  }
}

export function noticeDeletion(event: MouseEvent): void {
  const click = deleteClick(event.target, readViewZone, (card) => {
    const times = readCardTimes(card);
    return times === null ? null : new Date(times.start).toISOString();
  });
  if (click !== null) {
    const id = meetingIdFrom(click.description);
    // A meeting made in this very opening of the editor already goes with it
    // when the editor closes unsaved.
    const madeHere = followed?.session.createdHere === true && followed.session.meetingId === id;
    // From the editor, the occurrence is the one it opened on.
    const occurrenceStart =
      click.occurrenceStart ?? (click.from === 'editor' ? (followed?.session.baseline?.startDate ?? null) : null);
    if (id === null || madeHere) {
      deleting = null;
      return;
    }
    // The card (from any node in it), or the edit form.
    const from = click.from === 'editor' && followed !== null ? followed.editor : event.target;
    const ownership = from instanceof Element ? readOwnership(from) : 'unknown';
    if (ownership === 'own') noteLinkServer(id, meetingServerFrom(click.description));
    deleting = { id, at: Date.now(), occurrenceStart, ownership, promptSeen: false };
    return;
  }
  const answer = promptAnswer(event.target);
  if (answer === null) return;
  if (answer.answer === 'cancel') {
    forgetDeletion();
    return;
  }
  const prompt = event.target instanceof Element ? event.target.closest(SELECTORS.prompt) : null;
  if (prompt !== null) noticeDeletionPrompt(prompt);
}

/** Confirms an armed deletion from `prompt` (click on confirm, Enter, or form submit). */
export function noticeDeletionPrompt(prompt: Element): void {
  if (deleting === null) return;
  const { id, at, occurrenceStart, ownership } = deleting;
  deleting = null;
  if (Date.now() - at > DELETE_ARMED_MS) return;
  // Someone else's invitation: nothing to do in Tixeo, nothing to say.
  if (ownership === 'other') return;
  if (ownership === 'unknown') {
    const notice = texts().page.deleteNotOrganizer;
    const actions = openTixeoActions(notice, id);
    showToast('warn', notice, ...(actions.length > 0 ? [{ actions }] : []));
    return;
  }
  // Which occurrences Proton deletes, read before the prompt goes away.
  const scope = readRecurringScope(prompt);
  const recurringPrompt = prompt.querySelector('input[type="radio"]') !== null;
  if (scope === null && recurringPrompt) {
    const notice = texts().page.deleteScopeUnreadable;
    const actions = openTixeoActions(notice, id);
    showToast('warn', notice, ...(actions.length > 0 ? [{ actions }] : []));
    return;
  }
  const recurring: Recurring =
    scope === null ? undefined : { scope, ...(occurrenceStart === null ? {} : { occurrenceStart }) };
  const eventStart = occurrenceStart ?? undefined;
  cancelPromptWait();
  afterPromptCloses(() => runEventDeleted(id, recurring, eventStart));
}

/** Runs once Proton's prompt has closed, i.e. once it has done the deleting. */
function afterPromptCloses(run: () => void, waited = 0): void {
  if (!isAlive()) {
    promptTimer = undefined;
    return;
  }
  if (!hasOpenPrompt()) {
    promptTimer = undefined;
    run();
    return;
  }
  if (waited >= 15_000) {
    promptTimer = undefined;
    return;
  }
  promptTimer = window.setTimeout(() => {
    promptTimer = undefined;
    afterPromptCloses(run, waited + 200);
  }, 200);
}

function runEventDeleted(id: string, recurring: Recurring, eventStart: string | undefined, fromRetry = false): void {
  if (!isAlive()) return;
  const retry = {
    label: texts().common.retry,
    run: () => {
      showToast('busy', texts().page.deleting);
      runEventDeleted(id, recurring, eventStart, true);
    },
  };
  void send(
    {
      type: 'eventDeleted',
      id,
      ...(recurring === undefined ? {} : { recurring }),
      ...(eventStart === undefined ? {} : { eventStart }),
      ...serverField(id),
    },
    lang(),
  ).then((answer) => {
    if (!isAlive()) return;
    if (answer.ok) {
      if (answer.notice !== undefined) {
        const actions = openTixeoActions(answer.notice, id);
        showToast('warn', answer.notice, ...(actions.length > 0 ? [{ actions }] : []));
      } else if (answer.deleted) {
        const deleted = texts().page.deleted;
        const scope = recurring?.scope ?? 'event';
        const shortDate = formatShortDate(eventStart, undefined, lang());
        const message =
          scope === 'single'
            ? deleted.single(shortDate)
            : scope === 'future'
              ? deleted.future(shortDate)
              : deleted[scope];
        showToast('success', message);
      } else if (fromRetry) {
        hideToast();
      }
    } else if (answer.reason === 'signed-out') {
      askSignIn(serverOf(id), texts().page.signIn.delete, retry.run, undefined, 'delete');
    } else {
      const actions = errorActions(answer, retry);
      showToast('error', texts().page.eventDeleteFailed, {
        detail: answer.message,
        ...(actions.length > 0 ? { actions } : {}),
      });
    }
  });
}
