/**
 * The visual harness runs the app against the same stateful fake the
 * component tests use — including its publish, which takes the same trip
 * through JSON a production snapshot does. A fixture the harness mutates
 * afterwards must not reach back into what the app is already holding.
 */

import { describe, expect, test } from "bun:test"

import type { TendClientState, TendSettings } from "../../../packages/protocol/src/client"
import { createVisualTendClient } from "./visual-client"

const someSettings: TendSettings = {
  appearance: "light",
  stationsDirectory: "/Users/sample/.config/tend/stations",
}

describe("the visual client", () => {
  test("answers with the state the harness asked for", () => {
    const state: TendClientState = { status: "connecting" }

    expect(createVisualTendClient(state).getState()).toBe(state)
  })

  test("tells its subscribers when a new state is published", () => {
    const client = createVisualTendClient({ status: "connecting" })
    let notifications = 0
    const unsubscribe = client.subscribe(() => {
      notifications += 1
    })

    client.publish({
      status: "ready",
      settings: someSettings,
      snapshot: { revision: 2, stations: [] },
    })
    expect(notifications).toBe(1)
    expect(client.getState().status).toBe("ready")

    unsubscribe()
    client.publish({ status: "connecting" })
    expect(notifications).toBe(1)
  })

  test("a published snapshot is a copy, unreachable from the fixture", () => {
    const client = createVisualTendClient({ status: "connecting" })
    const station = {
      id: "workers",
      title: "Workers",
      updatedRevision: 1,
      draw: null,
      view: null,
      pendingVersion: null,
      sessions: [],
      frame: null,
    }
    const snapshot = { revision: 1, stations: [station] }

    client.publish({ status: "ready", settings: someSettings, snapshot })

    station.title = "Rewritten after the fact"
    snapshot.stations.push({ ...station, id: "smuggled" })

    const published = client.getState().snapshot
    expect(published).not.toBe(snapshot)
    expect(published?.stations).toHaveLength(1)
    expect(published?.stations[0]?.title).toBe("Workers")
    expect(Object.isFrozen(published)).toBe(true)
  })
})
