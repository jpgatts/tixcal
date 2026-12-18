// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  addTixeoMeeting: vi.fn(),
  dropSignIn: vi.fn(),
}));

vi.mock('@/src/shared/send', () => ({ send: mocks.send }));
vi.mock('@/src/proton/content/follow', () => ({
  addTixeoMeeting: mocks.addTixeoMeeting,
  CHOICE_TAG: 'choice',
}));
vi.mock('@/src/proton/content/sign-in', () => ({ dropSignIn: mocks.dropSignIn }));

import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { injectMenuItem, refreshAccounts, removeMenuItems } from '../../src/proton/content/menu';
import { MENU_ITEM_MARK } from '../../src/proton/probes';

const EDITOR_HTML = readFileSync(
  resolve(import.meta.dirname, '../fixtures/proton-event-editor-2026-12-10.html'),
  'utf8',
);

function renderMenu(): void {
  document.body.innerHTML = `${EDITOR_HTML}
    <div class="video-conference-dropdown-content">
      <ul><li><button type="button"><div><svg class="icon-size-4"></svg><span>Proton Meet</span></div></button></li></ul>
    </div>`;
}

beforeEach(() => {
  bindLifecycle(null);
  mocks.send.mockReset().mockResolvedValue({ ok: true, accounts: [] });
  mocks.addTixeoMeeting.mockReset();
  mocks.dropSignIn.mockReset();
});

afterEach(() => {
  bindLifecycle(null);
  document.body.innerHTML = '';
});

describe('menu lifecycle', () => {
  it('removes injected menu items on removeMenuItems()', () => {
    renderMenu();
    injectMenuItem();
    expect(document.querySelectorAll(`[${MENU_ITEM_MARK}]`)).toHaveLength(1);
    removeMenuItems();
    expect(document.querySelectorAll(`[${MENU_ITEM_MARK}]`)).toHaveLength(0);
  });

  it('ignores in-flight refreshAccounts response once invalidated', async () => {
    const controller = new AbortController();
    bindLifecycle(controller.signal);
    renderMenu();

    let resolveSend: ((v: unknown) => void) | undefined;
    mocks.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );

    const pending = refreshAccounts();
    controller.abort();
    resolveSend?.({
      ok: true,
      accounts: [{ server: 'cloud.tixeo.com', signedIn: true, profiles: [] }],
    });
    await pending;
    expect(document.querySelectorAll(`[${MENU_ITEM_MARK}]`)).toHaveLength(0);
  });
});
