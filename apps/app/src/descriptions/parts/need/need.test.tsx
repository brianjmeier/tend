import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("a Need shows the question its ask holds, and its Open press opens the garden that asks", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Need("ask-cap")])', fixture())
  expect(view.getByText("Cap per endpoint, or per plan?")).toBeTruthy()
  expect(view.getByText("tidal wren asks")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Open" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-tidal-wren") } }])
})

test("a Need whose ask is not waiting draws one plain line and nothing to press", () => {
  const { view } = drawnLive('root = Stack("stack", [Need("ask-gone")])', fixture())
  expect(view.queryByRole("button")).toBeNull()
  expect([view.getByText("That question is not waiting on you.").tagName, view.getByText("ask-gone").tagName]).toEqual(["SPAN", "CODE"])
})
