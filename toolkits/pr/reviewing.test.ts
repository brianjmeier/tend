import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import reviewer from "../../roles/reviewer/index"
import github from "../github/index"
import { answer, detail, head, ok } from "../github/fixtures"
import review from "../review/index"
import { ONE, REST, writesSent } from "./fixtures"
import pr from "./index"
import { HEAD_MOVED, notThisGarden, REVIEW_BRIEF, UNCHOSEN } from "./reviewing"

const LEAD = defineRole({ id: "lead", tools: ["pr.startReviewer"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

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

const posts = (g: ReturnType<typeof garden>) => writesSent(g).filter((one) => one.method === "POST")

const shown = async (g: ReturnType<typeof garden>, as: Tend, version: number): Promise<Answer> => {
  answer(g.world.http, detail(1, version))
  g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
  return as.call("review.work", {})
}

const gitRemote = (url: string) => ({ kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode(`${url}\n`), stderr: new Uint8Array() } }) as const

const planted = () => {
  const g = garden({ toolkits: [github, pr, review], roles: [LEAD, reviewer] })
  g.choose("github.token", "t0ken")
  return g
}

const refusal = (answered: Answer): string => (answered.kind === "refused" ? `${answered.refusal.kind.kind}: ${answered.refusal.why}` : answered.kind)

const onPull = async () => {
  const g = planted()
  g.choose("repository", "https://github.com/o/r.git")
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

  test("pr.startReviewer starts a Reviewer only on a pull request of this garden's repository, the one chosen for the garden, as an address or a checkout whose origin it reads; any other, or none chosen, is refused in words and starts nothing", async () => {
    const unchosen = planted()
    const none = await unchosen.wear("lead").call("pr.startReviewer", ONE)
    const byAddress = planted()
    byAddress.choose("repository", "git@github.com:o/r.git")
    const lead = byAddress.wear("lead")
    const elsewhere = await lead.call("pr.startReviewer", { owner: "x", repo: "r", number: 1 })
    const mine = await lead.call("pr.startReviewer", { owner: "O", repo: "R", number: 1 })
    const byFolder = planted()
    byFolder.choose("repository", "/work/shelf")
    byFolder.world.processes.scriptArgs("git", ["-C", "/work/shelf", "remote", "get-url", "origin"], gitRemote("https://github.com/o/shelf"))
    const folderLead = byFolder.wear("lead")
    const folderElsewhere = await folderLead.call("pr.startReviewer", ONE)
    const folderMine = await folderLead.call("pr.startReviewer", { owner: "o", repo: "shelf", number: 3 })
    expect([refusal(none), refusal(elsewhere), mine.kind, refusal(folderElsewhere), folderMine.kind, [unchosen, byAddress, byFolder].map((one) => one.record().starts.length)]).toEqual([
      `invalid: ${UNCHOSEN}`,
      `denied: ${notThisGarden("x/r", "o/r")}`,
      "done",
      `denied: ${notThisGarden("o/r", "o/shelf")}`,
      "done",
      [0, 1, 1],
    ] as never)
  })

  test("review.work answers the pull request's facts and the first page of its diff, read from GitHub now", async () => {
    const { g, as } = await onPull()
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
    const read = await as.call("review.work", {})
    const done = read.kind === "done" ? (read.done as { readonly [field: string]: Json }) : {}
    expect([read.kind, done["pull"], (done["facts"] as { readonly number: number } | undefined)?.number, ((done["diff"] as { readonly files: readonly { readonly path: string }[] } | undefined)?.files ?? []).map((one) => one.path)]).toEqual(["done", ONE, 1, ["src/kettle.ts"]] as never)
  })

  test("review.post posts one review on GitHub as a comment pinned to the head the Reviewer read, never an approval or a change request: its first line says the verdict in fixed words, then its words; it starts no Tendy and changes no role", async () => {
    const { g, entry, as } = await onPull()
    await shown(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "https://github.com/o/r/pull/1#pullrequestreview-40" }))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: "https://github.com/o/r/pull/1#pullrequestreview-41" }))
    answer(g.world.http, detail(1, 1))
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    answer(g.world.http, detail(1, 1))
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    const sent = posts(g).map((one) => {
      const body = one.body as { readonly event: string; readonly body: string; readonly commit_id: string }
      return [one.method, one.url, body.event, body.commit_id, ...body.body.split("\n\n").slice(0, 2)]
    })
    expect([approved.kind, asked.kind, sent, g.record().starts.length, entry().role]).toEqual([
      "done",
      "done",
      [
        ["POST", REVIEWS, "COMMENT", head(1, 1), "Verdict: approve", "abc1234: ran the kettle tests."],
        ["POST", REVIEWS, "COMMENT", head(1, 1), "Verdict: changes asked", "src/kettle.ts:1 boils dry."],
      ],
      1,
      "reviewer",
    ] as never)
  })

  test("a post is for the head the Reviewer was shown: once the head moved, and before any read, it is refused in words and nothing is posted on GitHub", async () => {
    const { g, as } = await onPull()
    const unread = await as.call("review.post", { verdict: "approve", words: "Looks fine." })
    await shown(g, as, 1)
    answer(g.world.http, detail(1, 2))
    const moved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    const kinds = [unread, moved].map((one) => (one.kind === "refused" ? `${one.refusal.kind.kind}: ${one.refusal.why}` : one.kind))
    expect([kinds, posts(g).length]).toEqual([[`invalid: ${HEAD_MOVED}`, `invalid: ${HEAD_MOVED}`], 0] as never)
  })

  test("a Reviewer on a pull request whose turn ends without review.post is reminded once by code", async () => {
    const { g, id } = await onPull()
    g.endTurn(id)
    expect(g.record().mails.filter((one) => one.to === id).map((one) => one.body)).toEqual(["Your turn ended without a call to review.post, which the work you hold owes. Call review.post once that work is done."])
  })

  test("a Reviewer that ends leaves no record of its pull request behind, and its lead's other Reviewer keeps its own", async () => {
    const { g, lead, id } = await onPull()
    const other = startedOf(await lead.call("pr.startReviewer", { ...ONE, number: 2 }))
    await g.leave(id, { kind: "tendy", tendy: g.home })
    expect((await g.keys("pr")).filter((key) => key.startsWith("reviewing/"))).toEqual([`reviewing/${idOf(lead)}/${other}`])
  })

  test("two Reviewers started by one lead each read their own pull request", async () => {
    const { g, lead, as } = await onPull()
    const other = g.tendOf(startedOf(await lead.call("pr.startReviewer", { ...ONE, number: 2 })))
    await shown(g, as, 1)
    answer(g.world.http, detail(2, 1))
    g.world.http.respond("GET", `${REST}/pulls/2/files?per_page=100&page=1`, ok([]))
    await other.call("review.work", {})
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "u" }))
    g.world.http.respond("POST", `${REST}/pulls/2/reviews`, ok({ id: 41, html_url: "u" }))
    answer(g.world.http, detail(1, 1))
    await as.call("review.post", { verdict: "approve", words: "One." })
    answer(g.world.http, detail(2, 1))
    await other.call("review.post", { verdict: "approve", words: "Two." })
    expect(posts(g).map((one) => one.url)).toEqual([REVIEWS, `${REST}/pulls/2/reviews`])
  })
})
