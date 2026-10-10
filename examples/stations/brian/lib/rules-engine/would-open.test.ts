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

test("wouldOpen skips unrelated leaves and no-op moves before evaluating them", () => {
  const seen: State[] = []
  const moves: Move<State>[] = [
    { name: "Unrelated", apply: (s) => ({ ...s, other: true }) },
    { name: "Unchanged", apply: (s) => s },
    { name: "Allow", apply: (s) => ({ ...s, allowed: true }) },
  ]
  const results = wouldOpen(initial, moves, (s) => { seen.push(s); return evaluate(s, [work], emptyLedger()) }, starts, ["allowed"], differingLeaves)
  expect(results).toEqual([{ moves: ["Allow"], diff: { ...emptyDiff, clearedChecks: ["allowed"] } }])
  expect(seen).toEqual([initial, { ...initial, allowed: true }])
})

test("wouldOpen returns single moves then pairs only among moves that do not open alone", () => {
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
  }, s, "me", emptyLedger(), at), starts, ["a", "b", "both", "third"], differingLeaves)
  expect(results.map((result) => result.moves)).toEqual([["Both"], ["A", "B"]])
  for (const result of results) expect(result.diff).toEqual({ ...emptyDiff, clearedChecks: ["ready"] })
})

test("wouldOpen does not search past two moves or offer moves when already starting or nothing is owed", () => {
  const state = { a: false, b: false, c: false }
  const moves: Move<typeof state>[] = [
    { name: "A", apply: (s) => ({ ...s, a: true }) },
    { name: "B", apply: (s) => ({ ...s, b: true }) },
    { name: "C", apply: (s) => ({ ...s, c: true }) },
  ]
  expect(wouldOpen(state, moves, (s) => evaluateObligations({
    checks: [rule<typeof state>("ready", "waiting", (s) => s.a && s.b && s.c)],
    obligations: () => ({ owed: [work], suspended: null }),
  }, s, "me", emptyLedger(), at), starts, ["a", "b", "c"], differingLeaves)).toEqual([])
  const allow: Move<State> = { name: "Allow", apply: (s) => ({ ...s, allowed: true }) }
  expect(wouldOpen(initial, [allow], (s) => evaluate(s, [], emptyLedger()), starts, ["allowed"], differingLeaves)).toEqual([])
  let evaluations = 0
  expect(wouldOpen({ ...initial, allowed: true }, [allow], (s) => { evaluations += 1; return evaluate(s, [work], emptyLedger()) }, starts, [], differingLeaves)).toEqual([])
  expect(evaluations).toBe(1)
})

test.each([
  { reads: [""], changed: ["allowed"], opens: true },
  { reads: ["allowed"], changed: [""], opens: true },
  { reads: ["memory"], changed: ["memory.mode"], opens: true },
  { reads: ["memory.mode"], changed: ["memory"], opens: true },
  { reads: ["memory.mode"], changed: ["memory.modes"], opens: false },
])("wouldOpen intersects dotted paths: %j", ({ reads, changed, opens }) => {
  const results = wouldOpen(initial, [{ name: "Allow", apply: (s) => ({ ...s, allowed: true }) }], (s) => evaluate(s, [work], emptyLedger()), starts, reads, () => changed)
  expect(results.map((result) => result.moves)).toEqual(opens ? [["Allow"]] : [])
})

test("a failing whole-subject read tries every move even when no changed leaf is reported", () => {
  const results = wouldOpen(initial, [{ name: "Allow", apply: s => ({ ...s, allowed: true }) }], s => evaluate(s, [work], emptyLedger()), starts, [""], () => [])
  expect(results.map(result => result.moves)).toEqual([["Allow"]])
})
