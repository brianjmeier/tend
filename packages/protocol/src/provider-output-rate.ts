/**
 * The model provider's pace on one finished reply, as a neutral fact: how
 * many output tokens the provider reported, when its response began and
 * when the reply ended. The clock is the agent program's own — for pi, Tend's
 * extension inside pi's process — so the pipe to the daemon, the daemons,
 * ssh and the app are outside the window. Any program that can clock its
 * provider fills the same fact.
 */

export type ProviderReply = {
  readonly outputTokens: number
  readonly responseStartedAt: number
  readonly endedAt: number
}

/** The `setStatus` key the pi extension reports a finished reply under. It
 *  is Tend's, like the hand: the daemon folds it into the conversation's
 *  `lastReply` and never prints it as a status line. */
export const LAST_REPLY_STATUS_KEY = "tend:last-reply"

/* Below these a rate is noise: a short reply is mostly the time to its
   first token, and a sub-second window is mostly clock granularity. */
export const RATED_REPLY_MIN_OUTPUT_TOKENS = 50
export const RATED_REPLY_MIN_WINDOW_MS = 1000

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const isInstant = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

export const providerReplyOf = (value: unknown): ProviderReply | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (Object.keys(record).sort().join(",") !== "endedAt,outputTokens,responseStartedAt") return null
  const { outputTokens, responseStartedAt, endedAt } = record
  if (!isCount(outputTokens) || !isInstant(responseStartedAt) || !isInstant(endedAt)) return null
  if (endedAt < responseStartedAt) return null
  return { outputTokens, responseStartedAt, endedAt }
}

/** Output tokens per second, or null for a reply too short to say. */
export const outputRateOf = (reply: ProviderReply): number | null => {
  const windowMs = reply.endedAt - reply.responseStartedAt
  if (reply.outputTokens < RATED_REPLY_MIN_OUTPUT_TOKENS || windowMs < RATED_REPLY_MIN_WINDOW_MS) return null
  return reply.outputTokens / (windowMs / 1000)
}
