import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { drawnFrom, drawnPressing, problemsOf } from "../seen"

afterEach(cleanup)

test("a Press shows its glyph beside its word, and one with no word is not drawn", () => {
  const view = drawnFrom('root = Stack("row", [Press("Open", "plus", @Do("open")), Press("", "x", @Do("close"))])')
  const open = view.getByRole("button", { name: "Open" })
  expect(open.querySelector("svg")).not.toBeNull()
  expect(view.getAllByRole("button")).toHaveLength(1)
  expect(problemsOf(view).some((problem) => problem.startsWith("In root, Press"))).toBe(true)
})

test("pressing a Press hands the page what the description named", () => {
  const pressed: string[] = []
  const view = drawnPressing('root = Stack("row", [Press("Settings", "settings", @Do("settings")), Press("Health", "health", @Do("health"))])', (what) => pressed.push(what))
  fireEvent.click(view.getByRole("button", { name: "Health" }))
  fireEvent.click(view.getByRole("button", { name: "Settings" }))
  expect(pressed).toEqual(["health", "settings"])
})

test("a Press that does anything but @Do(\"word\") is not drawn, is reported, and pressing what is left does only @Do", () => {
  const pressed: string[] = []
  const view = drawnPressing(
    'root = Stack("row", [Press("Site", "external", @OpenUrl("https://example.com")), Press("Ask", "users", @ToAssistant("hello")), Press("Wrapped", "x", Action([@Do("open")])), Press("Empty", "x", @Do("")), Press("Open", "plus", @Do("open"))])',
    (what) => pressed.push(what),
  )
  expect(view.getAllByRole("button").map((button) => button.textContent)).toEqual(["Open"])
  expect(problemsOf(view).filter((problem) => problem.startsWith("In root, Press"))).toHaveLength(4)
  fireEvent.click(view.getByRole("button", { name: "Open" }))
  expect(pressed).toEqual(["open"])
})
