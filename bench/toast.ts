// The messages the content script shows over Proton Calendar, one per page
// load: ?t=<name> (./scenarios.ts), ?lang=en for Proton in English.

import { showToast } from '../src/proton/toast';
import { messagesFor } from '../src/shared/i18n';
import { TOASTS, type ToastName } from './scenarios';

const query = new URLSearchParams(location.search);
// The toast speaks the page's language, as it does Proton's.
const lang = query.get('lang') ?? 'fr';
document.documentElement.lang = lang;
const texts = messagesFor(lang);
const page = texts.page;
const nothing = (): void => {};
const link = 'https://cloud.tixeo.com/meet/meeting/join?umi=aa8159a91e8248408ae5e4f97d6f8b82';

const show: Record<ToastName, () => void> = {
  creating: () => showToast('busy', page.creating),
  added: () => showToast('success', page.added, { tag: 'added', actions: [{ label: page.undo, run: nothing }] }),
  addedOnce: () =>
    showToast(
      'success',
      page.addedOnce(texts.recurrence.everyNYears(2), lang.toLowerCase().startsWith('fr') ? '15 déc.' : 'Dec 15'),
      { actions: [{ label: page.undo, run: nothing }] },
    ),
  signin: () => showToast('warn', page.signIn.create, { actions: [{ label: texts.common.signIn, run: nothing }] }),
  waiting: () =>
    showToast('busy', page.waiting.create, { closable: true, actions: [{ label: page.signIn.resumeNow, run: nothing }] }),
  notwhole: () => showToast('warn', texts.update.notWhole, { actions: [{ label: texts.common.openTixeo, run: nothing }] }),
  failed: () =>
    showToast('error', page.updateFailed, {
      detail: texts.service.network,
      actions: [{ label: texts.common.retry, run: nothing }],
    }),
  deleted: () => showToast('success', page.deleted.event),
  orphan: () =>
    showToast('warn', page.editorClosed, {
      detail: link,
      actions: [
        { label: page.copyLink, run: nothing },
        { label: page.deleteMeeting, run: nothing },
      ],
    }),
  notcreated: () => showToast('error', page.notCreated, { detail: texts.draft.ended }),
};

const name = query.get('t') ?? 'added';
show[name in TOASTS ? (name as ToastName) : 'added']();
