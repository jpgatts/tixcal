import { describe, expect, it } from 'vitest';
import { labelsFor } from '../../src/proton/meeting-text';
import {
  backgroundMessagesFor,
  commonMessagesFor,
  en,
  fr,
  messagesFor,
  pickLocale,
  popupMessagesFor,
  protonMessagesFor,
  said,
  sendMessagesFor,
  splitSaid,
  welcomeMessagesFor,
} from '../../src/shared/i18n';

/** Every path to a leaf of the catalog, e.g. `page.deleted.single`. */
function paths(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null ? paths(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

function leafAt(catalog: object, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], catalog);
}

describe('pickLocale', () => {
  it('is French for fr and fr-*, whatever the case', () => {
    for (const lang of ['fr', 'fr-FR', 'FR-ca', 'fr-BE']) expect(pickLocale(lang)).toBe('fr');
  });

  it('is English for anything else, or nothing', () => {
    for (const lang of ['en', 'en-GB', 'de-DE', 'es', '', undefined]) expect(pickLocale(lang)).toBe('en');
  });

  it('picks the catalog and surface subsets consistently', () => {
    expect(messagesFor('fr-FR')).toBe(fr);
    expect(messagesFor('en-US')).toBe(en);
    expect(messagesFor(undefined)).toBe(en);
    expect(protonMessagesFor('fr').menuItem).toBe(fr.menuItem);
    expect(protonMessagesFor('en').menuItem).toBe(en.menuItem);
    expect(backgroundMessagesFor('fr').background.notAllowed).toBe(fr.background.notAllowed);
    expect(backgroundMessagesFor('en').background.notAllowed).toBe(en.background.notAllowed);
    expect(popupMessagesFor('fr')).toBe(fr.popup);
    expect(popupMessagesFor('en')).toBe(en.popup);
    expect(welcomeMessagesFor('fr')).toBe(fr.welcome);
    expect(welcomeMessagesFor('en')).toBe(en.welcome);
    expect(sendMessagesFor('fr')).toBe(fr.send);
    expect(commonMessagesFor('en')).toBe(en.common);
  });
});

describe('catalogs', () => {
  it('have the same keys, and the same kind of value under each', () => {
    expect(paths(en)).toEqual(paths(fr));
    for (const path of paths(fr)) {
      expect(typeof leafAt(en, path), path).toBe(typeof leafAt(fr, path));
    }
  });

  it('leave no text empty', () => {
    for (const catalog of [fr, en]) {
      for (const path of paths(catalog)) {
        const leaf = leafAt(catalog, path);
        if (typeof leaf === 'string') expect(leaf.trim(), path).not.toBe('');
      }
    }
  });
});

describe('menu label', () => {
  it('is « Réunion Tixeo » in French and “Tixeo meeting” in English', () => {
    expect(messagesFor('fr').menuItem).toBe('Réunion Tixeo');
    expect(messagesFor('en-US').menuItem).toBe('Tixeo meeting');
  });

  it('matches the heading of the Description block in the same language', () => {
    for (const lang of ['fr-FR', 'en-GB', 'de']) expect(labelsFor(lang).start).toContain(messagesFor(lang).menuItem);
  });
});

describe('parameterised texts', () => {
  it('fill in their argument', () => {
    expect(en.recurrence.everyNYears(2)).toBe('repeats every 2 years');
    expect(fr.recurrence.everyNYears(3)).toBe('répétition tous les 3 ans');
    expect(en.page.addedOnce(en.recurrence.everyNYears(2), 'Dec 15')).toBe(
      'Tixeo meeting created for Dec 15 only\n' +
        'Tixeo cannot reproduce this repetition (repeats every 2 years): following dates will not have a Tixeo meeting. Save the event to send the invitations.',
    );
    expect(fr.session.unreadable(undefined)).toBe(
      'Réunion Tixeo non mise à jour\nTixCal n’a pas pu lire la date ou l’heure de cet événement. Vérifiez la réunion dans le client web Tixeo.',
    );
    expect(en.session.unreadable(en.draft.allDay)).toBe(
      'Tixeo meeting not updated\nA Tixeo meeting needs a start and end time: uncheck “All day”. Your event is saved in Proton.',
    );
    expect(fr.page.deleted.single('16 déc.')).toBe('Réunion du 16 déc. supprimée\nLa date du 16 déc. a été supprimée dans Proton.');
    expect(en.page.deleted.single('Dec 16')).toBe('Dec 16 Tixeo meeting deleted\nThe Dec 16 date was deleted in Proton.');
    expect(fr.background.unknownRequest('debug')).not.toContain('debug');
    expect(en.background.unknownRequest('debug')).not.toContain('debug');
  });

  it('uses dedicated labels for partial and skipped operations', () => {
    expect(fr.popup.activity.label('delete', 'done')).toBe('Réunion supprimée');
    expect(fr.popup.activity.label('delete', 'partial')).toBe('Suppression partielle');
    expect(fr.popup.activity.label('delete', 'skipped')).toBe('Réunion non supprimée');
    expect(fr.popup.activity.label('delete', 'failed')).toBe('Réunion non supprimée');
    expect(fr.popup.activity.label('update', 'partial')).toBe('Mise à jour incomplète');
    expect(fr.popup.activity.label('update', 'skipped')).toBe('Réunion non mise à jour');
    expect(en.popup.activity.label('delete', 'done')).toBe('Meeting deleted');
    expect(en.popup.activity.label('delete', 'partial')).toBe('Partially deleted');
    expect(en.popup.activity.label('delete', 'skipped')).toBe('Meeting not deleted');
    expect(en.popup.activity.label('delete', 'failed')).toBe('Meeting not deleted');
    expect(en.popup.activity.label('update', 'partial')).toBe('Update incomplete');
    expect(en.popup.activity.label('update', 'skipped')).toBe('Meeting not updated');
  });
});

describe('a message in two parts', () => {
  it('is a title, then what follows', () => {
    expect(splitSaid(said('Réunion Tixeo ajoutée', 'Enregistrez l’événement.'))).toEqual({
      title: 'Réunion Tixeo ajoutée',
      next: 'Enregistrez l’événement.',
    });
  });

  it('is all title on one line, and keeps later lines in what follows', () => {
    expect(splitSaid('Réunion Tixeo mise à jour')).toEqual({ title: 'Réunion Tixeo mise à jour', next: '' });
    expect(splitSaid('Titre\nun\ndeux')).toEqual({ title: 'Titre', next: 'un\ndeux' });
  });

  // The toast is 440 px wide: a title beyond some 44 characters wraps.
  it('keeps the titles shown over Proton to one line', () => {
    for (const catalog of [fr, en]) {
      const shown = { session: catalog.session, page: catalog.page, update: catalog.update, eventDeleted: catalog.eventDeleted };
      for (const path of paths(shown)) {
        const leaf = leafAt(shown, path);
        if (typeof leaf !== 'string' || !leaf.includes('\n')) continue;
        expect(splitSaid(leaf).title.length, `${path}: ${splitSaid(leaf).title}`).toBeLessThanOrEqual(44);
        expect(splitSaid(leaf).next.trim(), path).not.toBe('');
      }
    }
  });
});
