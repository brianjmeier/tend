import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Title draws as a heading", () => {
  expect(drawnFrom('root = Stack("stack", [Title("The week")])').getByRole("heading", { name: "The week" })).toBeTruthy()
})

test("a Title given the wrong props is reported and left out, and the rest still draws", () => {
  const view = drawnFrom('root = Stack("stack", [Title(3), Text("And this")])')
  expect(problemsOf(view).some((problem) => problem.startsWith("In root, Title"))).toBe(true)
  expect(view.queryByRole("heading", { level: 2 })).toBeNull()
  expect(view.getByText("And this")).toBeTruthy()
})

test("a Title at the top is the page's heading, and under a named section it steps one level down", () => {
  const view = drawnFrom('root = Stack("stack", [Title("The week"), Section("Plans", "stack", [Title("Monday")])])')
  expect([view.getByRole("heading", { name: "The week" }).tagName, view.getByRole("heading", { name: "Monday" }).tagName]).toEqual(["H2", "H4"])
})
