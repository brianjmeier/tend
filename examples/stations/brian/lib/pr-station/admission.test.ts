import { expect, test } from "bun:test"

import { clockOf } from "../text"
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

test("Post on a draft whose head moved to one nobody asks for a review of says so and starts no reviewer", async () => {
  const { tend } = await heldReviewer()
  tend.github(n, { head: "b".repeat(40), requestedReviewers: [] })
  await tend.refresh()
  const startsBefore = tend.happened.filter((event) => event.kind === "started").length
  await expect(tend.press.post(n)).rejects.toThrow(`#${n} moved to bbbbbbb; the draft at ${head.slice(0, 7)} is out of date, and no review runs now: nothing asks for a review at that head.`)
  expect(tend.happened.filter((event) => event.kind === "started")).toHaveLength(startsBefore)
  expect(posted(tend)).toEqual([])
})

test("Post on a draft whose head moved while CI is red still starts the reviewer", async () => {
  const { tend, assignment: held } = await heldReviewer()
  const nextHead = "b".repeat(40)
  tend.github(n, { head: nextHead, ci: "failing" })
  await tend.refresh()
  const wordsBefore = tend.happened.filter((event) => event.kind === "spoken").length
  await tend.press.post(n)
  expect(tend.happened.filter((event) => event.kind === "spoken")).toHaveLength(wordsBefore + 1)
  const assigned = tend.explain(n).lanes.review.assigned.find((entry) => entry.id === `review-head:${nextHead}`)
  expect(assigned?.assignmentIds).toHaveLength(1)
  expect(assigned?.assignmentIds).not.toContain(held)
  expect(posted(tend)).toEqual([])
})

test("a draft whose head moved says so on its row, before Post is pressed", async () => {
  const { tend } = await heldReviewer()
  tend.github(n, { head: "b".repeat(40), ci: "failing" })
  await tend.refresh()
  expect(tend.seen().find((seen) => seen.number === n)?.headline).toContain(`draft at ${head.slice(0, 7)} · head moved`)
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

const restartedWhileResting = async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  tend.githubRefusesFor(10)
  return tend
}

test("a report filed before the board is read again is kept, then credited when the head has not moved", async () => {
  const tend = await restartedWhileResting()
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

test("a pushed report from a fixer of before the split, filed before the board is read again, is never credited to a head it was not made against", async () => {
  const tend = await restartedWhileResting()
  const moved = "c".repeat(40)
  await tend.reboot().catch(() => {})
  tend.wear("sess-1", [])
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed" })
  tend.worker("sess-1", "resting")
  tend.github(n, { head: moved })
  tend.wait(11)
  await tend.refresh()
  await tend.tick()
  expect(tend.explain(n).history.recent.map((entry) => entry.scope)).toEqual([head])
})

test("a press on a seeded row is refused in plain words and the draw shows the row without presses", async () => {
  const tend = await restartedWhileResting()
  await tend.reboot().catch(() => {})
  await tend.tick()
  for (const press of [() => tend.press.fix(n), () => tend.press.toWorkers(n)]) {
    const refused = await press().then(() => "", (error: Error) => error.message)
    expect(refused).toContain("Refused, nothing was queued: this board has not read its source since Tend restarted.")
    expect(refused).toContain(`Its next read is due at ${clockOf(tend.draw().restingUntil!)}`)
    expect(refused).not.toContain("this runs after the next read")
  }
  expect(tend.draw().isSeeded).toBe(true)
  expect(tend.draw().rows.map((row) => row.press)).toEqual([null])
})

test("a held draft's repeat filed before the next read does not publish or change the draft", async () => {
  const { tend } = await heldReviewer()
  tend.githubRefusesFor(10)
  await tend.reboot().catch(() => {})
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.wait(11)
  await tend.refresh()
  await tend.tick()
  expect(posted(tend)).toEqual([])
  expect((await tend.remembered(n)).draft?.head).toBe(head)
})

const lastRead = async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  return { tend, text: tend.lastReadFile()! }
}

test("a corrupt last-read file never stops the station", async () => {
  const { tend } = await lastRead()
  tend.writeLastRead("{not json")
  await tend.reboot()
  expect(tend.draw().rows.map((row) => row.number)).toContain(n)
})

test("a last-read file of an old shape is ignored", async () => {
  const { tend } = await lastRead()
  tend.writeLastRead(JSON.stringify({ version: 0, facts: [] }))
  tend.githubRefusesFor(10)
  await tend.reboot().catch(() => {})
  expect(tend.draw().rows).toEqual([])
})

test("one bad fact among good ones is dropped and the rest are kept", async () => {
  const { tend, text } = await lastRead()
  const saved = JSON.parse(text) as { version: number; facts: unknown[] }
  tend.writeLastRead(JSON.stringify({ ...saved, facts: [...saved.facts, { number: 7 }] }))
  tend.githubRefusesFor(10)
  await tend.reboot().catch(() => {})
  expect(tend.draw().rows.map((row) => row.number)).toEqual([n])
})
