// Toolbar action badge: shows "!" in orange when any added account is known
// to be signed out.

import { browser } from 'wxt/browser';
import { BRAND_COLORS } from '@/src/shared/brand';
import { messagesFor } from '@/src/shared/i18n';
import type { KnownAccount } from '@/src/shared/messages';

export async function syncActionBadge(readKnownAccounts: () => Promise<readonly KnownAccount[]>): Promise<void> {
  // Chrome MV3 exposes `browser.action`, Firefox MV2 exposes `browser.browserAction`.
  const action = browser.action ?? browser.browserAction;
  if (action === undefined) return;
  try {
    const known = await readKnownAccounts();
    const signedIn = !known.some((account) => account.signedIn === false);
    await action.setBadgeText({ text: signedIn ? '' : '!' });
    if (!signedIn) {
      await action.setBadgeBackgroundColor({ color: BRAND_COLORS.orange });
      if ('setBadgeTextColor' in action && typeof action.setBadgeTextColor === 'function') {
        await action.setBadgeTextColor({ color: BRAND_COLORS.white });
      }
    }
    // Browser UI rather than an answer to a request: in the browser's language.
    const texts = messagesFor(navigator.language).background;
    await action.setTitle({ title: signedIn ? texts.titleSignedIn : texts.titleSignedOut });
  } catch {
    // Badge decoration is strictly best-effort.
  }
}
