// What the extension looks like, state by state (./scenarios.ts), compared
// with the reference captures: a change of layout, color or text shows as a
// difference to look at, then to fix or to accept (`npm run test:visual:update`).

import { expect, type Page, test } from '@playwright/test';
import { SCENARIOS, type ScenarioName, TOASTS, type ToastName } from './scenarios';

const POPUP = '/entrypoints/popup/index.html';
const WELCOME = '/entrypoints/welcome/index.html';

/** The popup once it has drawn the scenario, at the width the browser gives it. */
async function openPopup(page: Page, scenario: ScenarioName, query = ''): Promise<void> {
  await page.setViewportSize({ width: 340, height: 600 });
  await page.goto(`${POPUP}?s=${scenario}${query}`);
  await expect(page.locator('#say-title')).not.toBeEmpty();
  await page.evaluate(() => document.fonts.ready);
}

async function openWelcome(page: Page, scenario: ScenarioName, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  // The illustration shows the next working day: the same one at every run.
  await page.clock.setFixedTime(new Date('2026-12-14T09:00:00+01:00'));
  await page.goto(`${WELCOME}?s=${scenario}`);
  await expect(page.locator('.session-line[data-state="loading"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('popup', () => {
  for (const scenario of Object.keys(SCENARIOS) as ScenarioName[]) {
    test(scenario, async ({ page }) => {
      await openPopup(page, scenario);
      await expect(page.locator('main.popup')).toHaveScreenshot(`popup-${scenario}.png`);
    });
  }

  test('fits the browser’s popup with two accounts', async ({ page }) => {
    // Chrome cuts a popup at 600 px.
    for (const scenario of ['multi', 'multiin', 'multifail'] as const) {
      await openPopup(page, scenario);
      const box = await page.locator('main.popup').boundingBox();
      expect(box?.height, scenario).toBeLessThanOrEqual(600);
    }
  });

  test('journal, open', async ({ page }) => {
    for (const scenario of ['journal', 'journalwarn'] as const) {
      await openPopup(page, scenario);
      await page.locator('#activity > summary').click();
      await expect(page.locator('main.popup')).toHaveScreenshot(`popup-${scenario}-open.png`);
    }
  });

  test('fits the browser’s popup with the journal closed', async ({ page }) => {
    // Open, it goes past 600 px with two accounts: the popup scrolls to it.
    await openPopup(page, 'journalwarn');
    const box = await page.locator('main.popup').boundingBox();
    expect(box?.height).toBeLessThanOrEqual(600);
  });

  test('account menu', async ({ page }) => {
    await openPopup(page, 'multi');
    await page.locator('.more').first().click();
    await expect(page.locator('.menu').first()).toBeVisible();
    await expect(page.locator('main.popup')).toHaveScreenshot('popup-multi-menu.png');
  });

  test('server form', async ({ page }) => {
    await openPopup(page, 'ready');
    await page.locator('#server-toggle').click();
    await expect(page.locator('main.popup')).toHaveScreenshot('popup-ready-server-form.png');
  });

  test('in English', async ({ page }) => {
    await openPopup(page, 'multiin', '&lang=en-US');
    await expect(page.locator('main.popup')).toHaveScreenshot('popup-multiin-en.png');
  });

  test.describe('light theme', () => {
    test.use({ colorScheme: 'light' });
    for (const scenario of ['ready', 'out', 'multi'] as const) {
      test(scenario, async ({ page }) => {
        await openPopup(page, scenario);
        await expect(page.locator('main.popup')).toHaveScreenshot(`popup-${scenario}-light.png`);
      });
    }
  });
});

test.describe('welcome', () => {
  for (const scenario of ['out', 'ready', 'multi'] as const) {
    test(scenario, async ({ page }) => {
      await openWelcome(page, scenario, 1200);
      await expect(page).toHaveScreenshot(`welcome-${scenario}.png`, { fullPage: true });
    });
  }

  test('narrow window', async ({ page }) => {
    await openWelcome(page, 'multi', 640);
    await expect(page).toHaveScreenshot('welcome-multi-narrow.png', { fullPage: true });
  });

  test.describe('light theme', () => {
    test.use({ colorScheme: 'light' });
    test('out', async ({ page }) => {
      await openWelcome(page, 'out', 1200);
      await expect(page).toHaveScreenshot('welcome-out-light.png', { fullPage: true });
    });
  });
});

test.describe('messages over Proton', () => {
  test.use({ colorScheme: 'light', viewport: { width: 480, height: 240 } });

  // The toast lives in a closed shadow root: the page is captured, not the element.
  for (const name of Object.keys(TOASTS) as ToastName[]) {
    test(name, async ({ page }) => {
      await page.goto(`/bench/toast.html?t=${name}`);
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`toast-${name}.png`);
    });
  }

  test('in English', async ({ page }) => {
    await page.goto('/bench/toast.html?t=signin&lang=en');
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot('toast-signin-en.png');
  });
});
