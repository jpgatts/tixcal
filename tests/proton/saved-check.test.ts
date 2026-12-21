// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readEventJoin: vi.fn(),
  showToast: vi.fn(),
  runDelete: vi.fn(),
}));

vi.mock('@/src/proton/frequency-reader', () => ({ readEventJoin: mocks.readEventJoin }));
vi.mock('@/src/proton/toast', () => ({ showToast: mocks.showToast }));
vi.mock('@/src/proton/content/meeting-calls', () => ({ runDelete: mocks.runDelete, openTixeoActions: () => [] }));
vi.mock('@/src/proton/content/page', () => ({ texts: () => ({ page: { savedUnseen: 'gardée' } }) }));

import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { cancelSavedChecks, deleteUnlessSaved, eventInGrid, SAVED_CHECK_MS } from '../../src/proton/content/saved-check';

const ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const join = (id: string | null) => ({
  link: id === null ? null : `https://cloud.tixeo.com/meet/meeting/join?umi=${id.toUpperCase()}`,
  start: 0,
  end: 1,
  tzid: 'UTC',
});

beforeEach(() => {
  bindLifecycle(null);
  cancelSavedChecks();
  document.body.innerHTML =
    '<div class="calendar-eventcell isLoaded">A</div><div class="calendar-eventcell isLoaded">B</div><div class="calendar-dayeventcell">C</div>';
  mocks.readEventJoin.mockReset();
  mocks.showToast.mockReset();
  mocks.runDelete.mockReset();
});

describe('eventInGrid', () => {
  it('finds the event carrying the meeting, in any view, whatever the case of its link', () => {
    mocks.readEventJoin.mockReturnValueOnce(join(null)).mockReturnValueOnce(null).mockReturnValueOnce(join(ID));
    expect(eventInGrid(ID)).toBe(true);
  });

  it('does not take another meeting for it', () => {
    mocks.readEventJoin.mockReturnValue(join(OTHER));
    expect(eventInGrid(ID)).toBe(false);
  });

  it('ignores non-Tixeo links that happen to carry the same umi parameter', () => {
    mocks.readEventJoin.mockReturnValue({
      link: `https://evil.example:8443/other?umi=${ID}`,
      start: 0,
      end: 1,
      tzid: 'UTC',
    });
    expect(eventInGrid(ID)).toBe(false);
  });
});

describe('deleteUnlessSaved', () => {
  const later: (() => void)[] = [];
  const wait = (run: () => void) => later.push(run);
  const remove = vi.fn();

  beforeEach(() => {
    later.length = 0;
    remove.mockReset();
  });

  it('keeps the meeting of an event found in the calendar, and says so', () => {
    mocks.readEventJoin.mockReturnValue(join(ID));
    deleteUnlessSaved(ID, false, remove, wait);
    expect(later).toHaveLength(0);
    expect(remove).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith('warn', 'gardée');
  });

  it('looks again a moment later: the grid draws the saved event after the editor has gone', () => {
    mocks.readEventJoin.mockReturnValue(join(OTHER));
    deleteUnlessSaved(ID, true, remove, wait);
    mocks.readEventJoin.mockReturnValue(join(ID));
    for (const run of later) run();
    expect(remove).not.toHaveBeenCalled();
  });

  it('deletes the meeting of an event nowhere to be found', () => {
    mocks.readEventJoin.mockReturnValue(join(OTHER));
    deleteUnlessSaved(ID, true, remove, wait);
    expect(remove).not.toHaveBeenCalled();
    for (const run of later) run();
    expect(remove).toHaveBeenCalledWith(ID, true);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('cancels pending timers on cancelSavedChecks and skips callbacks after lifecycle invalidation', () => {
    vi.useFakeTimers();
    try {
      mocks.readEventJoin.mockReturnValue(join(OTHER));
      deleteUnlessSaved(ID, false, remove);
      cancelSavedChecks();
      vi.advanceTimersByTime(SAVED_CHECK_MS + 100);
      expect(remove).not.toHaveBeenCalled();

      const controller = new AbortController();
      bindLifecycle(controller.signal);
      deleteUnlessSaved(ID, false, remove);
      controller.abort();
      vi.advanceTimersByTime(SAVED_CHECK_MS + 100);
      expect(remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
