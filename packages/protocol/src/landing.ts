import { at, filledSince, isRecord, nullable, struct, text, union, words, type At, type Decoder } from "./decode"
import { ModelId, ProgramName } from "./ids"
import { shownModel } from "./model-names"
import type { ModelOffer } from "./picks"

export type ModelChoice = { readonly program: ProgramName; readonly model: ModelId | null }

export const modelChoice = struct<ModelChoice>({ program: ProgramName, model: nullable(ModelId) })

export const PROGRAMS_OWN_CHOICE = "the program's own choice"

export const modelChoiceWords = (choice: ModelChoice, shown: string, offers: readonly ModelOffer[]): string => (choice.model === null ? `${shown} (${PROGRAMS_OWN_CHOICE})` : `${shown} ${shownModel(offers, choice.model)}`)

export type LandingReason = "asAsked" | "budgetSpent" | "rateLimited" | "signedOut" | "contentRefused" | "unavailable"

export type Until = { readonly kind: "at"; readonly at: At } | { readonly kind: "checking" } | { readonly kind: "signIn"; readonly account: string }

export const ACCOUNT_BEFORE_NAMED = "an account"

const untilShape = union<Until>({ at: { at }, checking: {}, signIn: { account: text } })

const signInBeforeNamed = filledSince({ account: ACCOUNT_BEFORE_NAMED }, untilShape)

export const until: Decoder<Until> = {
  decode: (value, where, refuse) => (isRecord(value) && value["kind"] === "signIn" ? signInBeforeNamed : untilShape).decode(value, where, refuse),
}

export type Landing = { readonly requested: ModelChoice; readonly landed: ModelChoice; readonly reason: LandingReason; readonly until: Until }

export const landing = struct<Landing>({
  requested: modelChoice,
  landed: modelChoice,
  reason: words<LandingReason>(["asAsked", "budgetSpent", "rateLimited", "signedOut", "contentRefused", "unavailable"]),
  until,
})

const partsIn = (moment: At, zone: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(moment))
      .map((part) => [part.type, part.value]),
  )

export const untilWords = (when: Until, now: At, zone: string): string => {
  if (when.kind === "signIn") return "until you sign in"
  if (when.kind === "checking") return "no end known"
  const then = partsIn(when.at, zone)
  const today = partsIn(now, zone)
  const clock = `${then.hour}:${then.minute}`
  const sameDay = then.year === today.year && then.month === today.month && then.day === today.day
  return sameDay ? `free again at ${clock}` : `free again ${then.month} ${then.day} at ${clock}`
}

export type LimitThen = { readonly kind: "moved"; readonly to: string } | { readonly kind: "held"; readonly until: Until }

export const limitThen = union<LimitThen>({ moved: { to: text }, held: { until } })

export type UsageLimitNote = { readonly account: string; readonly limit: string; readonly reason: string | null; readonly then: LimitThen }

export const usageLimitNote = struct<UsageLimitNote>({ account: text, limit: text, reason: nullable(text), then: limitThen })

export const USAGE_LIMIT_DETAIL = "usageLimit"

export const limitThenWords = (then: LimitThen, now: At, zone: string): string => (then.kind === "moved" ? `moved to ${then.to}` : `held, ${untilWords(then.until, now, zone)}`)

export const usageLimitWords = (note: UsageLimitNote, now: At, zone: string): string => {
  const reason = note.reason === null ? "" : ` (${note.reason})`
  return `${note.account} hit its ${note.limit}${reason}; ${limitThenWords(note.then, now, zone)}.`
}
