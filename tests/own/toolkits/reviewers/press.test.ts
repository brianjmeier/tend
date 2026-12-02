import { describe, expect, test } from "bun:test"

import type { Answer, Json, Tend } from "tend"
import type { Garden } from "tend/testing"

import { RegionId } from "../../../../packages/protocol/src/index"
import { head, ok } from "../../../../toolkits/github/fixtures"
import { ONLY_ITS_OWN_PRESS } from "./index"
import { COMMENTS, idOf, KIM, LINK, LOOKED, opened, plantedOn, read, refusal, reviewerOn, REVIEWS, reviewsSent, shownAt } from "./fixtures"

const CANVAS = RegionId.spelled("canvas")

const APPROVING = { pullRequest: LINK, head: head(7, 1) }

const pressOf = (label: string, tool: string, input: Json) => ({ kind: "press", label, tool, input, open: [], glyph: null }) as const

const heldOn = async () => {
  const on = await reviewerOn()
  await read(on.g, on.as, 1)
  await on.as.call("reviewers.hold", { reasons: ["critical code"], weakSpots: ["1. The refund path rounds first."] })
  shownAt(on.g, 1, "OPEN")
  shownAt(on.g, 1, "OPEN")
  on.g.world.http.respond("POST", COMMENTS, ok({ id: 90, html_url: `${LINK}#issuecomment-90` }))
  await on.as.call("review.post", { verdict: "approve", words: "Fine." })
  shownAt(on.g, 1, "OPEN")
  shownAt(on.g, 1, "OPEN")
  on.g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
  return on
}

const pressedOn = (g: Garden, tendy: string, label: string, tool: string, input: Json): Promise<Answer> => g.pressOn(tendy as never, { region: CANVAS, at: 0, label, tool, input })

const listedOn = async (g: Garden, lead: Tend): Promise<readonly string[]> => {
  await g.advance(LOOKED)
  const read = g.reading(idOf(lead), "reviewers.authors", {})
  const rows = read !== null && read.kind === "read" ? (read.value as unknown as { readonly items: readonly { readonly title: string; readonly group: string }[] }).items : []
  return rows.filter((row) => row.group === "On your list").map((row) => row.title)
}

describe("only a press this toolkit drew posts, starts a review or changes the list", () => {
  test("a press the Reviewer drew under another label, for its held approval, is refused and GitHub is not called", async () => {
    const { g, as, reviewer } = await heldOn()
    await as.draw("canvas", pressOf("Looks fine", "reviewers.approve", APPROVING), "caller")
    const pressed = await pressedOn(g, reviewer, "Looks fine", "reviewers.approve", APPROVING)
    expect([refusal(pressed), reviewsSent(g)]).toEqual([`denied: ${ONLY_ITS_OWN_PRESS}`, []] as never)
  })

  test("a press a page of the Reviewer asks for, under another label, is refused and GitHub is not called", async () => {
    const { g, as, reviewer } = await heldOn()
    await as.pageAsCaller("canvas", "notes", { kind: "scripted", html: "<p>Notes</p>", presses: [{ label: "Read on", tool: "reviewers.approve", input: APPROVING, open: [], glyph: null }], tells: false })
    const pressed = await pressedOn(g, reviewer, "Read on", "reviewers.approve", APPROVING)
    expect([refusal(pressed), reviewsSent(g)]).toEqual([`denied: ${ONLY_ITS_OWN_PRESS}`, []] as never)
  })

  test("a press the head of the garden drew to start a review is refused, and none starts", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    await lead.draw("canvas", pressOf("Open it", "reviewers.start", { pullRequest: LINK }), "caller")
    const pressed = await pressedOn(g, idOf(lead), "Open it", "reviewers.start", { pullRequest: LINK })
    await look([opened(7, 1, KIM)])
    expect([refusal(pressed), starts().length]).toEqual([`denied: ${ONLY_ITS_OWN_PRESS}`, 0] as never)
  })

  test("a press the head of the garden drew to take an author off the list is refused and the list is unchanged, while the head's own call still changes it", async () => {
    const { g, head: lead, look } = plantedOn(true, "reviewers.desk")
    await look([opened(7, 1, KIM)])
    const added = await lead.call("reviewers.addAuthor", { author: "kim-okafor" })
    await lead.draw("canvas", pressOf("Thanks", "reviewers.removeAuthor", { author: "kim-okafor" }), "caller")
    const pressed = await pressedOn(g, idOf(lead), "Thanks", "reviewers.removeAuthor", { author: "kim-okafor" })
    expect([added.kind, refusal(pressed), await listedOn(g, lead)]).toEqual(["done", `denied: ${ONLY_ITS_OWN_PRESS}`, ["kim-okafor"]] as never)
  })
})
