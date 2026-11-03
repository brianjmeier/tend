import { expect, test } from "bun:test"

import { closeMarker } from "./facts"
import { tendOf } from "./testing/tend"
import { headOf, ME } from "./testing/world"

const n = 3692
const head = headOf(n)
const newer = "3692feedface0000000000000000000000000000"
const posts = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.filter((event) => event.kind === "posted")
const rowOf = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.seen().find((entry) => entry.number === n)
const sourceReview = (body: string, by: string = ME) => [{ id: "github-review-1", head, by, state: "APPROVED" as const, body }]

const reviewing = async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  const assignment = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  return { tend, assignment }
}

const held = async () => {
  const { tend, assignment } = await reviewing()
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  return { tend, assignment }
}

const interruptedReview = async (options: { findings?: string[]; hold?: boolean } = {}) => {
  const { tend, assignment } = await reviewing()
  tend.githubRefusesPostAfterEffectOnce("response lost")
  await tend.reports.review("sess-1", { pr: n, ...options })
  tend.worker("sess-1", "resting")
  await tend.tick(); expect(tend.troubles()).toContain("response lost")
  return { tend, assignment }
}


test("an uncertain public review that GitHub shows is settled by the next pass without a second post", async () => {
  const { tend, assignment } = await interruptedReview()
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.reboot()
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
})

test("a review with findings verifies the complete body submitted to GitHub", async () => {
  const { tend, assignment } = await interruptedReview({ findings: ["P1: the retry can duplicate the write"] })
  expect(posts(tend)[0]!.body).toContain("- P1: the retry can duplicate the write")
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.recent.some((entry) => entry.assignmentId === assignment)).toBe(true)
})

test("an uncertain public review that GitHub proves absent posts again exactly once", async () => {
  const { tend, assignment } = await interruptedReview()
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  expect(tend.explain(n).history.total).toBe(0)
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
})

test("an older identical review does not prove the interrupted assignment posted its own review", async () => {
  const { tend } = await interruptedReview()
  tend.github(n, { recordedReviews: sourceReview(`${closeMarker("tend", "3692cafe00000000000000000000000000000000")}\nAPPROVE at the real head.`) })
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.total).toBeGreaterThan(0)
})

test("a different author does not clear an uncertain public review, which posts again", async () => {
  const { tend } = await interruptedReview()
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body, "reviewer-beta") })
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
  expect(tend.explain(n).history.total).toBeGreaterThan(0)
})

const heldNoticeInterrupted = async () => {
  const { tend, assignment } = await reviewing()
  tend.fileRefusesIn(3, "disk full after held notice")
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick(); expect(tend.troubles()).toContain("disk full after held notice")
  const comments = () => tend.happened.filter((event) => event.kind === "commented" && event.body.includes(":held head="))
  expect(comments()).toHaveLength(1)
  return { tend, comments }
}

test("a held review recovers from its exact GitHub notice without commenting twice", async () => {
  const { tend, comments } = await heldNoticeInterrupted()
  await tend.tick()
  await tend.tick()
  expect(comments()).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  expect(posts(tend)).toEqual([])
})

test("a held notice GitHub never received is posted once more, then settled", async () => {
  const { tend, comments } = await heldNoticeInterrupted()
  tend.githubForgetsNotices(n)
  await tend.tick()
  expect(comments()).toHaveLength(1)
  await tend.tick()
  expect(comments()).toHaveLength(2)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  await tend.tick()
  expect(comments()).toHaveLength(2)
})

const interruptedPost = async () => {
  const { tend, assignment } = await held()
  tend.fileRefusesIn(1, "disk full after GitHub post")
  await expect(tend.press.post(n)).rejects.toThrow("disk full after GitHub post")
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  return { tend, assignment }
}

test("an interrupted Post that GitHub shows is settled by the next pass without a second post", async () => {
  const { tend, assignment } = await interruptedPost()
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.reboot()
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft).toBeNull()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
})

test("an interrupted Post that GitHub proves absent is freed so Post posts once more", async () => {
  const { tend } = await interruptedPost()
  await tend.tick()
  expect(rowOf(tend)?.refusal ?? null).toBeNull()
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  await tend.press.post(n)
  expect(posts(tend)).toHaveLength(2)
  expect((await tend.remembered(n)).draft).toBeNull()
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

test("an interrupted Post whose reviewer is running again stays, says why, and does not stop the pass", async () => {
  const { tend } = await interruptedPost()
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  tend.worker("sess-1", "running")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, bindings: { ...memory.bindings, review: { ...memory.bindings.review!, phase: "running" } } }))
  await tend.tick()
  expect(tend.troubles()).toContain("no longer matches its drafted execution")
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

type Rebooted = Awaited<ReturnType<typeof tendOf>>
type Remembering = Parameters<Rebooted["rebootRemembering"]>[1]
const claimsAs = (change: Record<string, unknown>): Remembering => (memory) => ({
  ...memory,
  uncertainEffects: Object.fromEntries(Object.entries(memory.uncertainEffects).map(([key, claim]) => [key, { ...claim, ...change }])),
}) as ReturnType<Remembering>

for (const status of ["processing", "committed"]) {
  test(`a ${status} report is left alone even when GitHub shows no review`, async () => {
    const { tend } = await interruptedReview()
    await tend.rebootRemembering(n, claimsAs({ status }))
    await tend.tick()
    expect(posts(tend)).toHaveLength(1)
    expect(tend.explain(n).history.total).toBe(0)
  })
}

test("a freed report whose head then moves leaves the row unfenced, and is not posted again at the head that moved away", async () => {
  const { tend } = await interruptedReview()
  await tend.tick()
  tend.github(n, { head: newer })
  await tend.refresh()
  await tend.tick()
  await tend.tick()
  expect(tend.seen().find((entry) => entry.number === n)).toMatchObject({ headline: "reviewing" })
  expect(posts(tend)).toHaveLength(1)
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
})

test("a Post claim that opened its own assignment and never reached GitHub is freed, not fenced for good", async () => {
  const { tend } = await interruptedPost()
  await tend.rebootRemembering(n, claimsAs({ created: true }))
  await tend.tick()
  expect(rowOf(tend)?.refusal ?? null).toBeNull()
  expect(posts(tend)).toHaveLength(1)
})

test("one PR whose check finds a mismatch does not stop another PR's freed review from posting once", async () => {
  const other = 3693
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }, { number: other, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  const assignmentOf = (pr: number) => tend.explain(pr).lanes.review.assigned[0]!.assignmentIds[0]!
  for (const pr of [n, other]) {
    tend.githubRefusesPostAfterEffectOnce("response lost")
    const session = (await tend.remembered(pr)).session!
    await tend.reports.review(session, { pr })
    tend.worker(session, "resting")
  }
  await tend.tick()
  expect(tend.troubles()).toBe(`#${n} settle: response lost\n#${other} settle: response lost`)
  await tend.rebootRemembering(n, claimsAs({ sessionId: "someone-else" }))
  const postsFor = (pr: number) => posts(tend).filter((event) => event.pr === pr)
  await tend.tick()
  expect(tend.troubles()).toContain(`#${n} effect: Tend could not check`)
  expect(postsFor(other)).toHaveLength(1)
  await tend.tick()
  expect(postsFor(other)).toHaveLength(2)
  expect(postsFor(n)).toHaveLength(1)
  await tend.tick()
  expect(postsFor(other)).toHaveLength(2)
})

test("a Post still in flight is not freed by the pass, and settles from GitHub once its response is lost", async () => {
  const { tend, assignment } = await held()
  const release = tend.githubHoldsNextPost()
  const posting = tend.press.post(n)
  await Promise.resolve()
  while (posts(tend).length === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  release("response lost")
  await expect(posting).rejects.toThrow("response lost")
  tend.github(n, { recordedReviews: sourceReview(posts(tend)[0]!.body) })
  await tend.tick()
  expect(posts(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft).toBeNull()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ assignmentId: assignment, id: `review-head:${head}`, scope: head }))
})

test("a GitHub read that fails during the check leaves the claim for the next pass", async () => {
  const { tend } = await interruptedReview()
  tend.whileEveryNestedGitHubAnswers(() => { throw new Error("GitHub is unreachable") })
  await tend.tick()
  tend.whileEveryNestedGitHubAnswers(null)
  expect(posts(tend)).toHaveLength(1)
  await tend.tick()
  await tend.tick()
  expect(posts(tend)).toHaveLength(2)
})

test("a failed check does not overwrite an unrelated error on the row", async () => {
  const { tend } = await interruptedPost()
  tend.worker("sess-1", "running")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, actionError: "The rebase was pushed, but the PR was not marked ready.", bindings: { ...memory.bindings, review: { ...memory.bindings.review!, phase: "running" } } }))
  await tend.tick()
  expect(rowOf(tend)?.refusal).toBe("The rebase was pushed, but the PR was not marked ready.")
})

test("a failed check is the PR's trouble, and it clears once the claim is resolved by another path", async () => {
  const { tend } = await interruptedReview()
  await tend.rebootRemembering(n, claimsAs({ sessionId: "someone-else" }))
  await tend.tick()
  expect(tend.troubles()).toContain("could not check")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, uncertainEffects: {} }) as typeof memory)
  await tend.tick()
  expect(tend.troubles()).toBe("")
})
