import { browser } from 'wxt/browser';
import { sendMessagesFor } from './i18n/core';
import type { Request, ResponseMap } from './messages';

/**
 * Sends a request to the background and types the answer. `lang` is the
 * sender's language (Proton's for the content script, the browser's for the
 * popup): the background answers in it, and so do the failures made here.
 *
 * A rejected send (the service worker was being restarted, or the extension
 * was reloaded under an open Proton tab) is folded into an ordinary failure so
 * callers have one shape to handle.
 */
export async function send<R extends Request>(request: R, lang: string): Promise<ResponseMap[R['type']]> {
  const texts = sendMessagesFor(lang);
  const reloaded = isExtensionPage() ? texts.reloadedPage : texts.reloaded;
  // Once the extension is reloaded, an orphaned script loses its runtime:
  // `browser.runtime` (or its id) disappears before any call can throw.
  if (browser.runtime?.id === undefined) return failure(reloaded, { reload: true });
  try {
    const answer: unknown = await browser.runtime.sendMessage({ ...request, lang });
    if (isAnswer(answer)) return answer as ResponseMap[R['type']];
    return failure(texts.noAnswer, { retryable: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (/context invalidated|receiving end does not exist/i.test(detail)) return failure(reloaded, { reload: true });
    console.warn(`[tixeo] ${request.type}: ${detail}`);
    return failure(texts.noAnswer, { retryable: true });
  }
}

function isAnswer(value: unknown): value is { readonly ok: boolean } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.ok === true) return true;
  return record.ok === false && typeof record.message === 'string';
}

function isExtensionPage(): boolean {
  const protocol = (globalThis as { location?: { protocol?: string } }).location?.protocol;
  return protocol === 'chrome-extension:' || protocol === 'moz-extension:';
}

function failure<T>(message: string, flags: { readonly retryable?: boolean; readonly reload?: boolean } = {}): T {
  return {
    ok: false,
    reason: 'error',
    message,
    ...(flags.retryable === true ? { retryable: true } : {}),
    ...(flags.reload === true ? { reload: true } : {}),
  } as T;
}
