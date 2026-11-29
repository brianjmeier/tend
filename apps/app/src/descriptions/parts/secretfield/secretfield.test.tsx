import { ringOf } from "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../../description"
import { drawnPressing, redrawnPressing } from "../../../../test-support/descriptions/seen"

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

test("a secret typed for one field is never saved under another: when the place holds another field, its entry is closed and the words are gone", () => {
  const { heard, whole, onDo } = told()
  const at = (name: string, sentence: string, note: string) => `root = Stack("stack", [SecretField("${name}", false, @Do("${sentence}")), Text("${note}")])`
  const view = redrawnPressing(at("GitHub token", "Use this token for the repo.", "Before"), onDo)
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  fireEvent.change(view.getByLabelText("GitHub token value"), { target: { value: "ghp-not-a-real-token" } })
  view.redraw(at("GitHub token", "Use this token for the repo.", "After"))
  expect((view.getByLabelText("GitHub token value") as HTMLInputElement).value).toBe("ghp-not-a-real-token")
  view.redraw(at("Slack webhook", "Post here.", "After"))
  expect(view.container.querySelector("input")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  expect((view.getByLabelText("Slack webhook value") as HTMLInputElement).value).toBe("")
  fireEvent.change(view.getByLabelText("Slack webhook value"), { target: { value: "hook-not-real" } })
  fireEvent.click(view.getByRole("button", { name: "Save" }))
  expect([heard, whole.some((one) => one.includes("ghp-not-a-real-token"))]).toEqual([[["Post here.", { kind: "set secret" }]], false])
})

test("a SecretField's hidden field draws the app's one focus ring and nothing takes it off", () => {
  const view = drawnPressing('root = Stack("stack", [SecretField("Key for Codex", true, @Do("codex-key"))])', () => {})
  fireEvent.click(view.getByRole("button", { name: "Replace" }))
  expect(ringOf(view.getByLabelText("Key for Codex value"))).toEqual([[], false])
})
