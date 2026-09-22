/**
 * The rail, peeking (⌘B), and the pointer that leaves: a hand out the
 * window's own edge fires no further moves, and a blur takes it clean
 * away — so either one puts an open column back at once, with the rail
 * still standing and the stage never shifting for the loss.
 */
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react"

import { TendApp } from "../app/App"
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

/** Fold to the rail and rest a pointer there until the column is out. */
const peekedRail = async (): Promise<RenderResult> => {
  leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
  const view = render(<TendApp client={createFakeTendClient(world())} />)

  fireEvent.keyDown(window, { key: "b", metaKey: true })
  expect(readBoardPreferences().railFolded).toBe(true)
  fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 2 })
  /* The dwell is 200 ms of real time; wait it out. */
  await waitFor(() => expect(view.container.querySelector("[data-peek]")).not.toBeNull())

  return view
}

describe("the rail's peek and the pointer that leaves", () => {
  test("hovering over a rail button leaves it usable without opening the peek", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.keyDown(window, { key: "b", metaKey: true })
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 42 })
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(view.container.querySelector("[data-peek]")).toBeNull()
    const rail = view.container.querySelector("[data-rail]")!
    expect(rail.querySelector("button")).not.toBeNull()
  })

  test("a pointer out the window puts an open peek back at once", async () => {
    const view = await peekedRail()

    fireEvent.pointerLeave(document.documentElement)

    expect(view.container.querySelector("[data-peek]")).toBeNull()
    expect(view.container.querySelector("[data-rail]")).not.toBeNull()
  })

  test("a window that loses focus puts an open peek back at once", async () => {
    const view = await peekedRail()

    fireEvent.blur(window)

    expect(view.container.querySelector("[data-peek]")).toBeNull()
    expect(view.container.querySelector("[data-rail]")).not.toBeNull()
  })
})
