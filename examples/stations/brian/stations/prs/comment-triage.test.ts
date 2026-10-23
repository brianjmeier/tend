import { expect, test } from "bun:test"

import type { CheapAnswer, CheapAsk, CheapModel } from "./lib/cheap-model"
import { tendOf } from "./testing/tend"
import { ME } from "./testing/world"

const n = 3680
const now = Date.parse("2026-09-11T12:00:00Z")
const CODERABBIT_FAILURE = "> [!CAUTION]\n> CodeRabbit couldn't produce a complete response for this pull request. Please try again later."

const answering = (...answers: (CheapAnswer | Error)[]) => {
  const asked: CheapAsk[] = []
  const cheap: CheapModel = {
    ask: async (input) => {
      asked.push(input)
      const answer = answers.shift()
      if (answer === undefined) throw new Error("triage was asked with no answer queued")
      if (answer instanceof Error) throw answer
      return answer
    },
  }
  return { asked, cheap }
}

const fixRows = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.explain(n).lanes.fix
const startedGoals = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.flatMap((event) => event.kind === "started" ? [event.goal] : [])

const withComment = (comment: { id: string; by: string; words: string; isBot?: boolean }) => ({ switches: { fixing: "on" as const }, prs: [{
  number: n, author: ME, title: "Guard the import preview", remembered: { selfReviewedAtHead: true }, reviewBot: "reviewedHead" as const, comments: [{ at: now - 5 * 60_000, ...comment }],
}] })

test("a CodeRabbit failure comment that triage says needs no work owes no fix, starts no worker, and the desk says why", async () => {
  const { asked, cheap } = answering({ text: '{"needsWork": false, "why": "CodeRabbit only reports that it failed; it asks for nothing."}' })
  const tend = await tendOf(withComment({ id: "rabbit-failed", by: "coderabbitai", isBot: true, words: CODERABBIT_FAILURE }), { cheap })
  await tend.tick()
  expect(fixRows(tend).assigned).toEqual([])
  expect(startedGoals(tend)).toEqual([])
  expect(tend.rows()[0]!.commentsNeedingNoWork).toEqual(["comment from @coderabbitai needs no work: CodeRabbit only reports that it failed; it asks for nothing."])
  expect(asked).toHaveLength(1)
  expect(asked[0]!.job).toBe("commentTriage")
  expect(asked[0]!.prompt).toContain(CODERABBIT_FAILURE)
  expect(asked[0]!.prompt).toContain("@coderabbitai")
  expect(asked[0]!.prompt).toContain("Guard the import preview")
})

test("a person's rename request that triage says needs work owes the fix, and the brief carries why", async () => {
  const { cheap } = answering({ text: '{"needsWork": true, "why": "asks to rename parseRows to readRows"}' })
  const tend = await tendOf(withComment({ id: "please-rename", by: "reviewer-alpha", words: "Please rename parseRows to readRows." }), { cheap })
  await tend.tick()
  expect(fixRows(tend).assigned.map((entry) => entry.id)).toEqual(["comment:please-rename"])
  expect(fixRows(tend).assigned[0]!.reason).toBe("comment from @reviewer-alpha needs work: asks to rename parseRows to readRows")
  expect(startedGoals(tend)).toHaveLength(1)
  expect(startedGoals(tend)[0]).toContain("@reviewer-alpha commented on the PR: asks to rename parseRows to readRows")
  expect(tend.rows()[0]!.commentsNeedingNoWork).toEqual([])
})

test.each([
  ["a timeout", { trouble: "pi call failed: /bin/sh timed out after 30000ms" }],
  ["an answer that is not JSON", { text: "Sure! This comment needs work." }],
  ["JSON of the wrong shape", { text: '{"needsWork": "yes"}' }],
  ["a refused model", { trouble: "model x costs $5.00 per 1M input tokens; commentTriage allows at most $0.50." }],
] as const)("%s owes the fix as before", async (_, answer) => {
  const { cheap } = answering(answer)
  const tend = await tendOf(withComment({ id: "unclear", by: "reviewer-alpha", words: "Hmm, what about the empty case?" }), { cheap })
  await tend.tick()
  expect(fixRows(tend).assigned.map((entry) => [entry.id, entry.reason])).toEqual([["comment:unclear", "standalone PR comment may be a review"]])
  expect(startedGoals(tend)[0]).toContain("@reviewer-alpha left a PR comment that may ask for work; read it")
})

test("a triage call that throws owes the fix as before", async () => {
  const { cheap } = answering(new Error("runner broke"))
  const tend = await tendOf(withComment({ id: "thrown", by: "reviewer-alpha", words: "Hmm, what about the empty case?" }), { cheap })
  await tend.tick()
  expect(fixRows(tend).assigned.map((entry) => entry.id)).toEqual(["comment:thrown"])
})

test("one comment is triaged once across passes, even after the station restarts", async () => {
  const { asked, cheap } = answering({ text: '{"needsWork": false, "why": "a thank-you note"}' })
  const tend = await tendOf(withComment({ id: "thanks", by: "reviewer-alpha", words: "Thanks, looks good!" }), { cheap })
  await tend.tick()
  await tend.refresh()
  await tend.reboot()
  await tend.refresh()
  expect(asked).toHaveLength(1)
  expect(fixRows(tend).assigned).toEqual([])
  expect(tend.rows()[0]!.commentsNeedingNoWork).toEqual(["comment from @reviewer-alpha needs no work: a thank-you note"])
})

test("a comment on someone else's PR is never triaged: no fix is owed there anyway", async () => {
  const { asked, cheap } = answering()
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: "reviewer-beta", reviewBot: "reviewedHead", comments: [{ id: "theirs", at: now - 5 * 60_000, by: "reviewer-alpha", words: "Please rename X." }] }] }, { cheap })
  await tend.tick()
  expect(asked).toEqual([])
})
