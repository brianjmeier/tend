import "../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../description"
import { redrawnPressing } from "../../../test-support/descriptions/seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) }
}

const beside = (field: string, note: string): string => `root = Stack("stack", [${field}, Text("${note}")])`

test("a flip the Tendy did not take shows until the next description comes, then the switch says what that description gives", () => {
  const { heard, onDo } = told()
  const field = 'Switch("Run nightly", false, @Do("Run the suite every night, or stop, as the person set."))'
  const view = redrawnPressing(beside(field, "Before"), onDo)
  const flip = () => view.getByRole("switch", { name: "Run nightly" })
  fireEvent.click(flip())
  view.redraw(beside(field, "Before"))
  expect(flip().getAttribute("aria-checked")).toBe("true")
  view.redraw(beside(field, "After"))
  expect(flip().getAttribute("aria-checked")).toBe("false")
  fireEvent.click(flip())
  expect(heard.map(([, done]) => done)).toEqual([
    { kind: "set", value: true },
    { kind: "set", value: true },
  ])
})

test("a flip the Tendy took stays on once the next description gives it", () => {
  const view = redrawnPressing(beside('Switch("Run nightly", false, @Do("Run it."))', "Before"), () => {})
  fireEvent.click(view.getByRole("switch", { name: "Run nightly" }))
  view.redraw(beside('Switch("Run nightly", true, @Do("Run it."))', "After"))
  expect(view.getByRole("switch", { name: "Run nightly" }).getAttribute("aria-checked")).toBe("true")
})

test("a Choice, a NumberField, a ListField and a KeyField each go back to the description's value when the next description did not take the change", () => {
  const fields = 'Choice("Theme", "Light", ["Light", "Dark"], @Do("Use the theme the person chose.")), NumberField("Budget", 40, 0, 1000, "dollars", @Do("Keep to the budget the person set.")), ListField("Programs", ["Claude Code", "Pi"], ["Claude Code", "Pi", "Codex"], @Do("Use the programs the person listed.")), KeyField("Jump", "⌘K", @Do("Open the palette on these keys."))'
  const view = redrawnPressing(beside(fields, "Before"), () => {})
  fireEvent.click(view.getByRole("radio", { name: "Dark" }))
  fireEvent.click(view.getByRole("button", { name: "More: Budget" }))
  fireEvent.click(view.getByRole("button", { name: "Take out Pi" }))
  fireEvent.click(view.getByRole("button", { name: "Change Jump" }))
  fireEvent.keyDown(view.getByRole("button", { name: "Press the keys for Jump" }), { key: "j", metaKey: true })
  const shown = () => [
    view.getByRole("radio", { checked: true }).textContent,
    (view.getByRole("textbox", { name: "Budget" }) as HTMLInputElement).value,
    view.queryAllByRole("button", { name: /^Take out / }).map((one) => one.textContent),
    view.queryByText("⌘K") === null ? "⌘J" : "⌘K",
  ]
  expect(shown()).toEqual(["Dark", "41", ["Claude Code"], "⌘J"])
  view.redraw(beside(fields, "After"))
  expect(shown()).toEqual(["Light", "40", ["Claude Code", "Pi"], "⌘K"])
})

test("a TextField handed on and not taken shows the description's words again, and the same words can be handed on once more", () => {
  const { heard, onDo } = told()
  const field = 'TextField("Account name", "shop-team", @Do("Name the account as the person wrote."))'
  const view = redrawnPressing(beside(field, "Before"), onDo)
  const box = () => view.getByRole("textbox", { name: "Account name" }) as HTMLInputElement
  fireEvent.change(box(), { target: { value: "shop-two" } })
  fireEvent.keyDown(box(), { key: "Enter" })
  view.redraw(beside(field, "After"))
  expect(box().value).toBe("shop-team")
  fireEvent.change(box(), { target: { value: "shop-two" } })
  fireEvent.blur(box())
  expect(heard.map(([, done]) => done)).toEqual([
    { kind: "set", value: "shop-two" },
    { kind: "set", value: "shop-two" },
  ])
})

test("a SecretField saved and not taken says none is kept once the next description says so", () => {
  const field = 'SecretField("Key for Codex", false, @Do("Use the key the person set for Codex."))'
  const view = redrawnPressing(beside(field, "Before"), () => {})
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  fireEvent.change(view.getByLabelText("Key for Codex value"), { target: { value: "not-a-real-key" } })
  fireEvent.click(view.getByRole("button", { name: "Save" }))
  expect(view.getByText("One is kept")).toBeTruthy()
  view.redraw(beside(field, "After"))
  expect(view.getByText("None kept")).toBeTruthy()
})
