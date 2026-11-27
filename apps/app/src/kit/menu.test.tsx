import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { frame, openMenu } from "../../test-support/dom"
import { Icon } from "./icons"
import { ContextMenu, MenuButton, PressMenu, type MenuEntry } from "./menu"

afterEach(cleanup)

const GARDENS = Array.from({ length: 24 }, (_, index) => ({ value: `garden-${index}`, label: `Garden ${index}`, onChoose: () => {} }))

const ITEMS: readonly MenuEntry[] = [
  { kind: "item", label: "Rename", onSelect: () => {} },
  { kind: "choice", label: "Grows in", value: "garden-0", options: GARDENS },
]

const BOUNDED = ["max-h-[var(--available-height)]", "overflow-y-auto"]

const bounded = (popup: HTMLElement): readonly boolean[] => BOUNDED.map((name) => popup.classList.contains(name))

const opened = async (trigger: HTMLElement): Promise<void> => {
  await act(async () => {
    openMenu(trigger)
    await frame()
  })
}

describe("a menu taller than the room it has", () => {
  test("a More menu and its Grows in list are each no taller than the room they have, and scroll inside", async () => {
    const view = render(<MenuButton items={ITEMS} label="More" size={14} box={28} width={220} disabled={false} />)
    await opened(view.getByRole("button", { name: "More" }))
    const menu = view.getByRole("menu", { name: "More" })
    await act(async () => {
      fireEvent.mouseDown(within(menu).getByRole("menuitem", { name: /^Grows in/ }), { button: 0 })
      await frame()
      await frame()
    })
    const gardens = view.getByRole("menu", { name: "Grows in" })

    expect(bounded(menu)).toEqual([true, true])
    expect(bounded(gardens)).toEqual([true, true])
    expect(menu.contains(gardens)).toBe(false)
  })

  test("a pressed menu is bounded the same way", async () => {
    const view = render(<PressMenu kind="quiet" items={ITEMS} label="Add" menuLabel="Add" word="Add" glyph={<Icon name="plus" size={14} />} width={220} />)
    await opened(view.getByRole("button", { name: "Add" }))

    expect(bounded(view.getByRole("menu", { name: "Add" }))).toEqual([true, true])
  })

  test("a context menu is bounded the same way", async () => {
    const view = render(
      <ContextMenu items={ITEMS} label="Line" width={220}>
        <div>line</div>
      </ContextMenu>,
    )
    await act(async () => {
      fireEvent.contextMenu(view.getByText("line"))
      await frame()
    })

    expect(bounded(view.getByRole("menu", { name: "Line" }))).toEqual([true, true])
  })
})

describe("a menu with notes, groups and checks", () => {
  test("a group is named by its heading, a checked item says it is checked, and a note is a line nobody presses", async () => {
    const chosen: string[] = []
    const items: readonly MenuEntry[] = [
      { kind: "group", label: "Boards of reviewer", items: [
        { kind: "checked", label: "Reviews", checked: true, onSelect: () => chosen.push("reviews") },
        { kind: "checked", label: "Inbox", checked: false, onSelect: () => chosen.push("inbox") },
      ] },
      { kind: "note", label: "A role with no boards starts with none." },
    ]
    const view = render(<PressMenu kind="quiet" items={items} label="Boards" menuLabel="Boards" word="Boards" glyph={<Icon name="list" size={14} />} width={260} />)
    await opened(view.getByRole("button", { name: "Boards" }))
    const menu = view.getByRole("menu", { name: "Boards" })
    const group = within(menu).getByRole("group", { name: "Boards of reviewer" })
    const checks = within(group).getAllByRole("menuitemcheckbox")
    expect(checks.map((one) => [one.textContent, one.getAttribute("aria-checked")])).toEqual([
      ["Reviews", "true"],
      ["Inbox", "false"],
    ])
    expect(within(menu).getByText("A role with no boards starts with none.")).toBeTruthy()
    fireEvent.click(checks[1]!)
    expect(chosen).toEqual(["inbox"])
  })
})
