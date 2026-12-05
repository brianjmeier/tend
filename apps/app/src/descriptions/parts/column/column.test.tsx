import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Column holds what is put in it under its name and how many it holds, and an empty one says so", () => {
  const view = drawnFrom('root = Stack("row", [Column("Doing", [Text("In a column")], "plain"), Column("Done", [], "plain")])')
  expect(within(view.getByRole("region", { name: "Doing 1" })).getByText("In a column")).toBeTruthy()
  expect(within(view.getByRole("region", { name: "Done 0" })).getByText("Nothing here.")).toBeTruthy()
})

test("a Column whose every child was refused says so like an empty one, and counts none", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Doing", [Title(3), Badge("Late", "red")], "plain")])')
  expect(within(view.getByRole("region", { name: "Doing 0" })).getByText("Nothing here.")).toBeTruthy()
})

test("a Column is edged in the line colour and fills nothing of its own, so it reads the same on the page and in a note's card, in both appearances", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Doing", [], "plain")])')
  const look = view.getByRole("region", { name: "Doing 0" }).className.split(" ")
  expect([look.includes("border-line"), look.filter((name) => name.startsWith("bg-"))]).toEqual([true, []])
})

test("a Column whose tone is waits is marked as waiting on the person and edged in the waits colour, framed like a plain one so its cards line up beside it", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Waits on you", [], "waits"), Column("Landed", [], "plain")])')
  const waits = view.getByRole("region", { name: "Waits on you 0" })
  const plain = view.getByRole("region", { name: "Landed 0" })
  const look = (one: HTMLElement) => one.className.split(" ").filter((name) => name !== "border-waits" && name !== "border-line")
  expect([waits.hasAttribute("data-waits"), plain.hasAttribute("data-waits"), waits.className.split(" ").includes("border-waits"), look(waits)]).toEqual([true, false, true, look(plain)])
})
