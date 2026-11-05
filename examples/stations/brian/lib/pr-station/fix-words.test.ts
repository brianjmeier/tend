import { afterEach, expect, test } from "bun:test"

import { wordsVerdict } from "../reviewer-requests"
import { fixBrief } from "./briefs"
import { EMPTY_MEMORY, NO_CLIMB, type PullRequest } from "./memory"
import { factsOf } from "./testing/board"
import { AGENT_SESSION, AN_AGENT, tendOf, type Tend } from "./testing/tend"
import { ME, NO_BOT_ROUNDS, type WorldPull } from "./testing/world"

const n = 4106
const WORDS = "work the unresolved review threads, reply on each, keep draft"
const QUOTE = "have the PRs lead work Alan's threads on 4106"

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const draft = (over: Partial<WorldPull> = {}): WorldPull => ({ number: n, author: ME, isDraft: true, ci: "green", reviewBot: "reviewedHead", threads: [{ by: "reviewer-alpha" }], remembered: { selfReviewedAtHead: true }, ...over })
const standing = async (pull: WorldPull = draft()) => {
  const tend = await tendOf({ switches: { fixing: "off", reviewing: "off" }, prs: [pull] })
  stands.push(tend)
  await tend.tick()
  return tend
}
const goals = (tend: Tend) => tend.happened.flatMap((event) => (event.kind === "started" && event.goal.startsWith("Fix PR") ? [event.goal] : []))
const fixerOf = (tend: Tend) => tend.happened.flatMap((event) => (event.kind === "started" && event.goal.startsWith("Fix PR") ? [event.session] : []))[0]!
const subject = (pull: WorldPull): PullRequest => ({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS })

test("an agent's fix with words on a draft runs the full fix brief when Safety found Brian's words, and keeps his quote and where he said it", async () => {
  const tend = await standing()
  await tend.press.fix(n, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE))
  const memory = tend.store().read().memories.get(n)!
  expect(memory.asked).toBe(true)
  expect(memory.instruction).toEqual({ by: "agent", callsign: AN_AGENT, sessionId: AGENT_SESSION, brian: { quote: QUOTE, to: "sandy-bear" }, text: WORDS })
  await tend.tick()
  const [goal] = goals(tend)
  expect(goal).toContain("review threads await your reply")
  expect(goal).not.toContain("Do not address review threads")
  expect(goal).toContain(`Brian, in words to sandy-bear: “${QUOTE}”`)
  expect(goal).toContain(WORDS)
})

test("without Brian's words found, an agent's fix with words on a draft runs only the rebase, and its answer says why and what to do", async () => {
  const tend = await standing(draft({ hasConflicts: true }))
  const answer = await tend.press.fix(n, WORDS, "agent", "Safety allows ordinary PR work.")
  expect(tend.store().read().memories.get(n)!.asked).toBe(false)
  const rebaseOnly = "rebaseOnly" in answer ? answer.rebaseOnly : ""
  expect(rebaseOnly).toContain("Safety found no words of Brian's asking for this")
  expect(rebaseOnly).toContain("ask Brian for them with mcp__tend__sessions_ask")
  await tend.tick()
  const [goal] = goals(tend)
  expect(goal).toContain("rebase-only pass on a draft")
  expect(goal).toContain("Do not address review threads")
})

test("a person's fix with words on a draft runs the full brief, with no rebase-only note", async () => {
  const tend = await standing()
  const answer = await tend.press.fix(n, WORDS, "user")
  expect(answer).not.toHaveProperty("rebaseOnly")
  await tend.tick()
  expect(goals(tend)[0]).not.toContain("Do not address review threads")
})

test("a draft that is behind but not conflicting gets a rebase brief with no CONFLICTING line; a conflicting one keeps it", () => {
  const behind = fixBrief(subject(draft({ hasConflicts: false })), ME)
  expect(behind).not.toContain("CONFLICTING")
  expect(behind).toContain("behind")
  expect(behind).toContain("without conflicts")
  expect(fixBrief(subject(draft({ hasConflicts: true })), ME)).toContain("CONFLICTING")
})

test("when a lead's full fix round settles, the lead gets one mail naming the PR, the outcome and the summary", async () => {
  const tend = await standing()
  await tend.press.fix(n, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE))
  await tend.tick()
  await tend.reports.fix(fixerOf(tend), { pr: n, verdict: "fixed", pushed: "e".repeat(40), summary: "replied on all 10 threads" })
  await tend.tick()
  const mails = tend.callerMails()
  expect(mails).toHaveLength(1)
  expect(mails[0]!.sessionId).toBe(AGENT_SESSION)
  expect(mails[0]!.body).toContain(`#${n}`)
  expect(mails[0]!.body).toContain("done")
  expect(mails[0]!.body).toContain("replied on all 10 threads")
  expect(mails[0]!.body).toContain("full fix round")
  expect(mails[0]!.body).not.toContain("not done")
})

test("a rebase-only round's mail says the caller's words were not done", async () => {
  const tend = await standing(draft({ hasConflicts: true }))
  await tend.press.fix(n, WORDS, "agent", null)
  await tend.tick()
  await tend.reports.fix(fixerOf(tend), { pr: n, verdict: "fixed", pushed: "e".repeat(40), summary: "rebased onto main" })
  await tend.tick()
  const [mail] = tend.callerMails()
  expect(mail!.body).toContain("rebase-only")
  expect(mail!.body).toContain("your words were not done")
  expect(mail!.body).toContain("rebased onto main")
})

test("no mail goes to a caller whose session is gone", async () => {
  const tend = await standing()
  await tend.press.fix(n, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE))
  await tend.tick()
  tend.callerGone(AGENT_SESSION)
  await tend.reports.fix(fixerOf(tend), { pr: n, verdict: "fixed", pushed: "e".repeat(40), summary: "done" })
  await tend.tick()
  expect(tend.callerMails()).toEqual([])
})
