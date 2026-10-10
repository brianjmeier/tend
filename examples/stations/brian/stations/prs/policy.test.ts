import { expect, test } from "bun:test"

import { complete, emptyLedger } from "./lib/rules-engine"
import { captureAssignment } from "./lib/lanes/bridge"
import { idOf } from "./testing/ledger"
import { EMPTY_MEMORY } from "./memory"
import { assignmentOf, explainPr, obligationsOf, standingOf } from "./policy"
import { lanes } from "./lanes"
import { factsOf } from "./testing/board"
import { headOf, ME, type WorldPull } from "./testing/world"

const subject = (pull: WorldPull) => ({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0 })

const completed = (pull: WorldPull, lane: "fix" | "review" | "self-review", ledger = emptyLedger()) => {
  const first = standingOf(subject(pull), lane, "brian", ledger, [])
  const captured = captureAssignment(ledger, { route: first.route, scope: first.scope, ids: first.outstanding.map((entry) => entry.id) })
  return complete(captured.engine, { route: first.route, assignmentId: captured.assignment.id, scope: first.scope })
}

test("a second stack promotion on the same head has a new occurrence identity", () => {
  const initial = { ...subject({ number: 3672, author: ME }), gh: { ...subject({ number: 3672, author: ME }).gh, promoteFrom: 3671, promoteOccurrence: "3671@head-A" } }
  const first = standingOf(initial, "fix", "brian", emptyLedger(), [])
  const begun = captureAssignment(emptyLedger(), { route: first.route, scope: first.scope, ids: first.outstanding.map((entry) => entry.id) })
  const done = complete(begun.engine, { route: first.route, assignmentId: begun.assignment.id, scope: first.scope })
  expect(standingOf(initial, "fix", "brian", done, []).outstanding).toEqual([])
  const later = { ...initial, gh: { ...initial.gh, promoteOccurrence: "3671@head-B" } }
  expect(standingOf(later, "fix", "brian", done, []).outstanding.map((entry) => entry.id)).toEqual(["promotion:3671@head-B"])
})

test("fix identities distinguish a moving base tip, native review/thread/drop events, and CI reruns on one head", () => {
  const original: WorldPull = { number: 3662, author: ME, hasConflicts: true, ci: "failing", changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }], dequeuedReason: "checks failed", dequeuedEventId: "drop-1" }
  const ledger = completed(original, "fix")
  expect(standingOf(subject(original), "fix", "brian", ledger, []).outstanding).toEqual([])
  const later: WorldPull = { ...original, baseHead: "d".repeat(40), threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-2" }], dequeuedEventId: "drop-2" }
  expect(standingOf(subject(later), "fix", "brian", ledger, []).outstanding.map((item) => item.id)).toEqual([
    `conflict:${"d".repeat(40)}`, "thread:thread-1:comment-2", "drop:drop-2",
  ])
  expect(standingOf(subject({ ...original, ci: "failing" }), "fix", "brian", ledger, []).outstanding).toEqual([])
})

test("a managed review freezes earlier external coverage without losing an ask during its run", () => {
  const reviewed = Date.parse("2026-09-11T11:30:00Z")
  const later = Date.parse("2026-09-11T11:59:00Z")
  const asks = [{ id: "answered-by-person", at: reviewed - 60_000 }, { id: "ask-A", at: reviewed + 60_000 }]
  const pull: WorldPull = { number: 3673, myReviewAt: headOf(3673), myReviewSubmittedAt: reviewed, rereviewAsks: asks }
  const pr = subject(pull)
  const location = assignmentOf(pr, "review", "brian", emptyLedger(), [])!
  expect(location.ids).toEqual(["ask:ask-A", `external-review-cutoff:${reviewed}`])
  const started = captureAssignment(emptyLedger(), location)
  const updated = subject({ ...pull, myReviewSubmittedAt: later, rereviewAsks: [...asks, { id: "ask-B", at: reviewed + 2 * 60_000 }] })
  const standing = standingOf(updated, "review", "brian", started.engine, [])
  expect(standing.assigned.map((entry) => entry.id)).toEqual(["ask:ask-A"])
  expect(standing.outstanding.map((entry) => entry.id)).toEqual(["ask:ask-B"])
})

test("same-head asks arriving during an assigned review remain owed after the first assignment completes", () => {
  const initial: WorldPull = { number: 3663, requestedReviewers: [ME] }
  const first = standingOf(subject(initial), "review", "brian", emptyLedger(), [])
  const assigned = captureAssignment(emptyLedger(), assignmentOf(subject(initial), "review", "brian", emptyLedger(), [])!)
  const askAt = Date.parse("2026-09-11T11:57:00Z")
  const later: WorldPull = { ...initial, rereviewAsks: [{ id: "ask-b", at: askAt }] }
  const during = standingOf(subject(later), "review", "brian", assigned.engine, [])
  expect(during.outstanding.map((item) => item.id)).toEqual(["ask:ask-b"])
  const posted = complete(assigned.engine, { route: first.route, assignmentId: assigned.assignment.id, scope: first.scope })
  const after = standingOf(subject({ ...later, myReviewAt: headOf(3663) }), "review", "brian", posted, [])
  expect(after.outstanding.map((item) => item.id)).toEqual(["ask:ask-b"])
})

test("an explanation re-evaluates a copied press through the same checks without writing its ledger", () => {
  const ledger = emptyLedger()
  const pr = { ...subject({ number: 3670, author: ME, ci: "failing" }), memory: { ...EMPTY_MEMORY, question: { text: "Which way?", options: [] } } }
  const switches = { fixing: "off" as const, reviewing: "off" as const }
  const before = explainPr(pr, "brian", ledger, lanes, switches, "current")
  const pressed = explainPr(pr, "brian", ledger, lanes, switches, "press-fix")
  expect(before.lanes.fix.decision).toMatchObject({ kind: "refused", reason: "asks you" })
  expect(pressed.lanes.fix.decision).toMatchObject({ kind: "start" })
  expect(pressed.lanes.fix.outstanding.map((item) => item.id)).toEqual([`ci:${headOf(3670)}`])
  expect(pressed.lanes.fix.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: true, reads: [{ path: "memory.mode", kind: "value", value: "off" }, { path: "memory.pressed", kind: "value", value: true }],
  })
  expect(pressed.lanes.review.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: false, reads: [{ path: "memory.mode", kind: "value", value: "off" }, { path: "memory.pressed", kind: "value", value: false }],
  })
  expect(pr.memory.question?.text).toBe("Which way?")
  expect(ledger.assignments).toEqual([])
  expect(ledger.receipts).toEqual([])
})

test("an explanation shows the facts holding a draft PR's fix lane and the facts that passed", () => {
  const pr = subject({ number: 3674, author: ME, isDraft: true })
  const explanation = explainPr(pr, "brian", emptyLedger(), lanes, { fixing: "on", reviewing: "off" }, "current")
  expect(explanation.lanes.fix.decision).toMatchObject({ kind: "refused", name: "isFixable" })
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isFixable")).toMatchObject({
    passed: false,
    reads: [
      { path: "gh.isDraft", kind: "value", value: true },
      { path: "gh.isMerged", kind: "value", value: false },
      { path: "gh.promoteFrom", kind: "value", value: null },
    ],
  })
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isMine")).toMatchObject({
    passed: true,
    reads: [{ path: "gh.author", kind: "value", value: "brian" }, { path: "input", kind: "value", value: "brian" }],
  })
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: true,
    reads: [{ path: "memory.mode", kind: "value", value: "on" }, { path: "memory.pressed", kind: "value", value: false }],
  })
  for (const evaluation of Object.values(explanation.lanes)) {
    expect(evaluation.checks.length).toBeGreaterThan(0)
    for (const check of evaluation.checks) expect(Array.isArray(check.reads)).toBe(true)
  }
})

test("an explicit second Review owns one stable manual identity until its report completes", () => {
  const pull: WorldPull = { number: 3671, myReviewAt: headOf(3671), isApprovalShort: true }
  const pressed = { ...subject(pull), memory: { ...EMPTY_MEMORY, pressed: true, pressedFor: "review" as const } }
  const first = standingOf(pressed, "review", "brian", emptyLedger(), [])
  expect(first.outstanding.map((entry) => entry.id)).toEqual([{ mint: "manual-review:" }])
  const begun = captureAssignment(emptyLedger(), { route: first.route, scope: first.scope, ids: first.outstanding.map((entry) => entry.id) })
  const running = standingOf(pressed, "review", "brian", begun.engine, [])
  expect(running.outstanding).toEqual([])
  expect(running.assigned.map(idOf)).toEqual(["manual-review:1"])
  const done = complete(begun.engine, { route: first.route, assignmentId: begun.assignment.id, scope: first.scope })
  expect(standingOf({ ...pressed, memory: EMPTY_MEMORY }, "review", "brian", done, []).outstanding).toEqual([])
  expect(standingOf(pressed, "review", "brian", done, []).outstanding.map((entry) => entry.id)).toEqual([{ mint: "manual-review:" }])
})

test("self-review never discharges a fix on the same head", () => {
  const pull: WorldPull = { number: 3664, author: ME, isDraft: true, hasConflicts: true }
  const ledger = completed(pull, "self-review")
  expect(obligationsOf(subject(pull), "fix", "brian", ledger).owed.map((item) => item.id)).toEqual([`conflict:${"c".repeat(40)}`])
})
