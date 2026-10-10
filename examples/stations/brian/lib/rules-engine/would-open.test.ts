import { expect, test } from "bun:test"
import { begin, complete, emptyLedger, evaluateObligations, minted, rule, type Ledger, type Obligation, type ObligationEvaluation } from "./index"
import { differingLeaves } from "./check"
import { diff, wouldOpen, type Move } from "./would-open"

type State = { allowed: boolean; safe: boolean; other: boolean }
const initial: State = { allowed: false, safe: true, other: false }
const at = { route: "lane", scope: "head" }
const evaluate = (state: State, owed: readonly Obligation[], ledger: Ledger) => evaluateObligations({
  checks: [rule<State>("allowed", "off", (s) => s.allowed), rule<State>("safe", "unsafe", (s) => s.safe)],
  obligations: () => ({ owed, suspended: null }),
}, state, "me", ledger, at)
const starts = (evaluation: ObligationEvaluation) => evaluation.decision.kind === "start" && evaluation.outstanding.length > 0
const work = { id: "work", reason: "work owed" }
const emptyDiff = { clearedChecks: [], newBlockers: [], newlyOwed: [], noLongerOwed: [], newlyAssigned: [], newlySatisfied: [] }

test("diff reports changed checks by name and outstanding, assigned and satisfied work by identity", () => {
  const old = { id: "old", reason: "old work" }
  const newWork = { id: "new", reason: "new work" }
  const assignedWork = { id: "assigned", reason: "assigned work" }
  const satisfiedWork = { id: "satisfied", reason: "satisfied work" }
  const before = evaluate(initial, [work, old, assignedWork, satisfiedWork], emptyLedger())
  const running = begin(emptyLedger(), { ...at, ids: [assignedWork.id] })
  const done = begin(running.state, { route: "other", scope: at.scope, ids: [satisfiedWork.id] })
  const ledger = { ...done.state, receipts: [{ route: at.route, generation: 0, scope: at.scope, id: satisfiedWork.id, assignmentId: done.assignment.id }] }
  const after = evaluate({ ...initial, allowed: true, safe: false }, [newWork, { ...work, reason: "same identity" }, assignedWork, satisfiedWork], ledger)
  after.checks.reverse()
  expect(diff(before, after)).toEqual({
    clearedChecks: ["allowed"], newBlockers: ["safe"],
    newlyOwed: [{ ...newWork, assignmentIds: [] }],
    noLongerOwed: [before.outstanding[1], before.outstanding[2], before.outstanding[3]],
    newlyAssigned: [{ ...assignedWork, assignmentIds: [running.assignment.id] }],
    newlySatisfied: [{ ...satisfiedWork, assignmentIds: [done.assignment.id] }],
  })
})

test("diff recognizes separately constructed mint identities and unchanged standings", () => {
  const before = evaluate(initial, [{ id: minted("manual:"), reason: "asked" }], emptyLedger())
  const after = evaluate(initial, [{ id: minted("manual:"), reason: "asked again" }], emptyLedger())
  expect(diff(before, after)).toEqual(emptyDiff)
})

test("diff follows a real assignment from outstanding to assigned to satisfied", () => {
  const before = evaluate(initial, [work], emptyLedger())
  const running = begin(emptyLedger(), { ...at, ids: [work.id] })
  const during = evaluate(initial, [work], running.state)
  const done = complete(running.state, { ...at, assignmentId: running.assignment.id })
  const after = evaluate(initial, [work], done)
  expect(diff(before, during)).toEqual({ ...emptyDiff, noLongerOwed: before.outstanding, newlyAssigned: during.assigned })
  expect(diff(during, after)).toEqual({ ...emptyDiff, newlySatisfied: after.satisfied })
})

test("wouldOpen offers opening moves without unrelated or unchanged moves", () => {
  const moves: Move<State>[] = [
    { name: "Unrelated", apply: (s) => ({ ...s, other: true }) },
    { name: "Unchanged", apply: (s) => s },
    { name: "Allow", apply: (s) => ({ ...s, allowed: true }) },
  ]
  const results = wouldOpen(initial, moves, (s) => evaluate(s, [work], emptyLedger()), starts, differingLeaves, 2)
  expect(results).toEqual([{ moves: ["Allow"], diff: { ...emptyDiff, clearedChecks: ["allowed"] } }])
})

test("wouldOpen returns single moves, then pairs that do not contain an opening set", () => {
  const state = { a: false, b: false, both: false, third: false }
  const moves: Move<typeof state>[] = [
    { name: "Both", apply: (s) => ({ ...s, both: true }) },
    { name: "A", apply: (s) => ({ ...s, a: true }) },
    { name: "B", apply: (s) => ({ ...s, b: true }) },
    { name: "Third", apply: (s) => ({ ...s, third: true }) },
  ]
  const results = wouldOpen(state, moves, (s) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.both || (s.a && s.b))],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at), starts, differingLeaves, 2)
  expect(results.map((result) => result.moves)).toEqual([["Both"], ["A", "B"]])
  for (const result of results) expect(result.diff).toEqual({ ...emptyDiff, clearedChecks: ["ready"] })
})

test("wouldOpen finds a sequence whose first move only matters because a later move needs it", () => {
  const state = { gate: false, key: false }
  const moves: Move<typeof state>[] = [
    { name: "Key", apply: (s) => (s.gate ? s : { ...s, key: true }) },
    { name: "Gate", apply: (s) => ({ ...s, gate: true }) },
  ]
  const results = wouldOpen(state, moves, (s) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.gate && s.key)],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at), starts, differingLeaves, 2)
  expect(results.map((result) => result.moves)).toEqual([["Key", "Gate"]])
})

test("wouldOpen stops at its depth and offers nothing when already starting or nothing is owed", () => {
  const state = { a: false, b: false, c: false }
  const moves: Move<typeof state>[] = [
    { name: "A", apply: (s) => ({ ...s, a: true }) },
    { name: "B", apply: (s) => ({ ...s, b: true }) },
    { name: "C", apply: (s) => ({ ...s, c: true }) },
  ]
  const threeOf = (s: typeof state) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.a && s.b && s.c)],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at)
  expect(wouldOpen(state, moves, threeOf, starts, differingLeaves, 2)).toEqual([])
  expect(wouldOpen(state, moves, threeOf, starts, differingLeaves, 3).map((result) => result.moves)).toEqual([["A", "B", "C"]])
  const allow: Move<State> = { name: "Allow", apply: (s) => ({ ...s, allowed: true }) }
  expect(wouldOpen(initial, [allow], (s) => evaluate(s, [], emptyLedger()), starts, differingLeaves, 2)).toEqual([])
  expect(wouldOpen({ ...initial, allowed: true }, [allow], (s) => evaluate(s, [work], emptyLedger()), starts, differingLeaves, 2)).toEqual([])
})

test("wouldOpen finds work created by a move when no check fails", () => {
  const state = { requested: false }
  const evaluationOf = (s: typeof state) => evaluateObligations({
    checks: [], obligations: () => ({ owed: s.requested ? [work] : [], suspended: null }),
  }, s, "me", emptyLedger(), at)
  const before = structuredClone(state)
  const results = wouldOpen(state, [{ name: "Request", apply: (s) => ({ ...s, requested: true }) }], evaluationOf, starts, differingLeaves, 2)
  expect(results).toEqual([{ moves: ["Request"], diff: { ...emptyDiff, newlyOwed: [{ ...work, assignmentIds: [] }] } }])
  expect(state).toEqual(before)
})

test("wouldOpen may repeat a move that changes the state again", () => {
  const state = { count: 0 }
  const evaluationOf = (s: typeof state) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.count === 2)],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at)
  expect(wouldOpen(state, [{ name: "Increment", apply: (s) => ({ count: s.count + 1 }) }], evaluationOf, starts, differingLeaves, 2).map((entry) => entry.moves)).toEqual([["Increment", "Increment"]])
})


test("opening coverage counts repeated moves", () => {
  const state = { count: 0, alternative: false }
  const evaluationOf = (s: typeof state) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.count === 2 || (s.count === 1 && s.alternative))],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at)
  const moves: Move<typeof state>[] = [
    { name: "Increment", apply: (s) => ({ ...s, count: s.count + 1 }) },
    { name: "Alternative", apply: (s) => ({ ...s, alternative: true }) },
  ]
  expect(wouldOpen(state, moves, evaluationOf, starts, differingLeaves, 2).map(entry => entry.moves)).toEqual([
    ["Increment", "Increment"], ["Increment", "Alternative"],
  ])
})
