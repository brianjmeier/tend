import { outcomeOf, refusesNothing, text, words, type Json, type Outcome, type SettingDeclaration, type Tend } from "tend"

import { client } from "../github/client"
import { loginKey, sameLogin, tends, type Author, type CheckSeen, type PrFacts } from "../github/facts"
import type { Held } from "./holder"
import { askedSince, BOT_NUDGE, short } from "./landing"
import { fresh, type PrRef } from "./reads"
import { change, readRecord, type Asks, type PrRecord } from "./record"
import { blank, commentsPath, invalid, lost, sentOnce, urlOf, wrote, wroteRefusal, type Wrote } from "./send"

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

export const BOT_ASK_SETTING: SettingDeclaration = { id: BOT_ASK, label: "The comment that asks the review bot to review a head, up to three times, 15 minutes apart", default: "", control: { kind: "text", trims: true }, refuses: refusesUnnamed }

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

export const botOf = (ask: string): string | null => {
  const named = namedIn(ask)
  return named.length === 1 ? (named[0] ?? null) : null
}

type Due = Omit<PrFacts, "comments">

const othersGreen = (checks: readonly CheckSeen[], bot: string): boolean => checks.every((one) => one.ci === "green" || (one.by !== null && sameLogin(one.by, bot)))

const botRunning = (checks: readonly CheckSeen[], bot: string): boolean => checks.some((one) => one.ci === "running" && one.by !== null && sameLogin(one.by, bot))

const reviewedHead = (facts: Due, bot: string): boolean => facts.reviews.some((one) => one.by.bot && sameLogin(one.by.login, bot) && one.head === facts.head)

const asksAt = (asks: Asks | null, head: string): readonly number[] => (asks !== null && asks.head === head ? asks.at : [])

const lastAskYoung = (at: readonly number[], now: number): boolean => at.length > 0 && now - (at.at(-1) ?? now) < RETRY_AFTER_MS

const botStop = (facts: Due, bot: string): string | null => {
  const at = short(facts.head)
  if (facts.state !== "open") return `it is ${facts.state}`
  if (!facts.whole) return `GitHub lists only part of its reviews at ${at}, so a review by the bot there cannot be ruled out`
  if (facts.checks === null) return `it has more checks than GitHub lists at ${at}, so the review bot's own cannot be told apart from the others`
  if (botRunning(facts.checks, bot)) return `the review bot's own check is running at ${at}`
  if (reviewedHead(facts, bot)) return `the review bot already reviewed ${at}`
  return null
}

const askGates = (facts: Due, bot: string, now: number, afterMs: number): string | null => {
  const at = short(facts.head)
  const stop = botStop(facts, bot)
  if (stop !== null) return stop
  if (facts.draft) return `it is a draft at ${at}`
  if (facts.mergeable === "CONFLICTING") return `it has conflicts at ${at}`
  if (facts.checks !== null && !othersGreen(facts.checks, bot)) return `a check other than the review bot's own is not done and green at ${at}`
  if (facts.headAt === null || now - Date.parse(facts.headAt) < afterMs) return `its head ${at} is younger than the age that asks the review bot`
  return null
}

const askCount = (head: string, at: readonly number[], now: number): string | null => {
  if (at.length >= MOST_ASKS) return `the review bot was asked three times at ${short(head)}`
  if (lastAskYoung(at, now)) return `the last ask at ${short(head)} is less than 15 minutes old`
  return null
}

const askDue = (facts: Due, asks: Asks | null, bot: string, now: number, afterMs: number): string | null => askGates(facts, bot, now, afterMs) ?? askCount(facts.head, asksAt(asks, facts.head), now)

const resolveDue = (facts: Due, asks: Asks | null, bot: string, now: number): boolean => {
  const at = asksAt(asks, facts.head)
  return at.length >= MOST_ASKS && !lastAskYoung(at, now) && botStop(facts, bot) === null
}

const atWork = (facts: PrFacts): string | null => (lastOfEachBot(facts).some((body) => AT_WORK.test(body)) ? `a review bot's last comment says it is at work or has nothing to review at ${short(facts.head)}` : null)

export const settingOf = (tend: Tend, id: string): string => {
  const read = tend.setting(id, text)
  return read.kind === "value" ? read.value.trim() : ""
}

const nothing = (ref: PrRef, why: string): Wrote => wrote({ posted: null, done: `#${ref.number}: ${why}; nothing was posted` })

const claimed = (asks: Asks | null, head: string, now: number): Asks => ({ head, at: [...asksAt(asks, head), now] })

const released = (asks: Asks | null, head: string, now: number): Asks | null => (asks !== null && asks.head === head ? { head, at: asks.at.filter((one) => one !== now) } : asks)

export const askBot = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const ask = settingOf(tend, BOT_ASK)
  if (blank(ask)) return invalid(`${BOT_ASK} is empty: no comment asks the review bot for a review; the person sets it in settings`)
  const bot = botOf(ask)
  const afterMs = afterMsOf(tend)
  if (bot === null) return invalid(`${BOT_ASK} does not name one review bot with @; the person sets it in settings`)
  if (afterMs === null) return invalid(`the value chosen for ${NUDGE_AFTER} is not one of ${NUDGE_AFTER_MINUTES.join(", ")}; choose it again in settings`)
  const github = client(tend)
  const before = await fresh(github, ref)
  if (before.kind !== "found") return before
  const facts = before.facts
  const now = tend.world.clock.now()
  const stop = askGates(facts, bot, now, afterMs) ?? atWork(facts)
  if (stop !== null) return nothing(ref, stop)
  const claim = await change(tend, ref, (record) => {
    const why = askCount(facts.head, asksAt(record.asks, facts.head), now)
    return why === null ? { record: { ...record, asks: claimed(record.asks, facts.head, now) }, value: null } : { record, value: why }
  })
  if (claim.kind === "refused") return claim
  if (claim.value !== null) return nothing(ref, claim.value)
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: ask }))
  if (sent.kind === "read") return wrote({ posted: urlOf(sent.value), done: `Asked the review bot for a review on #${ref.number} at ${short(facts.head)}` })
  if (lost(sent.fault)) return wroteRefusal(sent.fault, ref, "the comment asking the review bot for a review")
  const given = await change(tend, ref, (record) => ({ record: { ...record, asks: released(record.asks, facts.head, now) }, value: null }))
  return given.kind === "refused" ? given : wroteRefusal(sent.fault, ref, "the comment asking the review bot for a review")
}

export const askedLetter = (held: Held, head: string, why: string): string => `The review bot was not asked for a review on ${held.link} at ${short(head)}: ${why}`

const dueOf = (facts: Due, record: PrRecord, bot: string, resolve: string, now: number, afterMs: number): string | null => {
  if (resolve !== "" && resolveDue(facts, record.asks, bot, now)) return RESOLVE_BOT
  return askDue(facts, record.asks, bot, now, afterMs) === null ? ASK_BOT : null
}

const resolved = (facts: PrFacts, record: PrRecord, resolve: string): boolean => record.nudged === facts.head || (resolve !== "" && askedSince(facts, resolve))

const calledOf = (facts: PrFacts, record: PrRecord, ask: string, resolve: string, now: number, afterMs: number): string | null => {
  const bot = botOf(ask)
  if (bot === null) return ASK_BOT
  if (atWork(facts) !== null || resolved(facts, record, resolve)) return null
  return dueOf(facts, record, bot, resolve, now, afterMs)
}

export const askOnClock = async (tend: Tend, held: Held, facts: PrFacts, record: PrRecord, ask: string, resolve: string): Promise<Outcome> => {
  const afterMs = afterMsOf(tend)
  if (afterMs === null || record.nudgeRefused === facts.head) return SETTLED
  const call = calledOf(facts, record, ask, resolve, tend.world.clock.now(), afterMs)
  if (call === null) return SETTLED
  return callOnClock(tend, held, facts.head, call, (why) => (call === ASK_BOT ? askedLetter(held, facts.head, why) : refusedLetter(held, facts.head, why)))
}
