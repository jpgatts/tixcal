<p align="center">
  <img src="assets/logo-tixeo-calendar.svg" width="72" height="72" alt="TixCal logo" />
</p>

<h1 align="center">TixCal</h1>

<p align="center">
  <strong>Add a Tixeo meeting to any Proton Calendar event, in one click.</strong><br />
  Free, MIT open-source browser extension for Chrome and Firefox on desktop.<br />
  <a href="https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk">Add to Chrome</a> &middot; <a href="https://addons.mozilla.org/addon/tixcal/">Add to Firefox</a> &middot; <a href="https://jpgatts.github.io/tixcal/">Website</a> &middot; <a href="https://jpgatts.github.io/tixcal/privacy.html">Privacy Policy</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-Available-EE861F?style=flat-square" alt="Available on Chrome Web Store" /></a>
  <a href="https://addons.mozilla.org/addon/tixcal/"><img src="https://img.shields.io/badge/Firefox%20Add--ons-Available-EE861F?style=flat-square" alt="Available on Firefox Add-ons" /></a>
  <img src="https://img.shields.io/badge/privacy-zero%20data%20collected-1EA85A?style=flat-square" alt="Zero data collected" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3D4863?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/preview-proton-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/preview-proton-light.png" />
    <img src="docs/assets/preview-proton-light.png" alt="Proton Calendar event form showing Tixeo meeting in the Video conferencing menu, the Tixeo block written into Location and Description, and the confirmation toast" width="580" />
  </picture>
</p>

<p align="center">
  <sub>Choose <strong>Tixeo meeting</strong> inside Proton Calendar’s <em>Video conferencing</em> menu. TixCal creates the meeting, adds its join link to Location and the <strong>Tixeo block</strong> (link, PIN code if enabled, meeting ID) to Description, and keeps it updated when the event moves.</sub>
</p>

---

## Stop switching tabs to schedule a Tixeo call

- **Without TixCal:** Open Tixeo, create the meeting, copy the link and PIN code back into Proton Calendar, then reopen Tixeo every time the event moves or gets deleted.
- **With TixCal:** Pick **Tixeo meeting** once inside Proton Calendar. Link, PIN code, and meeting ID fill in immediately, every edit or deletion stays in sync with a short confirmation message, and a **Join** button appears on the event card and calendar grid 5 minutes before start time.

---

## Sync & Honest Limits

When you edit, drag, resize, or delete an event on `calendar.proton.me`, TixCal updates or deletes the linked Tixeo meeting for you. When Tixeo cannot mirror a change, TixCal tells you why and what to do next.

| Situation | Behavior | Status |
|---|---|---|
| **Edits & drag-and-drop** | Title, date, time, duration, time zone, attendees, plus dragging or resizing an event directly in Proton Calendar’s web grid. | **Synced** |
| **Recurring series** | Follows Proton’s choice (*this event*, *this and following*, or *all events*) whenever Tixeo supports the repeat rule. | **Synced** |
| **Unsupported repeat rules** | Rules Tixeo cannot represent (such as the fifth weekday of the month, multi-year intervals, or opaque imported rules) create one meeting for that date and warn you clearly. | **Single meeting + warning** |
| **Series edited separately** | If individual dates in a series were modified one by one, updating the whole series is skipped so those edits are not overwritten. | **Kept safe + notice** |
| **Already started or past** | Tixeo does not allow updating or deleting a meeting once it has started. Your Proton event still saves, and TixCal explains what happened. | **Proton only + notice** |
| **Five minutes before start** | A direct **Join** button appears on the event card and calendar grid. | **One-click join** |

> **Requirements:** Runs on `calendar.proton.me` in **Chrome and Firefox on desktop** (not in Proton’s mobile or desktop apps), while signed in to the **Tixeo web client** (`cloud.tixeo.com` or self-hosted **Tixeo 18.2+**) in the same browser. Being signed in to the installed Tixeo desktop app is not enough.

---

## Zero Tracking. No TixCal Server.

```text
Your browser ────────────────────▶ Your Tixeo server
```

**TixCal has no server.** Event fields read from Proton Calendar travel directly over HTTPS from your browser to the Tixeo server you configured. Proton Calendar continues to handle end-to-end encryption and send invitations as usual.

- **What TixCal uses:** only the event you open, edit, or drag; your existing Tixeo web client sign-in in the same browser; local browser storage on your device for your server list and default meeting access options.
- **What TixCal never does:** never asks for or stores your Tixeo or Proton password; never sends data to analytics, trackers, or any intermediary server; never alters Proton Calendar’s encryption or invitation e-mails.

See the full [Privacy Policy](docs/privacy.md) (also published at [jpgatts.github.io/tixcal/privacy.html](https://jpgatts.github.io/tixcal/privacy.html)).

---

## Multi-Server & Meeting Defaults

Most days you never need to open the toolbar popup. When you do, it lets you check connection status at a glance, manage `cloud.tixeo.com` alongside self-hosted **Tixeo 18.2+** servers (host permissions are requested only when you add a server and revoked when you remove it), choose per-profile defaults (PIN code, web access, phone, SIP), and review recent local activity.

<p align="center">
  <img src="docs/assets/preview-popup.png" alt="TixCal browser toolbar popup showing connected status between Proton Calendar and cloud.tixeo.com along with meeting access defaults" width="300" />
</p>

---

## Getting Started

1. **Sign in to the Tixeo web client** (`https://cloud.tixeo.com/meet/` or your organization’s Tixeo 18.2+ server) in Chrome or Firefox on desktop.
2. **Install TixCal:**
   - **Chrome:** [Add to Chrome from the Chrome Web Store](https://chromewebstore.google.com/detail/tixcal-%E2%80%94-tixeo-for-proton/gfcokbjllppgdfjcecpjldpbibmgjcfk)
   - **Firefox:** [Add to Firefox from Firefox Add-ons](https://addons.mozilla.org/addon/tixcal/)
3. **Open Proton Calendar**, create or open an event, choose **Tixeo meeting** under **Video conferencing**, and save as usual.

<details>
<summary><strong>Install locally from source (Chrome / Firefox)</strong></summary>

Requires **Node.js 22+** (see `.nvmrc`).

```bash
npm install
npm run build          # Chrome (MV3) -> dist/chrome-mv3/
npm run build:firefox  # Firefox (MV2) -> dist/firefox-mv2/
```

- **Chrome:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/chrome-mv3`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist/firefox-mv2/manifest.json`.

</details>

---

## Roadmap

- **Proton Calendar (Available now)** — Full creation, edit and drag-and-drop updates, recurring series handling, deletion, and 5-minute Join buttons on `calendar.proton.me` (Chrome and Firefox on desktop; English and French UI).
- **Google Calendar (Planned, not built yet)** — Next web calendar planned on the same direct browser-to-Tixeo architecture. No release date yet.

---

## Independence & License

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
