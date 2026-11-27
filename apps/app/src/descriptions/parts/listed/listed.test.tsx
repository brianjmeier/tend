import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Listed draws the rows a toolkit publishes for that region, under the region's title and who sends them, each whole", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("databases")])', fixture())
  expect(view.getByRole("heading", { name: "Databases" })).toBeTruthy()
  expect([...view.container.querySelectorAll("[data-list-row]")].map((row) => row.textContent)).toEqual(["db-1db-1t-moss", "db-2db-2t-fernidle 20 h"])
  expect(view.getByText("from databases")).toBeTruthy()
})

test("Listed of a region the garden lacks draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("landable")])', fixture())
  expect(view.getByText("This garden has no region by that name.")).toBeTruthy()
})
