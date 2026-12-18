// Every text the extension shows, in French and English.
//
// Split by surface (`./core.ts`, `./proton.ts`, `./background.ts`, `./pages.ts`)
// so the Proton content script bundle carries only Proton + core strings; this
// index re-exports the full catalog for callers and tests that span surfaces.

import { backgroundEn, backgroundFr } from './background';
import { pickLocale } from './core';
import { pagesEn, pagesFr } from './pages';
import { protonEn, protonFr } from './proton';

export { type BackgroundMessages, backgroundMessagesFor } from './background';
export {
  type CommonMessages,
  commonMessagesFor,
  documentLang,
  type Locale,
  pickLocale,
  type SendMessages,
  said,
  sendMessagesFor,
  splitSaid,
} from './core';
export { type PagesMessages, type PageTextKey, popupMessagesFor, type WelcomeTextKey, welcomeMessagesFor } from './pages';
export { type ProtonMessages, protonMessagesFor } from './proton';

export const fr = {
  ...protonFr,
  ...backgroundFr,
  ...pagesFr,
};

export type Messages = typeof fr;

export const en: Messages = {
  ...protonEn,
  ...backgroundEn,
  ...pagesEn,
};

export function messagesFor(lang: string | undefined): Messages {
  return pickLocale(lang) === 'fr' ? fr : en;
}
