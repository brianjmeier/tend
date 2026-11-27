import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { frame, openMenu } from "../../../../test-support/dom"
import type { Done, Pressed } from "../../description"
import { drawnPressing } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) }
}

test("a ListField shows each one in it, takes one out when it is pressed, and adds one of the rest from its menu", async () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [ListField("Programs", ["Claude Code", "Pi"], ["Claude Code", "Pi", "Codex"], @Do("programs"))])', onDo)
  fireEvent.click(view.getByRole("button", { name: "Take out Pi" }))
  const add = view.getByRole("button", { name: "Add to Programs" })
  await act(async () => {
    openMenu(add)
    await frame()
  })
  const menu = within(view.getByRole("menu", { name: "Programs" }))
  expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Pi", "Codex"])
  fireEvent.click(menu.getByRole("menuitem", { name: "Codex" }))
  expect(heard).toEqual([
    ["programs", { kind: "set", value: ["Claude Code"] }],
    ["programs", { kind: "set", value: ["Claude Code", "Codex"] }],
  ])
})
