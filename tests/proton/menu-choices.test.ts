import { describe, expect, it } from 'vitest';
import { menuChoices } from '../../src/proton/menu-choices';

const texts = { menuItem: 'Réunion Tixeo', menuSignedOut: 'non connecté' };
const labels = (accounts: Parameters<typeof menuChoices>[0]) => menuChoices(accounts, texts).map((choice) => choice.label);

describe('menuChoices', () => {
  it('is a single « Réunion Tixeo » for one server with one profile, or before the list is known', () => {
    expect(labels([{ server: 'cloud.tixeo.com', profiles: [{ id: 'p1', name: 'Default' }] }])).toEqual(['Réunion Tixeo']);
    expect(labels([{ server: 'cloud.tixeo.com' }])).toEqual(['Réunion Tixeo']);
    expect(labels([])).toEqual(['Réunion Tixeo']);
  });

  it('names the server when there are several', () => {
    expect(labels([{ server: 'cloud.tixeo.com' }, { server: 'test.tixeo.com', signedIn: false }])).toEqual([
      'Réunion Tixeo · cloud.tixeo.com',
      'Réunion Tixeo · test.tixeo.com (non connecté)',
    ]);
  });

  it('gives each profile its entry on an account with several, default first as listed', () => {
    const choices = menuChoices(
      [
        {
          server: 'cloud.tixeo.com',
          profiles: [
            { id: 'p1', name: 'Default' },
            { id: 'p2', name: 'Confidentiel' },
          ],
        },
      ],
      texts,
    );
    expect(choices).toEqual([
      { server: 'cloud.tixeo.com', profileId: 'p1', label: 'Réunion Tixeo · Default' },
      { server: 'cloud.tixeo.com', profileId: 'p2', label: 'Réunion Tixeo · Confidentiel' },
    ]);
  });

  it('combines server and profile when both vary', () => {
    expect(
      labels([
        { server: 'cloud.tixeo.com', profiles: [{ id: 'c1', name: 'Default' }] },
        {
          server: 'test.tixeo.com',
          profiles: [
            { id: 't1', name: 'Default' },
            { id: 't2', name: 'Webinaire' },
          ],
        },
      ]),
    ).toEqual(['Réunion Tixeo · cloud.tixeo.com', 'Réunion Tixeo · test.tixeo.com · Default', 'Réunion Tixeo · test.tixeo.com · Webinaire']);
  });
});
