import { documentLang } from '@/src/shared/i18n/core';
import { type ProtonMessages, protonMessagesFor } from '@/src/shared/i18n/proton';

/** Proton's language: every text shown and every request sent is in it. */
export function lang(): string {
  return documentLang();
}

export function texts(): ProtonMessages {
  return protonMessagesFor(lang());
}
