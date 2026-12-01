import { describe, expect, test } from "bun:test"

import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import reviewerRole from "../../../../roles/reviewer/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, head, listed, ok, pull, TEND } from "../../../../toolkits/github/fixtures"
import pr from "../../../../toolkits/pr/index"
import review from "../../../../toolkits/review/index"
import reviewers, { AUTO_REVIEW, briefOf, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, LOOK_MS, NOT_OPEN } from "./index"

const REST = "https://api.github.com/repos/o/r"

const REVIEWS = `${REST}/pulls/7/reviews`

const COMMENTS = `${REST}/issues/7/comments`

const FILES = `${REST}/pulls/7/files?per_page=100&page=1`

const LINK = "https://github.com/o/r/pull/7"

const KIM = { __typename: "User", login: "kim-okafor" }

const lead = defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

type Shown = { readonly number: number; readonly version: number; readonly author: Json; readonly state: string; readonly facts: { readonly [field: string]: Json } }

const ASKED = { reviewRequests: { nodes: [{ requestedReviewer: { login: TEND } }] } }

const opened = (number: number, version: number, author: Json): Shown => ({ number, version, author, state: "OPEN", facts: ASKED })

const shownWith = (shown: Shown, facts: { readonly [field: string]: Json }): Shown => ({ ...shown, facts: { ...shown.facts, ...facts } })

const failing = (names: readonly string[]): { readonly [field: string]: Json } => ({
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE", contexts: { pageInfo: { hasNextPage: false }, nodes: names.map((name) => ({ __typename: "CheckRun", name, status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-01-01T10:00:00Z" })) } } } }] },
})

const planted = (auto: boolean) => {
  const g: Garden = garden({ toolkits: [reviewers, github, pr, review], roles: [lead, reviewerRole] })
  g.choose("github.token", "t0ken")
  g.choose("repository", "https://github.com/o/r")
  g.choose(AUTO_REVIEW, auto)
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
    for (const one of shown) answer(g.world.http, detailOf({ ...pull(one.number, one.version), author: one.author, state: one.state, ...one.facts }, { login: TEND }))
  }
  const look = async (shown: readonly Shown[]) => {
    queue(shown)
    await g.advance(LOOK_MS)
    return g.acted()
  }
  const lookAnswering = async (shown: Shown) => {
    queue([shown])
    answer(g.world.http, detailOf({ ...pull(shown.number, shown.version), author: shown.author, state: shown.state, ...shown.facts }, { login: TEND }))
    g.world.http.respond("POST", COMMENTS, ok({ id: 90, html_url: `${LINK}#issuecomment-90` }))
    await g.advance(LOOK_MS)
    return g.acted()
  }
  const starts = () => g.record().starts.filter((one) => one.role === "reviewer")
  const living = () => starts().filter((one) => g.roster.roster().entries.some((entry) => entry.id === one.tendy)).map((one) => one.tendy)
  const said = () =>
    g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === COMMENTS)
      .map((one) => (JSON.parse(new TextDecoder().decode(one.body ?? new Uint8Array())) as { readonly body: string }).body)
  return { g, head, look, lookAnswering, starts, living, said }
}

const refusal = (answered: Answer): string => (answered.kind === "refused" ? `${answered.refusal.kind.kind}: ${answered.refusal.why}` : answered.kind)

const BOT = { __typename: "Bot", login: "renovate" }

const SIGNED_IN = { __typename: "User", login: TEND }

const reviewerOn = async () => {
  const planting = planted(true)
  await planting.look([opened(7, 1, KIM)])
  const [first] = planting.starts()
  if (first === undefined) throw new Error("no Reviewer started")
  return { ...planting, reviewer: first.tendy, as: planting.g.tendOf(first.tendy) }
}

const shownAt = (g: Garden, version: number, state: string): void => answer(g.world.http, detailOf({ ...pull(7, version), author: KIM, state, ...ASKED }, { login: TEND }))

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
      const body = JSON.parse(new TextDecoder().decode(one.body ?? new Uint8Array())) as { readonly event: string; readonly commit_id: string; readonly body: string }
      return [body.event, body.commit_id, body.body.split("\n\n")[0]]
    })

describe("reviewers, carried by the head of a garden, reviews what others open in its repository", () => {
  test("with Auto Review on, a pull request nobody asked the owner to review starts none", async () => {
    const { look, starts } = planted(true)
    await look([shownWith(opened(7, 1, KIM), { reviewRequests: { nodes: [{ requestedReviewer: { login: "quince" } }] } })])
    expect(starts()).toEqual([])
  })

  test("a pull request with conflicts is told so once over three looks and starts none; once they are resolved, one starts", async () => {
    const { look, lookAnswering, starts, said } = planted(true)
    const conflicting = shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" })
    await lookAnswering(conflicting)
    await look([conflicting])
    await look([conflicting])
    const before = starts().length
    await look([opened(7, 2, KIM)])
    expect([said(), before, starts().length]).toEqual([[conflictLine("main")], 0, 1] as never)
  })

  test("a pull request GitHub has not yet said merges cleanly is told nothing and starts none", async () => {
    const { look, starts, said } = planted(true)
    await look([shownWith(opened(7, 1, KIM), { mergeable: "UNKNOWN" })])
    await look([shownWith(opened(7, 1, KIM), { mergeable: "UNKNOWN" })])
    expect([said(), starts()]).toEqual([[], []] as never)
  })

  test("failing checks are named once per head, again at a new head still failing, and once they pass one starts", async () => {
    const { look, lookAnswering, starts, said } = planted(true)
    await lookAnswering(shownWith(opened(7, 1, KIM), failing(["unit", "lint"])))
    await look([shownWith(opened(7, 1, KIM), failing(["unit", "lint"]))])
    await lookAnswering(shownWith(opened(7, 2, KIM), failing(["unit"])))
    const before = starts().length
    await look([opened(7, 3, KIM)])
    expect([said(), before, starts().length]).toEqual([[failingLine(["lint", "unit"], head(7, 1)), failingLine(["unit"], head(7, 2))], 0, 1] as never)
  })

  test("with Auto Review off nothing is posted and nothing starts, however many looks", async () => {
    const { look, starts, said } = planted(false)
    await look([opened(7, 1, KIM), shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }), shownWith(opened(9, 1, KIM), failing(["unit"]))])
    await look([opened(7, 1, KIM), shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }), shownWith(opened(9, 1, KIM), failing(["unit"]))])
    expect([said(), starts()]).toEqual([[], []] as never)
  })

  test("a pull request another login opened starts one Reviewer inside the head's garden, briefed on that pull request alone, once however often the listener looks", async () => {
    const { g, head, look, starts } = planted(true)
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    const parents = starts().map((one) => g.roster.roster().entries.find((entry) => entry.id === one.tendy)?.parent ?? null)
    expect([starts().map((one) => one.brief), parents]).toEqual([[briefOf(LINK, null)], [idOf(head)]])
  })

  test("one the signed-in login opened, and one a bot opened, start none", async () => {
    const { look, starts } = planted(true)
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
    const { g, look, starts } = planted(true)
    g.choose("automations", "off")
    await look([opened(7, 1, KIM)])
    const sentOff = g.world.http.sent().length
    g.choose("automations", "on")
    await g.advance(LOOK_MS)
    await g.acted()
    expect([sentOff, starts().length]).toEqual([0, 1])
  })

  test("the started Reviewer's approve is an approval on GitHub and its ask for changes a request for changes, each pinned to the commit it read, with its words and no verdict line", async () => {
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
        ["APPROVE", head(7, 1), "abc1234: ran the kettle tests."],
        ["REQUEST_CHANGES", head(7, 1), "src/kettle.ts:1 boils dry."],
      ],
    ] as never)
  })

  test("a Reviewer started on a new head after the last one ended is briefed with the head of the last review posted", async () => {
    const { g, look, starts, reviewer, as } = await reviewerOn()
    await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    await g.leave(reviewer, { kind: "tendy", tendy: g.home })
    await look([opened(7, 2, KIM)])
    expect(starts().map((one) => one.brief)).toEqual([briefOf(LINK, null), briefOf(LINK, head(7, 1))])
  })

  test("the Reviewer calling pr.review itself to approve is refused, and GitHub is not called", async () => {
    const { g, as } = await reviewerOn()
    const sent = g.world.http.sent().length
    const approved = await as.call("pr.review", { owner: "o", repo: "r", number: 7, commit: head(7, 1), verdict: "approve", body: "Looks right." })
    expect([approved.kind, g.world.http.sent().length]).toEqual(["refused", sent] as never)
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
