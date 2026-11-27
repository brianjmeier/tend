import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../../description"
import { drawnPressing } from "../seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) }
}

test("a SecretField never shows a secret back: it says one is kept, and a new one is typed hidden and handed on when saved", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [SecretField("Key for Codex", true, @Do("codex-key"))])', onDo)
  expect(view.getByText("One is kept")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Replace" }))
  const box = view.getByLabelText("Key for Codex value") as HTMLInputElement
  expect(box.type).toBe("password")
  fireEvent.change(box, { target: { value: "not-a-real-key" } })
  fireEvent.click(view.getByRole("button", { name: "Save" }))
  expect(heard).toEqual([["codex-key", { kind: "set", value: "not-a-real-key" }]])
  expect(view.container.textContent).not.toContain("not-a-real-key")
  expect(view.container.querySelector("input")).toBeNull()
})

test("a SecretField with none kept offers to add one, and Cancel hands on nothing", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [SecretField("Key for Pi", false, @Do("pi-key"))])', onDo)
  expect(view.getByText("None kept")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  fireEvent.click(view.getByRole("button", { name: "Cancel" }))
  expect(heard).toEqual([])
  expect(view.getByRole("button", { name: "Add" })).toBeTruthy()
})
