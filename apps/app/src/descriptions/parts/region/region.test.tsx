import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Region draws one region of the garden in view as its board draws it: Needs you with its names and waiting calls", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Region("asks")])', fixture(), TendyId.spelled("t-reed"))
  expect(view.getByRole("heading", { name: /Needs you/ })).toBeTruthy()
  expect([view.container.querySelectorAll("[data-name]").length, view.container.querySelectorAll("[data-waiting-call]").length]).toEqual([1, 2])
})

test("Region shows each change proposed to it, and Drop sends the drop", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', fixture(), TendyId.spelled("t-fern"))
  const proposal = view.container.querySelector("[data-proposal]")!
  expect(proposal.textContent).toContain("removes this")
  fireEvent.click(view.getByRole("button", { name: "Drop" }))
  expect(seen.acts).toEqual([{ kind: "drop", tendy: TendyId.spelled("t-fern"), proposal: proposal.getAttribute("data-proposal")! }])
})

test("Region of a region the garden lacks draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Region("canvas")])', fixture())
  expect(view.getByText("This garden has no region by that name.")).toBeTruthy()
})
