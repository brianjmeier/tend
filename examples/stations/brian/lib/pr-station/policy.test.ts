import { NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"
import { expect, test } from "bun:test"

import { complete, doesPass, emptyLedger, traceRule } from "../rules-engine"
import { captureAssignment } from "../lanes/bridge"
import { idOf } from "./testing/ledger"
import { EMPTY_MEMORY, type LaneName, type Memory, type PullRequest, type Review } from "./memory"
import { assignmentOf, explainPr, obligationsOf, standingOf } from "./policy"
import { selfReviewLane } from "./lanes"
import { ALL_LANES as lanes } from "./second-pass"
import { asSeenBy } from "../lanes/lane"
import { factsOf } from "./testing/board"
import { headOf, ME, type WorldPull } from "./testing/world"
import { doesOweFix, isParentNotOwingFix } from "./rules"

const subject = (pull: WorldPull) => ({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS })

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

test("fix identities distinguish a moving base tip, native review/thread events, and CI reruns on one head; a queue drop is the verdict's, not the fix's", () => {
  const original: WorldPull = { number: 3662, author: ME, hasConflicts: true, ci: "failing", changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }], dequeuedReason: "checks failed", dequeuedEventId: "drop-1" }
  const ledger = completed(original, "fix")
  expect(standingOf(subject(original), "fix", "brian", ledger, []).outstanding).toEqual([])
  const later: WorldPull = { ...original, baseHead: "d".repeat(40), threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-2" }], dequeuedEventId: "drop-2" }
  expect(standingOf(subject(later), "fix", "brian", ledger, []).outstanding.map((item) => item.id)).toEqual([
    `conflict:${"d".repeat(40)}`, "thread:thread-1:comment-2",
  ])
  expect(standingOf(subject({ ...original, ci: "failing" }), "fix", "brian", ledger, []).outstanding).toEqual([])
})

test("fix admission and parent waits read the obligation events", () => {
  const parent = subject({ number: 3662, author: ME, changesRequestedBy: ["reviewer-alpha"] })
  const child = { ...subject({ number: 3663, author: ME, ci: "failing" }), parent }
  expect(doesPass([doesOweFix], parent, ME)).toBe(true)
  expect(doesPass([isParentNotOwingFix], child, ME)).toBe(false)
  const fixReads = traceRule(doesOweFix, parent, ME).reads.map(read => read.path)
  expect(fixReads).toContain("gh.changeRequestsAtHead")
  expect(fixReads).not.toContain("gh.hasChangesRequested")
  expect(traceRule(isParentNotOwingFix, child, ME).reads.map(read => read.path)).toContain("parent.gh.changeRequestsAtHead")
  expect(obligationsOf(parent, "fix", ME, emptyLedger()).owed.map(entry => entry.reason)).toEqual(["changes requested"])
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

test("Fixing off explains exactly the two moves that open a fix with failing CI", () => {
  const ledger = emptyLedger()
  const pr = subject({ number: 3670, author: ME, ci: "failing" })
  const switches = { fixing: "off" as const, reviewing: "off" as const }
  const before = structuredClone({ pr, switches, ledger })
  const fix = explainPr(pr, "brian", ledger, lanes, switches).lanes.fix
  expect(fix.decision).toMatchObject({ kind: "refused", name: "isAllowed" })
  expect(fix.outstanding.map((item) => item.id)).toEqual([`ci:${headOf(3670)}`])
  expect(fix.wouldOpen).toEqual(["Fixing on", "Press Fix"].map((name) => ({
    moves: [name], diff: { clearedChecks: ["isAllowed"], newBlockers: [], newlyOwed: [], noLongerOwed: [], newlyAssigned: [], newlySatisfied: [] },
  })))
  expect({ pr, switches, ledger }).toEqual(before)
})

test("CI green leaves no fix to open, and an already starting fix offers no moves", () => {
  const green = subject({ number: 3670, author: ME, ci: "green" })
  expect(explainPr(green, "brian", emptyLedger(), lanes, { fixing: "off", reviewing: "off" }).lanes.fix.wouldOpen).toEqual([])
  const red = subject({ number: 3670, author: ME, ci: "failing" })
  expect(explainPr(red, "brian", emptyLedger(), lanes, { fixing: "on", reviewing: "off" }).lanes.fix.wouldOpen).toEqual([])
})

test("a pressed explanation names skipped checks and records only the press for them", () => {
  const pr = { ...subject({ number: 3670, author: ME, ci: "failing" }), memory: { ...EMPTY_MEMORY, pressed: true, pressedFor: "fix" as const } }
  const explanation = explainPr(pr, "brian", emptyLedger(), lanes, { fixing: "off", reviewing: "off" })
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: true, skipped: "press", reads: [{ path: "memory.pressed", kind: "value", value: true }],
  })
  expect(explanation.lanes.fix.decision).toEqual({ kind: "start" })
})

test("an explanation can clear a question with Press Fix without writing the PR or ledger", () => {
  const ledger = emptyLedger()
  const pr = { ...subject({ number: 3670, author: ME, ci: "failing" }), memory: { ...EMPTY_MEMORY, question: { text: "Which way?", options: [] } } }
  const explanation = explainPr(pr, "brian", ledger, lanes, { fixing: "off", reviewing: "off" })
  expect(explanation.lanes.fix.decision).toMatchObject({ kind: "refused", reason: "asks you" })
  expect(explanation.lanes.fix.wouldOpen).toEqual([["Press Fix"], ["Fixing on", "Press Review"]].map((moves) => ({
    moves, diff: { clearedChecks: ["hasNoOpenQuestion", "isAllowed"], newBlockers: [], newlyOwed: [], noLongerOwed: [], newlyAssigned: [], newlySatisfied: [] },
  })))
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: false, reads: [{ path: "gh.head", kind: "value", value: subject({ number: 3670 }).gh.head }, { path: "memory.acted.rebase", kind: "absent" }, { path: "memory.mode", kind: "value", value: "off" }, { path: "memory.pressed", kind: "value", value: false }],
  })
  expect(explanation.lanes.review.checks.find((check) => check.name === "isAllowed")).toMatchObject({
    passed: false, reads: [{ path: "memory.mode", kind: "value", value: "off" }, { path: "memory.pressed", kind: "value", value: false }],
  })
  expect(pr.memory.question?.text).toBe("Which way?")
  expect(ledger.assignments).toEqual([])
  expect(ledger.receipts).toEqual([])
})

test("my self-review starts with no move, and Press Review opens another author's review, including new manual work", () => {
  const own = subject({ number: 3670, author: ME })
  const mine = explainPr(own, "brian", emptyLedger(), lanes, { fixing: "off", reviewing: "off" })
  expect(mine.lanes["self-review"].decision).toEqual({ kind: "start" })
  expect(mine.lanes["self-review"].wouldOpen).toEqual([])
  expect(mine.lanes.review.wouldOpen).toEqual([])
  const other = subject({ number: 3671, requestedReviewers: [ME] })
  const theirs = explainPr(other, "brian", emptyLedger(), lanes, { fixing: "off", reviewing: "off" })
  expect(theirs.lanes.review.wouldOpen.map((entry) => entry.moves)).toEqual([["Reviewing on"], ["Press Review"]])
  expect(theirs.lanes.review.wouldOpen[1]!.diff.newlyOwed).toEqual([{ id: { mint: "manual-review:" }, reason: "you asked for another review", assignmentIds: [] }])
})

test("an explanation shows the facts holding a draft PR's fix lane and the facts that passed", () => {
  const pr = subject({ number: 3674, author: ME, isDraft: true })
  const explanation = explainPr(pr, "brian", emptyLedger(), lanes, { fixing: "on", reviewing: "off" })
  expect(explanation.lanes.fix.decision).toMatchObject({ kind: "refused", name: "isFixable" })
  expect(explanation.lanes.fix.checks.find((check) => check.name === "isFixable")).toMatchObject({
    passed: false,
    reads: [
      { path: "gh.hasConflicts", kind: "value", value: false },
      { path: "gh.isDraft", kind: "value", value: true },
      { path: "gh.isMerged", kind: "value", value: false },
      { path: "gh.promoteFrom", kind: "value", value: null },
     
      { path: "memory.pressed", kind: "value", value: false },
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

const bound = (phase: "running" | "ready" | "completed") => {
  const fix = captureAssignment(emptyLedger(), { route: "pr:3044:fix", scope: headOf(3044), ids: ["manual-fix:1"] })
  const memory: Memory = { ...EMPTY_MEMORY, pressed: true, pressedFor: "fix", asked: true, sessions: { fix: { id: "s", running: false, heldBy: null, checkout: "/c", startedAt: 0, lastActiveAt: 0 } }, bindings: { fix: { sessionId: "s", assignmentId: fix.assignment.id, phase } } }
  return { pr: { ...subject({ number: 3044, author: ME }), memory }, ledger: fix.engine }
}

test("a self-review waits on a PR whose fix is bound and running, as either view reads it", () => {
  const { pr } = bound("running")
  expect(doesPass(selfReviewLane.rules, asSeenBy<PullRequest, Review, LaneName>(pr, "self-review", "on"), "brian")).toBe(false)
  expect(doesPass(selfReviewLane.rules, pr, "brian")).toBe(false)
})

test("a self-review no longer waits once the fix's binding has completed", () => {
  const { pr } = bound("completed")
  expect(doesPass(selfReviewLane.rules, asSeenBy<PullRequest, Review, LaneName>(pr, "self-review", "on"), "brian")).toBe(true)
})
