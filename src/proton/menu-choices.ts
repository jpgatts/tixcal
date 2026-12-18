// The entries "Tixeo meeting" gets in Proton's video-conference menu.
//
// One per account and, on an account with several organizer profiles, one per
// profile: choosing the entry is choosing where the meeting goes, with no form
// added to Proton's. The common case (one server, one profile) stays a single
// "Tixeo meeting".

import type { KnownAccount } from '../shared/messages';

export interface MenuChoice {
  readonly server?: string;
  readonly profileId?: string;
  readonly label: string;
}

export interface MenuTexts {
  readonly menuItem: string;
  readonly menuSignedOut: string;
}

export function menuChoices(accounts: readonly KnownAccount[], texts: MenuTexts): MenuChoice[] {
  if (accounts.length === 0) return [{ label: texts.menuItem }];
  const severalServers = accounts.length > 1;
  return accounts.flatMap((account) => {
    const signedOut = account.signedIn === false ? ` (${texts.menuSignedOut})` : '';
    const label = (...parts: string[]) => `${[texts.menuItem, ...parts].join(' · ')}${signedOut}`;
    const serverPart = severalServers ? [account.server] : [];
    const profiles = account.profiles ?? [];
    if (profiles.length <= 1) return [{ server: account.server, label: label(...serverPart) }];
    return profiles.map((profile) => ({
      server: account.server,
      profileId: profile.id,
      label: label(...serverPart, profile.name),
    }));
  });
}
