import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

const PANES = 'root = Tabs("Settings", [Tab("Appearance", [Text("How the app looks.")]), Tab("Keyboard", [Text("Which keys do what.")])])'

test("Tabs show the first pane, and choosing a tab shows its pane instead", () => {
  const view = drawnFrom(PANES)
  const list = view.getByRole("tablist", { name: "Settings" })
  expect(within(list).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Appearance", "Keyboard"])
  expect(view.getByText("How the app looks.")).toBeTruthy()
  expect(view.queryByText("Which keys do what.")).toBeNull()
  fireEvent.click(view.getByRole("tab", { name: "Keyboard" }))
  expect(view.getByRole("tab", { name: "Keyboard" }).getAttribute("aria-selected")).toBe("true")
  expect(view.getByRole("tabpanel").textContent).toBe("Which keys do what.")
})

test("Tabs whose every Tab was refused say there is nothing here", () => {
  const view = drawnFrom('root = Tabs("Settings", [Tab("", [Text("Under no name")])])')
  expect(view.queryAllByRole("tab")).toEqual([])
  expect(view.getByText("Nothing here.")).toBeTruthy()
})
