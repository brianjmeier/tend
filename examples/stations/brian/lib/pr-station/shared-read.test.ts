import { expect, test } from "bun:test"

import { FIXERS, REVIEWERS } from "./side"
import { tendOf } from "./testing/tend"
import { ME, type World } from "./testing/world"

const THEIRS = 20
const LAST_READ = "/state/fixers/prs.json.last-read.json"
const READ_WANTED = "/state/fixers/prs.json.read-wanted"
const MINUTES_PAST_STALE = 11

const world = (): World => ({
  switches: { fixing: "on", reviewing: "on" },
  prs: [
    { number: 10, author: ME, ci: "green", reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } },
    { number: THEIRS, requestedReviewers: [ME], ci: "green" },
  ],
})

const twoStations = async () => {
  const fixers = await tendOf(world(), { side: FIXERS })
  const reviewers = await tendOf(world(), { side: REVIEWERS, filesFrom: fixers.files })
  return { fixers, reviewers }
}
const startsOn = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.filter((event) => event.kind === "started").length
const rereadOn = async (tend: Awaited<ReturnType<typeof tendOf>>) => {
  tend.wait(3)
  await tend.tick()
}

test("Reviewers makes no GitHub read of its own, however many ticks it runs", async () => {
  const { reviewers } = await twoStations()
  const before = reviewers.githubQueryCount()
  for (let tick = 0; tick < 5; tick += 1) await rereadOn(reviewers)
  expect(reviewers.githubQueryCount()).toBe(before)
})

test("what Fixers read reaches Reviewers' rows", async () => {
  const { fixers, reviewers } = await twoStations()
  expect(reviewers.rows().map((row) => row.title)).toEqual([expect.anything()])
  fixers.github(THEIRS, { title: "renamed on GitHub" })
  await reviewers.refresh()
  expect(reviewers.rows()[0]!.title).not.toBe("renamed on GitHub")
  await fixers.refresh()
  await reviewers.refresh()
  expect(reviewers.rows()[0]!.title).toBe("renamed on GitHub")
})

test("after Reviewers posts, its wait for a newer read clears only on Fixers' next read", async () => {
  const fixers = await tendOf({ prs: [{ number: THEIRS, requestedReviewers: [ME], ci: "green" }] }, { side: FIXERS })
  const reviewers = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: THEIRS, requestedReviewers: [ME], ci: "green" }] }, { side: REVIEWERS, filesFrom: fixers.files })
  const isCaughtUp = () => reviewers.explain(THEIRS).lanes.review.checks.find((check) => check.name === "isCaughtUp")?.passed
  await reviewers.tick()
  await reviewers.reports.review("sess-1", { pr: THEIRS })
  reviewers.worker("sess-1", "resting")
  reviewers.wait(1)
  await reviewers.tick()
  expect(reviewers.happened.some((event) => event.kind === "posted")).toBe(true)
  reviewers.wait(3)
  await reviewers.refresh()
  expect(isCaughtUp()).toBe(false)
  fixers.wait(10)
  await fixers.refresh()
  await reviewers.refresh()
  expect(isCaughtUp()).toBe(true)
})

const lastReadTitleOf = (tend: Awaited<ReturnType<typeof tendOf>>, number: number): string => (JSON.parse(tend.files.get(LAST_READ)!) as { facts: { number: number; title: string }[] }).facts.find((fact) => fact.number === number)!.title

test("Refresh on Reviewers asks for a read, and Fixers' next tick makes it", async () => {
  const { fixers, reviewers } = await twoStations()
  reviewers.wait(1)
  await reviewers.refresh()
  expect(fixers.files.get(READ_WANTED)).toBeDefined()
  fixers.github(THEIRS, { title: "read because it was wanted" })
  await fixers.tickSoon()
  expect(lastReadTitleOf(fixers, THEIRS)).toBe("read because it was wanted")
})

test("Fixers ignores a read wanted before its last one", async () => {
  const fixers = await tendOf({ prs: [{ number: THEIRS, ci: "green" }] }, { side: FIXERS })
  fixers.files.set(READ_WANTED, String(Date.parse("2020-01-01T00:00:00Z")))
  fixers.github(THEIRS, { title: "not read yet" })
  await fixers.tickSoon()
  expect(lastReadTitleOf(fixers, THEIRS)).not.toBe("not read yet")
})

test("a stopped Fixers leaves Reviewers showing how old the read is and starting nothing new", async () => {
  const fixers = await tendOf({ prs: [{ number: THEIRS, requestedReviewers: [ME], ci: "green" }] }, { side: FIXERS })
  const reviewers = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: THEIRS, requestedReviewers: [ME], ci: "green" }] }, { side: REVIEWERS, filesFrom: fixers.files })
  const readAt = reviewers.readAt()
  reviewers.wait(MINUTES_PAST_STALE)
  await reviewers.tick()
  expect(reviewers.readAt()).toBe(readAt)
  expect(reviewers.readAt()).toBeGreaterThan(0)
  expect(startsOn(reviewers)).toBe(0)
})

test("a budget Fixers met rests Reviewers too", async () => {
  const { fixers, reviewers } = await twoStations()
  fixers.githubRefusesFor(60)
  await fixers.refresh()
  await reviewers.refresh()
  expect(reviewers.restingUntil()).toBeGreaterThan(reviewers.readAt())
})

test("a last-read file an older build wrote still seeds the rows", async () => {
  const fixers = await tendOf(world(), { side: FIXERS })
  const written = JSON.parse(fixers.files.get(LAST_READ)!) as { facts: unknown[] }
  fixers.files.set(LAST_READ, JSON.stringify({ version: 1, facts: written.facts }))
  const reviewers = await tendOf(world(), { side: REVIEWERS, filesFrom: fixers.files })
  expect(reviewers.rows().map((row) => row.number)).toEqual([THEIRS])
  expect(reviewers.readAt()).toBe(0)
})
