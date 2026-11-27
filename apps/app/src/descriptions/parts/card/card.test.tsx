import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Card holds what is put in it", () => {
  const view = drawnFrom('root = Stack("stack", [Card([Text("Inside a card")])])')
  expect(within(view.getByRole("article")).getByText("Inside a card")).toBeTruthy()
})
