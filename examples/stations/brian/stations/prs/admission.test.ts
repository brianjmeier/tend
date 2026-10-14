import { expect, test } from "bun:test"

import { idOf } from "./testing/ledger"
import { tendOf } from "./testing/tend"
import type { Report } from "./memory"
import { headOf, ME } from "./testing/world"

const n = 3691
const head = headOf(n)
const posted = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.filter((event) => event.kind === "posted")
const reviewed = (assignmentId: string, phase: "initial" | "continuation", land: boolean): Extract<Report, { kind: "reviewed" }> => ({ kind: "reviewed", assignmentId, phase, head, summary: "the reviewed diff", verdict: "APPROVE", findings: [], land, heldFor: land ? [] : ["first-time"], why: "reviewed at the captured head" })

const heldReviewer = async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  const assignment = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, hold: true })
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
  expect(tend.reportAdmission("sess-1", reviewed(assignment, "initial", true))).toMatchObject({ kind: "refused", why: expect.stringContaining("cannot file reviewed from the fix assignment") })
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect(tend.explain(n).history.recent).toEqual([])
  expect(tend.explain(n).lanes.fix.assigned.map(idOf)).toContain(`ci:${head}`)
})

test("a held reviewer cannot bypass the person's Post by filing a landing continuation", async () => {
  const { tend, assignment } = await heldReviewer()
  expect(tend.reportAdmission("sess-1", reviewed(assignment, "continuation", true))).toMatchObject({ kind: "refused", why: expect.stringContaining("only the person's Post") })
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, phase: "continuation" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  await tend.press.post(n)
  expect(posted(tend)).toHaveLength(1)
})

test("held A cannot publish a moved-head continuation while newer B is working", async () => {
  const { tend, assignment: held } = await heldReviewer()
  const nextHead = "b".repeat(40)
  tend.github(n, { head: nextHead })
  await tend.tick()
  const newer = tend.explain(n).lanes.review.assigned.find((entry) => entry.assignmentIds.some((id) => id !== held))?.assignmentIds[0]
  expect(newer).toBeDefined()
  expect(tend.reportAdmission("sess-1", { ...reviewed(held, "continuation", true), head: nextHead })).toMatchObject({ kind: "refused", why: expect.stringContaining("only the person's Post") })
  await tend.reports.review("sess-1", { pr: n, assignmentId: held, phase: "continuation", head: nextHead })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
  expect(tend.explain(n).lanes.review.assigned.some((item) => item.assignmentIds.includes(newer!))).toBe(true)
})

test("moved-head Post captures B, whose initial reviewed report may land without spending held A", async () => {
  const tend = await tendOf({ prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.press.review(n)
  await tend.tick()
  const held = tend.explain(n).lanes.review.assigned[0]!.assignmentIds[0]!
  await tend.reports.review("sess-1", { pr: n, assignmentId: held, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  const nextHead = "b".repeat(40)
  tend.github(n, { head: nextHead })
  await tend.refresh()
  await tend.press.post(n)
  const newer = tend.explain(n).lanes.review.assigned.find((entry) => entry.assignmentIds.some((id) => id !== held))?.assignmentIds[0]
  expect(newer).toBeDefined()
  expect(tend.reportAdmission("sess-1", { ...reviewed(newer!, "initial", true), head: nextHead })).toMatchObject({ kind: "accepted" })
  await tend.reports.review("sess-1", { pr: n, assignmentId: newer!, head: nextHead })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toHaveLength(1)
  expect(posted(tend)[0]).toMatchObject({ head: nextHead })
  expect(tend.explain(n).history.recent.some((entry) => entry.assignmentId === newer && entry.scope === nextHead)).toBe(true)
})

test("a held reviewer can revise the same draft without publishing it", async () => {
  const { tend, assignment } = await heldReviewer()
  expect(tend.reportAdmission("sess-1", reviewed(assignment, "continuation", false))).toMatchObject({ kind: "accepted" })
  await tend.reports.review("sess-1", { pr: n, assignmentId: assignment, phase: "continuation", hold: true, why: "the updated finding needs a decision" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).landing?.why).toBe("the updated finding needs a decision")
  await tend.press.post(n)
  expect(posted(tend)).toHaveLength(1)
})

test("a self-review that asks for changes owes the fix lane its findings: the completed fixer is woken once, briefed with them", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  const first = tend.explain(n).lanes.fix.assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed", assignmentId: first })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { isDraft: true, ci: "green" })
  await tend.refresh()
  await tend.tick()
  const reviewer = tend.happened.find((item) => item.kind === "started" && item.session !== "sess-1")
  expect(reviewer?.kind).toBe("started")
  if (reviewer?.kind !== "started") return
  await tend.reports.review(reviewer.session, { pr: n, hold: true })
  tend.worker(reviewer.session, "resting")
  await tend.tick()
  await tend.tick()
  expect(tend.explain(n).lanes.fix.assigned.map(idOf)).toEqual([`self-review:${head}`])
  const told = tend.happened.filter((item) => item.kind === "spoken" && item.session === "sess-1")
  expect(told).toHaveLength(1)
  expect(told[0]).toMatchObject({ words: expect.stringContaining(`Self-review of PR #${n}`) })
})

test("a self-review's findings wait for a running author and reach it as its next fix brief once it rests", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, isDraft: true, remembered: { session: { id: "active-author", state: "resting", role: "fix" } } }] })
  await tend.tick()
  const reviewer = tend.happened.find((item) => item.kind === "started")
  expect(reviewer?.kind).toBe("started")
  if (reviewer?.kind !== "started") return
  tend.worker("active-author", "running")
  await tend.reports.review(reviewer.session, { pr: n, hold: true })
  tend.worker(reviewer.session, "resting")
  await tend.tick()
  const toAuthor = () => tend.happened.filter((item) => item.kind === "spoken" && item.session === "active-author")
  expect(toAuthor()).toEqual([])
  expect(tend.explain(n).lanes.fix.outstanding.map(idOf)).toEqual([`self-review:${head}`])
  tend.worker("active-author", "resting")
  await tend.tick()
  expect(toAuthor()).toHaveLength(1)
  expect(tend.explain(n).lanes.fix.assigned.map(idOf)).toEqual([`self-review:${head}`])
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
