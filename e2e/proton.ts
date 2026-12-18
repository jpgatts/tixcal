// Driving Proton Calendar's real UI (French), with real clicks and keys.
// Selectors measured on the live client (5.0.145.6 β, 2026-12-14).

import type { Locator, Page } from '@playwright/test';
import { log, sleep, waitFor } from './lib.ts';

export const P = {
  newEvent: '[data-testid="calendar-view:new-event-button"]',
  editor: 'dialog.modal-two-dialog',
  popover: '.eventpopover',
  title: '#event-title-input',
  startDate: '#event-date-input',
  startTime: '#event-startTime',
  endDate: '#event-endDate',
  endTime: '#event-endTime',
  allDay: '#event-allday-checkbox',
  location: '#event-location-input',
  description: '#event-description-input',
  frequency: '[data-testid="event-modal/frequency:select"]',
  save: '[data-testid="create-event-modal:save"]',
  popoverSave: '[data-testid="create-event-popover:save"]',
  cancel: '[data-testid="event-creation-modal:cancel-event-creation"]',
  conferenceToggle: '[data-testid="dropdown-button"]',
  conferenceMenu: '.video-conference-dropdown-content',
  cardEdit: '[data-testid="event-popover:edit"]',
  cardDelete: '[data-testid="event-popover:delete"]',
  cardDuplicate: '[data-testid="event-popover:duplicate"]',
  prompt: 'dialog.modal-two-dialog.prompt',
  today: '[data-testid="calendar-toolbar:today"]',
  next: '[data-testid="calendar-toolbar:next"]',
  previous: '[data-testid="calendar-toolbar:previous"]',
  cell: '.calendar-eventcell',
} as const;

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Short localized date format as Proton writes and reads it in French. */
export function protonDate(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function editor(page: Page): Locator {
  return page.locator(P.editor).filter({ has: page.locator(P.title) });
}

export async function editorOpen(page: Page): Promise<boolean> {
  return (await page.locator(P.title).count()) > 0;
}

/** Closes whatever card, popover or dialog is open (Escape, Discard), without saving anything. */
export async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    const discard = page.locator('dialog.modal-two-dialog.prompt button').filter({ hasText: /^Abandonner/ });
    if (await discard.first().isVisible().catch(() => false)) {
      await discard.first().click({ timeout: 3000 }).catch(() => undefined);
      await sleep(500);
      continue;
    }
    const promptCancel = page.locator('dialog.modal-two-dialog.prompt button').filter({ hasText: /^Annuler$/ });
    if (await promptCancel.first().isVisible().catch(() => false)) {
      await promptCancel.first().click({ timeout: 3000 }).catch(() => undefined);
      await sleep(500);
      continue;
    }
    const open = await page.evaluate(() => document.querySelector('dialog.modal-two-dialog, .eventpopover') !== null);
    if (!open) return;
    await page.keyboard.press('Escape');
    await sleep(500);
  }
}

/** "Cancel" in the editor; "Discard" if Proton asks. Returns whether it asked. */
export async function cancelEditor(page: Page): Promise<boolean> {
  const cancel = page.locator(P.cancel);
  if (await cancel.isVisible().catch(() => false)) await cancel.click();
  else await page.keyboard.press('Escape');
  const asked = await answerPrompt(page, /^Abandonner/, 2000);
  await waitFor('editor closed after cancel', async () => !(await editorOpen(page)), 10_000);
  return asked;
}

/** Types into a field as a user does: focus, select all, type, then Tab out. */
export async function typeInto(page: Page, selector: string, text: string, leave: 'Tab' | 'Enter' | 'none' = 'Tab'): Promise<void> {
  const field = page.locator(selector).first();
  await field.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  if (text !== '') await page.keyboard.type(text, { delay: 15 });
  if (leave !== 'none') await page.keyboard.press(leave);
  await sleep(150);
}

export async function fieldValue(page: Page, selector: string): Promise<string> {
  return page.locator(selector).first().inputValue();
}

/** Opens the full editor with "New event". */
export async function openNewEditor(page: Page): Promise<void> {
  await closeAll(page);
  await page.locator(P.newEvent).click();
  await page.locator(P.title).waitFor({ state: 'visible', timeout: 10_000 });
  await sleep(300);
}

export interface Times {
  start: Date;
  end: Date;
}

/** Sets title, date and times in the open editor (full or popover). */
export async function fillEvent(page: Page, title: string, times: Times): Promise<void> {
  await typeInto(page, P.title, title, 'none');
  await typeInto(page, P.startDate, protonDate(times.start), 'Enter');
  await typeInto(page, P.startTime, hhmm(times.start), 'Enter');
  if ((await page.locator(P.endDate).count()) > 0) await typeInto(page, P.endDate, protonDate(times.end), 'Enter');
  await typeInto(page, P.endTime, hhmm(times.end), 'Enter');
  const got = {
    startDate: await fieldValue(page, P.startDate),
    startTime: await fieldValue(page, P.startTime),
    endTime: await fieldValue(page, P.endTime),
  };
  if (got.startDate !== protonDate(times.start) || got.startTime !== hhmm(times.start) || got.endTime !== hhmm(times.end)) {
    throw new Error(`Times not set as asked: ${JSON.stringify(got)}`);
  }
}

/** Opens the Video conferencing menu of the open editor and picks "Tixeo meeting". */
export async function chooseTixeo(page: Page): Promise<void> {
  const scope = page.locator(`${P.editor}, ${P.popover}`).filter({ has: page.locator(P.title) });
  await scope.locator(P.conferenceToggle).first().click();
  const item = page.locator(P.conferenceMenu).getByText('Réunion Tixeo', { exact: false }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
}

/** Waits for the block to be written in the description; returns the meeting id (umi). */
export async function waitForMeetingInForm(page: Page, timeoutMs = 20_000): Promise<string> {
  return waitFor(
    'meeting block in the description',
    async () => {
      const text = await page.locator(P.description).first().inputValue();
      return /[?&]umi=([0-9a-zA-Z]+)/.exec(text)?.[1] ?? null;
    },
    timeoutMs,
  );
}

/** Whether something (the extension's message) is over the centre of the editor's save button. */
export async function saveCovered(page: Page): Promise<boolean> {
  const button = page.locator(`${P.save}, ${P.popoverSave}`).first();
  return button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return top === null || !element.contains(top);
  });
}

export async function saveEditor(page: Page): Promise<void> {
  const button = page.locator(`${P.save}, ${P.popoverSave}`).first();
  const t0 = Date.now();
  await button.click();
  const clicked = Date.now() - t0;
  await waitFor('editor closed after save', async () => !(await editorOpen(page)), 20_000);
  log(`  saved: click returned after ${(clicked / 1000).toFixed(1)} s, editor closed after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

/** Answers Proton's confirmation by the label of one of its buttons. */
export async function answerPrompt(page: Page, label: string | RegExp, timeoutMs = 5000): Promise<boolean> {
  const button = page.locator('dialog.modal-two-dialog button').filter({ hasText: label }).last();
  try {
    await button.waitFor({ state: 'visible', timeout: timeoutMs });
  } catch {
    return false;
  }
  await sleep(300);
  await button.click({ timeout: 5000 }).catch(() => undefined);
  return true;
}

/** Goes to the week containing `date` (Aujourd'hui, then Suivant). */
export async function showWeekOf(page: Page, date: Date): Promise<void> {
  await page.locator(P.today).filter({ visible: true }).first().click();
  const now = new Date();
  const monday = (d: Date) => {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
    return copy;
  };
  const weeks = Math.round((monday(date).getTime() - monday(now).getTime()) / (7 * 86_400_000));
  for (let i = 0; i < weeks; i += 1) {
    await page.locator(P.next).filter({ visible: true }).first().click();
    await sleep(300);
  }
  await sleep(800);
}

/** The grid blocks whose title is exactly `title` (week view). */
export function cells(page: Page, title: string): Locator {
  return page.locator(P.cell).filter({ hasText: title });
}

/** Opens the card of the `index`th block titled `title` in the shown week. */
export async function openCard(page: Page, title: string, index = 0): Promise<void> {
  await closeAll(page);
  const cell = cells(page, title).nth(index);
  await cell.waitFor({ state: 'visible', timeout: 15_000 });
  await cell.click();
  await page.locator(P.cardEdit).waitFor({ state: 'visible', timeout: 10_000 });
  await sleep(300);
}

export async function cardText(page: Page): Promise<string> {
  // biome-ignore lint/performance/useDomNodeTextContent: Playwright Locator.innerText() preserves rendered line breaks
  return page.locator(P.popover).first().innerText();
}

/** Deletes the event whose card is open, with "Delete" and the confirmation; `scope` for a series. */
export async function deleteFromCard(page: Page, scope?: 'single' | 'future' | 'all'): Promise<void> {
  await page.locator(P.cardDelete).click();
  await chooseScopeAndConfirm(page, scope);
}

const SCOPE_LABELS = {
  single: /^Cet événement$/,
  future: /Cet événement et les suivants/,
  all: /Tous les événements/,
} as const;

export async function chooseScopeAndConfirm(page: Page, scope?: 'single' | 'future' | 'all'): Promise<void> {
  const prompt = page.locator(P.prompt).last();
  await prompt.waitFor({ state: 'visible', timeout: 5000 });
  if (scope !== undefined) {
    const label = prompt.locator('label').filter({ hasText: SCOPE_LABELS[scope] }).first();
    await label.click();
    await sleep(150);
  }
  await confirmButton(prompt).click();
  await waitFor('prompt closed', async () => (await page.locator(P.prompt).count()) === 0, 10_000);
}

export async function dumpEditor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const dialog = document.querySelector('#event-title-input')?.closest('dialog, .eventpopover');
    return dialog?.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>') ?? '(no editor)';
  });
}

export { log };

export interface Repeat {
  interval: number;
  unit: 'Jour' | 'Semaine';
  /** Week days to tick besides the start's (two-letter labels), weekly only. */
  addDays?: string[];
  count: number;
}

/** "Custom..." in the frequency menu, filled and confirmed with "Done". */
export async function setCustomRepeat(page: Page, repeat: Repeat): Promise<void> {
  await page.locator(P.frequency).click();
  await page.locator('.dropdown-content button').filter({ hasText: 'Personnaliser' }).first().click();
  const modal = page.locator('dialog.modal-two-dialog').filter({ hasText: 'Répéter l' }).last();
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await typeInto(page, '#event-custom-frequency-number', String(repeat.interval), 'none');
  const unit = modal.locator('#event-custom-frequency-select');
  if (!new RegExp(`^${repeat.unit}s?$`, 'i').test((await unit.getAttribute('aria-label'))?.trim() ?? '')) {
    await unit.click();
    await page.locator('.dropdown-content button, .dropdown-content li').filter({ hasText: new RegExp(`^${repeat.unit}s?$`, 'i') }).first().click();
    await sleep(300);
  }
  for (const day of repeat.addDays ?? []) {
    await modal.locator('label').filter({ has: page.locator(`span[aria-hidden="true"]`, { hasText: new RegExp(`^${day}$`) }) }).first().click();
    await sleep(100);
  }
  await modal.locator('#selected-end-type-radio_2').check({ force: true });
  await waitFor('count field enabled', async () => !(await page.locator('#event-occurrence-count').isDisabled()), 3000);
  await typeInto(page, '#event-occurrence-count', String(repeat.count), 'none');
  await modal.locator('button').filter({ hasText: /^Terminé$/ }).click();
  await modal.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  await sleep(300);
}

/** The confirming button of a Proton prompt (a red `submit` for one event, a `button` for a series). */
export function confirmButton(prompt: Locator): Locator {
  return prompt.locator('button').filter({ hasText: /^(Supprimer|Mettre à jour|Enregistrer)$/ }).last();
}
