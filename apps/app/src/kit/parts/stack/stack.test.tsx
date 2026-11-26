import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Stack draws each child in order", () => {
  const view = drawnFrom('root = Stack("stack", [Text("First"), Text("Second")])')
  expect(view.getAllByText(/First|Second/).map((each) => each.textContent)).toEqual(["First", "Second"])
})
