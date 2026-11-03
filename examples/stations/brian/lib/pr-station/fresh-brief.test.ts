import { afterEach, expect, test } from "bun:test"

import { tendOf, type Tend } from "./testing/tend"
import { headOf, ME } from "./testing/world"

const n = 4202
const MOVED = "f".repeat(40)

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

test("a worker that left without a word is briefed again only after a fresh read, so the brief names the head GitHub has now, not the one the station had", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", failingChecks: ["unit"], reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } }] })
  stands.push(tend)
  await tend.press.fix(n)
  await tend.tick()
  tend.github(n, { head: MOVED, headAgeMinutes: 1, ci: "failing", failingChecks: ["unit"] })
  tend.worker("sess-1", "archived")
  await tend.tickSoon()
  expect(tend.happened.filter((event) => event.kind === "spoken")).toEqual([])
  await tend.tickSoon()
  const said = tend.happened.flatMap((event) => (event.kind === "spoken" ? [event.words] : []))
  expect(said.length).toBeGreaterThan(0)
  expect(said.join("\n")).toContain(`at head ${MOVED.slice(0, 7)}`)
  expect(said.join("\n")).not.toContain(headOf(n).slice(0, 7))
})
