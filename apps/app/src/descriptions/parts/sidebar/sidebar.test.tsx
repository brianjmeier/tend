import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Sidebar is a landmark under its name, its Bar sits at its foot, and Hide folds it to one press that opens it again", () => {
  const { view } = drawnLive('root = Stack("stack", [Sidebar("Gardens", [Text("A row"), Bar("foot", [Text("At the foot")])])])', fixture())
  const side = view.getByRole("navigation", { name: "Gardens" })
  expect(within(side).getByText("A row")).toBeTruthy()
  expect(within(side.querySelector<HTMLElement>("[data-side-foot]")!).getByText("At the foot")).toBeTruthy()
  fireEvent.click(within(side).getByRole("button", { name: "Hide" }))
  expect(view.queryByText("A row")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Gardens" }))
  expect(view.getByText("A row")).toBeTruthy()
})
