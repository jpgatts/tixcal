// A stand-in for the browser's extension API and for the background, so the
// extension's pages run in an ordinary tab. Injected before each page's own
// script (./vite.config.ts): `wxt/browser` then finds `globalThis.browser`.
//
//   ?s=<scenario>   what the background answers with (./scenarios.ts)
//   ?lang=en-US     the browser's language, French when absent

import type { Request } from '../src/shared/messages';
import { SCENARIOS, type Scenario, type ScenarioName } from './scenarios';

const query = new URLSearchParams(location.search);
const lang = query.get('lang') ?? 'fr-FR';
Object.defineProperty(navigator, 'language', { get: () => lang });

const name = query.get('s') ?? 'ready';
const scenario: Scenario = SCENARIOS[name in SCENARIOS ? (name as ScenarioName) : 'ready'];
const never = new Promise<never>(() => {});

/** What entrypoints/background.ts would answer, for the scenario. */
async function answer(request: Request): Promise<unknown> {
  switch (request.type) {
    case 'lastAccounts':
      return { ok: true, accounts: scenario.accounts };
    case 'accounts':
      return scenario.accounts === null ? never : { ok: true, accounts: scenario.accounts };
    case 'addServer':
    case 'removeServer':
      return { ok: true, accounts: scenario.accounts ?? [] };
    case 'calendarTab':
      return { ok: true, tab: scenario.tab };
    case 'serverRefused':
      return { ok: true, refused: null };
    case 'activity':
      return {
        ok: true,
        entries: (scenario.activity ?? []).map(({ minutesAgo, ...entry }) => ({ ...entry, at: Date.now() - minutesAgo * 60_000 })),
      };
    case 'protonHealth':
      return {
        ok: true,
        failing: (scenario.protonFailing ?? []).map((id) => ({ id, since: new Date(Date.now() - 3_600_000).toISOString() })),
      };
    default:
      return { ok: true };
  }
}

const listeners = { addListener(): void {}, removeListener(): void {} };

Object.assign(globalThis, {
  browser: {
    runtime: {
      id: 'bench',
      getURL: (path: string) => path,
      getManifest: () => ({ version: 'bench' }),
      sendMessage: answer,
      onMessage: listeners,
    },
    tabs: { create: async () => ({}), onUpdated: listeners, onRemoved: listeners },
    permissions: { request: async () => true },
  },
});
