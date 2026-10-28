import { expect, test } from "bun:test"

import { idOf } from "./testing/ledger"
import { tendOf, type ReviewConnectionFixture } from "./testing/tend"
import { headOf, ME, NOW } from "./testing/world"
import type { PullNode } from "./facts"

const comments = Array.from({ length: 143 }, (_, index) => ({ id: `comment-${index}`, at: Date.parse(NOW) - (143 - index) * 1_000 }))
const requests = Array.from({ length: 137 }, (_, index) => ({ id: `request-${index}`, at: Date.parse(NOW) - (137 - index) * 1_000 }))
const changes = Array.from({ length: 125 }, (_, index) => ({ id: `review-${index}`, by: `changer-${index}` }))
const threads = Array.from({ length: 121 }, (_, index) => ({ id: `thread-${index}`, lastId: `reply-${index}`, by: "reviewer-alpha" }))
const reviewers = [ME, ...Array.from({ length: 24 }, (_, index) => `reviewer-${index}`)]

test("a PR with many nested source pages preserves native IDs while another PR's new CI dispatches", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [
    { number: 40, requestedReviewers: reviewers, reviewRequestEvents: requests, rereviewAsks: comments, changeRequestsAtHead: changes, threads, ci: "green" },
    { number: 41, author: ME, remembered: { selfReviewedAtHead: true }, ci: "green", reviewBot: "reviewedHead" },
  ] })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "started")).toEqual([])
  const review = tend.explain(40).lanes.review.outstanding.map(idOf)
  expect(review.filter((id) => id.startsWith("ask:"))).toHaveLength(comments.length + requests.length)
  expect(review).toContain("ask:comment-0")
  expect(review).toContain("ask:comment-142")
  expect(review).toContain("ask:request-0")
  expect(review).toContain("ask:request-136")
  const fix = tend.explain(40).lanes.fix.outstanding.map(idOf)
  expect(fix.filter((id) => id.startsWith("change:"))).toHaveLength(changes.length)
  expect(fix.filter((id) => id.startsWith("thread:"))).toHaveLength(threads.length)
  expect(fix).toContain("change:review-0")
  expect(fix).toContain("change:review-124")
  expect(fix).toContain("thread:thread-0:reply-0")
  expect(fix).toContain("thread:thread-120:reply-120")
  expect(tend.seen().find((row) => row.number === 40)?.alsoAsked).toHaveLength(reviewers.length - 1)
  tend.github(41, { ci: "failing" })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "started")).toMatchObject([{ pr: 41 }])
  expect(tend.explain(41).lanes.fix.assigned.map(idOf)).toEqual([`ci:${headOf(41)}`])
  expect(tend.explain(40).lanes.review.outstanding.filter((item) => idOf(item).startsWith("ask:"))).toHaveLength(comments.length + requests.length)
})

test("all labels are read before a large unlabeled PR chooses the ordinary fix brief", async () => {
  const labels = Array.from({ length: 27 }, (_, index) => `other-${index}`)
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: 40, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", labels, reviewBot: "reviewedHead" }] })
  await tend.tick()
  const started = tend.happened.find((event) => event.kind === "started")
  expect(started?.kind).toBe("started")
  if (started?.kind !== "started") return
  expect(started.goal).not.toContain("This PR is labeled ADR")
  expect(started.goal).toContain("CI is failing; make it green.")
})

test("an adr label on a later label page makes the fix brief an ADR's", async () => {
  const labels = [...Array.from({ length: 24 }, (_, index) => `other-${index}`), "adr"]
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: 40, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", labels, reviewBot: "reviewedHead" }] })
  await tend.tick()
  const started = tend.happened.find((event) => event.kind === "started")
  expect(started?.kind).toBe("started")
  if (started?.kind !== "started") return
  expect(started.goal).toContain("This PR is labeled ADR")
})

test("missing, stalled and cyclic nested cursors fail closed instead of silently dropping old identities", async () => {
  const reason = { missing: "incomplete comments cursor", stalled: "stalled comments cursor", cyclic: "cyclic nested cursor" }
  for (const how of ["missing", "stalled", "cyclic"] as const) {
    const tend = await tendOf({ prs: [{ number: 40, requestedReviewers: [ME], ci: "green" }] })
    tend.github(40, { rereviewAsks: comments })
    tend.githubBreaksNestedCursorOnce(how)
    await expect(tend.refresh()).rejects.toThrow(reason[how])
    await tend.refresh()
    expect(tend.explain(40).lanes.review.outstanding.filter((item) => idOf(item).startsWith("ask:"))).toHaveLength(comments.length)
  }
})

test("a head changed between outer and nested pages is retried from a new complete read", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [
    { number: 40, requestedReviewers: [ME], ci: "green" },
    { number: 41, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" },
  ] })
  tend.github(40, { rereviewAsks: comments })
  tend.whileNestedGitHubAnswers(() => tend.github(40, { head: "b".repeat(40) }))
  tend.githubQueries.length = 0
  await tend.refresh()
  const outerReads = tend.githubQueries.filter((entry) => entry.variables.number === undefined)
  expect(outerReads).toHaveLength(2)
  expect(tend.happened.filter((event) => event.kind === "started")).toMatchObject([{ pr: 41 }])
  expect(tend.explain(40).lanes.review.outstanding.filter((item) => idOf(item).startsWith("ask:"))).toHaveLength(comments.length)
})

test("a source that keeps moving is deferred, not failed, and the next tick recovers", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [
    { number: 40, requestedReviewers: [ME], ci: "green" },
    { number: 41, author: ME, remembered: { selfReviewedAtHead: true }, ci: "green", reviewBot: "reviewedHead" },
  ] })
  tend.github(40, { rereviewAsks: comments })
  await tend.refresh()
  expect(tend.happened.filter((event) => event.kind === "started")).toEqual([])
  let bumps = 0
  tend.github(40, { head: "c".repeat(40) })
  tend.whileEveryNestedGitHubAnswers(() => tend.github(40, { head: (++bumps).toString(16).padStart(40, "0") }))
  tend.github(41, { ci: "failing" })
  await tend.refresh()
  expect(tend.happened.filter((event) => event.kind === "started")).toEqual([])
  expect(tend.explain(40).lanes.review.outstanding.filter((item) => idOf(item).startsWith("ask:"))).toHaveLength(comments.length)
  tend.whileEveryNestedGitHubAnswers(null)
  tend.github(40, { head: "c".repeat(40) })
  await tend.refresh()
  expect(tend.happened.filter((event) => event.kind === "started")).toMatchObject([{ pr: 41 }])
})

test("nested windows on a later PR page still leave its sibling's fix visible", async () => {
  const earlier = Array.from({ length: 25 }, (_, index) => ({ number: index + 1, author: ME, remembered: { selfReviewedAtHead: true }, ci: "green" as const }))
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [
    ...earlier,
    { number: 40, requestedReviewers: [ME], reviewRequestEvents: requests, rereviewAsks: comments, ci: "green" },
    { number: 41, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" },
  ] })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "started")).toMatchObject([{ pr: 41 }])
  expect(tend.explain(40).lanes.review.outstanding.filter((item) => idOf(item).startsWith("ask:"))).toHaveLength(comments.length + requests.length)
})

test("review pagination continues the latest-review connection without reviving superseded change debt", async () => {
  const head = headOf(40)
  const latestReviews: PullNode["latestReviews"]["nodes"] = [
    ...Array.from({ length: 100 }, (_, index) => ({
      id: `approval-${index + 1}`,
      author: { login: `reviewer-${index + 1}` },
      state: "APPROVED" as const,
      body: null,
      commit: { oid: head },
      submittedAt: new Date(Date.parse(NOW) - (101 - index) * 1_000).toISOString(),
    })),
    {
      id: "approval-0",
      author: { login: "reviewer-0" },
      state: "APPROVED",
      body: null,
      commit: { oid: head },
      submittedAt: new Date(Date.parse(NOW) - 1_000).toISOString(),
    },
    {
      id: "current-change",
      author: { login: "reviewer-current" },
      state: "CHANGES_REQUESTED",
      body: null,
      commit: { oid: head },
      submittedAt: NOW,
    },
  ]
  const obsolete: PullNode["latestReviews"]["nodes"][number] = {
    id: "superseded-change",
    author: { login: "reviewer-0" },
    state: "CHANGES_REQUESTED",
    body: null,
    commit: { oid: head },
    submittedAt: new Date(Date.parse(NOW) - 1_500).toISOString(),
  }
  const reviewConnections = new Map<number, ReviewConnectionFixture>([[40, {
    latestReviews,
    reviews: [...latestReviews.slice(0, 100), obsolete, ...latestReviews.slice(100)],
  }]])
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [
    { number: 40, ci: "green" },
    { number: 41, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" },
  ] }, { reviewConnections })

  const changeDebt = tend.explain(40).lanes.fix.outstanding
    .filter((item) => idOf(item).startsWith("change:")).map(idOf)
  expect(changeDebt).toEqual(["change:current-change"])
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "started")).toMatchObject([{ pr: 41 }])
})

const crowd = (count: number) => Array.from({ length: count }, (_, index) => ({ number: index + 1, author: ME, remembered: { selfReviewedAtHead: true }, ci: "green" as const }))
const sizesOf = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.githubQueries.filter((entry) => entry.variables.number === undefined).map((entry) => entry.variables.first)
const TIMEOUT = "gh exited with status 1. gh: HTTP 504"

test("a page that times out is read again at half the size and every PR arrives", async () => {
  const tend = await tendOf({ prs: crowd(30) })
  tend.githubFailsOuterReads(TIMEOUT)
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25, 12, 12, 12])
  expect(tend.seen()).toHaveLength(30)
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25, 25])
})

test("a page that keeps timing out shrinks until it reads, and the rest of the read stays at that size", async () => {
  const tend = await tendOf({ prs: crowd(10) })
  tend.githubFailsOuterReads("HTTP 502: Bad Gateway", TIMEOUT, "Unexpected end of JSON input")
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25, 12, 6, 3, 3, 3, 3])
  expect(tend.seen()).toHaveLength(10)
})

test("GitHub's own query timeout and gh's client timeout both shrink the page", async () => {
  const tend = await tendOf({ prs: crowd(10) })
  tend.githubFailsOuterReads("gh exited with status 1. Something went wrong while executing your query. This may be the result of a timeout, or it could be a GitHub bug.", "gh api graphql timed out after 45000ms (3 attempts)")
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25, 12, 6, 6])
  expect(tend.seen()).toHaveLength(10)
})

test("a garbled reply gh cannot decode shrinks the page like a cut-off one", async () => {
  const tend = await tendOf({ prs: crowd(10) })
  tend.githubFailsOuterReads("gh exited with status 1. invalid character ' ' in string escape code")
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25, 12])
  expect(tend.seen()).toHaveLength(10)
})

test("a gh error that is not a timeout fails the read without shrinking the page", async () => {
  const tend = await tendOf({ prs: crowd(3) })
  tend.githubFailsOuterReads("gh exited with status 1. Could not resolve to a Repository with the name 'acme/gone'.")
  tend.githubQueries.length = 0
  await expect(tend.refresh()).rejects.toThrow("Could not resolve to a Repository")
  expect(sizesOf(tend)).toEqual([25])
})

test("a timeout at size one fails the read as before and the next read starts over", async () => {
  const tend = await tendOf({ prs: crowd(3) })
  tend.githubFailsOuterReads(TIMEOUT, TIMEOUT, TIMEOUT, TIMEOUT, TIMEOUT)
  tend.githubQueries.length = 0
  await expect(tend.refresh()).rejects.toThrow("HTTP 504")
  expect(sizesOf(tend)).toEqual([25, 12, 6, 3, 1])
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25])
  expect(tend.seen()).toHaveLength(3)
})

test("a rate limit rests the read instead of halving the page", async () => {
  const tend = await tendOf({ prs: crowd(3) })
  tend.githubRefusesFor(10)
  tend.githubQueries.length = 0
  await tend.refresh()
  expect(sizesOf(tend)).toEqual([25])
})
