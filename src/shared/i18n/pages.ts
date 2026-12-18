// Texts shown on the extension's own pages (popup and welcome guide).

import type { Feature } from '../../proton/probes';
import { pickLocale, said } from './core';

/** What the user loses when Proton has changed (src/proton/probes.ts `Feature`). */
const FEATURES_FR: Readonly<Record<Feature, string>> = {
  create: 'l’ajout de réunion',
  follow: 'le suivi des modifications et des suppressions',
  join: 'le bouton «\u00a0Rejoindre\u00a0»',
};
const FEATURES_EN: Readonly<Record<Feature, string>> = {
  create: 'adding a meeting',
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
    signInShort: 'Se connecter',
    more: (server: string) => `Actions pour ${server}`,
    openWebClient: 'Ouvrir le client web Tixeo',
    removeServer: 'Retirer ce serveur',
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
    permissionDenied: (server: string) => `L’accès à ${server} a été refusé\u00a0: l’extension ne peut pas le contacter.`,
    /** The two ends of the link drawn in the band: Proton's tab, the Tixeo session. */
    ends: {
      proton: { open: 'onglet ouvert', absent: 'onglet fermé', stale: 'onglet à recharger' },
      protonChanged: 'a changé',
      tixeo: 'Tixeo',
      accounts: (count: number) => `${count} comptes Tixeo`,
      checking: 'vérification…',
      active: 'session active',
      allActive: 'sessions actives',
      signedOut: 'non connecté',
      failed: 'à vérifier',
      toReconnect: (count: number) => `${count} à reconnecter`,
      toCheck: (count: number) => `${count} à vérifier`,
      version: (version: string) => `Tixeo ${version}`,
    },
    /** What the band says, by the state of the link (src/shared/link-state.ts). */
    say: {
      checking: 'Vérification de la session Tixeo…',
      ready: said(
        'Prêt à créer des réunions',
        'Dans un événement, ouvrez le menu Vidéoconférence et choisissez «\u00a0Réunion Tixeo\u00a0».',
      ),
      signIn: said(
        'Connectez-vous au client web Tixeo',
        'L’extension utilise sa session, dans ce navigateur. Être connecté dans l’application Tixeo installée ne suffit pas.',
      ),
      reload: said(
        'Rechargez l’onglet Proton Calendar',
        'Il a été ouvert avant l’installation ou la mise à jour de l’extension\u00a0: «\u00a0Réunion Tixeo\u00a0» n’y apparaît qu’après un rechargement.',
      ),
      /** `failed`: accounts that could not be checked, among the `count` that do not work. */
      someOut: (count: number, failed: number, working: string) =>
        said(
          failed === 0
            ? count === 1
              ? 'Un compte à reconnecter'
              : `${count} comptes à reconnecter`
            : count === 1
              ? 'Un compte à vérifier'
              : `${count} comptes à vérifier`,
          `Les réunions sur ${working} restent disponibles.`,
        ),
      /** Followed by why the only account could not be checked. */
      problem: 'Serveur Tixeo à vérifier',
      /** Proton's page no longer looks as the extension expects (src/proton/probes.ts). */
      protonChanged: (lost: readonly Feature[]) =>
        said(
          'Proton Calendar a changé',
          `${capitalised(listFr(lost.map((feature) => FEATURES_FR[feature])))} ${lost.length > 1 ? 'risquent' : 'risque'} de ne plus fonctionner. Une mise à jour de l’extension est nécessaire\u00a0; copiez le diagnostic pour la demander.`,
        ),
    },
    /** The journal of the last operations (src/shared/activity.ts). */
    activity: {
      title: 'Dernières actions',
      justNow: 'à l’instant',
      untitled: 'Sans titre',
      label: (operation: 'create' | 'update' | 'delete', done: boolean, partial: boolean): string =>
        operation === 'create'
          ? done
            ? 'Réunion créée'
            : 'Réunion non créée'
          : operation === 'update'
            ? done
              ? 'Réunion mise à jour'
              : partial
                ? 'Mise à jour incomplète'
                : 'Réunion non mise à jour'
            : done
              ? 'Réunion supprimée'
              : partial
                ? 'Suppression partielle'
                : 'Réunion non supprimée',
    },
    goToCalendar: 'Aller à Proton Calendar',
    copyDiagnostic: 'Copier le diagnostic',
    diagnosticCopied: 'Diagnostic copié',
    diagnostic: {
      title: 'Diagnostic TixCal',
      failing: 'Vérifications de Proton Calendar en échec\u00a0:',
      since: (date: string) => `depuis ${date}`,
    },
    openCalendar: 'Ouvrir Proton Calendar',
    reloadTab: 'Recharger l’onglet',
    signInWeb: 'Se connecter au client web',
    /** The page's static texts, by their `data-i18n` key in index.html. */
    page: {
      title: 'TixCal — Tixeo pour Proton Calendar',
      recheck: 'Déjà connecté\u00a0? Vérifier la session',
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
    waiting: 'En attente de votre connexion…',
    signedIn: 'Connecté',
    signedInAs: (who: string) => `Connecté\u00a0: ${who}`,
    signIn: 'Ouvrir le client web Tixeo',
    badgeRequired: 'session requise',
    badgeActive: (count: number) => `${count} comptes actifs`,
    /** The step: while a sign-in is missing, then once everything is in place. */
    todoTitle: 'Une seule chose à faire\u00a0: connectez\u2011vous au client web Tixeo',
    todoText:
      'L’extension utilise cette session, dans ce navigateur. ' +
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
        'Un choix dans le menu Vidéoconférence\u00a0: la réunion est créée, son lien et son code PIN s’ajoutent à l’événement.',
      addServer: 'Ajouter un serveur',
      serverLabel: 'Adresse du serveur Tixeo',
      add: 'Ajouter',
      cancel: 'Annuler',
      capChoose: 'Vous choisissez «\u00a0Réunion Tixeo\u00a0»',
      capResult: 'L’événement reçoit le lien et le code PIN',
      menuHeading: 'Vidéoconférence',
      menuItem: 'Réunion Tixeo',
      location: 'Lieu',
      description: 'Description',
      sampleNote: 'Exemple\u00a0: le lien, le code PIN et l’ID seront ceux de votre réunion.',
      openCalendar: 'Ouvrir Proton Calendar',
      tipText:
        'Épinglez l’extension\u00a0: icône Extensions de la barre d’outils, puis l’épingle à côté de TixCal. ' +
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
    signInShort: 'Sign in',
    more: (server: string) => `Actions for ${server}`,
    openWebClient: 'Open the Tixeo web client',
    removeServer: 'Remove this server',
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
    permissionDenied: (server: string) => `Access to ${server} was denied: the extension cannot reach it.`,
    ends: {
      proton: { open: 'tab open', absent: 'tab closed', stale: 'tab to reload' },
      protonChanged: 'has changed',
      tixeo: 'Tixeo',
      accounts: (count: number) => `${count} Tixeo accounts`,
      checking: 'checking…',
      active: 'session active',
      allActive: 'sessions active',
      signedOut: 'signed out',
      failed: 'to check',
      toReconnect: (count: number) => `${count} to sign in again`,
      toCheck: (count: number) => `${count} to check`,
      version: (version: string) => `Tixeo ${version}`,
    },
    say: {
      checking: 'Checking the Tixeo session…',
      ready: said('Ready to create meetings', 'In an event, open the Video conferencing menu and choose “Tixeo meeting”.'),
      signIn: said(
        'Sign in to the Tixeo web client',
        'The extension uses its session, in this browser. Being signed in to the installed Tixeo app is not enough.',
      ),
      reload: said(
        'Reload the Proton Calendar tab',
        'It was opened before the extension was installed or updated: “Tixeo meeting” only shows there after a reload.',
      ),
      someOut: (count: number, failed: number, working: string) =>
        said(
          failed === 0
            ? count === 1
              ? 'One account to sign in again'
              : `${count} accounts to sign in again`
            : count === 1
              ? 'One account to check'
              : `${count} accounts to check`,
          `Meetings on ${working} still work.`,
        ),
      problem: 'Tixeo server to check',
      protonChanged: (lost: readonly Feature[]) =>
        said(
          'Proton Calendar has changed',
          `${capitalised(listEn(lost.map((feature) => FEATURES_EN[feature])))} may no longer work. The extension needs an update: copy the diagnostic to ask for it.`,
        ),
    },
    activity: {
      title: 'Recent activity',
      justNow: 'just now',
      untitled: 'Untitled',
      label: (operation: 'create' | 'update' | 'delete', done: boolean, partial: boolean) =>
        operation === 'create'
          ? done
            ? 'Meeting created'
            : 'Meeting not created'
          : operation === 'update'
            ? done
              ? 'Meeting updated'
              : partial
                ? 'Update incomplete'
                : 'Meeting not updated'
            : done
              ? 'Meeting deleted'
              : partial
                ? 'Partially deleted'
                : 'Meeting not deleted',
    },
    goToCalendar: 'Go to Proton Calendar',
    copyDiagnostic: 'Copy the diagnostic',
    diagnosticCopied: 'Diagnostic copied',
    diagnostic: {
      title: 'TixCal diagnostic',
      failing: 'Proton Calendar checks failing:',
      since: (date: string) => `since ${date}`,
    },
    openCalendar: 'Open Proton Calendar',
    reloadTab: 'Reload the tab',
    signInWeb: 'Sign in to the web client',
    page: {
      title: 'TixCal — Tixeo for Proton Calendar',
      recheck: 'Already signed in? Check the session',
      addServer: 'Add a server',
      serverLabel: 'Tixeo server address',
      add: 'Add',
      cancel: 'Cancel',
      guide: 'Guide',
    },
  },
  welcome: {
    checking: 'Checking…',
    waiting: 'Waiting for you to sign in…',
    signedIn: 'Signed in',
    signedInAs: (who: string) => `Signed in: ${who}`,
    signIn: 'Open the Tixeo web client',
    badgeRequired: 'sign-in required',
    badgeActive: (count: number) => `${count} active accounts`,
    todoTitle: 'One thing to do: sign in to the Tixeo web client',
    todoText:
      'The extension uses that session, in this browser. ' +
      'Being signed in to the Tixeo app installed on your computer is not enough.',
    doneTitle: 'Everything is ready',
    doneText: 'Create or open an event, then choose “Tixeo meeting” in the Video conferencing menu.',
    servers: (count: number) => (count > 1 ? 'Servers:' : 'Server:'),
    sampleEvent: 'Weekly product sync',
    page: {
      title: 'Welcome — TixCal',
      brandSub: 'Tixeo for Proton Calendar',
      heading: 'Your Tixeo meetings, without leaving Proton Calendar.',
      intro: 'One choice in the Video conferencing menu: the meeting is created, its link and PIN code go into the event.',
      addServer: 'Add a server',
      serverLabel: 'Tixeo server address',
      add: 'Add',
      cancel: 'Cancel',
      capChoose: 'You choose “Tixeo meeting”',
      capResult: 'The event gets the link and the PIN code',
      menuHeading: 'Video conferencing',
      menuItem: 'Tixeo meeting',
      location: 'Location',
      description: 'Description',
      sampleNote: 'Example: the link, PIN code and ID will be your meeting’s.',
      openCalendar: 'Open Proton Calendar',
      tipText:
        'Pin the extension: Extensions icon in the toolbar, then the pin next to TixCal. ' +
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
