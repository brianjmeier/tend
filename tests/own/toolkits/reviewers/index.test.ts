import { describe, expect, test } from "bun:test"

import type { Json } from "tend"

import { answer, head, ok, status, TEND } from "../../../../toolkits/github/fixtures"
import { commented } from "../../../../toolkits/garden/voice"
import { ALREADY_POSTED, briefOf, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, LOOK_MS, NOT_OPEN, UNKEPT } from "./index"
import { BOT, failing, oursAt, idOf, KIM, LINK, opened, planted, plantedOn, read, refusal, reviewerOn, REVIEWS, reviewOpenings, reviewsSent, shownAt, shownWith, SIGNED_IN } from "./fixtures"

describe("reviewers, carried by the Lookout of a garden, reviews what others open in its repository", () => {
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
    expect([said(), before, starts().length]).toEqual([[commented(conflictLine("main"))], 0, 1] as never)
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
    expect([said(), before, starts().length]).toEqual([[commented(failingLine(["lint", "unit"], head(7, 1))), commented(failingLine(["unit"], head(7, 2)))], 0, 1] as never)
  })

  test("with Auto Review off nothing is posted and nothing starts, however many looks", async () => {
    const { look, starts, said } = planted(false)
    await look([opened(7, 1, KIM), shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }), shownWith(opened(9, 1, KIM), failing(["unit"]))])
    await look([opened(7, 1, KIM), shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }), shownWith(opened(9, 1, KIM), failing(["unit"]))])
    expect([said(), starts()]).toEqual([[], []] as never)
  })

  test("a pull request another login opened starts one Reviewer inside the Lookout's garden, briefed on that pull request alone, once however often the listener looks", async () => {
    const { g, head, look, starts } = planted(true)
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    const parents = starts().map((one) => g.roster.roster().entries.find((entry) => entry.id === one.tendy)?.parent ?? null)
    expect([starts().map((one) => one.brief), parents]).toEqual([[briefOf(LINK, null, false)], [idOf(head)]])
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

  test("the started Reviewer's approve is an approval on GitHub, pinned to the commit it read, opening with Tendy's line for the verdict and the commit, then its words (AFTER-220)", async () => {
    const { g, as } = await reviewerOn()
    const work = await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    const done = work.kind === "done" ? (work.done as { readonly [field: string]: Json }) : {}
    expect([done["pullRequest"], done["head"], approved.kind, reviewsSent(g)]).toEqual([LINK, head(7, 1), "done", [["APPROVE", head(7, 1), "abc1234: ran the kettle tests."]]] as never)
    expect(reviewOpenings(g)).toEqual([`🌱 Tendy read \`${head(7, 1).slice(0, 7)}\` and approves.`])
  })

  test("the started Reviewer's ask for changes is a request for changes on GitHub, pinned to the commit it read", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: `${LINK}#pullrequestreview-41` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    expect([asked.kind, reviewsSent(g)]).toEqual(["done", [["REQUEST_CHANGES", head(7, 1), "src/kettle.ts:1 boils dry."]]] as never)
    expect(reviewOpenings(g)).toEqual([`🌱 Tendy read \`${head(7, 1).slice(0, 7)}\` and asks for changes.`])
  })

  test("a second post at the same head and round is refused in words, and GitHub is not called", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    await as.call("review.post", { verdict: "approve", words: "Fine." })
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    const again = await as.call("review.post", { verdict: "ask for changes", words: "On second thought." })
    expect([refusal(again), reviewsSent(g).map(([event]) => event)]).toEqual([`invalid: ${ALREADY_POSTED}`, ["APPROVE"]] as never)
  })

  test("a post GitHub took whose record was not kept is not posted again on a retry: GitHub's own review at that commit refuses it", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    g.breakOnce({ keep: "reviewers" }, 1)
    const first = await as.call("review.post", { verdict: "approve", words: "Fine." })
    oursAt(g, 1)
    oursAt(g, 1)
    const retried = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([refusal(first), refusal(retried), reviewsSent(g).length]).toEqual([`unreachable: ${UNKEPT}`, `invalid: ${ALREADY_POSTED}`, 1] as never)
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
    expect(starts().map((one) => one.brief)).toEqual([briefOf(LINK, null, false), briefOf(LINK, head(7, 1), false)])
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

describe("the Lookout's lists when GitHub refuses a look", () => {
  const LISTS = ["reviewers.pulls", "reviewers.authors"] as const

  test("with its GitHub read refused, the pull requests, the closer look and a Reviewer's decision keep the rows they last read and say why, and the next good look reads them again", async () => {
    const { g, head, queue, look, starts } = plantedOn(true, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    await g.advance(60_000)
    const garden = idOf(head)
    const reviewer = starts()[0]?.tendy ?? garden
    const kinds = () => [...LISTS.map((name) => g.reading(garden, name, {})?.kind ?? null), g.reading(reviewer, "reviewers.held", {})?.kind ?? null]
    const before = kinds()
    await g.advance(LOOK_MS)
    await g.acted()
    await g.advance(60_000)
    const whys = [...LISTS.map((name) => g.reading(garden, name, {})), g.reading(reviewer, "reviewers.held", {})].map((read) => (read?.kind === "kept" ? read.why : read?.kind ?? null))
    const after = kinds()
    queue([opened(7, 1, KIM)])
    await g.advance(LOOK_MS)
    await g.acted()
    await g.advance(2 * 60_000)
    expect([before, after, new Set(whys).size, whys[0]?.startsWith("GitHub refused the last look at the pull requests: ")]).toEqual([["read", "read", "read"], ["kept", "kept", "kept"], 1, true])
    expect(kinds()).toEqual(["read", "read", "read"])
  })

  test("with GitHub asking to rest, the lists keep their rows and rest until the time GitHub named, and Again under the rest answers until when and reads nothing", async () => {
    const { g, head, look } = plantedOn(true, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    await g.advance(60_000)
    const garden = idOf(head)
    answer(g.world.http, status(403, [["Retry-After", "600"]], ""))
    const window = g.clock.now()
    await g.advance(LOOK_MS)
    await g.acted()
    await g.advance(60_000)
    const rests = LISTS.map((name) => {
      const read = g.reading(garden, name, {})
      return read?.kind === "kept" ? read.rests : (read?.kind ?? null)
    })
    const again = await g.again(garden, "reviewers.pulls", {})
    const until = again.kind === "resting" ? Date.parse(again.until) : 0
    expect([rests, again.kind, until > window + 600_000 && until <= window + LOOK_MS + 600_000]).toEqual([[new Date(until).toISOString(), new Date(until).toISOString()], "resting", true])
  })
})
