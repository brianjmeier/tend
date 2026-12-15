import { at, nullable, real, struct, text, union, type At } from "./decode"
import { LIMIT_WORDS, limitOf } from "./fallback-maps"
import { limitThen, untilWords, type LimitThen } from "./landing"

export type Fact = { readonly id: string; readonly label: string; readonly value: string }

export const fact = struct<Fact>({ id: text, label: text, value: text })

export const MODEL_FACT = "model"

export const ranModelOf = (facts: readonly Fact[]): string | null => facts.find((one) => one.id === MODEL_FACT)?.value ?? null

export type LimitShown =
  | { readonly kind: "spent"; readonly account: string; readonly limit: string; readonly frees: At | null; readonly reason: string | null; readonly then: LimitThen }
  | { readonly kind: "warning"; readonly window: string; readonly utilization: number }

export const limitShown = union<LimitShown>({
  spent: { account: text, limit: text, frees: nullable(at), reason: nullable(text), then: limitThen },
  warning: { window: text, utilization: real },
})

const KINDS: readonly (readonly [RegExp, string])[] = [
  [/\bindividual spend limit\b/i, "individual spend limit"],
  [/\b(?:5|five)[- _]hours?\b/i, "five-hour window"],
  [/\bweekly\b|\b(?:7|seven)[- _]days?\b/i, "weekly limit"],
  [/\bbudget\b/i, "budget"],
  [/\brate[- _]limit/i, "rate limit"],
]

const kindIn = (said: string): string | null => KINDS.find(([pattern]) => pattern.test(said))?.[1] ?? null

const windowWords = (window: string): string => window.replaceAll("_", "-")

export const limitKindWords = (window: string, reason: string | null): string => kindIn(reason ?? "") ?? kindIn(window) ?? `${windowWords(window)} limit`

export type SpentLimit = Extract<LimitShown, { readonly kind: "spent" }>

const thenWords = (then: LimitThen, now: At, zone: string): string => {
  if (then.kind === "moved") return `, and the Tendy moved to ${then.to}`
  if (then.until.kind === "at") return ` and is ${untilWords(then.until, now, zone)}`
  if (then.until.kind === "signIn") return ` and waits ${untilWords(then.until, now, zone)}`
  return `, with ${untilWords(then.until, now, zone)}`
}

export const heldLimitWords = (limit: SpentLimit, now: At, zone: string): string => `${limit.account} reached its ${LIMIT_WORDS[limitOf(limit.limit)]}${thenWords(limit.then, now, zone)}.`

export const warningWords =(window: string, utilization: number): string => `${windowWords(window)} limit ${Math.round(utilization * 100)}% used`
