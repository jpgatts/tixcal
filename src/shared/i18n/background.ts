// Texts produced by the background worker and Tixeo service layer.

import { pickLocale, said } from './core';

const NOT_UPDATED_FR = 'Réunion Tixeo non mise à jour';
const NOT_DELETED_FR = 'Réunion Tixeo non supprimée';
const NOT_UPDATED_EN = 'Tixeo meeting not updated';
const NOT_DELETED_EN = 'Tixeo meeting not deleted';

export const backgroundFr = {
  /** entrypoints/background.ts */
  background: {
    notAllowed: 'Erreur inattendue dans TixCal. Rechargez la page.',
    notCreatedHere: 'Cette réunion n’a pas été créée ici par TixCal\u00a0: elle n’a pas été supprimée.',
    unexpected: 'Erreur inattendue dans TixCal. Réessayez\u00a0; si cela continue, rechargez la page.',
    unknownRequest: (_what: string) => 'Erreur inattendue dans TixCal. Rechargez la page.',
    unknownServer: (server: string) =>
      `Cette réunion est sur ${server}, un serveur Tixeo qui n’est pas ajouté à TixCal\u00a0: rien n’a été fait.`,
    titleSignedIn: 'TixCal — Connecté',
    titleSignedOut: 'TixCal — Non connecté',
  },
  /** src/tixeo/service.ts, src/tixeo/error-message.ts: what the user reads, never a code. */
  service: {
    signedOut: 'Connectez-vous au client web Tixeo dans ce navigateur, puis réessayez.',
    invalidServer: 'Adresse de serveur Tixeo invalide\u00a0: indiquez un nom d’hôte sans port, par exemple cloud.tixeo.com.',
    noLink:
      'Tixeo a créé la réunion sans renvoyer de lien. Réessayez\u00a0; si cela continue, contactez l’administrateur de votre serveur Tixeo.',
    notOwner: 'Cette réunion Tixeo a été créée par quelqu’un d’autre\u00a0: TixCal ne la met pas à jour. Si besoin, créez votre propre réunion.',
    organizers:
      'TixCal ne peut pas relire tous ses participants et organisateurs, et les perdrait. Mettez-la à jour dans le client web Tixeo.',
    unexpected: 'Erreur inattendue. Réessayez dans un instant.',
    network: 'Le serveur Tixeo ne répond pas. Vérifiez votre connexion à Internet, puis réessayez.',
    captcha: 'Tixeo demande une vérification\u00a0: reconnectez-vous au client web Tixeo.',
    forbidden: 'Votre compte Tixeo n’a pas les droits nécessaires sur ce serveur. Contactez l’administrateur de votre serveur Tixeo.',
    invalid:
      'Tixeo a refusé la réunion\u00a0: l’un de ses réglages n’est pas accepté par ce serveur. Vérifiez la date, les participants ou les options de TixCal.',
    meetingNotFound: 'Cette réunion Tixeo est introuvable (elle a peut-être été supprimée dans le client web Tixeo).',
    noApi: 'Cette adresse ne mène pas à un serveur Tixeo. Vérifiez le nom de domaine saisi.',
    tooOld: (server: string, version: string, min: string) =>
      `${server} est en version ${version}\u00a0: TixCal demande Tixeo ${min} ou plus récent. Demandez la mise à jour à l’administrateur de votre serveur Tixeo.`,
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
      'Une option de la réunion n’est pas activée sur ce serveur Tixeo\u00a0: décochez-la dans les options de TixCal, ou contactez l’administrateur de votre serveur Tixeo.',
    notPossible: 'Tixeo refuse cette action sur cette réunion. Vérifiez son état dans le client web Tixeo.',
    maintenance: 'Cet horaire tombe pendant une maintenance du serveur Tixeo\u00a0: choisissez-en un autre.',
    meetingFull:
      'Cette réunion Tixeo a atteint son nombre maximal de participants. Retirez des participants dans Proton, ou vérifiez les limites de votre compte Tixeo.',
    webClientMissing:
      'Le client web Tixeo n’est pas installé sur ce serveur\u00a0: TixCal ne peut pas l’utiliser. Contactez l’administrateur de votre serveur Tixeo.',
  },
  /** An update that went through, or was left alone on purpose. */
  update: {
    started: said(
      NOT_UPDATED_FR,
      'Elle a déjà commencé\u00a0: Tixeo ne permet plus de la modifier. Votre événement est bien enregistré dans Proton.',
    ),
    mismatch: said(
      NOT_UPDATED_FR,
      'Son horaire dans Tixeo ne correspond plus à cet événement (lien copié ou événement déplacé hors du navigateur). Votre événement est enregistré dans Proton\u00a0; rouvrez-le pour remplacer la réunion.',
    ),
    notFound: said(
      NOT_UPDATED_FR,
      'Cette date est introuvable dans Tixeo (passée ou supprimée). Votre événement est enregistré dans Proton\u00a0; vérifiez la série dans le client web Tixeo.',
    ),
    notWhole: said(
      'Série Tixeo non mise à jour',
      'Certaines dates ont été modifiées une à une\u00a0: appliquer le changement à toute la série les effacerait. Votre événement est enregistré dans Proton\u00a0; mettez la série à jour dans le client web Tixeo.',
    ),
    countExhausted: said(
      NOT_UPDATED_FR,
      'Avec le nombre de répétitions choisi dans Proton, la série se termine avant cette date. Votre événement est enregistré dans Proton\u00a0; augmentez le nombre de dates ou mettez la série à jour dans le client web Tixeo.',
    ),
    ambiguous: said(
      NOT_UPDATED_FR,
      'Plusieurs réunions correspondent à cette date dans Tixeo. Votre événement est enregistré dans Proton\u00a0; mettez la bonne réunion à jour dans le client web Tixeo.',
    ),
    /** src/tixeo/update-check.ts */
    over: said(
      'Réunion Tixeo terminée, non mise à jour',
      'Tixeo ne permet plus de la modifier. Votre événement est enregistré dans Proton\u00a0; pour une nouvelle réunion, rouvrez-le, retirez le bloc Tixeo de la description et choisissez «\u00a0Réunion Tixeo\u00a0».',
    ),
    fields: { subject: 'le titre', startDate: 'l’horaire', duration: 'la durée' },
    and: 'et',
    unapplied: (list: string, started: boolean) =>
      said(
        'Réunion Tixeo mise à jour en partie',
        started
          ? `Elle a déjà commencé\u00a0: Tixeo n’a pas mis à jour ${list}. Vérifiez la réunion dans le client web Tixeo.`
          : `Tixeo n’a pas mis à jour ${list}. Vérifiez la réunion dans le client web Tixeo.`,
      ),
  },
  /** A Proton deletion's meeting, left alone or partly kept. */
  eventDeleted: {
    started: said(
      NOT_DELETED_FR,
      'Elle a déjà commencé\u00a0: Tixeo ne permet plus de la supprimer. L’événement est bien supprimé dans Proton.',
    ),
    startedKept: said(
      'Réunion Tixeo en cours conservée',
      'Elle a déjà commencé et ne peut plus être supprimée\u00a0; les dates suivantes ont été supprimées.',
    ),
    scopeUnknown: said(
      NOT_DELETED_FR,
      'TixCal n’a pas pu lire quelles dates de la série ont été supprimées dans Proton. Supprimez-les dans le client web Tixeo si besoin.',
    ),
    ambiguous: said(
      NOT_DELETED_FR,
      'Plusieurs réunions correspondent à cette date dans Tixeo. L’événement est supprimé dans Proton\u00a0; supprimez la bonne réunion dans le client web Tixeo.',
    ),
    mismatch: said(
      NOT_DELETED_FR,
      'Son horaire dans Tixeo ne correspond plus à cet événement (lien copié ou événement déplacé hors du navigateur). Si elle vous appartient, supprimez-la dans le client web Tixeo.',
    ),
    unverified: said(
      NOT_DELETED_FR,
      'L’horaire de cette date n’a pas pu être lu pour identifier la série Tixeo. L’événement est supprimé dans Proton\u00a0; supprimez la série dans le client web Tixeo si besoin.',
    ),
  },
};

export type BackgroundMessages = typeof backgroundFr;

export const backgroundEn: BackgroundMessages = {
  background: {
    notAllowed: 'Unexpected error in TixCal. Reload the page.',
    notCreatedHere: 'This meeting was not created here by TixCal: it was not deleted.',
    unexpected: 'Unexpected error in TixCal. Try again; if it keeps happening, reload the page.',
    unknownRequest: (_what: string) => 'Unexpected error in TixCal. Reload the page.',
    unknownServer: (server: string) =>
      `This meeting is on ${server}, a Tixeo server not added to TixCal: nothing was done.`,
    titleSignedIn: 'TixCal — Signed in',
    titleSignedOut: 'TixCal — Not signed in',
  },
  service: {
    signedOut: 'Sign in to the Tixeo web client in this browser, then try again.',
    invalidServer: 'Invalid Tixeo server address: enter a host name without a port, for example cloud.tixeo.com.',
    noLink:
      'Tixeo created the meeting but returned no link. Try again; if it keeps happening, contact your Tixeo server’s administrator.',
    notOwner: 'This Tixeo meeting was created by someone else: TixCal does not update it. If needed, create your own meeting.',
    organizers:
      'TixCal cannot read back all its attendees and organizers and would lose them. Update it in the Tixeo web client.',
    unexpected: 'Unexpected error. Try again in a moment.',
    network: 'The Tixeo server is not answering. Check your Internet connection, then try again.',
    captcha: 'Tixeo is asking for a verification: sign in to the Tixeo web client again.',
    forbidden: 'Your Tixeo account does not have permission on this server. Contact your Tixeo server’s administrator.',
    invalid:
      'Tixeo rejected the meeting: one of its settings is not accepted by this server. Check the date, attendees, or TixCal’s options.',
    meetingNotFound: 'This Tixeo meeting cannot be found (it may have been deleted in the Tixeo web client).',
    noApi: 'This address does not lead to a Tixeo server. Check the domain name you entered.',
    tooOld: (server: string, version: string, min: string) =>
      `${server} runs version ${version}: TixCal needs Tixeo ${min} or later. Ask your Tixeo server’s administrator to update it.`,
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
      'One of the meeting’s options is not enabled on this Tixeo server: untick it in TixCal’s options, or contact your Tixeo server’s administrator.',
    notPossible: 'Tixeo does not allow this action on this meeting. Check its status in the Tixeo web client.',
    maintenance: 'This time falls during a maintenance of the Tixeo server: pick another one.',
    meetingFull:
      'This Tixeo meeting has reached its maximum number of attendees. Remove some attendees in Proton, or check your Tixeo account limits.',
    webClientMissing:
      'The Tixeo web client is not installed on this server: TixCal cannot use it. Contact your Tixeo server’s administrator.',
  },
  update: {
    started: said(
      NOT_UPDATED_EN,
      'It has already started: Tixeo no longer lets it be changed. Your event is saved in Proton.',
    ),
    mismatch: said(
      NOT_UPDATED_EN,
      'Its time in Tixeo no longer matches this event (copied link or event moved outside the browser). Your event is saved in Proton; reopen it to replace the meeting.',
    ),
    notFound: said(
      NOT_UPDATED_EN,
      'This date cannot be found in Tixeo (past or deleted). Your event is saved in Proton; check the series in the Tixeo web client.',
    ),
    notWhole: said(
      'Tixeo series not updated',
      'Some dates were changed separately: applying the change to the whole series would erase them. Your event is saved in Proton; update the series in the Tixeo web client.',
    ),
    countExhausted: said(
      NOT_UPDATED_EN,
      'With the number of repeats chosen in Proton, the series ends before this date. Your event is saved in Proton; increase the count or update the series in the Tixeo web client.',
    ),
    ambiguous: said(
      NOT_UPDATED_EN,
      'More than one meeting matches this date in Tixeo. Your event is saved in Proton; update the right meeting in the Tixeo web client.',
    ),
    over: said(
      'Tixeo meeting over, not updated',
      'Tixeo no longer lets it be changed. Your event is saved in Proton; for a new meeting, reopen it, remove the Tixeo block from the description and choose “Tixeo meeting”.',
    ),
    fields: { subject: 'title', startDate: 'time', duration: 'duration' },
    and: 'and',
    unapplied: (list: string, started: boolean) =>
      said(
        'Tixeo meeting partly updated',
        started
          ? `It has already started: Tixeo did not update its ${list}. Check the meeting in the Tixeo web client.`
          : `Tixeo did not update its ${list}. Check the meeting in the Tixeo web client.`,
      ),
  },
  eventDeleted: {
    started: said(
      NOT_DELETED_EN,
      'It has already started: Tixeo no longer lets it be deleted. The event is deleted in Proton.',
    ),
    startedKept: said(
      'Ongoing Tixeo meeting kept',
      'It has already started and can no longer be deleted; the following dates were deleted.',
    ),
    scopeUnknown: said(
      NOT_DELETED_EN,
      'TixCal could not tell which dates in the series were deleted in Proton. Delete them in the Tixeo web client if needed.',
    ),
    ambiguous: said(
      NOT_DELETED_EN,
      'More than one meeting matches this date in Tixeo. The event is deleted in Proton; delete the right meeting in the Tixeo web client.',
    ),
    mismatch: said(
      NOT_DELETED_EN,
      'Its time in Tixeo no longer matches this event (copied link or event moved outside the browser). If it is yours, delete it in the Tixeo web client.',
    ),
    unverified: said(
      NOT_DELETED_EN,
      'This date’s time could not be read to match the Tixeo series. The event is deleted in Proton; delete the series in the Tixeo web client if needed.',
    ),
  },
};

export function backgroundMessagesFor(lang: string | undefined): BackgroundMessages {
  return pickLocale(lang) === 'fr' ? backgroundFr : backgroundEn;
}
