import { expect, test } from "bun:test"

import { idOf } from "./testing/ledger"
import { tendOf } from "./testing/tend"
import { headOf, ME } from "./testing/world"

const n = 3691
const head = headOf(n)
const posted = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.filter((event) => event.kind === "posted")

const heldReviewer = async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  const assignment = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  return { tend, assignment }
}

test("a Fix assignment cannot file a GitHub review or claim review credit", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  const assignment = tend.explain(n).lanes.fix.assigned[0]!.assignmentIds[0]!
  await expect(tend.reports.review("sess-1", { pr: n })).rejects.toThrow("cannot file reviewed from the fix assignment")
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect(tend.explain(n).history.recent).toEqual([])
  expect(tend.explain(n).lanes.fix.assigned.map(idOf)).toContain(`ci:${head}`)
})

test("a held reviewer cannot bypass the person's Post by filing a landing continuation", async () => {
  const { tend, assignment } = await heldReviewer()
  await expect(tend.reports.review("sess-1", { pr: n })).rejects.toThrow("only the person's Post")
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  await tend.press.post(n)
  expect(posted(tend)).toHaveLength(1)
})

test("moved-head Post captures B, whose initial reviewed report may land without spending held A", async () => {
  const tend = await tendOf({ prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.press.review(n)
  await tend.tick()
  const held = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  const nextHead = "b".repeat(40)
  tend.github(n, { head: nextHead })
  await tend.refresh()
  await tend.press.post(n)
  const newer = tend.explain(n).lanes.review.assigned.find((entry) => entry.assignmentIds.some((id) => id !== held))?.assignmentIds[0]
  expect(newer).toBeDefined()
  await tend.reports.review("sess-1", { pr: n, head: nextHead })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toHaveLength(1)
  expect(posted(tend)[0]).toMatchObject({ head: nextHead })
  expect(tend.explain(n).history.recent.some((entry) => entry.assignmentId === newer && entry.scope === nextHead)).toBe(true)
})

test("held A keeps its continuation after newer B completes with nothing: A's revision stays held and is never published", async () => {
  const { tend, assignment: held } = await heldReviewer()
  tend.github(n, { head: "b".repeat(40) })
  await tend.tick()
  const newer = tend.explain(n).lanes.review.assigned.find((entry) => entry.assignmentIds.some((id) => id !== held))?.assignmentIds[0]
  expect(newer).toBeDefined()
  await tend.reports.review("sess-1", { pr: n, head: "b".repeat(40), hold: true, why: "the moved head needs a decision" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).landing?.why).toBe("the moved head needs a decision")
})

test("a held reviewer can revise the same draft without publishing it", async () => {
  const { tend, assignment } = await heldReviewer()
  await tend.reports.review("sess-1", { pr: n, hold: true, why: "the updated finding needs a decision" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).landing?.why).toBe("the updated finding needs a decision")
  await tend.press.post(n)
  expect(posted(tend)).toHaveLength(1)
})

test("a self-review that asks for changes owes Workers its findings: the author is briefed once with them and nothing stays owed", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, isDraft: true, remembered: { session: { id: "the-author", state: "resting", role: "hand" } } }] })
  await tend.tick()
  const reviewer = tend.happened.find((item) => item.kind === "started")
  expect(reviewer?.kind).toBe("started")
  if (reviewer?.kind !== "started") return
  await tend.reports.review(reviewer.session, { pr: n, hold: true, findings: ["the parser needs its guard"] })
  tend.worker(reviewer.session, "resting")
  await tend.tick()
  await tend.tick()
  const told = tend.happened.filter((item) => item.kind === "spoken" && item.session === "the-author")
  expect(told).toHaveLength(1)
  expect(told[0]).toMatchObject({ words: expect.stringContaining(`Self-review of PR #${n}`) })
  expect(tend.explain(n).lanes.revise.outstanding).toEqual([])
  expect(tend.explain(n).lanes.fix.outstanding).toEqual([])
})

test("a self-review's findings wait for a running author and reach it once it rests", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, isDraft: true, remembered: { session: { id: "active-author", state: "resting", role: "hand" } } }] })
  await tend.tick()
  const reviewer = tend.happened.find((item) => item.kind === "started")
  expect(reviewer?.kind).toBe("started")
  if (reviewer?.kind !== "started") return
  tend.worker("active-author", "running")
  await tend.reports.review(reviewer.session, { pr: n, hold: true, event: "REQUEST_CHANGES", findings: ["the parser needs its guard"] })
  tend.worker(reviewer.session, "resting")
  await tend.tick()
  const handed = () => tend.happened.filter((item) => item.kind === "revisionHanded")
  expect(handed()).toEqual([])
  expect(tend.explain(n).lanes.revise.outstanding.map(idOf)).toEqual([`self-review:${head}:1`])
  tend.worker("active-author", "resting")
  await tend.tick()
  expect(handed()).toHaveLength(1)
  expect(tend.explain(n).lanes.revise.outstanding).toEqual([])
})

test("Post never reaches GitHub if its pre-effect durable claim cannot be saved", async () => {
  const { tend } = await heldReviewer()
  tend.fileRefusesIn(0, "disk full")
  await expect(tend.press.post(n)).rejects.toThrow("disk full")
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
})

test("Post does not duplicate a GitHub review when durable settlement fails after the effect", async () => {
  const { tend } = await heldReviewer()
  tend.fileRefusesIn(1, "disk full")
  await expect(tend.press.post(n)).rejects.toThrow("disk full")
  expect(posted(tend)).toHaveLength(1)
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  expect(tend.explain(n).history.total).toBe(0)
  await tend.reboot()
  await expect(tend.press.post(n)).rejects.toThrow()
  expect(posted(tend)).toHaveLength(1)
})

test("a bound worker's report survives a restart while GitHub is resting and settles once the board is read", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  tend.githubRefusesFor(10)
  await tend.reboot().catch(() => {})
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.explain(n).history.total).toBe(0)
  tend.wait(11)
  await tend.refresh()
  await tend.tick()
  expect(tend.explain(n).history.recent.length).toBeGreaterThan(0)
})

test("the board keeps the last read PRs across a restart while GitHub is resting", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  tend.githubRefusesFor(10)
  await tend.reboot().catch(() => {})
  expect(tend.draw().rows.map((row) => row.number)).toContain(n)
})
