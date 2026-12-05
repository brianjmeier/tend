import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

const lines = (...said: readonly string[]): string => said.join("\n")

afterEach(cleanup)

test("a Card sits in a Column that sits in a Board, and each Column is named with how many it holds", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [doing, done])])', 'doing = Column("Doing", [Card([Title("Kit page")]), Card([Title("Lanes")])], "plain")', 'done = Column("Done", [], "plain")'))
  const board = view.getByRole("region", { name: "Work" })
  const doing = within(board).getByRole("region", { name: "Doing 2" })
  expect(within(doing).getAllByRole("article").map((card) => within(card).getByRole("heading").textContent)).toEqual(["Kit page", "Lanes"])
  expect(within(board).getByRole("region", { name: "Done 0" })).toBeTruthy()
})

test("a Board given something other than a Column leaves it out and says so", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", [], "plain"), Card([Text("Loose")])])])')
  expect(problemsOf(view).join("\n")).toContain("Board holds only Column")
  expect(view.queryByText("Loose")).toBeNull()
  expect(within(view.getByRole("region", { name: "Work" })).getByRole("region", { name: "Doing 0" })).toBeTruthy()
})

test("a Board's columns sit in the one row of lanes a toolkit's columns use, which scrolls sideways when wide", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [a, b])])', 'a = Column("Look", [], "plain")', 'b = Column("Build", [], "plain")'))
  const row = view.container.querySelector<HTMLElement>("[data-columns]")!
  expect([[...row.querySelectorAll("[data-group]")].map((one) => one.getAttribute("data-group")), row.className.includes("/lanes:overflow-x-auto")]).toEqual([["Look", "Build"], true])
})

test("a Board's column scrolls its cards on its own while the columns stand side by side, and not once they stack on a phone", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", [Card([Text("One")])], "plain")])])')
  const cards = within(view.getByRole("region", { name: "Doing 1" })).getByText("One").closest<HTMLElement>('[class*="overflow-y-auto"]')!
  const look = cards.className.split(" ")
  expect([look.includes("@min-[420px]/lanes:overflow-y-auto"), look.includes("phone:overflow-y-visible")]).toEqual([true, true])
})

test("headings step down from a Board to its Column to a Card's Title, and a Title in a Column speaks no louder than the Column's name", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [doing])])', 'doing = Column("Doing", [Card([Title("Kit page")])], "plain")'))
  const board = view.getByRole("heading", { name: "Work" })
  const column = view.getByRole("heading", { name: "Doing 1" })
  const title = view.getByRole("heading", { name: "Kit page" })
  expect([board.tagName, column.tagName, title.tagName, title.className.includes("text-row-title")]).toEqual(["H3", "H4", "H5", true])
})

test("a Board fills the width it is given, so its columns stand side by side inside a note's card", () => {
  const view = drawnFrom('root = Stack("stack", [Card([Board("Work", [Column("Doing", [], "plain")])])])')
  expect(view.getByRole("region", { name: "Work" }).className.split(" ")).toContain("w-full")
})

test("a card's link line in a Column speaks under its Title, in the body voice with links unweighted, and the card's padding alone spaces it", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", [Card([Title("Kit page"), Markdown("[#812](https://example.com/pull/812) · t-reed")])], "plain")])])')
  const line = view.getByRole("link", { name: "#812" }).closest<HTMLElement>("p")!.parentElement!.className.split(" ")
  expect([line.includes("text-ui"), line.includes("text-prose"), line.includes("[&_a]:font-normal"), line.includes("[&>*:first-child]:mt-0"), line.includes("[&>*:last-child]:mb-0")]).toEqual([true, false, true, true, true])
})

test("a Markdown outside a Column keeps the page's voice", () => {
  const view = drawnFrom('root = Stack("stack", [Card([Markdown("[#812](https://example.com/pull/812)")])])')
  expect(view.getByRole("link", { name: "#812" }).closest<HTMLElement>("p")!.parentElement!.className.split(" ")).toContain("text-prose")
})
