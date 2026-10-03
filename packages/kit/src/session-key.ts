
const PREFIX = "session:"

/** The desk key for a session. */
export const sessionKey = (sessionId: string): string => `${PREFIX}${sessionId}`

/** The session a desk key names, or null when it names something else. */
export const sessionOfKey = (key: string): string | null =>
  key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null
