import { hideToast, showToast } from '@/src/proton/toast';
import { send } from '@/src/shared/send';
import { isAlive } from './lifecycle';
import { lang, texts } from './page';

// ---- Signing in, then resuming --------------------------------------------
//
// A call refused for lack of a Tixeo session offers the sign-in. What was asked
// is kept, and runs again when the user comes back to this tab: signing in
// happens in another one, so coming back is the moment to try again.

/** How long an operation waits for its sign-in. */
const RESUME_MS = 10 * 60_000;

export type SignInOperation = 'create' | 'update' | 'delete';

interface PendingResume {
  readonly run: () => void;
  readonly until: number;
  readonly tag: string | undefined;
  readonly operation: SignInOperation;
}

let resume: PendingResume | null = null;

/**
 * `message`: what will happen once signed in. `run`: the operation, again.
 * `tag`: given to the messages, so that they and the operation can be dropped
 * together (see dropSignIn). `operation`: named when the 10-minute wait expires.
 */
export function askSignIn(
  server: string | undefined,
  message: string,
  run: () => void,
  tag?: string,
  operation: SignInOperation = 'update',
): void {
  resume = null;
  showToast('warn', message, {
    ...(tag === undefined ? {} : { tag }),
    actions: [
      {
        label: texts().common.signIn,
        run: () => {
          const pending: PendingResume = { run, until: Date.now() + RESUME_MS, tag, operation };
          resume = pending;
          showToast('busy', texts().page.waiting[operation], {
            ...(tag === undefined ? {} : { tag }),
            closable: true,
            onClose: () => {
              if (resume === pending) resume = null;
            },
            onReplace: () => {
              if (resume === pending) resume = null;
            },
            actions: [{ label: texts().page.signIn.resumeNow, run: resumeNow }],
          });
          void send({ type: 'openSignIn', ...(server === undefined ? {} : { server }) }, lang()).then((answer) => {
            if (!isAlive() || resume !== pending) return;
            if (!answer.ok) {
              resume = null;
              const actions =
                answer.reload === true ? [{ label: texts().common.reload, run: () => window.location.reload() }] : [];
              showToast('error', answer.message, {
                ...(tag === undefined ? {} : { tag }),
                ...(actions.length > 0 ? { actions } : {}),
              });
            }
          });
        },
      },
    ],
  });
}

function resumeNow(): void {
  const pending = resume;
  resume = null;
  if (pending === null || !isAlive()) return;
  if (Date.now() > pending.until) {
    const expired = texts().page.signIn.expired[pending.operation];
    const actions =
      pending.operation === 'create' ? [] : [{ label: texts().common.retry, run: pending.run }];
    showToast('warn', expired, {
      ...(pending.tag === undefined ? {} : { tag: pending.tag }),
      ...(actions.length > 0 ? { actions } : {}),
    });
    return;
  }
  pending.run();
}

/** Back from the Tixeo web client's tab, perhaps signed in. */
export function onReturn(): void {
  if (!isAlive()) return;
  if (resume !== null && document.visibilityState === 'visible') resumeNow();
}

/** Drops the sign-in asked with `tag`, its message and the operation waiting for it. */
export function dropSignIn(tag: string): void {
  if (resume?.tag === tag) resume = null;
  hideToast(tag);
}

/** Drops the operation waiting for its sign-in (the script is going away). */
export function forgetResume(): void {
  resume = null;
}
