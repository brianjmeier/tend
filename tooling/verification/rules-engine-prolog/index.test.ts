import { expect, test } from "bun:test"
import { join } from "node:path"
import { complete, emptyLedger, evaluateSnapshot } from "../../../examples/stations/brian/lib/rules-engine/index"
import { captureAssignment } from "../../../examples/stations/brian/lib/lanes/bridge"
import { fixLane } from "../../../examples/stations/brian/stations/prs/lanes"
import { EMPTY_MEMORY } from "../../../examples/stations/brian/stations/prs/memory"
import { standingOf } from "../../../examples/stations/brian/stations/prs/policy"
import { factsOf } from "../../../examples/stations/brian/stations/prs/testing/board"
import { DEV, ME, type WorldPull } from "../../../examples/stations/brian/stations/prs/testing/world"
import { testClock } from "../../../packages/protocol/src/test-clock"
import type { ExplanationInput } from "./evidence"
import { explain, explainCaptured } from "./index"
import { createExplanationRunner, createStandaloneRunner, type DiagnosticChild } from "./process"

const runtimePackage = join(import.meta.dir, "runtime/node_modules/swipl-wasm")
const worker = join(import.meta.dir, "worker.ts")
const privateTitle = "private subject and credentials stay outside evidence"
const subject = (changes: Partial<WorldPull> = {}, fixingOn = false) => {
  const pull: WorldPull = { number: 3662, author: ME, title: privateTitle, hasConflicts: true, ci: "failing", ...changes }
  return { gh: factsOf(pull, { prs: [pull] }), memory: fixingOn ? { ...EMPTY_MEMORY, mode: "on" as const } : EMPTY_MEMORY, parent: null }
}
const read = (changes: Partial<WorldPull> = {}, ledger = emptyLedger(), fixingOn = false) =>
  standingOf(subject(changes, fixingOn), "fix", DEV, ledger, fixLane.rules)
const snapshot = (fixingOn = false) => evaluateSnapshot(fixLane.rules, subject({}, fixingOn), DEV)
const evidence = () => ({
  evaluation: read(),
  alternatives: [
    { label: "Turn on fixing", evaluation: read({}, emptyLedger(), true) },
    { label: "Checks recover", evaluation: read({ ci: "green" }) },
  ],
} satisfies ExplanationInput)
const actual = (timers = testClock({ startsAt: 0 }).timers) => createStandaloneRunner({ bun: process.execPath, worker, runtimePackage, timers, budgetMs: 10_000 })

test("real SWI explains actual PR policy checks and station-computed alternatives without subject or identity disclosure", async () => {
  const input = evidence()
  const before = JSON.stringify(input)
  const found = await explain(input, actual())
  expect(JSON.stringify(input)).toBe(before)
  expect(found.why).toEqual({
    decision: "refused",
    blockers: [{ name: "isAllowed", reason: "switch off", doesWait: false }],
    obligations: { owed: ["conflict with base", "failing CI"], assigned: [], satisfied: [] },
  })
  expect(found.alternatives[0]).toEqual({
    label: "Turn on fixing", decision: "start", clearedChecks: [{ name: "isAllowed", reason: "switch off", doesWait: false }],
    newBlockers: [], newlyOwed: [], noLongerOwed: [], owedNow: ["conflict with base", "failing CI"], newlyAssigned: [], newlySatisfied: [],
  })
  expect(found.alternatives[1]?.decision).toBe("refused")
  expect(found.alternatives[1]?.noLongerOwed).toEqual(["failing CI"])
  expect(found.alternatives[1]?.owedNow).toEqual(["conflict with base"])
  expect(JSON.stringify(found)).not.toContain(input.evaluation.route)
  expect(JSON.stringify(found)).not.toContain(input.evaluation.scope)
  expect(JSON.stringify(found)).not.toContain(input.evaluation.outstanding[0]!.id)
  expect(JSON.stringify(found)).not.toContain(privateTitle)
})

test("real snapshot checks without a ledger explain the same policy while keeping standings empty", async () => {
  const found = await explain({ evaluation: snapshot(), alternatives: [{ label: "Turn on fixing", evaluation: snapshot(true) }] }, actual())
  expect(found.why).toEqual({
    decision: "refused",
    blockers: [{ name: "isAllowed", reason: "switch off", doesWait: false }],
    obligations: { owed: [], assigned: [], satisfied: [] },
  })
  expect(found.alternatives[0]?.decision).toBe("start")
  expect(found.alternatives[0]?.clearedChecks.map((check) => check.name)).toEqual(["isAllowed"])
})

test("real PR assignments and receipts are resolved before SWI compares them", async () => {
  const initial = read()
  const first = captureAssignment(emptyLedger(), { route: initial.route, scope: initial.scope, ids: initial.outstanding.map((entry) => entry.id) })
  const committed = complete(first.engine, { route: initial.route, assignmentId: first.assignment.id, scope: initial.scope })
  const found = await explain({
    evaluation: read({}, first.engine),
    alternatives: [{ label: "Finish assigned work", evaluation: read({}, committed) }],
  }, actual())
  expect(found.why.obligations.assigned).toEqual(["conflict with base", "failing CI"])
  expect(found.alternatives[0]?.newlySatisfied).toEqual(["conflict with base", "failing CI"])
  expect(found.alternatives[0]?.newlyAssigned).toEqual([])
  const assigned = await explain({ evaluation: initial, alternatives: [{ label: "Begin fixing", evaluation: read({}, first.engine) }] }, actual())
  expect(assigned.alternatives[0]?.newlyAssigned).toEqual(["conflict with base", "failing CI"])
  expect(assigned.alternatives[0]?.noLongerOwed).toEqual(["conflict with base", "failing CI"])
  const movedBase = await explain({ evaluation: read({}, committed), alternatives: [{ label: "Base moves again", evaluation: read({ baseHead: "d".repeat(40) }, committed) }] }, actual())
  expect(movedBase.alternatives[0]?.newlyOwed).toEqual(["conflict with base"])
})

test("hostile quotes, backslashes, newlines and controls remain labels and opaque PR event identities, not executable goals", async () => {
  const hostile = "a'),halt. % \\ slash\n\u0000\u001f🚩"
  const input = evidence()
  const renamed = (evaluation: typeof input.evaluation) => ({
    ...evaluation,
    decision: evaluation.decision.kind === "refused" && evaluation.decision.name === "isAllowed"
      ? { ...evaluation.decision, name: hostile, reason: hostile } : evaluation.decision,
    checks: evaluation.checks.map((check) => check.name === "isAllowed" ? { ...check, name: hostile, reason: hostile } : check),
  })
  const result = await explain({ evaluation: renamed(input.evaluation), alternatives: [{ label: "Enable", evaluation: renamed(input.alternatives[0]!.evaluation) }] }, actual())
  expect(result.why.blockers[0]).toEqual({ name: hostile, reason: hostile, doesWait: false })
  expect(result.alternatives[0]?.clearedChecks[0]?.name).toBe(hostile)
  const identity = await explain({
    evaluation: read({ dequeuedReason: "checks failed", dequeuedEventId: hostile }),
    alternatives: [{ label: hostile, evaluation: read({ dequeuedReason: "checks failed", dequeuedEventId: "other-event" }) }],
  }, actual())
  expect(identity.alternatives[0]?.label).toBe(hostile)
  expect(identity.alternatives[0]?.newlyOwed).toEqual(["removed from merge queue"])
  expect(identity.why.obligations.owed).toContain("removed from merge queue")
  expect(JSON.stringify(identity.why)).not.toContain(hostile)
})

test("overbound, malformed and contradictory evidence is refused before a worker can launch", async () => {
  let launched = false
  const run = async () => { launched = true; return "{}" }
  await expect(explainCaptured("{", run)).rejects.toThrow("Invalid or overbound")
  await expect(explainCaptured("x".repeat(65_537), run)).rejects.toThrow("Invalid or overbound")
  await expect(explainCaptured(JSON.stringify({ ...evidence(), extra: "secret" }), run)).rejects.toThrow("Invalid or overbound")
  const contradictory = evidence()
  await expect(explain({ ...contradictory, evaluation: { ...contradictory.evaluation, decision: { kind: "start" } } }, run)).rejects.toThrow("Invalid or overbound")
  await expect(explainCaptured(JSON.stringify({ ...contradictory, alternatives: [{ label: "x".repeat(257), evaluation: contradictory.evaluation }] }), run)).rejects.toThrow("Invalid or overbound")
  await expect(explainCaptured(JSON.stringify({ ...contradictory, alternatives: [{ label: "Mismatched checks", evaluation: { ...contradictory.evaluation, checks: [] } }] }), run)).rejects.toThrow("Invalid or overbound")
  await expect(explain({ evaluation: snapshot(), alternatives: [{ label: "Wrong evidence kind", evaluation: read() }] }, run)).rejects.toThrow("Invalid or overbound")
  expect(launched).toBe(false)
})

test("a missing SWI runtime refuses diagnostics without changing captured PR evidence", async () => {
  const input = evidence()
  const before = JSON.stringify(input)
  const unavailable = createStandaloneRunner({ bun: process.execPath, worker, runtimePackage: join(import.meta.dir, "absent-runtime"), timers: testClock({ startsAt: 0 }).timers, budgetMs: 10_000 })
  await expect(explain(input, unavailable)).rejects.toThrow("Explanation unavailable")
  expect(JSON.stringify(input)).toBe(before)
})

test("the controlled budget terminates and joins the exact owned child", async () => {
  const clock = testClock({ startsAt: 0 })
  let exit!: (code: number) => void
  let killed = false
  let settled = false
  const exited = new Promise<number>((resolve) => { exit = resolve })
  let close!: () => void
  const child: DiagnosticChild = {
    stdout: new ReadableStream<Uint8Array>({ start(controller) { close = () => controller.close() } }),
    exited,
    kill: (signal) => { if (signal === 9) { killed = true; close() } },
  }
  const run = createExplanationRunner({ launch: () => child, command: ["owned"], timers: clock.timers, budgetMs: 100 })
  const pending = run("input").then(() => "completed", (error: Error) => error.message).finally(() => { settled = true })
  await clock.advance(100)
  expect(killed).toBe(true)
  expect(settled).toBe(false)
  exit(137)
  expect(await pending).toBe("Explanation budget exceeded")
  expect(clock.armed()).toBe(0)
})
