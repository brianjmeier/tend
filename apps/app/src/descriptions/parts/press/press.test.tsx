import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../seen"

afterEach(cleanup)

test("a Press shows its glyph beside its word, and one with no word is not drawn", () => {
  const view = drawnFrom('root = Stack("row", [Press("Open", "plus", @Do("open")), Press("", "x", @Do("close"))])')
  const open = view.getByRole("button", { name: "Open" })
  expect(open.querySelector("svg")).not.toBeNull()
  expect(view.getAllByRole("button")).toHaveLength(1)
  expect(problemsOf(view).some((problem) => problem.startsWith("Press"))).toBe(true)
})

test("pressing a Press hands the page what the description named", () => {
  const pressed: string[] = []
  const view = drawnFrom('root = Stack("row", [Press("Settings", "settings", @Do("settings")), Press("Health", "health", @Do("health"))])', (what) => pressed.push(what))
  fireEvent.click(view.getByRole("button", { name: "Health" }))
  fireEvent.click(view.getByRole("button", { name: "Settings" }))
  expect(pressed).toEqual(["health", "settings"])
})

test("a Press that does anything but @Do is not drawn and is reported", () => {
  const view = drawnFrom('root = Stack("row", [Press("Site", "external", @OpenUrl("https://example.com")), Press("Ask", "users", @ToAssistant("hello")), Press("Mixed", "x", Action([@Do("open"), @OpenUrl("https://example.com")])), Press("Open", "plus", @Do("open"))])')
  expect(view.getAllByRole("button").map((button) => button.textContent)).toEqual(["Open"])
  expect(problemsOf(view).filter((problem) => problem.startsWith("Press"))).toHaveLength(3)
})
