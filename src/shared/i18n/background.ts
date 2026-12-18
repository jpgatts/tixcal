// Texts produced by the background worker and Tixeo service layer.

import { pickLocale, said } from './core';

const NOT_UPDATED_FR = 'Réunion Tixeo non mise à jour';
const NOT_CHANGED_FR = 'Réunion Tixeo non modifiée';
const NOT_DELETED_FR = 'Réunion Tixeo non supprimée';
const NOT_UPDATED_EN = 'Tixeo meeting not updated';
const NOT_CHANGED_EN = 'Tixeo meeting not changed';
const NOT_DELETED_EN = 'Tixeo meeting not deleted';

export const backgroundFr = {
  /** entrypoints/background.ts */
  background: {
    notAllowed: 'Opération non autorisée depuis cette page.',
    notCreatedHere: 'Cette réunion n’a pas été créée ici par l’extension\u00a0: elle n’a pas été supprimée.',
    unexpected: 'Erreur inattendue dans l’extension. Réessayez\u00a0; si cela continue, rechargez la page.',
    unknownRequest: (what: string) => `Requête inconnue : ${what}`,
    unknownServer: (server: string) =>
      `Cette réunion est sur ${server}, un serveur Tixeo qui n’est pas ajouté à l’extension : rien n’a été fait.`,
    titleSignedIn: 'TixCal — Connecté',
    titleSignedOut: 'TixCal — Non connecté',
  },
  /** src/tixeo/service.ts, src/tixeo/error-message.ts: what the user reads, never a code. */
  service: {
    signedOut: 'Connectez-vous au client web Tixeo dans ce navigateur, puis réessayez.',
    invalidServer: 'Adresse de serveur Tixeo invalide\u00a0: indiquez un nom d’hôte sans port, par exemple cloud.tixeo.com.',
    noLink: 'Tixeo a créé la réunion sans renvoyer de lien. Réessayez\u00a0; si cela continue, contactez l’administrateur de votre serveur Tixeo.',
    notOwner: 'Cette réunion Tixeo a été créée par quelqu’un d’autre\u00a0: elle n’a pas été modifiée.',
    organizers:
      'La réunion Tixeo n’a pas été modifiée\u00a0: l’extension ne peut pas relire tous ses participants et organisateurs, et les perdrait. Modifiez-la dans le client web Tixeo.',
    unexpected: 'Erreur inattendue. Réessayez dans un instant.',
    network: 'Le serveur Tixeo ne répond pas. Vérifiez votre connexion à Internet, puis réessayez.',
    captcha: 'Tixeo demande une vérification\u00a0: reconnectez-vous au client web Tixeo.',
    forbidden: 'Votre compte Tixeo n’a pas le droit de faire cette opération.',
    invalid: 'Tixeo a refusé la réunion\u00a0: l’un de ses réglages n’est pas accepté par ce serveur.',
    meetingNotFound: 'Cette réunion Tixeo est introuvable (elle a peut-être été supprimée).',
    noApi: 'Cette adresse ne mène pas à un serveur Tixeo.',
    tooOld: (server: string, version: string, min: string) =>
      `${server} est en version ${version}\u00a0: l’extension demande Tixeo ${min} ou plus récent.`,
    serverError:
      'Le serveur Tixeo a rencontré une erreur. Réessayez dans un instant\u00a0; si cela continue, contactez l’administrateur de votre serveur Tixeo.',
    unexpectedResponse: 'Le serveur Tixeo a répondu de façon inattendue. Réessayez dans un instant.',
    /** By TMMS error code (src/tixeo/error-message.ts). */
    ended: 'Tixeo n’accepte pas une réunion déjà terminée\u00a0: choisissez une date et une heure à venir.',
    invalidEmail: (address: string | undefined) =>
      address === undefined
        ? 'Une adresse de participant n’est pas valide pour Tixeo\u00a0: corrigez-la dans la liste des participants.'
        : `L’adresse «\u00a0${address}\u00a0» n’est pas valide pour Tixeo\u00a0: corrigez-la dans la liste des participants.`,
    domainRefused:
      'Ce serveur Tixeo n’accepte pas les adresses de certains participants (domaine de messagerie non autorisé)\u00a0: retirez-les, ou contactez l’administrateur de votre serveur Tixeo.',
    recurrenceRefused: 'Tixeo n’accepte pas cette répétition\u00a0: choisissez-en une plus simple, ou une réunion unique.',
    notOrganizerOnProfile:
      'Votre compte Tixeo ne peut pas organiser de réunions avec ce profil\u00a0: contactez l’administrateur de votre serveur Tixeo.',
    noProfile: 'Votre compte Tixeo n’a aucun profil de réunion actif\u00a0: contactez l’administrateur de votre serveur Tixeo.',
    license: 'La licence du serveur Tixeo n’est pas valide\u00a0: contactez son administrateur.',
    accountDisabled: 'Votre compte Tixeo est désactivé\u00a0: contactez l’administrateur de votre serveur Tixeo.',
    alreadyStarted: 'Cette réunion Tixeo a déjà commencé ou est terminée\u00a0: Tixeo ne permet plus de la supprimer.',
    optionDisabled:
      'Une option de la réunion n’est pas activée sur ce serveur Tixeo\u00a0: décochez-la dans les options de l’extension, ou contactez l’administrateur de votre serveur Tixeo.',
    notPossible: 'Tixeo ne permet pas cette opération sur cette réunion.',
    maintenance: 'Cet horaire tombe pendant une maintenance du serveur Tixeo\u00a0: choisissez-en un autre.',
    meetingFull: 'Cette réunion Tixeo a atteint son nombre maximal de participants.',
    webClientMissing: 'Le client web Tixeo n’est pas installé sur ce serveur\u00a0: l’extension ne peut pas s’en servir.',
  },
  /** An update that went through, or was left alone on purpose. */
  update: {
    started: said(NOT_CHANGED_FR, 'Elle est en cours.'),
    mismatch: said(
      NOT_CHANGED_FR,
      'Elle n’est pas à l’heure de cet événement (lien venu d’un autre événement, ou événement déplacé hors de l’éditeur).',
    ),
    notFound: said(NOT_UPDATED_FR, 'Cette occurrence est introuvable dans Tixeo (passée ou supprimée).'),
    notWhole: said(
      NOT_UPDATED_FR,
      'Des occurrences y ont été modifiées ou supprimées séparément\u00a0: appliquer la modification à toutes les effacerait dans Tixeo.',
    ),
    countExhausted: said(
      NOT_UPDATED_FR,
      'Selon le nombre de répétitions choisi dans Proton, la série se termine avant cette occurrence.',
    ),
    ambiguous: said(NOT_UPDATED_FR, 'Cette occurrence n’a pas pu être identifiée avec certitude dans Tixeo.'),
    /** src/tixeo/update-check.ts */
    over: said(
      'Réunion Tixeo terminée, non modifiée',
      'Tixeo ne permet plus de la modifier. ' +
        'Pour un nouveau rendez-vous, rouvrez l’événement, retirez le bloc Tixeo de la Description et choisissez « Réunion Tixeo ».',
    ),
    fields: { subject: 'le titre', startDate: 'l’horaire', duration: 'la durée' },
    and: 'et',
    unapplied: (list: string, started: boolean) =>
      said(
        'Réunion Tixeo mise à jour en partie',
        started ? `Elle a déjà commencé\u00a0: Tixeo n’a pas modifié ${list}.` : `Tixeo n’a pas modifié ${list}.`,
      ),
  },
  /** A Proton deletion's meeting, left alone or partly kept. */
  eventDeleted: {
    started: said(NOT_DELETED_FR, 'Elle est en cours.'),
    startedKept: said('Réunion Tixeo en cours conservée', 'Les suivantes ont été supprimées.'),
    scopeUnknown: said(
      NOT_DELETED_FR,
      'Impossible de savoir quelles occurrences de cet événement récurrent Proton a supprimées.',
    ),
    ambiguous: said(NOT_DELETED_FR, 'Cette occurrence n’a pas pu être identifiée avec certitude dans Tixeo.'),
    mismatch: said(
      NOT_DELETED_FR,
      'Elle n’est pas à l’heure de cet événement (lien venu d’un autre événement, ou événement déplacé hors de l’éditeur).',
    ),
    unverified: said(
      NOT_DELETED_FR,
      'L’heure de l’occurrence n’a pas pu être lue\u00a0: impossible de vérifier que la série Tixeo est celle de cet événement récurrent.',
    ),
  },
};

export type BackgroundMessages = typeof backgroundFr;

export const backgroundEn: BackgroundMessages = {
  background: {
    notAllowed: 'This operation is not allowed from this page.',
    notCreatedHere: 'This meeting was not created here by the extension: it was not deleted.',
    unexpected: 'Unexpected error in the extension. Try again; if it keeps happening, reload the page.',
    unknownRequest: (what: string) => `Unknown request: ${what}`,
    unknownServer: (server: string) =>
      `This meeting is on ${server}, a Tixeo server not added to the extension: nothing was done.`,
    titleSignedIn: 'TixCal — Signed in',
    titleSignedOut: 'TixCal — Not signed in',
  },
  service: {
    signedOut: 'Sign in to the Tixeo web client in this browser, then try again.',
    invalidServer: 'Invalid Tixeo server address: enter a host name without a port, for example cloud.tixeo.com.',
    noLink: 'Tixeo created the meeting but returned no link. Try again; if it keeps happening, contact your Tixeo server’s administrator.',
    notOwner: 'This Tixeo meeting was created by someone else: it was not changed.',
    organizers:
      'The Tixeo meeting was not changed: the extension cannot read back all its attendees and organizers, and would lose them. Change it in the Tixeo web client.',
    unexpected: 'Unexpected error. Try again in a moment.',
    network: 'The Tixeo server is not answering. Check your Internet connection, then try again.',
    captcha: 'Tixeo is asking for a verification: sign in to the Tixeo web client again.',
    forbidden: 'Your Tixeo account is not allowed to do this.',
    invalid: 'Tixeo rejected the meeting: one of its settings is not accepted by this server.',
    meetingNotFound: 'This Tixeo meeting cannot be found (it may have been deleted).',
    noApi: 'This address does not lead to a Tixeo server.',
    tooOld: (server: string, version: string, min: string) =>
      `${server} runs version ${version}: the extension needs Tixeo ${min} or later.`,
    serverError:
      'The Tixeo server ran into an error. Try again in a moment; if it keeps happening, contact your Tixeo server’s administrator.',
    unexpectedResponse: 'The Tixeo server answered in an unexpected way. Try again in a moment.',
    ended: 'Tixeo does not accept a meeting that is already over: pick a date and time ahead.',
    invalidEmail: (address: string | undefined) =>
      address === undefined
        ? 'An attendee’s address is not valid for Tixeo: correct it in the attendee list.'
        : `The address “${address}” is not valid for Tixeo: correct it in the attendee list.`,
    domainRefused:
      'This Tixeo server does not accept some attendees’ addresses (e-mail domain not allowed): remove them, or contact your Tixeo server’s administrator.',
    recurrenceRefused: 'Tixeo does not accept this repetition: choose a simpler one, or a single meeting.',
    notOrganizerOnProfile:
      'Your Tixeo account cannot organize meetings with this profile: contact your Tixeo server’s administrator.',
    noProfile: 'Your Tixeo account has no active meeting profile: contact your Tixeo server’s administrator.',
    license: 'The Tixeo server’s license is not valid: contact its administrator.',
    accountDisabled: 'Your Tixeo account is disabled: contact your Tixeo server’s administrator.',
    alreadyStarted: 'This Tixeo meeting has already started or is over: Tixeo no longer lets it be deleted.',
    optionDisabled:
      'One of the meeting’s options is not enabled on this Tixeo server: untick it in the extension’s options, or contact your Tixeo server’s administrator.',
    notPossible: 'Tixeo does not allow this operation on this meeting.',
    maintenance: 'This time falls during a maintenance of the Tixeo server: pick another one.',
    meetingFull: 'This Tixeo meeting has reached its maximum number of attendees.',
    webClientMissing: 'The Tixeo web client is not installed on this server: the extension cannot use it.',
  },
  update: {
    started: said(NOT_CHANGED_EN, 'It is in progress.'),
    mismatch: said(
      NOT_CHANGED_EN,
      'It does not start when this event does (a link from another event, or an event moved outside the editor).',
    ),
    notFound: said(NOT_UPDATED_EN, 'This occurrence cannot be found in Tixeo (past or deleted).'),
    notWhole: said(
      NOT_UPDATED_EN,
      'Some of its occurrences were changed or deleted separately: applying the change to all of them would erase those in Tixeo.',
    ),
    countExhausted: said(
      NOT_UPDATED_EN,
      'With the number of repetitions chosen in Proton, the series ends before this occurrence.',
    ),
    ambiguous: said(NOT_UPDATED_EN, 'This occurrence could not be identified with certainty in Tixeo.'),
    over: said(
      'Tixeo meeting over, not changed',
      'Tixeo no longer lets it be changed. ' +
        'For a new appointment, reopen the event, remove the Tixeo block from the Description and choose “Tixeo meeting”.',
    ),
    fields: { subject: 'title', startDate: 'time', duration: 'duration' },
    and: 'and',
    unapplied: (list: string, started: boolean) =>
      said(
        'Tixeo meeting partly updated',
        started ? `It has already started: Tixeo did not change its ${list}.` : `Tixeo did not change its ${list}.`,
      ),
  },
  eventDeleted: {
    started: said(NOT_DELETED_EN, 'It is in progress.'),
    startedKept: said('Tixeo meeting in progress kept', 'The following ones were deleted.'),
    scopeUnknown: said(NOT_DELETED_EN, 'No way to tell which occurrences of this recurring event Proton deleted.'),
    ambiguous: said(NOT_DELETED_EN, 'This occurrence could not be identified with certainty in Tixeo.'),
    mismatch: said(
      NOT_DELETED_EN,
      'It does not start when this event does (a link from another event, or an event moved outside the editor).',
    ),
    unverified: said(
      NOT_DELETED_EN,
      'The occurrence’s time could not be read, so the Tixeo series could not be matched to this recurring event.',
    ),
  },
};

export function backgroundMessagesFor(lang: string | undefined): BackgroundMessages {
  return pickLocale(lang) === 'fr' ? backgroundFr : backgroundEn;
}
