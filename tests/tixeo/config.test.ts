import { describe, expect, it } from 'vitest';
import { apiUrl, DEFAULT_SERVER, parseServer, parseServerOrDefault } from '../../src/tixeo/config';

describe('parseServer', () => {
  it('rejects empty or whitespace input instead of silently defaulting', () => {
    expect(parseServer('')).toBeNull();
    expect(parseServer('   ')).toBeNull();
  });

  it('defaults empty or whitespace input only via parseServerOrDefault', () => {
    expect(parseServerOrDefault('')).toBe(DEFAULT_SERVER);
    expect(parseServerOrDefault('   ')).toBe(DEFAULT_SERVER);
    expect(parseServerOrDefault('Test.Tixeo.com')).toBe('test.tixeo.com');
    expect(parseServerOrDefault('bad host')).toBeNull();
  });

  it('normalises scheme, path, query and case to a bare lowercase host', () => {
    expect(parseServer('Cloud.Tixeo.COM')).toBe('cloud.tixeo.com');
    expect(parseServer('https://tixeo.corp.example/meet/?x=1#home')).toBe('tixeo.corp.example');
    // Pasted from the address bar, with or without the scheme.
    expect(parseServer('tixeo.acme.example/meet')).toBe('tixeo.acme.example');
    expect(parseServer('cloud.tixeo.com/meet/')).toBe('cloud.tixeo.com');
    expect(parseServer('http://meet.internal/')).toBe('meet.internal');
  });

  it.each([
    'tixeo.corp.local:8443',
    'https://tixeo.corp.local:8443/meet/',
    'user:pass@cloud.tixeo.com',
    'my server.com',
    'javascript:alert(1)',
    'ftp://cloud.tixeo.com',
    '*.tixeo.com',
    '-bad.tixeo.com',
    'bad..tixeo.com',
  ])('rejects invalid or unsupported server host: %s', (raw) => {
    expect(parseServer(raw)).toBeNull();
  });
});

describe('apiUrl', () => {
  it('builds an HTTPS TMMS API URL', () => {
    expect(apiUrl('Cloud.Tixeo.com', '/meetings')).toBe('https://cloud.tixeo.com/meet/services/meetings');
  });

  it('rejects empty host, invalid host or relative path', () => {
    expect(() => apiUrl('  ', '/meetings')).toThrow();
    expect(() => apiUrl('bad host', '/meetings')).toThrow();
    expect(() => apiUrl('cloud.tixeo.com', 'meetings')).toThrow();
  });
});
