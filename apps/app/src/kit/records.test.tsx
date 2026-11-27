import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"

import { RecordLine, RecordOpen, Records } from "./records"

afterEach(cleanup)

test("records are a named list: the name with what stands beside it, then a row per record with its title, where it comes from, its own presses and the lines under it, or what opens in its place", () => {
  const view = render(
    <Records
      name="MCP servers"
      mark={null}
      head={<button type="button">Add a server</button>}
      rows={[
        <RecordLine busy={false} key="notes" marks={{ "data-server": "notes" }} title="notes" from="Set here" ends={<button type="button">Remove</button>} under={<p>https://notes.example</p>} />,
        <RecordOpen key="mail" marks={{ "data-server": "mail" }}>
          <p>editing mail</p>
        </RecordOpen>,
      ]}
      empty="No server yet."
    />,
  )
  const list = view.getByRole("list", { name: "MCP servers" })
  const rows = within(list).getAllByRole("listitem")
  expect([view.getByText("MCP servers").textContent, view.getByRole("button", { name: "Add a server" }) !== null, rows.map((row) => [row.getAttribute("data-server"), row.textContent]), view.queryByText("No server yet.")]).toEqual([
    "MCP servers",
    true,
    [
      ["notes", "notesSet hereRemovehttps://notes.example"],
      ["mail", "editing mail"],
    ],
    null,
  ])
})

test("with no record it says so under its name", () => {
  const view = render(<Records name="MCP servers" mark={null} head={null} rows={[]} empty="No server yet." />)
  expect([view.getByText("No server yet.").textContent, view.queryAllByRole("listitem")]).toEqual(["No server yet.", []])
})
