import { expect, test } from "bun:test"

import type { ConversationTranscriptAnswer } from "tend"
import { MINUTE, testClock } from "tend/testing"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { planningClockOf } from "../time"
import { catchUpOf } from "./catch-up"
import { assignDouble, claimSignals, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, markDoubleEpochClosed, settleClaim, type DoubleClaimBook } from "./claims"
import { markNudged, markSilent, nudgeBodyOf, nudgeStepsOf, restOf, type DoubleRest } from "./nudge"

const startsAt = Date.parse("2026-09-21T12:00:00Z")
const clockOf = () => testClock({ startsAt })
const isoAt = (clock: ReturnType<typeof clockOf>, offset: number): string => new Date(clock.at(offset)).toISOString()
const feedOf = (clock: ReturnType<typeof clockOf>): DayWorkerFeed => {
  const worker: DayWorkerLifecycleFact = {
    slot: "one", sessionId: "worker-one", title: "Check decoder", work: "needs", ownNeeds: true,
    word: "waiting", hand: "Keep the decoder?", at: null, lifecycle: "resting", signalAt: isoAt(clock, MINUTE), children: [],
  }
  return { status: "fresh", at: clock.at(MINUTE), workers: [worker] }
}
const windowOf = (clock: ReturnType<typeof clockOf>) => ({ epoch: "afk-one", from: clock.now() })
const planningClock = () => planningClockOf({ zone: "Europe/Madrid" })
const stillWaiting = () => true

const handed = (clock: ReturnType<typeof clockOf>): { book: DoubleClaimBook; claimId: string; mail: string } => {
  const window = windowOf(clock)
  const book = assignDouble(claimSignals(EMPTY_DOUBLE_CLAIMS, feedOf(clock), window).book, "worker-one", window.epoch, "double-one")
  return { book, claimId: book.claims[0]!.id, mail: book.claims[0]!.mailBody }
}

const mail = (body: string) => ({ isMail: true, text: `[tend mail] Coordination messages delivered to this session.\n\nfrom station day · message 2\n${body}` })
const person = (text: string) => ({ isMail: false, text })
const rest = (inputs: DoubleRest["inputs"], isResting = true): ReadonlyMap<string, DoubleRest> => new Map([["double-one", { isResting, inputs }]])

test("a double resting on Day's mail with its claim open gets one nudge, worded as the ruling says, and never a second for that claim", async () => {
  const clock = clockOf()
  const window = windowOf(clock)
  const { book, claimId, mail: body } = handed(clock)
  const steps = nudgeStepsOf(book, window.epoch, new Set(), stillWaiting, rest([mail("mandate"), mail(body)]))
  expect(steps).toEqual([{ kind: "nudge", claimId, doubleId: "double-one", requestId: `double-nudge-${claimId}`,
    body: `You ended your turn without deciding claim ${claimId}: reply to the agent, hold the question, or record that nothing is needed.` }])
  await clock.advance(3 * MINUTE)
  const nudged = markNudged(book, claimId, isoAt(clock, 3 * MINUTE))
  await clock.advance(MINUTE)
  expect(markNudged(nudged, claimId, isoAt(clock, 4 * MINUTE))).toBe(nudged)
  expect(nudgeStepsOf(nudged, window.epoch, new Set(), stillWaiting, rest([mail("mandate"), mail(body)]))).toEqual([])
})

test("resting again after hearing the nudge, still undecided, the claim goes silent — once", async () => {
  const clock = clockOf()
  const window = windowOf(clock)
  const { book, claimId, mail: body } = handed(clock)
  await clock.advance(3 * MINUTE)
  const nudged = markNudged(book, claimId, isoAt(clock, 3 * MINUTE))
  const heard = rest([mail(body), mail(nudgeBodyOf(claimId))])
  expect(nudgeStepsOf(nudged, window.epoch, new Set(), stillWaiting, heard)).toEqual([{ kind: "silent", claimId }])
  await clock.advance(2 * MINUTE)
  const silent = markSilent(nudged, claimId, isoAt(clock, 5 * MINUTE))
  expect(nudgeStepsOf(silent, window.epoch, new Set(), stillWaiting, heard)).toEqual([])
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(silent)))).toEqual(silent)
})

test("no nudge while the double works, while the person talks with it, before it heard the claim, or once the claim is decided or answered", async () => {
  const clock = clockOf()
  const window = windowOf(clock)
  const { book, claimId, mail: body } = handed(clock)
  const none = (rests: ReadonlyMap<string, DoubleRest>, current = book, answered: ReadonlySet<string> = new Set()) => nudgeStepsOf(current, window.epoch, answered, stillWaiting, rests)
  expect(none(rest([mail(body)], false))).toEqual([])
  expect(none(rest([mail(body), person("What did you decide?")]))).toEqual([])
  expect(none(rest([mail("mandate")]))).toEqual([])
  expect(none(rest([mail(body)]), book, new Set([claimId]))).toEqual([])
  await clock.advance(2 * MINUTE)
  const held = settleClaim(book, { claimId, workerId: "worker-one", outcome: "held", question: "Keep it?", options: [], answer: "", reason: "Product call.", undo: "", reach: "product" }, "double-one", isoAt(clock, 2 * MINUTE))
  expect(none(rest([mail(body)]), held)).toEqual([])
  expect(nudgeStepsOf(book, window.epoch, new Set(), () => false, rest([mail(body)]))).toEqual([])
})

test("a nudge waiting for its rest does not say the nudge was ignored: the person's words after it keep the claim open but not silent", async () => {
  const clock = clockOf()
  const window = windowOf(clock)
  const { book, claimId, mail: body } = handed(clock)
  await clock.advance(3 * MINUTE)
  const nudged = markNudged(book, claimId, isoAt(clock, 3 * MINUTE))
  expect(nudgeStepsOf(nudged, window.epoch, new Set(), stillWaiting, rest([mail(body)]))).toEqual([])
  expect(nudgeStepsOf(nudged, window.epoch, new Set(), stillWaiting, rest([mail(body), mail(nudgeBodyOf(claimId)), person("Hold on.")]))).toEqual([])
})

test("Catch up's nothing-sent row waits for silence: not while the double works, not between the nudge and its next rest, then it waits on Brian", async () => {
  const clock = clockOf()
  const window = windowOf(clock)
  const feed = feedOf(clock)
  const { book, claimId } = handed(clock)
  const waiting = (current: DoubleClaimBook) => catchUpOf(current, [], feed, planningClock(), clock.now(), window.epoch).waiting
  expect(waiting(book)).toEqual([])
  await clock.advance(3 * MINUTE)
  const nudged = markNudged(book, claimId, isoAt(clock, 3 * MINUTE))
  expect(waiting(nudged)).toEqual([])
  await clock.advance(2 * MINUTE)
  expect(waiting(markSilent(nudged, claimId, isoAt(clock, 5 * MINUTE)))).toMatchObject([{ id: claimId, state: "waiting", reason: "Nothing has reached the worker yet." }])
  expect(waiting(markDoubleEpochClosed(book, "worker-one", window.epoch))).toMatchObject([{ id: claimId, state: "waiting" }])
})

test("a transcript reads as a rest: idle or exited, or a session not alive; Day's mail is told from the person's words by the daemon's sentinel", () => {
  const row = (role: "user" | "agent", text: string) => ({ item: { role, parts: [{ kind: "text" as const, text }] } })
  const transcript = (status: ConversationTranscriptAnswer["status"]) => ({ status, items: [row("user", "[tend mail] x\n\nhello"), row("agent", "ok"), row("user", "Brian here")] })
  expect(restOf(transcript("idle"), true)).toEqual({ isResting: true, inputs: [{ isMail: true, text: "[tend mail] x\n\nhello" }, { isMail: false, text: "Brian here" }] })
  expect(restOf(transcript("running"), true).isResting).toBe(false)
  expect(restOf(transcript("waiting"), true).isResting).toBe(false)
  expect(restOf(transcript("exited"), true).isResting).toBe(true)
  expect(restOf(transcript("running"), false).isResting).toBe(true)
})
