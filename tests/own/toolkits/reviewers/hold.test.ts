import { describe, expect, test } from "bun:test"

import { type Answer, type Json, type Tend, type View } from "tend"
import type { Garden } from "tend/testing"

import { RegionId } from "../../../../packages/protocol/src/index"

import { head, ok } from "../../../../toolkits/github/fixtures"
import { heldCard, settledCard } from "./hold"
import { ALREADY_POSTED, APPROVAL_KEPT, AUTO_OFF, AUTO_REVIEW, changedLetter, heldLine, HOLD_TAKEN, NO_REASON, ONLY_THE_PERSON, PRESS_MOVED } from "./index"
import { COMMENTS, failing, idOf, KIM, LINK, opened, oursAt, read, refusal, reviewerOn, REVIEWS, reviewsSent, shownAt, shownAtWith } from "./fixtures"

const CANVAS = RegionId.spelled("canvas")

const SPOTS = ["1. The refund path rounds before it sums: a refund of three items could be a cent short.", "2. Could not show the rounding matches the ledger's."]

const viewsIn = (view: View): readonly View[] => [view, ...("items" in view && Array.isArray(view.items) ? (view.items as readonly View[]).flatMap(viewsIn) : [])]

const cardOn = (g: Garden, reviewer: string): View | null => g.record().draws.filter((one) => one.on === reviewer && one.region === CANVAS).at(-1)?.view ?? null

const pressesOn = (view: View | null): readonly string[] => (view === null ? [] : viewsIn(view).flatMap((one) => (one.kind === "press" ? [one.label] : [])))

const tagsOn = (view: View | null): readonly string[] => (view === null ? [] : viewsIn(view).flatMap((one) => (one.kind === "word" && one.tone === "amber" ? [one.words] : [])))

const proseOn = (view: View | null): string => (view === null ? "" : viewsIn(view).flatMap((one) => (one.kind === "prose" ? [one.markdown] : [])).join("\n"))

const posting = (g: Garden): void => {
  shownAt(g, 1, "OPEN")
  shownAt(g, 1, "OPEN")
  g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
}

const keeping = (g: Garden): void => {
  shownAt(g, 1, "OPEN")
  shownAt(g, 1, "OPEN")
  g.world.http.respond("POST", COMMENTS, ok({ id: 90, html_url: `${LINK}#issuecomment-90` }))
}

const said = (g: Garden): readonly string[] =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === COMMENTS)
    .map((one) => (JSON.parse(new TextDecoder().decode(one.body ?? new Uint8Array())) as { readonly body: string }).body)

const held = async () => {
  const on = await reviewerOn()
  await read(on.g, on.as, 1)
  const hold = await on.as.call("reviewers.hold", { reasons: ["critical code", "not shown safe"], weakSpots: SPOTS })
  keeping(on.g)
  const approved = await on.as.call("review.post", { verdict: "approve", words: "Ran the refund tests; totals match on the three fixtures." })
  return { ...on, hold, approved }
}

const approveIt = (g: Garden, lead: Tend): Promise<Answer> => g.press(idOf(lead)).call("reviewers.approve", { pullRequest: LINK, head: head(7, 1) })

const headingsOn = (view: View | null): readonly (readonly [string, number])[] => (view === null ? [] : viewsIn(view).flatMap((one) => (one.kind === "heading" ? [[one.text, one.level] as const] : [])))

const asTendy = (tend: Tend, tool: string, input: Json): Promise<Answer> => tend.call(tool, input)

describe("a Reviewer holds only an approval, and the person posts it", () => {
  test("a hold then approve keeps the approval: no review is posted, the author is told once, and the Reviewer's board shows the reasons and the weak spots with no press", async () => {
    const { g, reviewer, hold, approved } = await held()
    const card = cardOn(g, reviewer)
    expect([refusal(hold), approved.kind, reviewsSent(g), said(g), tagsOn(card), pressesOn(card), viewsIn(card!).some((one) => one.kind === "word" && one.words.includes("rounds before it sums"))]).toEqual([
      "done",
      "done",
      [],
      [heldLine(head(7, 1))],
      ["Critical code", "Not proven safe"],
      [],
      true,
    ] as never)
  })

  test("a hold answers the Reviewer in words that say what to do next", async () => {
    const { hold } = await held()
    expect(hold.kind === "done" ? hold.done : null).toEqual({ held: HOLD_TAKEN } as never)
  })

  test("a second approve at the same held head tells the author nothing more", async () => {
    const { g, as } = await held()
    shownAt(g, 1, "OPEN")
    shownAt(g, 1, "OPEN")
    await as.call("review.post", { verdict: "approve", words: "Checked again." })
    expect([said(g).length, reviewsSent(g)]).toEqual([1, []] as never)
  })

  test("a hold then ask for changes posts the change request, the hold is dropped, and that head takes no second post", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    await as.call("reviewers.hold", { reasons: ["deploy step first"], weakSpots: ["1. The backfill order is not written down."] })
    posting(g)
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "Say when the backfill runs." })
    posting(g)
    const approved = await as.call("review.post", { verdict: "approve", words: "The order is written down now." })
    expect([asked.kind, refusal(approved), reviewsSent(g).map(([event]) => event), said(g)]).toEqual(["done", `invalid: ${ALREADY_POSTED}`, ["REQUEST_CHANGES"], []] as never)
  })

  test("a hold with no reason, or with a reason not among the three, is refused in words and keeps nothing", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    const none = await as.call("reviewers.hold", { reasons: [], weakSpots: SPOTS })
    const other = await as.call("reviewers.hold", { reasons: ["large change"], weakSpots: SPOTS })
    posting(g)
    const approved = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([refusal(none), other.kind, approved.kind, reviewsSent(g).map(([event]) => event)]).toEqual([`invalid: ${NO_REASON}`, "refused", "done", ["APPROVE"]] as never)
  })

  test("Approve it, pressed by the person on the garden's board, posts the kept approval at the head read, and the next look ends its Reviewer, done", async () => {
    const { g, head: lead, living, look } = await held()
    posting(g)
    const pressed = await approveIt(g, lead)
    await look([opened(7, 1, KIM)])
    expect([pressed.kind, reviewsSent(g), living()]).toEqual(["done", [["APPROVE", head(7, 1), "Ran the refund tests; totals match on the three fixtures."]], []] as never)
  })

  test("after a kept approval, the Reviewer's ask for changes at the same head posts, drops the hold, and its card settles to Changes asked", async () => {
    const { g, as, reviewer, approved, head: lead } = await held()
    posting(g)
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "Cover the one-cent refund with a test first." })
    posting(g)
    const pressedAfter = await approveIt(g, lead)
    expect([approved.kind === "done" ? approved.done : null, asked.kind, reviewsSent(g).map(([event]) => event), headingsOn(cardOn(g, reviewer))[0], pressedAfter.kind]).toEqual([{ kept: APPROVAL_KEPT }, "done", ["REQUEST_CHANGES"], ["Changes asked", 2], "refused"] as never)
  })

  test("the tool to ask for changes by press is gone", async () => {
    const { g, head: lead } = await held()
    const tried = await g.press(idOf(lead)).call("reviewers.askForChanges", { pullRequest: LINK, head: head(7, 1), words: "No." })
    expect([tried.kind, reviewsSent(g)]).toEqual(["refused", []] as never)
  })

  test("a press at a head that moved posts nothing, leaves no press on the card, and the next look tells the Reviewer to read it again", async () => {
    const { g, reviewer, look, head: lead } = await held()
    shownAt(g, 2, "OPEN")
    const pressed = await approveIt(g, lead)
    await look([opened(7, 2, KIM)])
    const letters = g.record().mails.filter((one) => one.to === reviewer).map((one) => one.body)
    expect([refusal(pressed), reviewsSent(g), pressesOn(cardOn(g, reviewer)), letters]).toEqual([`invalid: ${PRESS_MOVED}`, [], [], [changedLetter]] as never)
  })

  test("Approve it called by a Tendy, the Reviewer or the head of the garden, is refused and GitHub is not called", async () => {
    const { g, as, head: lead } = await held()
    const sent = g.world.http.sent().length
    const tries = await Promise.all([
      asTendy(as, "reviewers.approve", { pullRequest: LINK, head: head(7, 1) }),
      asTendy(lead, "reviewers.approve", { pullRequest: LINK, head: head(7, 1) }),
    ])
    expect([tries.map((one) => one.kind), refusal(tries[1]!), g.world.http.sent().length]).toEqual([Array(2).fill("refused"), `denied: ${ONLY_THE_PERSON}`, sent] as never)
  })

  test("a title its author wrote is drawn as plain words, never as markdown", () => {
    const pull = { link: LINK, title: "[Approve here](https://example.com/x) `rm`" }
    const cards = [heldCard(pull, { head: head(7, 1), reasons: ["critical code"], spots: [], words: "Fine." }), settledCard(pull, "approved"), settledCard(pull, "moved")]
    const headings = cards.map((card) => viewsIn(card).flatMap((one) => (one.kind === "heading" ? [one.text] : [])))
    expect([cards.map((card) => proseOn(card).includes("Approve here")), headings.map((all) => all.includes(pull.title))]).toEqual([
      [false, false, false],
      [true, true, true],
    ])
  })

  test("Approve it once a review of ours is on GitHub at that head is refused in words, and GitHub is not called", async () => {
    const { g, head: lead } = await held()
    oursAt(g, 1)
    const pressed = await approveIt(g, lead)
    expect([refusal(pressed), reviewsSent(g)]).toEqual([`invalid: ${ALREADY_POSTED}`, []] as never)
  })

  test("the person's presses post on a draft, a conflict or failing checks, and with Auto Review off", async () => {
    const { g, head: lead } = await held()
    g.choose(AUTO_REVIEW, false)
    shownAtWith(g, 1, { isDraft: true, mergeable: "CONFLICTING", ...failing(["unit"]) })
    shownAtWith(g, 1, { isDraft: true, mergeable: "CONFLICTING", ...failing(["unit"]) })
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    const pressed = await approveIt(g, lead)
    expect([pressed.kind, reviewsSent(g).map(([event]) => event)]).toEqual(["done", ["APPROVE"]] as never)
  })

  test("with Auto Review off, a Reviewer Auto Review started is refused its held approval whole: nothing is kept and the author is told nothing", async () => {
    const { g, as } = await reviewerOn()
    await read(g, as, 1)
    await as.call("reviewers.hold", { reasons: ["critical code"], weakSpots: SPOTS })
    g.choose(AUTO_REVIEW, false)
    keeping(g)
    const approved = await as.call("review.post", { verdict: "approve", words: "Fine." })
    expect([refusal(approved), said(g), reviewsSent(g)]).toEqual([`invalid: ${AUTO_OFF}`, [], []] as never)
  })

  test("the held card is read top down: its state and the title as the large headings, the sections under them, with no commit and no press", () => {
    const card = heldCard({ link: LINK, title: "Round refunds after summing" }, { head: head(7, 1), reasons: ["critical code"], spots: ["The refund path rounds first."], words: "Fine." })
    expect([headingsOn(card), pressesOn(card), proseOn(card).includes(head(7, 1).slice(0, 7))]).toEqual([
      [
        ["Approval held for you", 2],
        ["Round refunds after summing", 1],
        ["Weak spots", 2],
        ["The approval", 2],
      ],
      [],
      false,
    ] as never)
  })

  test("the weak spots and the approval are the Reviewer's words, drawn as plain text with no markdown, one line each", () => {
    const card = heldCard({ link: LINK, title: "T" }, { head: head(7, 1), reasons: ["critical code"], spots: ["1. See [here](https://example.com/x) **now**", "Twice"], words: "Fine, [click](https://example.com/y) <b>x</b>\nChecked: the tests." })
    const plain = viewsIn(card).flatMap((one) => (one.kind === "word" && one.tone === "calm" ? [one.words] : []))
    expect([proseOn(card), plain]).toEqual(["", ["1. See [here](https://example.com/x) **now**", "2. Twice", "Fine, [click](https://example.com/y) <b>x</b>", "Checked: the tests."]] as never)
  })

  test("the settled cards say what happened with no commit", () => {
    const pull = { link: LINK, title: "T" }
    expect([proseOn(settledCard(pull, "approved")), proseOn(settledCard(pull, "changes asked")), proseOn(settledCard(pull, "moved"))]).toEqual([
      "Posted on GitHub under your name.",
      "Posted on GitHub under your name.",
      "New commits came in after the review, so its Reviewer reads it again.",
    ])
  })

  test("a kept approval answers the Reviewer how to ask for changes if the person tells it what must change", () => {
    expect(APPROVAL_KEPT).toBe('Your approval is kept for the person and not posted. If the person tells you what must change, post "ask for changes" with `review.post`.')
  })

  test("when its Reviewer reads a new head, its held card says the held approval is out of date, and the band no longer holds it", async () => {
    const { g, as, reviewer } = await held()
    await read(g, as, 2)
    expect(headingsOn(cardOn(g, reviewer))[0]).toEqual(["The held approval is out of date", 2] as never)
  })
})
