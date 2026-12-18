// Visual non-regression: the bench's pages (bench/), captured in the installed
// Chrome and compared with the reference captures in bench/captures/.
//
//   npm run test:visual          compare
//   npm run test:visual:update   accept what is rendered now as the reference
//
// The references are those of one machine's Chrome and fonts: made on macOS,
// they are not expected to match pixel for pixel elsewhere.

import { defineConfig } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: 'bench',
  testMatch: '*.visual.ts',
  snapshotPathTemplate: 'bench/captures/{arg}{ext}',
  outputDir: 'bench/.results',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // The Chrome already installed: nothing to download.
    channel: 'chrome',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // Dark unless a test asks for light: both themes are captured.
    colorScheme: 'dark',
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002 } },
  webServer: {
    command: 'npm run bench',
    url: `http://127.0.0.1:${PORT}/bench/`,
    reuseExistingServer: true,
  },
});
