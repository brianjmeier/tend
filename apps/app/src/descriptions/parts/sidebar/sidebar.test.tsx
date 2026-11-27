import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Sidebar is a landmark under its name, its Bar sits at its foot, and Hide folds it to one press, named as it is, that opens it again", () => {
  const { view } = drawnLive('root = Stack("stack", [Sidebar("Gardens", [Text("A row"), Bar("foot", [Text("At the foot")])])])', fixture())
  const side = view.getByRole("navigation", { name: "Gardens" })
  expect(within(side).getByText("A row")).toBeTruthy()
  expect(within(side.querySelector<HTMLElement>("[data-side-foot]")!).getByText("At the foot")).toBeTruthy()
  fireEvent.click(within(side).getByRole("button", { name: "Hide" }))
  expect(side.className).toContain("hidden")
  fireEvent.click(view.getByRole("button", { name: "Gardens" }))
  expect(side.className).not.toContain("hidden")
})

test("inside a Shell a Sidebar leaves it to the Shell's width at first: open where the top bar fits beside it, folded where it does not, until the person hides or opens it", () => {
  const { view } = drawnLive('root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Text("Body")])])', fixture())
  const side = view.container.querySelector<HTMLElement>("[data-shell-side] [data-side]")!
  expect(side.dataset.side).toBe("by width")
  expect(view.getByRole("navigation", { name: "Gardens" }).className).toContain("@max-[720px]/shell:hidden")
  expect(view.getByRole("button", { name: "Gardens" }).closest("[data-side-folded]")!.className).toContain("@min-[720px]/shell:hidden")
  fireEvent.click(view.getByRole("button", { name: "Hide" }))
  expect(view.container.querySelector<HTMLElement>("[data-side]")!.dataset.side).toBe("hidden")
  fireEvent.click(view.getByRole("button", { name: "Gardens" }))
  expect(view.container.querySelector<HTMLElement>("[data-side]")!.dataset.side).toBe("open")
  expect(view.getByRole("navigation", { name: "Gardens" }).className).not.toContain("hidden")
})
