import { describe, expect, it } from 'vitest';
import { addGrantedServer, type GrantedServerSteps, serverAskedKey, serverOfOrigin } from '../../src/tixeo/granted-servers';

describe('serverAskedKey', () => {
  it('namespaces per-server keys in storage.session', () => {
    expect(serverAskedKey('tixeo.corp.example')).toBe('serverAsked:tixeo.corp.example');
  });
});

describe('serverOfOrigin', () => {
  it('reads the host of a granted server origin', () => {
    expect(serverOfOrigin('https://tixeo.corp.example/*')).toBe('tixeo.corp.example');
  });

  it.each([
    'https://cloud.tixeo.com/*',
    'https://*/*',
    'https://*.tixeo.com/*',
    'http://tixeo.corp.example/*',
    'https://tixeo.corp.example/meet/*',
    'https://tixeo.corp.example:8443/*',
    'https://Tixeo.Corp.Example/*',
    '<all_urls>',
  ])('ignores %s', (origin) => {
    expect(serverOfOrigin(origin)).toBeNull();
  });
});

function steps(state: {
  asked?: boolean;
  known?: boolean;
  granted?: boolean;
  add?: { ok: true } | { ok: false; message: string };
}) {
  const calls: string[] = [];
  const value: GrantedServerSteps = {
    asked: async () => state.asked ?? true,
    isKnown: async () => state.known ?? false,
    stillGranted: async () => state.granted ?? true,
    add: async (server) => {
      calls.push(`add ${server}`);
      return state.add ?? { ok: true };
    },
    refused: async (server, message) => {
      calls.push(`refused ${server}: ${message}`);
    },
  };
  return { value, calls };
}

describe('addGrantedServer', () => {
  it('adds the server whose access was granted (the popup closed under the prompt)', async () => {
    const { value, calls } = steps({});
    await addGrantedServer('tixeo.corp.example', value);
    expect(calls).toEqual(['add tixeo.corp.example']);
  });

  it('leaves a site granted elsewhere alone (no page asked for it)', async () => {
    const { value, calls } = steps({ asked: false });
    await addGrantedServer('example.com', value);
    expect(calls).toEqual([]);
  });

  it('leaves a server already added alone', async () => {
    const { value, calls } = steps({ known: true });
    await addGrantedServer('tixeo.corp.example', value);
    expect(calls).toEqual([]);
  });

  it('leaves a server whose access was taken back alone', async () => {
    const { value, calls } = steps({ granted: false });
    await addGrantedServer('tixeo.corp.example', value);
    expect(calls).toEqual([]);
  });

  it('keeps the reason for the next popup when the server is refused', async () => {
    const { value, calls } = steps({ add: { ok: false, message: 'Pas un serveur Tixeo.' } });
    await addGrantedServer('tixeo.corp.example', value);
    expect(calls).toEqual(['add tixeo.corp.example', 'refused tixeo.corp.example: Pas un serveur Tixeo.']);
  });
});
