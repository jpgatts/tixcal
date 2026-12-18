// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BRIDGE_ANSWER,
  BRIDGE_REQUEST,
  bridgeEvent,
  findEventJoin,
  findEventRole,
  findEventZones,
  findFrequencyModel,
  findRecurringChoice,
  findViewZone,
  installBridge,
} from '../../src/proton/react-model';

// The shape read live on 2026-12-11: the button's fiber, then its parents.
const frequencyModel = { type: 'CUSTOM', frequency: 'WEEKLY', interval: 2, weekly: { type: 0, days: [1, 5] }, ends: { type: 'COUNT', count: 5 } };
const sanitizedFrequencyModel = { type: 'CUSTOM', frequency: 'WEEKLY', interval: 2, weekly: { days: [1, 5] }, ends: { type: 'COUNT', count: 5 } };

function element(chain: object[]): object {
  let fiber: object | null = null;
  for (const props of [...chain].reverse()) fiber = { memoizedProps: props, return: fiber };
  return { __reactFiber$abc123: fiber };
}

describe('findFrequencyModel', () => {
  it('finds the frequency control’s own prop and returns a sanitized copy', () => {
    const result = findFrequencyModel(element([{ id: 'x' }, { frequencyModel }]));
    expect(result).toEqual(sanitizedFrequencyModel);
    expect(result).not.toBe(frequencyModel);
  });

  it('finds it in the event form’s model, further up', () => {
    const result = findFrequencyModel(element([{}, {}, { model: { title: '', frequencyModel } }]));
    expect(result).toEqual(sanitizedFrequencyModel);
    expect(result).not.toBe(frequencyModel);
  });

  it('strips unexpected properties, traps and converts Date ends.until without invoking page methods', () => {
    const toJsonTrap = vi.fn(() => 'pwned');
    const getTimeTrap = vi.fn(() => 0);
    const untilDate = new Date(Date.UTC(2027, 0, 15, 12, 0));
    const raw = {
      type: 'CUSTOM',
      frequency: 'MONTHLY',
      interval: 1,
      monthly: { type: -1, extra: 'ignored' },
      ends: { type: 'UNTIL', until: untilDate },
      vcalRruleValue: { until: { year: 2027, month: 1, day: 15, hours: 12, minutes: 0, seconds: 0, isUTC: true, extra: 1 } },
      toJSON: toJsonTrap,
      evil: 'dropped',
    };
    const result = findFrequencyModel(element([{ frequencyModel: raw }]));
    expect(result).toEqual({
      type: 'CUSTOM',
      frequency: 'MONTHLY',
      interval: 1,
      monthly: { type: -1 },
      ends: { type: 'UNTIL', until: untilDate.toISOString() },
      vcalRruleValue: { until: { year: 2027, month: 1, day: 15, hours: 12, minutes: 0, seconds: 0, isUTC: true } },
    });
    expect(JSON.stringify(result)).not.toContain('pwned');
    expect(toJsonTrap).not.toHaveBeenCalled();

    // A spoofed object with a custom getTime method is ignored without invoking it.
    const spoofed = { type: 'CUSTOM', frequency: 'DAILY', interval: 1, ends: { type: 'UNTIL', until: { getTime: getTimeTrap } } };
    expect(findFrequencyModel(element([{ frequencyModel: spoofed }]))).toEqual({
      type: 'CUSTOM',
      frequency: 'DAILY',
      interval: 1,
      ends: { type: 'UNTIL' },
    });
    expect(getTimeTrap).not.toHaveBeenCalled();
  });

  it('answers null without React, or without the model', () => {
    expect(findFrequencyModel({})).toBeNull();
    expect(findFrequencyModel(null)).toBeNull();
    expect(findFrequencyModel(element([{ value: 1 }, { model: { title: '' } }]))).toBeNull();
  });
});

describe('findRecurringChoice', () => {
  const setType = () => undefined;

  it('reads the radios’ types and the selected type (WebClients SelectRecurringType)', () => {
    expect(findRecurringChoice(element([{ id: 'recurringTypeChoice1' }, { types: [3, 2, 1], type: 2, setType }]))).toEqual({
      types: [3, 2, 1],
      type: 2,
    });
  });

  it('reads a single offered type from the modal when no radio is drawn', () => {
    expect(findRecurringChoice(element([{}, {}, { types: [1], isAttendee: false, onConfirm: setType }]))).toEqual({
      types: [1],
      type: null,
    });
  });

  it('ignores a `types` prop that does not belong to these components', () => {
    expect(findRecurringChoice(element([{}, { types: [1, 2] }]))).toBeNull();
  });
});

describe('stale fibers', () => {
  it('reads the version React is showing, not the one the node was created with', () => {
    // Two trees, as React keeps them: the node points at the old one.
    const fresh = { type: 'CUSTOM', frequency: 'DAILY', interval: 3 };
    const stale = { type: 'ONCE' };
    const rootFresh: Record<string, unknown> = { memoizedProps: {}, return: null };
    const rootStale: Record<string, unknown> = { memoizedProps: {}, return: null };
    const fiberRoot = { current: rootFresh };
    rootFresh.stateNode = fiberRoot;
    rootStale.stateNode = fiberRoot;
    const parentFresh = { memoizedProps: { model: { frequencyModel: fresh } }, return: rootFresh };
    const parentStale = { memoizedProps: { model: { frequencyModel: stale } }, return: rootStale };
    const nodeFresh: Record<string, unknown> = { memoizedProps: {}, return: parentFresh };
    const nodeStale: Record<string, unknown> = { memoizedProps: {}, return: parentStale, alternate: nodeFresh };
    nodeFresh.alternate = nodeStale;
    expect(findFrequencyModel({ __reactFiber$x: nodeStale })).toEqual(fresh);
    expect(findFrequencyModel({ __reactFiber$x: nodeFresh })).toEqual(fresh);
  });
});

describe('findEventZones', () => {
  // The model read live on 2026-12-11 (dates abridged): start and end zones apart.
  const model = (start: string, end: string) => ({
    initialTzid: 'Europe/Paris',
    frequencyModel,
    start: { date: new Date(2026, 11, 17), time: new Date(2000, 0, 1, 6), tzid: start },
    end: { date: new Date(2026, 11, 17), time: new Date(2000, 0, 1, 21, 30), tzid: end },
  });

  it('reads the zones of the start and the end on the event form’s model', () => {
    expect(findEventZones(element([{ id: 'event-date-input' }, {}, { model: model('America/New_York', 'Asia/Vladivostok') }]))).toEqual({
      start: 'America/New_York',
      end: 'Asia/Vladivostok',
    });
  });

  it('answers null for a zone the model lacks, and null without the model', () => {
    expect(findEventZones(element([{ model: { frequencyModel, start: {}, end: { tzid: '' } } }]))).toEqual({ start: null, end: null });
    expect(findEventZones(element([{ model: { title: '' } }]))).toBeNull();
    expect(findEventZones({})).toBeNull();
    expect(findEventZones(null)).toBeNull();
  });

  it('reads the version React is showing, not the one the node was created with', () => {
    const rootFresh: Record<string, unknown> = { memoizedProps: {}, return: null };
    const rootStale: Record<string, unknown> = { memoizedProps: {}, return: null };
    const fiberRoot = { current: rootFresh };
    rootFresh.stateNode = fiberRoot;
    rootStale.stateNode = fiberRoot;
    const parentFresh = { memoizedProps: { model: model('America/New_York', 'Asia/Vladivostok') }, return: rootFresh };
    const parentStale = { memoizedProps: { model: model('Europe/Paris', 'Europe/Paris') }, return: rootStale };
    const nodeFresh: Record<string, unknown> = { memoizedProps: {}, return: parentFresh };
    const nodeStale: Record<string, unknown> = { memoizedProps: {}, return: parentStale, alternate: nodeFresh };
    nodeFresh.alternate = nodeStale;
    const fresh = { start: 'America/New_York', end: 'Asia/Vladivostok' };
    expect(findEventZones({ __reactFiber$x: nodeStale })).toEqual(fresh);
    expect(findEventZones({ __reactFiber$x: nodeFresh })).toEqual(fresh);
  });
});

describe('findViewZone', () => {
  it('reads the view’s zone on the card’s props, next to its event (shape read live on 2026-12-11)', () => {
    const event = { start: new Date(Date.UTC(2026, 11, 17, 10)), isAllDay: false };
    const chain = [{ dateTime: '10:00' }, { startDate: event.start, formatTime: () => '' }, { tzid: 'Europe/Paris' }, { event, tzid: 'America/New_York', view: 1 }];
    expect(findViewZone(element(chain))).toBe('America/New_York');
  });

  it('answers null without a card above, or without React', () => {
    expect(findViewZone(element([{ tzid: 'America/New_York' }]))).toBeNull();
    expect(findViewZone({})).toBeNull();
    expect(findViewZone(null)).toBeNull();
  });
});

describe('findEventRole', () => {
  // WebClients: the model's `organizer` and `isOrganizer` (propertiesToModel,
  // from getSelfAddressData).
  const bob = { email: 'bob@example.com', cn: 'Bob' };

  it('reads the editor’s model: an invitation, the user’s own, a personal event', () => {
    const chain = (model: object) => element([{ id: 'event-date-input' }, {}, { model: { frequencyModel, ...model } }]);
    expect(findEventRole(chain({ organizer: bob, isOrganizer: false }))).toEqual({ organizer: true, isOrganizer: false });
    expect(findEventRole(chain({ organizer: bob, isOrganizer: true }))).toEqual({ organizer: true, isOrganizer: true });
    expect(findEventRole(chain({ isOrganizer: false }))).toEqual({ organizer: false, isOrganizer: false });
  });

  /** A card: the clicked button under the popover, whose read model is handed down to a sibling subtree. */
  function card(event: object, below: object | null): object {
    const popover: Record<string, unknown> = { memoizedProps: { event, tzid: 'Europe/Paris', view: 1 }, return: null };
    const header: Record<string, unknown> = { memoizedProps: { title: 'x' }, return: popover };
    const button: Record<string, unknown> = { memoizedProps: { 'data-testid': 'event-popover:delete' }, return: header };
    header.child = button;
    const content: Record<string, unknown> = { memoizedProps: below === null ? {} : { model: below }, return: popover };
    header.sibling = content;
    popover.child = header;
    return { __reactFiber$abc: button };
  }

  it('finds the model the card is drawn from, below the popover', () => {
    const model = { frequencyModel: { type: 'ONCE' }, organizer: bob, isOrganizer: false, title: 'Invitation' };
    expect(findEventRole(card({ data: {} }, model))).toEqual({ organizer: true, isOrganizer: false });
  });

  it('falls back on the event’s read result', () => {
    const event = {
      data: {
        eventReadResult: {
          result: [{ veventComponent: { organizer: { value: 'mailto:bob@example.com' } }, selfAddressData: { isOrganizer: false, isAttendee: true } }],
        },
      },
    };
    expect(findEventRole(card(event, null))).toEqual({ organizer: true, isOrganizer: false });
    const personal = { data: { eventReadResult: { result: [{ veventComponent: {}, selfAddressData: { isOrganizer: false } }] } } };
    expect(findEventRole(card(personal, null))).toEqual({ organizer: false, isOrganizer: false });
  });

  it('answers null when Proton’s verdict cannot be read', () => {
    expect(findEventRole(card({ data: {} }, null))).toBeNull();
    // A model without the verdict is not taken for one.
    expect(findEventRole(element([{ model: { frequencyModel, organizer: bob } }]))).toBeNull();
    expect(findEventRole({})).toBeNull();
    expect(findEventRole(null)).toBeNull();
  });

  it('keeps walking past an inner fiber whose event carries no readable role', () => {
    const outer = {
      model: { frequencyModel, organizer: bob, isOrganizer: false },
    };
    const inner = { event: { data: {} }, tzid: 'Europe/Paris' };
    expect(findEventRole(element([inner, outer]))).toEqual({ organizer: true, isOrganizer: false });
  });
});

describe('findEventJoin', () => {
  it('rejects a spoofed Date-like object without invoking its getTime method', () => {
    const trap = vi.fn(() => Date.UTC(2026, 11, 17, 10));
    const event = {
      isAllDay: false,
      start: { getTime: trap },
      end: new Date(Date.UTC(2026, 11, 17, 11)),
      data: { eventReadResult: { result: [{ veventComponent: { description: { value: '' } } }] } },
    };
    expect(findEventJoin(element([{ event, tzid: 'Europe/Paris' }]))).toBeNull();
    expect(trap).not.toHaveBeenCalled();
  });

  it('keeps walking past an inner fiber with an incomplete event object', () => {
    const link = 'https://cloud.tixeo.com/meet/meeting/join?umi=0123456789abcdef0123456789abcdef';
    const start = new Date(Date.UTC(2026, 11, 17, 10));
    const end = new Date(Date.UTC(2026, 11, 17, 11));
    const inner = { event: { data: {} }, tzid: 'Europe/Paris' };
    const outer = {
      event: {
        isAllDay: false,
        start,
        end,
        data: {
          eventReadResult: {
            result: [
              {
                veventComponent: {
                  description: { value: `———— Réunion Tixeo ————\nRejoindre la réunion : ${link}\n————————————————` },
                },
              },
            ],
          },
        },
      },
      tzid: 'Europe/Paris',
    };
    expect(findEventJoin(element([inner, outer]))).toEqual({
      link,
      start: start.getTime(),
      end: end.getTime(),
      tzid: 'Europe/Paris',
    });
  });
});

describe('installBridge', () => {
  let controller: AbortController | null = null;

  afterEach(() => {
    controller?.abort();
    controller = null;
    document.body.innerHTML = '';
  });

  it('replaces any previous bridge on re-injection and requires the per-injection token', () => {
    const el = document.createElement('div');
    document.body.append(el);
    Object.defineProperty(el, '__reactFiber$t', {
      enumerable: true,
      value: { memoizedProps: { frequencyModel: { type: 'ONCE' } }, return: null },
    });

    const first = installBridge('token-one');
    expect(first).not.toBeNull();
    // Double injection aborts the first bridge so listeners never accumulate.
    controller = installBridge('token-two');
    expect(first?.signal.aborted).toBe(true);

    // Static unauthenticated event name and old token get no answer.
    const oldReplies: string[] = [];
    el.addEventListener(BRIDGE_ANSWER, (e) => oldReplies.push(String((e as CustomEvent).detail)));
    el.addEventListener(bridgeEvent(BRIDGE_ANSWER, 'token-one'), (e) => oldReplies.push(String((e as CustomEvent).detail)));
    el.dispatchEvent(new CustomEvent(BRIDGE_REQUEST, { bubbles: true }));
    el.dispatchEvent(new CustomEvent(bridgeEvent(BRIDGE_REQUEST, 'token-one'), { bubbles: true }));
    expect(oldReplies).toEqual([]);

    // Current token answers exactly once.
    const replies: string[] = [];
    el.addEventListener(bridgeEvent(BRIDGE_ANSWER, 'token-two'), (e) => replies.push(String((e as CustomEvent).detail)));
    el.dispatchEvent(new CustomEvent(bridgeEvent(BRIDGE_REQUEST, 'token-two'), { bubbles: true }));
    expect(replies).toEqual(['{"type":"ONCE"}']);
  });

  it('refuses an empty token', () => {
    expect(installBridge('')).toBeNull();
  });
});
