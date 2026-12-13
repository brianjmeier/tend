import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Text draws its words", () => {
  expect(drawnFrom('root = Stack("stack", [Text("Writing the kit.")])').getByText("Writing the kit.")).toBeTruthy()
})
