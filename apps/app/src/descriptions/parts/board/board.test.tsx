import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

const lines = (...said: readonly string[]): string => said.join("\n")

afterEach(cleanup)

test("a Card sits in a Column that sits in a Board", () => {
  const view = drawnFrom(lines('root = Stack("stack", [Board("Work", [doing, done])])', 'doing = Column("Doing", [Card([Title("Kit page")])])', 'done = Column("Done", [])'))
  const board = view.getByRole("region", { name: "Work" })
  const doing = within(board).getByRole("region", { name: "Doing" })
  expect(within(within(doing).getByRole("article")).getByRole("heading", { name: "Kit page" })).toBeTruthy()
  expect(within(board).getByRole("region", { name: "Done" })).toBeTruthy()
})

test("a Board given something other than a Column leaves it out and says so", () => {
  const view = drawnFrom('root = Stack("stack", [Board("Work", [Column("Doing", []), Card([Text("Loose")])])])')
  expect(problemsOf(view).join("\n")).toContain("Board holds only Column")
  expect(view.queryByText("Loose")).toBeNull()
  expect(within(view.getByRole("region", { name: "Work" })).getByRole("region", { name: "Doing" })).toBeTruthy()
})
