// Recent operations journal section of the popup.

import { type ActivityEntry, ago, needsAttention } from '@/src/shared/activity';
import { pickLocale, splitSaid } from '@/src/shared/i18n/core';
import type { PagesMessages } from '@/src/shared/i18n/pages';
import { el } from './dom';

const ACTIVITY_SHOWN = 6;

export interface ActivityRenderElements {
  readonly box: HTMLDetailsElement;
  readonly last: HTMLElement;
  readonly list: HTMLOListElement;
  readonly texts: PagesMessages['popup']['activity'];
  readonly lang: string;
}

export function renderActivitySection(
  elements: ActivityRenderElements,
  activity: readonly ActivityEntry[],
  accountCount: number,
): void {
  const { box, last, list, texts, lang } = elements;
  box.hidden = activity.length === 0;
  const latest = activity[0];
  if (latest === undefined) return;
  const now = Date.now();
  const locale = pickLocale(lang);
  const labelOf = (entry: ActivityEntry): string =>
    texts.label(entry.operation, entry.outcome === 'done', entry.outcome === 'partial');
  const when = (entry: ActivityEntry): string => ago(entry.at, now, locale, texts.justNow);
  box.toggleAttribute('data-attention', needsAttention(activity));

  const lastDot = el('span', 'entry-dot');
  lastDot.dataset.outcome = latest.outcome;
  lastDot.setAttribute('aria-hidden', 'true');
  // The label gives way first: the dot and time stay whole.
  last.replaceChildren(lastDot, el('span', 'last-label', labelOf(latest)), el('span', 'last-when', ` · ${when(latest)}`));

  // The server tells the accounts apart, when there are several.
  const servers = new Set(activity.map((entry) => entry.server));
  const showServer = servers.size > 1 || accountCount > 1;
  list.replaceChildren(
    ...activity.slice(0, ACTIVITY_SHOWN).map((entry) => {
      const row = el('li', 'entry');
      row.dataset.outcome = entry.outcome;

      const top = el('div', 'entry-top');
      const dot = el('span', 'entry-dot');
      dot.dataset.outcome = entry.outcome;
      dot.setAttribute('aria-hidden', 'true');

      const head = el('p', 'entry-head');
      head.append(el('b', undefined, labelOf(entry)), el('span', 'entry-subject', ` · ${entry.subject ?? texts.untitled}`));
      head.title = entry.subject ?? '';

      const time = el('span', 'entry-time', when(entry));
      top.append(dot, head, time);
      row.append(top);

      if (showServer) row.append(el('p', 'entry-server', entry.server));
      if (entry.message !== undefined) {
        // A Proton message's title says what the entry's label already says: only why, here.
        const { title, next } = splitSaid(entry.message);
        row.append(el('p', 'entry-message', next === '' ? title : next));
      }
      return row;
    }),
  );
}
