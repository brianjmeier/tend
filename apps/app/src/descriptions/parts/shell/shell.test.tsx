import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Shell puts its Sidebar to the side, its Bars at the top and the foot, and the rest in its body, which scrolls", () => {
  const { view } = drawnLive('root = Stack("stack", [Shell([Bar("foot", [Text("Below")]), Text("In the body"), Sidebar("Gardens", [Text("At the side")]), Bar("top", [Text("Above")])])])', fixture())
  const shell = view.container.querySelector("[data-shell]")!
  expect(within(shell.querySelector<HTMLElement>("[data-shell-side]")!).getByText("At the side")).toBeTruthy()
  expect(within(shell.querySelector<HTMLElement>("[data-shell-top]")!).getByText("Above")).toBeTruthy()
  expect(within(view.getByRole("main")).getByText("In the body")).toBeTruthy()
  expect(within(view.getByRole("main")).queryByText("Below")).toBeNull()
  expect(within(shell.querySelector<HTMLElement>("[data-shell-foot]")!).getByText("Below")).toBeTruthy()
})

test("a Shell with nothing for its body says so there", () => {
  const { view } = drawnLive('root = Stack("stack", [Shell([Bar("top", [Text("Above")])])])', fixture())
  expect(within(view.getByRole("main")).getByText("Nothing here.")).toBeTruthy()
})

test("a Shell's body column may shrink below what it holds, so the foot bar stays in view and the body scrolls", () => {
  const { view } = drawnLive('root = Stack("stack", [Shell([Text("Body"), Bar("foot", [Text("Below")])])])', fixture())
  const column = view.getByRole("main").parentElement!.parentElement!
  expect(column.className.split(" ")).toContain("min-h-0")
})
