import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_LIMIT,
  type ActivityEntry,
  ago,
  entryFor,
  needsAttention,
  readJournal,
  withEntry,
} from '../../src/shared/activity';

const context = { at: 1000, server: 'cloud.tixeo.com', meetingId: 'abc', subject: '  Point équipe ' };

describe('entryFor', () => {
  it('tells a success', () => {
    expect(entryFor('create', { ok: true }, context)).toEqual({
      at: 1000,
      operation: 'create',
      outcome: 'done',
      server: 'cloud.tixeo.com',
      meetingId: 'abc',
      subject: 'Point équipe',
    });
  });

  it('keeps the notice of an update Tixeo did not fully apply vs one skipped on purpose', () => {
    const partial = entryFor('update', { ok: true, notice: 'Titre non suivi' }, context);
    expect(partial).toMatchObject({ outcome: 'partial', message: 'Titre non suivi' });
    const skipped = entryFor('update', { ok: true, skipped: true, notice: 'Réunion en cours' }, context);
    expect(skipped).toMatchObject({ outcome: 'skipped', message: 'Réunion en cours' });
  });

  it('distinguishes a skipped deletion from a partial deletion', () => {
    const refused = entryFor('delete', { ok: true, deleted: false, notice: 'Réunion en cours' }, context);
    expect(refused).toMatchObject({ outcome: 'skipped', message: 'Réunion en cours' });
    const partial = entryFor('delete', { ok: true, deleted: true, notice: 'Réunion Tixeo en cours conservée\nLes suivantes ont été supprimées.' }, context);
    expect(partial).toMatchObject({
      outcome: 'partial',
      message: 'Réunion Tixeo en cours conservée\nLes suivantes ont été supprimées.',
    });
  });

  it('says nothing of a meeting left alone without a word', () => {
    expect(entryFor('delete', { ok: true, deleted: false }, context)).toBeNull();
  });

  it('tells a sign-out apart from a failure', () => {
    expect(entryFor('create', { ok: false, reason: 'signed-out', message: 'Connectez-vous' }, context)).toMatchObject({
      outcome: 'signed-out',
      message: 'Connectez-vous',
    });
    expect(entryFor('update', { ok: false, reason: 'error', message: 'Refusé' }, context)).toMatchObject({
      outcome: 'failed',
      message: 'Refusé',
    });
  });

  it('drops a blank title', () => {
    expect(entryFor('create', { ok: true }, { ...context, subject: '  ' })).not.toHaveProperty('subject');
  });
});

describe('withEntry', () => {
  const created: ActivityEntry = { at: 1, operation: 'create', outcome: 'done', server: 'cloud.tixeo.com', meetingId: 'ABC', subject: 'Point' };

  it('puts the latest first', () => {
    const deleted: ActivityEntry = { at: 2, operation: 'delete', outcome: 'done', server: 'cloud.tixeo.com', meetingId: 'zzz' };
    expect(withEntry([created], deleted).map((entry) => entry.at)).toEqual([2, 1]);
  });

  it('gives a deletion the title of the same meeting, on the same server', () => {
    const deleted: ActivityEntry = { at: 2, operation: 'delete', outcome: 'done', server: 'cloud.tixeo.com', meetingId: 'abc' };
    expect(withEntry([created], deleted)[0]?.subject).toBe('Point');
    const elsewhere = { ...deleted, server: 'test.tixeo.com' };
    expect(withEntry([created], elsewhere)[0]?.subject).toBeUndefined();
  });

  it('keeps the last ones only', () => {
    let journal: ActivityEntry[] = [];
    for (let at = 0; at < ACTIVITY_LIMIT + 5; at++) journal = withEntry(journal, { ...created, at });
    expect(journal).toHaveLength(ACTIVITY_LIMIT);
    expect(journal[0]?.at).toBe(ACTIVITY_LIMIT + 4);
  });
});

describe('readJournal', () => {
  it('keeps well-formed entries only and rejects non-finite timestamps', () => {
    const good = { at: 1, operation: 'update', outcome: 'failed', server: 's', message: 'x' };
    expect(
      readJournal([
        good,
        { at: '1' },
        { ...good, at: Number.NaN },
        { ...good, at: Number.POSITIVE_INFINITY },
        { ...good, at: Number.NEGATIVE_INFINITY },
        null,
        { ...good, outcome: 'maybe' },
      ]),
    ).toEqual([good]);
    expect(readJournal(undefined)).toEqual([]);
  });
});

describe('needsAttention', () => {
  it('is true when the latest did not go through', () => {
    const done: ActivityEntry = { at: 2, operation: 'create', outcome: 'done', server: 's' };
    expect(needsAttention([])).toBe(false);
    expect(needsAttention([done, { ...done, outcome: 'failed' }])).toBe(false);
    expect(needsAttention([{ ...done, outcome: 'partial' }, done])).toBe(true);
  });
});

describe('ago', () => {
  const minute = 60_000;
  it('says « just now » under a minute', () => {
    expect(ago(0, 59_000, 'fr', 'à l’instant')).toBe('à l’instant');
  });

  it('counts minutes, hours, then days', () => {
    expect(ago(0, 3 * minute, 'fr', '')).toBe('il y a 3 minutes');
    expect(ago(0, 2 * 60 * minute, 'en', '')).toBe('2 hours ago');
    expect(ago(0, 24 * 60 * minute, 'fr', '')).toBe('hier');
  });
});
