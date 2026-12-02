import { outcomeOf, refusal, refusesNothing, text, words, type Json, type Outcome, type SettingDeclaration, type Tend } from "tend"

import { client } from "../github/client"
import { COMMENTS_AT_MOST, loginKey, sameLogin, tends, type Author, type CheckSeen, type Comment, type PrFacts } from "../github/facts"
import type { Held } from "./holder"
import { askedSince, BOT_NUDGE, postClaimed, short, type Claim } from "./landing"
import { madeSinceHead } from "./owes"
import { fresh, type PrRef } from "./reads"
import { change, readRecord, type Changed, type PrRecord, type Seen } from "./record"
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

const FAILED = /^[^\p{L}\p{N}]*(?:i\s+)?couldn.t\s+produce\s+a\s+complete\s+response(?:\s+to\s+this\s+request)?[\p{P}\s]*(?:please\s+try\s+again[\p{P}\s]*)?$/iu

const RATE_LIMITED = /^[^\p{L}\p{N}]*(?:review\s+)?rate\s+limit(?:ed|\s+exceeded)[\p{P}\s]*$/iu

export const STATUS_AT_MOST = 500

const NAMED = /(?<![\p{L}\p{N}._-])@([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\[bot\])?)/giu

export const RETRY_AFTER_MS = 15 * MINUTE_MS

export const MOST_ASKS = 3

const SETTLED: Outcome = { kind: "settled" }

const RESOLVE_BOT = "pr.resolveBot"

const ASK_BOT = "pr.askBot"

export const BOT_ASK = "pr.botAsk"

const NAME_THE_BOT = 'Name the review bot once with @, as in "@lint-owl review".'

const namedIn = (ask: string): readonly string[] => [...ask.matchAll(NAMED)].map((one) => one[1] ?? "")

const refusesUnnamed = (value: Json): string | null => {
  if (typeof value !== "string") return NAME_THE_BOT
  return value.trim() === "" || namedIn(value).length === 1 ? null : NAME_THE_BOT
}

export const BOT_ASK_SETTING: SettingDeclaration = { id: BOT_ASK, label: "The comment that asks the review bot to review the pull request", default: "", control: { kind: "text", trims: true }, refuses: refusesUnnamed }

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
  const line = (body.trim().split("\n")[0] ?? "").trim()
  if (body.length > STATUS_AT_MOST) return "answered"
  if (RATE_LIMITED.test(line)) return "rateLimited"
  if (FAILED.test(line)) return "failed"
  return "answered"
}

const names = (body: string, bot: string): boolean => namedIn(body).some((one) => sameLogin(one, bot))

export const botOf = (ask: string): string | null => {
  const named = namedIn(ask)
  return named.length === 1 ? (named[0] ?? null) : null
}

type Said = { readonly id: string; readonly body: string; readonly by: Author; readonly at: number }

type Standing = "none" | "unanswered" | "answered"

export type Asks = { readonly bot: string; readonly asked: number; readonly standing: Standing; readonly failures: number; readonly lastFailure: number | null; readonly rateLimited: boolean; readonly lastSaid: string | null }

const saidAtHead = (facts: PrFacts): readonly Said[] =>
  facts.comments.filter((one: Comment) => madeSinceHead(facts, one.at)).map((one) => ({ id: one.id, body: one.body, by: one.by, at: Date.parse(one.at ?? "") }))

type Read = { readonly id: string; readonly at: number; readonly reply: Reply }

const keptReads = (reads: readonly (Read | null)[]): readonly Read[] => {
  const byId = new Map<string, Read>()
  reads.forEach((one) => {
    if (one !== null && byId.get(one.id)?.reply !== "answered") byId.set(one.id, one)
  })
  return [...byId.values()]
}

const standingOf = (unanswered: boolean, replies: readonly Reply[]): Standing => {
  if (unanswered) return "unanswered"
  return replies.includes("answered") ? "answered" : "none"
}

export const asksOf = (facts: PrFacts, words: { readonly ask: string; readonly resolve: string }, bot: string, since: number | null): Asks => {
  const said = saidAtHead(facts)
  const asks = said.filter((one) => one.body.trim() === words.ask || (tends(facts, one.by) && one.body.trim() !== words.resolve && names(one.body, bot)))
  const fromBot = said.filter((one) => sameLogin(one.by.login, bot))
  const crossedBetween = (from: number, to: number): boolean => said.some((one) => !tends(facts, one.by) && !sameLogin(one.by.login, bot) && one.at > from && one.at < to && names(one.body, bot))
  const readOf = (one: Said): Read | null => {
    const next = fromBot.find((reply) => reply.at > one.at) ?? null
    if (next === null) return null
    const unreadable = (since !== null && next.at <= since) || crossedBetween(one.at, next.at)
    return { id: next.id, at: next.at, reply: unreadable ? "answered" : replyOf(next.body) }
  }
  const reads = asks.map(readOf)
  const read = keptReads(reads)
  const failures = read.filter((one) => one.reply === "failed")
  return {
    bot,
    asked: asks.length,
    standing: standingOf(reads.includes(null), read.map((one) => one.reply)),
    failures: failures.length,
    lastFailure: failures.at(-1)?.at ?? null,
    rateLimited: read.some((one) => one.reply === "rateLimited"),
    lastSaid: fromBot.at(-1)?.body ?? null,
  }
}

const newestOf = (facts: PrFacts): number | null => {
  const times = [facts.headAt, ...facts.comments.map((one) => one.at)].flatMap((one) => (one === null ? [] : [Date.parse(one)]))
  return times.length === 0 ? null : Math.max(...times)
}

const seenAt = (kept: Seen | null, facts: PrFacts): Seen => {
  if (kept !== null && kept.head === facts.head) return kept
  return { head: facts.head, since: kept === null ? null : newestOf(facts) }
}

export const sinceOf = async (tend: Tend, ref: PrRef, facts: PrFacts, record: PrRecord): Promise<Changed<number | null>> => {
  if (record.seen !== null && record.seen.head === facts.head) return { kind: "changed", record, value: record.seen.since }
  return change(tend, ref, (now) => {
    const seen = seenAt(now.seen, facts)
    return { record: { ...now, seen }, value: seen.since }
  })
}

const pageFull = (facts: PrFacts): boolean => facts.comments.length >= COMMENTS_AT_MOST

const othersGreen = (checks: readonly CheckSeen[], bot: string): boolean => checks.every((one) => one.ci === "green" || (one.by !== null && sameLogin(one.by, bot)))

const botRunning = (checks: readonly CheckSeen[], bot: string): boolean => checks.some((one) => one.ci === "running" && one.by !== null && sameLogin(one.by, bot))

const reviewedHead = (facts: PrFacts, bot: string): boolean => facts.reviews.some((one) => sameLogin(one.by.login, bot) && one.head === facts.head)

const resolveDue = (asks: Asks): boolean => asks.rateLimited || asks.failures >= MOST_ASKS

const fullWords = (at: string): string => `it has ${COMMENTS_AT_MOST} comments or more, the most GitHub lists, so not every ask and answer at ${at} can be read`

export const askStop = (facts: PrFacts, asks: Asks, now: number, afterMs: number): string | null => {
  const at = short(facts.head)
  if (facts.state !== "open") return `it is ${facts.state}`
  if (pageFull(facts)) return fullWords(at)
  if (facts.checks === null) return `it has more checks than GitHub lists at ${at}, so the review bot's own cannot be told apart from the others`
  if (facts.mergeable === "CONFLICTING") return `it has conflicts at ${at}`
  if (!othersGreen(facts.checks, asks.bot)) return `a check other than the review bot's own is not done and green at ${at}`
  if (botRunning(facts.checks, asks.bot)) return `the review bot's own check is running at ${at}`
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
  if (pageFull(facts)) return fullWords(at)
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

const unnamed = invalid(`${BOT_ASK} does not name one review bot with @, so no reply can be read as its own; the person sets it in settings`)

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
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const since = await sinceOf(tend, ref, before.facts, kept.record)
  if (since.kind === "refused") return since
  const asks = asksOf(before.facts, { ask, resolve: settingOf(tend, BOT_NUDGE) }, bot, since.value)
  const why = askStop(before.facts, asks, tend.world.clock.now(), afterMs)
  return why === null ? postClaimed(tend, github, ref, before.facts, ask, askClaim(ref, before.facts, asks)) : nothing(ref, why)
}

export const askedLetter = (held: Held, head: string, why: string): string => `The review bot was not asked for a review on ${held.link} at ${short(head)}: ${why}`

const dueOf = (facts: PrFacts, record: PrRecord, words: { readonly ask: string; readonly resolve: string }, since: number | null, now: number, afterMs: number): string | null => {
  const bot = botOf(words.ask)
  const resolve = words.resolve
  if (bot === null) return ASK_BOT
  const asks = asksOf(facts, words, bot, since)
  if (resolve !== "" && record.nudged !== facts.head && resolveStop(facts, asks, resolve) === null) return RESOLVE_BOT
  if (record.asked !== stampOf(facts, asks) && askStop(facts, asks, now, afterMs) === null) return ASK_BOT
  return null
}

export const askOnClock = async (tend: Tend, held: Held, facts: PrFacts, record: PrRecord, ask: string, resolve: string): Promise<Outcome> => {
  const afterMs = afterMsOf(tend)
  if (afterMs === null || record.nudgeRefused === facts.head) return SETTLED
  const since = await sinceOf(tend, held, facts, record)
  if (since.kind === "refused") return { kind: "failed", refusal: refusal(since.refusing, since.why) }
  const call = dueOf(facts, record, { ask, resolve }, since.value, tend.world.clock.now(), afterMs)
  if (call === null) return SETTLED
  return callOnClock(tend, held, facts.head, call, (why) => (call === ASK_BOT ? askedLetter(held, facts.head, why) : refusedLetter(held, facts.head, why)))
}
