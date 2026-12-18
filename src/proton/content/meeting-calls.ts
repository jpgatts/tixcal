import type { Action } from '@/src/proton/editor-session';
import { showToast } from '@/src/proton/toast';
import { send } from '@/src/shared/send';
import { isAlive } from './lifecycle';
import { lang, texts } from './page';
import { serverField, serverOf } from './servers';
import { askSignIn } from './sign-in';

// The requests about a meeting the background is asked for, each with its
// message, its "Try again" action and, when signed out, its sign-in action.

export function runUpdate(
  id: string,
  draft: Extract<Action, { type: 'update' }>['draft'],
  recurring: Extract<Action, { type: 'update' }>['recurring'],
  expectedStart: string | undefined,
  fromRetry = false,
): void {
  const retry = {
    label: texts().common.retry,
    run: () => {
      showToast('busy', texts().page.updating);
      runUpdate(id, draft, recurring, expectedStart, true);
    },
  };
  const request = {
    type: 'updateMeeting',
    id,
    draft,
    ...(recurring === undefined ? {} : { recurring }),
    ...(expectedStart === undefined ? {} : { expectedStart }),
    ...serverField(id),
  } as const;
  void send(request, lang()).then((answer) => {
    if (!isAlive()) return;
    if (!answer.ok) {
      if (answer.reason === 'signed-out') {
        askSignIn(serverOf(id), texts().page.signIn.resume, retry.run);
      } else {
        showToast('error', texts().page.updateFailed, {
          detail: answer.message,
          actions: [retry],
        });
      }
    } else if (answer.notice !== undefined) {
      showToast('warn', answer.notice);
    } else if (fromRetry) {
      showToast('success', texts().page.updated);
    }
  });
}

export function runDelete(id: string, reason: Extract<Action, { type: 'delete' }>['reason'], series: boolean): void {
  const retry = {
    label: texts().common.retry,
    run: () => {
      showToast('busy', texts().page.deleting);
      runDelete(id, reason, series);
    },
  };
  void send({ type: 'deleteMeeting', id, ...(series ? { series } : {}), ...serverField(id) }, lang()).then((answer) => {
    if (!isAlive()) return;
    if (answer.ok) {
      const page = texts().page;
      showToast(
        'success',
        reason === 'abandoned' ? page.abandonedDeleted : reason === 'removed' ? page.blockRemovedDeleted : page.undone,
      );
    } else if (answer.reason === 'signed-out') {
      askSignIn(serverOf(id), texts().page.signIn.resume, retry.run);
    } else {
      showToast('error', texts().page.createdDeleteFailed, {
        detail: answer.message,
        actions: [retry],
      });
    }
  });
}

export function showOrphanToast(message: string, url: string, id: string | undefined): void {
  const page = texts().page;
  const remove = (meetingId: string): void => {
    showToast('busy', texts().page.deleting);
    void send({ type: 'deleteMeeting', id: meetingId, ...serverField(meetingId) }, lang()).then((answer) => {
      if (!isAlive()) return;
      if (answer.ok) showToast('success', page.meetingDeleted);
      else if (answer.reason === 'signed-out') askSignIn(serverOf(meetingId), page.signIn.resume, () => remove(meetingId));
      else showToast('error', page.deleteFailed, { detail: answer.message });
    });
  };
  const actions = [
    {
      label: page.copyLink,
      run: () => {
        void navigator.clipboard.writeText(url).then(
          () => {
            if (isAlive()) showToast('success', page.linkCopied, { force: true });
          },
          () => {
            if (isAlive()) showToast('error', page.copyFailed, { detail: url });
          },
        );
      },
    },
    ...(id === undefined ? [] : [{ label: page.deleteMeeting, run: () => remove(id) }]),
  ];
  showToast('warn', message, { detail: url, actions, critical: true });
}
