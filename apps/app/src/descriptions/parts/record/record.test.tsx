import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Record says what happened, when, and each reference it has", () => {
  const view = drawnFrom('root = Stack("stack", [Record("Currency rounding audit landed on main", "10:42", ["#479", "#480"])])')
  expect(view.getByText("Currency rounding audit landed on main", { exact: false })).toBeTruthy()
  expect(view.getByText("10:42").tagName).toBe("TIME")
  expect([view.getByText("#479"), view.getByText("#480")].every(Boolean)).toBe(true)
})
