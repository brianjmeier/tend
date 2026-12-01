import { describe, expect, test } from "bun:test"

import { head, ok } from "../../../../toolkits/github/fixtures"
import type { Json } from "tend"

import { ASKED_AGAIN_LETTER, conflictLine, failingLine, NOT_WANTED, AUTO_OFF, AUTO_REVIEW, CLEAR_LETTER, waitLetter, waitsWords } from "./index"
import { askedAgain, planted, failing, FILES, idOf, KIM, LINK, opened, plantedOn, read, refusal, reviewerOn, REVIEWS, reviewsSent, shownAt, shownAtWith, shownWith } from "./fixtures"

const posting = (g: Parameters<typeof shownAt>[0]): void => {
  shownAt(g, 1, "OPEN")
  shownAt(g, 1, "OPEN")
  g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
}

describe("a review is posted only while one is still due", () => {
  test("a draft, a conflict or failing checks at post time refuse the post in words saying what it waits for, and nothing reaches GitHub", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    shownAtWith(g, 1, { isDraft: true })
    const draft = await as.call("review.post", { verdict: "approve", words: "Fine." })
    shownAtWith(g, 1, { mergeable: "CONFLICTING" })
    const conflicts = await as.call("review.post", { verdict: "approve", words: "Fine." })
    shownAtWith(g, 1, failing(["lint", "unit"]))
    const checks = await as.call("review.post", { verdict: "ask for changes", words: "Fix it." })
    expect([refusal(draft), refusal(conflicts), refusal(checks), reviewsSent(g)]).toEqual([
      `invalid: ${waitsWords("it is a draft")}`,
      `invalid: ${waitsWords("it conflicts with `main`")}`,
      `invalid: ${waitsWords(`the checks lint and unit fail at \`${head(7, 1).slice(0, 7)}\``)}`,
      [],
    ] as never)
  })

  test("when the listener answers a head its living Reviewer reads, the Reviewer is told once that it waits and why, and told again once it can be reviewed", async () => {
    const { g, look, lookAnswering, reviewer } = await reviewerOn()
    await lookAnswering(shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }))
    await look([shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" })])
    await look([opened(7, 1, KIM)])
    await look([opened(7, 1, KIM)])
    expect(g.record().mails.filter((one) => one.to === reviewer).map((one) => one.body)).toEqual([waitLetter("it conflicts with `main`"), CLEAR_LETTER])
  })

  test("with Auto Review turned off, a Reviewer it started is refused its post in words, and posts once it is on again", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    g.choose(AUTO_REVIEW, false)
    shownAt(g, 1, "OPEN")
    const off = await as.call("review.post", { verdict: "approve", words: "Fine." })
    g.choose(AUTO_REVIEW, true)
    posting(g)
    const on = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([refusal(off), on.kind, reviewsSent(g).map(([event]) => event)]).toEqual([`invalid: ${AUTO_OFF}`, "done", ["APPROVE"]] as never)
  })

  test("a Reviewer the person started from the board posts with Auto Review off", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    await g.press(idOf(lead)).call("reviewers.start", { pullRequest: LINK })
    await look([opened(7, 1, KIM)])
    const reviewer = starts()[0]?.tendy
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const as = g.tendOf(reviewer)
    await read(g, as, 1)
    posting(g)
    const posted = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([posted.kind, reviewsSent(g).map(([event]) => event)]).toEqual(["done", ["APPROVE"]] as never)
  })

  test("when the author asks again at the same head while its Reviewer lives, that Reviewer is told once to read again, and it posts once more", async () => {
    const { g, as, look, reviewer, starts } = await reviewerOn()
    await read(g, as, 1)
    posting(g)
    await as.call("review.post", { verdict: "approve", words: "Fine." })
    await look([shownWith(opened(7, 1, KIM), askedAgain(1))])
    await look([shownWith(opened(7, 1, KIM), askedAgain(1))])
    shownAtWith(g, 1, askedAgain(1))
    g.world.http.respond("GET", FILES, ok([]))
    await as.call("review.work", {})
    shownAtWith(g, 1, askedAgain(1))
    shownAtWith(g, 1, askedAgain(1))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: `${LINK}#pullrequestreview-41` }))
    const again = await as.call("review.post", { verdict: "approve", words: "Still fine." })
    expect([starts().length, g.record().mails.filter((one) => one.to === reviewer).map((one) => one.body), again.kind, reviewsSent(g).map(([event]) => event)]).toEqual([1, [ASKED_AGAIN_LETTER], "done", ["APPROVE", "APPROVE"]] as never)
  })

  test("with Auto Review off, a Reviewer the person started posts as usual after the head has moved", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    await g.press(idOf(lead)).call("reviewers.start", { pullRequest: LINK })
    await look([opened(7, 1, KIM)])
    const reviewer = starts()[0]?.tendy
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const as = g.tendOf(reviewer)
    await read(g, as, 2)
    shownAt(g, 2, "OPEN")
    shownAt(g, 2, "OPEN")
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    const moved = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([moved.kind, reviewsSent(g).map(([event, commit]) => [event, commit])]).toEqual(["done", [["APPROVE", head(7, 2)]]] as never)
  })

  test("asks to review again already on a pull request the garden first sees are taken as old, and only a later one starts a Reviewer", async () => {
    const { look, starts } = planted(true)
    await look([shownWith(opened(7, 1, KIM), askedAgain(1))])
    const old = starts().length
    const later = askedAgain(1)
    await look([shownWith(opened(7, 1, KIM), { ...later, comments: { nodes: [...(later["comments"] as { readonly nodes: readonly Json[] }).nodes, { id: "C-later", author: KIM, body: "@tend-agent re-review please", createdAt: "2026-01-05T09:00:00Z" }] } })])
    expect([old, starts().length]).toEqual([0, 1])
  })

  test("a press on a pull request the garden first sees does not count its old asks as new", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk")
    await look([shownWith(opened(7, 1, KIM), askedAgain(1))])
    const pressed = await g.press(idOf(lead)).call("reviewers.start", { pullRequest: LINK })
    await look([shownWith(opened(7, 1, KIM), askedAgain(1))])
    expect([refusal(pressed), starts().length]).toEqual([`invalid: ${NOT_WANTED}`, 0] as never)
  })

  test("at one head, a conflict, then failing checks, then the conflict again tell the author each line once", async () => {
    const { lookAnswering, said } = planted(true)
    await lookAnswering(shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }))
    await lookAnswering(shownWith(opened(7, 1, KIM), failing(["unit"])))
    await lookAnswering(shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }))
    expect(said()).toEqual([conflictLine("main"), failingLine(["unit"], head(7, 1))])
  })

  test("once the garden's repository changes, the Reviewers of the one before are ended at the next look", async () => {
    const { g, look, living } = await reviewerOn()
    const before = living().length
    g.choose("repository", "https://github.com/o/elsewhere")
    await look([])
    expect([before, living().length]).toEqual([1, 0])
  })
})
