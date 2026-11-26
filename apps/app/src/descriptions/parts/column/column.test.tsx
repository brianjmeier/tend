import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Column holds what is put in it under its name, and an empty one says so", () => {
  const view = drawnFrom('root = Stack("row", [Column("Doing", [Text("In a column")]), Column("Done", [])])')
  expect(within(view.getByRole("region", { name: "Doing" })).getByText("In a column")).toBeTruthy()
  expect(within(view.getByRole("region", { name: "Done" })).getByText("Nothing here.")).toBeTruthy()
})

test("a Column whose every child was refused says so like an empty one", () => {
  const view = drawnFrom('root = Stack("stack", [Column("Doing", [Title(3), Press("Site", "external", @OpenUrl("https://example.com"))])])')
  expect(within(view.getByRole("region", { name: "Doing" })).getByText("Nothing here.")).toBeTruthy()
})
