import { describe, expect, test } from "bun:test"
import { defineRole, type Json, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, detailOf, head, ok, pull, signedIn, status, TEND, type Pull } from "../github/fixtures"
import { allSent, ONE } from "./fixtures"
import pr from "./index"
import { WATCH_LOOK_MS } from "./watch"

const REQUESTED = "https://api.github.com/repos/o/r/pulls/1/requested_reviewers"
const LISTED = ["fern-dev", "moss-dev", TEND, "o/kettles", "acme/kettles"]
const AUTHOR = { __typename: "User", login: TEND }
const GRAPHQL = "https://api.github.com/graphql"
const WHOLE = { hasPreviousPage: false, startCursor: null }

const tools = (but: string | null) => Object.keys(pr.tools).map((name) => `pr.${name}`).filter((call) => call !== but)

const role = (id: string, but: string | null) => defineRole({ id, tools: [...tools(but), "github.pulls"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

type Shown = { readonly version: number; readonly draft: boolean; readonly state: string; readonly ci: string | null; readonly pushed: string; readonly requested: readonly string[]; readonly reviews: readonly (readonly [string, number])[] }

const PUSHED = "2026-01-05T08:00:00.000Z"

const READY: Shown = { version: 1, draft: false, state: "OPEN", ci: "SUCCESS", pushed: PUSHED, requested: [], reviews: [] }

const shownOf = (shown: Shown, number: number, author: string): Pull => ({
  ...pull(number, shown.version),
  author: { ...AUTHOR, login: author },
  isDraft: shown.draft,
  state: shown.state,
  commits: { nodes: [{ commit: { committedDate: shown.pushed, statusCheckRollup: shown.ci === null ? null : { state: shown.ci } } }] },
  reviewRequests: { nodes: shown.requested.map((login) => ({ requestedReviewer: { login } })) },
  reviews: { pageInfo: WHOLE, nodes: shown.reviews.map(([login, version], at) => ({ id: `R${at}`, author: { __typename: "User", login }, authorAssociation: "MEMBER", state: "COMMENTED", body: "", commit: { oid: head(number, version) } })) },
})

type Held = { readonly g: Garden; readonly me: TendyId }

const held = async (as: "fixer" | "builder", listed: readonly string[]): Promise<Held> => {
  const g = garden({ toolkits: [github, pr], roles: [role("fixer", null), role("builder", "pr.requestReview")] })
  signedIn(g.world.processes, "t0ken")
  g.choose("automations", "on")
  if (listed.length > 0) g.choose("pr.reviewers", listed.map((login) => ({ login })))
  const tend = g.wear(as)
  await tend.call("pr.take", ONE)
  return { g, me: (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home) as TendyId }
}

const look = async (g: Garden, shown: Shown, reads: number): Promise<string | null> => {
  Array.from({ length: reads }).forEach(() => answer(g.world.http, detailOf(shownOf(shown, 1, TEND), { login: TEND })))
  await g.advance(WATCH_LOOK_MS)
  return (await g.acted()).filter((one) => String(one.listener) === "watch").map((one) => (one.outcome.kind === "failed" ? one.outcome.refusal.why : one.outcome.kind)).at(-1) ?? null
}

const requests = (g: Garden): readonly Json[] => allSent(g).filter((sent) => sent.method === "POST" && sent.url === REQUESTED).map((sent) => sent.body)

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const answering = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach(() => g.world.http.respond("POST", REQUESTED, ok({})))
}

describe("the person's list of reviewers is asked by code on each held pull request", () => {
  test("a held, open, ready pull request with green checks gets every listed reviewer requested once, in one request, through the holder's own call, the author and a team of another organisation left out; a second look with nothing changed requests nobody", async () => {
    const { g } = await held("fixer", LISTED)
    answering(g, 2)
    await look(g, READY, 2)
    await look(g, READY, 2)
    expect(requests(g)).toEqual([{ reviewers: ["fern-dev", "moss-dev"], team_reviewers: ["kettles"] }])
  })

  test("a reviewer requested now or with a review at the head is not asked", async () => {
    const { g } = await held("fixer", LISTED)
    answering(g, 1)
    await look(g, { ...READY, requested: ["fern-dev"], reviews: [["moss-dev", 1]] }, 2)
    expect(requests(g)).toEqual([{ reviewers: [], team_reviewers: ["kettles"] }])
  })

  test("a new head makes a reviewer whose review stands on an older head due again, once", async () => {
    const { g } = await held("fixer", ["fern-dev", "moss-dev"])
    answering(g, 3)
    await look(g, READY, 2)
    await look(g, { ...READY, version: 2, requested: ["moss-dev"], reviews: [["fern-dev", 1]] }, 2)
    await look(g, { ...READY, version: 2, requested: ["moss-dev"], reviews: [["fern-dev", 1]] }, 2)
    expect(requests(g)).toEqual([
      { reviewers: ["fern-dev", "moss-dev"], team_reviewers: [] },
      { reviewers: ["fern-dev"], team_reviewers: [] },
    ])
  })

  test("a draft, a closed or merged pull request, and checks not green yet request nobody", async () => {
    const shown: readonly Shown[] = [{ ...READY, draft: true }, { ...READY, state: "CLOSED" }, { ...READY, state: "MERGED" }, { ...READY, ci: "PENDING" }, { ...READY, ci: "FAILURE" }]
    const sent: (readonly Json[])[] = []
    for (const one of shown) {
      const { g } = await held("fixer", LISTED)
      await look(g, one, 1)
      sent.push(requests(g))
    }
    expect(sent).toEqual(shown.map(() => []))
  })

  test("an empty list requests nobody; a pull request nobody holds, and automations off in the garden, read nothing", async () => {
    const empty = await held("fixer", [])
    await look(empty.g, READY, 1)
    const off = await held("fixer", LISTED)
    off.g.choose("automations", "off")
    await off.g.advance(WATCH_LOOK_MS)
    const nobody = garden({ toolkits: [github, pr], roles: [role("fixer", null)] })
    signedIn(nobody.world.processes, "t0ken")
    nobody.choose("automations", "on")
    nobody.choose("pr.reviewers", [{ login: "fern-dev" }])
    nobody.wear("fixer")
    await nobody.advance(WATCH_LOOK_MS)
    expect([requests(empty.g), ...[off.g, nobody].map((g) => allSent(g).filter((sent) => sent.url !== "https://api.github.com/user").length)]).toEqual([[], 0, 0])
  })

  test("a fault reading GitHub requests nobody", async () => {
    const { g } = await held("fixer", LISTED)
    answer(g.world.http, status(500, [], ""))
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    expect(requests(g)).toEqual([])
  })

  test("a request GitHub does not take fails the look in words that leave the Tendy nothing to do, writes no letter of its own, and is tried again on the next look", async () => {
    const { g, me } = await held("fixer", ["fern-dev"])
    g.world.http.respond("POST", REQUESTED, status(500, [], ""))
    g.world.http.respond("POST", REQUESTED, status(500, [], ""))
    answering(g, 1)
    const before = lettersTo(g, me).length
    const looks = [await look(g, READY, 2), await look(g, READY, 2), await look(g, READY, 2), await look(g, READY, 1)]
    const failing = "Tend could not ask fern-dev to review https://github.com/o/r/pull/1 from the person's list of reviewers this time: GitHub did not take the request. Tend tries again on its next look, and there is nothing for you to do."
    expect([requests(g).length, lettersTo(g, me).length - before, looks]).toEqual([3, 0, [failing, failing, "settled", "settled"]])
  })

  test("a holder whose role does not pick pr.requestReview is told once, and nothing is sent", async () => {
    const { g, me } = await held("builder", ["fern-dev"])
    const before = lettersTo(g, me).length
    await look(g, READY, 1)
    await look(g, READY, 1)
    const told = lettersTo(g, me).slice(before)
    expect([requests(g), told.length]).toEqual([[], 1])
    expect(told).toEqual(["Tend could not ask fern-dev to review https://github.com/o/r/pull/1 from the person's list of reviewers this time: the request was not let through. Tend tries again on its next look, and there is nothing for you to do."])
  })

  test("a head with no checks at all is asked once it is older than the review bot's head age, and a younger one waits", async () => {
    const young = await held("fixer", ["fern-dev"])
    young.g.choose("pr.botNudgeAfter", "30")
    const now = young.g.clock.now()
    await look(young.g, { ...READY, ci: null, pushed: new Date(now - 20 * 60_000).toISOString() }, 1)
    const old = await held("fixer", ["fern-dev"])
    old.g.choose("pr.botNudgeAfter", "30")
    answering(old.g, 1)
    await look(old.g, { ...READY, ci: null, pushed: new Date(old.g.clock.now() - 26 * 60_000).toISOString() }, 2)
    expect([requests(young.g), requests(old.g)]).toEqual([[], [{ reviewers: ["fern-dev"], team_reviewers: [] }]])
  })

  test("a list whose value cannot be read makes the look fail in words and asks nobody", async () => {
    const { g } = await held("fixer", [])
    g.choose("pr.reviewers", [{ name: "fern-dev" }])
    await look(g, READY, 1)
    const failed = (await g.acted()).filter((one) => String(one.listener) === "watch").map((one) => (one.outcome.kind === "failed" ? one.outcome.refusal.why : one.outcome.kind))
    expect([failed.length, failed.every((why) => why.startsWith("the person's list of reviewers could not be read, so nobody was asked: ")), requests(g)]).toEqual([1, true, []])
  })

  test("of two held, ready, green pull requests, only the one the account Tend writes as wrote gets the person's reviewers; the other is left as it is, with no failure and no letter", async () => {
    const { g, me } = await held("fixer", ["fern-dev"])
    const tend = g.tendOf(me)
    await tend.call("pr.take", { ...ONE, number: 2 })
    const before = lettersTo(g, me).length
    answer(g.world.http, detailOf(shownOf(READY, 1, TEND), { login: TEND }))
    answer(g.world.http, detailOf(shownOf(READY, 1, TEND), { login: TEND }))
    answer(g.world.http, detailOf(shownOf(READY, 2, "reed-dev"), { login: TEND }))
    answering(g, 1)
    await g.advance(WATCH_LOOK_MS)
    const acted = (await g.acted()).filter((one) => String(one.listener) === "watch").map((one) => one.outcome.kind)
    const posted = allSent(g).filter((sent) => sent.method === "POST" && sent.url.endsWith("/requested_reviewers")).map((sent) => sent.url)
    expect([posted, acted, lettersTo(g, me).length - before]).toEqual([[REQUESTED], ["settled"], 0])
  })
  test("asking rides on the watch's own read: a look over two held pull requests reads each once from GitHub and no more", async () => {
    const { g, me } = await held("fixer", ["fern-dev"])
    await g.tendOf(me).call("pr.take", { ...ONE, number: 2 })
    const before = allSent(g).filter((sent) => sent.url === GRAPHQL).length
    answer(g.world.http, detailOf(shownOf({ ...READY, requested: ["fern-dev"] }, 1, TEND), { login: TEND }))
    answer(g.world.http, detailOf(shownOf({ ...READY, requested: ["fern-dev"] }, 2, TEND), { login: TEND }))
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    expect([allSent(g).filter((sent) => sent.url === GRAPHQL).length - before, requests(g)]).toEqual([2, []])
  })
  test("a reviewer the person took off by hand, asked before with no review and not requested now, is left off on the next head", async () => {
    const { g } = await held("fixer", ["fern-dev"])
    answering(g, 2)
    await look(g, READY, 2)
    await look(g, { ...READY, version: 2 }, 2)
    expect(requests(g)).toEqual([{ reviewers: ["fern-dev"], team_reviewers: [] }])
  })

  test("a reviewer with a review on an older head is asked again once on a new head, and not again on the head after when taken off by hand with no newer review", async () => {
    const { g } = await held("fixer", ["fern-dev"])
    answering(g, 3)
    await look(g, READY, 2)
    await look(g, { ...READY, version: 2, reviews: [["fern-dev", 1]] }, 2)
    await look(g, { ...READY, version: 3, reviews: [["fern-dev", 1]] }, 2)
    expect(requests(g)).toEqual([
      { reviewers: ["fern-dev"], team_reviewers: [] },
      { reviewers: ["fern-dev"], team_reviewers: [] },
    ])
  })

  test("a listed team is asked once per pull request, not again on a new head", async () => {
    const { g } = await held("fixer", ["o/kettles"])
    answering(g, 2)
    await look(g, READY, 2)
    await look(g, { ...READY, version: 2 }, 2)
    expect(requests(g)).toEqual([{ reviewers: [], team_reviewers: ["kettles"] }])
  })
  test("a name GitHub refuses is asked alone, kept so it is never posted again, and told once by name, while the others on the list are asked", async () => {
    const { g, me } = await held("fixer", ["fern-dev", "nettle-dev"])
    g.world.http.respond("POST", REQUESTED, status(422, [], ""))
    answering(g, 1)
    g.world.http.respond("POST", REQUESTED, status(422, [], ""))
    const before = lettersTo(g, me).length
    await look(g, READY, 4)
    await look(g, READY, 1)
    await look(g, { ...READY, version: 2 }, 1)
    expect([requests(g), lettersTo(g, me).slice(before)]).toEqual([
      [{ reviewers: ["fern-dev", "nettle-dev"], team_reviewers: [] }, { reviewers: ["fern-dev"], team_reviewers: [] }, { reviewers: ["nettle-dev"], team_reviewers: [] }],
      ["GitHub refused to ask nettle-dev to review https://github.com/o/r/pull/1, so Tend will not ask nettle-dev there again. nettle-dev is on the person's list of reviewers, and there is nothing for you to do."],
    ])
  })
  test("a 403 on the post keeps nothing: the look fails and the next look posts again; a 422 keeps the name until the person's list changes", async () => {
    const forbidden = await held("fixer", ["fern-dev"])
    forbidden.g.world.http.respond("POST", REQUESTED, status(403, [], ""))
    answering(forbidden.g, 1)
    answer(forbidden.g.world.http, detailOf(shownOf(READY, 1, TEND), { login: TEND }))
    answer(forbidden.g.world.http, detailOf(shownOf(READY, 1, TEND), { login: TEND }))
    await forbidden.g.advance(WATCH_LOOK_MS)
    const failed = (await forbidden.g.acted()).filter((one) => String(one.listener) === "watch").map((one) => one.outcome.kind)
    await look(forbidden.g, READY, 2)
    const refused = await held("fixer", ["nettle-dev"])
    refused.g.world.http.respond("POST", REQUESTED, status(422, [], ""))
    answering(refused.g, 1)
    await look(refused.g, READY, 2)
    await look(refused.g, READY, 1)
    refused.g.choose("pr.reviewers", [{ login: "nettle-dev" }, { login: "moss-dev" }])
    answering(refused.g, 1)
    await look(refused.g, READY, 2)
    expect([failed, requests(forbidden.g).length, requests(refused.g)]).toEqual([
      ["failed"],
      2,
      [{ reviewers: ["nettle-dev"], team_reviewers: [] }, { reviewers: ["nettle-dev", "moss-dev"], team_reviewers: [] }],
    ])
  })
})

