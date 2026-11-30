import { describe, expect, test } from "bun:test"

import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import reviewerRole from "../../../../roles/reviewer/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, head, listed, ok, pull, TEND } from "../../../../toolkits/github/fixtures"
import pr from "../../../../toolkits/pr/index"
import review from "../../../../toolkits/review/index"
import reviewers, { briefOf, changedLetter, CLOSED_ENDS, HEAD_MOVED, LOOK_MS, NOT_OPEN } from "./index"

const REST = "https://api.github.com/repos/o/r"

const REVIEWS = `${REST}/pulls/7/reviews`

const FILES = `${REST}/pulls/7/files?per_page=100&page=1`

const LINK = "https://github.com/o/r/pull/7"

const KIM = { __typename: "User", login: "kim-okafor" }

const lead = defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

type Shown = { readonly number: number; readonly version: number; readonly author: Json; readonly state: string }

const opened = (number: number, version: number, author: Json): Shown => ({ number, version, author, state: "OPEN" })

const planted = () => {
  const g: Garden = garden({ toolkits: [reviewers, github, pr, review], roles: [lead, reviewerRole] })
  g.choose("github.token", "t0ken")
  g.choose("repository", "https://github.com/o/r")
  const head = g.wear("lead")
  for (const toolkit of ["reviewers", "pr", "github"]) expect(g.carry(idOf(head), "lead", toolkit).kind).toBe("done")
  const looks = { count: 0 }
  const queue = (shown: readonly Shown[]) => {
    looks.count += 1
    answer(
      g.world.http,
      ok({
        data: {
          rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-01-05T10:00:00Z" },
          repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: shown.map((one) => ({ ...(listed(one.number, one.version) as { readonly [field: string]: Json }), updatedAt: `2026-01-01T00:00:${String(looks.count).padStart(2, "0")}Z` })) } },
        },
      }),
    )
    for (const one of shown) answer(g.world.http, detailOf({ ...pull(one.number, one.version), author: one.author, state: one.state }, { login: TEND }))
  }
  const look = async (shown: readonly Shown[]) => {
    queue(shown)
    await g.advance(LOOK_MS)
    return g.acted()
  }
  const starts = () => g.record().starts.filter((one) => one.role === "reviewer")
  const living = () => starts().filter((one) => g.roster.roster().entries.some((entry) => entry.id === one.tendy)).map((one) => one.tendy)
  return { g, head, look, starts, living }
}

const refusal = (answered: Answer): string => (answered.kind === "refused" ? `${answered.refusal.kind.kind}: ${answered.refusal.why}` : answered.kind)

const BOT = { __typename: "Bot", login: "renovate" }

const SIGNED_IN = { __typename: "User", login: TEND }

const reviewerOn = async () => {
  const planting = planted()
  await planting.look([opened(7, 1, KIM)])
  const [first] = planting.starts()
  if (first === undefined) throw new Error("no Reviewer started")
  return { ...planting, reviewer: first.tendy, as: planting.g.tendOf(first.tendy) }
}

const shownAt = (g: Garden, version: number, state: string): void => answer(g.world.http, detailOf({ ...pull(7, version), author: KIM, state }, { login: TEND }))

const read = async (g: Garden, as: Tend, version: number): Promise<Answer> => {
  shownAt(g, version, "OPEN")
  g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
  return as.call("review.work", {})
}

const reviewsSent = (g: Garden) =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === REVIEWS)
    .map((one) => {
      const body = JSON.parse(new TextDecoder().decode(one.body ?? new Uint8Array())) as { readonly event: string; readonly body: string }
      return [body.event, ...body.body.split("\n\n").slice(0, 2)]
    })

describe("reviewers, carried by the head of a garden, reviews what others open in its repository", () => {
  test("a pull request another login opened starts one Reviewer inside the head's garden, briefed on that pull request alone, once however often the listener looks", async () => {
    const { g, head, look, starts } = planted()
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    const parents = starts().map((one) => g.roster.roster().entries.find((entry) => entry.id === one.tendy)?.parent ?? null)
    expect([starts().map((one) => one.brief), parents]).toEqual([[briefOf(LINK)], [idOf(head)]])
  })

  test("one the signed-in login opened, and one a bot opened, start none", async () => {
    const { look, starts } = planted()
    await look([opened(7, 1, SIGNED_IN)])
    await look([opened(7, 1, BOT)])
    await look([opened(7, 1, { __typename: "User", login: TEND.toUpperCase() })])
    expect(starts()).toEqual([])
  })

  test("a moved head tells the living Reviewer the work changed and starts none; once that Reviewer has ended, the next moved head starts a new one, and the same head again starts no third", async () => {
    const { g, look, starts, living, reviewer } = await reviewerOn()
    await look([opened(7, 2, KIM)])
    const toldOnce = g.record().mails.filter((one) => one.to === reviewer).map((one) => one.body)
    await g.leave(reviewer, { kind: "tendy", tendy: g.home })
    await look([opened(7, 2, KIM)])
    const afterEnded = starts().length
    await look([opened(7, 3, KIM)])
    await look([opened(7, 3, KIM)])
    expect([toldOnce, afterEnded, starts().length, living().length]).toEqual([[changedLetter], 1, 2, 1] as never)
  })

  test("a merged or closed pull request starts none, and its living Reviewer is ended", async () => {
    const { g, look, starts, living, reviewer } = await reviewerOn()
    await look([opened(8, 1, KIM), { ...opened(9, 1, KIM), state: "MERGED" }, { ...opened(10, 1, KIM), state: "CLOSED" }].slice(1))
    const ends = g.record().ends.filter((one) => one.tendy === reviewer).map((one) => one.why)
    expect([starts().length, living(), ends]).toEqual([1, [], [CLOSED_ENDS]] as never)
  })

  test("with automations off the listener does not look: nothing is asked of GitHub and nothing starts; on again, it looks", async () => {
    const { g, look, starts } = planted()
    g.choose("automations", "off")
    await look([opened(7, 1, KIM)])
    const sentOff = g.world.http.sent().length
    g.choose("automations", "on")
    await g.advance(LOOK_MS)
    await g.acted()
    expect([sentOff, starts().length]).toEqual([0, 1])
  })

  test("the started Reviewer reads the pull request and posts its review as a comment whose first line says the verdict, never an approval and never a request for changes", async () => {
    const { g, as } = await reviewerOn()
    const work = await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: `${LINK}#pullrequestreview-41` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    const done = work.kind === "done" ? (work.done as { readonly [field: string]: Json }) : {}
    expect([done["pullRequest"], done["head"], approved.kind, asked.kind, reviewsSent(g)]).toEqual([
      LINK,
      head(7, 1),
      "done",
      "done",
      [
        ["COMMENT", "Verdict: approve", "abc1234: ran the kettle tests."],
        ["COMMENT", "Verdict: changes asked", "src/kettle.ts:1 boils dry."],
      ],
    ] as never)
  })

  test("a review is posted only on the head the Reviewer read, and only while the pull request is open: otherwise it is refused in words and nothing is posted", async () => {
    const { g, as } = await reviewerOn()
    const unread = await as.call("review.post", { verdict: "approve", words: "Looks fine." })
    await read(g, as, 1)
    shownAt(g, 2, "OPEN")
    const moved = await as.call("review.post", { verdict: "approve", words: "Looks fine." })
    shownAt(g, 1, "MERGED")
    const merged = await as.call("review.post", { verdict: "approve", words: "Looks fine." })
    expect([refusal(unread), refusal(moved), refusal(merged), reviewsSent(g)]).toEqual([`invalid: ${HEAD_MOVED}`, `invalid: ${HEAD_MOVED}`, `gone: ${NOT_OPEN}`, []] as never)
  })
})
