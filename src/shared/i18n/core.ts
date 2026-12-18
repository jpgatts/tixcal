// Core locale selection, two-part message helpers, and strings shared by every surface.

export type Locale = 'fr' | 'en';

/** French for `fr` and `fr-*`, English for anything else (as src/proton/meeting-text.ts `labelsFor`). */
export function pickLocale(lang: string | undefined): Locale {
  return lang?.toLowerCase().startsWith('fr') === true ? 'fr' : 'en';
}

/** The language of the page the content script runs in: Proton's, else the browser's. */
export function documentLang(): string {
  return document.documentElement.lang || navigator.language;
}

/**
 * A message in two parts: what happened, then why or what to do. One string,
 * the title on its first line, so it travels through answers and actions like
 * any text; src/proton/toast.ts shows the two parts apart.
 */
export function said(title: string, next: string): string {
  return `${title}\n${next}`;
}

/** The two parts of a message; one without a second line is all title. */
export function splitSaid(message: string): { readonly title: string; readonly next: string } {
  const cut = message.indexOf('\n');
  return cut < 0 ? { title: message, next: '' } : { title: message.slice(0, cut), next: message.slice(cut + 1) };
}

export const commonFr = {
  signIn: 'Se connecter à Tixeo',
  retry: 'Réessayer',
  close: 'Fermer',
};

export type CommonMessages = typeof commonFr;

export const commonEn: CommonMessages = {
  signIn: 'Sign in to Tixeo',
  retry: 'Try again',
  close: 'Close',
};

/** src/shared/send.ts */
export const sendFr = {
  reloaded: 'L’extension a été rechargée : rechargez la page Proton Calendar.',
  reloadedPage: 'L’extension a été rechargée : rechargez cette page.',
  noAnswer: 'L’extension n’a pas répondu. Réessayez\u00a0; si cela continue, rechargez la page.',
};

export type SendMessages = typeof sendFr;

export const sendEn: SendMessages = {
  reloaded: 'The extension was reloaded: reload the Proton Calendar page.',
  reloadedPage: 'The extension was reloaded: reload this page.',
  noAnswer: 'The extension did not respond. Try again; if it keeps happening, reload the page.',
};

export function commonMessagesFor(lang: string | undefined): CommonMessages {
  return pickLocale(lang) === 'fr' ? commonFr : commonEn;
}

export function sendMessagesFor(lang: string | undefined): SendMessages {
  return pickLocale(lang) === 'fr' ? sendFr : sendEn;
}
