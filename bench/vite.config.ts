// The bench: the extension's pages served from their sources by Vite, with a
// stand-in for the browser API (./stub.ts) put before each page's own script.
// No extension to load, no Tixeo server: `npm run bench`, then pick a state.

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root,
  // The `@/…` imports WXT resolves from the project's root.
  resolve: { alias: { '@': root.replace(/\/$/, '') } },
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
  plugins: [
    {
      name: 'tixcal-bench-stub',
      transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'module', src: '/bench/stub.ts' }, injectTo: 'head-prepend' }],
    },
  ],
});
