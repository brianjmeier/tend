import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { TendApp } from "../app/App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, type TendClientState } from "../../../protocol/src/client"

afterEach(() => { cleanup(); window.localStorage.clear(); reloadBoardPreferences() })

const world = (bundle: string) => {
  const station = { id: "prs", title: "Pull requests", updatedRevision: 1, draw: null, sessions: [], frame: null, view: { href: "/v1/views/prs/report", fingerprint: "report" } }
  const state: TendClientState = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp/stations" }, snapshot: { revision: 1, stations: [station], machinePins: [] } }
  const filed: unknown[] = []
  const client = createFakeTendClient(state, {
    fetchViewBundle: async () => bundle,
    fileReport: async (input) => { filed.push(input); return { machine: "local", number: 13, title: "The fold is a heavy band", joined: 1 } },
  })
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: "prs", tree: { kind: "tile", tabs: ["prs"], active: "prs" } } }))
  reloadBoardPreferences()
  return { client, filed }
}

const PAGE = `
  const React = globalThis[Symbol.for("tend.view.react")];
  export default function View({stage}) {
    return React.createElement("button", {onClick: () => stage.reportProblem()}, "Report from the page");
  }
`

test("Cmd K reports a problem with Tend from the page the person is on, and says what Tend did with it", async () => {
  const { client, filed } = world(PAGE)
  const view = render(<TendApp client={client} />)
  await view.findByRole("button", { name: "Report from the page" })
  fireEvent.keyDown(window, { key: "k", metaKey: true })
  fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "report a problem" } })
  fireEvent.click(view.getByRole("option", { name: /Report a problem with Tend/ }))
  const dialog = view.getByRole("dialog", { name: "Report a problem with Tend" })
  expect(dialog.textContent).toContain("The page you are on: Pull requests")
  expect(dialog.textContent).toContain("Your last presses and what Tend answered")
  const report = view.getByRole("button", { name: "Report" }) as HTMLButtonElement
  expect(report.disabled).toBe(true)
  fireEvent.change(view.getByRole("textbox", { name: "What went wrong, in your words" }), { target: { value: "The fold is a heavy band" } })
  fireEvent.click(report)
  await waitFor(() => expect(view.queryByRole("dialog", { name: "Report a problem with Tend" })).toBeNull())
  expect(filed).toEqual([{ words: "The fold is a heavy band", page: "Pull requests" }])
  expect(await view.findByText("Reported, joining 1 other: The fold is a heavy band")).toBeDefined()
})

test("a station page opens the same report, and a refusal stays in the dialog with the words kept", async () => {
  const { client } = world(PAGE)
  const refusing = { ...client, fileReport: async () => { throw new Error("Reports are unavailable on this daemon.") } }
  const view = render(<TendApp client={refusing} />)
  fireEvent.click(await view.findByRole("button", { name: "Report from the page" }))
  fireEvent.change(view.getByRole("textbox", { name: "What went wrong, in your words" }), { target: { value: "Nothing moved" } })
  fireEvent.click(view.getByRole("button", { name: "Report" }))
  expect(await view.findByRole("alert")).toBeDefined()
  expect(view.getByRole("alert").textContent).toBe("Reports are unavailable on this daemon.")
  expect((view.getByRole("textbox", { name: "What went wrong, in your words" }) as HTMLTextAreaElement).value).toBe("Nothing moved")
  fireEvent.click(view.getByRole("button", { name: "Cancel" }))
  expect(view.queryByRole("dialog")).toBeNull()
})
