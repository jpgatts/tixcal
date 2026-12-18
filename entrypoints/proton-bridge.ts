import { BRIDGE_INIT_KEY, installBridge } from '@/src/proton/react-model';

// Runs in calendar.proton.me's own JavaScript world (injected via
// `browser.scripting.executeScript({ world: 'MAIN' })`, Chrome MV3 only), where
// Proton's React state is visible. Registers `installBridge` in a one-shot slot
// that the background immediately invokes and deletes with the per-injection
// random nonce — never exposing `proton-bridge.js` via `web_accessible_resources`
// or writing the nonce into the DOM.
export default defineUnlistedScript(() => {
  (globalThis as Record<symbol, unknown>)[BRIDGE_INIT_KEY] = installBridge;
});
