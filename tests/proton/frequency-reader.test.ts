// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  disposeBridge,
  initBridgeToken,
  readCardTimes,
  readEventZones,
  readFrequencyModel,
  readRecurringScope,
  setBridgeToken,
} from '../../src/proton/frequency-reader';
import { installBridge } from '../../src/proton/react-model';

const prompt = (name: string) => {
  document.body.innerHTML = readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
  return document.querySelector('dialog') as Element;
};

/** Gives every element the page-side view Firefox exposes, with Proton's props. */
function withPageState(root: Element, props: object): void {
  for (const element of [root, ...root.querySelectorAll('*')]) {
    Object.defineProperty(element, 'wrappedJSObject', {
      value: { __reactFiber$t: { memoizedProps: {}, return: { memoizedProps: props, return: null } } },
    });
  }
}

describe('readRecurringScope', () => {
  const setType = () => undefined;

  it('follows the checked radio, whatever type the (possibly stale) props say', () => {
    const dialog = prompt('proton-recurring-delete-prompt-2026-12-11.html');
    withPageState(dialog, { types: [3, 2, 1], type: 3, setType });
    const radios = dialog.querySelectorAll<HTMLInputElement>('input[name="recurringType"]');
    expect(readRecurringScope(dialog)).toBe('single');
    (radios[1] as HTMLInputElement).checked = true;
    expect(readRecurringScope(dialog)).toBe('future');
    (radios[2] as HTMLInputElement).checked = true;
    expect(readRecurringScope(dialog)).toBe('all');
  });

  it('maps the radios on the offered types only', () => {
    const dialog = prompt('proton-recurring-delete-prompt-2026-12-11.html');
    dialog.querySelectorAll('input[name="recurringType"]')[1]?.closest('div, label')?.remove();
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[name="recurringType"]')];
    expect(radios).toHaveLength(2);
    withPageState(dialog, { types: [3, 1], type: 3, setType });
    (radios[1] as HTMLInputElement).checked = true;
    expect(readRecurringScope(dialog)).toBe('all');
  });

  it('follows the labels when Proton reorders the radios', () => {
    const dialog = prompt('proton-recurring-delete-prompt-2026-12-11.html');
    withPageState(dialog, { types: [3, 2, 1], type: 3, setType });
    const labels = [...dialog.querySelectorAll('label[for^="recurringTypeChoice"]')];
    const text = (label: Element, words: string) => {
      const node = [...label.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim() !== '');
      if (node !== undefined) node.textContent = words;
    };
    // "All" first, "This event" last: the checked first radio is "All".
    text(labels[0] as Element, 'Tous les événements');
    text(labels[2] as Element, 'Cet événement');
    expect(readRecurringScope(dialog)).toBe('all');
    (dialog.querySelectorAll<HTMLInputElement>('input[name="recurringType"]')[2] as HTMLInputElement).checked = true;
    expect(readRecurringScope(dialog)).toBe('single');
  });

  it('goes by the order in an unknown language, and refuses a label for a type not offered', () => {
    const dialog = prompt('proton-recurring-delete-prompt-2026-12-11.html');
    withPageState(dialog, { types: [3, 2, 1], type: 3, setType });
    const label = dialog.querySelector('label[for="recurringTypeChoice1"]') as Element;
    const node = [...label.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim() !== '');
    if (node !== undefined) node.textContent = 'Dieses und alle folgenden';
    (dialog.querySelectorAll<HTMLInputElement>('input[name="recurringType"]')[1] as HTMLInputElement).checked = true;
    expect(readRecurringScope(dialog)).toBe('future');

    // "This and following" checked, but Proton offers only single and all.
    const narrow = prompt('proton-recurring-delete-prompt-2026-12-11.html');
    withPageState(narrow, { types: [3, 1], type: 3, setType });
    (narrow.querySelectorAll<HTMLInputElement>('input[name="recurringType"]')[1] as HTMLInputElement).checked = true;
    expect(readRecurringScope(narrow)).toBeNull();
  });

  it('takes the only type offered when no radio is drawn, and nothing from a plain prompt', () => {
    const recurring = prompt('proton-delete-prompt-2026-12-11.html');
    withPageState(recurring, { types: [1], onConfirm: setType });
    expect(readRecurringScope(recurring)).toBe('all');
    const plain = prompt('proton-delete-prompt-2026-12-11.html');
    withPageState(plain, { onConfirm: setType });
    expect(readRecurringScope(plain)).toBeNull();
  });
});

describe('readCardTimes', () => {
  const card = (props: object | null) => {
    document.body.innerHTML = '<div class="eventpopover"><time datetime="2026-12-16">mar.</time></div>';
    const root = document.querySelector('.eventpopover') as Element;
    if (props !== null) withPageState(root, props);
    return root;
  };
  // As the grid keeps them: Dates whose UTC fields are the wall time in `tzid`.
  const event = {
    start: new Date(Date.UTC(2026, 11, 15, 23, 0)),
    end: new Date(Date.UTC(2026, 11, 16, 0, 0)),
    data: { eventReadResult: { result: [{ veventComponent: { description: { value: '' } } }] } },
  };

  it('reads the times of the event from Proton’s state, whatever the header says', () => {
    expect(readCardTimes(card({ event, tzid: 'Europe/Paris' }))).toEqual({
      start: Date.UTC(2026, 11, 15, 22, 0),
      end: Date.UTC(2026, 11, 15, 23, 0),
    });
  });

  it('is null when the state cannot be read', () => {
    expect(readCardTimes(card({ tzid: 'Europe/Paris' }))).toBeNull();
  });
});

describe('readEventZones', () => {
  const editor = () => {
    document.body.innerHTML = readFileSync(resolve(import.meta.dirname, '../fixtures/proton-event-editor-2026-12-10.html'), 'utf8');
    return document.querySelector('dialog') as HTMLElement;
  };

  it('reads the zones from the model above the date field', () => {
    const dialog = editor();
    withPageState(dialog, { model: { frequencyModel: { type: 'ONCE' }, start: { tzid: 'America/New_York' }, end: { tzid: 'Asia/Vladivostok' } } });
    expect(readEventZones(dialog)).toEqual({ start: 'America/New_York', end: 'Asia/Vladivostok' });
  });

  it('is null when the state cannot be read', () => {
    const dialog = editor();
    withPageState(dialog, { model: { title: '' } });
    expect(readEventZones(dialog)).toBeNull();
    document.body.innerHTML = '<div></div>';
    expect(readEventZones(document.body.firstElementChild as HTMLElement)).toBeNull();
  });
});

describe('readFrequencyModel', () => {
  afterEach(() => {
    disposeBridge();
    setBridgeToken(null);
    document.body.innerHTML = '';
  });

  it('returns ONCE only outside <dialog> (quick-create popover), and null inside <dialog> when missing', () => {
    document.body.innerHTML = '<div class="eventpopover"></div><dialog class="modal-two-dialog"></dialog>';
    const popover = document.querySelector('.eventpopover') as HTMLElement;
    const dialog = document.querySelector('dialog') as HTMLElement;
    expect(readFrequencyModel(popover)).toEqual({ type: 'ONCE' });
    expect(readFrequencyModel(dialog)).toBeNull();
  });

  it('falls back to SELECTORS.frequency when #event-frequency-input is absent', () => {
    document.body.innerHTML = '<dialog class="modal-two-dialog"><button data-testid="event-modal/frequency:select">Hebdo</button></dialog>';
    const dialog = document.querySelector('dialog') as HTMLElement;
    withPageState(dialog, { model: { frequencyModel: { type: 'WEEKLY' } } });
    expect(readFrequencyModel(dialog)).toEqual({ type: 'WEEKLY' });
  });

  it('communicates with the page bridge using the per-injection token and stops after disposeBridge', () => {
    document.body.innerHTML = '<dialog class="modal-two-dialog"><button id="event-frequency-input">Hebdo</button></dialog>';
    const dialog = document.querySelector('dialog') as HTMLElement;
    const control = dialog.querySelector('#event-frequency-input') as HTMLElement;
    Object.defineProperty(control, '__reactFiber$bridge', {
      enumerable: true,
      value: { memoizedProps: { frequencyModel: { type: 'DAILY' } }, return: null },
    });

    // Without token initialized, returns null.
    expect(readFrequencyModel(dialog)).toBeNull();

    const token = initBridgeToken();
    const controller = installBridge(token);
    expect(readFrequencyModel(dialog)).toEqual({ type: 'DAILY' });

    // After disposeBridge, bridge listeners are removed and reader returns null.
    disposeBridge();
    expect(controller?.signal.aborted).toBe(true);
    expect(readFrequencyModel(dialog)).toBeNull();
  });
});
