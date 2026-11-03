import { afterEach, expect, test } from "bun:test"

import { tendOf, type Tend } from "./testing/tend"
import { ME, type WorldPull } from "./testing/world"

const PRS = 300
const PAST_ASSIGNMENTS = 3300
const LANES = ["fix", "review", "self-review", "followups"] as const

const stands: Tend[] = []
afterEach(() => {
  for (const tend of stands.splice(0)) tend.dispose()
})

const pullOf = (number: number): WorldPull => ({
  number,
  author: number % 3 === 0 ? ME : "alice",
  ci: number % 5 === 0 ? "failing" : "green",
  failingChecks: number % 5 === 0 ? ["unit"] : [],
  requestedReviewers: number % 2 === 0 ? [ME] : [],
  title: `A pull request about thing ${number}`,
  comments: Array.from({ length: 20 }, (_, index) => ({ id: `c${number}-${index}`, at: Date.parse("2026-09-11T10:00:00Z") + index * 1000, by: "bob", words: "please look at this ".repeat(10) })),
  threads: Array.from({ length: 10 }, (_, index) => ({ id: `t${number}-${index}`, by: "bob", in: "COMMENTED" as const, severity: "P2" as const })),
})

const withPastWork = (text: string, numbers: readonly number[]): string => {
  const saved = JSON.parse(text) as { engine: { nextAssignment: number; assignments: unknown[]; receipts: unknown[] } }
  const { engine } = saved
  for (let index = 0; index < PAST_ASSIGNMENTS; index++) {
    const id = String(engine.nextAssignment++)
    const route = `pr:${numbers[index % numbers.length]}:${LANES[index % LANES.length]}`
    const ids = [`thread:past-${index}-a`, `thread:past-${index}-b`]
    engine.assignments.push({ id, route, generation: 0, scope: `past-${index}`, ids, status: "completed", completionScope: `past-${index}`, abandonedFor: null })
    for (const owed of ids) engine.receipts.push({ route, generation: 0, scope: `past-${index}`, id: owed, assignmentId: id })
  }
  return JSON.stringify(saved)
}

const elapsed = async (work: () => unknown): Promise<number> => {
  const at = performance.now()
  await work()
  return performance.now() - at
}

test("with hundreds of PRs and months of settled work, a pass takes seconds and the board answers within a second while it runs", async () => {
  const numbers = Array.from({ length: PRS }, (_, index) => 1000 + index)
  const tend = await tendOf({ switches: { fixing: "on", reviewing: "on" }, capacity: 1000, prs: numbers.map(pullOf) })
  stands.push(tend)
  await tend.tick()
  tend.writeState(withPastWork(tend.stateFile(), numbers))
  await tend.reboot()

  let presentMs = 0
  const passMs = await elapsed(async () => {
    const passing = tend.tick()
    presentMs = await elapsed(() => tend.cells())
    await passing
  })

  expect(passMs).toBeLessThan(5_000)
  expect(presentMs).toBeLessThan(1_000)
  expect(tend.seen()).toHaveLength(PRS)
}, 60_000)

const GONE_PRS = 210
const RESOLVED_EFFECTS = 90

const withGoneMemories = (text: string, open: readonly number[]): string => {
  const saved = JSON.parse(text) as { memories: Record<string, { uncertainEffects: Record<string, unknown> }> }
  const template = saved.memories[String(open[0])]!
  for (let index = 0; index < GONE_PRS; index++) {
    const number = 100 + index
    const uncertainEffects: Record<string, unknown> = {}
    for (let effect = 0; effect < RESOLVED_EFFECTS / 10; effect++) {
      uncertainEffects[`manual:${number}:fix:${effect}:1`] = { kind: "manual", lane: "fix", assignmentId: String(effect + 1), created: false, status: "resolved", intent: { kind: "prs.to-workers", payload: JSON.stringify({ pr: number, session: `sess-${number}`, head: `${number}`.padEnd(40, "0"), words: "detail ".repeat(300) }) } }
    }
    saved.memories[String(number)] = { ...template, uncertainEffects }
  }
  return JSON.stringify(saved)
}

test("with the devbox's shape of state, eighty-odd open PRs with long threads and two hundred finished ones remembered, one pass takes under ten seconds", async () => {
  const numbers = Array.from({ length: 85 }, (_, index) => 4000 + index)
  const tend = await tendOf({
    switches: { fixing: "on", reviewing: "on" },
    capacity: 6,
    prs: numbers.map((number) => ({ ...pullOf(number), threads: Array.from({ length: number % 7 === 0 ? 78 : 11 }, (_, index) => ({ id: `t${number}-${index}`, by: "bob", in: "COMMENTED" as const, severity: "P1" as const })) })),
  })
  stands.push(tend)
  await tend.tick()
  tend.writeState(withGoneMemories(withPastWork(tend.stateFile(), numbers), numbers))
  await tend.reboot()

  const passMs = await elapsed(() => tend.tick())

  expect(tend.stateFile().length).toBeGreaterThan(2_000_000)
  expect(passMs).toBeLessThan(10_000)
  expect(tend.warnings().filter((line) => line.includes("was skipped this pass"))).toEqual([])
}, 60_000)
