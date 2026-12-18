import { describe, expect, it } from 'vitest';
import { CREATED_TTL_MS, type CreatedMeetings, createdMeetings, MAX_CLOCK_SKEW_MS } from '../../src/tixeo/created-meetings';

function setup(start = 1_000_000) {
  let stored: CreatedMeetings = {};
  let now = start;
  const registry = createdMeetings(
    {
      get: async () => stored,
      set: async (next) => {
        stored = next;
      },
    },
    () => now,
  );
  return {
    registry,
    stored: () => stored,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('createdMeetings', () => {
  it('keeps every change made at the same time', async () => {
    let stored: CreatedMeetings = {};
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    // A storage that takes its time, like the browser's.
    const registry = createdMeetings(
      {
        get: async () => {
          await tick();
          return stored;
        },
        set: async (next) => {
          await tick();
          stored = next;
        },
      },
      () => 1_000_000,
    );
    await registry.note('cloud.tixeo.com', 'gone');
    await Promise.all([
      registry.note('cloud.tixeo.com', 'a'),
      registry.forget('cloud.tixeo.com', 'gone'),
      registry.note('test.tixeo.com', 'b'),
    ]);
    expect(Object.keys(stored).sort()).toEqual(['cloud.tixeo.com|a', 'test.tixeo.com|b']);
  });

  it('knows a meeting it noted, on its server only', async () => {
    const { registry } = setup();
    await registry.note('cloud.tixeo.com', 'ABC123');
    expect(await registry.has('cloud.tixeo.com', 'abc123')).toBe(true);
    expect(await registry.has('test.tixeo.com', 'abc123')).toBe(false);
    expect(await registry.has('cloud.tixeo.com', 'other')).toBe(false);
  });

  it('forgets a meeting once deleted', async () => {
    const { registry } = setup();
    await registry.note('cloud.tixeo.com', 'abc');
    await registry.forget('cloud.tixeo.com', 'abc');
    expect(await registry.has('cloud.tixeo.com', 'abc')).toBe(false);
  });

  it('forgets a meeting after a day', async () => {
    const { registry, advance, stored } = setup();
    await registry.note('cloud.tixeo.com', 'old');
    advance(CREATED_TTL_MS - 1);
    expect(await registry.has('cloud.tixeo.com', 'old')).toBe(true);
    advance(1);
    expect(await registry.has('cloud.tixeo.com', 'old')).toBe(false);
    await registry.note('cloud.tixeo.com', 'new');
    expect(Object.keys(stored())).toEqual(['cloud.tixeo.com|new']);
  });

  it('forgets every meeting of a removed server', async () => {
    const { registry } = setup();
    await registry.note('cloud.tixeo.com', 'a');
    await registry.note('test.tixeo.com', 'b');
    await registry.forgetServer('test.tixeo.com');
    expect(await registry.has('test.tixeo.com', 'b')).toBe(false);
    expect(await registry.has('cloud.tixeo.com', 'a')).toBe(true);
  });

  it('ignores what is not a time', async () => {
    let stored = { 'cloud.tixeo.com|x': 'soon' } as unknown as CreatedMeetings;
    const registry = createdMeetings(
      {
        get: async () => stored,
        set: async (next) => {
          stored = next;
        },
      },
      () => 5,
    );
    expect(await registry.has('cloud.tixeo.com', 'x')).toBe(false);
  });

  it('tolerates a slight backward clock step (NTP rollback) without evicting entries, but rejects far-future or non-finite times', async () => {
    const { registry, advance } = setup(10_000_000);
    await registry.note('cloud.tixeo.com', 'recent');
    // Clock steps backwards by 1 ms, then by 60 seconds: still kept.
    advance(-1);
    expect(await registry.has('cloud.tixeo.com', 'recent')).toBe(true);
    advance(-60_000);
    expect(await registry.has('cloud.tixeo.com', 'recent')).toBe(true);
    // Past MAX_CLOCK_SKEW_MS in the future: treated as corrupted and evicted.
    advance(-MAX_CLOCK_SKEW_MS);
    expect(await registry.has('cloud.tixeo.com', 'recent')).toBe(false);
  });

  it('serializes has() behind an in-flight note() and forget()', async () => {
    let stored: CreatedMeetings = {};
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const registry = createdMeetings(
      {
        get: async () => {
          await tick();
          return stored;
        },
        set: async (next) => {
          await tick();
          stored = next;
        },
      },
      () => 1_000_000,
    );
    const noted = registry.note('cloud.tixeo.com', 'm1');
    const seenAfterNote = registry.has('cloud.tixeo.com', 'm1');
    const forgotten = registry.forget('cloud.tixeo.com', 'm1');
    const seenAfterForget = registry.has('cloud.tixeo.com', 'm1');
    await Promise.all([noted, forgotten]);
    await expect(seenAfterNote).resolves.toBe(true);
    await expect(seenAfterForget).resolves.toBe(false);
  });
});
