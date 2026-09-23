/**
 * The rail, peeking (⌘B), and the pointer that leaves: a hand out the
 * window's own edge fires no further moves, and a blur takes it clean
 * away — so either one puts an open column back at once, with the rail
 * still standing and the stage never shifting for the loss.
 */
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, type RenderResult } from "@testing-library/react"

import { TendApp } from "../app/App"
import { TimersContext } from "../../../kit/src/clock"
import { manualClock } from "../../../kit/test-support/manual-timers"
import { PEEK_DWELL_MS } from "./rail-peek"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import { resetViewFailures } from "../contexts/view-failures"
import { installExternalLinkPort } from "../platform/external-links"
import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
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
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
})

const context = (id: string, title: string, sessions: readonly TendBoardSession[] = []): TendBoardStation =>
  presentFixtureContext({
    id,
    title,
    updatedRevision: 0,
    draw: null,
    view: null,
    pendingVersion: null,
    sessions,
    frame: null,
  })

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", contextsDirectory: "/Users/sample/.config/tend/contexts" },
  snapshot: {
    revision: 1,
    contexts: [context("workers", "Workers", [session("w1", "Extract Sprint")])],
    machinePins: [],
  },
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

/** The app on a clock the test steps (kit clock.ts): the peek's dwell
 *  and grace run on it. */
const mount = () => {
  const clock = manualClock()
  leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
  const view = render(
    <TimersContext.Provider value={clock.timers}>
      <TendApp client={createFakeTendClient(world())} />
    </TimersContext.Provider>,
  )
  return { view, rest: (ms: number) => act(() => clock.advance(ms)) }
}

/** Fold to the rail and rest a pointer there until the column is out. */
const peekedRail = (): RenderResult => {
  const { view, rest } = mount()
  fireEvent.keyDown(window, { key: "b", metaKey: true })
  expect(readBoardPreferences().railFolded).toBe(true)
  fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 2 })
  /* The column comes out once the pointer has dwelt, not before. */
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
