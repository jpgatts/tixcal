// Reading the dates and times Proton shows in its event editor.
//
// Proton's date inputs hold a localized, human string — e.g. French short dates or
// French, `Dec 10, 2026` in English — not an ISO value, and there is no hidden
// field with the machine value. So the string is parsed back, tolerantly:
// the year is the four-digit number, the day the other number, and the month
// the word, matched against the browser's own month names for the page's
// language (Intl), with English as a fallback.

export interface CalendarDate {
  readonly year: number;
  /** 0-based, like `Date`. */
  readonly month: number;
  readonly day: number;
}

export interface ClockTime {
  readonly hours: number;
  readonly minutes: number;
}

export function parseProtonDate(text: string, lang: string): CalendarDate | null {
  const normalised = normalise(text);
  const numbers = [...normalised.matchAll(/\d+/g)];
  const yearMatch = numbers.find((m) => m[0].length === 4);
  const dayMatch = numbers.find((m) => m[0].length <= 2);
  if (yearMatch === undefined || dayMatch === undefined) return null;

  const words = [...normalised.matchAll(/\p{L}+/gu)];
  const dayIndex = dayMatch.index ?? 0;
  // Prefer month words after the day number (avoiding weekday prefixes like
  // French/Spanish "mar." colliding with March), then words closest before it
  // (e.g. "Tue, Dec 10, 2026" checks "dec" before "tue").
  const orderedWords = [
    ...words.filter((w) => (w.index ?? 0) > dayIndex),
    ...words.filter((w) => (w.index ?? 0) < dayIndex).reverse(),
  ];
  let month: number | null = null;
  for (const word of orderedWords) {
    month = monthIndex(word[0], lang);
    if (month !== null) break;
  }
  // Numeric formats (10/12/2026) are not what Proton renders today; refusing
  // them is safer than guessing day-first or month-first.
  if (month === null) return null;

  const year = Number(yearMatch[0]);
  const day = Number(dayMatch[0]);
  const check = new Date(year, month, day);
  if (check.getFullYear() !== year || check.getMonth() !== month || check.getDate() !== day) return null;
  return { year, month, day };
}

/** `14:30`, `14.30`, `14h30`, `14 h 30`, `2:30 PM`, `2:30 p.m.` */
export function parseProtonTime(text: string): ClockTime | null {
  const normalised = normalise(text);
  const match = /^(\d{1,2})\s*[:h.]\s*(\d{2})(?:\s*(a\.?m\.?|p\.?m\.?))?$/.exec(normalised);
  if (match === null) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.replace(/\./g, '');
  if (meridiem !== undefined) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  }
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

const monthTables = new Map<string, string[][]>();

function monthIndex(word: string, lang: string): number | null {
  const languages = lang.toLowerCase().startsWith('en') ? [lang] : [lang, 'en'];
  for (const language of languages) {
    const table = monthsFor(language);
    // Exact match first: `mai` must not be read as the prefix of `mars`.
    const exact = table.findIndex((names) => names.includes(word));
    if (exact !== -1) return exact;
    if (word.length >= 3) {
      const prefix = table.findIndex((names) =>
        names.some((name) => name.length >= 3 && (name.startsWith(word) || word.startsWith(name))),
      );
      if (prefix !== -1) return prefix;
    }
  }
  return null;
}

function addMonthName(names: Set<string>, raw: string | undefined): void {
  if (raw === undefined) return;
  const cleaned = normalise(raw).replace(/\./g, '').trim();
  if (cleaned !== '' && /\p{L}/u.test(cleaned)) names.add(cleaned);
}

function monthsFor(lang: string): string[][] {
  const cached = monthTables.get(lang);
  if (cached !== undefined) return cached;
  const table: string[][] = [];
  for (let month = 0; month < 12; month += 1) {
    const at = new Date(2026, month, 15);
    const names = new Set<string>();
    for (const style of ['short', 'long'] as const) {
      try {
        addMonthName(names, new Intl.DateTimeFormat(lang, { month: style }).format(at));
        // Date context captures inflected / genitive forms (e.g. Czech "prosince", Russian "декабря").
        const part = new Intl.DateTimeFormat(lang, { day: 'numeric', month: style })
          .formatToParts(at)
          .find((entry) => entry.type === 'month')?.value;
        addMonthName(names, part);
      } catch {
        // An unknown language tag: the English pass will still run.
      }
    }
    table.push([...names]);
  }
  monthTables.set(lang, table);
  return table;
}

/** Lower case, no diacritics, no non-breaking spaces. */
function normalise(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .toLowerCase()
    .trim();
}
