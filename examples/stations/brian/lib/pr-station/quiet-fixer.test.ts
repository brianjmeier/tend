import { afterEach, expect, test } from "bun:test"

import { QUIET_FIXER_MS } from "./store"
import { tendOf, type Tend } from "./testing/tend"
import { headOf, ME, NOW } from "./testing/world"

const n = 4101
const PUSHED = "e".repeat(40)
const MINUTE_MS = 60_000

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const quietFixer = async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  stands.push(tend)
  await tend.press.fix(n)
  await tend.tick()
  tend.worker("sess-1", "resting")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, sessions: { ...memory.sessions, fix: { ...memory.sessions.fix!, running: false, reported: false } } }))
  await tend.tick()
  const briefs = tend.happened.filter((event) => event.kind === "spoken" || event.kind === "started").length
  return { tend, briefs }
}
const fixOf = (tend: Tend) => tend.store().read().memories.get(n)!

test("a quiet fixer stays bound while it is within the bound", async () => {
  const { tend } = await quietFixer()
  expect(fixOf(tend).bindings.fix?.phase).toBe("running")
  expect(fixOf(tend).sessions.fix?.running).toBe(false)
  tend.wait(QUIET_FIXER_MS / MINUTE_MS - 1)
  await tend.tick()
  expect(fixOf(tend).bindings.fix?.phase).toBe("running")
  expect(fixOf(tend).question).toBeNull()
})

test("a fixer that pushed after its brief and went quiet without reporting settles as pushed at the new head, and self-review comes due", async () => {
  const { tend } = await quietFixer()
  const briefedAt = fixOf(tend).sessions.fix!.startedAt
  tend.github(n, { head: PUSHED, headAgeMinutes: -(briefedAt - Date.parse(NOW)) / MINUTE_MS - 1, ci: "green" })
  await tend.refresh()
  tend.wait(QUIET_FIXER_MS / MINUTE_MS)
  await tend.tick()
  await tend.tick()
  const memory = fixOf(tend)
  expect(memory.bindings.fix?.phase).toBe("completed")
  expect(tend.explain(n).history.recent.some((entry) => entry.route === `pr:${n}:fix` && entry.scope === PUSHED)).toBe(true)
  expect(memory.landing).toMatchObject({ by: "fix", stamp: PUSHED, land: true, why: expect.stringContaining("the worker didn't report; Tend saw the push") })
  await tend.refresh()
  await tend.tick()
  expect(fixOf(tend).bindings["self-review"]?.phase).toBe("running")
  expect(tend.happened.some((event) => event.kind === "started" && event.goal.includes(`at head ${PUSHED.slice(0, 7)}`))).toBe(true)
  expect(tend.happened.some((event) => event.kind === "commentEdited" && event.body.includes("the worker didn't report; Tend saw the push"))).toBe(true)
})

test("a fixer that went quiet without reporting and left the head where it was briefed asks Brian once, and is not briefed again until he answers", async () => {
  const { tend, briefs } = await quietFixer()
  tend.wait(QUIET_FIXER_MS / MINUTE_MS)
  await tend.tick()
  await tend.tick()
  const question = fixOf(tend).question
  expect(question?.text).toContain(`went quiet without reporting on #${n}`)
  expect(question?.text).toContain(headOf(n).slice(0, 7))
  tend.wait(QUIET_FIXER_MS / MINUTE_MS * 3)
  await tend.tick()
  await tend.tick()
  expect(fixOf(tend).question).toEqual(question)
  expect(tend.happened.filter((event) => event.kind === "spoken" || event.kind === "started").length).toBe(briefs)
})

test("a fixer still running is never settled, however long it has run", async () => {
  const { tend } = await quietFixer()
  tend.worker("sess-1", "running")
  await tend.tick()
  tend.wait(QUIET_FIXER_MS / MINUTE_MS * 4)
  tend.github(n, { head: PUSHED, headAgeMinutes: 0 })
  await tend.refresh()
  await tend.tick()
  const memory = fixOf(tend)
  expect(memory.bindings.fix?.phase).toBe("running")
  expect(memory.question).toBeNull()
  expect(memory.landing).toBeNull()
})
