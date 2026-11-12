import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { TendApp } from "../app/App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, type TendClientState } from "../../../protocol/src/client"
import { boardSnapshot, boardStation } from "../../../protocol/test-support/board-snapshots"

afterEach(() => { cleanup(); window.localStorage.clear(); reloadBoardPreferences() })

test("a view opens an arbitrary mode, old disposal cannot close a newer opening, and Cmd K stays global", async () => {
  const station = boardStation("documents", { title: "Documents", updatedRevision: 1, view: { href: "/v1/views/documents/command-center", fingerprint: "command-center" } })
  const state: TendClientState = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp/stations" }, snapshot: boardSnapshot({ revision: 1, stations: [station], machinePins: [] }) }
  const client = createFakeTendClient(state, { fetchViewBundle: async () => `
    const React = globalThis[Symbol.for("tend.view.react")];
    export default function View({stage}) {
      const first = React.useRef(() => {});
      const latest = React.useRef(() => {});
      React.useEffect(() => () => latest.current(), []);
      const mode = title => ({title, search: query => [{label: "Documents", rows: [{id:"result", title:query || "Ready", onSelect: () => undefined}]}]});
      return React.createElement("div", null,
        React.createElement("button", {onClick: () => { first.current = stage.openCommandCenter(mode("Document tools")); latest.current = first.current; }}, "Open tools"),
        React.createElement("button", {onClick: () => { latest.current = stage.openCommandCenter(mode("Other tools")); first.current(); }}, "Replace tools"));
    }
  ` })
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: "documents", tree: { kind: "tile", tabs: ["documents"], active: "documents" } } }))
  reloadBoardPreferences()
  const view = render(<TendApp client={client} />)
  const open = await view.findByRole("button", { name: "Open tools" })
  fireEvent.click(open)
  expect(view.getByRole("combobox", { name: "Document tools" })).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Replace tools" }))
  const scoped = view.getByRole("combobox", { name: "Other tools" })
  fireEvent.input(scoped, { target: { value: "custom query" } })
  expect(view.getByRole("option", { name: "custom query" })).toBeDefined()
  fireEvent.keyDown(scoped, { key: "Escape" })
  fireEvent.keyDown(window, { key: "k", metaKey: true })
  expect(view.getByRole("combobox", { name: "Jump to" })).toBeDefined()
  fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Escape" })
  fireEvent.click(open)
  await act(async () => client.publish({ ...state, snapshot: boardSnapshot({ revision: 2, stations: [], machinePins: [] }) }))
  await waitFor(() => expect(view.queryByRole("combobox", { name: "Document tools" })).toBeNull())
})

test("Cmd K uses the focused page's registered command mode and returns to global after it leaves", async () => {
  const station = boardStation("day", { title: "Day", updatedRevision: 1, view: { href: "/v1/views/day/command-center", fingerprint: "command-center" } })
  const state: TendClientState = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp/stations" }, snapshot: boardSnapshot({ revision: 1, stations: [station], machinePins: [] }) }
  const client = createFakeTendClient(state, { fetchViewBundle: async () => `
    const React = globalThis[Symbol.for("tend.view.react")];
    export default function View({stage}) {
      React.useEffect(() => stage.registerCommandCenter(() => ({title: "Day commands", search: () => [{label: "Needs you", rows: [{id: "review", title: "Review Workers", onSelect: () => undefined}]}]})), [stage.registerCommandCenter]);
      return React.createElement("div", null, "Day page");
    }
  ` })
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: "day", tree: { kind: "tile", tabs: ["day"], active: "day" } } }))
  reloadBoardPreferences()
  const view = render(<TendApp client={client} />)
  await view.findByText("Day page")
  await waitFor(() => {
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    if (view.queryByRole("combobox", { name: "Day commands" }) !== null) return
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Escape" })
    throw new Error("The page has not registered its command mode yet.")
  })
  fireEvent.keyDown(view.getByRole("combobox", { name: "Day commands" }), { key: "Escape" })
  await act(async () => client.publish({ ...state, snapshot: boardSnapshot({ revision: 2, stations: [], machinePins: [] }) }))
  fireEvent.keyDown(window, { key: "k", metaKey: true })
  expect(view.getByRole("combobox", { name: "Jump to" })).toBeDefined()
})
