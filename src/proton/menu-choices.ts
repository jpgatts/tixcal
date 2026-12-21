// The entries "Tixeo meeting" gets in Proton's video-conference menu.
//
// One per account and, on an account with several organizer profiles, one per
// profile: choosing the entry is choosing where the meeting goes, with no form
// added to Proton's. The common case (one server, one profile) stays a single
// "Tixeo meeting". With multiple choices, "Tixeo meeting" is shown once as a
// group header and each entry shows only what distinguishes it (profile, server,
// sign-in state) on two compact lines.

import type { KnownAccount } from '../shared/messages';

export interface MenuChoice {
  readonly server?: string;
  readonly profileId?: string;
  /** Primary line shown in the menu entry. */
  readonly label: string;
  /** Optional secondary line (server host and/or sign-in state). */
  readonly detail?: string;
  /** Whether `detail` starts with a technical server host (rendered in monospace). */
  readonly monoLabel?: boolean;
  /** Full accessible name when the visual label is shortened under a group heading. */
  readonly ariaLabel?: string;
}

export interface MenuTexts {
  readonly menuItem: string;
  readonly menuSignedOut: string;
}

export function menuChoices(accounts: readonly KnownAccount[], texts: MenuTexts): MenuChoice[] {
  if (accounts.length === 0) return [{ label: texts.menuItem }];
  const totalEntries = accounts.reduce((sum, account) => sum + Math.max(1, account.profiles?.length ?? 0), 0);
  if (totalEntries === 1) {
    const only = accounts[0] as KnownAccount;
    const signedOut = only.signedIn === false ? texts.menuSignedOut : undefined;
    return [
      {
        server: only.server,
        label: texts.menuItem,
        ...(signedOut === undefined
          ? {}
          : { detail: signedOut, ariaLabel: `${texts.menuItem} (${signedOut})` }),
      },
    ];
  }

  const severalServers = accounts.length > 1;
  return accounts.flatMap((account): MenuChoice[] => {
    const signedOut = account.signedIn === false ? texts.menuSignedOut : undefined;
    const profiles = account.profiles ?? [];
    if (profiles.length <= 1) {
      const ariaParts = [texts.menuItem, account.server];
      const ariaLabel = signedOut === undefined ? ariaParts.join(' · ') : `${ariaParts.join(' · ')} (${signedOut})`;
      return [
        {
          server: account.server,
          label: account.server,
          monoLabel: true,
          ...(signedOut === undefined ? {} : { detail: signedOut }),
          ariaLabel,
        },
      ];
    }
    return profiles.map((profile) => {
      const detailParts = [severalServers ? account.server : undefined, signedOut].filter(
        (part): part is string => part !== undefined,
      );
      const detail = detailParts.length > 0 ? detailParts.join(' · ') : undefined;
      const ariaParts = [texts.menuItem, ...(severalServers ? [account.server] : []), profile.name];
      const ariaLabel = signedOut === undefined ? ariaParts.join(' · ') : `${ariaParts.join(' · ')} (${signedOut})`;
      return {
        server: account.server,
        profileId: profile.id,
        label: profile.name,
        ...(detail === undefined ? {} : { detail }),
        ariaLabel,
      };
    });
  });
}
