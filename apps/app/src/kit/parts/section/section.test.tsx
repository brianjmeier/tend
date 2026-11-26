import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Section holds what is put in it under its name", () => {
  const view = drawnFrom('root = Section("More", "row", [Text("In a section")])')
  expect(within(view.getByRole("region", { name: "More" })).getByText("In a section")).toBeTruthy()
})
