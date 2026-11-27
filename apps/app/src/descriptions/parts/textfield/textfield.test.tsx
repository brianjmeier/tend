import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { Description, type Done, type Pressed } from "../../description"
import { IN_THE_WINDOW, OverlaysIn } from "../../place"
import { drawnPressing, Timed } from "../../../../test-support/descriptions/seen"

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

test("a value the Tendy took and then put back can be typed and handed on again", () => {
  const { heard, onDo } = told()
  const tree = (value: string) => (
    <OverlaysIn place={IN_THE_WINDOW}>
      <Description text={`root = Stack("stack", [TextField("Account name", "${value}", @Do("account"))])`} onDo={onDo} />
    </OverlaysIn>
  )
  const view = render(tree("shop-team"), { wrapper: Timed })
  const box = () => view.getByRole("textbox", { name: "Account name" }) as HTMLInputElement
  fireEvent.change(box(), { target: { value: "shop-two" } })
  fireEvent.keyDown(box(), { key: "Enter" })
  view.rerender(tree("shop-two"))
  view.rerender(tree("shop-team"))
  expect(box().value).toBe("shop-team")
  fireEvent.change(box(), { target: { value: "shop-two" } })
  fireEvent.keyDown(box(), { key: "Enter" })
  fireEvent.blur(box())
  expect(heard).toEqual([
    ["account", { kind: "set", value: "shop-two" }],
    ["account", { kind: "set", value: "shop-two" }],
  ])
})
