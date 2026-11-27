import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture, fixtureBodies, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { seqIds } from "../../../../../../packages/world/src/fake"
import { drawnWith } from "../../../../test-support/boards"
import { CommentsGiven } from "../../../../test-support/comments"
import { answersBodies, namedBy } from "../../../../test-support/pages"
import { Reached } from "../../../../test-support/reach"
import { WINDOW_REACH } from "../../../kit/offered"
import { Description } from "../../description"
import { GARDEN_IN_VIEW, LiveData } from "../../live"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")

const drawnPage = (text: string, here: TendyId, data: Data) => {
  const client = fakeClient({ live: [], reachable: true, script: { "boards.page": answersBodies(fixtureBodies()), "comments.send": () => answered({ sent: 1 }) }, stream: [] })
  const acts: unknown[] = []
  const { view } = drawnWith(
    <CommentsGiven call={client.call} ids={seqIds()} threads={[]} waiting={[]} named={namedBy(fixtureBodies())} now={FIXTURE_NOW}>
      <Reached reach={WINDOW_REACH}>
        <LiveData live={{ data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW, act: (act) => void acts.push(act) }}>
          <Description text={text} onDo={() => {}} />
        </LiveData>
      </Reached>
    </CommentsGiven>,
  )
  return { view, client, acts }
}

test("a Page draws the page the Tendy in view drew into that region, by its Tendy, and the person comments on it and sends the comment to that Tendy", async () => {
  const { view, client } = drawnPage('root = Stack("stack", [Page("canvas")])', OTTER, fixture())
  await waitFor(() => expect(view.getByRole("heading", { name: "Rounding handed to review" })).toBeTruthy())
  const region = view.container.querySelector("[data-commentable]") as HTMLElement
  fireEvent.click(within(region).getByRole("button", { name: "Comment" }))
  fireEvent.click(within(region).getByRole("button", { name: "The page as a whole" }))
  const box = within(region).getByRole("textbox", { name: "Comment" })
  fireEvent.change(box, { target: { value: "Good handoff." } })
  fireEvent.keyDown(box, { key: "Enter", metaKey: true })
  fireEvent.click(within(region.querySelector("[data-send-line]") as HTMLElement).getByRole("button", { name: "Send" }))
  expect(client.calls.filter((call) => call.name === "comments.send").map((call) => call.input)).toEqual([
    { letter: { kind: "comments", to: OTTER, comments: [{ page: "handoff", on: { kind: "page" }, body: "Good handoff.", mark: null }] }, key: "id-2" },
  ])
})

test("a Page of a region the Tendy has drawn nothing in says so, and one naming a region its garden lacks draws one plain line", () => {
  const reed = drawnPage('root = Stack("stack", [Page("canvas")])', TendyId.spelled("t-fern"), fixture()).view
  expect(reed.getByText("This Tendy has no canvas yet.")).toBeTruthy()
  expect(reed.container.querySelector("[data-canvas]")).toBeNull()
  cleanup()
  const away = drawnPage('root = Stack("stack", [Page("elsewhere")])', OTTER, fixture()).view
  expect([away.getByText("This garden has no region by that name.").tagName, away.getByText("elsewhere").tagName]).toEqual(["SPAN", "CODE"])
})

test("an empty canvas drawn through Regions is the same one quiet line a Page draws, not a tall box with a glyph", () => {
  const FERN = TendyId.spelled("t-fern")
  const quiet = (text: string): string => {
    const view = drawnPage(text, FERN, fixture()).view
    const line = view.getByText("This Tendy has no canvas yet.")
    const said = [line.outerHTML, view.container.querySelector("[data-empty-state]") === null, view.container.querySelector('[class*="min-h-[420px]"]') === null].join(" ")
    cleanup()
    return said
  }
  const page = quiet('root = Stack("stack", [Page("canvas")])')
  expect([quiet('root = Stack("stack", [Regions()])'), page.endsWith("true true")]).toEqual([page, true])
})

test("under a Head the page's Comment press sits in the head's right corner and still turns commenting on the page, and the page is not inset past the head's left edge", async () => {
  const { view } = drawnPage('root = Stack("stack", [Head([]), Page("canvas")])', OTTER, fixture())
  await waitFor(() => expect(view.getByRole("heading", { name: "Rounding handed to review" })).toBeTruthy())
  const head = view.container.querySelector("header") as HTMLElement
  const region = view.container.querySelector("[data-commentable]") as HTMLElement
  expect([within(region).queryByRole("button", { name: "Comment" }), within(head).getByRole("button", { name: "Comment" }) !== null]).toEqual([null, true])
  fireEvent.click(within(head).getByRole("button", { name: "Comment" }))
  expect(within(region).getByRole("button", { name: "The page as a whole" })).toBeTruthy()
  const canvas = view.container.querySelector("[data-canvas]")!.className.split(" ")
  expect(canvas.filter((name) => /^p[xy]?-/.test(name))).toEqual([])
})
