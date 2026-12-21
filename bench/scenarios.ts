// The states the bench can show: what the stand-in background (./stub.ts)
// answers with, and the messages ./toast.ts can raise. Typed with the
// extension's own messages, so a change there shows here at type-check.

import type { ProbeId } from '../src/proton/probes';
import type { ActivityEntry } from '../src/shared/activity';
import { backgroundFr } from '../src/shared/i18n/background';
import type { AccountStatus, CalendarTab, ProfileSummary } from '../src/shared/messages';
import type { AccessKey } from '../src/tixeo/profile-options';
import { MIN_VERSION } from '../src/tixeo/version';

export interface Scenario {
  /** In a few words, for the index page. */
  readonly about: string;
  /** Null: the first check never answers, the popup stays on « Vérification… ». */
  readonly accounts: readonly AccountStatus[] | null;
  readonly tab: CalendarTab;
  /** The journal of the last operations, latest first; empty when absent. */
  readonly activity?: readonly BenchEntry[];
  /** The probes of Proton's page failing (src/proton/probes.ts); none when absent. */
  readonly protonFailing?: readonly ProbeId[];
}

/** A journal entry, its time counted back from the bench's now. */
export type BenchEntry = Omit<ActivityEntry, 'at'> & { readonly minutesAgo: number };

const KEYS: readonly AccessKey[] = ['pinCode', 'web', 'pstn', 'sip', 'waitingRoomAutoApprove'];

function profile(
  id: string,
  name: string,
  isDefault: boolean,
  allowed: readonly AccessKey[],
  selected: readonly AccessKey[],
): ProfileSummary {
  return { id, name, isDefault, options: KEYS.map((key) => ({ key, available: allowed.includes(key) })), selected };
}

// Observed capabilities on two test servers: cloud allows PIN, web,
// phone and SIP; test allows PIN and web. The second profile of test is made up.
const cloudIn: AccountStatus = {
  signedIn: true,
  server: 'cloud.tixeo.com',
  version: '18.2.1',
  username: 'camille.morel@exemple.fr',
  fullName: 'Camille Morel',
  profiles: [profile('p1', 'Default', true, ['pinCode', 'web', 'pstn', 'sip'], ['pinCode', 'web', 'pstn', 'sip'])],
};
const cloudOut: AccountStatus = { signedIn: false, server: 'cloud.tixeo.com', version: '18.2.1' };
const testIn: AccountStatus = {
  signedIn: true,
  server: 'test.tixeo.com',
  version: '18.2.2',
  username: 'camille@test.exemple.fr',
  fullName: 'Camille Morel',
  profiles: [
    profile('t1', 'Default', true, ['pinCode', 'web'], ['web']),
    profile('t2', 'Direction', false, ['pinCode', 'web', 'pstn'], ['pinCode', 'web']),
  ],
};
const testOut: AccountStatus = { signedIn: false, server: 'test.tixeo.com', version: '18.2.2' };
const unreachable: AccountStatus = {
  ...cloudOut,
  error: backgroundFr.service.network,
};
const tooOld: AccountStatus = {
  signedIn: false,
  server: 'tixeo.exemple.org',
  version: '18.1.2',
  error: backgroundFr.service.tooOld('tixeo.exemple.org', '18.1.2', MIN_VERSION),
};

const journal: readonly BenchEntry[] = [
  { minutesAgo: 3, operation: 'update', outcome: 'done', server: 'cloud.tixeo.com', subject: 'Point équipe produit' },
  { minutesAgo: 5, operation: 'create', outcome: 'done', server: 'cloud.tixeo.com', subject: 'Point équipe' },
  {
    minutesAgo: 95,
    operation: 'delete',
    outcome: 'skipped',
    server: 'cloud.tixeo.com',
    subject: 'Revue mensuelle',
    message: backgroundFr.eventDeleted.started,
  },
  { minutesAgo: 26 * 60, operation: 'create', outcome: 'done', server: 'cloud.tixeo.com', subject: 'Atelier sécurité' },
];

const journalWarn: readonly BenchEntry[] = [
  {
    minutesAgo: 0,
    operation: 'update',
    outcome: 'signed-out',
    server: 'test.tixeo.com',
    subject: 'Comité de direction',
    message: backgroundFr.service.signedOut,
  },
  ...journal,
];

export const SCENARIOS = {
  ready: { about: 'Un compte connecté, Proton ouvert', accounts: [cloudIn], tab: 'open' },
  absent: { about: 'Un compte connecté, Proton fermé', accounts: [cloudIn], tab: 'absent' },
  out: { about: 'Un compte, non connecté', accounts: [cloudOut], tab: 'open' },
  stale: { about: 'Onglet Proton à recharger', accounts: [cloudIn], tab: 'stale' },
  problem: { about: 'Serveur injoignable', accounts: [unreachable], tab: 'absent' },
  checking: { about: 'Première vérification en cours', accounts: null, tab: 'open' },
  multi: { about: 'Deux comptes, un à reconnecter', accounts: [cloudIn, testOut], tab: 'open' },
  multiin: { about: 'Deux comptes connectés, deux profils', accounts: [cloudIn, testIn], tab: 'open' },
  multiout: { about: 'Deux comptes, aucun connecté', accounts: [cloudOut, testOut], tab: 'open' },
  multifail: { about: 'Deux comptes, un serveur trop ancien', accounts: [cloudIn, tooOld], tab: 'open' },
  journal: { about: 'Dernières actions, toutes passées', accounts: [cloudIn], tab: 'open', activity: journal },
  proton: {
    about: 'Proton a changé : ajout et suivi touchés',
    accounts: [cloudIn],
    tab: 'open',
    protonFailing: ['menu', 'save'],
  },
  journalwarn: {
    about: 'Deux comptes, dernière action non faite',
    accounts: [cloudIn, testOut],
    tab: 'open',
    activity: journalWarn,
  },
} as const satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof SCENARIOS;

/** The messages shown over Proton, by what they are about (./toast.ts). */
export const TOASTS = {
  creating: 'Création en cours',
  added: 'Réunion créée, avec « Supprimer la réunion »',
  addedOnce: 'Créée pour une seule date',
  signin: 'Connexion à Tixeo requise',
  waiting: 'En attente de la connexion',
  notwhole: 'Mise à jour non appliquée à une série',
  failed: 'Échec de mise à jour, avec sa raison',
  deleted: 'Réunion supprimée avec l’événement',
  orphan: 'Réunion créée, événement fermé',
  notcreated: 'Événement déjà terminé',
} as const;

export type ToastName = keyof typeof TOASTS;
