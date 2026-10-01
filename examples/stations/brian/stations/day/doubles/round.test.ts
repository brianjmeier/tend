import { expect, test } from "bun:test"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { NO_ITEMS, type Items } from "../lib/published-items"
import { EMPTY_STATE } from "../memory"
import { planningClockOf } from "../time"
import { DOUBLE_STANDING_DECISIONS, doubleBriefOf, SPEC_TEXT_GAP } from "./brief"
import { answeredClaimsOf, catchUpOf } from "./catch-up"
import { claimBlockers, claimSignals, claimTicketSuggestions, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, markDoubleChanged, setAsideProposalsOf, settleClaim, type DoubleDecisionInput, type DoubleSignal } from "./claims"
import { doubleMandateOf } from "./dispatch"
import { escalationStep, escalationWaitOf, ESCALATION_WAIT_MS } from "./escalation"

const DOORS = { dayId: "day", workersId: "workers" }
const at = Date.parse("2026-09-21T12:00:00Z")
const window = { epoch: "afk-one", from: at }
const clock = planningClockOf({ zone: "Europe/Madrid" })
const fact = (changes: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: "slot-one", sessionId: "worker-one", title: "Decoder", work: "needs", ownNeeds: true, word: "waiting", hand: "Which decoder?", at: null,
  lifecycle: "resting", signalAt: "2026-09-21T12:01:00Z", inputRevision: 3, children: [], ...changes,
})
const feed: DayWorkerFeed = { status: "fresh", at: at + 60_000, workers: [fact()] }
const questionBook = () => {
  const book = claimSignals(EMPTY_DOUBLE_CLAIMS, feed, window).book
  return { ...book, claims: book.claims.map((claim) => ({ ...claim, doubleId: "double-one" })) }
}
const ticketBook = () => {
  const book = claimTicketSuggestions(EMPTY_DOUBLE_CLAIMS, [{ workerId: "worker-one", slot: "slot-one", workerTitle: "Decoder", at: at + 30_000, ticket: { kind: "goal", proposalId: "gp-1", title: "Rename the flag" } }], window).book
  return { ...book, claims: book.claims.map((claim) => ({ ...claim, doubleId: "double-one" })) }
}
const decision = (claim: DoubleSignal, over: Partial<DoubleDecisionInput>): DoubleDecisionInput => ({
  claimId: claim.id, workerId: claim.sessionId, outcome: "held", question: "Which decoder?", options: [], answer: "", reason: "It serves the Goal.", undo: "", reach: "local", ...over,
})
const RECORDED = "2026-09-21T12:03:00Z"

test("the approved mandate is the page's text: the work and its goal, never a person, a delegation, presence or a wait", () => {
  const mandate = doubleMandateOf(DOORS, "worker-one")
  expect(mandate.startsWith("You are continuing the work in one session: worker-one. An agent is working there toward a goal.")).toBe(true)
  expect(mandate).toContain("actions.day.doubleBrief gives you the ticket and its spec, the Goal this work serves, and the standing decisions that apply to it.")
  expect(mandate).toContain("actions.workers.readWorkerTranscript")
  expect(mandate).toContain("actions.day.fileProposalTicket for a north proposal or actions.day.fileGoalTicket for a Goal suggestion")
  expect(mandate).toContain("(Moneta: recall)")
  expect(mandate).not.toMatch(/Brian|delegat|presence|away|minute|while he|night/i)
})

test("claim mail speaks of the session and its goal, never of a delegate or a wait", () => {
  const [question] = questionBook().claims
  const [ticket] = ticketBook().claims
  expect(question!.mailBody).toContain("keep the work moving toward its goal")
  expect(ticket!.mailBody).toContain("First ask whether it needs a ticket at all")
  for (const mail of [question!.mailBody, ticket!.mailBody]) expect(mail).not.toMatch(/Brian|delegat|mandate|minute|away/i)
})

test("doubleBrief returns the ticket and its spec as Backlog publishes them, the Goal, and the standing decisions — a spec with no published text is a gap it names", () => {
  const items: Items = { ...NO_ITEMS, items: [{ kind: "ticket", id: "t-1", key: "ONE-1", title: "Wire the decoder", isDone: false, url: "https://tracker.test/ONE-1", repository: "tend", spec: "specced", specSessionId: "spec-1" }] }
  const state = {
    ...EMPTY_STATE,
    blocks: [{ id: "b-1", name: { kind: "ticket" as const, id: "t-1", key: "ONE-1", title: "Wire the decoder", source: "tracker", isDone: false }, start: 1, end: 2, reason: "", repository: "", goalId: "g-1" }],
    starts: [{ state: "started" as const, requestId: "r-1", slot: "slot-one", sessionId: "worker-one", via: "delegate" as const, block: "b-1", at: 1 }],
    goals: [{ id: "g-1", line: "Decode every frame", agreedAt: 1, revision: 1, history: [{ line: "Decode every frame", at: 1 }] }],
  }
  const brief = doubleBriefOf(state as never, feed, "worker-one", items)!
  expect(brief.ticket).toEqual({ kind: "ticket", key: "ONE-1", title: "Wire the decoder", url: "https://tracker.test/ONE-1", spec: { state: "specced", sessionId: "spec-1", text: null, gap: SPEC_TEXT_GAP } })
  const specs = { specs: [{ id: "t-1", key: "ONE-1", text: "## Spec\nDecode every frame.", isClipped: false }] }
  expect(doubleBriefOf(state as never, feed, "worker-one", items, specs)!.ticket?.spec).toEqual({ state: "specced", sessionId: "spec-1", text: "## Spec\nDecode every frame." })
  expect(brief.goal).toMatchObject({ line: "Decode every frame" })
  expect(brief.standingDecisions).toBe(DOUBLE_STANDING_DECISIONS)
  expect(DOUBLE_STANDING_DECISIONS.join("\n")).not.toMatch(/Brian/)
  expect(doubleBriefOf({ ...state, blocks: [{ ...state.blocks[0]!, name: { kind: "text" as const, line: "Notes", isResolving: false } }] } as never, feed, "worker-one", items)!.ticket).toBeNull()
})

test("a provisional decision is a choice, why and how to revisit it; it stands in Catch up for Stands or Change though nothing reached the worker", () => {
  const book = questionBook()
  const claim = book.claims[0]!
  expect(() => settleClaim(book, decision(claim, { outcome: "provisional", answer: "" }), "double-one", RECORDED)).toThrow("malformed")
  expect(() => settleClaim(book, decision(claim, { outcome: "provisional", answer: "Mock the decoder for now", undo: "" }), "double-one", RECORDED)).toThrow("malformed")
  const settled = settleClaim(book, decision(claim, { outcome: "provisional", answer: "Mock the decoder for now", reason: "The parser waits on it; a mock is cheap to swap.", undo: "Replace the mock once the format is agreed." }), "double-one", RECORDED)
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(settled))).decisions).toEqual(settled.decisions)
  const caughtUp = catchUpOf(settled, [], feed, clock, at + 5 * 60_000, window.epoch)
  expect(caughtUp.answered).toEqual([expect.objectContaining({ id: claim.id, state: "provisional", answer: "Mock the decoder for now", reason: "The parser waits on it; a mock is cheap to swap.", undo: "Replace the mock once the format is agreed." })])
  expect(caughtUp.waiting).toEqual([])
  expect(answeredClaimsOf(settled, [], DOORS)).toEqual(new Set([claim.id]))
})

test("folded and not needed settle only a ticket claim, with a reason; they take the suggestion off the open list, stay in Catch up, and Change brings it back", () => {
  const questions = questionBook()
  expect(() => settleClaim(questions, decision(questions.claims[0]!, { outcome: "folded" }), "double-one", RECORDED)).toThrow("malformed")
  const book = ticketBook()
  const claim = book.claims[0]!
  expect(() => settleClaim(book, decision(claim, { outcome: "not needed", reason: "" }), "double-one", RECORDED)).toThrow("malformed")
  expect(() => settleClaim(book, decision(claim, { outcome: "provisional", answer: "x", undo: "y" }), "double-one", RECORDED)).toThrow("malformed")
  const folded = settleClaim(book, decision(claim, { outcome: "folded", question: "Rename the flag?", reason: "A rename of the flag this PR touches belongs here." }), "double-one", RECORDED)
  expect(setAsideProposalsOf(folded)).toEqual(new Set(["gp-1"]))
  expect(catchUpOf(folded, [], feed, clock, at + 5 * 60_000, window.epoch).answered).toEqual([expect.objectContaining({ id: claim.id, state: "folded", question: 'Ticket suggested: "Rename the flag"', answer: "Folded into this pull request", reason: "A rename of the flag this PR touches belongs here." })])
  const notNeeded = settleClaim(book, decision(claim, { outcome: "not needed", reason: "The flag goes away next week." }), "double-one", RECORDED)
  expect(catchUpOf(notNeeded, [], feed, clock, at + 5 * 60_000, window.epoch).answered[0]).toMatchObject({ state: "not needed", answer: "Not needed" })
  const changed = markDoubleChanged(notNeeded, claim.id)
  expect(setAsideProposalsOf(changed)).toEqual(new Set())
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(changed))).changed).toEqual([claim.id])
})

test("Night is configuration: a held small question's default waits a minute by day and goes at once at night, in words that say neither", () => {
  const book = questionBook()
  const claim = book.claims[0]!
  const held = settleClaim(book, decision(claim, { proposedDefault: "Keep the old decoder.", inputRevision: 3 }), "double-one", RECORDED)
  const recorded = Date.parse(RECORDED)
  expect(escalationWaitOf(false)).toBe(ESCALATION_WAIT_MS)
  expect(escalationWaitOf(true)).toBe(0)
  expect(escalationStep(held, claim.id, feed, window.epoch, recorded, "workers", escalationWaitOf(false))).toEqual({ kind: "wait", until: recorded + ESCALATION_WAIT_MS })
  const night = escalationStep(held, claim.id, feed, window.epoch, recorded, "workers", escalationWaitOf(true))
  expect(night).toMatchObject({ kind: "send" })
  const day = escalationStep(held, claim.id, feed, window.epoch, recorded + ESCALATION_WAIT_MS, "workers", escalationWaitOf(false))
  if (night.kind !== "send" || day.kind !== "send") throw new Error("Expected the default to be sent.")
  expect(night.body).toBe(day.body)
  expect(night.body).not.toMatch(/minute|Brian|night|wait/i)
})

test("ruling 15: a new blocker on work running tonight anyway is claimed once for its double, as material, leaning towards a pause", () => {
  const blocker = { workerId: "worker-one", slot: "slot-one", workerTitle: "Decoder", at: at + 10_000, blocker: "Newly blocked by ONE-12." }
  const claimed = claimBlockers(EMPTY_DOUBLE_CLAIMS, [blocker], window)
  expect(claimed.added).toHaveLength(1)
  expect(claimed.added[0]).toMatchObject({ lifecycle: "blocker-appeared", blocker: "Newly blocked by ONE-12.", sessionId: "worker-one" })
  expect(claimed.added[0]!.mailBody).toContain('"Newly blocked by ONE-12."')
  expect(claimed.added[0]!.mailBody).toContain("leaning towards pausing")
  expect(claimed.added[0]!.mailBody).not.toMatch(/Brian|minute|away|night/i)
  expect(claimBlockers(claimed.book, [blocker], window).added).toEqual([])
  expect(claimBlockers(claimed.book, [{ ...blocker, blocker: "Newly blocked by ONE-12, ONE-14." }], window).added).toHaveLength(1)
  expect(claimBlockers(EMPTY_DOUBLE_CLAIMS, [blocker], undefined).added).toEqual([])
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(claimed.book))).claims).toEqual(claimed.book.claims)
})
