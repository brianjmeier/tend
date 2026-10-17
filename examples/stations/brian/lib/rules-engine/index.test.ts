import { describe, expect, test } from "bun:test"

import {
  abandon, begin, complete, continueCredit, decodeLedger, emptyLedger, evaluateObligations, evaluateSnapshot, reopen, revive, rule, wait,
  type ObligationPolicy,
} from "./index"

type Facts = { canAct: boolean; paused: boolean; obligations: { id: string; reason: string }[] }
type Input = { permitted: boolean }

const policy: ObligationPolicy<Facts, Input> = {
  checks: [
    rule<Facts, Input>("permitted", "not permitted", (_facts, input) => input.permitted),
    wait<Facts, Input>("awake", "paused", (facts) => !facts.paused),
    rule<Facts, Input>("available", "unavailable", (facts) => facts.canAct),
  ],
  obligations: (facts) => ({ owed: facts.obligations, suspended: null }),
}
const input = { permitted: true }
const facts = (...ids: string[]): Facts => ({ canAct: true, paused: false, obligations: ids.map((id) => ({ id, reason: `Work ${id}` })) })
const where = { route: "repair", scope: "head-1" }
const read = (state: ReturnType<typeof emptyLedger>, at = where, ...ids: string[]) => evaluateObligations(policy, facts(...ids), input, state, at)

const assigned = (state: ReturnType<typeof emptyLedger>, at: { route: string; scope: string }, ...ids: string[]) =>
  begin(state, { ...at, ids })

describe("snapshot policies", () => {
  test("a plain fact and input policy reports a pass or an ordered hold without a history", () => {
    const pass = evaluateSnapshot(policy.checks, facts("review"), input)
    expect(pass.decision).toEqual({ kind: "start" })
    expect(pass.checks.map((check) => [check.name, check.passed])).toEqual([["permitted", true], ["awake", true], ["available", true]])
    const held = evaluateSnapshot(policy.checks, { ...facts("review"), paused: true, canAct: false }, input)
    expect(held.decision).toEqual({ kind: "refused", name: "awake", reason: "paused", doesWait: true })
    expect(held.checks.map((check) => [check.name, check.passed])).toEqual([["permitted", true], ["awake", false], ["available", false]])
    expect(JSON.parse(JSON.stringify(held))).toEqual(held)
  })
})

describe("obligation history", () => {
  test("distinguishes outstanding, assigned and satisfied obligations with the same checks", () => {
    const initial = emptyLedger()
    expect(read(initial, where, "a", "b").outstanding.map((entry) => entry.id)).toEqual(["a", "b"])
    const first = assigned(initial, where, "a")
    const during = read(first.state, where, "a", "b")
    expect(during.assigned.map((entry) => entry.id)).toEqual(["a"])
    expect(during.outstanding.map((entry) => entry.id)).toEqual(["b"])
    expect(during.decision).toEqual({ kind: "start" })
    const completed = complete(first.state, { route: where.route, assignmentId: first.assignment.id, scope: where.scope })
    expect(read(completed, where, "a").decision).toEqual({ kind: "idle" })
    expect(read(completed, where, "a", "b").satisfied.map((entry) => entry.id)).toEqual(["a"])
    expect(read(completed, where, "a", "b").outstanding.map((entry) => entry.id)).toEqual(["b"])
  })

  test("a second assignment at a standing route+scope is refused", () => {
    const first = assigned(emptyLedger(), where, "a")
    expect(() => assigned(first.state, where, "b")).toThrow(`Assignment ${first.assignment.id} already stands at repair for head-1`)
    expect(assigned(first.state, { route: "repair", scope: "head-2" }, "b").assignment.scope).toBe("head-2")
    expect(assigned(first.state, { route: "review", scope: "head-1" }, "b").assignment.route).toBe("review")
    const completed = complete(first.state, { route: where.route, assignmentId: first.assignment.id, scope: where.scope })
    expect(assigned(completed, where, "b").assignment.status).toBe("assigned")
    const abandoned = abandon(first.state, { route: where.route, assignmentId: first.assignment.id, abandonedFor: "closed" })
    expect(assigned(abandoned, where, "a").assignment.status).toBe("assigned")
  })

  test("reopen then begin at the same route+scope passes and leaves the earlier generation's row assigned", () => {
    const first = assigned(emptyLedger(), where, "a")
    const again = assigned(reopen(first.state, "repair"), where, "a")
    expect(again.assignment.generation).toBe(1)
    expect(again.state.assignments.map((entry) => [entry.id, entry.generation, entry.status])).toEqual([[first.assignment.id, 0, "assigned"], [again.assignment.id, 1, "assigned"]])
    expect(() => assigned(again.state, where, "b")).toThrow("already stands")
  })

  test("a run freezes its captured IDs and reports accumulate within one scope", () => {
    const first = assigned(emptyLedger(), where, "a")
    const second = assigned(first.state, { route: where.route, scope: "head-0" }, "b")
    const a = complete(second.state, { route: where.route, assignmentId: first.assignment.id, scope: where.scope })
    expect(read(a, where, "a", "b", "c").outstanding.map((entry) => entry.id)).toEqual(["b", "c"])
    const b = complete(a, { route: where.route, assignmentId: second.assignment.id, scope: where.scope })
    expect(read(b, where, "a", "b", "c").satisfied.map((entry) => entry.id)).toEqual(["a", "b"])
    expect(read(b, where, "a", "b", "c").outstanding.map((entry) => entry.id)).toEqual(["c"])
    expect(b.assignments.map((entry) => entry.id)).toEqual([first.assignment.id, second.assignment.id])
  })

  test("retains credits across scope changes but applies only a matching scope and route", () => {
    const first = assigned(emptyLedger(), where, "a")
    const completed = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-1" })
    expect(read(completed, { route: "repair", scope: "head-2" }, "a").outstanding.map((entry) => entry.id)).toEqual(["a"])
    expect(read(completed, { route: "review", scope: "head-1" }, "a").outstanding.map((entry) => entry.id)).toEqual(["a"])
    expect(read(completed, where, "a").satisfied.map((entry) => entry.id)).toEqual(["a"])
  })

  test("reopen preserves prior receipts and cannot replay an older generation", () => {
    const first = assigned(emptyLedger(), where, "a")
    const completed = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-1" })
    const reopened = reopen(completed, "repair")
    expect(reopened.receipts).toEqual(completed.receipts)
    expect(read(reopened, where, "a").outstanding.map((entry) => entry.id)).toEqual(["a"])
    expect(continueCredit(reopened, { route: "repair", assignmentId: first.assignment.id, scope: "head-2" })).toBe(reopened)
    const again = assigned(reopened, where, "a")
    expect(again.assignment.id).not.toBe(first.assignment.id)
    expect(again.assignment.generation).toBe(1)
  })

  test("duplicate, delayed, unknown and wrong-route completions never credit other assignments", () => {
    const first = assigned(emptyLedger(), where, "a")
    const done = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-1" })
    const next = assigned(done, where, "b")
    expect(complete(next.state, { route: "review", assignmentId: next.assignment.id, scope: "head-1" })).toBe(next.state)
    expect(complete(next.state, { route: "repair", assignmentId: "absent", scope: "head-1" })).toBe(next.state)
    expect(complete(next.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-2" })).toBe(next.state)
    expect(read(next.state, where, "a", "b").assigned.map((entry) => entry.id)).toEqual(["b"])
    expect(read(next.state, where, "a", "b").satisfied.map((entry) => entry.id)).toEqual(["a"])
  })

  test("a known completed assignment explicitly carries only its frozen credit into a new scope", () => {
    const first = assigned(emptyLedger(), where, "a")
    const completed = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-1" })
    const continued = continueCredit(completed, { route: "repair", assignmentId: first.assignment.id, scope: "head-2" })
    const scope = { route: "repair", scope: "head-2" }
    expect(read(continued, scope, "a", "b").satisfied.map((entry) => entry.id)).toEqual(["a"])
    expect(read(continued, scope, "a", "b").outstanding.map((entry) => entry.id)).toEqual(["b"])
    expect(continueCredit(continued, { route: "repair", assignmentId: first.assignment.id, scope: "head-2" })).toBe(continued)
    expect(continued.assignments[0]!.completionScope).toBe("head-1")
  })

  test("completes at an explicit new scope without overwriting earlier receipts", () => {
    const first = assigned(emptyLedger(), where, "a")
    const earlier = assigned(first.state, { route: "repair", scope: "head-2" }, "b")
    const done = complete(earlier.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-2" })
    expect(done.assignments[0]!.scope).toBe("head-1")
    expect(read(done, { route: "repair", scope: "head-2" }, "a", "b").satisfied.map((entry) => entry.id)).toEqual(["a"])
    expect(read(done, { route: "repair", scope: "head-2" }, "a", "b").assigned.map((entry) => entry.id)).toEqual(["b"])
  })

  test("abandon releases frozen IDs without credit and rejects a late completion", () => {
    const first = assigned(emptyLedger(), where, "a")
    const abandoned = abandon(first.state, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "closed" })
    expect(abandoned.assignments[0]!.status).toBe("abandoned")
    expect(abandoned.assignments[0]!.ids).toEqual(["a"])
    expect(abandoned.receipts).toEqual([])
    expect(read(abandoned, where, "a").outstanding.map((entry) => entry.id)).toEqual(["a"])
    expect(abandon(abandoned, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "closed" })).toBe(abandoned)
    expect(complete(abandoned, { route: "repair", assignmentId: first.assignment.id, scope: where.scope })).toBe(abandoned)
    const next = assigned(abandoned, where, "a")
    expect(next.assignment.id).not.toBe(first.assignment.id)
    expect(read(next.state, where, "a").assigned[0]!.assignmentIds).toEqual([next.assignment.id])
    expect(complete(next.state, { route: "repair", assignmentId: first.assignment.id, scope: where.scope })).toBe(next.state)
    const restored = decodeLedger(JSON.parse(JSON.stringify(next.state)))
    expect(restored.assignments[0]!.status).toBe("abandoned")
    expect(read(restored, where, "a").assigned[0]!.assignmentIds).toEqual([next.assignment.id])
    expect(() => decodeLedger({ ...abandoned, assignments: [{ ...abandoned.assignments[0], completionScope: where.scope }] })).toThrow()
    expect(() => decodeLedger({ ...abandoned, receipts: [{ route: "repair", generation: 0, scope: where.scope, id: "a", assignmentId: first.assignment.id }] })).toThrow()
  })

  test("only an assignment the station gave up on comes back, and only while nothing stands in its place", () => {
    const first = assigned(emptyLedger(), where, "a")
    const givenUp = abandon(first.state, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "given-up" })
    const revived = revive(givenUp, { route: "repair", assignmentId: first.assignment.id })
    expect(revived.assignments[0]).toMatchObject({ status: "assigned", abandonedFor: null })
    const closed = abandon(first.state, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "closed" })
    expect(revive(closed, { route: "repair", assignmentId: first.assignment.id })).toBe(closed)
    const replaced = assigned(givenUp, where, "a").state
    expect(revive(replaced, { route: "repair", assignmentId: first.assignment.id })).toBe(replaced)
    const reopened = reopen(givenUp, "repair")
    expect(revive(reopened, { route: "repair", assignmentId: first.assignment.id })).toBe(reopened)
  })

  test("a ledger written before abandonments carried their cause reads each abandonment as closed", () => {
    const first = assigned(emptyLedger(), where, "a")
    const givenUp = abandon(first.state, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "given-up" })
    expect(decodeLedger(JSON.parse(JSON.stringify(givenUp))).assignments[0]!.abandonedFor).toBe("given-up")
    const { abandonedFor: _, ...older } = givenUp.assignments[0]!
    expect(decodeLedger({ ...givenUp, assignments: [older] }).assignments[0]!.abandonedFor).toBe("closed")
    expect(() => decodeLedger({ ...givenUp, assignments: [{ ...older, abandonedFor: "maybe" }] })).toThrow()
    expect(() => decodeLedger({ ...first.state, assignments: [{ ...first.state.assignments[0], abandonedFor: "given-up" }] })).toThrow()
  })

  test("a completed or wrong-route assignment cannot be abandoned", () => {
    const first = assigned(emptyLedger(), where, "a")
    expect(abandon(first.state, { route: "review", assignmentId: first.assignment.id, abandonedFor: "closed" })).toBe(first.state)
    expect(abandon(first.state, { route: "repair", assignmentId: "unknown", abandonedFor: "closed" })).toBe(first.state)
    const completed = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: where.scope })
    expect(abandon(completed, { route: "repair", assignmentId: first.assignment.id, abandonedFor: "closed" })).toBe(completed)
    expect(read(completed, where, "a").satisfied.map((entry) => entry.id)).toEqual(["a"])
  })

  test("bounded reordered reports and reopen never credit a different assignment", () => {
    const steps = ["complete-a", "complete-b", "reopen"] as const
    for (const firstStep of steps) for (const secondStep of steps) for (const thirdStep of steps) {
      const first = assigned(emptyLedger(), where, "a")
      const second = assigned(first.state, { route: where.route, scope: "head-0" }, "b")
      let state = second.state
      const expected = new Set<string>()
      let isReopened = false
      for (const step of [firstStep, secondStep, thirdStep]) {
        if (step === "complete-a") {
          state = complete(state, { route: "repair", assignmentId: first.assignment.id, scope: where.scope })
          if (!isReopened) expected.add("a")
        }
        if (step === "complete-b") {
          state = complete(state, { route: "repair", assignmentId: second.assignment.id, scope: where.scope })
          if (!isReopened) expected.add("b")
        }
        if (step === "reopen") {
          state = reopen(state, "repair")
          isReopened = true
          expected.clear()
        }
      }
      const applicable = read(state, where, "a", "b", "c")
      expect(applicable.satisfied.map((entry) => entry.id)).toEqual(["a", "b"].filter((id) => expected.has(id)))
      expect(applicable.outstanding.map((entry) => entry.id)).toContain("c")
      expect(state.assignments.map((entry) => entry.id)).toEqual([first.assignment.id, second.assignment.id])
    }
  })

  test("plain JSON restart retains receipts, assignment identities, and the next unique ID", () => {
    const first = assigned(emptyLedger(), where, "a")
    const completed = complete(first.state, { route: "repair", assignmentId: first.assignment.id, scope: "head-1" })
    const restored = decodeLedger(JSON.parse(JSON.stringify(completed)))
    expect(read(restored, where, "a").satisfied.map((entry) => entry.id)).toEqual(["a"])
    const next = assigned(restored, where, "b")
    expect(next.assignment.id).not.toBe(first.assignment.id)
    expect(next.state.nextAssignment).toBeGreaterThan(restored.nextAssignment)
    expect(() => decodeLedger({ ...completed, nextAssignment: 1 })).toThrow()
    expect(() => decodeLedger({ ...completed, assignments: [first.assignment, first.assignment] })).toThrow()
    expect(() => decodeLedger({ ...completed, receipts: [{ ...completed.receipts[0], id: "unknown" }] })).toThrow()
  })
})
