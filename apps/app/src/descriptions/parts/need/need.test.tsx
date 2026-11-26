import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../seen-live"

afterEach(cleanup)

test("a Need shows the question its ask holds, and pressing it opens the garden that asks", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Need("ask-cap")])', fixture())
  const need = view.getByRole("button", { name: /Cap per endpoint, or per plan\?/ })
  expect(need.textContent).toContain("tidal wren")
  expect(need.textContent).toContain("Open")
  fireEvent.click(need)
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-tidal-wren") } }])
})

test("a Need whose ask is not waiting draws one plain line and nothing to press", () => {
  const { view } = drawnLive('root = Stack("stack", [Need("ask-gone")])', fixture())
  expect(view.queryByRole("button")).toBeNull()
  expect(view.getByText('No question called "ask-gone" waits on you.')).toBeTruthy()
})
