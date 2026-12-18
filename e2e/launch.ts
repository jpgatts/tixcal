// Starts the browser of the live checks and keeps it open (Ctrl+C closes it).
// Two tabs: Proton Calendar and the Tixeo web client, to sign in to by hand.
//
//   node e2e/launch.ts

import { CDP_PORT, launch, PROTON_URL, TIXEO_URL } from './browser.ts';

const context = await launch();
const pages = context.pages();
const proton = pages[0] ?? (await context.newPage());
if (!proton.url().startsWith(PROTON_URL)) await proton.goto(PROTON_URL);
const tixeo = context.pages().find((page) => page.url().startsWith(TIXEO_URL)) ?? (await context.newPage());
if (!tixeo.url().startsWith(TIXEO_URL)) await tixeo.goto(TIXEO_URL);
await proton.bringToFront();
console.log(`Browser open, CDP on port ${CDP_PORT}. Sign in to both tabs.`);
context.on('close', () => process.exit(0));
process.on('SIGINT', () => void context.close().then(() => process.exit(0)));
process.on('SIGTERM', () => void context.close().then(() => process.exit(0)));
await new Promise(() => {});
