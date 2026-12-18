// @vitest-environment happy-dom


import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardTimes } from '../../src/proton/editor';
import { isJoinTime, JOIN_LEAD_MS, trustedLink, viewInstant } from '../../src/proton/join';
import { meetingLinkFrom } from '../../src/proton/meeting-text';
import { findEventJoin } from '../../src/proton/react-model';

const LINK = 'https://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001';
const BLOCK = `———— Réunion Tixeo ————\nRejoindre la réunion : ${LINK}\nCode PIN : 000000\n————————————————`;

describe('isJoinTime', () => {
  const times = { start: Date.UTC(2026, 11, 14, 9, 0), end: Date.UTC(2026, 11, 14, 9, 30) };

  it('is the time from five minutes before the start until the end', () => {
    expect(JOIN_LEAD_MS).toBe(5 * 60_000);
    expect(isJoinTime(times, times.start - JOIN_LEAD_MS - 1)).toBe(false);
    expect(isJoinTime(times, times.start - JOIN_LEAD_MS)).toBe(true);
    expect(isJoinTime(times, times.start + 12 * 60_000)).toBe(true);
    expect(isJoinTime(times, times.end - 1)).toBe(true);
    expect(isJoinTime(times, times.end)).toBe(false);
  });
});

describe('trustedLink', () => {
  it('keeps a link to a server the user added (cloud or self-hosted)', () => {
    expect(trustedLink(LINK, ['cloud.tixeo.com'])).toBe(LINK);
    expect(trustedLink(LINK.replace('cloud', 'CLOUD'), ['cloud.tixeo.com'])).toBe(LINK);
    const selfHosted = 'https://tixeo.corp.example/meet/meeting/join?umi=a1b2c3d4e5f60718293a4b5c6d7e8f90';
    expect(trustedLink(selfHosted, ['cloud.tixeo.com', 'tixeo.corp.example'])).toBe(selfHosted);
  });

  it('refuses any other host, explicit port, userinfo, unexpected path, bad umi, or no link', () => {
    expect(trustedLink('https://meet.example.net/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com.example.net/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('http://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com:8443/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://phish@cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://user:pass@cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com/other-app?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com/meet/other?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com/meet/../other?umi=00000000000000000000000000000001', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com/meet/meeting/join?umi=not-32-hex', ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('https://cloud.tixeo.com/meet/meeting/join', ['cloud.tixeo.com'])).toBeNull();
    expect(
      trustedLink(
        'https://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001&umi=00000000000000000000000000000002',
        ['cloud.tixeo.com'],
      ),
    ).toBeNull();
    expect(trustedLink(LINK, [])).toBeNull();
    expect(trustedLink(null, ['cloud.tixeo.com'])).toBeNull();
    expect(trustedLink('not a link', ['cloud.tixeo.com'])).toBeNull();
  });
});

describe('viewInstant', () => {
  it('reads the UTC fields as the wall time in the view’s zone', () => {
    // The grid's 10:00 in New York, kept as 10:00Z.
    expect(viewInstant(Date.UTC(2026, 11, 14, 10, 0), 'America/New_York')).toBe(Date.UTC(2026, 11, 14, 15, 0));
    expect(viewInstant(Date.UTC(2026, 11, 14, 10, 0), 'Europe/Paris')).toBe(Date.UTC(2026, 11, 14, 9, 0));
    expect(viewInstant(Number.NaN, 'Europe/Paris')).toBeNaN();
  });
});

describe('meetingLinkFrom', () => {
  it('reads the join link in the block', () => {
    expect(meetingLinkFrom(`Ordre du jour\n\n${BLOCK}`)).toBe(LINK);
  });

  it('ignores a link outside the block, and a description without one', () => {
    expect(meetingLinkFrom(LINK)).toBeNull();
    expect(meetingLinkFrom('')).toBeNull();
  });
});

describe('cardTimes', () => {
  const card = (html: string) => {
    document.body.innerHTML = `<div class="eventpopover">${html}</div>`;
    return document.querySelector('.eventpopover') as Element;
  };

  it('reads the start and end of the captured card', () => {
    document.body.innerHTML = readFileSync(resolve(import.meta.dirname, '../fixtures/proton-event-popover-2026-12-11.html'), 'utf8');
    const times = cardTimes(document.querySelector('.eventpopover') as Element, 'Europe/Paris');
    expect(times).toEqual({ start: Date.UTC(2026, 11, 10, 16, 0), end: Date.UTC(2026, 11, 10, 16, 30) });
    expect(meetingLinkFrom(document.querySelector('.eventpopover')?.textContent ?? '')).toBe(LINK);
  });

  it('reads an event over two days', () => {
    const times = cardTimes(
      card('<time datetime="2026-12-14">lun.</time><time datetime="22:00">22:00</time><time datetime="2026-12-15">mar.</time><time datetime="01:00">01:00</time>'),
      'Europe/Paris',
    );
    expect(times).toEqual({ start: Date.UTC(2026, 11, 14, 21, 0), end: Date.UTC(2026, 11, 15, 0, 0) });
  });

  it('reads an event that ends at midnight, shown with one date', () => {
    const times = cardTimes(
      card('<time datetime="2026-12-31">jeu.</time><time datetime="23:00">23:00</time><time datetime="00:00">00:00</time>'),
      'Europe/Paris',
    );
    expect(times).toEqual({ start: Date.UTC(2026, 11, 31, 22, 0), end: Date.UTC(2026, 11, 31, 23, 0) });
  });

  it('reads the header Proton gives an event from 23:00 to midnight: both dates the end’s (measured live)', () => {
    const times = cardTimes(
      card(
        '<time datetime="2026-12-16">mar., 15 déc. 2026</time> <time datetime="23:00">23:00</time>–<time datetime="2026-12-16">mer., 16 déc. 2026</time> <time datetime="00:00">00:00</time>',
      ),
      'Europe/Paris',
    );
    expect(times).toEqual({ start: Date.UTC(2026, 11, 15, 22, 0), end: Date.UTC(2026, 11, 15, 23, 0) });
  });

  it('has no times for an event that ends when it starts', () => {
    expect(
      cardTimes(card('<time datetime="2026-12-14">lun.</time><time datetime="10:00">10:00</time><time datetime="10:00">10:00</time>')),
    ).toBeNull();
  });

  it('has no times for an all-day event', () => {
    expect(cardTimes(card('<time datetime="2026-12-14">lun.</time>'))).toBeNull();
  });
});

describe('findEventJoin', () => {
  function element(chain: object[]): object {
    let fiber: object | null = null;
    for (const props of [...chain].reverse()) fiber = { memoizedProps: props, return: fiber };
    return { __reactFiber$abc123: fiber };
  }
  const event = (description: string, extra: object = {}) => ({
    start: new Date(Date.UTC(2026, 11, 14, 10, 0)),
    end: new Date(Date.UTC(2026, 11, 14, 10, 30)),
    data: { eventReadResult: { result: [{ veventComponent: { description: { value: description } } }] } },
    ...extra,
  });

  it('reads the link and the times of the event above a grid block', () => {
    expect(findEventJoin(element([{ className: 'x' }, { event: event(BLOCK), tzid: 'Europe/Paris' }]))).toEqual({
      link: LINK,
      start: Date.UTC(2026, 11, 14, 10, 0),
      end: Date.UTC(2026, 11, 14, 10, 30),
      tzid: 'Europe/Paris',
    });
  });

  it('has a null link for an event without a block', () => {
    expect(findEventJoin(element([{ event: event('Rien'), tzid: 'Europe/Paris' }]))?.link).toBeNull();
  });

  it('answers null before decryption, for an all-day event, or without React', () => {
    expect(findEventJoin(element([{ event: { ...event(BLOCK), data: {} }, tzid: 'Europe/Paris' }]))).toBeNull();
    expect(findEventJoin(element([{ event: event(BLOCK, { isAllDay: true }), tzid: 'Europe/Paris' }]))).toBeNull();
    expect(findEventJoin({})).toBeNull();
    expect(findEventJoin(null)).toBeNull();
  });
});
