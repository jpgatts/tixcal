import { describe, expect, it } from 'vitest';
import { en, fr } from '../../src/shared/i18n';
import { isRetryableError, messageFor, technicalDetail } from '../../src/tixeo/error-message';
import type { ApiErrorShape } from '../../src/tixeo/types';

const refused = (code: number, detail?: string, endpoint = '/meetings'): ApiErrorShape => ({
  kind: 'invalid',
  status: 400,
  code,
  endpoint,
  ...(detail === undefined ? {} : { detail }),
});

describe('messageFor', () => {
  it('turns the measured past-date refusal into what to do', () => {
    const error = refused(1042, 'Meeting parameter invalid - Meeting start or end date is invalid');
    expect(messageFor(error, fr.service)).toBe(fr.service.ended);
    expect(messageFor(error, en.service)).toBe(en.service.ended);
  });

  it('names the address Tixeo refused', () => {
    const error = refused(1031, 'Email address invalid - Invalid email: pas-une-adresse');
    expect(messageFor(error, fr.service)).toContain('pas-une-adresse');
    expect(messageFor(error, en.service)).toContain('pas-une-adresse');
  });

  it('still explains an address refusal that names none', () => {
    expect(messageFor(refused(1031), fr.service)).toBe(fr.service.invalidEmail(undefined));
  });

  it('tells a refused recurrence from other invalid parameters', () => {
    expect(messageFor(refused(1004, 'Invalid parameter - Invalid recurrence parameter'), fr.service)).toBe(
      fr.service.recurrenceRefused,
    );
    expect(messageFor(refused(1004, 'Invalid parameter - duration with value 0'), fr.service)).toBe(fr.service.invalid);
  });

  it('explains a meeting that can no longer be deleted', () => {
    expect(messageFor(refused(1021, undefined, '/meetings/m1'), fr.service)).toBe(fr.service.alreadyStarted);
  });

  it('points to the administrator for what only they can fix', () => {
    expect(messageFor(refused(1059), fr.service)).toBe(fr.service.notOrganizerOnProfile);
    expect(messageFor(refused(1061), fr.service)).toBe(fr.service.noProfile);
    expect(messageFor(refused(1033), fr.service)).toBe(fr.service.license);
    expect(messageFor(refused(1012), fr.service)).toBe(fr.service.accountDisabled);
    expect(messageFor(refused(1037), fr.service)).toBe(fr.service.domainRefused);
    expect(messageFor(refused(1089), fr.service)).toBe(fr.service.optionDisabled);
  });

  it('falls back on the HTTP status for a code it does not know', () => {
    expect(messageFor({ kind: 'server', status: 500, code: 1000, endpoint: '/meetings' }, fr.service)).toBe(
      fr.service.serverError,
    );
    expect(messageFor({ kind: 'invalid', status: 400, code: 9999, endpoint: '/meetings' }, fr.service)).toBe(
      fr.service.invalid,
    );
    expect(messageFor({ kind: 'network', endpoint: '/meetings' }, fr.service)).toBe(fr.service.network);
  });

  it('never shows a code or the server’s words, in either language', () => {
    const codes = [1000, 1004, 1005, 1007, 1012, 1016, 1021, 1024, 1031, 1034, 1041, 1042, 1059, 1061, 1063, 1064, 1089, 1111];
    for (const texts of [fr.service, en.service]) {
      for (const code of codes) {
        const message = messageFor(refused(code, 'Meeting parameter invalid - something'), texts);
        expect(message).not.toMatch(/\b1\d{3}\b/);
        expect(message).not.toContain('Meeting parameter');
      }
    }
  });
});

describe('technicalDetail', () => {
  it('keeps everything the server said, for the console', () => {
    expect(technicalDetail(refused(1042, 'Meeting start or end date is invalid'))).toBe(
      '/meetings · 400 · code 1042 · Meeting start or end date is invalid',
    );
  });
});

describe('isRetryableError', () => {
  it('returns true for transient network, server and unexpected errors', () => {
    expect(isRetryableError({ kind: 'network', endpoint: '/meetings' })).toBe(true);
    expect(isRetryableError({ kind: 'server', status: 503, endpoint: '/meetings' })).toBe(true);
    expect(isRetryableError({ kind: 'server', status: 500, code: 1000, endpoint: '/meetings' })).toBe(true);
    expect(isRetryableError({ kind: 'unexpected', endpoint: '/meetings' })).toBe(true);
  });

  it('returns false for definitive errors and permanent TMMS codes', () => {
    expect(isRetryableError({ kind: 'forbidden', status: 403, endpoint: '/meetings/m1' })).toBe(false);
    expect(isRetryableError({ kind: 'not-found', status: 404, endpoint: '/meetings/m1' })).toBe(false);
    expect(isRetryableError({ kind: 'invalid', status: 400, endpoint: '/meetings' })).toBe(false);
    expect(isRetryableError({ kind: 'server', status: 500, code: 1024, endpoint: '/meetings' })).toBe(false);
    expect(isRetryableError(refused(1012))).toBe(false);
    expect(isRetryableError(refused(1021))).toBe(false);
    expect(isRetryableError(refused(1033))).toBe(false);
  });
});
