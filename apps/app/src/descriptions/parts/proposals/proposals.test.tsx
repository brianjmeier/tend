import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Proposals draws the names proposed and the calls waiting for a link in the garden of the Tendy they are about, and none of the questions, which are answered where they arise", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Proposals("asks")])', fixture(), TendyId.spelled("t-reed"))
  expect([view.container.querySelectorAll("[data-name]").length, view.container.querySelectorAll("[data-waiting-call]").length, view.queryByRole("radio")]).toEqual([1, 2, null])
})

test("Keep on a proposed name sends it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Proposals("asks")])', fixture(), TendyId.spelled("t-reed"))
  fireEvent.click(view.getByRole("button", { name: "Keep" }))
  expect(seen.acts).toEqual([{ kind: "keepName", tendy: TendyId.spelled("t-reed") }])
})

test("Proposals at Home and in the garden a Tendy stands in draws nothing of that Tendy's proposals: they are need lines there", () => {
  const home = drawnLive('root = Stack("stack", [Proposals("asks")])', fixture())
  expect(home.view.container.querySelector("[data-proposals-part]")).toBeNull()
  cleanup()
  const { view } = drawnLiveAt('root = Stack("stack", [Proposals("asks")])', fixture(), TendyId.spelled("t-moss"))
  expect(view.container.querySelector("[data-proposals-part]")).toBeNull()
})

test("Proposals with nothing proposed draws nothing", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Proposals("asks")])', fixture(), TendyId.spelled("t-fern"))
  expect(view.container.querySelector("[data-proposals-part]")).toBeNull()
})

test("Proposals of a region the garden lacks draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Proposals("canvas")])', fixture())
  expect(view.getByText("This garden has no region by that name.")).toBeTruthy()
})
