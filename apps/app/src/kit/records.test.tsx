import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"

import { Records } from "./records"

afterEach(cleanup)

test("records are a named list: the name with what stands beside it, then a row per record with its title, where it comes from and its own presses, or what opens in its place", () => {
  const view = render(
    <Records
      name="MCP servers"
      head={<button type="button">Add a server</button>}
      rows={[
        { key: "notes", title: "notes", from: "chosen here", ends: <button type="button">Remove</button>, open: null },
        { key: "mail", title: "mail", from: null, ends: null, open: <p>editing mail</p> },
      ]}
      empty="No server yet."
    />,
  )
  const list = view.getByRole("list", { name: "MCP servers" })
  const rows = within(list).getAllByRole("listitem")
  expect([view.getByText("MCP servers").textContent, view.getByRole("button", { name: "Add a server" }) !== null, rows.map((row) => row.textContent), view.queryByText("No server yet.")]).toEqual(["MCP servers", true, ["noteschosen hereRemove", "editing mail"], null])
})

test("with no record it says so under its name", () => {
  const view = render(<Records name="MCP servers" head={null} rows={[]} empty="No server yet." />)
  expect([view.getByText("No server yet.").textContent, view.queryAllByRole("listitem")]).toEqual(["No server yet.", []])
})
