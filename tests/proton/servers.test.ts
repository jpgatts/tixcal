import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearTrackedServers,
  knownServers,
  MAX_TRACKED_SERVERS,
  noteLinkServer,
  noteServer,
  serverField,
  serverOf,
  setKnownServers,
} from '../../src/proton/content/servers';

beforeEach(() => {
  clearTrackedServers();
});

describe('servers of the meetings seen in the page', () => {
  it('takes the link host of a meeting it did not make', () => {
    noteLinkServer('AAA', 'meet.example.com');
    expect(serverOf('aaa')).toBe('meet.example.com');
    expect(serverField('aaa')).toEqual({ server: 'meet.example.com' });
  });

  it('keeps the server a meeting was made on over its link host', () => {
    noteServer('bbb', 'tixeo.corp.example');
    noteLinkServer('BBB', 'meet.corp.example');
    expect(serverOf('bbb')).toBe('tixeo.corp.example');
  });

  it('ignores what it cannot read', () => {
    noteLinkServer('ccc', null);
    noteLinkServer(null, 'x.example.com');
    expect(serverOf('ccc')).toBeUndefined();
    expect(serverField('ccc')).toEqual({});
  });

  it('bounds the number of remembered meetings by evicting the oldest entries', () => {
    for (let i = 0; i <= MAX_TRACKED_SERVERS + 5; i += 1) {
      noteServer(`id-${i}`, `s${i}.example.com`);
    }
    expect(serverOf('id-0')).toBeUndefined();
    expect(serverOf('id-5')).toBeUndefined();
    expect(serverOf(`id-${MAX_TRACKED_SERVERS + 5}`)).toBe(`s${MAX_TRACKED_SERVERS + 5}.example.com`);
    // Oldest entry evicted from madeHere too, so noteLinkServer can record it again.
    noteLinkServer('id-0', 'new.example.com');
    expect(serverOf('id-0')).toBe('new.example.com');
  });

  it('stores and clears the list of known user servers', () => {
    expect(knownServers()).toEqual([]);
    setKnownServers(['cloud.tixeo.com', 'corp.tixeo.example']);
    expect(knownServers()).toEqual(['cloud.tixeo.com', 'corp.tixeo.example']);
    clearTrackedServers();
    expect(knownServers()).toEqual([]);
  });
});
