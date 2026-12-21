<p align="center">
  <img src="assets/logo-tixeo-calendar.svg" width="72" height="72" alt="TixCal logo" />
</p>

<h1 align="center">TixCal</h1>

<p align="center">
  <strong>Add, update, and join Tixeo meetings directly inside Proton Calendar.</strong><br />
  Browser extension for Chrome and Firefox on desktop<br />
  <a href="https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk">Chrome Web Store</a> &middot; <a href="https://jpgatts.github.io/tixcal/">Website</a> &middot; <a href="https://jpgatts.github.io/tixcal/privacy.html">Privacy Policy</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-Available-EE861F?style=flat-square" alt="Available on Chrome Web Store" /></a>
  <img src="https://img.shields.io/badge/Firefox%20Add--ons-Pending%20Mozilla%20review-2F374B?style=flat-square" alt="Firefox Add-ons: Pending Mozilla review" />
  <img src="https://img.shields.io/badge/privacy-zero%20data%20collected-1EA85A?style=flat-square" alt="Zero data collected" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3D4863?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <img src="docs/assets/preview-welcome.png" alt="TixCal overview showing Proton Calendar integration" width="860" />
</p>

---

## Why TixCal?

If you use **Tixeo** for video meetings and **Proton Calendar** to organize your schedule, scheduling normally means switching between two apps and copying links by hand — and repeating the work every time an event moves.

**TixCal keeps everything inside Proton Calendar:**

- **One-click creation** — Adds **Tixeo meeting** to Proton Calendar's *Video conferencing* menu, alongside Proton Meet and Zoom. TixCal creates the meeting and adds its join link, PIN code (if enabled), and meeting ID into the event as a **Tixeo block**.
- **Automatic updates & deletion** — Edit the title, date, time, duration, time zone, or attendees, drag or resize the event directly in Proton Calendar's web grid, or delete the event. TixCal updates or deletes the Tixeo meeting and shows a short confirmation message, including for recurring series (*this event*, *this and following*, *all events*).
- **One-click join** — A **Join** button appears on the event card and calendar grid 5 minutes before the meeting starts.
- **Multi-account & self-hosted Tixeo 18.2+** — Reuses your active Tixeo web client sign-in in the same browser. Works with `cloud.tixeo.com` and self-hosted enterprise servers (**Tixeo 18.2+**), with per-profile defaults for PIN code, web access, phone, and SIP.
- **Private by design** — **Your browser → your Tixeo server.** TixCal has no server, zero analytics, and zero tracking. Proton Calendar continues to handle end-to-end encryption and send invitations.

### Honest Limits

- **Desktop web browsers only**: TixCal runs on `calendar.proton.me` in **Chrome and Firefox on desktop** (not in Proton's mobile or desktop apps), and requires being signed in to the **Tixeo web client** in the same browser (the installed Tixeo desktop app is not enough).
- **Unsupported repeat rules**: Repeat rules Tixeo cannot represent (such as the fifth weekday of the month, multi-year intervals, or opaque imported rules) fall back to a single meeting for that date, with a clear warning explaining that following dates will not have a Tixeo meeting.
- **Series edited separately**: If individual dates in a series were modified one by one, updating the whole series is skipped so those edits are not overwritten.
- **Already started or past meetings**: Tixeo does not allow updating or deleting a meeting once it has started. Your event still saves in Proton Calendar, and TixCal explains why the meeting stayed unchanged.

---

## At a Glance

<p align="center">
  <img src="docs/assets/preview-popup.png" alt="TixCal browser popup" width="320" />
</p>

From the toolbar popup you can check the connection between Proton Calendar and your Tixeo server at a glance, manage multiple Tixeo servers, configure default meeting access options (PIN code, web access, phone, SIP), and review recent activity.

---

## Getting Started

1. **Sign in to the Tixeo web client** (`https://cloud.tixeo.com/meet/` or your organization's Tixeo 18.2+ server) in Chrome or Firefox on desktop.
2. **Install TixCal**:
   - **Chrome**: [Add to Chrome from the Chrome Web Store](https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk)
   - **Firefox**: Firefox Add-ons (AMO) — *Pending Mozilla review* (or load locally from source below)
3. **Open Proton Calendar**, create or open an event, open **Video conferencing**, and choose **Tixeo meeting**. Save as usual: Proton encrypts the event and sends invitations.

<details>
<summary><strong>Install locally from source (Chrome / Firefox)</strong></summary>

Requires **Node.js 22+** (see `.nvmrc`).

```bash
npm install
npm run build          # Chrome (MV3) -> dist/chrome-mv3/
npm run build:firefox  # Firefox (MV2) -> dist/firefox-mv2/
```

- **Chrome**: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/chrome-mv3`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist/firefox-mv2/manifest.json`.

</details>

---

## Roadmap

- **Proton Calendar (Available now)** — Full creation, edit and drag-and-drop updates, recurring series handling, deletion, and 5-minute Join buttons on `calendar.proton.me` (Chrome and Firefox on desktop; English and French UI). Published on the Chrome Web Store; Firefox Add-ons listing pending Mozilla review.
- **Google Calendar (Planned, not built yet)** — Next web calendar planned on the same direct browser-to-Tixeo architecture. No release date yet.

---

## Privacy & Independence

TixCal collects **no data** and **has no server**. Event fields travel directly over HTTPS from your browser to the Tixeo server you configured (`Your browser → your Tixeo server`). See the full [Privacy Policy](docs/privacy.md).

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
