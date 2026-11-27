import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { frame } from "../../../../test-support/dom"
import type { Done, Pressed } from "../../description"
import { Description } from "../../description"
import { IN_THE_BOX } from "../../../kit-page/box"
import { OverlaysIn } from "../../place"
import { drawnPressing, Timed } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const BOARDS = [
  'root = Stack("stack", [boards])',
  'boards = GroupedMenu("Boards", @Do("close"), [shown, Press("Add a board", "plus", @Do("add")), MenuNote("Boards a role carries are shown everywhere.")])',
  'shown = MenuGroup("Shown here", [MenuCheck("Reviews", "list", true, @Do("Show the Reviews board, or put it away.")), MenuCheck("Inbox", "inbox", false, @Do("inbox"))])',
].join("\n")

const settled = async (): Promise<void> => {
  await act(async () => {
    await frame()
    await frame()
  })
}

const seen = (menu: HTMLElement) => ({
  groups: within(menu).getAllByRole("group").map((group) => group.getAttribute("aria-label") ?? group.textContent),
  checks: within(menu).getAllByRole("menuitemcheckbox").map((one) => [one.textContent, one.getAttribute("aria-checked"), one.querySelector("svg") !== null]),
  presses: within(menu).getAllByRole("menuitem").map((one) => one.textContent),
  note: within(menu).getByText("Boards a role carries are shown everywhere.") !== null,
})

const EXPECTED = {
  groups: ["Shown here"],
  checks: [
    ["Reviews", "true", true],
    ["Inbox", "false", true],
  ],
  presses: ["Add a board"],
  note: true,
}

test("a GroupedMenu draws its groups under their headings, its checked items, its presses and its notes", async () => {
  const view = drawnPressing(BOARDS, () => {})
  await settled()
  expect(seen(view.getByRole("menu", { name: "Boards" }))).toEqual(EXPECTED)
})

test("pressing a checked item hands on the other side, described by the whole sentence, and a press reports what it does", async () => {
  const heard: [string, Done][] = []
  const view = drawnPressing(BOARDS, ({ what, done }) => heard.push([what, done]))
  await settled()
  const menu = view.getByRole("menu", { name: "Boards" })
  const reviews = within(menu).getByRole("menuitemcheckbox", { name: "Reviews", description: "Show the Reviews board, or put it away." })
  fireEvent.click(reviews)
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Add a board" }))
  expect(heard).toEqual([
    ["Show the Reviews board, or put it away.", { kind: "set", value: false }],
    ["add", { kind: "pressed" }],
  ])
  expect(reviews.getAttribute("aria-checked")).toBe("false")
})

test("in the kit page's box a GroupedMenu draws the same, in place", () => {
  const heard: [string, Done][] = []
  const view = render(
    <OverlaysIn place={IN_THE_BOX}>
      <Description text={BOARDS} onDo={({ what, done }: Pressed) => heard.push([what, done])} />
    </OverlaysIn>,
    { wrapper: Timed },
  )
  const menu = view.getByRole("menu", { name: "Boards" })
  expect(seen(menu)).toEqual(EXPECTED)
  fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Inbox" }))
  fireEvent.keyDown(menu, { key: "Escape" })
  expect(heard).toEqual([
    ["inbox", { kind: "set", value: true }],
    ["close", { kind: "pressed" }],
  ])
})
