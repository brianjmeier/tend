import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, type RenderResult } from "@testing-library/react"

import { TendApp } from "../app/App"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { PEEK_DWELL_MS } from "./rail-peek"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import { resetViewFailures } from "../stations/view-failures"
import { installExternalLinkPort } from "../platform/external-links"
import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"
import {
  createFakeTendClient,
  type TendBoardStation,
  type TendBoardSession,
  type TendClientState,
} from "../../../protocol/src/client"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  resetViewFailures()
  setScreenWidth(1440)
  installExternalLinkPort()
})

const session = (id: string, displayName: string): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

const station = (id: string, title: string, sessions: readonly TendBoardSession[] = []): TendBoardStation =>
  presentFixtureStation({
    id,
    title,
    updatedRevision: 0,
    draw: null,
    view: null,
    sessions,
    frame: null,
  })

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" },
  snapshot: {
    revision: 1,
    stations: [station("workers", "Workers", [session("w1", "Extract Sprint")])],
    machinePins: [],
  },
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

const mount = () => {
  leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
  const { view, advance } = renderOnClock(<TendApp client={createFakeTendClient(world())} />)
  return { view, rest: advance }
}

const peekedRail = (): RenderResult => {
  const { view, rest } = mount()
  fireEvent.keyDown(window, { key: "b", metaKey: true })
  expect(readBoardPreferences().railFolded).toBe(true)
  fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 2 })
  rest(PEEK_DWELL_MS - 1)
  expect(view.container.querySelector("[data-peek]")).toBeNull()
  rest(1)
  expect(view.container.querySelector("[data-peek]")).not.toBeNull()
  return view
}

describe("the rail's peek and the pointer that leaves", () => {
  test("hovering over a rail button leaves it usable without opening the peek", () => {
    const { view, rest } = mount()
    fireEvent.keyDown(window, { key: "b", metaKey: true })
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 42 })
    rest(PEEK_DWELL_MS + 50)
    expect(view.container.querySelector("[data-peek]")).toBeNull()
    const rail = view.container.querySelector("[data-rail]")!
    expect(rail.querySelector("button")).not.toBeNull()
  })

  test("a pointer out the window puts an open peek back at once", () => {
    const view = peekedRail()

    fireEvent.pointerLeave(document.documentElement)

    expect(view.container.querySelector("[data-peek]")).toBeNull()
    expect(view.container.querySelector("[data-rail]")).not.toBeNull()
  })

  test("a window that loses focus puts an open peek back at once", () => {
    const view = peekedRail()

    fireEvent.blur(window)

    expect(view.container.querySelector("[data-peek]")).toBeNull()
    expect(view.container.querySelector("[data-rail]")).not.toBeNull()
  })
})
