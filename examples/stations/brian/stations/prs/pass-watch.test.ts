import { afterEach, expect, test } from "bun:test"

import { tendOf, type Tend } from "./testing/tend"
import { ME } from "./testing/world"

const stands: Tend[] = []
afterEach(() => {
  for (const tend of stands.splice(0)) tend.dispose()
})

const settled = async (pass: Promise<unknown>): Promise<boolean> => {
  let done = false
  void pass.then(() => { done = true }, () => { done = true })
  for (let turn = 0; turn < 200 && !done; turn++) await new Promise((resolve) => setImmediate(resolve))
  return done
}

test("a pull request whose GitHub call never answers is skipped after its deadline, the pass finishes, and the log names the PR and the phase", async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, capacity: 5, prs: [{ number: 1, requestedReviewers: [ME] }, { number: 2, requestedReviewers: [ME] }] })
  stands.push(tend)
  tend.githubStallsOn(2)

  const pass = tend.tick()
  expect(await settled(pass)).toBe(false)
  expect(tend.where()).toContain("#2")

  tend.wait(1)
  expect(await settled(pass)).toBe(true)
  await pass
  expect(tend.warnings().some((line) => line.includes("#2 was skipped this pass") && line.includes("the review lane"))).toBe(true)
  expect(tend.happened.some((event) => event.kind === "started" && event.pr === 1)).toBe(true)
})
