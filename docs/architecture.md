# Architecture & Developer Guide

This document covers TixCal's technical design, build tooling, and testing workflow.

## Design Principles

1. **Zero intermediary backend** — Everything runs locally inside the browser extension. The only network calls go directly from the background worker to the user's configured Tixeo server over HTTPS.
2. **Respect Proton's end-to-end encryption** — Proton Calendar has no public API and encrypts events client-side. Rather than reimplementing Proton's cryptography, TixCal interacts with the event form like a user would; Proton handles encryption, persistence, and invitations when the user clicks *Save*.
3. **Strict privilege separation** — Content scripts injected into `calendar.proton.me` never see Tixeo session cookies or make direct Tixeo API calls. Every Tixeo call runs inside the background service worker, communicating over validated messages (`MeetingDraft` / `CreatedMeeting`).
4. **Calendar-agnostic core** — The Tixeo TMMS client, series reconciliation logic, and RFC 5545 recurrence engine (`src/tixeo/`, `src/calendar/`) have zero dependencies on Proton, paving the way for additional web calendar adapters.

## Authentication (Tixeo Web Session)

TixCal never asks for or stores Tixeo credentials. It reuses the user's active Tixeo web client session (`cloud.tixeo.com` or any self-hosted Tixeo 18.2+ server):

- Requests use the browser's existing session cookies together with the `X-XSRF-TOKEN` header read from the `XSRF-TOKEN` cookie (`cookies` permission).
- Password, OTP, SSO, and CAPTCHA flows remain entirely managed by the Tixeo web client.
- Expired sessions are refreshed via `/login/refresh-token` and `/login/remember-me-token` before prompting the user to sign in again.
- `cookies.onChanged` updates the toolbar badge, popup, and welcome page automatically when the user signs in or out.

Meetings are created with `sendEmail: false` so guests receive a single calendar invitation from Proton rather than duplicate e-mails.

## Repository Layout

```text
entrypoints/
  background.ts         Background service worker: message validation, routing, session watcher
  proton.content.ts     Content script on calendar.proton.me: menu entry, form sync, join buttons
  proton-bridge.ts      Nonce-authenticated main-world reader for Proton's React state (Chrome)
  popup/                Toolbar popup: connection status, accounts, meeting options, activity log
  welcome/              Onboarding guide and custom server setup
src/
  tixeo/                TMMS API client, session runner, accounts, series reconciliation, errors
  calendar/             RFC 5545 RRULE serialization/parsing, recurrence expansion, time zones
  proton/               Proton DOM selectors, editor state machine, date parser, toasts, probes
  background/           Validators, session storage, tab management, optional host grants, badge
  ui/                   Shared popup and welcome UI modules
  shared/               Message contracts, i18n catalogs (en/fr), brand SVG helpers, activity log
tests/                  Vitest unit & integration suites + sanitized Proton HTML fixtures
bench/                  Standalone UI workbench and Playwright visual regression reference captures
e2e/                    Optional live browser test harness
```

## Commands

```bash
npm run dev                 # Chrome with hot reload
npm run dev:firefox         # Firefox with hot reload
npm run build               # Production build -> dist/chrome-mv3/
npm run build:firefox       # Production build -> dist/firefox-mv2/
npm run zip                 # Chrome Web Store archive -> dist/tixcal-*-chrome.zip
npm run zip:firefox         # Firefox AMO archive + source archive -> dist/tixcal-*-firefox.zip
npm test                    # Unit & integration tests (Vitest)
npm run typecheck           # TypeScript strict check
npm run lint                # Biome linter
npx biome ci .              # Full Biome CI check (lint + formatting + imports)
npm run bench               # Local UI workbench at http://127.0.0.1:5199/bench/
npm run test:visual         # Playwright screenshot comparison against bench/captures/
npm run test:visual:update  # Refresh reference screenshots after intentional UI changes
```

## Known Constraints

- **Web only**: TixCal runs in desktop web browsers (Chrome, Chromium browsers, Firefox) and does not run inside Proton's mobile or desktop apps. Guests still receive the meeting link in their invitations.
- **Unsupported recurrence rules**: rules Tixeo's API cannot represent (e.g., 5th weekday of the month, multi-year intervals, opaque imported rules) fall back to a single meeting with an explicit warning toast.
- **Proton DOM changes**: built-in structural probes (`src/proton/probes.ts`) detect markup changes and surface a copyable diagnostic in the popup so selectors in `src/proton/editor.ts` can be updated quickly.
- **Minimum Tixeo server version**: Tixeo **18.2** or newer, checked via `/meet/services/settings/WEB/public`.
