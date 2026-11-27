import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { Description } from "../../description"
import { LiveData } from "../../live"
import { PressCallContext } from "../../../regions/press"
import { WINDOW_REACH } from "../../../kit/offered"
import { Reached } from "../../../../test-support/reach"
import { Timed } from "../../../../test-support/descriptions/seen"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")

test("Strips offers to lock or discard the changes to the garden's layout", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), FERN)
  expect(view.getByText("1 change to this layout")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Discard" }))
  fireEvent.click(view.getByRole("button", { name: "Lock layout" }))
  expect(seen.acts).toEqual([
    { kind: "discard", tendy: FERN },
    { kind: "lock", tendy: FERN },
  ])
})

test("Strips says when automations are off, and nothing of the layout when it is locked", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), TendyId.spelled("t-juniper"))
  expect([view.getByText("Automations are off. Nothing here starts by itself.") !== null, view.queryByText(/to this layout/)]).toEqual([true, null])
})

test("Strips shows the repository the garden works in", () => {
  const view = render(
    <Reached reach={WINDOW_REACH}>
      <PressCallContext.Provider value={() => Promise.resolve({ kind: "done" } as never)}>
        <LiveData live={{ data: fixture(), now: FIXTURE_NOW, here: FERN, act: () => {} }}>
          <Description text={'root = Stack("stack", [Strips()])'} onDo={() => {}} />
        </LiveData>
      </PressCallContext.Provider>
    </Reached>,
    { wrapper: Timed },
  )
  expect(view.container.querySelector("[data-repository-line]")?.getAttribute("data-repository-line")).toBe("t-fern")
})

test("Strips lines up with the parts around it and draws the layout line in the leaf wash, not a warm one", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), FERN)
  const strips = view.container.querySelector("[data-strips]")!.className.split(" ")
  const layout = view.container.querySelector("[data-layout]")!.className
  expect([strips.includes("-mx-2"), layout.includes("bg-accent-wash"), layout.includes("amber")]).toEqual([true, true, false])
})
