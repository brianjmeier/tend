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

test("a TextField hands on what was typed when you leave it, and only when it changed", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [TextField("Account name", "shop-team", @Do("account"))])', onDo)
  const box = view.getByRole("textbox", { name: "Account name" }) as HTMLInputElement
  expect(box.value).toBe("shop-team")
  fireEvent.blur(box)
  fireEvent.change(box, { target: { value: "shop-two" } })
  fireEvent.keyDown(box, { key: "Enter" })
  fireEvent.blur(box)
  expect(heard).toEqual([["account", { kind: "set", value: "shop-two" }]])
})
