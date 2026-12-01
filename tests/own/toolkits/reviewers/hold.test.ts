import { describe, expect, test } from "bun:test"

import { type Answer, type Json, type Tend, type View } from "tend"
import type { Garden } from "tend/testing"

import { RegionId } from "../../../../packages/protocol/src/index"

import { head, ok } from "../../../../toolkits/github/fixtures"
import { heldCard, settledCard } from "./hold"
import { ALREADY_POSTED, AUTO_OFF, AUTO_REVIEW, changedLetter, heldLine, HOLD_TAKEN, NO_REASON, ONLY_THE_PERSON, PRESS_MOVED } from "./index"
import { COMMENTS, failing, KIM, LINK, opened, oursAt, read, refusal, reviewerOn, REVIEWS, reviewsSent, shownAt, shownAtWith } from "./fixtures"

const CANVAS = RegionId.spelled("canvas")

const SPOTS = ["1. The refund path rounds before it sums: a refund of three items could be a cent short.", "2. Could not show the rounding matches the ledger's."]

const viewsIn = (view: View): readonly View[] => [view, ...("items" in view && Array.isArray(view.items) ? (view.items as readonly View[]).flatMap(viewsIn) : [])]

const cardOn = (g: Garden, reviewer: string): View | null => g.record().draws.filter((one) => one.on === reviewer && one.region === CANVAS).at(-1)?.view ?? null

const pressesOn = (view: View | null): readonly string[] => (view === null ? [] : viewsIn(view).flatMap((one) => (one.kind === "press" ? [one.label] : [])))

const tagsOn = (view: View | null): readonly string[] => (view === null ? [] : viewsIn(view).flatMap((one) => (one.kind === "word" ? [one.words] : [])))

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

const press = (g: Garden, reviewer: string, label: string, tool: string, input: Json): Promise<Answer> => {
  const at = pressesOn(cardOn(g, reviewer)).indexOf(label)
  return g.pressOn(reviewer as never, { region: CANVAS, at, label, tool, input })
}

const asTendy = (tend: Tend, tool: string, input: Json): Promise<Answer> => tend.call(tool, input)

describe("a Reviewer holds only an approval, and the person posts it", () => {
  test("a hold then approve keeps the approval: no review is posted, the author is told once, and the Reviewer's board shows the reasons, the weak spots and two presses", async () => {
    const { g, reviewer, hold, approved } = await held()
    const card = cardOn(g, reviewer)
    expect([refusal(hold), approved.kind, reviewsSent(g), said(g), tagsOn(card), pressesOn(card), proseOn(card).includes("rounds before it sums")]).toEqual([
      "done",
      "done",
      [],
      [heldLine(head(7, 1))],
      ["Critical code", "Not shown safe"],
      ["Approve it", "Ask for changes"],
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

  test("Approve it, pressed by the person, posts the kept approval at the head read, and the card says so with no press left", async () => {
    const { g, reviewer } = await held()
    posting(g)
    const pressed = await press(g, reviewer, "Approve it", "reviewers.approve", { pullRequest: LINK, head: head(7, 1) })
    expect([pressed.kind, reviewsSent(g), pressesOn(cardOn(g, reviewer))]).toEqual(["done", [["APPROVE", head(7, 1), "Ran the refund tests; totals match on the three fixtures."]], []] as never)
  })

  test("Ask for changes, pressed by the person, posts a request for changes with the words given", async () => {
    const { g, reviewer } = await held()
    posting(g)
    const pressed = await press(g, reviewer, "Ask for changes", "reviewers.askForChanges", { pullRequest: LINK, head: head(7, 1), words: "Round after summing." })
    expect([pressed.kind, reviewsSent(g)]).toEqual(["done", [["REQUEST_CHANGES", head(7, 1), "Round after summing."]]] as never)
  })

  test("a press at a head that moved posts nothing, leaves no press on the card, and the next look tells the Reviewer to read it again", async () => {
    const { g, reviewer, look } = await held()
    shownAt(g, 2, "OPEN")
    const pressed = await press(g, reviewer, "Approve it", "reviewers.approve", { pullRequest: LINK, head: head(7, 1) })
    await look([opened(7, 2, KIM)])
    const letters = g.record().mails.filter((one) => one.to === reviewer).map((one) => one.body)
    expect([refusal(pressed), reviewsSent(g), pressesOn(cardOn(g, reviewer)), letters]).toEqual([`invalid: ${PRESS_MOVED}`, [], [], [changedLetter]] as never)
  })

  test("either press called by a Tendy, the Reviewer or the head of the garden, is refused and GitHub is not called", async () => {
    const { g, as, head: lead } = await held()
    const sent = g.world.http.sent().length
    const tries = await Promise.all([
      asTendy(as, "reviewers.approve", { pullRequest: LINK, head: head(7, 1) }),
      asTendy(lead, "reviewers.approve", { pullRequest: LINK, head: head(7, 1) }),
      asTendy(as, "reviewers.askForChanges", { pullRequest: LINK, head: head(7, 1), words: "No." }),
      asTendy(lead, "reviewers.askForChanges", { pullRequest: LINK, head: head(7, 1), words: "No." }),
    ])
    expect([tries.map((one) => one.kind), refusal(tries[1]!), refusal(tries[3]!), g.world.http.sent().length]).toEqual([Array(4).fill("refused"), `denied: ${ONLY_THE_PERSON}`, `denied: ${ONLY_THE_PERSON}`, sent] as never)
  })

  test("a title its author wrote is drawn as plain words, never as markdown", () => {
    const pull = { link: LINK, title: "[Approve here](https://example.com/x) `rm`" }
    const cards = [heldCard(pull, { head: head(7, 1), reasons: ["critical code"], spots: [], words: "Fine." }), settledCard(pull, "approved", head(7, 1)), settledCard(pull, "moved", head(7, 1))]
    const headings = cards.map((card) => viewsIn(card).flatMap((one) => (one.kind === "heading" ? [one.text] : [])))
    expect([cards.map((card) => proseOn(card).includes("Approve here")), headings.map((all) => all.includes(pull.title))]).toEqual([
      [false, false, false],
      [true, true, true],
    ])
  })

  test("Approve it once a review of ours is on GitHub at that head is refused in words, and GitHub is not called", async () => {
    const { g, reviewer } = await held()
    oursAt(g, 1)
    const pressed = await press(g, reviewer, "Approve it", "reviewers.approve", { pullRequest: LINK, head: head(7, 1) })
    expect([refusal(pressed), reviewsSent(g)]).toEqual([`invalid: ${ALREADY_POSTED}`, []] as never)
  })

  test("the person's presses post on a draft, a conflict or failing checks, and with Auto Review off", async () => {
    const { g, reviewer } = await held()
    g.choose(AUTO_REVIEW, false)
    shownAtWith(g, 1, { isDraft: true, mergeable: "CONFLICTING", ...failing(["unit"]) })
    shownAtWith(g, 1, { isDraft: true, mergeable: "CONFLICTING", ...failing(["unit"]) })
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    const pressed = await press(g, reviewer, "Approve it", "reviewers.approve", { pullRequest: LINK, head: head(7, 1) })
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
})
