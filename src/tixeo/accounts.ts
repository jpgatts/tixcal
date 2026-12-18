// Tixeo account checks, server list management, and profile option persistence.

import { messagesFor } from '../shared/i18n';
import type { AccountStatus, Failure, ProfileSummary } from '../shared/messages';
import { getMe, listProfiles } from './client';
import { parseServer } from './config';
import { chosenOptions, forgetServerOptions, saveChosenOptions } from './meeting-settings';
import { accessOptions, preferredProfile, selectionFor } from './profile-options';
import { forgetServerSplits } from './series-locator';
import {
  cachedVersion,
  checkVersion,
  failure,
  forgetServerSessionState,
  languageOf,
  withSession,
} from './session-runner';
import type { UserProfile } from './types';
import { addServer, currentServer, listServers, portalUrl, removeServer } from './web-session';

/** The account on `server` (the main server when absent). */
export async function status(lang?: string, chosen?: string): Promise<{ ok: true; status: AccountStatus } | Failure> {
  const server = chosen ?? (await currentServer());
  const outcome = await withSession(server, messagesFor(languageOf(lang)), (session) =>
    Promise.all([
      getMe(server, session),
      // The profiles only decorate the account: unreadable, it is still signed in.
      Promise.resolve()
        .then(() => listProfiles(server, session))
        .then((answer) => answer?.profiles ?? [], () => undefined),
    ]),
  );
  if (!outcome.ok) {
    if (outcome.reason !== 'signed-out') return outcome;
    const version = cachedVersion(server);
    return { ok: true, status: { signedIn: false, server, ...(version === undefined ? {} : { version }) } };
  }
  const [me, rawProfiles] = outcome.value;
  // Absent when unreadable or empty: nothing to show or choose from.
  const profiles = rawProfiles === undefined || rawProfiles.length === 0 ? undefined : await summarize(server, rawProfiles);
  const fullName = [me.firstName, me.lastName].filter((part) => part !== undefined && part !== '').join(' ');
  const version = cachedVersion(server);
  return {
    ok: true,
    status: {
      signedIn: true,
      server,
      ...(version === undefined ? {} : { version }),
      ...(profiles === undefined ? {} : { profiles }),
      ...(me.email === undefined ? {} : { username: me.email }),
      ...(fullName === '' ? {} : { fullName }),
    },
  };
}

/**
 * Every account, main one first, each checked on its server. A server that
 * could not be checked (unreachable, say) is listed signed out, with why.
 */
export async function accounts(lang?: string): Promise<{ ok: true; accounts: AccountStatus[] }> {
  const servers = await listServers();
  const checked = await Promise.all(
    servers.map(async (server): Promise<AccountStatus> => {
      const answer = await status(lang, server);
      if (answer.ok) return answer.status;
      const version = cachedVersion(server);
      return {
        signedIn: false,
        server,
        ...(version === undefined ? {} : { version }),
        error: answer.message,
      };
    }),
  );
  return { ok: true, accounts: checked };
}

/** Adds the server typed by the user (its host permission already granted by the page). */
export async function addAccount(raw: string, lang?: string): Promise<{ ok: true; accounts: AccountStatus[] } | Failure> {
  const server = parseServer(raw);
  if (server === null) {
    const texts = messagesFor(languageOf(lang)).service;
    return failure(texts.invalidServer);
  }
  // Before adding it: a server that is not Tixeo, or too old, is refused at once.
  const checked = await checkVersion(server, messagesFor(languageOf(lang)), true);
  if (checked !== null) return checked;
  await addServer(server);
  return accounts(lang);
}

export async function removeAccount(server: string, lang?: string): Promise<{ ok: true; accounts: AccountStatus[] }> {
  await removeServer(server);
  await forgetServerOptions(server);
  forgetServerSessionState(server);
  forgetServerSplits(server);
  return accounts(lang);
}

export async function portal(server?: string): Promise<string> {
  return portalUrl(server ?? (await currentServer()));
}

/** Saves the accesses ticked in the popup for one profile of one account. */
export async function saveOptions(server: string, profileId: string, keys: readonly string[]): Promise<{ ok: true }> {
  await saveChosenOptions(server, profileId, keys);
  return { ok: true };
}

/** The profiles as the popup and the menu show them: default first, then the server's order. */
async function summarize(server: string, profiles: readonly UserProfile[]): Promise<ProfileSummary[]> {
  const main = preferredProfile(profiles);
  const ordered = main === undefined ? [...profiles] : [main, ...profiles.filter((profile) => profile !== main)];
  const summaries: ProfileSummary[] = [];
  for (const profile of ordered) {
    if (profile.id === undefined || profile.id === '') continue;
    const rows = accessOptions(profile);
    summaries.push({
      id: profile.id,
      name: profile.name?.trim() || profile.id,
      isDefault: profile === main,
      options: rows.map((row) => ({ key: row.key, available: row.available })),
      selected: [...selectionFor(await chosenOptions(server, profile.id), rows)],
    });
  }
  return summaries;
}
