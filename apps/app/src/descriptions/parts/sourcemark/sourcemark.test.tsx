import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { drawnFrom, drawnPressing } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a SourceMark says where the value comes from, and its press sends it back with the whole sentence as its description", () => {
  const pressed: string[] = []
  const view = drawnPressing('root = Stack("stack", [SourceMark("chosen here", [Press("Use the default", "undo", @Do("Use the default for the theme again."))])])', ({ what }) => pressed.push(what))
  expect(view.getByText("chosen here")).toBeTruthy()
  const back = view.getByRole("button", { name: "Use the default", description: "Use the default for the theme again." })
  fireEvent.click(back)
  expect(pressed).toEqual(["Use the default for the theme again."])
})

test("a SourceMark with no press only says where the value comes from", () => {
  const view = drawnFrom('root = Stack("stack", [SourceMark("default", [])])')
  expect(view.getByText("default")).toBeTruthy()
  expect(view.queryByRole("button")).toBeNull()
})
