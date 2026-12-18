// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({
  readEventJoin: vi.fn(),
  readViewZone: vi.fn(),
  readCardTimes: vi.fn(),
}));

vi.mock('@/src/proton/frequency-reader', () => reader);
vi.mock('@/src/proton/content/servers', () => ({ knownServers: () => ['cloud.tixeo.com'] }));
vi.mock('@/src/proton/content/page', () => ({ texts: () => ({ join: {} }) }));
vi.mock('@/src/proton/toast', () => ({ showToast: () => undefined }));

import { refreshJoin, removeJoin } from '../../src/proton/content/join';
import { bindLifecycle } from '../../src/proton/content/lifecycle';

const LINK = 'https://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001';
const BLOCK = `———— Réunion Tixeo ————\nRejoindre la réunion : ${LINK}\nCode PIN : 000000\n————————————————`;
const START = Date.UTC(2026, 11, 14, 9, 0);
const END = Date.UTC(2026, 11, 14, 9, 30);
const DURING = START + 60_000;

const pills = () => document.querySelectorAll('.calendar-eventcell [data-tixcal-join]').length;
const cardButtons = () => document.querySelectorAll('.eventpopover [data-tixcal-join]').length;

beforeEach(() => {
  bindLifecycle(null);
  removeJoin();
  reader.readEventJoin.mockReset();
  reader.readViewZone.mockReset();
  reader.readCardTimes.mockReset().mockReturnValue(null);
});

describe('the grid pill', () => {
  // The grid keeps times as Dates whose UTC fields are the wall time in `tzid`.
  const join = (link: string | null) => ({ link, start: START, end: END, tzid: 'UTC' });

  it('comes when a meeting is added to the event, though the block looks the same', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">Point hebdo 10:00</div>';
    reader.readEventJoin.mockReturnValue(join(null));
    refreshJoin(DURING);
    expect(pills()).toBe(0);
    // Saved with a Tixeo block: same title, same time, same place in the grid.
    reader.readEventJoin.mockReturnValue(join(LINK));
    refreshJoin(DURING + 1_000);
    expect(pills()).toBe(0);
    refreshJoin(DURING + 15_000);
    expect(pills()).toBe(1);
  });

  it('goes when the meeting is taken off the event', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">Point hebdo 10:00</div>';
    reader.readEventJoin.mockReturnValue(join(LINK));
    refreshJoin(DURING);
    expect(pills()).toBe(1);
    reader.readEventJoin.mockReturnValue(join(null));
    refreshJoin(DURING + 15_000);
    expect(pills()).toBe(0);
  });

  it('stays while the state cannot be read again for a moment', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">Point hebdo 10:00</div>';
    reader.readEventJoin.mockReturnValue(join(LINK));
    refreshJoin(DURING);
    refreshJoin(DURING); // the pill changed the block's text: read again
    reader.readEventJoin.mockReturnValue(null);
    refreshJoin(DURING + 15_000);
    expect(pills()).toBe(1);
  });

  it('batches all clientWidth reads before any append writes across grid blocks', () => {
    document.body.innerHTML =
      '<div class="calendar-eventcell isLoaded">A</div><div class="calendar-eventcell isLoaded">B</div>';
    reader.readEventJoin.mockReturnValue(join(LINK));
    const events: string[] = [];
    for (const block of document.querySelectorAll<HTMLElement>('.calendar-eventcell')) {
      Object.defineProperty(block, 'clientWidth', {
        configurable: true,
        get() {
          events.push('read');
          return 180;
        },
      });
      const origAppend = block.append.bind(block);
      block.append = (...nodes: (string | Node)[]) => {
        events.push('write');
        origAppend(...nodes);
      };
    }
    refreshJoin(DURING);
    expect(events).toEqual(['read', 'read', 'write', 'write']);
  });

  it('does nothing once the content script lifecycle is invalidated', () => {
    document.body.innerHTML = '<div class="calendar-eventcell isLoaded">A</div>';
    reader.readEventJoin.mockReturnValue(join(LINK));
    const controller = new AbortController();
    bindLifecycle(controller.signal);
    controller.abort();
    refreshJoin(DURING);
    expect(pills()).toBe(0);
  });
});

describe('the card buttons', () => {
  const card = () => {
    document.body.innerHTML = `<div class="eventpopover"><div class="eventpopover-header">
      <time datetime="2026-12-14">lun.</time><time datetime="10:00">10:00</time><time datetime="10:30">10:30</time>
      </div><p>${BLOCK}</p></div>`;
  };
  // 10:00 in New York is 15:00 UTC.
  const NY_START = Date.UTC(2026, 11, 14, 15, 0);

  it('reads the view zone again when it was not known yet', () => {
    vi.stubEnv('TZ', 'UTC');
    card();
    reader.readViewZone.mockReturnValue(null);
    refreshJoin(NY_START + 60_000);
    expect(cardButtons()).toBe(0);
    // The page script answers now: the view is in New York.
    reader.readViewZone.mockReturnValue('America/New_York');
    refreshJoin(NY_START + 60_000);
    expect(cardButtons()).toBe(1);
    vi.unstubAllEnvs();
  });

  it('takes the times from Proton’s state first, without asking the zone', () => {
    card();
    reader.readCardTimes.mockReturnValue({ start: NY_START, end: NY_START + 30 * 60_000 });
    refreshJoin(NY_START + 60_000);
    expect(cardButtons()).toBe(1);
    expect(reader.readViewZone).not.toHaveBeenCalled();
  });

  it('keeps its reading once the zone is known', () => {
    card();
    reader.readViewZone.mockReturnValue('America/New_York');
    refreshJoin(NY_START + 60_000);
    refreshJoin(NY_START + 61_000);
    expect(reader.readViewZone).toHaveBeenCalledTimes(1);
  });

  it('lets Escape reach Proton from its buttons, which closes the card; other keys stay ours', () => {
    card();
    reader.readCardTimes.mockReturnValue({ start: NY_START, end: NY_START + 30 * 60_000 });
    refreshJoin(NY_START + 60_000);
    const host = document.querySelector('.eventpopover [data-tixcal-join]') as HTMLElement;
    const proton = vi.fn();
    document.addEventListener('keydown', proton);
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    document.removeEventListener('keydown', proton);
    expect(proton).toHaveBeenCalledTimes(1);
    expect((proton.mock.calls[0]?.[0] as KeyboardEvent | undefined)?.key).toBe('Escape');
  });
});
