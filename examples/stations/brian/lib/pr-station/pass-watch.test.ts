import { afterEach, expect, test } from "bun:test"

import { batchedPullsOf, tendOf, type Tend } from "./testing/tend"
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

const detailReadsOf = (tend: Tend, pr: number) => tend.githubQueries.filter((entry) => batchedPullsOf(entry.query).includes(pr)).length

test("a pull request whose GitHub read never answers is skipped while reading the source, its batch is split so the others are read, the log names the PR, and the next pass reads it again", async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, capacity: 5, prs: [{ number: 1 }, { number: 2 }] })
  stands.push(tend)
  tend.github(1, { requestedReviewers: [ME] })
  tend.github(2, { requestedReviewers: [ME] })
  tend.githubStallsOn(2)

  const pass = tend.tick()
  expect(await settled(pass)).toBe(false)
  expect(tend.where()).toContain("reading the source")
  expect(tend.where()).toContain("#1, #2")

  tend.wait(1)
  expect(await settled(pass)).toBe(false)
  expect(tend.where()).toContain("the GitHub read of #2 (graphql pullRequest)")

  tend.wait(1)
  expect(await settled(pass)).toBe(true)
  await pass
  expect(tend.warnings().some((line) => line.startsWith("reading the source: ") && line.includes("#2") && line.includes("skipped this pass"))).toBe(true)
  expect(tend.happened.some((event) => event.kind === "started" && event.pr === 1)).toBe(true)
  expect(tend.happened.some((event) => event.kind === "started" && event.pr === 2)).toBe(false)

  tend.githubAnswers(2)
  tend.githubQueries.length = 0
  await tend.tick()
  expect(detailReadsOf(tend, 2)).toBe(1)
  expect(tend.happened.some((event) => event.kind === "started" && event.pr === 2)).toBe(true)
})

test("a pull request unchanged since the last read is not read again in detail", async () => {
  const tend = await tendOf({ prs: [{ number: 1 }, { number: 2 }] })
  stands.push(tend)
  tend.github(2, { requestedReviewers: [ME] })
  tend.githubQueries.length = 0
  await tend.tick()
  expect(detailReadsOf(tend, 1)).toBe(0)
  expect(detailReadsOf(tend, 2)).toBe(1)
})
