import { outcomeOf, refusesNothing, text, words, type Outcome, type SettingDeclaration, type Tend } from "tend"

import { client } from "../github/client"
import { loginKey, sameLogin, tends, type Author, type Comment, type PrFacts } from "../github/facts"
import type { Held } from "./holder"
import { askedSince, BOT_NUDGE, postClaimed, resolveClaim, short, type Claim } from "./landing"
import { madeSinceHead } from "./owes"
import { fresh, type PrRef } from "./reads"
import { change, type PrRecord } from "./record"
import { blank, invalid, wrote, type Wrote } from "./send"

export const NUDGE_AFTER_MINUTES = ["15", "30", "60"] as const

type NudgeAfter = (typeof NUDGE_AFTER_MINUTES)[number]

const NUDGE_AFTER_WORDS: Readonly<Record<NudgeAfter, string>> = { "15": "15 minutes", "30": "30 minutes", "60": "An hour" }

export const NUDGE_AFTER = "pr.botNudgeAfter"

export const NUDGE_AFTER_SETTING: SettingDeclaration = {
  id: NUDGE_AFTER,
  label: "How old a head is, its checks green, before the review bot is asked",
  default: "15",
  control: { kind: "select", options: NUDGE_AFTER_MINUTES.map((value) => ({ value, words: NUDGE_AFTER_WORDS[value] })) },
  refuses: refusesNothing,
}

const MINUTE_MS = 60_000

const AT_WORK = /\b(review in progress|reviewing|currently processing|is working|working on it|nothing to review|no (?:new )?(?:changes|files) to review|review (?:was )?skipped)\b/i

const FAILED = /\bcouldn.t produce a complete response\b|\bplease try again\b/i

const RATE_LIMITED = /\brate[ -]?limit/i

const NAMED = /@([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\[bot\])?)/i

export const RETRY_AFTER_MS = 15 * MINUTE_MS

export const MOST_ASKS = 3

const SETTLED: Outcome = { kind: "settled" }

const RESOLVE_BOT = "pr.resolveBot"

const ASK_BOT = "pr.askBot"

export const BOT_ASK = "pr.botAsk"

export const BOT_ASK_SETTING: SettingDeclaration = { id: BOT_ASK, label: "The comment that asks the review bot to review the pull request", default: "", control: { kind: "text", trims: true }, refuses: refusesNothing }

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

const callOnClock = async (tend: Tend, held: Held, head: string, call: string, letter: (why: string) => string): Promise<Outcome> => {
  const asked = await tend.call(call, { owner: held.owner, repo: held.repo, number: held.number })
  if (asked.kind !== "refused") return outcomeOf(asked)
  if (asked.refusal.kind.kind === "denied" || tend.caller.who.kind !== "tendy") return SETTLED
  const told = await tend.mail(tend.caller.who.tendy, letter(asked.refusal.why))
  if (told.kind !== "done") return outcomeOf(told)
  await change(tend, held, (now) => ({ record: { ...now, nudgeRefused: head }, value: null }))
  return SETTLED
}

export const nudgeOnClock = async (tend: Tend, held: Held, facts: PrFacts, record: PrRecord, nudge: string): Promise<Outcome> => {
  const afterMs = afterMsOf(tend)
  if (afterMs === null || nudgeStop(facts, record, nudge, tend.world.clock.now(), afterMs) !== null) return SETTLED
  return callOnClock(tend, held, facts.head, RESOLVE_BOT, (why) => refusedLetter(held, facts.head, why))
}

type Reply = "answered" | "failed" | "rateLimited"

const replyOf = (body: string): Reply => {
  if (RATE_LIMITED.test(body)) return "rateLimited"
  if (FAILED.test(body)) return "failed"
  return "answered"
}

export const botOf = (ask: string): string | null => NAMED.exec(ask)?.[1] ?? null

type Said = { readonly id: string; readonly body: string; readonly by: Author; readonly at: number }

type Standing = "none" | "unanswered" | "answered"

export type Asks = { readonly bot: string; readonly asked: number; readonly standing: Standing; readonly failures: number; readonly lastFailure: number | null; readonly rateLimited: boolean; readonly lastSaid: string | null }

const saidAtHead = (facts: PrFacts): readonly Said[] =>
  facts.comments.filter((one: Comment) => madeSinceHead(facts, one.at)).map((one) => ({ id: one.id, body: one.body, by: one.by, at: Date.parse(one.at ?? "") }))

const standingOf = (unanswered: boolean, replies: readonly Reply[]): Standing => {
  if (unanswered) return "unanswered"
  return replies.includes("answered") ? "answered" : "none"
}

export const asksOf = (facts: PrFacts, ask: string, bot: string): Asks => {
  const said = saidAtHead(facts)
  const asks = said.filter((one) => tends(facts, one.by) && one.body.trim() === ask)
  const fromBot = said.filter((one) => sameLogin(one.by.login, bot))
  const replyTo = (one: Said): Said | null => fromBot.find((reply) => reply.at > one.at) ?? null
  const replies = asks.map(replyTo)
  const read = [...new Map(replies.flatMap((one) => (one === null ? [] : [[one.id, one] as const]))).values()].map((one) => ({ at: one.at, reply: replyOf(one.body) }))
  const failures = read.filter((one) => one.reply === "failed")
  return {
    bot,
    asked: asks.length,
    standing: standingOf(replies.includes(null), read.map((one) => one.reply)),
    failures: failures.length,
    lastFailure: failures.at(-1)?.at ?? null,
    rateLimited: read.some((one) => one.reply === "rateLimited"),
    lastSaid: fromBot.at(-1)?.body ?? null,
  }
}

const othersGreen = (facts: PrFacts, bot: string): boolean => (facts.checks === null ? facts.ci === "green" : facts.checks.every((one) => one.ci === "green" || (one.by !== null && sameLogin(one.by, bot))))

const botRunning = (facts: PrFacts, bot: string): boolean => facts.checks !== null && facts.checks.some((one) => one.ci === "running" && one.by !== null && sameLogin(one.by, bot))

const reviewedHead = (facts: PrFacts, bot: string): boolean => facts.reviews.some((one) => sameLogin(one.by.login, bot) && one.head === facts.head)

const resolveDue = (asks: Asks): boolean => asks.rateLimited || asks.failures >= MOST_ASKS

export const askStop = (facts: PrFacts, asks: Asks, now: number, afterMs: number): string | null => {
  const at = short(facts.head)
  if (facts.state !== "open") return `it is ${facts.state}`
  if (facts.mergeable === "CONFLICTING") return `it has conflicts at ${at}`
  if (!othersGreen(facts, asks.bot)) return `a check other than the review bot's own is not done and green at ${at}`
  if (botRunning(facts, asks.bot)) return `the review bot's own check is running at ${at}`
  if (facts.headAt === null || now - Date.parse(facts.headAt) < afterMs) return `its head ${at} is younger than the age that asks the review bot`
  if (reviewedHead(facts, asks.bot)) return `the review bot already reviewed ${at}`
  if (asks.lastSaid !== null && AT_WORK.test(asks.lastSaid)) return `the review bot's last comment at ${at} says it is at work or has nothing to review`
  if (resolveDue(asks)) return `the review bot failed three times or said it is rate limited at ${at}; it is told to resolve instead`
  if (asks.asked >= MOST_ASKS) return `the review bot was asked three times at ${at}`
  if (asks.standing === "answered") return `the review bot answered the ask at ${at}`
  if (asks.standing === "unanswered") return `the review bot has not answered the ask at ${at} yet`
  if (asks.lastFailure !== null && now - asks.lastFailure < RETRY_AFTER_MS) return `the review bot failed at ${at} less than 15 minutes ago`
  return null
}

export const resolveStop = (facts: PrFacts, asks: Asks, resolve: string): string | null => {
  const at = short(facts.head)
  if (facts.state !== "open") return `it is ${facts.state}`
  if (askedSince(facts, resolve)) return `the review bot was already told to resolve at ${at}`
  if (!resolveDue(asks)) return `the review bot has not failed three times or said it is rate limited at ${at}`
  return null
}

const stampOf = (facts: PrFacts, asks: Asks): string => `${facts.head}#${asks.asked + 1}`

const askClaim = (ref: PrRef, facts: PrFacts, asks: Asks): Claim => ({
  field: "asked",
  stamp: stampOf(facts, asks),
  done: `Asked the review bot for a review on #${ref.number} at ${short(facts.head)}`,
  taken: `#${ref.number}: the review bot is being asked at ${short(facts.head)}; nothing was posted`,
  what: "the comment asking the review bot for a review",
})

export const settingOf = (tend: Tend, id: string): string => {
  const read = tend.setting(id, text)
  return read.kind === "value" ? read.value.trim() : ""
}

const unnamed = invalid(`${BOT_ASK} names no one with @, so no reply can be read as the review bot's; the person sets it in settings`)

const nothing = (ref: PrRef, why: string): Wrote => wrote({ posted: null, done: `#${ref.number}: ${why}; nothing was posted` })

export const askBot = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const ask = settingOf(tend, BOT_ASK)
  if (blank(ask)) return invalid(`${BOT_ASK} is empty: no comment asks the review bot for a review; the person sets it in settings`)
  const bot = botOf(ask)
  const afterMs = afterMsOf(tend)
  if (bot === null) return unnamed
  if (afterMs === null) return invalid(`the value chosen for ${NUDGE_AFTER} is not one of ${NUDGE_AFTER_MINUTES.join(", ")}; choose it again in settings`)
  const github = client(tend)
  const before = await fresh(github, ref)
  if (before.kind !== "found") return before
  const asks = asksOf(before.facts, ask, bot)
  const why = askStop(before.facts, asks, tend.world.clock.now(), afterMs)
  return why === null ? postClaimed(tend, github, ref, before.facts, ask, askClaim(ref, before.facts, asks)) : nothing(ref, why)
}

export const resolveWhenDue = async (tend: Tend, ref: PrRef, ask: string, resolve: string): Promise<Wrote> => {
  if (blank(resolve)) return invalid(`${BOT_NUDGE} is empty: no comment asks the review bot to resolve its threads; the person sets it in settings`)
  const bot = botOf(ask)
  if (bot === null) return unnamed
  const github = client(tend)
  const before = await fresh(github, ref)
  if (before.kind !== "found") return before
  const why = resolveStop(before.facts, asksOf(before.facts, ask, bot), resolve)
  return why === null ? postClaimed(tend, github, ref, before.facts, resolve, resolveClaim(ref, before.facts.head)) : nothing(ref, why)
}

export const askedLetter = (held: Held, head: string, why: string): string => `The review bot was not asked for a review on ${held.link} at ${short(head)}: ${why}`

const dueOf = (facts: PrFacts, record: PrRecord, ask: string, resolve: string, now: number, afterMs: number): string | null => {
  const bot = botOf(ask)
  if (bot === null) return ASK_BOT
  const asks = asksOf(facts, ask, bot)
  if (resolve !== "" && record.nudged !== facts.head && resolveStop(facts, asks, resolve) === null) return RESOLVE_BOT
  if (record.asked !== stampOf(facts, asks) && askStop(facts, asks, now, afterMs) === null) return ASK_BOT
  return null
}

export const askOnClock = async (tend: Tend, held: Held, facts: PrFacts, record: PrRecord, ask: string, resolve: string): Promise<Outcome> => {
  const afterMs = afterMsOf(tend)
  if (afterMs === null || record.nudgeRefused === facts.head) return SETTLED
  const call = dueOf(facts, record, ask, resolve, tend.world.clock.now(), afterMs)
  if (call === null) return SETTLED
  return callOnClock(tend, held, facts.head, call, (why) => (call === ASK_BOT ? askedLetter(held, facts.head, why) : refusedLetter(held, facts.head, why)))
}
