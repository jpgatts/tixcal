// Live end-to-end checks of the extension against the REAL Proton Calendar and
// Tixeo accounts of whoever signs in (automated live verification
// where possible).
//
//   npm run build && npm run test:live            all scenarios
//   node e2e/live.ts 1a 1c 2b                      some of them
//   node e2e/live.ts cleanup                       only the cleanup of a previous run
//
// Opens (or attaches to, see e2e/launch.ts) a Chromium with the extension;
// sign in to both tabs by hand the first time (the profile keeps the session).
//
// Safety: only creates events titled "Test TixCal ...", never adds
// participants, only touches the Tixeo meetings it created; deletes all of it
// at the end (also on failure). What it created is kept in
// <OUT>/created.json until cleaned up.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { OUT, open } from './browser.ts';
import {
  clickToastButton,
  deleteMeeting,
  getMeeting,
  inClosedShadow,
  listOccurrences,
  log,
  type Occurrence,
  protonPage,
  readToast,
  sendFocusMessage,
  serviceWorker,
  sessionStorage,
  shot,
  sleep,
  ToastWatch,
  tixeoPage,
  umiOf,
  waitFor,
  waitForSignIn,
  writeOut,
} from './lib.ts';
import * as X from './proton.ts';

// ---- Bookkeeping ------------------------------------------------------------------

type Status = 'PASS' | 'FAIL' | 'NOT RUN';
interface Result {
  id: string;
  name: string;
  status: Status;
  evidence: string;
}
const results: Result[] = [];

interface Created {
  title: string;
  /** Local date (YYYY-MM-DD) of its first occurrence. */
  day: string;
  series: boolean;
  deleted?: boolean;
}
interface Ledger {
  events: Created[];
  meetings: string[];
}
const LEDGER = resolve(OUT, 'created.json');
const ledger: Ledger = existsSync(LEDGER) ? (JSON.parse(readFileSync(LEDGER, 'utf8')) as Ledger) : { events: [], meetings: [] };
function saveLedger(): void {
  writeOut('created.json', JSON.stringify(ledger, null, 2));
}
function trackEvent(title: string, start: Date, series = false): Created {
  const entry: Created = { title, day: ymd(start), series };
  ledger.events.push(entry);
  saveLedger();
  return entry;
}
function trackMeeting(id: string): void {
  if (!ledger.meetings.includes(id)) ledger.meetings.push(id);
  saveLedger();
}
function markDeleted(title: string): void {
  for (const event of ledger.events) if (event.title === title) event.deleted = true;
  saveLedger();
}

const RUN = Date.now().toString(36).slice(-4);
const title = (name: string) => `Test TixCal ${RUN} ${name}`;

function ymd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function at(daysFromToday: number, hour: number, minute = 0): Date {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  date.setHours(hour, minute, 0, 0);
  return date;
}
function plus(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}
/** The next `weekday` (1 = Monday) strictly after tomorrow. */
function nextWeekday(weekday: number, hour: number): Date {
  for (let days = 2; days < 10; days += 1) {
    const date = at(days, hour);
    if (date.getDay() === weekday) return date;
  }
  throw new Error('unreachable');
}

class Check extends Error {}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Check(message);
}

// ---- Context -----------------------------------------------------------------------

let context: BrowserContext;
/** Set once signed in (checked in `finally`). */
let page = undefined as unknown as Page;
let watch = undefined as unknown as ToastWatch;
const workerLines: string[] = [];
const pageLines: string[] = [];

async function meetingExists(id: string): Promise<boolean> {
  return (await getMeeting(context, id)) !== null;
}

async function waitDeleted(id: string, timeoutMs = 20_000): Promise<boolean> {
  try {
    await waitFor(`meeting ${id} deleted`, async () => !(await meetingExists(id)), timeoutMs, 1000);
    return true;
  } catch {
    return false;
  }
}

function toastsSince(t0: number): string[] {
  return watch.since(t0).map((entry) => `+${((entry.at - t0) / 1000).toFixed(1)}s ${entry.text.split('\n')[0]}`);
}

/** Opens the full editor, fills it, picks "Tixeo meeting"; returns the meeting id. */
async function createInEditor(name: string, start: Date, end: Date, repeat?: X.Repeat): Promise<string> {
  await X.openNewEditor(page);
  await X.fillEvent(page, name, { start, end });
  if (repeat !== undefined) await X.setCustomRepeat(page, repeat);
  await X.chooseTixeo(page);
  const id = await X.waitForMeetingInForm(page);
  trackMeeting(id);
  log(`  meeting ${id} for « ${name} »`);
  return id;
}

/** The grid block titled `name` on the day of `date` (its week shown first). */
async function openCardOn(name: string, date: Date): Promise<void> {
  await X.closeAll(page);
  await X.showWeekOf(page, date);
  const column = page.locator('[data-testid="calendar-week-day-view:weekday-column"]').nth((date.getDay() + 6) % 7);
  const cell = column.locator(`.calendar-eventcell[title="${name}"]`).first();
  await cell.waitFor({ state: 'attached', timeout: 15_000 });
  await cell.scrollIntoViewIfNeeded();
  await cell.click({ position: { x: 4, y: 4 } });
  await page.locator(X.P.cardEdit).waitFor({ state: 'visible', timeout: 10_000 });
  await sleep(500);
}

async function cellCount(name: string, date: Date): Promise<number> {
  const column = page.locator('[data-testid="calendar-week-day-view:weekday-column"]').nth((date.getDay() + 6) % 7);
  return column.locator(`.calendar-eventcell[title="${name}"]`).count();
}

function startsOf(occurrences: Occurrence[]): string[] {
  return occurrences.map((o) => String(o.startDateTime)).sort();
}

/** Local "YYYY-MM-DD HH:MM" of an API date. */
function local(iso: string): string {
  const date = new Date(iso);
  return `${ymd(date)} ${X.hhmm(date)}`;
}

// ---- Scenarios -----------------------------------------------------------------

interface Scenario {
  id: string;
  name: string;
  run: () => Promise<string>;
}

/** Shared between scenarios: 1a's event (for 2a, 2b), 1b's (for 4). */
const shared: Record<string, { title: string; start: Date; id: string } | undefined> = {};

const scenarios: Scenario[] = [
  {
    id: '1a',
    name: 'Éditeur complet : créer, enregistrer → réunion gardée, aucun message « supprimée » / « gardée »',
    run: async () => {
      const name = title('1a');
      const start = at(1, 19, 0);
      const id = await createInEditor(name, start, plus(start, 30));
      trackEvent(name, start);
      // "Tixeo meeting added" is on screen: it must leave "Save" unobstructed.
      const covered = await X.saveCovered(page);
      const t0 = Date.now();
      await X.saveEditor(page);
      await sleep(6000);
      const toasts = toastsSince(t0);
      expect(!covered, 'the message covers « Enregistrer »');
      expect(await meetingExists(id), `meeting ${id} gone after save`);
      expect(!toasts.some((t) => /supprimée|gardée/.test(t)), `unexpected toast: ${toasts.join(' / ')}`);
      shared.a = { title: name, start, id };
      return `Enregistrer libre ; réunion ${id} présente 6 s après Enregistrer ; messages après : ${toasts.join(' / ') || 'aucun'}`;
    },
  },
  {
    id: '1b',
    name: 'Petite fenêtre (clic sur un créneau) : créer, enregistrer → gardée',
    run: async () => {
      const name = title('1b');
      const start = at(1, 19, 30);
      await X.closeAll(page);
      await X.showWeekOf(page, start);
      // An empty slot: tomorrow, 19:30.
      const column = page.locator('[data-testid="calendar-week-day-view:weekday-column"]').nth((start.getDay() + 6) % 7);
      await page.evaluate((hour) => {
        const grid = document.querySelector('.calendar-time-grid');
        if (grid !== null) grid.scrollTop = Math.max(0, (grid.scrollHeight / 24) * hour - 200);
      }, 19.5);
      await sleep(400);
      const box = await column.boundingBox();
      expect(box !== null, 'no day column');
      await page.mouse.click(box.x + box.width * 0.85, box.y + (box.height / 24) * 19.6);
      const popover = page.locator(X.P.popover).filter({ has: page.locator(X.P.title) });
      await popover.waitFor({ state: 'visible', timeout: 5000 });
      await X.fillEvent(page, name, { start, end: plus(start, 30) });
      await X.chooseTixeo(page);
      const id = await X.waitForMeetingInForm(page);
      trackMeeting(id);
      trackEvent(name, start);
      expect((await popover.count()) > 0, 'the quick-create popover turned into another editor');
      const t0 = Date.now();
      await page.locator(X.P.popoverSave).click();
      await waitFor('popover closed', async () => !(await X.editorOpen(page)), 15_000);
      await sleep(6000);
      const toasts = toastsSince(t0);
      expect(await meetingExists(id), `meeting ${id} gone after save`);
      expect(!toasts.some((t) => /supprimée|gardée/.test(t)), `unexpected toast: ${toasts.join(' / ')}`);
      shared.b = { title: name, start, id };
      return `réunion ${id} présente 6 s après Enregistrer (petite fenêtre) ; messages : ${toasts.join(' / ') || 'aucun'}`;
    },
  },
  {
    id: '1c',
    name: 'Créer, Annuler (+ Abandonner) → « Réunion Tixeo supprimée » ~2 s après, absente de Tixeo',
    run: async () => {
      const name = title('1c');
      const start = at(1, 20, 0);
      const id = await createInEditor(name, start, plus(start, 30));
      const asked = await X.cancelEditor(page);
      const closed = Date.now();
      const toast = await waitFor('toast « supprimée »', async () => watch.find('Réunion Tixeo supprimée', closed - 500), 10_000).catch(() => undefined);
      const gone = await waitDeleted(id);
      expect(toast !== undefined, `no « Réunion Tixeo supprimée » toast; toasts: ${toastsSince(closed).join(' / ')}`);
      expect(gone, `meeting ${id} still in Tixeo`);
      return `« Abandonner » demandé : ${asked ? 'oui' : 'non'} ; message « supprimée » ${((toast.at - closed) / 1000).toFixed(1)} s après la fermeture ; réunion ${id} → 404`;
    },
  },
  {
    id: '1d',
    name: 'Créer, recharger la page éditeur ouvert → réunion supprimée',
    run: async () => {
      const name = title('1d');
      const start = at(1, 20, 30);
      const id = await createInEditor(name, start, plus(start, 30));
      const onDialog = (dialog: { accept: () => Promise<void>; type: () => string }) => {
        log(`  beforeunload dialog: ${dialog.type()}`);
        dialog.accept().catch((error: unknown) => log(`  dialog.accept: ${String(error).split('\n')[0]}`));
      };
      page.on('dialog', onDialog);
      await page.reload({ waitUntil: 'domcontentloaded' });
      page.off('dialog', onDialog);
      await page.locator(X.P.newEvent).waitFor({ state: 'visible', timeout: 30_000 });
      const gone = await waitDeleted(id, 30_000);
      // A saved event would be a leak: there must be none.
      await sleep(2000);
      const saved = await cellCount(name, start);
      expect(saved === 0, 'the event was saved by the reload');
      expect(gone, `meeting ${id} still in Tixeo 30 s after the reload`);
      return `réunion ${id} → 404 après rechargement ; événement non enregistré`;
    },
  },
  {
    id: '1e',
    name: 'Événement « Toute la journée » → refus propre, aucune réunion créée ni fausse alerte sonde',
    run: async () => {
      const start = at(1, 20, 45);
      await X.openNewEditor(page);
      await X.typeInto(page, X.P.title, title('1e'), 'Tab');
      await X.typeInto(page, X.P.startDate, X.protonDate(start), 'Tab');
      await page.locator(X.P.allDay).check();
      await sleep(300);
      const t0 = Date.now();
      await X.chooseTixeo(page);
      const toast = await waitFor('all-day toast', async () => watch.find('Toute la journée', t0 - 200), 5000).catch(() => undefined);
      const description = await X.fieldValue(page, X.P.description);
      await X.cancelEditor(page).catch(() => X.closeAll(page));
      expect(toast !== undefined, `no all-day refusal toast; toasts: ${toastsSince(t0).join(' / ')}`);
      expect(umiOf(description) === null, `unexpected meeting created on all-day event: ${description}`);
      return `refus affiché (« ${toast.text} »), aucune réunion créée`;
    },
  },
  {
    id: '2g',
    name: '« Retirer la réunion » (message après création) → bloc et lien retirés, réunion supprimée',
    run: async () => {
      const name = title('2g');
      const start = at(1, 21, 0);
      const id = await createInEditor(name, start, plus(start, 30));
      await waitFor('toast with « Retirer la réunion »', async () => (await readToast(page))?.buttons.some((b) => b.text.includes('Retirer la réunion')), 10_000);
      expect(await clickToastButton(page, 'Retirer la réunion'), 'no « Retirer la réunion » button');
      await sleep(1500);
      const description = await X.fieldValue(page, X.P.description);
      const location = await X.fieldValue(page, X.P.location);
      const gone = await waitDeleted(id);
      const editorStill = await X.editorOpen(page);
      await X.cancelEditor(page).catch(() => X.closeAll(page));
      expect(!description.includes('Réunion Tixeo') && umiOf(description) === null, `block still in description: ${description}`);
      expect(umiOf(location) === null, `link still in Lieu: ${location}`);
      expect(gone, `meeting ${id} still in Tixeo`);
      return `description « ${description} », Lieu « ${location} », réunion ${id} → 404, éditeur resté ouvert : ${editorStill}`;
    },
  },
  {
    id: '8',
    name: 'Clavier (focusMessage envoyé par le service worker, Tab, Échap, Entrée)',
    run: async () => {
      const name = title('8');
      const start = at(1, 21, 30);
      const id = await createInEditor(name, start, plus(start, 30));
      await waitFor('toast with buttons', async () => (await readToast(page))?.buttons.some((b) => b.text.includes('Retirer la réunion')), 10_000);
      await page.locator(X.P.title).click();
      await page.keyboard.press('End');
      const notes: string[] = [];
      const active = () =>
        page.evaluate(() => {
          const a = document.activeElement;
          return a === null ? 'null' : a.id !== '' ? `#${a.id}` : a.tagName;
        });
      expect((await active()) === '#event-title-input', `focus not in the title before: ${await active()}`);
      notes.push(`focusMessage: ${await sendFocusMessage(context)}`);
      await sleep(150);
      const first = await active();
      const firstInside = (await readToast(page))?.focused;
      await sleep(1000);
      const after = await active();
      const afterInside = (await readToast(page))?.focused;
      notes.push(`focus ${first} (${firstInside}), après 1 s ${after} (${afterInside})`);
      expect(first === '#tixcal-toast-host' && after === '#tixcal-toast-host', `focus not kept on the toast: ${notes.join('; ')}`);
      await page.keyboard.press('Tab');
      await sleep(150);
      notes.push(`Tab → ${(await readToast(page))?.focused}`);
      await page.keyboard.press('Tab');
      await sleep(150);
      notes.push(`Tab → ${(await readToast(page))?.focused}`);
      await page.keyboard.press('Escape');
      await sleep(400);
      const back = await active();
      const editorOpen = await X.editorOpen(page);
      notes.push(`Échap → ${back}, éditeur ouvert : ${editorOpen}`);
      expect(back === '#event-title-input', `Escape did not give the focus back: ${back}`);
      expect(editorOpen, 'Escape closed the editor');
      // Enter on "Remove meeting".
      await sendFocusMessage(context);
      await sleep(200);
      for (let i = 0; i < 4 && !((await readToast(page))?.focused ?? '').includes('Retirer la réunion'); i += 1) {
        await page.keyboard.press('Tab');
        await sleep(100);
      }
      expect(((await readToast(page))?.focused ?? '').includes('Retirer la réunion'), 'could not reach « Retirer la réunion » with Tab');
      await page.keyboard.press('Enter');
      const gone = await waitDeleted(id);
      const description = await X.fieldValue(page, X.P.description);
      notes.push(`Entrée sur « Retirer la réunion » → réunion ${gone ? 'supprimée' : 'TOUJOURS LÀ'}, bloc ${description.includes('Réunion Tixeo') ? 'toujours là' : 'retiré'}`);
      await X.cancelEditor(page).catch(() => X.closeAll(page));
      expect(gone && !description.includes('Réunion Tixeo'), notes.join('; '));
      return notes.join(' ; ');
    },
  },
  {
    id: '2a',
    name: 'Modifier, changer le titre, Annuler, « Abandonner les modifications » → réunion intacte',
    run: async () => {
      const a = shared.a;
      expect(a !== undefined, 'needs 1a');
      const { title: name, start, id } = a;
      await openCardOn(name, start);
      await page.locator(X.P.cardEdit).click();
      await page.locator(X.P.title).waitFor({ state: 'visible' });
      await sleep(500);
      await X.typeInto(page, X.P.title, `${name} modifié`, 'none');
      const t0 = Date.now();
      const asked = await X.cancelEditor(page);
      await sleep(6000);
      const toasts = toastsSince(t0);
      expect(await meetingExists(id), `meeting ${id} deleted by a cancel`);
      expect(!toasts.some((t) => /supprimée/.test(t)), `toast: ${toasts.join(' / ')}`);
      return `« Abandonner les modifications » demandé : ${asked} ; réunion ${id} intacte ; messages : ${toasts.join(' / ') || 'aucun'}`;
    },
  },
  {
    id: '2b',
    name: 'Supprimer depuis le pied de l’éditeur, confirmer → réunion supprimée',
    run: async () => {
      const a = shared.a;
      expect(a !== undefined, 'needs 1a');
      const { title: name, start, id } = a;
      await openCardOn(name, start);
      await page.locator(X.P.cardEdit).click();
      await page.locator(X.P.title).waitFor({ state: 'visible' });
      await sleep(500);
      const t0 = Date.now();
      await page.locator('.modal-two-footer button').filter({ hasText: /^Supprimer$/ }).click();
      await X.chooseScopeAndConfirm(page);
      markDeleted(name);
      const gone = await waitDeleted(id);
      await sleep(1500);
      const toasts = toastsSince(t0);
      expect(gone, `meeting ${id} still in Tixeo; toasts: ${toasts.join(' / ')}`);
      return `réunion ${id} → 404 ; messages : ${toasts.join(' / ')}`;
    },
  },
  {
    id: '2h',
    name: 'Suppression depuis la fiche confirmée au clavier (Entrée) → réunion supprimée',
    run: async () => {
      const name = title('2h');
      const start = at(1, 22, 0);
      const id = await createInEditor(name, start, plus(start, 30));
      trackEvent(name, start, false);
      await X.saveEditor(page);
      await sleep(2500);
      await openCardOn(name, start);
      const t0 = Date.now();
      await page.locator(X.P.cardDelete).click();
      const prompt = page.locator(X.P.prompt).last();
      await prompt.waitFor({ state: 'visible', timeout: 5000 });
      await X.confirmButton(prompt).focus();
      await page.keyboard.press('Enter');
      await waitFor('delete prompt closed after Enter', async () => (await page.locator(X.P.prompt).count()) === 0, 10_000);
      markDeleted(name);
      const gone = await waitDeleted(id);
      await sleep(1500);
      const toasts = toastsSince(t0);
      expect(gone, `meeting ${id} still in Tixeo after Enter delete; toasts: ${toasts.join(' / ')}`);
      return `réunion ${id} → 404 après confirmation Entrée ; messages : ${toasts.join(' / ')}`;
    },
  },
  {
    id: '2c-d',
    name: 'Série quotidienne de 4 : supprimer « Cet événement » (2ᵉ), puis « Cet événement et les suivants » (3ᵉ)',
    run: async () => {
      const name = title('S1');
      const start = at(2, 19, 0);
      const id = await createInEditor(name, start, plus(start, 30), { interval: 1, unit: 'Jour', count: 4 });
      trackEvent(name, start, true);
      await X.saveEditor(page);
      await sleep(4000);
      const before = startsOf(await listOccurrences(context, id));
      const notes = [`avant : ${before.map(local).join(', ')}`];
      expect(before.length === 4, `expected 4 occurrences, got ${before.length}`);
      // (c) the 2nd occurrence alone.
      let t0 = Date.now();
      await openCardOn(name, plus(start, 24 * 60));
      await X.deleteFromCard(page, 'single');
      await sleep(5000);
      const afterSingle = startsOf(await listOccurrences(context, id));
      notes.push(`après « Cet événement » (2ᵉ) : ${afterSingle.map(local).join(', ')} ; messages : ${toastsSince(t0).join(' / ')}`);
      const okSingle = afterSingle.length === 3 && !afterSingle.includes(before[1] ?? '') && afterSingle.includes(before[0] ?? '');
      // (d) the 3rd and following.
      t0 = Date.now();
      await openCardOn(name, plus(start, 2 * 24 * 60));
      await X.deleteFromCard(page, 'future');
      await sleep(5000);
      const afterFuture = startsOf(await listOccurrences(context, id));
      notes.push(`après « et les suivants » (3ᵉ) : ${afterFuture.map(local).join(', ')} ; messages : ${toastsSince(t0).join(' / ')}`);
      const okFuture = afterFuture.length === 1 && afterFuture[0] === before[0];
      sub('2c', 'Série, « Cet événement »', okSingle, notes[1] ?? '');
      sub('2d', 'Série, « Cet événement et les suivants »', okFuture, notes[2] ?? '');
      expect(okSingle && okFuture, notes.join(' | '));
      return notes.join(' | ');
    },
  },
  {
    id: '2f',
    name: 'Série : changer l’heure d’une occurrence, « Cet événement » → seule elle bouge dans Tixeo',
    run: async () => {
      const name = title('S2');
      const start = at(2, 20, 0);
      const id = await createInEditor(name, start, plus(start, 30), { interval: 1, unit: 'Jour', count: 4 });
      trackEvent(name, start, true);
      await X.saveEditor(page);
      await sleep(4000);
      const before = await listOccurrences(context, id);
      const notes = [`avant : ${startsOf(before).map(local).join(', ')}`];
      expect(before.length === 4, `expected 4 occurrences, got ${before.length}`);
      const second = plus(start, 24 * 60);
      await openCardOn(name, second);
      await page.locator(X.P.cardEdit).click();
      await page.locator(X.P.title).waitFor({ state: 'visible' });
      await sleep(500);
      const t0 = Date.now();
      await X.typeInto(page, X.P.startTime, '20:45', 'Enter');
      await X.typeInto(page, X.P.endTime, '21:15', 'Enter');
      await page.locator(X.P.save).click();
      const prompt = page.locator(X.P.prompt).last();
      await prompt.waitFor({ state: 'visible', timeout: 5000 });
      await prompt.locator('label').filter({ hasText: /^Cet événement$/ }).first().click();
      await X.confirmButton(prompt).click();
      await waitFor('editor closed', async () => !(await X.editorOpen(page)) && (await page.locator(X.P.prompt).count()) === 0, 15_000);
      await sleep(6000);
      const after = await listBetweenDays(start, plus(start, 5 * 24 * 60));
      const mine = after.filter((o) => String(o.subject ?? '').includes(name));
      notes.push(`après : ${mine.map((o) => `${local(String(o.startDateTime))}${o.id === id ? '' : ` (${o.id})`}`).sort().join(', ')} ; messages : ${toastsSince(t0).join(' / ')}`);
      const starts = mine.map((o) => local(String(o.startDateTime))).sort();
      const expected = [start, plus(second, 45), plus(start, 2 * 24 * 60), plus(start, 3 * 24 * 60)].map((d) => `${ymd(d)} ${X.hhmm(d)}`).sort();
      expect(JSON.stringify(starts) === JSON.stringify(expected), `${notes.join(' | ')} — attendu ${expected.join(', ')}`);
      for (const o of mine) if (typeof o.id === 'string') trackMeeting(o.id);
      shared.s2 = { title: name, start, id };
      return notes.join(' | ');
    },
  },
  {
    id: '2e',
    name: 'Série, « Tous les événements » → toute la série supprimée',
    run: async () => {
      const name = title('S3');
      const start = at(2, 21, 0);
      const id = await createInEditor(name, start, plus(start, 30), { interval: 1, unit: 'Jour', count: 4 });
      trackEvent(name, start, true);
      await X.saveEditor(page);
      await sleep(4000);
      const before = startsOf(await listOccurrences(context, id));
      expect(before.length === 4, `expected 4 occurrences, got ${before.length}`);
      const t0 = Date.now();
      await openCardOn(name, plus(start, 24 * 60));
      await X.deleteFromCard(page, 'all');
      markDeleted(name);
      await sleep(5000);
      const after = await listBetweenDays(start, plus(start, 5 * 24 * 60));
      const left = after.filter((o) => String(o.subject ?? '').includes(name));
      const exists = await meetingExists(id);
      const toasts = toastsSince(t0);
      expect(left.length === 0, `left in Tixeo: ${left.map((o) => local(String(o.startDateTime))).join(', ')}; toasts: ${toasts.join(' / ')}`);
      return `4 occurrences avant, 0 après (GET série : ${exists ? 'existe encore' : '404'}) ; messages : ${toasts.join(' / ')}`;
    },
  },
  {
    id: '3',
    name: 'Répétition personnalisée : toutes les 2 semaines, lundi et vendredi, 5 fois',
    run: async () => {
      const name = title('R');
      const start = nextWeekday(1, 19);
      const t0 = Date.now();
      const id = await createInEditor(name, start, plus(start, 30), { interval: 2, unit: 'Semaine', addDays: ['ve'], count: 5 });
      trackEvent(name, start, true);
      const toast = await waitFor('creation toast', async () => watch.find('Réunion Tixeo', t0), 10_000).catch(() => undefined);
      await X.saveEditor(page);
      await sleep(4000);
      const expected = [0, 4, 14, 18, 28].map((days) => {
        const d = new Date(start);
        d.setDate(d.getDate() + days);
        return `${ymd(d)} ${X.hhmm(d)}`;
      });
      const got = startsOf(await listOccurrences(context, id)).map(local);
      // What Proton shows: its grid, week by week.
      const proton: string[] = [];
      for (const days of [0, 4, 7, 11, 14, 18, 21, 25, 28, 32]) {
        const d = new Date(start);
        d.setDate(d.getDate() + days);
        if (days % 7 === 0) await X.showWeekOf(page, d);
        if ((await cellCount(name, d)) > 0) proton.push(`${ymd(d)} ${X.hhmm(start)}`);
      }
      const message = toast?.text.split('\n').join(' — ') ?? '(pas de message)';
      const notes = `Proton : ${proton.join(', ')} | Tixeo : ${got.join(', ')} | attendu : ${expected.join(', ')} | message : ${message}`;
      expect(JSON.stringify(got) === JSON.stringify(expected) && JSON.stringify(proton) === JSON.stringify(expected), notes);
      expect(/récurrente ajoutée/.test(message) && !/sans répétition/.test(message), notes);
      return notes;
    },
  },
  {
    id: '4',
    name: 'Dupliquer un événement avec réunion → avis de copie, « Remplacer par une nouvelle réunion », originale intacte',
    run: async () => {
      const b = shared.b;
      expect(b !== undefined, 'needs 1b');
      const { title: name, start, id } = b;
      await openCardOn(name, start);
      const t0 = Date.now();
      await page.locator(X.P.cardDuplicate).click();
      await page.locator(X.P.title).waitFor({ state: 'visible', timeout: 10_000 });
      const toast = await waitFor('copy warning', async () => {
        const t = await readToast(page);
        return t?.text.includes('Copie d’un événement') ? t : null;
      }, 10_000).catch(() => null);
      expect(toast !== null, `no copy warning; toasts: ${toastsSince(t0).join(' / ')}`);
      const copyName = title('4 copie');
      await X.typeInto(page, X.P.title, copyName, 'none');
      expect(await clickToastButton(page, 'Remplacer par une nouvelle réunion'), `no replace button: ${JSON.stringify(toast.buttons.map((b) => b.text))}`);
      const newId = await waitFor('new meeting in the description', async () => {
        const found = umiOf(await X.fieldValue(page, X.P.description));
        return found !== null && found !== id ? found : null;
      }, 20_000);
      trackMeeting(newId);
      trackEvent(copyName, start);
      const location = await X.fieldValue(page, X.P.location);
      await X.saveEditor(page);
      await sleep(5000);
      const originalOk = await meetingExists(id);
      const copyOk = await meetingExists(newId);
      expect(originalOk && copyOk, `original ${id}: ${originalOk}, copy ${newId}: ${copyOk}`);
      return `avis « ${toast.text.split('\n')[0]} » ; nouvelle réunion ${newId} ≠ ${id} ; Lieu : ${umiOf(location) === newId ? 'nouveau lien' : location} ; les deux existent ; messages : ${toastsSince(t0).join(' / ')}`;
    },
  },
  {
    id: '5a',
    name: '« Rejoindre » : événement dans ~3 min avec réunion → pastille, boutons de fiche, clic sur la pastille',
    run: async () => {
      const name = title('5a');
      const start = new Date(Date.now() + 3 * 60_000);
      start.setSeconds(0, 0);
      const id = await createInEditor(name, start, plus(start, 15));
      trackEvent(name, start);
      await X.saveEditor(page);
      await X.showWeekOf(page, start);
      const column = page.locator('[data-testid="calendar-week-day-view:weekday-column"]').nth((start.getDay() + 6) % 7);
      const cell = column.locator(`.calendar-eventcell[title="${name}"]`).first();
      const t0 = Date.now();
      await waitFor('pill in the grid', async () => (await cell.locator('[data-tixcal-join]').count()) > 0, 30_000);
      const pillAfter = (Date.now() - t0) / 1000;
      await cell.scrollIntoViewIfNeeded();
      await shot(page, '5a-pill');
      // The card's buttons.
      await cell.click({ position: { x: 5, y: 5 } });
      await page.locator(X.P.cardEdit).waitFor({ state: 'visible', timeout: 10_000 });
      const card = page.locator(X.P.popover).first();
      await waitFor('card buttons', async () => (await card.locator('[data-tixcal-join]').count()) > 0, 10_000);
      await sleep(800);
      const buttons = await inClosedShadow<{ text: string; x: number; y: number }[]>(page, '.eventpopover [data-tixcal-join]', `function () { return [...this.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { text: b.innerText.trim(), x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); }`);
      await shot(page, '5a-card');
      // "Copy link" copies.
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://calendar.proton.me' }).catch(() => undefined);
      await page.evaluate(() => navigator.clipboard.writeText('-')).catch(() => undefined);
      const copy = buttons?.find((b) => b.text.includes('Copier'));
      if (copy !== undefined) await page.mouse.click(copy.x, copy.y);
      await sleep(700);
      const clipboard = await page.evaluate(() => navigator.clipboard.readText()).catch((error: unknown) => `(lecture impossible : ${String(error).slice(0, 80)})`);
      // Escape after "Copy link" (focus on our button): does the card close?
      await page.keyboard.press('Escape');
      await sleep(600);
      const escapeClosed = (await page.locator(X.P.cardEdit).count()) === 0;
      if (!escapeClosed) {
        await page.locator(`${X.P.popover} button`).filter({ hasText: /Fermer la fenêtre/ }).first().click();
        await sleep(500);
      }
      await X.closeAll(page);
      // The pill opens Tixeo without opening the card.
      const pill = cell.locator('[data-tixcal-join]').first();
      const box = await pill.boundingBox();
      expect(box !== null, 'pill has no box');
      const cardBefore = (await page.locator(X.P.cardEdit).count()) > 0;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const hit = await page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return element === null ? 'null' : `${element.tagName}${element.hasAttribute('data-tixcal-join') ? '[data-tixcal-join]' : ''}.${String(element.className).slice(0, 40)}`;
      }, { x, y });
      const opened = context.waitForEvent('page', { timeout: 10_000 }).catch(() => null);
      await page.mouse.click(x, y);
      const tab = await opened;
      await sleep(800);
      const cardOpened = (await page.locator(X.P.cardEdit).count()) > 0;
      const tabUrl = tab?.url() ?? '(none)';
      const tabUrlInitial = tab === null ? '' : await tab.evaluate(() => location.href).catch(() => '');
      if (tab !== null) await tab.close().catch(() => undefined);
      await page.bringToFront();
      await X.closeAll(page);
      shared.join = { title: name, start, id };
      const notes = `pastille après ${pillAfter.toFixed(1)} s ; boutons de fiche : ${JSON.stringify(buttons?.map((b) => b.text))} ; « Copier le lien » → presse-papiers « ${clipboard} », puis Échap ${escapeClosed ? 'ferme' : 'NE ferme PAS'} la fiche ; clic pastille → onglet ${tabUrl || tabUrlInitial}, fiche ouverte avant : ${cardBefore}, après : ${cardOpened} ; élément sous le clic : ${hit}`;
      expect(tab !== null && umiOf(tabUrl || tabUrlInitial) === id, notes);
      expect(!cardOpened, notes);
      expect(buttons?.some((b) => b.text.includes('Rejoindre')) === true && buttons.some((b) => b.text.includes('Copier')), notes);
      expect(umiOf(clipboard) === id, notes);
      return notes;
    },
  },
  {
    id: '5b',
    name: 'Réunion ajoutée à un événement en cours → pastille ≤ 20 s ; bloc retiré → pastille partie ≤ 20 s',
    run: async () => {
      const name = title('5b');
      const start = new Date(Date.now() - 5 * 60_000);
      start.setSeconds(0, 0);
      const end = plus(start, 20);
      await X.openNewEditor(page);
      await X.fillEvent(page, name, { start, end });
      trackEvent(name, start);
      await X.saveEditor(page);
      await sleep(2000);
      // Add the meeting from "Edit".
      await openCardOn(name, start);
      await page.locator(X.P.cardEdit).click();
      await page.locator(X.P.title).waitFor({ state: 'visible' });
      await sleep(500);
      await X.chooseTixeo(page);
      const id = await X.waitForMeetingInForm(page);
      trackMeeting(id);
      await X.saveEditor(page);
      let t0 = Date.now();
      const column = page.locator('[data-testid="calendar-week-day-view:weekday-column"]').nth((start.getDay() + 6) % 7);
      const cell = column.locator(`.calendar-eventcell[title="${name}"]`).first();
      const appeared = await waitFor('pill after adding', async () => (await cell.locator('[data-tixcal-join]').count()) > 0, 25_000).then(() => (Date.now() - t0) / 1000).catch(() => null);
      const addToasts = toastsSince(t0);
      // Remove the block from the description.
      await openCardOn(name, start);
      await page.locator(X.P.cardEdit).click();
      await page.locator(X.P.title).waitFor({ state: 'visible' });
      await sleep(500);
      const description = await X.fieldValue(page, X.P.description);
      const without = description.replace(/———— Réunion Tixeo ————[\s\S]*?————————————————/, '').trim();
      await X.typeInto(page, X.P.description, without, 'none');
      await X.saveEditor(page);
      t0 = Date.now();
      const gone = await waitFor('pill gone', async () => (await cell.locator('[data-tixcal-join]').count()) === 0, 25_000).then(() => (Date.now() - t0) / 1000).catch(() => null);
      await sleep(3000);
      const removeToasts = toastsSince(t0);
      const meeting = await meetingExists(id);
      const notes = `pastille apparue après ${appeared ?? '> 25'} s (messages : ${addToasts.join(' / ') || 'aucun'}) ; bloc retiré → pastille partie après ${gone ?? '> 25'} s (messages : ${removeToasts.join(' / ') || 'aucun'}) ; réunion ${id} ${meeting ? 'existe encore' : '404'}`;
      expect(appeared !== null && appeared <= 20 && gone !== null && gone <= 20, notes);
      return notes;
    },
  },
  {
    id: '5c',
    name: 'Événement 23:00 → 00:00 : l’état de Proton donne les bonnes heures (l’en-tête de la fiche se trompe de date)',
    run: async () => {
      const name = title('5c');
      const start = at(1, 23, 0);
      await X.openNewEditor(page);
      await X.fillEvent(page, name, { start, end: plus(start, 60) });
      trackEvent(name, start);
      await X.saveEditor(page);
      await sleep(1500);
      await openCardOn(name, start);
      const header = await page.evaluate(() => {
        const card = document.querySelector('.eventpopover');
        const times = [...(card?.querySelectorAll('time[datetime]') ?? [])].map((t) => `${t.getAttribute('datetime')}=« ${t.textContent} »`);
        const box = card?.querySelector('[data-testid^="calendar-event-header"]');
        // What the extension reads since 0.1.8 (readCardTimes): the bridge's answer about the card.
        let state: { start: number; end: number; tzid: string } | null = null;
        const target = card?.querySelector('time') ?? card;
        if (target !== null && target !== undefined) {
          const listener = (event: Event) => {
            try {
              state = JSON.parse(String((event as CustomEvent).detail));
            } catch {
              state = null;
            }
          };
          target.addEventListener('tixcal:join', listener);
          target.dispatchEvent(new CustomEvent('tixcal:read-join', { bubbles: true }));
          target.removeEventListener('tixcal:join', listener);
        }
        return { testid: box?.getAttribute('data-testid') ?? null, text: box?.textContent ?? null, times, state };
      });
      await X.closeAll(page);
      // The grid's Dates carry the wall time in their UTC fields (src/proton/join.ts viewInstant).
      const state = header.state as { start: number; end: number; tzid: string } | null;
      const wall = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
      const expected = `${ymd(start)} 23:00 → ${ymd(plus(start, 60))} 00:00`;
      const read = state === null ? 'illisible' : `${wall(state.start)} → ${wall(state.end)}`;
      expect(read === expected, `Proton's state for the card: ${read}, expected ${expected}`);
      return `état de Proton : ${read} (${state?.tzid ?? '?'}) ; en-tête ${header.testid} : « ${header.text} » ; ${header.times.join(' ; ')}`;
    },
  },
];

/** Sub-results of a scenario that checks several things. */
function sub(id: string, name: string, ok: boolean, evidence: string): void {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', evidence });
}


async function listBetweenDays(from: Date, to: Date): Promise<Occurrence[]> {
  const { listBetween } = await import('./lib.ts');
  return listBetween(context, new Date(from.getTime() - 3600_000).toISOString(), to.toISOString());
}

// ---- Probes (9) -----------------------------------------------------------------

async function probes(): Promise<void> {
  const stored = await sessionStorage(context, ['protonHealth']);
  const health = stored.protonHealth;
  const changed = [...workerLines, ...pageLines].filter((line) => line.includes('Proton has changed'));
  const empty = health === undefined || (typeof health === 'object' && health !== null && Object.keys(health).length === 0);
  results.push({
    id: '9',
    name: 'Sondes : protonHealth vide, aucune ligne « [tixeo] Proton has changed »',
    status: empty && changed.length === 0 ? 'PASS' : 'FAIL',
    evidence: `protonHealth = ${JSON.stringify(health)} ; lignes « Proton has changed » : ${changed.length}`,
  });
}

// ---- Cleanup ----------------------------------------------------------------------

async function cleanup(): Promise<string[]> {
  const left: string[] = [];
  // Join tabs opened by the pill.
  for (const other of context.pages()) if (other.url().includes('/meeting/join')) await other.close().catch(() => undefined);
  await page.bringToFront().catch(() => undefined);
  await X.closeAll(page).catch(() => undefined);
  for (const event of ledger.events) {
    if (event.deleted === true) continue;
    const [y, m, d] = event.day.split('-').map(Number);
    const date = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1, 12);
    try {
      await X.showWeekOf(page, date);
      if ((await cellCount(event.title, date)) === 0) {
        // Moved or already gone: look at the whole week.
        const any = await page.locator(`.calendar-eventcell[title="${event.title}"]`).count();
        if (any === 0) {
          event.deleted = true;
          continue;
        }
      }
      const cell = page.locator(`.calendar-eventcell[title="${event.title}"]`).first();
      await cell.scrollIntoViewIfNeeded();
      // Top left: away from the "Join" pill, which would open the meeting instead.
      await cell.click({ position: { x: 4, y: 4 } });
      await page.locator(X.P.cardDelete).waitFor({ state: 'visible', timeout: 10_000 });
      await page.locator(X.P.cardDelete).click();
      const prompt = page.locator(X.P.prompt).last();
      await prompt.waitFor({ state: 'visible', timeout: 5000 });
      const all = prompt.locator('label').filter({ hasText: /Tous les événements/ });
      if ((await all.count()) > 0) await all.first().click();
      await X.confirmButton(prompt).click();
      await waitFor('prompt closed', async () => (await page.locator(X.P.prompt).count()) === 0, 10_000);
      await sleep(1500);
      event.deleted = true;
      log(`  cleanup: deleted event « ${event.title} »`);
    } catch (error) {
      left.push(`événement « ${event.title} » (${event.day}) : ${String(error).slice(0, 120)}`);
      await shot(page, `cleanup-${event.title.replace(/\W+/g, '-')}`);
      await X.closeAll(page).catch(() => undefined);
    }
    saveLedger();
  }
  await sleep(5000);
  const finished: string[] = [];
  for (const id of ledger.meetings) {
    try {
      const meeting = await getMeeting(context, id);
      if (meeting === null) continue;
      const status = await deleteMeeting(context, id);
      const still = await meetingExists(id);
      if (still && (meeting.state === 'STARTED' || meeting.state === 'STOPPED')) {
        // Tixeo refuses (400 · 1021) to delete a meeting that has started: it stays in its history.
        left.push(`réunion Tixeo ${id} (« ${String(meeting.subject)} ») : ${String(meeting.state)}, Tixeo refuse de la supprimer (1021) — elle reste dans l’historique Tixeo`);
        finished.push(id);
      } else if (still) left.push(`réunion Tixeo ${id} (« ${String(meeting.subject)} ») : DELETE ${status}, existe encore`);
      else log(`  cleanup: deleted meeting ${id} via the API (${status})`);
    } catch (error) {
      left.push(`réunion Tixeo ${id} : ${String(error).slice(0, 120)}`);
    }
  }
  const remaining = [];
  for (const id of ledger.meetings) if (!finished.includes(id) && (await meetingExists(id).catch(() => true))) remaining.push(id);
  ledger.meetings = remaining;
  ledger.events = ledger.events.filter((event) => event.deleted !== true);
  saveLedger();
  return left;
}

// ---- Main -------------------------------------------------------------------------

process.on('unhandledRejection', (error) => log(`unhandled rejection: ${String(error).split('\n')[0]}`));
const wanted = process.argv.slice(2);
const onlyCleanup = wanted.includes('cleanup');
const browser = await open();
context = browser.context;
let left: string[] = [];
try {
  await waitForSignIn(context);
  page = await protonPage(context);
  await tixeoPage(context);
  await page.bringToFront();
  const worker = await serviceWorker(context);
  worker.on('console', (message) => {
    const line = `${message.type()} ${message.text()}`;
    workerLines.push(line);
    if (line.includes('[tixeo]')) log(`  [sw] ${line}`);
  });
  page.on('console', (message) => {
    const line = `${message.type()} ${message.text()}`;
    if (line.includes('[tixeo]') || line.includes('tixcal')) {
      pageLines.push(line);
      log(`  [page] ${line}`);
    }
  });
  watch = new ToastWatch(page).start();
  if (!onlyCleanup) {
    for (const scenario of scenarios) {
      if (wanted.length > 0 && !wanted.includes(scenario.id)) continue;
      log(`== ${scenario.id} ${scenario.name}`);
      try {
        const evidence = await scenario.run();
        results.push({ id: scenario.id, name: scenario.name, status: 'PASS', evidence });
        log(`   PASS ${evidence}`);
      } catch (error) {
        const path = await shot(page, `fail-${scenario.id}`);
        const message = error instanceof Error ? error.message : String(error);
        results.push({ id: scenario.id, name: scenario.name, status: 'FAIL', evidence: `${message} (capture : ${path})` });
        log(`   FAIL ${message} (${path})`);
        if (!(error instanceof Check)) log(String((error as Error).stack ?? error));
        await X.closeAll(page).catch(() => undefined);
      }
    }
    if (wanted.length === 0 || wanted.includes('9')) await probes();
  }
} finally {
  if ((page as Page | undefined) !== undefined) {
    left = await cleanup().catch((error) => [`cleanup failed: ${String(error)}`]);
  }
  (watch as ToastWatch | undefined)?.stop();
  writeOut('sw-console.log', workerLines.join('\n'));
  writeOut('page-console.log', pageLines.join('\n'));
  writeOut('results.json', JSON.stringify({ results, left }, null, 2));
  for (const r of results) console.log(`${r.status.padEnd(7)} ${r.id.padEnd(5)} ${r.name}\n        ${r.evidence}`);
  console.log(left.length === 0 ? 'Cleanup: nothing left behind.' : `Cleanup: LEFT BEHIND:\n  ${left.join('\n  ')}`);
  if (!browser.attached) await browser.close();
  else await browser.close();
}
