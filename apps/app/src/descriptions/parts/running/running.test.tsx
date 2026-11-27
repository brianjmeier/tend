import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Running lists every role with how many Tendies run as it, and draws no press", () => {
  const { view } = drawnLive('root = Stack("stack", [Running("Always running")])', fixture())
  const running = within(view.getByRole("region", { name: "Always running" }))
  expect(running.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Builder3 Tendies", "Fixer4 Tendies", "Plan1 Tendy", "Reviewer0 Tendies", "Safety reviewer2 Tendies", "Gardener1 Tendy"])
  expect(running.queryAllByRole("button")).toEqual([])
})
