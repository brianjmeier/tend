import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Terminal shows its name over the lines it was given, as they were written", () => {
  const view = drawnFrom('root = Stack("stack", [Terminal("Replaying Tuesday", ["$ replay --day tue", "412 orders replayed"])])')
  const output = view.getByLabelText("Replaying Tuesday, its output")
  expect(output.tagName).toBe("PRE")
  expect(output.textContent).toBe("$ replay --day tue\n412 orders replayed")
  expect(view.getByText("Replaying Tuesday")).toBeTruthy()
})
