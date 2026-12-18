// A server whose access the user just granted, added by the background.
//
// The popup asks for a server's host permission, then tells the background to
// add the server. But the browser's permission prompt takes the focus and
// closes the popup (Chrome, Firefox): the access is granted, the second step
// never runs, and the server only appears on a second try, when no prompt
// shows. So the background follows `permissions.onAdded` and adds the server
// itself. The page's own `addServer` stays: whichever comes second finds the
// server already there.
//
// Only an access the page asked for counts (it says so first, `serverAsked`):
// a site granted elsewhere, say in the extension's settings, is not a server.

import { DEFAULT_SERVER, parseServer } from './config';

/** Per-server `storage.session` key written by extension pages before `permissions.request`. */
export function serverAskedKey(server: string): string {
  return `serverAsked:${server}`;
}

/**
 * The server a granted origin is for: `https://host/*` → `host`. Null for
 * anything else: the default server (its access is not optional), a wildcard,
 * a port, a path.
 */
export function serverOfOrigin(origin: string): string | null {
  const match = /^https:\/\/([^/]+)\/\*$/.exec(origin);
  if (match === null) return null;
  const host = match[1] ?? '';
  if (parseServer(host) !== host || host === DEFAULT_SERVER) return null;
  return host;
}

export interface GrantedServerSteps {
  /** Whether a page asked for this server's access, forgetting it: asked once, added once. */
  readonly asked: (server: string) => Promise<boolean>;
  /** Whether the server is in the list already. */
  readonly isKnown: (server: string) => Promise<boolean>;
  /** Whether its access is still granted: a page that was refused it has taken it back. */
  readonly stillGranted: (server: string) => Promise<boolean>;
  /** Checks the server and adds it, as the page's `addServer` does, taking the access back if it is refused. */
  readonly add: (server: string) => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
  /** Keeps the refusal for the next popup: the one that asked is gone. */
  readonly refused: (server: string, message: string) => Promise<void>;
}

/**
 * Adds a server whose access was just granted, if a page asked for it, unless
 * it is there already or its access was taken back.
 */
export async function addGrantedServer(server: string, steps: GrantedServerSteps): Promise<void> {
  if (!(await steps.asked(server))) return;
  if (await steps.isKnown(server)) return;
  if (!(await steps.stillGranted(server))) return;
  const answer = await steps.add(server);
  if (!answer.ok) await steps.refused(server, answer.message);
}
