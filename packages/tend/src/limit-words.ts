const REASON_AT_MOST = 120

const KINDS: readonly (readonly [RegExp, string])[] = [
  [/\bindividual spend limit\b/i, "individual spend limit"],
  [/\b(?:5|five)[- _]hours?\b/i, "five-hour window"],
  [/\bweekly\b|\b(?:7|seven)[- _]days?\b/i, "weekly limit"],
  [/\bbudget\b/i, "budget"],
  [/\brate[- _]limit/i, "rate limit"],
]

const FIRST_CLAUSE = /\s+·\s+|(?<=[.!?])\s+|\n|;\s/

/** The plain kind of limit the provider's words, or a window's name, say it is. */
export const limitKindOf = (text: string): string | undefined => KINDS.find(([pattern]) => pattern.test(text))?.[1]

/** The provider's own first clause, bounded; `undefined` when it holds no sentence. */
export const providerReasonOf = (text: string): string | undefined => {
  const clause = (text.trim().split(FIRST_CLAUSE)[0] ?? "").replace(/[.!?:,]+$/, "").trim()
  if (!/^[\p{L}]/u.test(clause)) return undefined
  if (clause.length <= REASON_AT_MOST) return clause
  return `${clause.slice(0, REASON_AT_MOST).replace(/\s+\S*$/, "")}…`
}

/** The kind and reason a provider's limit text carries, as fields a UsageLimit spreads. */
export const limitWordsOf = (text: string): { readonly kind?: string; readonly reason?: string } => {
  const kind = limitKindOf(text)
  const reason = providerReasonOf(text)
  return { ...(kind === undefined ? {} : { kind }), ...(reason === undefined ? {} : { reason }) }
}
