/**
 * A desk key that names a session (DK-09).
 *
 * A desk tab is `d:<stationId>/<key>`, and the key is the view's own — a
 * pull request number, a ticket. One key shape is Tend's: `session:<id>`,
 * the desk of a worker. It is what every entry point opens now that
 * opening a session opens its desk, so the shell can address a session's
 * place without asking the view what it calls one, and a view whose keys
 * are numbers can tell a session apart from a PR that does not exist.
 *
 * Pure strings, no React: the shell's `tab-id.ts` reads them too.
 */

const PREFIX = "session:"

/** The desk key for a session. */
export const sessionKey = (sessionId: string): string => `${PREFIX}${sessionId}`

/** The session a desk key names, or null when it names something else. */
export const sessionOfKey = (key: string): string | null =>
  key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null
