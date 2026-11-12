import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { TendApp } from "../app/App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, type TendClientState } from "../../../protocol/src/client"
import { boardSession, boardSnapshot, boardStation } from "../../../protocol/test-support/board-snapshots"

afterEach(() => { cleanup(); window.localStorage.clear(); reloadBoardPreferences() })

const uplifter = boardSession("sess-up-1", { callsign: "keen-lark", displayName: "R-1 · New report from you", terminal: "t" })

test("a bare action pressed from Cmd K carries the page the person was on, and opens the session its answer names", async () => {
  const prs = boardStation("prs", { title: "Pull requests", updatedRevision: 1 })
  const upkeep = boardStation("upkeep", { title: "Upkeep", updatedRevision: 1, actions: [{ name: "report", title: "Report a problem", takesInput: false }] })
  const state: TendClientState = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp/stations" }, snapshot: boardSnapshot({ revision: 1, stations: [prs, upkeep], machinePins: [] }) }
  const pressed: unknown[] = []
  const client = createFakeTendClient(state, {
    pressAction: async (stationId, action, input, page) => { pressed.push({ stationId, action, input, page }); return { report: "R-1", open: { session: uplifter.id } } },
  })
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: "prs", tree: { kind: "tile", tabs: ["prs"], active: "prs" } } }))
  reloadBoardPreferences()
  const view = render(<TendApp client={client} />)
  await waitFor(() => expect(view.getAllByText("Pull requests").length).toBeGreaterThan(0))
  fireEvent.keyDown(window, { key: "k", metaKey: true })
  fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "report a problem" } })
  fireEvent.click(view.getByRole("option", { name: /Report a problem/ }))
  await waitFor(() => expect(pressed).toEqual([{ stationId: "upkeep", action: "report", input: {}, page: "Pull requests" }]))
  await act(async () => client.publish({ ...state, snapshot: boardSnapshot({ revision: 2, stations: [prs, { ...upkeep, sessions: [uplifter] }], machinePins: [] }) }))
  await waitFor(() => expect(view.getAllByText("R-1 · New report from you").length).toBeGreaterThan(1))
})
