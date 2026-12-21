import { browser } from 'wxt/browser';
import { runChecks, stopChecks } from '@/src/proton/content/checks';
import { forgetDeletion, syncDeletionPrompt } from '@/src/proton/content/deletion';
import { clearClosingTimer, followEditor, onPagehide } from '@/src/proton/content/follow';
import { forgetGridDrag, onGridMousedown, onGridMousemove, onGridMouseup, syncGridDrag } from '@/src/proton/content/grid-drag';
import { onClick, onKeydown, onSubmit } from '@/src/proton/content/input';
import { refreshJoin, removeJoin } from '@/src/proton/content/join';
import { bindLifecycle } from '@/src/proton/content/lifecycle';
import { clearAllMismatched } from '@/src/proton/content/meeting-calls';
import { injectMenuItem, refreshAccounts, removeMenuItems } from '@/src/proton/content/menu';
import { cancelSavedChecks } from '@/src/proton/content/saved-check';
import { forgetResume, onReturn } from '@/src/proton/content/sign-in';
import { disposeBridge, initBridgeToken } from '@/src/proton/frequency-reader';
import { disposeToast, focusToast, repositionToast } from '@/src/proton/toast';
import { documentLang } from '@/src/shared/i18n/core';
import { isFocusMessage, isPing } from '@/src/shared/messages';
import { send } from '@/src/shared/send';

// Adds "Tixeo meeting" to the video-conference menu of Proton's event editor,
// next to Proton Meet and Zoom. Choosing it creates the meeting through the
// background and writes the join link into the event; Proton then encrypts,
// saves and sends the invitations itself when the user clicks "Save".
//
// The meeting then follows the event while the editor is open: saved with a
// new title, time or attendee list, it is patched; abandoned after the meeting
// was created, it is deleted. An existing event whose description carries the
// Tixeo block is followed the same way when it is edited. Deleting such an
// event, from its card or its edit form, cancels the meeting.
//
// From a few minutes before such an event starts until it ends, its card and
// its block in the grid get a "Join" button.
//
// The parts live in src/proton/content/; this file only wires them to the page.

/** How often the join buttons are checked against the clock. */
const JOIN_TICK_MS = 15_000;
/** Every how many checks the added servers are asked again (a minute). */
const JOIN_SERVERS_EVERY = 4;

export default defineContentScript({
  matches: ['https://calendar.proton.me/*'],
  runAt: 'document_idle',
  main(ctx) {
    bindLifecycle(ctx.signal);
    let rafId: number | undefined;
    const observer = new MutationObserver(() => {
      // The menu is a React portal, re-rendered freely: re-check once per frame
      // rather than once per mutation.
      if (rafId !== undefined) return;
      rafId = requestAnimationFrame(() => {
        rafId = undefined;
        if (ctx.isInvalid) return;
        syncDeletionPrompt();
        syncGridDrag();
        injectMenuItem();
        followEditor();
        refreshJoin();
        runChecks();
        repositionToast();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    // Attach immediately if an editor is already open when the script starts.
    // The servers come back after a message: by then this script may have been
    // replaced (and cleaned up), and must not add its buttons again.
    const refreshAccountsThenJoin = () =>
      void refreshAccounts().then(() => {
        if (!ctx.isInvalid) refreshJoin();
      });
    refreshAccountsThenJoin();
    injectMenuItem();
    followEditor();
    // The join buttons come at a time, not with a change of the page. The
    // servers they accept are asked again now and then: one may have been added.
    let ticks = 0;
    const joinTimer = setInterval(() => {
      if (ctx.isInvalid) return;
      ticks += 1;
      if (ticks % JOIN_SERVERS_EVERY === 0) refreshAccountsThenJoin();
      else refreshJoin();
    }, JOIN_TICK_MS);
    // Proton's recurrence lives in its React state, visible only from the
    // page's world (src/proton/react-model.ts). Firefox reads it directly.
    if (Number(import.meta.env.MANIFEST_VERSION) === 3) {
      const token = initBridgeToken();
      void send({ type: 'injectBridge', token }, documentLang())
        .then(() => {
          if (ctx.isInvalid) disposeBridge(token);
          else refreshJoin();
        })
        .catch(() => undefined);
    }
    const onResize = () => {
      if (ctx.isInvalid) return;
      repositionToast();
      refreshJoin();
    };
    const handlePing = (
      message: unknown,
      _sender: unknown,
      sendResponse: (answer: { ok: true; lang?: string }) => void,
    ): undefined => {
      if (ctx.isInvalid) return undefined;
      if (isPing(message)) sendResponse({ ok: true, lang: documentLang() });
      // The keyboard shortcut, through the background.
      else if (isFocusMessage(message)) focusToast();
      return undefined;
    };
    // Capture phase: Proton's own handlers must not hide these from us.
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('mousedown', onGridMousedown, true);
    document.addEventListener('mousemove', onGridMousemove, true);
    document.addEventListener('mouseup', onGridMouseup, true);
    window.addEventListener('pagehide', onPagehide);
    window.addEventListener('resize', onResize);
    // Back from the Tixeo web client's tab, perhaps signed in.
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    browser.runtime.onMessage.addListener(handlePing);
    ctx.onInvalidated(() => {
      observer.disconnect();
      clearInterval(joinTimer);
      removeJoin();
      removeMenuItems();
      stopChecks();
      if (rafId !== undefined) {
        cancelAnimationFrame(rafId);
        rafId = undefined;
      }
      clearClosingTimer();
      cancelSavedChecks();
      forgetDeletion();
      forgetGridDrag();
      clearAllMismatched();
      disposeToast();
      disposeBridge();
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('mousedown', onGridMousedown, true);
      document.removeEventListener('mousemove', onGridMousemove, true);
      document.removeEventListener('mouseup', onGridMouseup, true);
      window.removeEventListener('pagehide', onPagehide);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      forgetResume();
      // Invalidated because the extension was reloaded or updated: the browser
      // has already taken `runtime` from this orphaned script, and its listener with it.
      browser.runtime?.onMessage.removeListener(handlePing);
    });
  },
});
