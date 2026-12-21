// Texts shown on the extension's own pages (popup and welcome guide).

import type { Feature } from '../../proton/probes';
import type { ActivityOperation, ActivityOutcome } from '../activity';
import { pickLocale, said } from './core';

/** What the user loses when Proton has changed (src/proton/probes.ts `Feature`). */
const FEATURES_FR: Readonly<Record<Feature, string>> = {
  create: 'la création de réunion',
  follow: 'le suivi des modifications et des suppressions',
  join: 'le bouton «\u00a0Rejoindre\u00a0»',
};
const FEATURES_EN: Readonly<Record<Feature, string>> = {
  create: 'creating a meeting',
  follow: 'following changes and deletions',
  join: 'the “Join” button',
};

function listFr(parts: readonly string[]): string {
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} et ${parts.at(-1)}`;
}

function listEn(parts: readonly string[]): string {
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const pagesFr = {
  /** entrypoints/popup */
  popup: {
    account: 'Compte Tixeo',
    signInShort: 'Se connecter à Tixeo',
    more: (server: string) => `Actions pour ${server}`,
    openWebClient: 'Ouvrir le client web Tixeo',
    removeServer: 'Retirer ce serveur',
    removeServerConfirm: (server: string) =>
      `Retirer ${server} de TixCal\u00a0? Ses réunions existantes restent dans Tixeo, mais ne seront plus suivies depuis Proton Calendar.`,
    removeConfirmAction: 'Retirer',
    serverAlreadyAdded: (server: string) => `${server} est déjà ajouté.`,
    optionsTitle: 'Accès des nouvelles réunions',
    optionsFor: 'Compte et profil',
    defaultProfile: (name: string) => `${name} (par défaut)`,
    notAllowed: 'Non autorisé par ce profil',
    notAllowedShort: 'Non autorisé',
    pinForcesWeb: 'Inclus avec le code PIN',
    included: 'inclus',
    saveFailed: 'Les options n’ont pas pu être enregistrées.',
    /** Wording matching the Tixeo web client's "Access & security" section. */
    access: {
      pinCode: 'Code PIN',
      web: 'Accès web',
      pstn: 'Téléphone (RTC)',
      sip: 'SIP / H.323',
      waitingRoomAutoApprove: 'Admission automatique en salle d’attente',
    },
    permissionFailed: (server: string) => `Impossible de demander l’accès à ${server}.`,
    permissionDenied: (server: string) => `L’accès à ${server} a été refusé\u00a0: TixCal ne peut pas le contacter.`,
    /** The two ends of the link drawn in the band: Proton's tab, the Tixeo account(s). */
    ends: {
      proton: { open: 'onglet ouvert', absent: 'onglet fermé', stale: 'onglet à recharger' },
      protonChanged: 'a changé',
      tixeo: 'Tixeo',
      accounts: (count: number) => `${count} comptes Tixeo`,
      checking: 'vérification…',
      active: 'connecté',
      allActive: 'tous connectés',
      signedOut: 'non connecté',
      failed: 'serveur indisponible',
      toReconnect: (count: number) => `${count} à reconnecter`,
      toCheck: (count: number) => `${count} serveur${count > 1 ? 's' : ''} indisponible${count > 1 ? 's' : ''}`,
      version: (version: string) => `Tixeo ${version}`,
    },
    /** What the band says, by the state of the link (src/shared/link-state.ts). */
    say: {
      checking: 'Vérification de la connexion à Tixeo…',
      ready: said(
        'Prêt à créer des réunions',
        'Dans un événement, ouvrez le menu Vidéoconférence et choisissez «\u00a0Réunion Tixeo\u00a0».',
      ),
      signIn: said(
        'Connectez-vous au client web Tixeo',
        'TixCal utilise votre connexion dans ce navigateur. Être connecté dans l’application Tixeo installée ne suffit pas.',
      ),
      reload: said(
        'Rechargez l’onglet Proton Calendar',
        'Il a été ouvert avant l’installation ou la mise à jour de TixCal\u00a0: «\u00a0Réunion Tixeo\u00a0» n’y apparaît qu’après un rechargement.',
      ),
      /** `failed`: accounts that could not be checked, among the `count` that do not work. */
      someOut: (count: number, failed: number, working: string) => {
        const signedOut = count - failed;
        const title =
          failed === 0
            ? count === 1
              ? 'Un compte à reconnecter'
              : `${count} comptes à reconnecter`
            : signedOut === 0
              ? failed === 1
                ? 'Un serveur Tixeo indisponible'
                : `${failed} serveurs Tixeo indisponibles`
              : `${signedOut} à reconnecter, ${failed} serveur${failed > 1 ? 's' : ''} indisponible${failed > 1 ? 's' : ''}`;
        return said(title, `Les réunions sur ${working} restent disponibles.`);
      },
      /** Followed by why the only account could not be checked. */
      problem: 'Serveur Tixeo indisponible',
      /** Proton's page no longer looks as TixCal expects (src/proton/probes.ts). */
      protonChanged: (lost: readonly Feature[]) =>
        said(
          'Proton Calendar a changé',
          `${capitalised(listFr(lost.map((feature) => FEATURES_FR[feature])))} ${lost.length > 1 ? 'risquent' : 'risque'} de ne plus fonctionner. TixCal est un projet indépendant\u00a0: signalez le problème avec le diagnostic pour qu’une mise à jour soit préparée.`,
        ),
    },
    /** The journal of the last actions (src/shared/activity.ts). */
    activity: {
      title: 'Activité récente',
      justNow: 'à l’instant',
      untitled: 'Sans titre',
      label: (operation: ActivityOperation, outcome: ActivityOutcome): string =>
        operation === 'create'
          ? outcome === 'done'
            ? 'Réunion créée'
            : 'Réunion non créée'
          : operation === 'update'
            ? outcome === 'done'
              ? 'Réunion mise à jour'
              : outcome === 'partial'
                ? 'Mise à jour incomplète'
                : 'Réunion non mise à jour'
            : outcome === 'done'
              ? 'Réunion supprimée'
              : outcome === 'partial'
                ? 'Suppression partielle'
                : 'Réunion non supprimée',
    },
    goToCalendar: 'Aller à Proton Calendar',
    copyDiagnostic: 'Copier le diagnostic',
    diagnosticCopied: 'Diagnostic copié',
    reportIssue: 'Signaler le problème',
    diagnostic: {
      title: 'Diagnostic TixCal',
      failing: 'Vérifications de Proton Calendar en échec\u00a0:',
      since: (date: string) => `depuis ${date}`,
    },
    openCalendar: 'Ouvrir Proton Calendar',
    reloadTab: 'Recharger l’onglet',
    signInWeb: 'Se connecter à Tixeo',
    /** The page's static texts, by their `data-i18n` key in index.html. */
    page: {
      title: 'TixCal — Tixeo pour Proton Calendar',
      recheck: 'Déjà connecté\u00a0? Vérifier la connexion',
      addServer: 'Ajouter un serveur',
      serverLabel: 'Adresse du serveur Tixeo',
      add: 'Ajouter',
      cancel: 'Annuler',
      guide: 'Guide',
    },
  },
  /** entrypoints/welcome */
  welcome: {
    checking: 'Vérification…',
    signedOut: 'Non connecté',
    waiting: 'En attente de votre connexion…',
    signedIn: 'Connecté',
    signedInAs: (who: string) => `Connecté\u00a0: ${who}`,
    signIn: 'Se connecter à Tixeo',
    signInServer: (server: string) => `Se connecter à ${server}`,
    badgeRequired: 'connexion requise',
    badgeActive: (count: number) => `${count} comptes actifs`,
    /** The step: while a sign-in is missing, then once everything is in place. */
    todoTitle: 'Une seule chose à faire\u00a0: connectez\u2011vous au client web Tixeo',
    todoText:
      'TixCal utilise votre connexion au client web Tixeo dans ce navigateur. ' +
      'Être connecté dans l’application Tixeo installée sur l’ordinateur ne suffit pas.',
    doneTitle: 'Tout est prêt',
    doneText: 'Créez ou ouvrez un événement, puis choisissez «\u00a0Réunion Tixeo\u00a0» dans le menu Vidéoconférence.',
    servers: (count: number): string => (count > 1 ? 'Serveurs\u00a0:' : 'Serveur\u00a0:'),
    /** The event drawn in the illustration. */
    sampleEvent: 'Point hebdo produit',
    /** The page's static texts, by their `data-i18n` key in index.html. */
    page: {
      title: 'Bienvenue — TixCal',
      brandSub: 'Tixeo pour Proton Calendar',
      heading: 'Vos réunions Tixeo, sans quitter Proton Calendar.',
      intro:
        'Choisissez «\u00a0Réunion Tixeo\u00a0» dans le menu Vidéoconférence\u00a0: la réunion est créée, son lien (et son code PIN, s’il est activé) s’ajoutent à l’événement. Quand vous modifiez, déplacez ou supprimez l’événement, TixCal met la réunion à jour et affiche un bouton Rejoindre 5\u00a0minutes avant le début.',
      addServer: 'Ajouter un serveur',
      serverLabel: 'Adresse du serveur Tixeo',
      add: 'Ajouter',
      cancel: 'Annuler',
      capChoose: 'Vous choisissez «\u00a0Réunion Tixeo\u00a0»',
      capResult: 'TixCal ajoute le lien et le bloc Tixeo',
      capFollow: 'Vous modifiez ou déplacez l’événement\u00a0: la réunion suit',
      followUpdated: 'Réunion Tixeo mise à jour',
      followJoinHint: '5 min avant le début',
      followJoinBtn: 'Rejoindre',
      menuHeading: 'Vidéoconférence',
      menuItem: 'Réunion Tixeo',
      location: 'Lieu',
      description: 'Description',
      sampleNote: 'Ce bloc Tixeo dans la description relie l’événement à la réunion (lien, code PIN s’il est activé, et ID).',
      openCalendar: 'Ouvrir Proton Calendar',
      privacyFlow: 'Votre navigateur → votre serveur Tixeo',
      privacyText:
        'TixCal n’a aucun serveur\u00a0: les informations de vos réunions vont directement de votre navigateur à votre serveur Tixeo, sans mot de passe stocké. Projet indépendant, non affilié à Tixeo ni à Proton AG.',
      tipText:
        'Épinglez TixCal\u00a0: icône Extensions de la barre d’outils, puis l’épingle à côté de TixCal. ' +
        'Un «\u00a0!\u00a0» orange sur son icône signale qu’il faut se reconnecter. ' +
        'Au clavier, Alt+Maj+M (⌥⇧M sur Mac) atteint ses messages dans Proton, Échap y revient.',
    },
  },
};

export type PagesMessages = typeof pagesFr;
export type PageTextKey = keyof PagesMessages['popup']['page'];
export type WelcomeTextKey = keyof PagesMessages['welcome']['page'];

export const pagesEn: PagesMessages = {
  popup: {
    account: 'Tixeo account',
    signInShort: 'Sign in to Tixeo',
    more: (server: string) => `Actions for ${server}`,
    openWebClient: 'Open the Tixeo web client',
    removeServer: 'Remove this server',
    removeServerConfirm: (server: string) =>
      `Remove ${server} from TixCal? Its existing meetings stay in Tixeo, but will no longer be updated from Proton Calendar.`,
    removeConfirmAction: 'Remove',
    serverAlreadyAdded: (server: string) => `${server} is already added.`,
    optionsTitle: 'Access to new meetings',
    optionsFor: 'Account and profile',
    defaultProfile: (name: string) => `${name} (default)`,
    notAllowed: 'Not allowed by this profile',
    notAllowedShort: 'Not allowed',
    pinForcesWeb: 'Included with the PIN code',
    included: 'included',
    saveFailed: 'The options could not be saved.',
    access: {
      pinCode: 'PIN code',
      web: 'Web access',
      pstn: 'Phone (PSTN)',
      sip: 'SIP / H.323',
      waitingRoomAutoApprove: 'Automatic waiting room admission',
    },
    permissionFailed: (server: string) => `Could not ask for access to ${server}.`,
    permissionDenied: (server: string) => `Access to ${server} was denied: TixCal cannot reach it.`,
    ends: {
      proton: { open: 'tab open', absent: 'tab closed', stale: 'tab to reload' },
      protonChanged: 'has changed',
      tixeo: 'Tixeo',
      accounts: (count: number) => `${count} Tixeo accounts`,
      checking: 'checking…',
      active: 'signed in',
      allActive: 'all signed in',
      signedOut: 'signed out',
      failed: 'server unavailable',
      toReconnect: (count: number) => `${count} to sign in`,
      toCheck: (count: number) => `${count} server${count > 1 ? 's' : ''} unavailable`,
      version: (version: string) => `Tixeo ${version}`,
    },
    say: {
      checking: 'Checking Tixeo sign-in…',
      ready: said('Ready to create meetings', 'In an event, open the Video conferencing menu and choose “Tixeo meeting”.'),
      signIn: said(
        'Sign in to the Tixeo web client',
        'TixCal uses your sign-in in this browser. Being signed in to the installed Tixeo app is not enough.',
      ),
      reload: said(
        'Reload the Proton Calendar tab',
        'It was opened before TixCal was installed or updated: “Tixeo meeting” only shows there after a reload.',
      ),
      someOut: (count: number, failed: number, working: string) => {
        const signedOut = count - failed;
        const title =
          failed === 0
            ? count === 1
              ? 'One account to sign in'
              : `${count} accounts to sign in`
            : signedOut === 0
              ? failed === 1
                ? 'One Tixeo server unavailable'
                : `${failed} Tixeo servers unavailable`
              : `${signedOut} to sign in, ${failed} server${failed > 1 ? 's' : ''} unavailable`;
        return said(title, `Meetings on ${working} still work.`);
      },
      problem: 'Tixeo server unavailable',
      protonChanged: (lost: readonly Feature[]) =>
        said(
          'Proton Calendar has changed',
          `${capitalised(listEn(lost.map((feature) => FEATURES_EN[feature])))} may no longer work. TixCal is an independent project: report the issue with the diagnostic so an update can be prepared.`,
        ),
    },
    activity: {
      title: 'Recent activity',
      justNow: 'just now',
      untitled: 'Untitled',
      label: (operation: ActivityOperation, outcome: ActivityOutcome) =>
        operation === 'create'
          ? outcome === 'done'
            ? 'Meeting created'
            : 'Meeting not created'
          : operation === 'update'
            ? outcome === 'done'
              ? 'Meeting updated'
              : outcome === 'partial'
                ? 'Update incomplete'
                : 'Meeting not updated'
            : outcome === 'done'
              ? 'Meeting deleted'
              : outcome === 'partial'
                ? 'Partially deleted'
                : 'Meeting not deleted',
    },
    goToCalendar: 'Go to Proton Calendar',
    copyDiagnostic: 'Copy the diagnostic',
    diagnosticCopied: 'Diagnostic copied',
    reportIssue: 'Report the issue',
    diagnostic: {
      title: 'TixCal diagnostic',
      failing: 'Proton Calendar checks failing:',
      since: (date: string) => `since ${date}`,
    },
    openCalendar: 'Open Proton Calendar',
    reloadTab: 'Reload the tab',
    signInWeb: 'Sign in to Tixeo',
    page: {
      title: 'TixCal — Tixeo for Proton Calendar',
      recheck: 'Already signed in? Check again',
      addServer: 'Add a server',
      serverLabel: 'Tixeo server address',
      add: 'Add',
      cancel: 'Cancel',
      guide: 'Guide',
    },
  },
  welcome: {
    checking: 'Checking…',
    signedOut: 'Not signed in',
    waiting: 'Waiting for you to sign in…',
    signedIn: 'Signed in',
    signedInAs: (who: string) => `Signed in: ${who}`,
    signIn: 'Sign in to Tixeo',
    signInServer: (server: string) => `Sign in to ${server}`,
    badgeRequired: 'sign-in required',
    badgeActive: (count: number) => `${count} active accounts`,
    todoTitle: 'One thing to do: sign in to the Tixeo web client',
    todoText:
      'TixCal uses your Tixeo web client sign-in in this browser. ' +
      'Being signed in to the Tixeo app installed on your computer is not enough.',
    doneTitle: 'Everything is ready',
    doneText: 'Create or open an event, then choose “Tixeo meeting” in the Video conferencing menu.',
    servers: (count: number) => (count > 1 ? 'Servers:' : 'Server:'),
    sampleEvent: 'Weekly product sync',
    page: {
      title: 'Welcome — TixCal',
      brandSub: 'Tixeo for Proton Calendar',
      heading: 'Your Tixeo meetings, without leaving Proton Calendar.',
      intro:
        'Choose “Tixeo meeting” in the Video conferencing menu: the meeting is created and its link (and PIN code, if enabled) is added to the event. When you edit, move or delete the event, TixCal keeps the meeting in step and shows a Join button 5 minutes before it starts.',
      addServer: 'Add a server',
      serverLabel: 'Tixeo server address',
      add: 'Add',
      cancel: 'Cancel',
      capChoose: 'You choose “Tixeo meeting”',
      capResult: 'TixCal adds the link and the Tixeo block',
      capFollow: 'You edit or move the event: the meeting follows',
      followUpdated: 'Tixeo meeting updated',
      followJoinHint: '5 min before start',
      followJoinBtn: 'Join',
      menuHeading: 'Video conferencing',
      menuItem: 'Tixeo meeting',
      location: 'Location',
      description: 'Description',
      sampleNote: 'This Tixeo block in the description links the event to the meeting (link, PIN code if enabled, and ID).',
      openCalendar: 'Open Proton Calendar',
      privacyFlow: 'Your browser → your Tixeo server',
      privacyText:
        'TixCal has no server: your meeting details go directly from your browser to your Tixeo server, with no stored passwords. Independent project, not affiliated with Tixeo or Proton AG.',
      tipText:
        'Pin TixCal: Extensions icon in the toolbar, then the pin next to TixCal. ' +
        'An orange “!” on its icon means you need to sign in again. ' +
        'From the keyboard, Alt+Shift+M (⌥⇧M on a Mac) reaches its messages in Proton; Escape goes back.',
    },
  },
};

export function popupMessagesFor(lang: string | undefined): PagesMessages['popup'] {
  return pickLocale(lang) === 'fr' ? pagesFr.popup : pagesEn.popup;
}

export function welcomeMessagesFor(lang: string | undefined): PagesMessages['welcome'] {
  return pickLocale(lang) === 'fr' ? pagesFr.welcome : pagesEn.welcome;
}
