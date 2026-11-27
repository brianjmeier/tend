import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("a Theme draws the press the page seats there", () => {
  const { view } = drawnLive('root = Stack("row", [Theme()])', fixture())
  expect(view.getByText("The page's theme")).toBeTruthy()
})
