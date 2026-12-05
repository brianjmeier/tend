import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

const lines = (...said: readonly string[]): string => said.join("\n")

afterEach(cleanup)

test("a Card sits in a Column that sits in a Board, and each Column is named with how many it holds", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [doing, done])])', 'doing = Column("Doing", [Card([Title("Kit page")]), Card([Title("Lanes")])])', 'done = Column("Done", [])'))
  const board = view.getByRole("region", { name: "Work" })
  const doing = within(board).getByRole("region", { name: "Doing 2" })
  expect(within(doing).getAllByRole("article").map((card) => within(card).getByRole("heading").textContent)).toEqual(["Kit page", "Lanes"])
  expect(within(board).getByRole("region", { name: "Done 0" })).toBeTruthy()
})

test("a Board given something other than a Column leaves it out and says so", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", []), Card([Text("Loose")])])])')
  expect(problemsOf(view).join("\n")).toContain("Board holds only Column")
  expect(view.queryByText("Loose")).toBeNull()
  expect(within(view.getByRole("region", { name: "Work" })).getByRole("region", { name: "Doing 0" })).toBeTruthy()
})

test("a Board's columns sit in the one row of lanes a toolkit's columns use, which scrolls sideways when wide", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [a, b])])', 'a = Column("Look", [])', 'b = Column("Build", [])'))
  const row = view.container.querySelector<HTMLElement>("[data-columns]")!
  expect([[...row.querySelectorAll("[data-group]")].map((one) => one.getAttribute("data-group")), row.className.includes("/lanes:overflow-x-auto")]).toEqual([["Look", "Build"], true])
})

test("a Board's column scrolls its cards on its own while the columns stand side by side, and not once they stack on a phone", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", [Card([Text("One")])])])])')
  const cards = within(view.getByRole("region", { name: "Doing 1" })).getByText("One").closest<HTMLElement>('[class*="overflow-y-auto"]')!
  const look = cards.className.split(" ")
  expect([look.includes("@min-[420px]/lanes:overflow-y-auto"), look.includes("phone:overflow-y-visible")]).toEqual([true, true])
})
