// The browser of the live checks: Playwright's own Chromium (branded Chrome no
// longer accepts --load-extension), a persistent profile kept OUTSIDE the repo
// (it holds the user's Proton and Tixeo session cookies), the built extension
// (dist/chrome-mv3) loaded unpacked.
//
// `node e2e/launch.ts` starts it and keeps it open with a debugging port, so
// that `node e2e/live.ts` (or any script) can attach to it over CDP; live.ts
// launches it itself when nothing listens on the port.

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { type BrowserContext, chromium } from '@playwright/test';

export const ROOT = resolve(import.meta.dirname, '..');
export const EXTENSION = resolve(ROOT, 'dist/chrome-mv3');
/** Outside the repo on purpose: session cookies. Override with TIXCAL_E2E_PROFILE. */
export const PROFILE = process.env.TIXCAL_E2E_PROFILE ?? resolve(homedir(), '.tixcal-e2e/profile');
/** Screenshots, DOM snippets, logs. Override with TIXCAL_E2E_OUT. */
export const OUT = process.env.TIXCAL_E2E_OUT ?? resolve(homedir(), '.tixcal-e2e/out');
export const CDP_PORT = Number(process.env.TIXCAL_E2E_PORT ?? 9339);

export const PROTON_URL = 'https://calendar.proton.me/';
export const TIXEO_URL = 'https://cloud.tixeo.com/meet/';

export async function launch(): Promise<BrowserContext> {
  if (!existsSync(resolve(EXTENSION, 'manifest.json'))) {
    throw new Error(`Extension not built: run \`npm run build\` first (${EXTENSION})`);
  }
  return chromium.launchPersistentContext(PROFILE, {
    headless: false,
    viewport: null,
    args: [
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
      `--remote-debugging-port=${CDP_PORT}`,
      '--window-size=1500,1000',
    ],
  });
}

/** The context of a browser already started by launch.ts, or null. */
export async function attach(): Promise<{ context: BrowserContext; close: () => Promise<void> } | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
    if (!response.ok) return null;
  } catch {
    return null;
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  const context = browser.contexts()[0];
  if (context === undefined) throw new Error('No context in the attached browser');
  // Disconnects without closing the user's window.
  return { context, close: async () => browser.close() };
}

/** Attached to a running browser, else a new one (closed by `close`). */
export async function open(): Promise<{ context: BrowserContext; close: () => Promise<void>; attached: boolean }> {
  const attached = await attach();
  if (attached !== null) return { ...attached, attached: true };
  const context = await launch();
  return { context, close: async () => context.close(), attached: false };
}
