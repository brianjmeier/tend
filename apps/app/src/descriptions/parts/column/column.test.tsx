import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Column holds what is put in it under its name and how many it holds, and an empty one says so", () => {
  const view = drawnFrom('root = Stack("row", [Column("Doing", [Text("In a column")]), Column("Done", [])])')
  expect(within(view.getByRole("region", { name: "Doing 1" })).getByText("In a column")).toBeTruthy()
  expect(within(view.getByRole("region", { name: "Done 0" })).getByText("Nothing here.")).toBeTruthy()
})

test("a Column whose every child was refused says so like an empty one, and counts none", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Doing", [Title(3), Badge("Late", "red")])])')
  expect(within(view.getByRole("region", { name: "Doing 0" })).getByText("Nothing here.")).toBeTruthy()
})

test("a Column is edged in the line colour and fills nothing of its own, so it reads the same on the page and in a note's card, in both appearances", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Doing", [])])')
  const look = view.getByRole("region", { name: "Doing 0" }).className.split(" ")
  expect([look.includes("border-line"), look.filter((name) => name.startsWith("bg-"))]).toEqual([true, []])
})
