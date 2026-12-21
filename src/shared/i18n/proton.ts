// Texts shown inside Proton Calendar (content script, toast, editor & recurrence).

import type { ChangedField } from '../../proton/sync';
import { commonEn, commonFr, pickLocale, said, sendEn, sendFr } from './core';

const FIELD_FR: Readonly<Record<ChangedField, string>> = {
  time: 'horaire',
  subject: 'titre',
  attendees: 'participants',
  recurrence: 'répétition',
};
const FIELD_EN: Readonly<Record<ChangedField, string>> = {
  time: 'time',
  subject: 'title',
  attendees: 'attendees',
  recurrence: 'repetition',
};

function joinList(parts: readonly string[], conjunction: string): string {
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts.at(-1)}`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const SAVE_FR = 'Enregistrez l’événement pour envoyer les invitations.';
const SAVE_EN = 'Save the event to send the invitations.';
const NOT_UPDATED_FR = 'Réunion Tixeo non mise à jour';
const NOT_DELETED_FR = 'Réunion Tixeo non supprimée';
const NOT_UPDATED_EN = 'Tixeo meeting not updated';
const NOT_DELETED_EN = 'Tixeo meeting not deleted';
const COPY_LINK_FR = 'Copier le lien';
const LINK_COPIED_FR = 'Lien de la réunion Tixeo copié';
const COPY_LINK_EN = 'Copy link';
const LINK_COPIED_EN = 'Tixeo meeting link copied';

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
    copy: COPY_LINK_FR,
    copied: LINK_COPIED_FR,
    copyFailed: said(
      'Copie impossible',
      'Le navigateur a refusé la copie. Vous pouvez copier le lien dans la description de l’événement.',
    ),
  },
  send: sendFr,
  /** src/proton/editor.ts `readDraft` */
  draft: {
    allDay: 'Une réunion Tixeo a besoin d’une heure de début et de fin\u00a0: décochez «\u00a0Toute la journée\u00a0».',
    unreadable: 'TixCal n’a pas pu lire la date ou l’heure de l’événement. Vérifiez les champs de date et d’heure, puis réessayez.',
    endBeforeStart: 'L’heure de fin doit être après l’heure de début. Corrigez l’horaire, puis réessayez.',
    ended:
      'Cet événement est déjà terminé\u00a0: Tixeo ne crée que des réunions à venir ou en cours. Choisissez une date et une heure à venir, puis choisissez à nouveau «\u00a0Réunion Tixeo\u00a0».',
  },
  /** Why Tixeo cannot follow Proton's rule (src/proton/recurrence.ts), shown in brackets. */
  recurrence: {
    imported: 'règle de répétition importée, non détaillée dans Proton',
    unknownFrequency: (frequency: string) => `fréquence inconnue (${frequency})`,
    intervalTooLarge: 'intervalle trop grand',
    everyNYears: (years: number) => `répétition tous les ${years} ans`,
    dailyOnDays: 'répétition quotidienne limitée à certains jours',
    firstDayOutside: 'le premier jour n’est pas un jour de la répétition',
    monthlyOnDays: 'répétition mensuelle limitée à certains jours',
    fifthWeekday: 'cinquième jour de la semaine du mois',
    yearlyOnDays: 'répétition annuelle limitée à certains jours',
    endUnreadable: 'date de fin illisible',
    tooMany: 'trop de dates dans la série',
    lastNotFound: 'dernière date de la série introuvable',
    unknownEnd: (type: string) => `fin de répétition inconnue (${type})`,
    unreadable: 'règle de répétition illisible dans Proton',
  },
  /** src/proton/editor-session.ts: a save that did not move the meeting, and why. */
  session: {
    recurring: said(
      NOT_UPDATED_FR,
      'Tixeo ne sait pas reproduire la répétition de cet événement\u00a0: la réunion garde son ancien réglage. Mettez-la à jour dans le client web Tixeo ou choisissez une répétition plus simple.',
    ),
    scopeUnknown: said(
      NOT_UPDATED_FR,
      'TixCal n’a pas pu lire quelles dates de la série vous avez modifiées dans Proton. Votre événement est enregistré\u00a0; mettez la réunion à jour dans le client web Tixeo.',
    ),
    blockRemoved: said(
      'Bloc Tixeo retiré, réunion gardée',
      'Des participants ont peut-être déjà son lien\u00a0: TixCal ne la supprime pas. Si vous n’en avez plus besoin, supprimez-la dans le client web Tixeo.',
    ),
    unreadable: (why: string | undefined) =>
      said(
        NOT_UPDATED_FR,
        why === undefined
          ? 'TixCal n’a pas pu lire la date ou l’heure de cet événement. Vérifiez la réunion dans le client web Tixeo.'
          : `${why} Votre événement est enregistré dans Proton.`,
      ),
    notOrganizer: said(
      NOT_UPDATED_FR,
      'TixCal n’a pas pu vérifier que vous organisez cet événement, et laisse la réunion telle quelle. Si elle est à vous, mettez-la à jour dans le client web Tixeo.',
    ),
  },
  /** entrypoints/proton.content.ts */
  page: {
    copyWarning: said(
      'Copie d’un événement',
      'Le lien Tixeo reste celui de la réunion d’origine, qui ne suivra pas cette copie. Remplacez-la par une nouvelle réunion si besoin.',
    ),
    mismatchWarning: said(
      'Réunion Tixeo désynchronisée',
      'Son horaire dans Tixeo ne correspond plus à cet événement. Remplacez-la par une nouvelle réunion pour reprendre le suivi.',
    ),
    replaceWithNew: 'Remplacer par une nouvelle réunion',
    updating: 'Mise à jour de la réunion Tixeo…',
    /** Followed by the reason. */
    updateFailed: said(
      NOT_UPDATED_FR,
      'Votre événement est bien enregistré dans Proton\u00a0; seule la réunion Tixeo n’a pas suivi.',
    ),
    updated: 'Réunion Tixeo mise à jour',
    updatedSummary: (changes?: readonly ChangedField[]): string =>
      changes === undefined || changes.length === 0
        ? 'Réunion Tixeo mise à jour'
        : said('Réunion Tixeo mise à jour', `Mis à jour\u00a0: ${joinList(changes.map((field) => FIELD_FR[field]), 'et')}.`),
    deleting: 'Suppression de la réunion Tixeo…',
    abandonedDeleted: said('Réunion Tixeo supprimée', 'L’événement a été fermé sans être enregistré\u00a0: aucune invitation n’est partie.'),
    savedUnseen: said(
      'Réunion Tixeo gardée',
      'L’événement apparaît dans le calendrier, mais TixCal n’a pas vu son enregistrement. Vérifiez l’horaire dans le client web Tixeo.',
    ),
    blockRemovedDeleted: said('Réunion Tixeo supprimée', 'Son bloc Tixeo a été retiré de la description.'),
    undone: said('Réunion Tixeo supprimée', 'Son lien et son bloc Tixeo ont été retirés de l’événement.'),
    /** Followed by the reason. */
    createdDeleteFailed: said(NOT_DELETED_FR, 'La réunion créée pour cet événement existe toujours dans Tixeo.'),
    deleteScopeUnreadable: said(
      NOT_DELETED_FR,
      'TixCal n’a pas pu lire quelles dates de la série vous supprimez dans Proton. Supprimez la réunion dans le client web Tixeo si besoin.',
    ),
    deleteNotOrganizer: said(
      NOT_DELETED_FR,
      'TixCal n’a pas pu vérifier que vous organisez cet événement, et laisse la réunion telle quelle. Si elle est à vous, supprimez-la dans le client web Tixeo.',
    ),
    deleteConfirmNotice: 'TixCal supprimera aussi la réunion Tixeo associée (sauf si elle a déjà commencé).',
    deleteConfirmNoticeRecurring: 'TixCal supprimera aussi la réunion Tixeo correspondante (sauf si elle a déjà commencé).',
    /** After Proton deleted the event, by Proton's choice for a recurring one. */
    deleted: {
      event: said('Réunion Tixeo supprimée', 'L’événement a été supprimé dans Proton.'),
      single: (date?: string) =>
        said(
          date ? `Réunion du ${date} supprimée` : 'Réunion Tixeo supprimée',
          date ? `La date du ${date} a été supprimée dans Proton.` : 'Cette date de la série a été supprimée dans Proton.',
        ),
      future: (date?: string) =>
        said(
          'Réunions Tixeo supprimées',
          date
            ? `La date du ${date} et les suivantes ont été supprimées dans Proton.`
            : 'Cette date et les suivantes ont été supprimées dans Proton.',
        ),
      all: said('Série Tixeo supprimée', 'Les réunions à venir de la série ont été supprimées dans Proton.'),
    },
    /** Followed by the reason. */
    eventDeleteFailed: said(NOT_DELETED_FR, 'L’événement est supprimé dans Proton, mais la réunion existe toujours dans Tixeo.'),
    /** Followed by the reason: a refusal of Tixeo's, an unreadable form… */
    notCreated: 'Réunion Tixeo non créée',
    noEditor: 'Aucun événement ouvert n’a été trouvé. Ouvrez un événement, puis choisissez à nouveau «\u00a0Réunion Tixeo\u00a0».',
    alreadyAdded: 'Cet événement a déjà une réunion Tixeo',
    creating: 'Création de la réunion Tixeo…',
    editorClosed: said(
      'Réunion Tixeo créée, événement fermé',
      'Copiez son lien pour le coller dans la description de l’événement, ou supprimez la réunion.',
    ),
    blockNotWritten: said(
      'Réunion Tixeo créée, lien non ajouté',
      'Son lien n’a pas pu être écrit dans la description\u00a0: copiez-le pour l’ajouter vous-même, ou supprimez la réunion.',
    ),
    addedRecurring: said('Série Tixeo créée', `Son lien est ajouté à l’événement. ${SAVE_FR}`),
    addedOnce: (why: string, date?: string) =>
      said(
        date ? `Réunion créée pour le ${date} seulement` : 'Réunion Tixeo créée sans répétition',
        `Tixeo ne sait pas reproduire cette répétition (${why})\u00a0: les dates suivantes n’auront pas de réunion Tixeo. ${SAVE_FR}`,
      ),
    added: said('Réunion Tixeo créée', `Son lien est ajouté à l’événement. ${SAVE_FR}`),
    /** Right after creating it: deletes the meeting in Tixeo and removes its link from the event. */
    undo: 'Supprimer la réunion',
    copyLink: COPY_LINK_FR,
    linkCopied: LINK_COPIED_FR,
    /** Followed by the link. */
    copyFailed: said('Lien non copié', 'Le presse-papiers a refusé\u00a0: copiez le lien ci-dessous.'),
    deleteMeeting: 'Supprimer la réunion',
    meetingDeleted: 'Réunion Tixeo supprimée',
    /** Followed by the reason. */
    deleteFailed: NOT_DELETED_FR,
    /** The Tixeo sign-in is missing: what was asked resumes once the user is back, signed in. */
    signIn: {
      create: said(
        'Connexion à Tixeo requise',
        'Connectez-vous au client web Tixeo sans fermer l’événement\u00a0: la création de la réunion reprendra à votre retour.',
      ),
      update: said(
        'Connexion à Tixeo requise',
        'Connectez-vous au client web Tixeo\u00a0: la mise à jour de la réunion reprendra à votre retour.',
      ),
      delete: said(
        'Connexion à Tixeo requise',
        'Connectez-vous au client web Tixeo\u00a0: la suppression de la réunion reprendra à votre retour.',
      ),
      resumeNow: 'Je suis connecté, reprendre',
      expired: {
        create: said(
          'Réunion Tixeo non créée',
          'La connexion a pris plus de 10 minutes\u00a0: choisissez à nouveau «\u00a0Réunion Tixeo\u00a0» dans le menu Vidéoconférence.',
        ),
        update: said(
          NOT_UPDATED_FR,
          'La connexion a pris plus de 10 minutes\u00a0: cliquez sur «\u00a0Réessayer\u00a0» si vous êtes connecté.',
        ),
        delete: said(
          NOT_DELETED_FR,
          'La connexion a pris plus de 10 minutes\u00a0: cliquez sur «\u00a0Réessayer\u00a0» si vous êtes connecté.',
        ),
      },
    },
    waiting: {
      create: said(
        'En attente de votre connexion à Tixeo…',
        'La création de la réunion reprendra à votre retour dans cet onglet (sans fermer l’événement).',
      ),
      update: said(
        'En attente de votre connexion à Tixeo…',
        'La mise à jour de la réunion reprendra à votre retour dans cet onglet.',
      ),
      delete: said(
        'En attente de votre connexion à Tixeo…',
        'La suppression de la réunion reprendra à votre retour dans cet onglet.',
      ),
    },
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
    copy: COPY_LINK_EN,
    copied: LINK_COPIED_EN,
    copyFailed: said('Could not copy', 'The browser refused to copy. You can copy the link from the event’s description.'),
  },
  send: sendEn,
  draft: {
    allDay: 'A Tixeo meeting needs a start and end time: uncheck “All day”.',
    unreadable: 'TixCal could not read the event’s date or time. Check the date and time fields, then try again.',
    endBeforeStart: 'The end time must be after the start time. Fix the time, then try again.',
    ended:
      'This event is already over: Tixeo only creates upcoming or ongoing meetings. Pick a date and time ahead, then choose “Tixeo meeting” again.',
  },
  recurrence: {
    imported: 'an imported repeat rule that Proton does not show in detail',
    unknownFrequency: (frequency: string) => `unknown frequency (${frequency})`,
    intervalTooLarge: 'interval too large',
    everyNYears: (years: number) => `repeats every ${years} years`,
    dailyOnDays: 'daily, on some days only',
    firstDayOutside: 'the first day is not one of the repeat days',
    monthlyOnDays: 'monthly, on some days only',
    fifthWeekday: 'fifth weekday of the month',
    yearlyOnDays: 'yearly, on some days only',
    endUnreadable: 'unreadable end date',
    tooMany: 'too many dates in the series',
    lastNotFound: 'last date of the series not found',
    unknownEnd: (type: string) => `unknown end of repetition (${type})`,
    unreadable: 'repeat rule could not be read from Proton',
  },
  session: {
    recurring: said(
      NOT_UPDATED_EN,
      'Tixeo cannot reproduce this event’s repetition, so the meeting keeps its previous schedule. Update it in the Tixeo web client or choose a simpler repeat rule.',
    ),
    scopeUnknown: said(
      NOT_UPDATED_EN,
      'TixCal could not read which dates in the series you changed in Proton. Your event is saved; update the meeting in the Tixeo web client.',
    ),
    blockRemoved: said(
      'Tixeo block removed, meeting kept',
      'Attendees may already have its link, so TixCal keeps the meeting. If you no longer need it, delete it in the Tixeo web client.',
    ),
    unreadable: (why: string | undefined) =>
      said(
        NOT_UPDATED_EN,
        why === undefined
          ? 'TixCal could not read this event’s date or time. Check the meeting in the Tixeo web client.'
          : `${why} Your event is saved in Proton.`,
      ),
    notOrganizer: said(
      NOT_UPDATED_EN,
      'TixCal could not confirm that you organize this event, so the meeting was left as is. If it is yours, update it in the Tixeo web client.',
    ),
  },
  page: {
    copyWarning: said(
      'Copied event',
      'The Tixeo link is still the original meeting’s and will not follow this copy. Replace it with a new meeting if needed.',
    ),
    mismatchWarning: said(
      'Tixeo meeting out of sync',
      'Its time in Tixeo no longer matches this event. Replace it with a new meeting to resume tracking.',
    ),
    replaceWithNew: 'Replace with a new meeting',
    updating: 'Updating the Tixeo meeting…',
    updateFailed: said(NOT_UPDATED_EN, 'Your event is saved in Proton; only the Tixeo meeting did not follow.'),
    updated: 'Tixeo meeting updated',
    updatedSummary: (changes?: readonly ChangedField[]): string =>
      changes === undefined || changes.length === 0
        ? 'Tixeo meeting updated'
        : said('Tixeo meeting updated', `${capitalise(joinList(changes.map((field) => FIELD_EN[field]), 'and'))} updated.`),
    deleting: 'Deleting the Tixeo meeting…',
    abandonedDeleted: said('Tixeo meeting deleted', 'The event was closed without being saved: no invitations were sent.'),
    savedUnseen: said(
      'Tixeo meeting kept',
      'The event appears in the calendar, but TixCal did not see it being saved. Check the time in the Tixeo web client.',
    ),
    blockRemovedDeleted: said('Tixeo meeting deleted', 'Its Tixeo block was removed from the description.'),
    undone: said('Tixeo meeting deleted', 'Its link and Tixeo block were removed from the event.'),
    createdDeleteFailed: said(NOT_DELETED_EN, 'The meeting created for this event still exists in Tixeo.'),
    deleteScopeUnreadable: said(
      NOT_DELETED_EN,
      'TixCal could not read which dates in the series you are deleting in Proton. Delete the meeting in the Tixeo web client if needed.',
    ),
    deleteNotOrganizer: said(
      NOT_DELETED_EN,
      'TixCal could not confirm that you organize this event, so the meeting was left as is. If it is yours, delete it in the Tixeo web client.',
    ),
    deleteConfirmNotice: 'TixCal will also delete the linked Tixeo meeting (unless it has already started).',
    deleteConfirmNoticeRecurring: 'TixCal will also delete the matching Tixeo meeting (unless it has already started).',
    deleted: {
      event: said('Tixeo meeting deleted', 'The event was deleted in Proton.'),
      single: (date?: string) =>
        said(
          date ? `${date} Tixeo meeting deleted` : 'Tixeo meeting deleted',
          date ? `The ${date} date was deleted in Proton.` : 'This date in the series was deleted in Proton.',
        ),
      future: (date?: string) =>
        said(
          'Tixeo meetings deleted',
          date
            ? `The ${date} date and the following ones were deleted in Proton.`
            : 'This date and the following ones were deleted in Proton.',
        ),
      all: said('Tixeo series deleted', 'Upcoming meetings in the series were deleted in Proton.'),
    },
    eventDeleteFailed: said(NOT_DELETED_EN, 'The event is deleted in Proton, but the meeting still exists in Tixeo.'),
    notCreated: 'Tixeo meeting not created',
    noEditor: 'No open event was found. Open an event, then choose “Tixeo meeting” again.',
    alreadyAdded: 'This event already has a Tixeo meeting',
    creating: 'Creating the Tixeo meeting…',
    editorClosed: said(
      'Tixeo meeting created, event closed',
      'Copy its link to paste it into the event’s description, or delete the meeting.',
    ),
    blockNotWritten: said(
      'Tixeo meeting created, link not added',
      'Its link could not be written into the description: copy it to add it yourself, or delete the meeting.',
    ),
    addedRecurring: said('Tixeo series created', `Its link is added to the event. ${SAVE_EN}`),
    addedOnce: (why: string, date?: string) =>
      said(
        date ? `Tixeo meeting created for ${date} only` : 'Tixeo meeting created without repetition',
        `Tixeo cannot reproduce this repetition (${why}): following dates will not have a Tixeo meeting. ${SAVE_EN}`,
      ),
    added: said('Tixeo meeting created', `Its link is added to the event. ${SAVE_EN}`),
    undo: 'Delete the meeting',
    copyLink: COPY_LINK_EN,
    linkCopied: LINK_COPIED_EN,
    copyFailed: said('Link not copied', 'The clipboard refused: copy the link below.'),
    deleteMeeting: 'Delete the meeting',
    meetingDeleted: 'Tixeo meeting deleted',
    deleteFailed: NOT_DELETED_EN,
    signIn: {
      create: said(
        'Tixeo sign-in needed',
        'Sign in to the Tixeo web client without closing the event: creating the meeting will resume when you come back.',
      ),
      update: said(
        'Tixeo sign-in needed',
        'Sign in to the Tixeo web client: updating the meeting will resume when you come back.',
      ),
      delete: said(
        'Tixeo sign-in needed',
        'Sign in to the Tixeo web client: deleting the meeting will resume when you come back.',
      ),
      resumeNow: 'I’m signed in, resume',
      expired: {
        create: said(
          'Tixeo meeting not created',
          'Signing in took more than 10 minutes: choose “Tixeo meeting” again in the Video conferencing menu.',
        ),
        update: said(NOT_UPDATED_EN, 'Signing in took more than 10 minutes: click “Try again” if you are signed in.'),
        delete: said(NOT_DELETED_EN, 'Signing in took more than 10 minutes: click “Try again” if you are signed in.'),
      },
    },
    waiting: {
      create: said(
        'Waiting for you to sign in to Tixeo…',
        'Creating the meeting will resume when you return to this tab (keep the event open).',
      ),
      update: said(
        'Waiting for you to sign in to Tixeo…',
        'Updating the meeting will resume when you return to this tab.',
      ),
      delete: said(
        'Waiting for you to sign in to Tixeo…',
        'Deleting the meeting will resume when you return to this tab.',
      ),
    },
  },
};

export function protonMessagesFor(lang: string | undefined): ProtonMessages {
  return pickLocale(lang) === 'fr' ? protonFr : protonEn;
}
