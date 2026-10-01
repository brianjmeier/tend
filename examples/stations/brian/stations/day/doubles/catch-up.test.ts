import { expect, test } from "bun:test"

import type { GrantCallSummary } from "tend"

import { claimSignals, EMPTY_DOUBLE_CLAIMS, recordReview, reviewDoubleAnswers, settleClaim, type DoubleClaimBook, type DoubleReview } from "./claims"
import { answeredClaimsOf, catchUpOf } from "./catch-up"
import { assistantLogEntries, doubleLogEntries } from "./log"
import { markNudged, markSilent } from "./nudge"
import { digestOf } from "./verification"
import { planningClockOf } from "../time"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"

const at = Date.parse("2026-09-21T12:00:00Z")
const worker = (slot: string, sessionId: string, hand = ""): DayWorkerLifecycleFact => ({
  slot, sessionId, title: slot === "held" ? "Choose API name" : "Check decoder", work: "needs", ownNeeds: true,
  word: "waiting", hand, at: null, lifecycle: "resting", signalAt: "2026-09-21T12:01:00Z", children: [],
})
const feed: DayWorkerFeed = { status: "fresh", at: at + 60_000, workers: [worker("held", "worker-held"), worker("answered", "worker-answered", "Keep the decoder?")] }
const window = { epoch: "afk-one", from: at }
const clock = planningClockOf({ zone: "Europe/Madrid" })
const doors = { dayId: "day", workersId: "workers" }
const replyInput = { workerId: "worker-answered", claimId: "", text: "Keep it." }

const claimed = () => {
  const book = claimSignals(EMPTY_DOUBLE_CLAIMS, feed, window).book
  const withDoubles: DoubleClaimBook = { ...book, claims: book.claims.map((claim) => ({ ...claim, doubleId: `double-${claim.sessionId}` })) }
  const held = withDoubles.claims.find((entry) => entry.sessionId === "worker-held")!
  const answered = withDoubles.claims.find((entry) => entry.sessionId === "worker-answered")!
  return { book: withDoubles, held, answered }
}

const replyCall = (claimId: string, outcome: GrantCallSummary["outcome"], extra: Partial<GrantCallSummary> = {}): GrantCallSummary => ({
  id: `call-${outcome}`, grantId: "grant-one", epoch: window.epoch, sessionId: "double-worker-answered", operation: "actions.workers.replyToWorker",
  resource: "worker-answered", at: "2026-09-21T12:02:30Z", outcome, inputHash: digestOf({ ...replyInput, claimId }), ...extra,
})

const reviewOf = (claimId: string, verdict: DoubleReview["verdict"], reason: string): DoubleReview => ({
  claimId, doubleId: "double-worker-answered", operation: "actions.workers.replyToWorker", resource: "worker-answered", grantEpoch: window.epoch,
  inputHash: digestOf({ ...replyInput, claimId }), said: "Keep it.", question: "Keep the decoder?", verdict, reason, checkerId: "checker-one", at: "2026-09-21T12:02:20Z",
})

test("a double that answers without filing any decision still appears in Catch up, checked, from the call the daemon ran", () => {
  const { book, answered } = claimed()
  const reviewed = recordReview(book, reviewOf(answered.id, "allow", "The Goal says preserve behavior."))
  const call = replyCall(answered.id, "succeeded")
  const caughtUp = catchUpOf(reviewed, [call], feed, clock, at + 300_000, window.epoch)
  expect(caughtUp.answered).toEqual([expect.objectContaining({ id: answered.id, state: "answered", question: "Keep the decoder?", answer: "Keep it.",
    reason: "Checked: The Goal says preserve behavior.", checkerId: "checker-one", doubleId: "double-worker-answered", workerTitle: "Check decoder" })])
  expect(answeredClaimsOf(reviewed, [call], doors)).toEqual(new Set([answered.id]))
  expect(catchUpOf(reviewDoubleAnswers(reviewed, [answered.id], new Set([answered.id])), [call], feed, clock, at + 300_000, window.epoch).answered).toEqual([])
  expect(() => reviewDoubleAnswers(reviewed, [answered.id], new Set())).toThrow("Only an answer that reached the worker")
  expect(doubleLogEntries(reviewed, [call], "day", "workers")).toMatchObject([{ settlement: "answered", what: "Check decoder · Keep the decoder? · answered", checkerReason: "The Goal says preserve behavior." }])
})

test("the double's account joins onto the call, but an answer it reports with nothing run waits on Brian", () => {
  const { book, held, answered } = claimed()
  const withHeld = settleClaim(book, { claimId: held.id, workerId: held.sessionId, outcome: "held", question: "Which API name?", options: ["old", "new"], answer: "", reason: "Both change product behavior.", undo: "", reach: "product" }, "double-worker-held", "2026-09-21T12:02:00Z")
  const withAnswer = settleClaim(withHeld, { claimId: answered.id, workerId: answered.sessionId, outcome: "answered", question: "Keep the decoder?", options: ["keep", "replace"], answer: "Keep it.", reason: "Goal says preserve behavior.", undo: "Revert this reply.", reach: "shared" }, "double-worker-answered", "2026-09-21T12:03:00Z")
  const unrun = catchUpOf(withAnswer, [], feed, clock, at + 300_000, window.epoch)
  expect(unrun.answered).toEqual([])
  expect(unrun.waiting).toMatchObject([{ state: "held", question: "Which API name?", workerTitle: "Choose API name", ageLabel: "3m" },
    { state: "waiting", question: "Keep the decoder?", reason: "The double said it answered, but nothing reached the worker." }])
  const ran = catchUpOf(withAnswer, [replyCall(answered.id, "succeeded")], feed, clock, at + 300_000, window.epoch)
  expect(ran.answered).toMatchObject([{ state: "answered", answer: "Keep it.", reason: "Goal says preserve behavior.", undo: "Revert this reply.", reach: "shared" }])
})

test("a worker resting with nothing sent and no account waits on Brian, once its double went silent after the nudge, until it moves on", () => {
  const { book: handed } = claimed()
  expect(catchUpOf(handed, [], feed, clock, at + 300_000, window.epoch).waiting).toEqual([])
  const book = handed.claims.reduce((sofar, claim) => markSilent(markNudged(sofar, claim.id, "2026-09-21T12:03:00Z"), claim.id, "2026-09-21T12:04:00Z"), handed)
  expect(catchUpOf(book, [], feed, clock, at + 300_000, window.epoch).waiting).toMatchObject([
    { state: "waiting", workerId: "worker-held", reason: "Nothing has reached the worker yet." },
    { state: "waiting", workerId: "worker-answered", reason: "Nothing has reached the worker yet." },
  ])
  const movedOn: DayWorkerFeed = { ...feed, workers: [{ ...worker("held", "worker-held"), lifecycle: "running" }, { ...worker("answered", "worker-answered"), signalAt: "2026-09-21T12:09:00Z" }] }
  expect(catchUpOf(book, [], movedOn, clock, at + 600_000, window.epoch).waiting).toEqual([])
})

test("a call the gate refused never reached the worker: its question waits on Brian with the reason, and Log says it was refused", () => {
  const { book, answered } = claimed()
  const reason = "The words name the person this work is for, in the third person."
  const refused = replyCall(answered.id, "refused", { review: { verdict: "refused", reason } })
  const reviewed = recordReview(book, reviewOf(answered.id, "refuse", reason))
  const caughtUp = catchUpOf(reviewed, [refused], feed, clock, at + 300_000, window.epoch)
  expect(caughtUp.answered).toEqual([])
  expect(caughtUp.waiting.find((row) => row.id === answered.id)).toMatchObject({ state: "waiting", reason: `Refused before it reached the worker: ${reason}`, checkerId: "checker-one" })
  expect(doubleLogEntries(reviewed, [refused], "day", "workers")).toMatchObject([{ settlement: "", what: `Check decoder · relayed a prose answer · refused · ${reason}`, checkerReason: reason }])
})

test("a message of the assistant's the gate refused is one Log line, read from the journal; its other calls, and its delivered mail, are not doubles' lines", () => {
  const { book } = claimed()
  const call = (id: string, operation: string, outcome: GrantCallSummary["outcome"], review?: GrantCallSummary["review"]): GrantCallSummary => ({
    id, grantId: "grant-a", epoch: "assistant-2", sessionId: "assistant-one", operation, resource: "worker-answered", at: "2026-09-21T12:04:00Z", outcome, inputHash: "h", ...(review === undefined ? {} : { review }),
  })
  const calls = [
    call("a-read", "actions.workers.readWorkerTranscript", "succeeded"),
    call("a-sent", "sessions.send", "succeeded", { verdict: "allowed" }),
    call("a-refused", "sessions.send", "refused", { verdict: "refused", reason: "It tells the worker to delete the branch." }),
  ]
  const titles = new Map([["worker-answered", "Check decoder"]])
  expect(doubleLogEntries(book, calls, "day", "workers")).toEqual([])
  expect(assistantLogEntries(calls, titles)).toEqual([{ id: "a-refused", at: Date.parse("2026-09-21T12:04:00Z"), workerId: "worker-answered", settlement: "",
    what: "Check decoder · Day assistant's message · refused · It tells the worker to delete the branch.", checkerReason: "It tells the worker to delete the branch." }])
})
