// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { SELECTORS } from '../../src/proton/editor';
import {
  FAILURES_TO_REPORT,
  lostFeatures,
  MENU_ITEM_MARK,
  type Occasion,
  ProbeTracker,
  probe,
  SETTLE_MS,
} from '../../src/proton/probes';

const load = (name: string) => {
  document.body.innerHTML = readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
};
const verdicts = (occasions: readonly Occasion[]) => Object.fromEntries(occasions.map(({ id, ok }) => [id, ok]));

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('probe, on the captures', () => {
  it('finds every part of the full editor where it should be', () => {
    load('proton-edit-editor-2026-12-10.html');
    expect(verdicts(probe(document, () => true))).toEqual({ editor: true, save: true, footer: true, state: true });
  });

  it('expects no footer from the quick-create popover, nor its state', () => {
    load('proton-quick-create-popover-2026-12-10.html');
    expect(verdicts(probe(document, () => true))).toEqual({ editor: true, save: true });
  });

  it('checks an event’s card that can be edited', () => {
    load('proton-event-popover-2026-12-11.html');
    expect(verdicts(probe())).toEqual({ card: true });
  });

  it('says nothing where no landmark is on screen', () => {
    document.body.innerHTML = '<ul><li>Zoom</li></ul><div class="eventpopover">Lecture seule</div>';
    expect(probe()).toEqual([]);
  });
});

describe('probe, when Proton changes', () => {
  it('notices the title field gone, through the save button', () => {
    load('proton-edit-editor-2026-12-10.html');
    document.querySelector(SELECTORS.title)?.setAttribute('id', 'event-name');
    expect(verdicts(probe()).editor).toBe(false);
  });

  it('notices a save that no longer submits the form', () => {
    load('proton-edit-editor-2026-12-10.html');
    (document.querySelector(SELECTORS.saveButton) as HTMLButtonElement).type = 'button';
    expect(verdicts(probe()).save).toBe(false);
  });

  it('notices Cancel without its testid', () => {
    load('proton-edit-editor-2026-12-10.html');
    document.querySelector(SELECTORS.cancelButton)?.removeAttribute('data-testid');
    expect(verdicts(probe()).footer).toBe(false);
  });

  it('notices Proton’s state out of reach', () => {
    load('proton-edit-editor-2026-12-10.html');
    expect(verdicts(probe(document, () => false)).state).toBe(false);
  });

  it('notices a card without its delete button', () => {
    load('proton-event-popover-2026-12-11.html');
    document.querySelector(SELECTORS.cardDelete)?.remove();
    expect(verdicts(probe()).card).toBe(false);
  });

  it('does not require start/end time inputs when all-day is checked', () => {
    load('proton-edit-editor-2026-12-10.html');
    const allDay = document.querySelector<HTMLInputElement>(SELECTORS.allDay) as HTMLInputElement;
    document.querySelector(SELECTORS.startTime)?.remove();
    document.querySelector(SELECTORS.endTime)?.remove();
    allDay.checked = false;
    expect(verdicts(probe()).editor).toBe(false);
    allDay.checked = true;
    expect(verdicts(probe()).editor).toBe(true);
  });

  it('notices the video-conference menu without our entry, not a sidebar list', () => {
    load('proton-event-editor-2026-12-10.html');
    const menu = document.createElement('div');
    menu.className = 'dropdown video-conference-dropdown-content';
    menu.innerHTML = '<ul><li><button><div>Proton Meet</div></button></li><li><button><div>Réunion Zoom</div></button></li></ul>';
    document.body.append(menu);
    const sidebar = document.createElement('ul');
    sidebar.innerHTML = '<li>Zoom (calendrier)</li>';
    document.body.prepend(sidebar);
    expect(probe().filter((occasion) => occasion.id === 'menu').map(({ ok }) => ok)).toEqual([false]);
    const ours = document.createElement('li');
    ours.setAttribute(MENU_ITEM_MARK, '');
    menu.querySelector('ul')?.append(ours);
    expect(verdicts(probe()).menu).toBe(true);
    // Proton renames its menu's class: our entry is not where it should be.
    menu.className = 'dropdown conference-menu';
    expect(verdicts(probe()).menu).toBe(false);
  });
});

describe('ProbeTracker', () => {
  const subject = () => document.createElement('div');

  it('says a probe failing after two occasions in a row, and working after one', () => {
    const tracker = new ProbeTracker();
    expect(FAILURES_TO_REPORT).toBe(2);
    const first = tracker.observe([{ id: 'menu', subject: subject(), ok: false }], 0);
    expect(first.changed.size).toBe(0);
    const late = tracker.observe([{ id: 'menu', subject: subject(), ok: false }], 0);
    expect(late.changed.size).toBe(0); // still settling
    expect(tracker.observe([], SETTLE_MS).changed.size).toBe(0);
    const a = subject();
    const b = subject();
    tracker.observe([{ id: 'menu', subject: a, ok: false }], 10_000);
    // First failure below FAILURES_TO_REPORT never emits { id, ok: true }.
    const firstVerdict = tracker.observe([{ id: 'menu', subject: a, ok: false }], 10_000 + SETTLE_MS);
    expect(firstVerdict.changed.size).toBe(0);
    expect(tracker.isDone('menu', a)).toBe(true);
    tracker.observe([{ id: 'menu', subject: b, ok: false }], 20_000);
    expect(tracker.observe([{ id: 'menu', subject: b, ok: false }], 20_000 + SETTLE_MS).changed.get('menu')).toBe('failing');
    expect(tracker.observe([{ id: 'menu', subject: subject(), ok: true }], 30_000).changed.get('menu')).toBe('ok');
  });

  it('gives Proton time to draw: a part that comes before the verdict is no failure', () => {
    const tracker = new ProbeTracker();
    const editor = subject();
    const waiting = tracker.observe([{ id: 'editor', subject: editor, ok: false }], 1_000);
    expect(waiting.nextAt).toBe(1_000 + SETTLE_MS);
    expect(tracker.observe([{ id: 'editor', subject: editor, ok: true }], 1_200).changed.get('editor')).toBe('ok');
    // One verdict per occasion.
    expect(tracker.observe([{ id: 'editor', subject: editor, ok: false }], 5_000).changed.size).toBe(0);
  });

  it('says what is lost, once each, in order', () => {
    expect(lostFeatures(['card', 'save', 'footer', 'menu'])).toEqual(['create', 'follow', 'join']);
    expect(lostFeatures([])).toEqual([]);
  });
});
