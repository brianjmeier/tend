import type { Tend } from "tend"

import type { PrFacts } from "../github/facts"
import { among, askedFor, dueOf, requestsNow, staleOf, type Asked } from "./asking"
import { gates, type GateName } from "./gates"
import { short } from "./landing"
import { afterMsOf, botLookOf, MOST_ASKS, RETRY_AFTER_MS, type BotLook } from "./nudge"
import type { PrRef } from "./reads"
import type { PrRecord } from "./record"
import { sameReviewer } from "./reviewers"
import type { Rulings } from "./rulings"

export type WaitTone = "plain" | "ok" | "warn" | "waits"

export const WAIT_TONES: readonly WaitTone[] = ["plain", "ok", "warn", "waits"]

export type Who = "you" | "person" | "bot" | "ci" | "tend" | "queue" | "draft"

export type Wait = { readonly who: Who; readonly tone: WaitTone; readonly short: string; readonly line: string; readonly then: string | null }

export type Looks = { readonly bot: BotLook | null; readonly asked: Asked }

const wait = (who: Who, tone: WaitTone, said: string, line: string, then: string | null): Wait => ({ who, tone, short: said, line, then })

const ORDINALS = ["1st", "2nd", "3rd"]

const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}th`

const minutes = (ms: number): number => Math.max(1, Math.ceil(ms / 60_000))

const botWait = (facts: PrFacts, look: BotLook, now: number): readonly Wait[] => {
  if (look.reviewed) return []
  const at = short(facts.head)
  const name = look.bot
  if (look.sent >= MOST_ASKS) return [wait("you", "waits", `${name} stuck: yours`, `${name} has not reviewed ${at}, and Tend's ${MOST_ASKS} asks there are used up.`, `Ask it once more, or merge without its review.`)]
  if (look.sent > 0) {
    const next = look.lastAt === null ? null : minutes(look.lastAt + RETRY_AFTER_MS - now)
    const again = look.sent + 1 > MOST_ASKS || next === null ? "" : ` It asks again in ${next} minutes if it stays silent.`
    return [wait("tend", "plain", `Tend asked ${name}`, `${name} has not reviewed ${at}. Tend asked it ${look.sent} of ${MOST_ASKS} times.`, `${again.trim()} Tend asks again after every push, so do not ask it yourself.`.trim())]
  }
  const when = look.stop === null ? "Tend asks it on its next look." : `Tend asks it once this no longer holds: ${look.stop}.`
  return [wait("tend", "plain", `Tend asks ${name}`, `${name} has not reviewed ${at}.`, `${when} Do not ask it yourself.`)]
}

const personWaits = (facts: PrFacts, asked: Asked, now: number, afterMs: number | null): readonly Wait[] => {
  const at = short(facts.head)
  const due = dueOf(facts, asked)
  const canAsk = requestsNow(facts, now, afterMs)
  const stale = staleOf(facts)
  const older = stale.flatMap((login): readonly Wait[] => {
    if (among(facts.requestedReviewers, login)) return [wait("person", "plain", `${login} re-requested`, `${login} reviewed an older head and is asked to review ${at}.`, "Tend asked again after the push; nothing else waits on it.")]
    if (among(asked.refused, login)) return []
    if (among(due, login)) return [wait("tend", "plain", `Tend re-requests ${login}`, `${login} reviewed an older head, not ${at}.`, canAsk ? "Tend asks again on its next look." : "Tend asks again once the checks allow it.")]
    return [wait("person", "plain", `${login}: older head`, `${login} reviewed an older head, not ${at}.`, null)]
  })
  const requested = facts.requestedReviewers
    .filter((login) => !among(stale, login) && !facts.reviews.some((review) => review.head === facts.head && sameReviewer(review.by.login, login)))
    .map((login) => wait("person", "plain", `${login} requested`, `${login} is asked to review ${at} and has not yet.`, null))
  return [...older, ...requested]
}

const GATE_WAIT: { readonly [G in Exclude<GateName, "ready">]: (facts: PrFacts, why: string) => Wait } = {
  readWhole: (_facts, why) => wait("tend", "plain", "reviews partly read", why, null),
  approved: (_facts, why) => wait("person", "plain", "needs approval", why, null),
  changesAnswered: (_facts, why) => wait("person", "warn", "changes asked", why, null),
  ciGreen: (facts, why) => (facts.ci === "red" ? wait("ci", "warn", "CI red", why, "Its holder is told what failed.") : wait("ci", "plain", facts.ci === "running" ? "CI running" : "no CI yet", why, null)),
  noConflict: (facts, why) => (facts.mergeable === "CONFLICTING" ? wait("tend", "warn", `conflicts with ${facts.baseRef}`, why, "Its holder owes a rebase.") : wait("tend", "plain", "checking conflicts", why, null)),
  unstacked: (_facts, why) => wait("tend", "plain", "stacked", why, null),
  notAdr: (_facts, why) => wait("you", "waits", "ADR: yours", why, "You approve and merge it yourself."),
}

const gateWaits = (facts: PrFacts, rulings: Rulings, people: boolean): readonly Wait[] =>
  gates(facts, rulings).gates.flatMap((one) => (one.holds || one.gate === "ready" || (people && one.gate === "approved") ? [] : [GATE_WAIT[one.gate](facts, one.why)]))

const draftWaits = (facts: PrFacts, rulings: Rulings): readonly Wait[] => [
  wait("draft", "plain", "draft", "It is a draft.", "Nothing is asked of anyone until it is marked ready."),
  ...gates(facts, rulings).gates.flatMap((one) => (!one.holds && (one.gate === "ciGreen" || one.gate === "noConflict") ? [GATE_WAIT[one.gate](facts, one.why)] : [])),
]

const recordWaits = (record: PrRecord): readonly Wait[] => [
  ...(record.held === null ? [] : [wait("you", "waits", "held by you", "You hold it.", "It does not merge until you release it.")]),
  ...(record.gates.length === 0 ? [] : [wait("tend", "plain", "gated", `Its own gates wait: ${record.gates.map((one) => one.name).join(", ")}.`, null)]),
]

export const waitsOf = (facts: PrFacts, record: PrRecord, rulings: Rulings, looks: Looks, now: number, afterMs: number | null): readonly Wait[] => {
  if (facts.state !== "open") return []
  const held = recordWaits(record)
  if (facts.draft) return [...held, ...draftWaits(facts, rulings)]
  if (facts.queuePosition !== null) return [...held, wait("queue", "ok", `${ordinal(facts.queuePosition)} in queue`, `It is ${ordinal(facts.queuePosition)} in the merge queue.`, "It merges by itself.")]
  const bot = looks.bot === null ? [] : botWait(facts, looks.bot, now)
  const people = personWaits(facts, looks.asked, now, afterMs)
  return [...held, ...bot, ...people, ...gateWaits(facts, rulings, people.length > 0)]
}

export const looksOf = async (tend: Tend, ref: PrRef, facts: PrFacts): Promise<Looks> => ({ bot: await botLookOf(tend, ref, facts), asked: await askedFor(tend, ref) })

export const waitsNow = async (tend: Tend, ref: PrRef, facts: PrFacts, record: PrRecord, rulings: Rulings): Promise<readonly Wait[]> =>
  waitsOf(facts, record, rulings, await looksOf(tend, ref, facts), tend.world.clock.now(), afterMsOf(tend))
