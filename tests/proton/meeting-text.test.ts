import { describe, expect, it } from 'vitest';
import {
  BLOCK_START,
  hasMeetingBlock,
  locationAfter,
  locationReplacing,
  locationWithout,
  meetingBlock,
  meetingIdFrom,
  meetingLinkFrom,
  meetingServerFrom,
  parseMeetingLink,
  withMeetingBlock,
  withoutMeetingBlock,
} from '../../src/proton/meeting-text';

const meeting = { url: 'https://cloud.tixeo.com/meet/meeting/join?umi=abcd', pinCode: '123456', shortId: '987' };

describe('meeting text', () => {
  it('writes the join link, PIN and ID in French on a French page', () => {
    expect(meetingBlock(meeting, 'fr-FR')).toBe(
      [
        '———— Réunion Tixeo ————',
        'Rejoindre la réunion : https://cloud.tixeo.com/meet/meeting/join?umi=abcd',
        'Code PIN : 123456',
        'ID de réunion : 987',
        '————————————————',
      ].join('\n'),
    );
  });

  it('omits what the server did not return', () => {
    expect(meetingBlock({ url: meeting.url }, 'en')).not.toMatch(/PIN|ID/);
  });

  it('appends after an existing description, and is recognised afterwards', () => {
    const text = withMeetingBlock('Ordre du jour\n\n', meeting, 'fr');
    expect(text.startsWith('Ordre du jour\n\n———— Réunion Tixeo')).toBe(true);
    expect(hasMeetingBlock(text)).toBe(true);
    expect(hasMeetingBlock('Ordre du jour')).toBe(false);
    expect(hasMeetingBlock(withMeetingBlock('', meeting, 'en'))).toBe(true);
  });

  it('fills an empty location and keeps one the user typed', () => {
    expect(locationAfter('  ', meeting)).toBe(meeting.url);
    expect(locationAfter('Salle Everest', meeting)).toBe('Salle Everest');
  });

  it('reads the meeting id back from the block', () => {
    const id = '0123456789abcdef0123456789abcdef';
    const link = { url: `https://cloud.tixeo.com/meet/meeting/join?umi=${id}` };
    expect(meetingIdFrom(withMeetingBlock('Ordre du jour', link, 'fr'))).toBe(id);
    expect(meetingIdFrom(withMeetingBlock('', link, 'en'))).toBe(id);
  });

  it('finds no id without a block, before it, or after it', () => {
    const other = 'https://cloud.tixeo.com/meet/meeting/join?umi=ffffffffffffffffffffffffffffffff';
    expect(meetingIdFrom(other)).toBeNull();
    expect(meetingIdFrom(withMeetingBlock(other, { url: 'https://example.com' }, 'fr'))).toBeNull();
    expect(meetingIdFrom(`${withMeetingBlock('', { url: 'https://example.com' }, 'fr')}\n\n${other}`)).toBeNull();
  });

  it('removes the block and keeps the text around it', () => {
    const text = `${withMeetingBlock('Ordre du jour', meeting, 'fr')}\n\nÀ préparer : budget`;
    expect(withoutMeetingBlock(text)).toBe('Ordre du jour\n\nÀ préparer : budget');
    expect(withoutMeetingBlock(withMeetingBlock('', meeting, 'en'))).toBe('');
    expect(withoutMeetingBlock('Rien à retirer')).toBe('Rien à retirer');
  });

  it('swaps the old link in the location case-insensitively and preserves surrounding room text', () => {
    const fresh = { url: 'https://cloud.tixeo.com/meet/meeting/join?umi=new' };
    expect(locationReplacing('https://cloud.tixeo.com/meet/meeting/join?umi=ABCD', 'abcd', fresh)).toBe(fresh.url);
    expect(locationReplacing('Salle Everest — https://cloud.tixeo.com/meet/meeting/join?umi=abcd', 'abcd', fresh)).toBe(
      `Salle Everest — ${fresh.url}`,
    );
    expect(locationReplacing('Salle Everest', 'abcd', fresh)).toBe('Salle Everest');
    expect(locationReplacing('', 'abcd', fresh)).toBe(fresh.url);
  });

  it('takes a meeting’s link back out of the location, and nothing else', () => {
    expect(locationWithout('https://cloud.tixeo.com/meet/meeting/join?umi=ABCD', 'abcd')).toBe('');
    expect(locationWithout('Salle Everest — https://cloud.tixeo.com/meet/meeting/join?umi=abcd', 'abcd')).toBe('Salle Everest');
    expect(locationWithout('Salle Everest', 'abcd')).toBe('Salle Everest');
    // Another meeting's link is not this one's to remove.
    expect(locationWithout('https://cloud.tixeo.com/meet/meeting/join?umi=ffff', 'abcd')).toBe(
      'https://cloud.tixeo.com/meet/meeting/join?umi=ffff',
    );
  });
});


describe('meetingServerFrom', () => {
  const id = '0123456789abcdef0123456789abcdef';
  it('reads the host of the join link, in lower case', () => {
    const meeting = { id, url: `https://Test.Tixeo.com/meet/meeting/join?umi=${id}` };
    expect(meetingServerFrom(withMeetingBlock('Ordre du jour', meeting, 'fr'))).toBe('test.tixeo.com');
  });

  it('is null without a block, or with a link that is not a meeting’s', () => {
    expect(meetingServerFrom(`https://cloud.tixeo.com/meet/meeting/join?umi=${id}`)).toBeNull();
    const notAMeeting = { url: 'https://cloud.tixeo.com/meet/' };
    expect(meetingServerFrom(withMeetingBlock('', notAMeeting, 'fr'))).toBeNull();
  });

  it('ignores a plain-http link and an explicit port', () => {
    expect(meetingServerFrom(withMeetingBlock('', { id, url: `http://evil.example/meet/meeting/join?umi=${id}` }, 'fr'))).toBeNull();
    expect(meetingServerFrom(withMeetingBlock('', { id, url: `https://evil.example:8443/meet/meeting/join?umi=${id}` }, 'fr'))).toBeNull();
  });
});

describe('parseMeetingLink & security regressions (Lot 2.1)', () => {
  const idA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const idB = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  it('keeps meetingIdFrom, meetingServerFrom and meetingLinkFrom synchronized on forged blocks', () => {
    // Bare ?umi= decoy before a legitimate join link: all three agree on idB.
    const decoyFirst = [
      BLOCK_START,
      `Note : ?umi=${idA}`,
      `Rejoindre la réunion : https://cloud.tixeo.com/meet/meeting/join?umi=${idB}`,
      '————————————————',
    ].join('\n');
    expect(meetingIdFrom(decoyFirst)).toBe(idB);
    expect(meetingServerFrom(decoyFirst)).toBe('cloud.tixeo.com');
    expect(meetingLinkFrom(decoyFirst)).toBe(`https://cloud.tixeo.com/meet/meeting/join?umi=${idB}`);

    // Forged URL with explicit port or wrong path: ignored by all three.
    const badHostFirst = [
      BLOCK_START,
      `Rejoindre la réunion : https://evil.example:8443/meet/meeting/join?umi=${idA}`,
      `https://evil.example/other?umi=${idA}`,
      `https://user:pass@cloud.tixeo.com/meet/meeting/join?umi=${idA}`,
      '————————————————',
    ].join('\n');
    expect(meetingIdFrom(badHostFirst)).toBeNull();
    expect(meetingServerFrom(badHostFirst)).toBeNull();
    expect(meetingLinkFrom(badHostFirst)).toBeNull();

    // Direct parseMeetingLink strips surrounding punctuation and normalises host/id case.
    expect(parseMeetingLink(`(https://Cloud.Tixeo.com/meet/meeting/join?umi=${idA.toUpperCase()}).`)).toEqual({
      id: idA,
      server: 'cloud.tixeo.com',
      link: `https://cloud.tixeo.com/meet/meeting/join?umi=${idA.toUpperCase()}`,
    });
  });

  it('bounds an unclosed block so user notes after it are preserved', () => {
    const unclosedWithBlank = [
      'Ordre du jour',
      '',
      BLOCK_START,
      `Rejoindre la réunion : https://cloud.tixeo.com/meet/meeting/join?umi=${idA}`,
      'Code PIN : 123456',
      '',
      'Notes importantes à conserver',
      'Deuxième ligne',
    ].join('\n');
    expect(meetingIdFrom(unclosedWithBlank)).toBe(idA);
    expect(withoutMeetingBlock(unclosedWithBlank)).toBe('Ordre du jour\n\nNotes importantes à conserver\nDeuxième ligne');

    const unclosedNoBlank = [
      BLOCK_START,
      `Rejoindre la réunion : https://cloud.tixeo.com/meet/meeting/join?umi=${idA}`,
      'Notes sans ligne vide',
    ].join('\n');
    expect(meetingIdFrom(unclosedNoBlank)).toBe(idA);
    expect(withoutMeetingBlock(unclosedNoBlank)).toBe('Notes sans ligne vide');
  });

  it('does not interpret $& / $1 replacement patterns in locationReplacing', () => {
    const weird = { url: 'https://cloud.tixeo.com/meet/meeting/join?umi=new&note=$&$1$$' };
    expect(locationReplacing('Salle — https://cloud.tixeo.com/meet/meeting/join?umi=abcd', 'abcd', weird)).toBe(
      `Salle — ${weird.url}`,
    );
  });

  it('runs in linear time on 30 KB adversarial inputs (no quadratic ReDoS)', () => {
    const bigSpaces = ' '.repeat(30_000);
    const bigSeparators = '—'.repeat(30_000);
    const bigUrl = `https://cloud.tixeo.com/${'a'.repeat(30_000)}`;
    const bigBlock = `${BLOCK_START}\n${bigUrl}\n————————————————`;

    const started = performance.now();
    expect(withMeetingBlock(`text${bigSpaces}`, meeting, 'fr')).toContain(BLOCK_START);
    expect(meetingIdFrom(bigBlock)).toBeNull();
    expect(meetingServerFrom(bigBlock)).toBeNull();
    expect(meetingLinkFrom(bigBlock)).toBeNull();
    expect(locationWithout(`${bigSeparators}${bigUrl}`, idA)).toBe(`${bigSeparators}${bigUrl}`);
    expect(locationReplacing(bigUrl, idA, meeting)).toBe(bigUrl);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(200);
  });
});
