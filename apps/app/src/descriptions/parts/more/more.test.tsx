import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { drawnPressing, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const MORE = 'root = Stack("stack", [More("Details", "list", [Title("Held here"), Press("Keep it", "check", @Do("keep"))])])'

test("More is a press with its glyph and word, closed until pressed, that opens what it holds in a Sheet named by its word", () => {
  const view = drawnPressing(MORE, () => {})
  expect([problemsOf(view), view.queryByRole("dialog"), view.queryByRole("heading", { name: "Held here" })]).toEqual([[], null, null])
  const press = view.getByRole("button", { name: "Details" })
  expect(press.querySelector("svg")).not.toBeNull()
  fireEvent.click(press)
  const sheet = view.getByRole("dialog", { name: "Details" })
  expect(within(sheet).getByRole("heading", { name: "Held here" })).toBeTruthy()
})

test("Close, Esc and pressing the dimmed page close it, it opens again each time it is pressed, and none of it tells the Tendy", () => {
  const pressed: string[] = []
  const view = drawnPressing(MORE, ({ what }) => pressed.push(what))
  const opened = () => {
    fireEvent.click(view.getByRole("button", { name: "Details" }))
    return view.getByRole("dialog", { name: "Details" })
  }
  fireEvent.click(within(opened()).getByRole("button", { name: /^Close/ }))
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.keyDown(opened(), { key: "Escape" })
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.click(opened().closest("[data-dimmed]")!)
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.click(within(opened()).getByRole("button", { name: "Keep it" }))
  expect(pressed).toEqual(["keep"])
})
