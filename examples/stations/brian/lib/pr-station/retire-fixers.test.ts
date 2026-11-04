import { afterEach, expect, test } from "bun:test"

import { TICK_LIMITS } from "../tick-watch"
import { tendOf, type Tend } from "./testing/tend"
import { ME, type WorldPull } from "./testing/world"

const FIRST = 5001
const COUNT = 20
const PUSHED = "f".repeat(40)
const MINUTE_MS = 60_000

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const failing = (number: number): WorldPull => ({ number, author: ME, ci: "failing", failingChecks: ["unit"], branch: `brian/the-${number}`, remembered: { selfReviewedAtHead: true } })
const numbers = Array.from({ length: COUNT }, (_, index) => FIRST + index)
const retired = (tend: Tend) => tend.happened.filter((event) => event.kind === "retired").map((event) => event.session)

const settled = async (pass: Promise<unknown>): Promise<boolean> => {
  let done = false
  void pass.then(() => { done = true }, () => { done = true })
  for (let turn = 0; turn < 200 && !done; turn++) await new Promise((resolve) => setImmediate(resolve))
  return done
}

const passMinutes = async (tend: Tend, pass: Promise<void>): Promise<number> => {
  let minutes = 0
  while (!(await settled(pass))) {
    tend.wait(1)
    minutes += 1
  }
  await pass
  return minutes
}

const finishedFixers = async (archiveMs: number, refusing: number | null = null): Promise<{ tend: Tend; sessions: string[] }> => {
  const tend = await tendOf({ switches: { fixing: "on" }, capacity: COUNT, prs: numbers.map(failing) })
  stands.push(tend)
  await tend.tick()
  const sessions = numbers.map((n) => tend.store().read().memories.get(n)!.sessions.fix!.id)
  for (const [index, n] of numbers.entries()) {
    tend.wear(sessions[index]!, [])
    await tend.reports.fix(sessions[index]!, { pr: n, verdict: "fixed", pushed: PUSHED })
    tend.github(n, { head: PUSHED, lastCommitBy: ME, ci: "green" })
    tend.worker(sessions[index]!, "resting")
  }
  tend.daemonArchivesTaking(archiveMs)
  if (refusing !== null) tend.daemonRefusesArchiveOf(sessions[refusing]!, "the daemon could not commit its state")
  await passMinutes(tend, tend.tick())
  return { tend, sessions }
}

test("twenty finished fixers whose archives each outlast the subject limit leave every pass inside its phase limit, and retire over the following passes", async () => {
  const archiveMs = TICK_LIMITS.subjectMs + MINUTE_MS
  const { tend, sessions } = await finishedFixers(archiveMs)
  const { phaseMs } = TICK_LIMITS
  for (let pass = 0; pass < COUNT * 2 && retired(tend).length < COUNT; pass++) {
    const minutes = await passMinutes(tend, tend.tick())
    expect(minutes * MINUTE_MS).toBeLessThan(phaseMs)
    tend.wait(archiveMs / MINUTE_MS)
  }
  expect(tend.warnings().some((line) => line.includes("waited past 180 s"))).toBe(false)
  expect(tend.warnings().some((line) => line.includes("retiring finished fixers") && line.includes("skipped this pass"))).toBe(true)
  expect([...retired(tend)].sort()).toEqual([...sessions].sort())
})

test("a quick daemon retires at most eight finished fixers a pass, and the rest on the next passes", async () => {
  const { tend } = await finishedFixers(0)
  expect(retired(tend)).toHaveLength(8)
  await tend.tick()
  expect(retired(tend)).toHaveLength(16)
  await tend.tick()
  expect(retired(tend)).toHaveLength(COUNT)
})

test("a fixer whose archive throws stays finished and is archived on the next pass", async () => {
  const { tend, sessions } = await finishedFixers(0, 0)
  await tend.tick()
  await tend.tick()
  expect(retired(tend)).not.toContain(sessions[0])
  expect(retired(tend)).toHaveLength(COUNT - 1)
  tend.daemonRefusesArchiveOf(sessions[0]!, null)
  await tend.tick()
  expect(retired(tend)).toContain(sessions[0])
})
