import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Tip is a glyph named by its words, which is reached from the keyboard", () => {
  const view = drawnFrom('root = Stack("stack", [Tip("Billing rewrite", "leaf")])')
  const tip = view.getByRole("img", { name: "Billing rewrite" })
  expect(tip.getAttribute("tabindex")).toBe("0")
  expect(tip.querySelector("svg")).not.toBeNull()
})
