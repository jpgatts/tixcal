# Privacy Policy — TixCal

*Last updated: December 2026*

## In Short

TixCal **collects no data**. It has no servers of its own, no analytics, and no trackers. Information read from your calendar is sent exclusively to **the Tixeo server you configured**, solely to create, update, or delete the meetings you request.

## What the Extension Reads

- **In Proton Calendar** (`calendar.proton.me`), only inside an event's editor, card, or grid cell: the event title, date, time, time zone, recurrence rule, attendee addresses, Location, Description, and whether you organize the event. Nothing else from your calendar or Proton account is read.
- **From your Tixeo server**: your name, e-mail address, and organizer profiles, in order to display the signed-in account and create meetings with the selected access options.
- **Tixeo web client cookies** in your browser: TixCal reuses your existing Tixeo web client session instead of asking for your password. It reads the `XSRF-TOKEN` cookie to include it as the anti-CSRF header required by Tixeo, and observes session cookie changes to detect sign-in and sign-out. Cookie values are never stored or transmitted anywhere else (only a local hashed fingerprint is kept in browser session storage to detect session changes).

## What Is Sent, and to Whom

Sent exclusively to your configured Tixeo server (`cloud.tixeo.com` or an enterprise server you added) over HTTPS:

- meeting title, start time, duration, time zone, and recurrence rule;
- attendee e-mail addresses;
- a randomly generated iCalendar UID;
- meeting access options selected in the popup (PIN code, web access, phone, SIP).

Tixeo does not send invitation e-mails for these meetings (`sendEmail: false`): Proton Calendar sends invitations as usual. TixCal sends nothing to Proton or any other third party.

## What Is Stored Locally

- **Persistent local storage (`storage.local`)**: the list of Tixeo servers you added and your preferred meeting access options per server and profile.
- **Session storage (`storage.session`, cleared when the browser closes)**: each account's last checked sign-in state (name, e-mail, profiles), IDs of meetings created in the last 24 hours, and a short log of recent sync operations shown in the popup.

All stored data stays on your device and is readable only by the extension.

## Permissions

- **Host access to `calendar.proton.me`**: adds *Tixeo meeting* to Proton Calendar's Video conferencing menu, writes the meeting link into the event, keeps the meeting in sync on edits/deletions, and displays *Join* buttons.
- **Host access to `cloud.tixeo.com`** (and **optional host access** to any self-hosted Tixeo server you explicitly add): creates, updates, and deletes your Tixeo meetings. Optional host access is requested only when you add a server and revoked when you remove it.
- **`cookies`**: reuses your existing Tixeo web client session (`XSRF-TOKEN` header and sign-in detection).
- **`storage`**: saves your server list, meeting access preferences, and session activity log locally.
- **`scripting`** *(Chrome)*: updates already-open Proton Calendar tabs on install/update and runs a small isolated page-world reader to inspect event recurrence, time zones, and organizer status.

## Your Controls

- Removing a server in the popup deletes its settings and revokes host access for that server.
- Closing your browser clears session state and the recent activity log.
- Uninstalling TixCal removes all locally stored extension data.

Meetings created on your Tixeo server remain governed by your Tixeo server's terms and policies.

## Contact

Questions or privacy inquiries can be opened via [GitHub Issues](https://github.com/jpgatts/tixcal/issues).

*TixCal is an independent open-source project, not affiliated with or endorsed by Tixeo or Proton AG. Tixeo is a trademark of Tixeo; Proton and Proton Calendar are trademarks of Proton AG.*
