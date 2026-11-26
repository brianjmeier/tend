import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

const ANSWERED = 'root = Stack("stack", [Press("Next", "inbox", @Do("next")), Toast("Answered: one migration, tonight.", "Take back", "retry", @Do("take back"), @Do("dismiss"))])'

test("a Toast says what just happened, read aloud as it arrives, and does not take the keyboard", () => {
  const view = drawnFrom(ANSWERED)
  const said = view.getByText("Answered: one migration, tonight.")
  expect(said.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite")
  expect(document.activeElement).toBe(document.body)
})

test("its press takes back what happened, and Dismiss or Esc in it reports closing", () => {
  const pressed: string[] = []
  const view = drawnFrom(ANSWERED, (what) => pressed.push(what))
  const take = view.getByRole("button", { name: "Take back" })
  expect(take.querySelector("svg")).not.toBeNull()
  fireEvent.click(take)
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
  fireEvent.keyDown(take, { key: "Escape" })
  expect(pressed).toEqual(["take back", "dismiss", "dismiss"])
})
