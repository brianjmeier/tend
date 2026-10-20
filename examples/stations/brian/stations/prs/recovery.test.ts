import { expect, test } from "bun:test"

import { closeMarker } from "./facts"
import { tendOf } from "./testing/tend"
import { headOf, ME } from "./testing/world"

const n = 3692
const head = headOf(n)
const newer = "3692feedface0000000000000000000000000000"
const posts = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.filter((event) => event.kind === "posted")
const sourceReview = (body: string, by: string = ME) => [{ id: "github-review-1", head, by, state: "APPROVED" as const, body }]

const reviewing = async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  const assignment = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  return { tend, assignment }
}

const held = async () => {
  const { tend, assignment } = await reviewing()
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  return { tend, assignment }
}

test("an uncertain public review stays fenced until GitHub proves the exact posted review", async () => {
  const { tend, assignment } = await reviewing()
  tend.githubRefusesPostAfterEffectOnce("connection lost after GitHub accepted the review")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("connection lost after GitHub accepted the review")
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.total).toBe(0)
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.reboot()
  await tend.press.reconcile(n)
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
})

test("an uncertain public review that GitHub proves absent posts again exactly once", async () => {
  const { tend, assignment } = await reviewing()
  tend.githubRefusesPostAfterEffectOnce("connection lost before GitHub saw the review")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("connection lost before GitHub saw the review")
  expect(posts(tend)).toHaveLength(1)
  await tend.press.reconcile(n)
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.total).toBe(0)
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
})

test("a review with findings verifies the complete body submitted to GitHub", async () => {
  const { tend, assignment } = await reviewing()
  tend.githubRefusesPostAfterEffectOnce("response lost after findings")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, findings: ["P1: the retry can duplicate the write"] })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("response lost after findings")
  expect(posts(tend)[0]!.body).toContain("- P1: the retry can duplicate the write")
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.press.reconcile(n)
  expect(tend.explain(n).history.recent.some((entry) => entry.assignmentId === assignment)).toBe(true)
})

test("an older identical review does not prove the interrupted assignment posted its own review", async () => {
  const { tend, assignment } = await reviewing()
  const olderBody = `${closeMarker("tend", head)}\nAPPROVE at the real head.`
  tend.githubRefusesPostAfterEffectOnce("response lost")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("response lost")
  tend.github(n, { recordedReviews: sourceReview(olderBody) })
  await tend.press.reconcile(n)
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.total).toBe(0)
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.total).toBeGreaterThan(0)
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
})

test("a different author does not clear an uncertain public review, which posts again", async () => {
  const { tend, assignment } = await reviewing()
  tend.githubRefusesPostAfterEffectOnce("transport lost")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("transport lost")
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body, "reviewer-beta") })
  await tend.press.reconcile(n)
  expect(tend.explain(n).history.total).toBe(0)
  expect(posts(tend)).toHaveLength(1)
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.total).toBeGreaterThan(0)
})

test("a held review recovers only from its exact GitHub notice without commenting twice", async () => {
  const { tend, assignment } = await reviewing()
  tend.fileRefusesIn(3, "disk full after held notice")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, hold: true })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("disk full after held notice")
  const comments = () => tend.happened.filter((event) => event.kind === "commented" && event.body.includes(":held head="))
  expect(comments()).toHaveLength(1)
  await tend.press.reconcile(n)
  expect(comments()).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  expect(posts(tend)).toEqual([])
})

test("a held notice GitHub never received is posted once more, then settled", async () => {
  const { tend, assignment } = await reviewing()
  tend.fileRefusesIn(3, "disk full after held notice")
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, hold: true })
  tend.worker("sess-1", "resting")
  await expect(tend.tick()).rejects.toThrow("disk full after held notice")
  const comments = () => tend.happened.filter((event) => event.kind === "commented" && event.body.includes(":held head="))
  expect(comments()).toHaveLength(1)
  tend.githubForgetsNotices(n)
  await tend.press.reconcile(n)
  expect(comments()).toHaveLength(1)
  await tend.tick()
  expect(comments()).toHaveLength(2)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  await tend.tick()
  expect(comments()).toHaveLength(2)
})

test("a failed modern Post settlement can finish from GitHub evidence without a second post", async () => {
  const { tend, assignment } = await held()
  tend.fileRefusesIn(1, "disk full after GitHub post")
  await expect(tend.press.post(n)).rejects.toThrow("disk full after GitHub post")
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.reboot()
  await tend.press.reconcile(n)
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft).toBeNull()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
})

test("Post refuses a held draft once its reviewer is at work on another assignment, even after the head comes back", async () => {
  const { tend } = await held()
  tend.github(n, { head: newer })
  await tend.refresh()
  expect(tend.seen().find((row) => row.number === n)).toMatchObject({ headline: "reviewing" })
  tend.github(n, { head })
  await tend.refresh()
  await expect(tend.press.post(n)).rejects.toThrow("draft assignment is stale")
  expect(posts(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
})

test("an interrupted Post cannot settle once its reviewer is running again", async () => {
  const { tend } = await held()
  tend.fileRefusesIn(1, "disk full after GitHub post")
  await expect(tend.press.post(n)).rejects.toThrow("disk full after GitHub post")
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  tend.worker("sess-1", "running")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, bindings: { ...memory.bindings, review: { ...memory.bindings.review!, phase: "running" } } }))
  await expect(tend.press.reconcile(n)).rejects.toThrow("no longer matches its drafted execution")
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  expect(tend.explain(n).history.total).toBe(0)
})

test("Post on a draft whose head moved, with its reviewer already re-running on the new head, refuses in words", async () => {
  const { tend } = await held()
  tend.github(n, { head: newer })
  await tend.refresh()
  expect(tend.seen().find((row) => row.number === n)).toMatchObject({ headline: "reviewing" })
  await expect(tend.press.post(n)).rejects.toThrow("#3692 moved to 3692fee and its reviewer is already reviewing it there; the draft at 3692dea is not posted.")
  expect(posts(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
})

test("a Post GitHub proves never landed is freed so Post can be pressed again", async () => {
  const { tend } = await held()
  tend.fileRefusesIn(1, "disk full after GitHub post")
  await expect(tend.press.post(n)).rejects.toThrow("disk full after GitHub post")
  expect(posts(tend)).toHaveLength(1)
  await tend.press.reconcile(n)
  const memory = await tend.remembered(n)
  expect(memory.actionError ?? null).toBeNull()
  expect(memory.draft?.head).toBe(head)
  await tend.press.post(n)
  expect(posts(tend)).toHaveLength(2)
  expect((await tend.remembered(n)).draft).toBeNull()
})
