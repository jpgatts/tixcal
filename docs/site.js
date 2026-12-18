/*
 * Minimal vanilla JavaScript for TixCal's static showcase site.
 * Handles:
 *   1. Light / dark theme toggle (follows OS preference by default, persists in sessionStorage only).
 *   2. Interactive capability inspector on the landing page.
 *   3. Chrome / Firefox quick-install command switcher.
 * All core content remains readable and functional if JavaScript is disabled.
 */

(() => {
  const root = document.documentElement;
  const THEME_KEY = 'tixcal-site-theme';

  function systemPrefersDark() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function currentTheme() {
    const explicit = root.getAttribute('data-theme');
    if (explicit === 'dark' || explicit === 'light') return explicit;
    return systemPrefersDark() ? 'dark' : 'light';
  }

  function syncThemeButton(btn) {
    if (!btn) return;
    const isDark = currentTheme() === 'dark';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.title = isDark ? 'Switch to light theme' : 'Switch to dark theme';
  }

  // Restore session choice (shared between index.html and privacy.html, no cookies).
  try {
    const saved = sessionStorage.getItem(THEME_KEY);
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
        sessionStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage errors.
      }
      syncThemeButton(themeBtn);
    });
  }

  // Interactive 5-benefit capability inspector (landing page only).
  const CAPABILITIES = {
    schedule: {
      badge: '01 · Scheduling',
      title: 'Native inside your event editor',
      desc: 'Pick “Tixeo meeting” once and TixCal creates the room immediately, inserting the join link, PIN code, and meeting ID before Proton encrypts and sends invitations.',
      rows: [
        ['Video conferencing', 'Tixeo meeting ✓', 'highlight'],
        ['PIN code', '482913', ''],
        ['Invitations', 'Sent by Proton Calendar', 'ok'],
      ],
    },
    sync: {
      badge: '02 · Automatic sync',
      title: 'Edits & recurrences stay aligned',
      desc: 'Move an event to another hour, update attendees, or cancel one occurrence of a weekly series — TixCal mirrors the exact scope on your Tixeo server.',
      rows: [
        ['Single occurrence', 'Updated on Tixeo', 'ok'],
        ['This & following', 'Series split synced', 'highlight'],
        ['Event deleted', 'Tixeo meeting cancelled', ''],
      ],
    },
    join: {
      badge: '03 · One-click join',
      title: 'Right where you look before a call',
      desc: 'Five minutes before start time, a crisp Join button appears directly on your event card and calendar grid cell so you never dig through descriptions.',
      rows: [
        ['Weekly product sync', 'Starts in 5 min', 'highlight'],
        ['Calendar grid & card', 'Join button active', 'ok'],
        ['Action', 'Opens Tixeo directly', ''],
      ],
    },
    session: {
      badge: '04 · Local architecture',
      title: 'No credentials, no intermediary server',
      desc: 'TixCal uses your browser’s existing Tixeo web session directly over HTTPS. There is no TixCal backend, no cloud relay, and no password form.',
      rows: [
        ['Route', 'Browser → Your Tixeo server', 'ok'],
        ['Passwords stored', 'None', ''],
        ['Analytics / trackers', 'Zero', 'ok'],
      ],
    },
    enterprise: {
      badge: '05 · Multi-server & 18.2+',
      title: 'Cloud and self-hosted ready',
      desc: 'Connect cloud.tixeo.com alongside your organization’s self-hosted Tixeo 18.2+ server, with per-profile defaults for PIN, web, phone (PSTN), and SIP access.',
      rows: [
        ['Default server', 'cloud.tixeo.com · 18.2+', 'ok'],
        ['Enterprise server', 'meet.organization.example', 'highlight'],
        ['Access defaults', 'PIN · Web · Phone · SIP', ''],
      ],
    },
  };

  const featButtons = document.querySelectorAll('.feature-row[data-feat]');
  const insBadge = document.getElementById('ins-badge');
  const insTitle = document.getElementById('ins-title');
  const insDesc = document.getElementById('ins-desc');
  const insMock = document.getElementById('ins-mock');

  if (featButtons.length > 0 && insBadge && insTitle && insDesc && insMock) {
    featButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-feat');
        const item = key ? CAPABILITIES[key] : null;
        if (!item) return;

        featButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });

        insBadge.textContent = item.badge;
        insTitle.textContent = item.title;
        insDesc.textContent = item.desc;

        insMock.replaceChildren();
        for (const [label, value, cls] of item.rows) {
          const row = document.createElement('div');
          row.className = cls ? `mock-pill ${cls}` : 'mock-pill';
          const left = document.createElement('span');
          left.textContent = label;
          const right = document.createElement('strong');
          right.textContent = value;
          row.append(left, right);
          insMock.append(row);
        }
      });
    });
  }

  // Chrome / Firefox quick-install switcher.
  const browserTabs = document.querySelectorAll('.browser-tab[data-browser]');
  const browserCmd = document.getElementById('browser-cmd');
  const COMMANDS = {
    chrome: 'npm install && npm run build  →  Load dist/chrome-mv3 in chrome://extensions',
    firefox: 'npm install && npm run build:firefox  →  Load dist/firefox-mv2/manifest.json in about:debugging',
  };

  if (browserTabs.length > 0 && browserCmd) {
    browserTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const key = tab.getAttribute('data-browser');
        if (!key || !COMMANDS[key]) return;
        browserTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        browserCmd.textContent = COMMANDS[key];
      });
    });
  }
})();
