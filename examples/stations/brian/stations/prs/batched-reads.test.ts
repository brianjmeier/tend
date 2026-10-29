import { afterEach, expect, test } from "bun:test"

import { batchedPullsOf, tendOf, type Tend } from "./testing/tend"

const stands: Tend[] = []
afterEach(() => {
  for (const tend of stands.splice(0)) tend.dispose()
})

const FIVE = [101, 102, 103, 104, 105]
const standing = async () => {
  const tend = await tendOf({ prs: FIVE.map((number) => ({ number, title: `Change ${number}`, head: String(number).repeat(14).slice(0, 40) })) })
  stands.push(tend)
  for (const number of FIVE) tend.github(number, { title: `Change ${number} again` })
  tend.githubQueries.length = 0
  return tend
}
const detailReads = (tend: Tend) => tend.githubQueries.map((entry) => batchedPullsOf(entry.query)).filter((numbers) => numbers.length > 0)

test("a pass over five changed pull requests reads them all in one GitHub request, each PR's facts its own", async () => {
  const tend = await standing()
  await tend.refresh()
  expect(detailReads(tend)).toEqual([FIVE])
  expect(tend.rows().map((row) => [row.number, row.title]).sort()).toEqual(FIVE.map((number) => [number, `Change ${number} again`]))
})

test("a batch GitHub gives up on is read again in halves, and every PR is still read", async () => {
  const tend = await standing()
  tend.githubFailsBatchedReads("gh exited with status 1. Something went wrong while executing your query. This may be the result of a timeout, or it could be a GitHub bug.")
  await tend.refresh()
  expect(detailReads(tend)).toEqual([FIVE, [101, 102, 103], [104, 105]])
  expect(tend.rows().map((row) => row.title).sort()).toEqual(FIVE.map((number) => `Change ${number} again`))
})

test("a pull request GitHub still cannot read alone is skipped this pass, keeps what was known, and the log names it", async () => {
  const tend = await standing()
  const wall = "gh exited with status 1. Something went wrong while executing your query."
  tend.githubFailsBatchedReads(wall, wall, wall, wall)
  await tend.refresh()
  expect(detailReads(tend)).toEqual([FIVE, [101, 102, 103], [101, 102], [101], [102], [103], [104, 105]])
  expect(tend.rows().map((row) => [row.number, row.title]).sort()).toEqual([[101, "Change 101"], ...FIVE.slice(1).map((number) => [number, `Change ${number} again`])])
  expect(tend.warnings().filter((line) => line.includes("skipped this pass"))).toEqual([`reading the source: the GitHub read of #101 (graphql pullRequest) failed, so it was skipped this pass; the next pass tries it again: ${wall}`])
})
