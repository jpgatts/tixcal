import type { Action } from '@/src/proton/editor-session';
import type { ChangedField } from '@/src/proton/sync';
import { showToast, type ToastAction } from '@/src/proton/toast';
import { send } from '@/src/shared/send';
import { isAlive } from './lifecycle';
import { lang, texts } from './page';
import { serverField, serverOf } from './servers';
import { askSignIn } from './sign-in';

// The requests about a meeting the background is asked for, each with its
// message, selective Retry / Reload action and, when signed out, its sign-in action.

/** Meetings whose start time in Tixeo no longer matched Proton's event (e.g. moved on mobile). */
const mismatched = new Set<string>();

export function isMismatched(id: string): boolean {
  return mismatched.has(id.toLowerCase());
}

export function clearMismatched(id: string): void {
  mismatched.delete(id.toLowerCase());
}

export function clearAllMismatched(): void {
  mismatched.clear();
}

/** Formats an ISO instant as a short localized date (e.g. « 16 déc. » / “Dec 16”). */
export function formatShortDate(iso: string | undefined, timeZone: string | undefined, localeLang: string): string | undefined {
  if (iso === undefined) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    return new Intl.DateTimeFormat(localeLang.toLowerCase().startsWith('fr') ? 'fr' : 'en', {
      day: 'numeric',
      month: 'short',
      ...(timeZone === undefined ? {} : { timeZone }),
    }).format(date);
  } catch {
    try {
      return new Intl.DateTimeFormat(localeLang.toLowerCase().startsWith('fr') ? 'fr' : 'en', {
        day: 'numeric',
        month: 'short',
      }).format(date);
    } catch {
      return undefined;
    }
  }
}

/** Offers "Open Tixeo" when a warning directs the user to the Tixeo web client. */
export function openTixeoActions(message: string, meetingId?: string | null): ToastAction[] {
  if (!/client web Tixeo|Tixeo web client/.test(message)) return [];
  return [
    {
      label: texts().common.openTixeo,
      run: () => {
        void send({ type: 'openSignIn', ...(meetingId ? serverField(meetingId) : {}) }, lang());
      },
    },
  ];
}

/** Actions for a failed request: Reload when the extension was reloaded, Retry only when transient. */
export function errorActions(
  answer: { readonly retryable?: boolean; readonly reload?: boolean },
  retry: ToastAction,
): ToastAction[] {
  if (answer.reload === true) {
    return [{ label: texts().common.reload, run: () => window.location.reload() }];
  }
  return answer.retryable === true ? [retry] : [];
}

export function runUpdate(
  id: string,
  draft: Extract<Action, { type: 'update' }>['draft'],
  recurring: Extract<Action, { type: 'update' }>['recurring'],
  expectedStart: string | undefined,
  changes?: readonly ChangedField[],
): void {
  const retry: ToastAction = {
    label: texts().common.retry,
    run: () => {
      showToast('busy', texts().page.updating);
      runUpdate(id, draft, recurring, expectedStart, changes);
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
        askSignIn(serverOf(id), texts().page.signIn.update, retry.run, undefined, 'update');
      } else {
        const actions = errorActions(answer, retry);
        showToast('error', texts().page.updateFailed, {
          detail: answer.message,
          ...(actions.length > 0 ? { actions } : {}),
        });
      }
    } else if (answer.notice !== undefined) {
      if (answer.reason === 'mismatch') mismatched.add(id.toLowerCase());
      const actions = openTixeoActions(answer.notice, id);
      showToast('warn', answer.notice, ...(actions.length > 0 ? [{ actions }] : []));
    } else {
      mismatched.delete(id.toLowerCase());
      showToast('success', texts().page.updatedSummary(changes));
    }
  });
}

export function runDelete(id: string, reason: Extract<Action, { type: 'delete' }>['reason'], series: boolean): void {
  const retry: ToastAction = {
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
      askSignIn(serverOf(id), texts().page.signIn.delete, retry.run, undefined, 'delete');
    } else {
      const actions = errorActions(answer, retry);
      showToast('error', texts().page.createdDeleteFailed, {
        detail: answer.message,
        ...(actions.length > 0 ? { actions } : {}),
      });
    }
  });
}

export function showOrphanToast(message: string, url: string, id: string | undefined): void {
  const page = texts().page;
  const remove = (meetingId: string): void => {
    const retry: ToastAction = {
      label: texts().common.retry,
      run: () => remove(meetingId),
    };
    showToast('busy', texts().page.deleting);
    void send({ type: 'deleteMeeting', id: meetingId, ...serverField(meetingId) }, lang()).then((answer) => {
      if (!isAlive()) return;
      if (answer.ok) showToast('success', page.meetingDeleted);
      else if (answer.reason === 'signed-out') {
        askSignIn(serverOf(meetingId), page.signIn.delete, () => remove(meetingId), undefined, 'delete');
      } else {
        const actions = errorActions(answer, retry);
        showToast('error', page.deleteFailed, {
          detail: answer.message,
          ...(actions.length > 0 ? { actions } : {}),
        });
      }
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
