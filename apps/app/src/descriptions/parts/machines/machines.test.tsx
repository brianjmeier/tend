import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { fixture, linkDownFixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Machines as a line say which machines are in reach and which are not", () => {
  expect(drawnLive('root = Stack("stack", [Machines("line")])', fixture()).view.container.textContent).toBe("the machine you sit at and devbox in reach")
  cleanup()
  expect(drawnLive('root = Stack("stack", [Machines("line")])', linkDownFixture()).view.container.textContent).toBe("the machine you sit at in reach · devbox out of reach")
})

test("Machines as a list give each machine a row: in reach or not, when it was last heard, and how many Tendies run on it", () => {
  const { view } = drawnLive('root = Stack("stack", [Machines("list")])', linkDownFixture())
  const rows = view.getAllByRole("listitem")
  expect(rows.map((row) => row.querySelector("b")?.textContent)).toEqual(["the machine you sit at", "devbox"])
  expect(within(rows[0]!).getByText("In reach")).toBeTruthy()
  expect(within(rows[0]!).getByText("10 Tendies")).toBeTruthy()
  expect(within(rows[1]!).getByText("Out of reach")).toBeTruthy()
  expect(within(rows[1]!).getByText("1 Tendy · last heard 5m ago")).toBeTruthy()
})
