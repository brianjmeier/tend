import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done } from "../../description"
import { drawnPressing } from "../seen"

afterEach(cleanup)

test("a Comment shows what it is about and its thread, and what is added to it is handed on and joins the thread", () => {
  const heard: [string, Done][] = []
  const view = drawnPressing('root = Stack("stack", [Comment("The folder box", 62, 46, [["You", "Should this be a picker?"], ["Iris", "Yes."]], @Do("box"))])', ({ what, done }) => heard.push([what, done]))
  expect(view.getByText("The folder box")).toBeTruthy()
  expect(view.getByText("Should this be a picker?")).toBeTruthy()
  const box = view.getByRole("textbox", { name: "Add to The folder box" })
  fireEvent.change(box, { target: { value: "Then a picker it is." } })
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  expect(heard).toEqual([["box", { kind: "set", value: "Then a picker it is." }]])
  expect(view.getByText("Then a picker it is.")).toBeTruthy()
  expect((box as HTMLInputElement).value).toBe("")
})

test("a Comment adds nothing when nothing was typed", () => {
  const heard: [string, Done][] = []
  const view = drawnPressing('root = Stack("stack", [Comment("Start", 30, 78, [], @Do("start"))])', ({ what, done }) => heard.push([what, done]))
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  expect(heard).toEqual([])
})
