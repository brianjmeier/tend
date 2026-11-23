import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import reviewer from "../../roles/reviewer/index"
import github from "../github/index"
import { answer, detail, ok } from "../github/fixtures"
import review from "../review/index"
import { ONE, REST, writesSent } from "./fixtures"
import pr from "./index"
import { REVIEW_BRIEF } from "./reviewing"

const LEAD = defineRole({ id: "lead", tools: ["pr.startReviewer"], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const FILES = `${REST}/pulls/1/files?per_page=100&page=1`

const REVIEWS = `${REST}/pulls/1/reviews`

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const startedOf = (answered: Answer): TendyId => {
  if (answered.kind !== "done") throw new Error(`not started: ${JSON.stringify(answered)}`)
  return String(answered.done["started"]) as TendyId
}

const onPull = async () => {
  const g = garden({ toolkits: [github, pr, review], roles: [LEAD, reviewer] })
  g.choose("github.token", "t0ken")
  const lead = g.wear("lead")
  const started = await lead.call("pr.startReviewer", ONE)
  const id = startedOf(started)
  const entry = () => g.roster.roster().entries.find((one) => one.id === id)!
  return { g, lead, id, entry, as: g.tendOf(id) }
}

describe("a Reviewer started on a pull request, holding the pr toolkit's reviewer part", () => {
  test("pr.startReviewer starts one Reviewer inside the caller's garden, briefed to review what it is handed, and listed review.work and review.post", async () => {
    const { g, lead, entry } = await onPull()
    const calls = g.holds(entry()).tools.map((one): string => one.call)
    expect([entry().role, entry().parent, g.record().starts.map((one) => one.brief), calls.includes("review.work"), calls.includes("review.post")]).toEqual(["reviewer", idOf(lead), [REVIEW_BRIEF], true, true] as never)
  })

  test("review.work answers the pull request's facts and the first page of its diff, read from GitHub now", async () => {
    const { g, as } = await onPull()
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
    const read = await as.call("review.work", {})
    const done = read.kind === "done" ? (read.done as { readonly [field: string]: Json }) : {}
    expect([read.kind, done["pull"], (done["facts"] as { readonly number: number } | undefined)?.number, ((done["diff"] as { readonly files: readonly { readonly path: string }[] } | undefined)?.files ?? []).map((one) => one.path)]).toEqual(["done", ONE, 1, ["src/kettle.ts"]] as never)
  })

  test("review.post posts one review on GitHub as the Reviewer: approve as an approval, ask for changes as a change request, each with its words; it starts no Tendy and changes no role", async () => {
    const { g, entry, as } = await onPull()
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "https://github.com/o/r/pull/1#pullrequestreview-40" }))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: "https://github.com/o/r/pull/1#pullrequestreview-41" }))
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    const sent = writesSent(g).map((one) => [one.method, one.url, (one.body as { readonly event: string }).event, String((one.body as { readonly body: string }).body).split("\n\n")[0]])
    expect([approved.kind, asked.kind, sent, g.record().starts.length, entry().role]).toEqual([
      "done",
      "done",
      [
        ["POST", REVIEWS, "APPROVE", "abc1234: ran the kettle tests."],
        ["POST", REVIEWS, "REQUEST_CHANGES", "src/kettle.ts:1 boils dry."],
      ],
      1,
      "reviewer",
    ] as never)
  })

  test("a Reviewer on a pull request whose turn ends without review.post is reminded once by code", async () => {
    const { g, id } = await onPull()
    g.endTurn(id)
    expect(g.record().mails.filter((one) => one.to === id).map((one) => one.body)).toEqual(["Your turn ended without a call to review.post, which the work you hold owes. Call review.post once that work is done."])
  })

  test("two Reviewers started by one lead each read their own pull request", async () => {
    const { g, lead, as } = await onPull()
    const other = g.tendOf(startedOf(await lead.call("pr.startReviewer", { ...ONE, number: 2 })))
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "u" }))
    g.world.http.respond("POST", `${REST}/pulls/2/reviews`, ok({ id: 41, html_url: "u" }))
    await as.call("review.post", { verdict: "approve", words: "One." })
    await other.call("review.post", { verdict: "approve", words: "Two." })
    expect(writesSent(g).map((one) => one.url)).toEqual([REVIEWS, `${REST}/pulls/2/reviews`])
  })
})
