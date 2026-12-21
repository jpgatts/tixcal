import { dayIn } from '@/src/calendar/zone';
import {
  closeConferenceMenu,
  editorMode,
  findEditor,
  hasOpenDialog,
  isRecurring,
  isSaving,
  readDraft,
  SELECTORS,
  setField,
  value,
} from '@/src/proton/editor';
import type { Action, Session, SessionEvent, Snapshot } from '@/src/proton/editor-session';
import { open, step } from '@/src/proton/editor-session';
import { readEventZones, readFrequencyModel, readOwnership } from '@/src/proton/frequency-reader';
import {
  hasMeetingBlock,
  locationAfter,
  locationReplacing,
  locationWithout,
  meetingIdFrom,
  meetingServerFrom,
  withMeetingBlock,
  withoutMeetingBlock,
} from '@/src/proton/meeting-text';
import { fromProton, type ProtonRecurrence } from '@/src/proton/recurrence';
import { hideToast, showToast } from '@/src/proton/toast';
import { protonMessagesFor } from '@/src/shared/i18n/proton';
import type { MeetingDraft } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { hasEnded } from '@/src/tixeo/meeting-request';
import { isAlive } from './lifecycle';
import {
  clearMismatched,
  errorActions,
  formatShortDate,
  isMismatched,
  openTixeoActions,
  runDelete,
  runUpdate,
  showOrphanToast,
} from './meeting-calls';
import { lang, texts } from './page';
import { deleteUnlessSaved } from './saved-check';
import { noteLinkServer, noteServer, serverOf } from './servers';
import { askSignIn, dropSignIn } from './sign-in';

// ---- Following the open editor -------------------------------------------
//
// The decisions live in src/proton/editor-session.ts; this part only turns DOM
// happenings into its events and carries out the actions it returns.

interface Followed {
  editor: HTMLElement;
  session: Session;
  readonly mode: 'create' | 'edit';
}

export let followed: Followed | null = null;
let closing: number | undefined;

export function clearClosingTimer(): void {
  if (closing !== undefined) {
    window.clearTimeout(closing);
    closing = undefined;
  }
}

/** Called once per frame of DOM changes: notices an editor opening or closing. */
export function followEditor(): void {
  const editor = findEditor();
  if (editor !== null) clearClosingTimer();
  if (followed !== null && editor === followed.editor) return;

  if (
    followed !== null &&
    editor !== null &&
    followed.session.pendingSave === null &&
    followed.session.meetingId !== null &&
    editorMode(editor) === followed.mode &&
    meetingIdFrom(value(editor, SELECTORS.description)) === followed.session.meetingId
  ) {
    // The same event, re-rendered into a new node (or moved from the quick
    // popover to the full editor): keep following it.
    followed.editor = editor;
    return;
  }

  if (followed !== null && editor === null) {
    // Do not treat the editor as closed while a Proton confirmation modal
    // ("Discard changes?", "Send invitations?") is
    // still open; once it closes, the MutationObserver will call us again.
    if (hasOpenDialog()) {
      clearClosingTimer();
      return;
    }
    // Wait a little before calling it closed: Proton may briefly unmount the
    // dialog while swapping in a confirmation or re-rendering.
    if (closing === undefined) {
      closing = window.setTimeout(() => {
        closing = undefined;
        if (!isAlive()) return;
        if (findEditor() === null && !hasOpenDialog() && followed !== null) {
          hideToast('copy-warning');
          hideToast('mismatch-warning');
          hideToast('added');
          dropSignIn(CHOICE_TAG);
          dispatch({ type: 'closed' });
          followed = null;
        }
      }, 800);
    }
    return;
  }

  if (followed !== null) {
    hideToast('copy-warning');
    hideToast('mismatch-warning');
    hideToast('added');
    dropSignIn(CHOICE_TAG);
    dispatch({ type: 'closed' });
  }
  followed = null;
  if (editor === null) return;
  const snap = snapshot(editor);
  const opened = open(snap);
  followed = { editor, session: opened.session, mode: snap.mode };
  for (const action of opened.actions) perform(action, followed);
  if (snap.mode === 'edit' && snap.meetingId !== null && isMismatched(snap.meetingId)) {
    const owner = followed;
    const oldId = snap.meetingId;
    showToast('warn', texts().page.mismatchWarning, {
      tag: 'mismatch-warning',
      actions: [
        {
          label: texts().page.replaceWithNew,
          run: () => {
            hideToast('mismatch-warning');
            if (followed === owner) void addTixeoMeeting(serverOf(oldId), undefined, true);
          },
        },
      ],
    });
  }
}

export function snapshot(editor: HTMLElement): Snapshot {
  const read = readDraft(editor, lang(), readEventZones(editor));
  const repeating = read.ok ? withRecurrence(editor, read.draft) : null;
  const description = value(editor, SELECTORS.description);
  const meetingId = meetingIdFrom(description);
  const ownership = readOwnership(editor);
  if (ownership === 'own') noteLinkServer(meetingId, meetingServerFrom(description));
  return {
    meetingId,
    draft: repeating === null ? null : repeating.draft,
    ...(read.ok ? {} : { unreadable: read.message }),
    recurring: repeating === null ? isRecurring(editor) : repeating.recurrence.kind !== 'none',
    mode: editorMode(editor),
    ownership,
    lang: lang(),
  };
}

/** The draft with Proton's recurrence as an RRULE, when Tixeo can follow it. */
function withRecurrence(
  editor: HTMLElement,
  draft: MeetingDraft,
): { draft: MeetingDraft; recurrence: ProtonRecurrence } {
  const model = readFrequencyModel(editor);
  // The rule's days are the event's, in the zone its start is in.
  const start = dayIn(draft.startDate, draft.timeZone);
  const recurrence: ProtonRecurrence =
    model === null || start === null
      ? isRecurring(editor)
        ? { kind: 'unsupported', why: texts().recurrence.unreadable }
        : { kind: 'none' }
      : fromProton(model, start, draft.timeZone, lang());
  if (recurrence.kind !== 'rule') return { draft, recurrence };
  return {
    draft: {
      ...draft,
      recurrence: recurrence.rrule,
      ...(recurrence.count === undefined ? {} : { recurrenceCount: recurrence.count }),
    },
    recurrence,
  };
}

/** Feeds an event to the followed editor's session and carries out the actions. */
export function dispatch(event: SessionEvent): void {
  if (followed === null) return;
  if (event.type === 'submitted') hideToast('added');
  const target = followed;
  const next = step(target.session, event);
  target.session = next.session;
  for (const action of next.actions) perform(action, target);
}

function perform(action: Action, owner: Followed): void {
  switch (action.type) {
    case 'notice': {
      const actions = openTixeoActions(action.message, owner.session.meetingId);
      showToast('warn', action.message, ...(actions.length > 0 ? [{ actions }] : []));
      return;
    }
    case 'copy-warning':
      showToast('warn', texts().page.copyWarning, {
        tag: 'copy-warning',
        actions: [
          {
            label: texts().page.replaceWithNew,
            run: () => {
              hideToast('copy-warning');
              // Only act if the same copy editor is still the active one.
              // On the copied meeting's server, the account it was made with.
              if (followed === owner) void addTixeoMeeting(serverOf(owner.session.copiedFrom));
            },
          },
        ],
      });
      return;
    case 'update':
      runUpdate(action.id, action.draft, action.recurring, action.expectedStart, action.changes);
      return;
    case 'delete':
      // Closed without a save seen: unless the event is in the calendar after all.
      // (Not when the page goes: nothing would run after the wait.)
      if (action.reason === 'abandoned' && !leaving) deleteUnlessSaved(action.id, action.series);
      else runDelete(action.id, action.reason, action.series);
      return;
  }
}

/** The page is going away (`pagehide`): what is to be done is done now. */
let leaving = false;

export function onPagehide(): void {
  clearClosingTimer();
  dropSignIn(CHOICE_TAG);
  if (followed !== null) {
    leaving = true;
    try {
      dispatch({ type: 'closed' });
    } finally {
      leaving = false;
    }
    followed = null;
  }
}

// ---- Adding the meeting ---------------------------------------------------

/**
 * The tag of the messages about a choice made in the menu (a refusal, a
 * sign-in to give first): opening the menu again drops them, as the user is
 * choosing again — and they would cover the menu's last entries.
 */
export const CHOICE_TAG = 'choice';

let busy = false;

/**
 * `server`, `profileId`: the account and profile chosen in the menu; the main and default ones when absent.
 * `replaceExisting`: true when replacing an out-of-sync meeting's block in an open edit form.
 */
export async function addTixeoMeeting(server?: string, profileId?: string, replaceExisting = false): Promise<void> {
  const editor = findEditor();
  closeConferenceMenu(editor);
  if (busy) return;
  const pageLang = lang();
  const page = protonMessagesFor(pageLang).page;

  if (editor === null) {
    showToast('error', page.notCreated, { detail: page.noEditor, tag: CHOICE_TAG });
    return;
  }
  // Ensure the editor is followed before reading its session or binding `asking`.
  followEditor();
  // A copy or an out-of-sync meeting may replace the previous block with a meeting of its own.
  // An existing event whose block was removed manually also swaps its old URL in Location.
  const replacingCopy = followed?.editor === editor ? followed.session.copiedFrom : null;
  const previousId =
    followed?.editor === editor
      ? (followed.session.copiedFrom ?? followed.session.meetingId)
      : null;
  const replacingBlock = replacingCopy !== null || (replaceExisting && previousId !== null);
  if (!replacingBlock && hasMeetingBlock(value(editor, SELECTORS.description))) {
    showToast('warn', page.alreadyAdded);
    return;
  }
  const read = readDraft(editor, pageLang, readEventZones(editor));
  if (!read.ok) {
    showToast('error', page.notCreated, { detail: read.message, tag: CHOICE_TAG });
    return;
  }
  // Said before asking Tixeo, whose refusal would only say the date is invalid.
  if (hasEnded(read.draft, Date.now())) {
    showToast('error', page.notCreated, { detail: protonMessagesFor(pageLang).draft.ended, tag: CHOICE_TAG });
    return;
  }
  const { draft, recurrence } = withRecurrence(editor, read.draft);

  // Which opening of the editor asked: the answer must not land in another one.
  const asking = followed;
  busy = true;
  showToast('busy', page.creating);
  try {
    const answer = await send(
      {
        type: 'createMeeting',
        draft,
        ...(server === undefined ? {} : { server }),
        ...(profileId === undefined ? {} : { profileId }),
      },
      pageLang,
    );
    if (!isAlive()) return;
    if (!answer.ok) {
      const retryCreate = () => {
        if (asking === null || followed !== asking || findEditor() === null) hideToast();
        else void addTixeoMeeting(server, profileId, replaceExisting);
      };
      if (answer.reason === 'signed-out') {
        // Once signed in: the same choice again, only if this exact editor opening is still active.
        askSignIn(server, page.signIn.create, retryCreate, CHOICE_TAG, 'create');
      } else {
        const actions = errorActions(answer, { label: protonMessagesFor(pageLang).common.retry, run: retryCreate });
        showToast('error', page.notCreated, {
          detail: answer.message,
          tag: CHOICE_TAG,
          ...(actions.length > 0 ? { actions } : {}),
        });
      }
      return;
    }

    const meeting = answer.meeting;
    if (meeting.id !== undefined) noteServer(meeting.id, server);
    // The editor may have been closed, or another one opened, while waiting.
    // `followed` is replaced when another editor opens, and kept (with its node
    // updated) when the same one is merely re-rendered.
    const current = findEditor();
    const same =
      current !== null &&
      (current === editor || (asking !== null && followed === asking && asking.editor === current));
    if (!same) {
      showOrphanToast(page.editorClosed, meeting.url, meeting.id);
      return;
    }
    const location = value(current, SELECTORS.location);
    let wroteLocation = false;
    let intact = false;
    try {
      wroteLocation = setField(
        current,
        SELECTORS.location,
        previousId === null
          ? locationAfter(location, meeting)
          : locationReplacing(location, previousId, meeting),
      );
      // Ensure the editor is followed BEFORE writing the block, so `open()` cannot
      // mistake the freshly inserted block for a copied event.
      followEditor();
      const description = value(current, SELECTORS.description);
      const nextDescription = withMeetingBlock(
        replacingBlock ? withoutMeetingBlock(description) : description,
        meeting,
        pageLang,
      );
      const wroteDescription = setField(current, SELECTORS.description, nextDescription);
      const writtenDescription = value(current, SELECTORS.description);
      intact =
        wroteDescription &&
        hasMeetingBlock(writtenDescription) &&
        (meeting.id === undefined || meetingIdFrom(writtenDescription) === meeting.id.toLowerCase());
    } catch {
      intact = false;
    }
    if (!intact) {
      if (wroteLocation) {
        try {
          setField(current, SELECTORS.location, location);
        } catch {
          // Best-effort rollback if the field can no longer be written.
        }
      }
      showOrphanToast(page.blockNotWritten, meeting.url, meeting.id);
      return;
    }
    if (previousId !== null && replaceExisting) clearMismatched(previousId);
    if (meeting.id !== undefined && followed?.editor === current) {
      dispatch({ type: 'created', meetingId: meeting.id.toLowerCase(), draft });
    }
    const created = meeting.id?.toLowerCase();
    const shortDate = formatShortDate(draft.startDate, draft.timeZone, pageLang);
    showToast(
      'success',
      recurrence.kind === 'rule'
        ? page.addedRecurring
        : recurrence.kind === 'unsupported'
          ? page.addedOnce(recurrence.why, shortDate)
          : page.added,
      // Gone with the editor: a saved event's meeting is no longer taken back from here.
      { tag: 'added', ...(created === undefined ? {} : { actions: [{ label: page.undo, run: () => undoMeeting(created) }] }) },
    );
  } finally {
    busy = false;
  }
}

/**
 * "Remove meeting", on the message that announced it: the link and the
 * block leave the form, and the meeting is deleted. Only while the editor that
 * got the meeting is still open on it and not saving.
 */
function undoMeeting(id: string): void {
  const target = followed;
  if (
    target === null ||
    !target.session.createdHere ||
    target.session.meetingId?.toLowerCase() !== id.toLowerCase() ||
    target.session.pendingSave !== null ||
    !target.editor.isConnected ||
    isSaving(target.editor)
  ) {
    hideToast('added');
    return;
  }
  const editor = target.editor;
  setField(editor, SELECTORS.description, withoutMeetingBlock(value(editor, SELECTORS.description)));
  setField(editor, SELECTORS.location, locationWithout(value(editor, SELECTORS.location), id));
  showToast('busy', texts().page.deleting);
  dispatch({ type: 'undone' });
}
