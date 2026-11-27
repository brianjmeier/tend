import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../../description"
import { drawnPressing, redrawnPressing } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) }
}

test("a NumberField shows its value and unit, and a step hands on the new number", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [NumberField("Budget", 40, 0, 1000, "dollars", @Do("budget"))])', onDo)
  expect((view.getByRole("textbox", { name: "Budget" }) as HTMLInputElement).value).toBe("40")
  expect(view.getByText("dollars")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "More: Budget" }))
  expect(heard).toEqual([["budget", { kind: "set", value: 41 }]])
})

test("a number typed and not yet handed on stays while the field is the same, and goes when the description gives another number", () => {
  const { heard, onDo } = told()
  const at = (value: number, note: string) => `root = Stack("stack", [NumberField("Budget", ${value}, 0, 1000, "dollars", @Do("Keep to the budget the person set.")), Text("${note}")])`
  const view = redrawnPressing(at(40, "Before"), onDo)
  const box = () => view.getByRole("textbox", { name: "Budget" }) as HTMLInputElement
  fireEvent.change(box(), { target: { value: "55" } })
  view.redraw(at(40, "After"))
  expect(box().value).toBe("55")
  view.redraw(at(60, "After"))
  expect(box().value).toBe("60")
  fireEvent.blur(box())
  expect(heard).toEqual([])
})
