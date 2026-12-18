// Adding a Tixeo server (an account) from an extension page (popup, welcome page).
//
// A server other than cloud.tixeo.com needs its host permission, which the
// browser only grants from the user's click: this must run in the click's
// handler, before anything else is awaited.

import { browser } from 'wxt/browser';
import { DEFAULT_SERVER, parseServer } from '@/src/tixeo/config';
import { serverAskedKey } from '@/src/tixeo/granted-servers';
import { messagesFor } from './i18n';
import type { AccountStatus } from './messages';
import { send } from './send';

export type ServerChoice =
  | { readonly ok: true; readonly accounts: AccountStatus[] }
  | { readonly ok: false; readonly message: string };

async function clearAskedSessionKey(key: string): Promise<void> {
  const area = browser.storage?.session;
  if (area === undefined) return;
  if (typeof area.remove === 'function') await area.remove(key).catch(() => {});
  else await area.set({ [key]: null }).catch(() => {});
}

/**
 * Adds a server to the accounts, asking for its permission first. `known`: the
 * servers the page shows, so a pasted address that is one of them (say
 * `cloud.tixeo.com/meet/`) is said to be there already rather than silently
 * accepted.
 */
export async function addServerFromPage(
  rawValue: string,
  lang: string,
  known: readonly string[],
): Promise<ServerChoice> {
  const messages = messagesFor(lang);
  const texts = messages.popup;
  const server = parseServer(rawValue);
  if (server === null) return { ok: false, message: messages.service.invalidServer };
  if (known.includes(server)) return { ok: false, message: texts.serverAlreadyAdded(server) };
  if (server !== DEFAULT_SERVER) {
    // Said first, not awaited: the request below must stay in the click's
    // handler. Writing straight to `storage.session` lands before
    // `permissions.onAdded` without waiting on a sleeping MV3 service worker.
    const area = browser.storage?.session;
    const key = serverAskedKey(server);
    const asked =
      area !== undefined
        ? area.set({ [key]: { at: Date.now(), lang } }).catch(() => {})
        : send({ type: 'serverAsked', server }, lang).catch(() => {});
    const cancelAsked = async (): Promise<void> => {
      await asked;
      if (area !== undefined) await clearAskedSessionKey(key);
      else await send({ type: 'serverAsked', server, cancel: true }, lang).catch(() => {});
    };
    let granted: boolean;
    try {
      granted = await browser.permissions.request({ origins: [`https://${server}/*`] });
    } catch (cause) {
      await cancelAsked();
      console.warn(`[tixeo] permission request for ${server} failed:`, cause);
      return { ok: false, message: texts.permissionFailed(server) };
    }
    if (!granted) {
      await cancelAsked();
      return { ok: false, message: texts.permissionDenied(server) };
    }
    await asked;
  }
  const answer = await send({ type: 'addServer', server }, lang);
  if (answer.ok) return { ok: true, accounts: answer.accounts };
  return { ok: false, message: answer.message };
}
