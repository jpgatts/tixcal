// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readGridEvent: vi.fn(),
  readRecurringScope: vi.fn(),
  runUpdate: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('@/src/proton/frequency-reader', () => ({
  readGridEvent: mocks.readGridEvent,
  readRecurringScope: mocks.readRecurringScope,
}));
vi.mock('@/src/proton/content/meeting-calls', () => ({ runUpdate: mocks.runUpdate }));
vi.mock('@/src/proton/toast', () => ({ showToast: mocks.showToast }));

import {
  cancelGridDragPrompt,
  confirmGridDragPrompt,
  forgetGridDrag,
  hasArmedGridDrag,
  onGridMousedown,
  onGridMousemove,
  onGridMouseup,
  syncGridDrag,
} from '../../src/proton/content/grid-drag';
import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { clearTrackedServers, serverOf } from '../../src/proton/content/servers';
import { armDrag, resolveDrag, toGridCell } from '../../src/proton/grid-drag';
import { findGridEvent, type GridEvent } from '../../src/proton/react-model';
import { fromVcalRrule } from '../../src/proton/recurrence';

const ID = '0123456789abcdef0123456789abcdef';
const URL = `https://meet.corp.example/meet/meeting/join?umi=${ID}`;
const BLOCK = `———— Réunion Tixeo ————\nRejoindre la réunion : ${URL}\nCode PIN : 123456\n————————————————`;

function rawEvent(overrides: Partial<GridEvent> = {}): GridEvent {
  return {
    uniqueId: 'ev-1',
    uid: 'proton-uid-1',
    isAllDay: false,
    isTemporary: false,
    isSaving: false,
    isDeleted: false,
    // Wall time in Europe/Paris: 2026-12-21 10:00 → 10:30 (09:00Z → 09:30Z).
    start: Date.UTC(2026, 11, 21, 10, 0),
    end: Date.UTC(2026, 11, 21, 10, 30),
    tzid: 'Europe/Paris',
    eventTimeZone: 'Europe/Paris',
    subject: 'Point produit',
    description: BLOCK,
    attendeesEmails: ['bob@example.com'],
    recurring: false,
    rrule: null,
    role: { organizer: true, isOrganizer: true },
    ...overrides,
  };
}

function trustedMouse(type: string, target: EventTarget, clientX: number, clientY: number): MouseEvent {
  const event = new MouseEvent(type, { button: 0, clientX, clientY, bubbles: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('findGridEvent (React fiber reader)', () => {
  it('extracts safe primitives from Proton Week/Month cell fiber props', () => {
    const cell = document.createElement('div');
    const fiber = {
      memoizedProps: {
        tzid: 'Europe/Paris',
        event: {
          uniqueId: 'u-1',
          isAllDay: false,
          isTemporary: false,
          isSaving: false,
          isDeleted: false,
          start: new Date(Date.UTC(2026, 11, 21, 10, 0)),
          end: new Date(Date.UTC(2026, 11, 21, 11, 0)),
          data: {
            eventRecurrence: { id: 1 },
            eventReadResult: {
              result: [
                {
                  selfAddressData: { isOrganizer: true },
                  veventComponent: {
                    uid: { value: 'uid-abc' },
                    summary: { value: 'Hebdo' },
                    description: { value: BLOCK },
                    organizer: { value: 'mailto:alice@example.com' },
                    dtstart: { parameters: { tzid: 'Europe/Paris' } },
                    rrule: { value: { freq: 'WEEKLY', byday: ['MO'] } },
                    attendee: [
                      { value: 'mailto:bob@example.com', parameters: {} },
                      { value: 'MAILTO:carol@example.com' },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
      return: null,
    };
    Object.defineProperty(cell, '__reactFiber$test', { enumerable: true, value: fiber });

    const parsed = findGridEvent(cell);
    expect(parsed).toEqual({
      uniqueId: 'u-1',
      uid: 'uid-abc',
      isAllDay: false,
      isTemporary: false,
      isSaving: false,
      isDeleted: false,
      start: Date.UTC(2026, 11, 21, 10, 0),
      end: Date.UTC(2026, 11, 21, 11, 0),
      tzid: 'Europe/Paris',
      eventTimeZone: 'Europe/Paris',
      subject: 'Hebdo',
      description: BLOCK,
      attendeesEmails: ['bob@example.com', 'carol@example.com'],
      recurring: true,
      rrule: { freq: 'WEEKLY', byday: ['MO'] },
      role: { organizer: true, isOrganizer: true },
    });
  });
});

describe('fromVcalRrule', () => {
  const monday = { year: 2026, month: 12, day: 21 };

  it('converts supported daily, weekly, monthly and yearly vCal rules into Tixeo RRULEs', () => {
    expect(fromVcalRrule({ freq: 'DAILY', interval: 2 }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      rrule: 'FREQ=DAILY;INTERVAL=2;',
    });
    expect(fromVcalRrule({ freq: 'WEEKLY', byday: ['MO', 'WE'] }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;',
    });
    expect(fromVcalRrule({ freq: 'MONTHLY', byday: '3MO' }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      rrule: 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=3;',
    });
    expect(fromVcalRrule({ freq: 'MONTHLY', bymonthday: 21 }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=+21;',
    });
    expect(fromVcalRrule({ freq: 'YEARLY' }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      rrule: 'FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=21;',
    });
    expect(fromVcalRrule({ freq: 'DAILY', count: 5 }, monday, 'Europe/Paris', 'fr')).toMatchObject({
      kind: 'rule',
      count: 5,
    });
  });

  it('refuses unsupported rules instead of approximating them', () => {
    expect(fromVcalRrule({ freq: 'YEARLY', interval: 2 }, monday, 'Europe/Paris', 'fr').kind).toBe('unsupported');
    expect(fromVcalRrule({ freq: 'MONTHLY', byday: '5MO' }, monday, 'Europe/Paris', 'fr').kind).toBe('unsupported');
    expect(fromVcalRrule({ freq: 'DAILY', unknownKeys: true }, monday, 'Europe/Paris', 'fr').kind).toBe('unsupported');
  });
});

function cellOf(overrides: Partial<GridEvent> = {}) {
  const cell = toGridCell(rawEvent(overrides));
  if (cell === null) throw new Error('expected grid cell');
  return cell;
}

function armedOf(grabbed: ReturnType<typeof cellOf>, all: readonly ReturnType<typeof cellOf>[]) {
  const armed = armDrag(grabbed, all, { x: 10, y: 10 });
  if (armed === null) throw new Error('expected armed drag');
  return armed;
}

describe('resolveDrag (pure logic)', () => {
  it('detects a moved timed event and a resized duration', () => {
    const before = cellOf();
    const armed = armedOf(before, [before]);

    // Still saving: wait.
    const saving = cellOf({ isSaving: true, start: Date.UTC(2026, 11, 21, 14, 0), end: Date.UTC(2026, 11, 21, 14, 30) });
    expect(resolveDrag(armed, [saving], 'fr')).toEqual({ kind: 'wait' });

    // Moved to 14:00–14:30.
    const moved = cellOf({ start: Date.UTC(2026, 11, 21, 14, 0), end: Date.UTC(2026, 11, 21, 14, 30) });
    expect(resolveDrag(armed, [moved], 'fr')).toEqual({
      kind: 'update',
      id: ID,
      draft: {
        subject: 'Point produit',
        startDate: '2026-12-21T13:00:00.000Z',
        durationMinutes: 30,
        timeZone: 'Europe/Paris',
        attendeesEmails: ['bob@example.com'],
      },
      expectedStart: '2026-12-21T09:00:00.000Z',
      changes: ['time'],
    });

    // Resized to 10:00–11:15 (75 min).
    const resized = cellOf({ end: Date.UTC(2026, 11, 21, 11, 15) });
    expect(resolveDrag(armed, [resized], 'fr')).toMatchObject({
      kind: 'update',
      draft: { startDate: '2026-12-21T09:00:00.000Z', durationMinutes: 75 },
      expectedStart: '2026-12-21T09:00:00.000Z',
      changes: ['time'],
    });
  });

  it('warns cleanly when a timed event is dragged into the All-Day row', () => {
    const before = cellOf();
    const armed = armedOf(before, [before]);
    const becameAllDay = cellOf({ isAllDay: true });
    const res = resolveDrag(armed, [becameAllDay], 'fr');
    expect(res.kind).toBe('notice');
    if (res.kind === 'notice') expect(res.message).toContain('Toute la journée');
  });

  it('follows a dragged recurring occurrence for single and future scopes', () => {
    const mon = cellOf({
      uniqueId: 'occ-mon',
      start: Date.UTC(2026, 11, 21, 10, 0),
      end: Date.UTC(2026, 11, 21, 10, 30),
      recurring: true,
      rrule: { freq: 'DAILY' },
    });
    const tue = cellOf({
      uniqueId: 'occ-tue',
      start: Date.UTC(2026, 11, 22, 10, 0),
      end: Date.UTC(2026, 11, 22, 10, 30),
      recurring: true,
      rrule: { freq: 'DAILY' },
    });
    const armed = armedOf(tue, [mon, tue]);
    armed.pendingScope = 'single';

    const tueMoved = cellOf({
      uniqueId: 'occ-tue-detached',
      start: Date.UTC(2026, 11, 22, 15, 0),
      end: Date.UTC(2026, 11, 22, 15, 30),
      recurring: true,
      rrule: { freq: 'DAILY' },
    });
    expect(resolveDrag(armed, [mon, tueMoved], 'fr')).toMatchObject({
      kind: 'update',
      id: ID,
      draft: { startDate: '2026-12-22T14:00:00.000Z', durationMinutes: 30 },
      recurring: { scope: 'single', occurrenceStart: '2026-12-22T09:00:00.000Z' },
    });

    armed.pendingScope = 'future';
    expect(resolveDrag(armed, [mon, tueMoved], 'fr')).toMatchObject({
      kind: 'update',
      id: ID,
      draft: { startDate: '2026-12-22T14:00:00.000Z', recurrence: 'FREQ=DAILY;' },
      recurring: { scope: 'future', occurrenceStart: '2026-12-22T09:00:00.000Z' },
    });
  });

  it('ignores someone else’s invitations on armDrag', () => {
    const other = cellOf({ role: { organizer: true, isOrganizer: false } });
    expect(armDrag(other, [other], { x: 0, y: 0 })).toBeNull();
  });
});

describe('grid-drag DOM lifecycle', () => {
  beforeEach(() => {
    bindLifecycle(null);
    forgetGridDrag();
    clearTrackedServers();
    document.documentElement.lang = 'fr';
    document.body.innerHTML = '';
    mocks.readGridEvent.mockReset();
    mocks.readRecurringScope.mockReset();
    mocks.runUpdate.mockReset();
    mocks.showToast.mockReset();
  });

  afterEach(() => {
    forgetGridDrag();
    bindLifecycle(null);
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('ignores plain clicks without drag movement and updates Tixeo on a real drag-and-drop', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">Point produit</div>';
    const cell = document.querySelector('.calendar-eventcell') as HTMLElement;
    const before = rawEvent();
    mocks.readGridEvent.mockReturnValue(before);

    // Plain click (no mousemove >= 4px): disarms immediately.
    onGridMousedown(trustedMouse('mousedown', cell, 100, 100));
    expect(hasArmedGridDrag()).toBe(true);
    expect(serverOf(ID)).toBe('meet.corp.example');
    onGridMouseup(trustedMouse('mouseup', cell, 101, 101));
    expect(hasArmedGridDrag()).toBe(false);
    expect(mocks.runUpdate).not.toHaveBeenCalled();

    // Real drag (> 4px): moves to 14:00–14:30 and fires runUpdate once Proton finishes saving.
    onGridMousedown(trustedMouse('mousedown', cell, 100, 100));
    onGridMousemove(trustedMouse('mousemove', cell, 100, 160));
    onGridMouseup(trustedMouse('mouseup', cell, 100, 160));

    // Proton still saving -> waits.
    mocks.readGridEvent.mockReturnValue(
      rawEvent({ isSaving: true, start: Date.UTC(2026, 11, 21, 14, 0), end: Date.UTC(2026, 11, 21, 14, 30) }),
    );
    syncGridDrag();
    expect(mocks.runUpdate).not.toHaveBeenCalled();

    // Proton finished saving -> updates Tixeo.
    mocks.readGridEvent.mockReturnValue(
      rawEvent({ isSaving: false, start: Date.UTC(2026, 11, 21, 14, 0), end: Date.UTC(2026, 11, 21, 14, 30) }),
    );
    syncGridDrag();
    expect(mocks.runUpdate).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ startDate: '2026-12-21T13:00:00.000Z', durationMinutes: 30 }),
      undefined,
      '2026-12-21T09:00:00.000Z',
      ['time'],
    );
    expect(hasArmedGridDrag()).toBe(false);
  });

  it('waits for a recurring confirmation prompt, cancels on Cancel/backdrop, and applies scope on confirm', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">Hebdo</div>';
    const cell = document.querySelector('.calendar-eventcell') as HTMLElement;
    const recurringRaw = rawEvent({ recurring: true, rrule: { freq: 'WEEKLY', byday: ['MO'] } });
    mocks.readGridEvent.mockReturnValue(recurringRaw);

    // 1. User cancels prompt -> never updates.
    onGridMousedown(trustedMouse('mousedown', cell, 10, 10));
    onGridMousemove(trustedMouse('mousemove', cell, 10, 80));
    onGridMouseup(trustedMouse('mouseup', cell, 10, 80));
    document.body.insertAdjacentHTML('beforeend', '<dialog class="modal-two-dialog prompt"></dialog>');
    syncGridDrag();
    cancelGridDragPrompt();
    expect(hasArmedGridDrag()).toBe(false);
    document.querySelector('dialog')?.remove();

    // 2. User confirms prompt with scope 'all' -> waits for prompt close, then updates Tixeo.
    onGridMousedown(trustedMouse('mousedown', cell, 10, 10));
    onGridMousemove(trustedMouse('mousemove', cell, 10, 80));
    onGridMouseup(trustedMouse('mouseup', cell, 10, 80));
    document.body.insertAdjacentHTML('beforeend', '<dialog class="modal-two-dialog prompt"></dialog>');
    const prompt = document.querySelector('dialog') as Element;
    syncGridDrag();
    mocks.readRecurringScope.mockReturnValue('all');
    confirmGridDragPrompt(prompt);
    // Prompt still open -> wait.
    syncGridDrag();
    expect(mocks.runUpdate).not.toHaveBeenCalled();

    // Prompt closes and grid cell shows updated time.
    prompt.remove();
    mocks.readGridEvent.mockReturnValue(
      rawEvent({
        recurring: true,
        rrule: { freq: 'WEEKLY', byday: ['MO'] },
        start: Date.UTC(2026, 11, 21, 16, 0),
        end: Date.UTC(2026, 11, 21, 16, 30),
      }),
    );
    syncGridDrag();
    expect(mocks.runUpdate).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ startDate: '2026-12-21T15:00:00.000Z', recurrence: 'FREQ=WEEKLY;BYDAY=MO;' }),
      { scope: 'all', occurrenceStart: '2026-12-21T09:00:00.000Z' },
      undefined,
      ['time'],
    );
  });
});
