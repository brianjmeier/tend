import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../../description"
import { drawnPressing } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly whole: string[]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  const whole: string[] = []
  return {
    heard,
    whole,
    onDo: (pressed) => {
      heard.push([pressed.what, pressed.done])
      whole.push(JSON.stringify(pressed))
    },
  }
}

test("a SecretField never shows a secret back and never hands it on: it says one is kept, a new one is typed hidden, and saving it tells only that it was set", () => {
  const { heard, whole, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [SecretField("Key for Codex", true, @Do("codex-key"))])', onDo)
  expect(view.getByText("One is kept")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Replace" }))
  const box = view.getByLabelText("Key for Codex value") as HTMLInputElement
  expect(box.type).toBe("password")
  fireEvent.change(box, { target: { value: "not-a-real-key" } })
  fireEvent.click(view.getByRole("button", { name: "Save" }))
  expect([heard, whole.some((one) => one.includes("not-a-real-key"))]).toEqual([[["codex-key", { kind: "set secret" }]], false])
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
