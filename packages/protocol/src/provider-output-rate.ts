
export type ProviderReply = {
  readonly outputTokens: number
  readonly responseStartedAt: number
  readonly endedAt: number
}

export const LAST_REPLY_STATUS_KEY = "tend:last-reply"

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

export const outputRateOf = (reply: ProviderReply): number | null => {
  const windowMs = reply.endedAt - reply.responseStartedAt
  if (reply.outputTokens < RATED_REPLY_MIN_OUTPUT_TOKENS || windowMs < RATED_REPLY_MIN_WINDOW_MS) return null
  return reply.outputTokens / (windowMs / 1000)
}
