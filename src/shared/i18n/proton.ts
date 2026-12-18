// Texts shown inside Proton Calendar (content script, toast, editor & recurrence).

import { commonEn, commonFr, pickLocale, said, sendEn, sendFr } from './core';

const SAVE_FR = 'Enregistrez l’événement pour envoyer les invitations.';
const SAVE_EN = 'Save the event to send the invitations.';
const NOT_UPDATED_FR = 'Réunion Tixeo non mise à jour';
const NOT_DELETED_FR = 'Réunion Tixeo non supprimée';
const NOT_UPDATED_EN = 'Tixeo meeting not updated';
const NOT_DELETED_EN = 'Tixeo meeting not deleted';

export const protonFr = {
  common: commonFr,
  /** The entry added to Proton's video-conference menu. */
  menuItem: 'Réunion Tixeo',
  /** After the server, in the menu, for an account signed out when last checked. */
  menuSignedOut: 'non connecté',
  /** The join button on an event's card and its pill in the grid (src/proton/content/join.ts). */
  join: {
    button: 'Rejoindre la réunion',
    pill: 'Rejoindre',
    pillTitle: 'Rejoindre la réunion Tixeo',
    copy: 'Copier le lien',
    copied: 'Lien de la réunion copié',
    copyFailed: said('Copie impossible', 'Le navigateur a refusé la copie. Le lien est aussi dans le Lieu de l’événement.'),
  },
  send: sendFr,
  /** src/proton/editor.ts `readDraft` */
  draft: {
    allDay: 'Une réunion Tixeo a besoin d’une heure de début et de fin : décochez « Toute la journée ».',
    unreadable: 'Impossible de lire la date ou l’heure de l’événement.',
    endBeforeStart: 'L’heure de fin doit être après l’heure de début.',
    ended: 'Cet événement est déjà terminé\u00a0: Tixeo ne crée que des réunions à venir ou en cours. Choisissez une date et une heure à venir, puis à nouveau «\u00a0Réunion Tixeo\u00a0».',
  },
  /** Why Tixeo cannot follow Proton's rule (src/proton/recurrence.ts), shown in brackets. */
  recurrence: {
    imported: 'règle de répétition importée, que le formulaire de Proton ne détaille pas',
    unknownFrequency: (frequency: string) => `fréquence inconnue (${frequency})`,
    intervalTooLarge: 'intervalle trop grand',
    everyNYears: 'répétition tous les N ans',
    dailyOnDays: 'répétition quotidienne limitée à certains jours',
    firstDayOutside: 'le premier jour n’est pas un jour de la répétition',
    monthlyOnDays: 'répétition mensuelle limitée à certains jours',
    fifthWeekday: 'cinquième jour de la semaine du mois',
    yearlyOnDays: 'répétition annuelle limitée à certains jours',
    endUnreadable: 'date de fin illisible',
    tooMany: 'trop d’occurrences',
    lastNotFound: 'dernière occurrence introuvable',
    unknownEnd: (type: string) => `fin de répétition inconnue (${type})`,
    unreadable: 'la règle de répétition de Proton est illisible',
  },
  /** src/proton/editor-session.ts: a save that did not move the meeting, and why. */
  session: {
    recurring: said(NOT_UPDATED_FR, 'Tixeo ne sait pas reproduire la répétition de cet événement.'),
    scopeUnknown: said(NOT_UPDATED_FR, 'Le choix fait dans Proton pour cet événement récurrent n’a pas pu être lu.'),
    blockRemoved: said('Bloc Tixeo retiré de la description', 'La réunion Tixeo existe toujours.'),
    unreadable: (why: string | undefined) => (why === undefined ? NOT_UPDATED_FR : said(NOT_UPDATED_FR, why)),
    notOrganizer: said(NOT_UPDATED_FR, 'Impossible de vérifier dans Proton que vous êtes l’organisateur de cet événement.'),
  },
  /** entrypoints/proton.content.ts */
  page: {
    copyWarning: said('Copie d’un événement', 'Le lien Tixeo est celui de la réunion d’origine, qui ne suivra pas cette copie.'),
    replaceWithNew: 'Remplacer par une nouvelle réunion',
    updating: 'Mise à jour de la réunion Tixeo…',
    /** Followed by the reason. */
    updateFailed: NOT_UPDATED_FR,
    updated: 'Réunion Tixeo mise à jour',
    deleting: 'Suppression de la réunion Tixeo…',
    abandonedDeleted: said('Réunion Tixeo supprimée', 'L’événement a été abandonné sans être enregistré.'),
    savedUnseen: said(
      'Réunion Tixeo gardée',
      'L’événement est dans le calendrier, mais son enregistrement n’a pas été vu : Proton a peut-être changé. Vérifiez la réunion dans Tixeo.',
    ),
    blockRemovedDeleted: said('Réunion Tixeo supprimée', 'Son bloc a été retiré de la description.'),
    undone: said('Réunion Tixeo retirée', 'Son lien et son bloc ont été retirés de l’événement.'),
    /** Followed by the reason. */
    createdDeleteFailed: said(NOT_DELETED_FR, 'La réunion créée pour cet événement existe toujours dans Tixeo.'),
    deleteScopeUnreadable: said(NOT_DELETED_FR, 'Le choix fait dans Proton pour cet événement récurrent n’a pas pu être lu.'),
    deleteNotOrganizer: said(NOT_DELETED_FR, 'Impossible de vérifier dans Proton que vous êtes l’organisateur de cet événement.'),
    /** After Proton deleted the event, by Proton's choice for a recurring one. */
    deleted: {
      event: said('Réunion Tixeo supprimée', 'L’événement a été supprimé dans Proton.'),
      single: said('Réunion Tixeo de ce jour supprimée', 'L’occurrence a été supprimée dans Proton.'),
      future: said('Réunions Tixeo supprimées', 'Celle de ce jour et les suivantes, comme dans Proton.'),
      all: said('Réunions Tixeo à venir supprimées', 'La série a été supprimée dans Proton.'),
    },
    /** Followed by the reason. */
    eventDeleteFailed: said(NOT_DELETED_FR, 'L’événement est supprimé dans Proton, mais sa réunion existe toujours dans Tixeo.'),
    /** Followed by the reason: a refusal of Tixeo's, an unreadable form… */
    notCreated: 'Réunion Tixeo non créée',
    noEditor: 'L’éditeur d’événement est introuvable.',
    alreadyAdded: 'Cet événement a déjà une réunion Tixeo',
    creating: 'Création de la réunion Tixeo…',
    editorClosed: said('Réunion Tixeo créée, éditeur fermé', 'Copiez son lien pour l’ajouter à l’événement, ou supprimez-la.'),
    blockNotWritten: said(
      'Réunion Tixeo créée, lien non ajouté',
      'Son lien n’a pas pu être écrit dans la description\u00a0: copiez-le pour l’ajouter vous-même, ou supprimez la réunion.',
    ),
    addedRecurring: said('Réunion Tixeo récurrente ajoutée', `Son lien est dans l’événement. ${SAVE_FR}`),
    addedOnce: (why: string) =>
      said('Réunion Tixeo ajoutée, sans répétition', `Tixeo ne sait pas reproduire cette répétition (${why}). ${SAVE_FR}`),
    added: said('Réunion Tixeo ajoutée', `Son lien est dans l’événement. ${SAVE_FR}`),
    /** Right after adding it: deletes the meeting and takes its link out of the event. */
    undo: 'Retirer la réunion',
    copyLink: 'Copier le lien',
    linkCopied: 'Lien de la réunion Tixeo copié',
    /** Followed by the link. */
    copyFailed: said('Lien non copié', 'Le presse-papiers a refusé\u00a0: copiez le lien ci-dessous.'),
    deleteMeeting: 'Supprimer la réunion',
    meetingDeleted: 'Réunion Tixeo supprimée',
    /** Followed by the reason. */
    deleteFailed: NOT_DELETED_FR,
    /** The Tixeo session is missing: what was asked resumes once the user is back, signed in. */
    signIn: {
      create: said(
        'Connexion à Tixeo requise',
        'Connectez-vous au client web Tixeo\u00a0: la réunion sera créée à votre retour, sans rien refaire.',
      ),
      resume: said('Connexion à Tixeo requise', 'Connectez-vous au client web Tixeo\u00a0: l’opération reprendra à votre retour.'),
    },
    waiting: said('En attente de votre connexion à Tixeo…', 'L’opération reprendra à votre retour dans cet onglet.'),
  },
};

export type ProtonMessages = typeof protonFr;

export const protonEn: ProtonMessages = {
  common: commonEn,
  menuItem: 'Tixeo meeting',
  menuSignedOut: 'signed out',
  join: {
    button: 'Join the meeting',
    pill: 'Join',
    pillTitle: 'Join the Tixeo meeting',
    copy: 'Copy link',
    copied: 'Meeting link copied',
    copyFailed: said('Could not copy', 'The browser refused to copy. The link is also in the event’s location.'),
  },
  send: sendEn,
  draft: {
    allDay: 'A Tixeo meeting needs a start and end time: uncheck “All day”.',
    unreadable: 'Could not read the event’s date or time.',
    endBeforeStart: 'The end time must be after the start time.',
    ended: 'This event is already over: Tixeo only creates upcoming or ongoing meetings. Pick a date and time ahead, then choose “Tixeo meeting” again.',
  },
  recurrence: {
    imported: 'an imported rule that Proton’s form does not show in detail',
    unknownFrequency: (frequency: string) => `unknown frequency (${frequency})`,
    intervalTooLarge: 'interval too large',
    everyNYears: 'repeats every N years',
    dailyOnDays: 'daily, on some days only',
    firstDayOutside: 'the first day is not one of the repeat days',
    monthlyOnDays: 'monthly, on some days only',
    fifthWeekday: 'fifth weekday of the month',
    yearlyOnDays: 'yearly, on some days only',
    endUnreadable: 'unreadable end date',
    tooMany: 'too many occurrences',
    lastNotFound: 'last occurrence not found',
    unknownEnd: (type: string) => `unknown end of repetition (${type})`,
    unreadable: 'Proton’s repeat rule could not be read',
  },
  session: {
    recurring: said(NOT_UPDATED_EN, 'Tixeo cannot reproduce this event’s repetition.'),
    scopeUnknown: said(NOT_UPDATED_EN, 'The choice made in Proton for this recurring event could not be read.'),
    blockRemoved: said('Tixeo block removed from the description', 'The Tixeo meeting still exists.'),
    unreadable: (why: string | undefined) => (why === undefined ? NOT_UPDATED_EN : said(NOT_UPDATED_EN, why)),
    notOrganizer: said(NOT_UPDATED_EN, 'Proton could not confirm that you organize this event.'),
  },
  page: {
    copyWarning: said('Copied event', 'The Tixeo link is the original meeting’s, which will not follow this copy.'),
    replaceWithNew: 'Replace with a new meeting',
    updating: 'Updating the Tixeo meeting…',
    updateFailed: NOT_UPDATED_EN,
    updated: 'Tixeo meeting updated',
    deleting: 'Deleting the Tixeo meeting…',
    abandonedDeleted: said('Tixeo meeting deleted', 'The event was discarded without being saved.'),
    savedUnseen: said(
      'Tixeo meeting kept',
      'The event is in the calendar, but saving it went unseen: Proton may have changed. Check the meeting in Tixeo.',
    ),
    blockRemovedDeleted: said('Tixeo meeting deleted', 'Its block was removed from the description.'),
    undone: said('Tixeo meeting removed', 'Its link and its block were taken out of the event.'),
    createdDeleteFailed: said(NOT_DELETED_EN, 'The meeting created for this event still exists in Tixeo.'),
    deleteScopeUnreadable: said(NOT_DELETED_EN, 'The choice made in Proton for this recurring event could not be read.'),
    deleteNotOrganizer: said(NOT_DELETED_EN, 'Proton could not confirm that you organize this event.'),
    deleted: {
      event: said('Tixeo meeting deleted', 'The event was deleted in Proton.'),
      single: said('That day’s Tixeo meeting deleted', 'The occurrence was deleted in Proton.'),
      future: said('Tixeo meetings deleted', 'That day’s and the following ones, as in Proton.'),
      all: said('Upcoming Tixeo meetings deleted', 'The series was deleted in Proton.'),
    },
    eventDeleteFailed: said(NOT_DELETED_EN, 'The event is deleted in Proton, but its meeting still exists in Tixeo.'),
    notCreated: 'Tixeo meeting not created',
    noEditor: 'The event editor could not be found.',
    alreadyAdded: 'This event already has a Tixeo meeting',
    creating: 'Creating the Tixeo meeting…',
    editorClosed: said('Tixeo meeting created, editor closed', 'Copy its link to add it to the event, or delete it.'),
    blockNotWritten: said(
      'Tixeo meeting created, link not added',
      'Its link could not be written into the description: copy it to add it yourself, or delete the meeting.',
    ),
    addedRecurring: said('Recurring Tixeo meeting added', `Its link is in the event. ${SAVE_EN}`),
    addedOnce: (why: string) =>
      said('Tixeo meeting added, without repetition', `Tixeo cannot reproduce this repetition (${why}). ${SAVE_EN}`),
    added: said('Tixeo meeting added', `Its link is in the event. ${SAVE_EN}`),
    undo: 'Remove the meeting',
    copyLink: 'Copy link',
    linkCopied: 'Tixeo meeting link copied',
    copyFailed: said('Link not copied', 'The clipboard refused: copy the link below.'),
    deleteMeeting: 'Delete meeting',
    meetingDeleted: 'Tixeo meeting deleted',
    deleteFailed: NOT_DELETED_EN,
    signIn: {
      create: said(
        'Tixeo sign-in needed',
        'Sign in to the Tixeo web client: the meeting will be created when you come back, with nothing to redo.',
      ),
      resume: said('Tixeo sign-in needed', 'Sign in to the Tixeo web client: the operation will resume when you come back.'),
    },
    waiting: said('Waiting for you to sign in to Tixeo…', 'The operation will resume when you are back on this tab.'),
  },
};

export function protonMessagesFor(lang: string | undefined): ProtonMessages {
  return pickLocale(lang) === 'fr' ? protonFr : protonEn;
}
