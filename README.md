<p align="center">
  <img src="assets/logo-tixeo-calendar.svg" width="72" height="72" alt="TixCal logo" />
</p>

<h1 align="center">TixCal</h1>

<p align="center">
  <strong>Schedule, sync, and join Tixeo meetings directly from your web calendar.</strong><br />
  Browser extension for Chrome and Firefox &middot; Currently supporting Proton Calendar<br />
  <a href="https://jpgatts.github.io/tixcal/">Website</a> &middot; <a href="https://jpgatts.github.io/tixcal/privacy.html">Privacy Policy</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/browsers-Chrome%20%7C%20Firefox-2F374B?style=flat-square" alt="Chrome and Firefox" />
  <img src="https://img.shields.io/badge/calendar-Proton%20Calendar-EE861F?style=flat-square" alt="Proton Calendar" />
  <img src="https://img.shields.io/badge/privacy-zero%20data%20collected-1EA85A?style=flat-square" alt="Zero data collected" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3D4863?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <img src="docs/assets/preview-welcome.png" alt="TixCal overview showing Proton Calendar integration" width="860" />
</p>

---

## Why TixCal?

If you use **Tixeo** for secure video conferencing and **Proton Calendar** to organize your schedule, creating meetings normally means switching back and forth between two apps and copying links by hand — and repeating the process every time an event moves.

**TixCal bridges the gap right inside your browser:**

- **One-click scheduling** — Adds **Tixeo meeting** directly to Proton Calendar's *Video conferencing* menu, alongside Proton Meet and Zoom. The join link, PIN code, and meeting ID are filled in automatically.
- **Automatic sync** — Change the title, time, duration, time zone, or attendees — or delete the event — and TixCal updates or cancels the Tixeo meeting accordingly, including recurring series (*this event*, *this and following*, *all events*).
- **One-click join** — A **Join** button appears on the event card and calendar grid 5 minutes before a meeting starts.
- **No password to share, no backend server** — Uses your existing Tixeo web client session directly in your browser. Works with `cloud.tixeo.com` and self-hosted enterprise servers (**Tixeo 18.2+**), with multi-account, profile, and meeting-access controls.
- **Private by design** — Zero analytics, zero tracking, zero intermediary servers. Your calendar's end-to-end encryption remains handled entirely by Proton.

---

## At a Glance

<p align="center">
  <img src="docs/assets/preview-popup.png" alt="TixCal browser popup" width="320" />
</p>

From the toolbar popup you can check the connection between your calendar and Tixeo at a glance, manage multiple Tixeo servers, configure default meeting access options (PIN code, web, phone, SIP), and review recent sync activity.

---

## Getting Started

1. **Sign in** to your Tixeo web client (`https://cloud.tixeo.com/meet/` or your organization's Tixeo server) in the same browser.
2. **Install TixCal** in Chrome or Firefox *(store listings coming soon — see local installation below)*.
3. **Open Proton Calendar**, create or edit an event, open **Video conferencing**, and choose **Tixeo meeting**. Save as usual: Proton encrypts the event and sends invitations.

<details>
<summary><strong>Install locally from source (Chrome / Firefox)</strong></summary>

Requires **Node.js 22+** (see `.nvmrc`).

```bash
npm install
npm run build          # Chrome (MV3) -> dist/chrome-mv3/
npm run build:firefox  # Firefox (MV2) -> dist/firefox-mv2/
```

- **Chrome / Chromium**: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/chrome-mv3`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist/firefox-mv2/manifest.json`.

</details>

---

## Roadmap

- **Now** — Full Proton Calendar support on Chrome (end-to-end verified) and Firefox (live verification in progress), bilingual UI (English and French).
- **Next** — Store publication (Chrome Web Store and Firefox Add-ons).
- **Future** — Modular calendar adapters to bring the same local, zero-server workflow to additional web calendars (such as Google Calendar Web, Infomaniak kSuite, and Nextcloud Calendar).

---

## Privacy & Independence

TixCal collects **no data** and has **no servers of its own**. Event details are sent only to the Tixeo server you configured. See the full [Privacy Policy](docs/privacy.md).

*TixCal is an independent open-source project licensed under the [MIT License](LICENSE). It is not affiliated with, sponsored by, or endorsed by Tixeo or Proton AG. Tixeo is a trademark of Tixeo; Proton and Proton Calendar are trademarks of Proton AG.*

---

## Development

```bash
npm install
npm run dev            # Run in Chrome with hot reload
npm test               # Unit and integration tests (Vitest)
npm run typecheck      # TypeScript check
npm run lint           # Biome linter
```

For technical details on architecture, browser permissions, session authentication, and visual regression testing, see [docs/architecture.md](docs/architecture.md).
