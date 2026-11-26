import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import type { Done } from "../../description"
import { drawnPressing } from "../seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (what: string, done: Done) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: (what, done) => heard.push([what, done]) }
}

test("a Choice shows every option with the chosen one checked, and choosing another hands it on", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [Choice("Theme", "Light", ["Match the system", "Light", "Dark"], @Do("theme"))])', onDo)
  const group = view.getByRole("radiogroup", { name: "Theme" })
  expect(within(group).getAllByRole("radio").map((radio) => [radio.textContent, radio.getAttribute("aria-checked")])).toEqual([
    ["Match the system", "false"],
    ["Light", "true"],
    ["Dark", "false"],
  ])
  fireEvent.click(view.getByRole("radio", { name: "Dark" }))
  expect(heard).toEqual([["theme", { kind: "set", value: "Dark" }]])
})
