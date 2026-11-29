import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture, fixtureBodies, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { seqIds } from "../../../../../../packages/world/src/fake"
import { drawnWith } from "../../../../test-support/boards"
import { WindowOf } from "../../../../test-support/comments"
import { answersBodies, namedBy } from "../../../../test-support/pages"
import { portsFor, pressPort, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { WINDOW_REACH } from "../../../kit/offered"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")

const drawnPage = (text: string, here: TendyId, data: Data) => {
  const client = fakeClient({ live: [], reachable: true, script: { "boards.page": answersBodies(fixtureBodies()), "comments.send": () => answered({ sent: 1 }) }, stream: [] })
  const acts: unknown[] = []
  const { view } = drawnWith(
    <WindowOf call={client.call} ids={seqIds()} threads={[]} waiting={[]} named={namedBy(fixtureBodies())} now={FIXTURE_NOW}>
      {(window) => <Surface text={text} ports={{ ...portsFor({ data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW }, pressPort({ sent: (act) => void acts.push(act), answers: UNSCRIPTED }), () => {}), window }} />}
    </WindowOf>,
  )
  return { view, client, acts }
}

test("a Page draws the page the Tendy in view drew into that region, by its Tendy, and the person comments on it and sends the comment to that Tendy", async () => {
  const { view, client } = drawnPage('root = Stack("stack", [Page("canvas")])', OTTER, fixture())
  await waitFor(() => expect(view.getByRole("heading", { name: "Rounding handed to review" })).toBeTruthy())
  const region = view.container.querySelector("[data-commentable]") as HTMLElement
  const card = region.closest<HTMLElement>("[data-card]")!
  fireEvent.click(card)
  fireEvent.click(within(card).getByRole("button", { name: /^Comment on / }))
  expect(within(region).getByText("On the page as a whole")).toBeTruthy()
  const box = within(region).getByRole("textbox", { name: "Comment" })
  fireEvent.change(box, { target: { value: "Good handoff." } })
  fireEvent.keyDown(box, { key: "Enter", metaKey: true })
  fireEvent.click(within(region.querySelector("[data-send-line]") as HTMLElement).getByRole("button", { name: "Send" }))
  expect(client.calls.filter((call) => call.name === "comments.send").map((call) => call.input)).toEqual([
    { letter: { kind: "comments", to: OTTER, comments: [{ about: { kind: "page", page: "handoff", on: { kind: "page" } }, body: "Good handoff." }] }, key: "id-2" },
  ])
})

test("a Page of a region the Tendy has drawn nothing in says so, and one naming a region its garden lacks draws one plain line", () => {
  const reed = drawnPage('root = Stack("stack", [Page("canvas")])', TendyId.spelled("t-fern"), fixture()).view
  expect(reed.getByText("Nothing is drawn on this canvas yet.")).toBeTruthy()
  expect(reed.container.querySelector("[data-canvas]")).toBeNull()
  cleanup()
  const away = drawnPage('root = Stack("stack", [Page("elsewhere")])', OTTER, fixture()).view
  expect([away.getByText("This garden has no region by that name.").tagName, away.getByText("elsewhere").tagName]).toEqual(["SPAN", "CODE"])
})

test("an empty canvas drawn through Regions is the same one quiet line a Page draws, not a tall box with a glyph, and a change proposed to it does not say it again", () => {
  const FERN = TendyId.spelled("t-fern")
  const given = fixture()
  const proposing = drawnPage('root = Stack("stack", [Regions()])', FERN, given).view
  const repeated = [proposing.container.querySelector("[data-proposal]") !== null, proposing.queryByText("Nothing is drawn on this canvas yet.")]
  cleanup()
  const unproposed: Data = { ...given, tendies: given.tendies.map((one) => (one.id === FERN ? { ...one, board: { ...one.board, proposals: [] } } : one)) }
  const quiet = (text: string): string => {
    const view = drawnPage(text, FERN, unproposed).view
    const line = view.getByText("Nothing is drawn on this canvas yet.")
    const said = [line.outerHTML, view.container.querySelector("[data-empty-state]") === null, view.container.querySelector('[class*="min-h-[420px]"]') === null].join(" ")
    cleanup()
    return said
  }
  const page = quiet('root = Stack("stack", [Page("canvas")])')
  expect([quiet('root = Stack("stack", [Regions()])'), page.endsWith("true true"), repeated]).toEqual([page, true, [true, null]])
})

test("under a Head the page's Comment sits in its own card's bar once the card is selected, never in the strip, still opens a comment on the page as a whole, and the page is not inset past the head's left edge", async () => {
  const { view } = drawnPage('root = Stack("stack", [Head([]), Page("canvas")])', OTTER, fixture())
  await waitFor(() => expect(view.getByRole("heading", { name: "Rounding handed to review" })).toBeTruthy())
  const strip = view.container.querySelector("[data-garden-strip]") as HTMLElement
  const region = view.container.querySelector("[data-commentable]") as HTMLElement
  const card = region.closest<HTMLElement>("[data-card]")!
  const before = view.queryAllByRole("button", { name: /Comment/ }).length
  fireEvent.click(card)
  expect([before, within(strip).queryByRole("button", { name: /Comment/ }), within(card).getByRole("toolbar").contains(within(card).getByRole("button", { name: /^Comment on / }))]).toEqual([0, null, true])
  fireEvent.click(within(card).getByRole("button", { name: /^Comment on / }))
  expect(within(region).getByText("On the page as a whole")).toBeTruthy()
  const canvas = view.container.querySelector("[data-canvas]")!.className.split(" ")
  expect(canvas.filter((name) => /^p[xy]?-/.test(name))).toEqual([])
})
