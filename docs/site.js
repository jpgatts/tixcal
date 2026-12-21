/*
 * Minimal vanilla JavaScript for TixCal's static showcase site and Privacy Policy.
 * Handles:
 *   1. Light / dark theme toggle (follows prefers-color-scheme by default, persists in localStorage).
 *   2. Interactive Proton Calendar event form preview (empty start -> auto-fill -> Replay + provider comparison).
 * All core content remains readable and functional if JavaScript is disabled.
 */

(() => {
  const root = document.documentElement;
  const THEME_KEY = 'tixcal-site-theme';
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function systemPrefersDark() {
    return Boolean(darkQuery && darkQuery.matches);
  }

  function currentTheme() {
    const explicit = root.getAttribute('data-theme');
    if (explicit === 'dark' || explicit === 'light') return explicit;
    return systemPrefersDark() ? 'dark' : 'light';
  }

  function syncThemeButton(btn) {
    if (!btn) return;
    const isDark = currentTheme() === 'dark';
    const nextAction = isDark ? 'Switch to light theme' : 'Switch to dark theme';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', nextAction);
    btn.title = nextAction;
    const label = btn.querySelector('.theme-btn-label');
    if (label) label.textContent = isDark ? 'Light' : 'Dark';
  }

  // Restore persisted theme choice (shared between index.html and privacy.html, no cookies).
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') {
      root.setAttribute('data-theme', saved);
    }
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }

  const themeBtn = document.getElementById('theme-toggle');
  syncThemeButton(themeBtn);

  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = currentTheme() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage errors.
      }
      syncThemeButton(themeBtn);
    });
  }

  if (darkQuery && typeof darkQuery.addEventListener === 'function') {
    darkQuery.addEventListener('change', () => {
      if (!root.hasAttribute('data-theme')) {
        syncThemeButton(themeBtn);
      }
    });
  }

  // Interactive Proton Calendar event form preview (landing page only).
  const demoLoc = document.getElementById('demo-loc');
  const demoDesc = document.getElementById('demo-desc');
  const demoConfLink = document.getElementById('demo-conf-link');
  const demoToast = document.getElementById('demo-toast');
  const demoToastBadge = document.getElementById('demo-toast-badge');
  const demoToastTitle = document.getElementById('demo-toast-title');
  const demoToastSub = document.getElementById('demo-toast-sub');
  const demoReplay = document.getElementById('demo-replay');
  const provButtons = Array.from(document.querySelectorAll('.pcal-opt[data-prov]'));

  if (
    !demoLoc ||
    !demoDesc ||
    !demoConfLink ||
    !demoToast ||
    !demoToastBadge ||
    !demoToastTitle ||
    !demoToastSub ||
    provButtons.length === 0
  ) {
    return;
  }

  const TIXEO_URL = 'https://cloud.tixeo.com/meet/meeting/join?umi=a4f9c28e91b34d70…';
  // Exact verbatim EN Tixeo block format from src/proton/meeting-text.ts.
  const TIXEO_BLOCK =
    '———— Tixeo meeting ————\n' +
    'Join the meeting : https://cloud.tixeo.com/meet/meeting/join?umi=a4f9c28e…\n' +
    'PIN code : 482913\n' +
    'Meeting ID : 916204771\n' +
    '————————————————';

  let replayTimer = 0;

  function setPressed(activeProvider) {
    for (const btn of provButtons) {
      const pressed = btn.getAttribute('data-prov') === activeProvider;
      btn.setAttribute('aria-pressed', String(pressed));
    }
  }

  function renderEmpty() {
    setPressed(null);
    demoLoc.classList.add('neutral');
    demoDesc.classList.add('neutral');
    demoLoc.textContent = 'Add location';
    demoDesc.textContent = 'Add description';
    demoConfLink.textContent = 'Add video conferencing';
    demoToast.classList.add('is-idle');
    demoToast.classList.remove('is-warning');
    demoToastBadge.textContent = '·';
    demoToastTitle.textContent = 'Empty Proton Calendar event';
    demoToastSub.textContent = 'Pick “Tixeo meeting” above to see TixCal fill the event.';
  }

  function renderTixeo() {
    setPressed('tixeo');
    demoLoc.classList.remove('neutral');
    demoDesc.classList.remove('neutral');
    demoLoc.textContent = TIXEO_URL;
    demoDesc.textContent = TIXEO_BLOCK;
    demoConfLink.textContent = 'Tixeo meeting added';
    demoToast.classList.remove('is-idle', 'is-warning');
    demoToastBadge.textContent = '✓';
    // Exact verbatim EN strings from src/shared/i18n/proton.ts (protonEn.page.addedRecurring).
    demoToastTitle.textContent = 'Tixeo series created';
    demoToastSub.textContent = 'Its link is added to the event. Save the event to send the invitations.';
  }

  function renderNativeProvider(provider) {
    const label = provider === 'proton' ? 'Proton Meet' : 'Zoom';
    setPressed(provider);
    demoLoc.classList.add('neutral');
    demoDesc.classList.add('neutral');
    demoLoc.textContent = 'Add location';
    demoDesc.textContent = 'Add description';
    demoConfLink.textContent = `Add ${label} video conferencing`;
    demoToast.classList.add('is-idle');
    demoToast.classList.remove('is-warning');
    demoToastBadge.textContent = '·';
    demoToastTitle.textContent = `${label} selected`;
    demoToastSub.textContent = 'Proton Calendar handles this provider natively. Pick “Tixeo meeting” to see TixCal.';
  }

  function scheduleFill(delayMs) {
    if (replayTimer) {
      window.clearTimeout(replayTimer);
      replayTimer = 0;
    }
    if (reducedMotionQuery && reducedMotionQuery.matches) {
      renderTixeo();
      return;
    }
    replayTimer = window.setTimeout(() => {
      replayTimer = 0;
      renderTixeo();
    }, delayMs);
  }

  for (const btn of provButtons) {
    btn.addEventListener('click', () => {
      if (replayTimer) {
        window.clearTimeout(replayTimer);
        replayTimer = 0;
      }
      const prov = btn.getAttribute('data-prov');
      if (prov === 'tixeo') {
        renderTixeo();
      } else if (prov === 'proton' || prov === 'zoom') {
        renderNativeProvider(prov);
      }
    });
  }

  if (demoReplay) {
    demoReplay.addEventListener('click', () => {
      renderEmpty();
      scheduleFill(550);
    });
  }

  // Start on an empty event, then animate the one-click fill.
  renderEmpty();
  scheduleFill(700);
})();
