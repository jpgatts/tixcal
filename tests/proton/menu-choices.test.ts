import { describe, expect, it } from 'vitest';
import { menuChoices } from '../../src/proton/menu-choices';

const texts = { menuItem: 'Réunion Tixeo', menuSignedOut: 'non connecté' };

describe('menuChoices', () => {
  it('is a single « Réunion Tixeo » for one server with one profile, or before the list is known', () => {
    expect(menuChoices([{ server: 'cloud.tixeo.com', profiles: [{ id: 'p1', name: 'Default' }] }], texts)).toEqual([
      { server: 'cloud.tixeo.com', label: 'Réunion Tixeo' },
    ]);
    expect(menuChoices([{ server: 'cloud.tixeo.com' }], texts)).toEqual([
      { server: 'cloud.tixeo.com', label: 'Réunion Tixeo' },
    ]);
    expect(menuChoices([], texts)).toEqual([{ label: 'Réunion Tixeo' }]);
  });

  it('drops the repeated prefix and puts sign-in state on the secondary line for multiple servers', () => {
    expect(menuChoices([{ server: 'cloud.tixeo.com' }, { server: 'test.tixeo.com', signedIn: false }], texts)).toEqual([
      { server: 'cloud.tixeo.com', label: 'cloud.tixeo.com', monoLabel: true, ariaLabel: 'Réunion Tixeo · cloud.tixeo.com' },
      {
        server: 'test.tixeo.com',
        label: 'test.tixeo.com',
        monoLabel: true,
        detail: 'non connecté',
        ariaLabel: 'Réunion Tixeo · test.tixeo.com (non connecté)',
      },
    ]);
  });

  it('gives each profile its compact entry on an account with several, default first as listed', () => {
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
      { server: 'cloud.tixeo.com', profileId: 'p1', label: 'Default', ariaLabel: 'Réunion Tixeo · Default' },
      { server: 'cloud.tixeo.com', profileId: 'p2', label: 'Confidentiel', ariaLabel: 'Réunion Tixeo · Confidentiel' },
    ]);
  });

  it('puts profile on the first line and server on the second when both vary', () => {
    expect(
      menuChoices(
        [
          { server: 'cloud.tixeo.com', profiles: [{ id: 'c1', name: 'Default' }] },
          {
            server: 'test.tixeo.com',
            signedIn: false,
            profiles: [
              { id: 't1', name: 'Default' },
              { id: 't2', name: 'Webinaire' },
            ],
          },
        ],
        texts,
      ),
    ).toEqual([
      { server: 'cloud.tixeo.com', label: 'cloud.tixeo.com', monoLabel: true, ariaLabel: 'Réunion Tixeo · cloud.tixeo.com' },
      {
        server: 'test.tixeo.com',
        profileId: 't1',
        label: 'Default',
        detail: 'test.tixeo.com · non connecté',
        ariaLabel: 'Réunion Tixeo · test.tixeo.com · Default (non connecté)',
      },
      {
        server: 'test.tixeo.com',
        profileId: 't2',
        label: 'Webinaire',
        detail: 'test.tixeo.com · non connecté',
        ariaLabel: 'Réunion Tixeo · test.tixeo.com · Webinaire (non connecté)',
      },
    ]);
  });
});
