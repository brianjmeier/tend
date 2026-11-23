import { outcomeOf, refusesNothing, words, type Outcome, type SettingDeclaration, type Tend } from "tend"

import { loginKey, tends, type Author, type PrFacts } from "../github/facts"
import type { Held } from "./holder"
import { askedSince, short } from "./landing"
import { change, type PrRecord } from "./record"

export const NUDGE_AFTER_MINUTES = ["15", "30", "60"] as const

type NudgeAfter = (typeof NUDGE_AFTER_MINUTES)[number]

const NUDGE_AFTER_WORDS: Readonly<Record<NudgeAfter, string>> = { "15": "15 minutes", "30": "30 minutes", "60": "An hour" }

export const NUDGE_AFTER = "pr.botNudgeAfter"

export const NUDGE_AFTER_SETTING: SettingDeclaration = {
  id: NUDGE_AFTER,
  label: "Minutes a head stands with green checks before the review bot is asked again",
  default: "15",
  control: { kind: "select", options: NUDGE_AFTER_MINUTES.map((value) => ({ value, words: NUDGE_AFTER_WORDS[value] })) },
  refuses: refusesNothing,
}

const MINUTE_MS = 60_000

const AT_WORK = /\b(review in progress|reviewing|currently processing|is working|working on it|nothing to review|no (?:new )?(?:changes|files) to review|review (?:was )?skipped)\b/i

const SETTLED: Outcome = { kind: "settled" }

const RESOLVE_BOT = "pr.resolveBot"

const isBot = (facts: PrFacts, who: Author): boolean => who.bot && !tends(facts, who)

const lastOfEachBot = (facts: PrFacts): readonly string[] => [...new Map(facts.comments.filter((one) => isBot(facts, one.by)).map((one) => [loginKey(one.by.login), one.body])).values()]

export const nudgeStop = (facts: PrFacts, record: PrRecord, nudge: string, now: number, afterMs: number): string | null => {
  if (facts.state !== "open") return `it is ${facts.state}`
  if (facts.ci !== "green") return "its checks are not green at the head"
  if (facts.headAt === null || now - Date.parse(facts.headAt) < afterMs) return "its head is younger than the age that asks again"
  const review = [...facts.reviews].reverse().find((one) => isBot(facts, one.by)) ?? null
  if (review !== null && review.head === facts.head) return "the review bot already reviewed the head"
  if (lastOfEachBot(facts).some((body) => AT_WORK.test(body))) return "a review bot's last comment says it is at work or has nothing to review"
  if (record.nudged === facts.head || askedSince(facts, nudge)) return "someone asked the review bot since the push"
  if (record.nudgeRefused === facts.head) return "the ask was refused at this head, and the Tendy it was made for was told"
  return null
}

const afterMsOf = (tend: Tend): number | null => {
  const read = tend.setting(NUDGE_AFTER, words(NUDGE_AFTER_MINUTES))
  return read.kind === "value" ? Number(read.value) * MINUTE_MS : null
}

export const refusedLetter = (held: Held, head: string, why: string): string => `The review bot was not asked again on ${held.link} at ${short(head)}: ${why}`

export const nudgeOnClock = async (tend: Tend, held: Held, facts: PrFacts, record: PrRecord, nudge: string): Promise<Outcome> => {
  const afterMs = afterMsOf(tend)
  if (afterMs === null || nudgeStop(facts, record, nudge, tend.world.clock.now(), afterMs) !== null) return SETTLED
  const asked = await tend.call(RESOLVE_BOT, { owner: held.owner, repo: held.repo, number: held.number })
  if (asked.kind !== "refused") return outcomeOf(asked)
  if (asked.refusal.kind.kind === "denied" || tend.caller.who.kind !== "tendy") return SETTLED
  const told = await tend.mail(tend.caller.who.tendy, refusedLetter(held, facts.head, asked.refusal.why))
  if (told.kind !== "done") return outcomeOf(told)
  await change(tend, held, (now) => ({ record: { ...now, nudgeRefused: facts.head }, value: null }))
  return SETTLED
}
