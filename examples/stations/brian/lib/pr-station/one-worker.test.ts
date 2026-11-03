import { afterEach, expect, test } from "bun:test"

import { QUIET_FIXER_MS } from "./store"
import { tendOf, type Tend } from "./testing/tend"
import { headOf, ME, NOW, type Happened, type WorldPull } from "./testing/world"

const n = 4201
const PUSHED = "e".repeat(40)
const REPUSHED = "d".repeat(40)
const MINUTE_MS = 60_000
const APPROVAL = { id: "PRR_alpha", head: headOf(n), by: "reviewer-alpha", state: "APPROVED" as const, body: "LGTM. Later, cover the retry edge." }

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const standing = async (pull: WorldPull, fixing: "on" | "off" = "on"): Promise<Tend> => {
  const tend = await tendOf({ switches: { fixing }, prs: [pull] })
  stands.push(tend)
  return tend
}
const started = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")
const spokenTo = (tend: Tend, session: string) => tend.happened.filter((event): event is Extract<Happened, { kind: "spoken" }> => event.kind === "spoken" && event.session === session)
const retired = (tend: Tend) => tend.happened.filter((event) => event.kind === "retired").map((event) => (event as { session: string }).session)
const authorStarts = (tend: Tend) => started(tend).filter((event) => !event.goal.includes("Use the `review-pr` skill"))
const reviewerStarts = (tend: Tend) => started(tend).filter((event) => event.goal.includes("Use the `review-pr` skill"))
const rests = async (tend: Tend, session: string) => {
  tend.worker(session, "resting")
  await tend.tick()
}

const approved: WorldPull = { number: n, author: ME, ci: "green", isApproved: true, recordedReviews: [APPROVAL], remembered: { selfReviewedAtHead: true } }

const followedUp = async () => {
  const tend = await standing(approved)
  await tend.tick()
  const [author] = authorStarts(tend)
  expect(author?.goal).toContain("follow-ups")
  await tend.reports.followups(author!.session, { pr: n, followups: [] })
  await rests(tend, author!.session)
  return { tend, author: author!.session }
}

test("on one PR a followups round, a fix round and a verdict round reach the same author session, and no second author Worker starts", async () => {
  const { tend, author } = await followedUp()
  tend.github(n, { ci: "failing", failingChecks: ["unit"] })
  await tend.refresh()
  await tend.tick()
  expect(spokenTo(tend, author).some((event) => event.words.includes(`Fix PR #${n}`))).toBe(true)
  await tend.reports.fix(author, { pr: n, verdict: "already-fixed" })
  await rests(tend, author)
  tend.github(n, { ci: "green", dequeuedReason: "failed_checks" })
  await tend.refresh()
  await tend.tick()
  expect(spokenTo(tend, author).some((event) => event.words.includes("The merge queue ejected"))).toBe(true)
  expect(authorStarts(tend).map((event) => event.session)).toEqual([author])
  expect(tend.logged().filter((line) => line.includes(`started for #${n} on`))).toEqual([`started Worker ${author} for #${n}'s followups: 1 started for #${n} on ${NOW.slice(0, 10)}`])
  expect(tend.store().rows().find((row) => row.number === n)?.session?.id).toBe(author)
})

test("a rebase on that PR wakes the same author session for the round after it", async () => {
  const { tend, author } = await followedUp()
  await tend.press.rebase(n)
  expect(tend.happened.some((event) => event.kind === "rebased")).toBe(true)
  tend.github(n, { head: PUSHED, ci: "failing", failingChecks: ["unit"], recordedReviews: [], isApproved: false })
  await tend.refresh()
  await tend.tick()
  await tend.tick()
  expect(spokenTo(tend, author).some((event) => event.words.includes(`Fix PR #${n}`))).toBe(true)
  expect(authorStarts(tend).map((event) => event.session)).toEqual([author])
})

const fixedThenReviewed = async () => {
  const tend = await standing({ number: n, author: ME, ci: "failing", failingChecks: ["unit"], reviewBot: "reviewedHead" })
  await tend.tick()
  const [author] = authorStarts(tend)
  await tend.reports.fix(author!.session, { pr: n, verdict: "fixed", pushed: PUSHED })
  tend.github(n, { head: PUSHED, lastCommitBy: ME, ci: "green" })
  await rests(tend, author!.session)
  await tend.refresh()
  await tend.tick()
  const [reviewer] = reviewerStarts(tend)
  expect(reviewer).toBeDefined()
  return { tend, author: author!, reviewer: reviewer! }
}

test("two self-review rounds on one PR use one reviewer session: the second restarts it, resets its folder to the new head before the brief, and provisions no clone", async () => {
  const { tend, author, reviewer } = await fixedThenReviewed()
  await tend.reports.review(reviewer.session, { pr: n, head: PUSHED, event: "APPROVE", why: "clean" })
  await rests(tend, reviewer.session)
  tend.worker(author.session, "resting")
  const before = tend.happened.length
  tend.github(n, { head: REPUSHED, lastCommitBy: ME, ci: "green" })
  await tend.refresh()
  await tend.press.review(n)
  await tend.tick()
  const round = tend.happened.slice(before).filter((event) => ["restarted", "folderReset", "spoken", "started", "retired"].includes(event.kind) && (!("session" in event) || event.session === reviewer.session || event.kind === "started"))
  expect(round.map((event) => event.kind).slice(0, 3)).toEqual(["restarted", "folderReset", "spoken"])
  expect(round[1]).toEqual({ kind: "folderReset", checkout: reviewer.checkout, branch: `brian/the-${n}`, head: REPUSHED })
  expect((round[2] as { words: string }).words).toContain(`at head ${REPUSHED.slice(0, 7)}`)
  expect(reviewerStarts(tend).map((event) => event.session)).toEqual([reviewer.session])
  expect(retired(tend)).not.toContain(reviewer.session)
  expect(reviewer.checkout).not.toBe(author.checkout)
  expect(tend.store().rows().find((row) => row.number === n)?.workers).toEqual({ author: author.session, reviewer: reviewer.session })
})

test("a merged PR retires its author Worker and its reviewer session, which frees both clones", async () => {
  const { tend, author, reviewer } = await fixedThenReviewed()
  await tend.reports.review(reviewer.session, { pr: n, head: PUSHED, event: "APPROVE", why: "clean" })
  await rests(tend, reviewer.session)
  tend.github(n, { isMerged: true })
  await tend.refresh()
  await tend.tick()
  expect(retired(tend)).toEqual(expect.arrayContaining([author.session, reviewer.session]))
})

test("Brian's Fix press for a fresh fixer retires the quiet author Worker and starts a new one", async () => {
  const tend = await standing({ number: n, author: ME, ci: "failing", failingChecks: ["unit"], reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } })
  await tend.tick()
  const [quiet] = authorStarts(tend)
  tend.worker(quiet!.session, "resting")
  await tend.rebootRemembering(n, (memory) => ({ ...memory, sessions: { ...memory.sessions, fix: { ...memory.sessions.fix!, running: false, reported: false } } }))
  tend.wait(QUIET_FIXER_MS / MINUTE_MS)
  await tend.tick()
  await tend.tick()
  expect(tend.store().read().memories.get(n)?.question?.text).toContain("start a fresh fixer")
  await tend.press.fix(n)
  await tend.tick()
  expect(retired(tend)).toContain(quiet!.session)
  const fresh = authorStarts(tend).map((event) => event.session)
  expect(fresh).toHaveLength(2)
  expect(fresh[1]).not.toBe(quiet!.session)
  expect(tend.store().read().memories.get(n)?.sessions.fix?.id).toBe(fresh[1])
})
