/**
 * The visual harness runs the app against the same stateful fake the
 * component tests use — including its publish, which takes the same trip
 * through JSON a production snapshot does. A fixture the harness mutates
 * afterwards must not reach back into what the app is already holding.
 */

import { describe, expect, test } from "bun:test"

import type { FakeTendClient, TendClientState, TendSettings } from "./client"
import { createVisualTendClient } from "./visual-client"

const someSettings: TendSettings = {
  appearance: "light",
  contextsDirectory: "/Users/sample/.config/tend/contexts",
  repositoryPath: "/Users/sample/dev",
}

/* `createVisualTendClient` is declared as the narrow port, so publishing —
   which the fake does offer — needs the fake's own type back. */
const visualClient = (initial: TendClientState) =>
  createVisualTendClient(initial) as FakeTendClient

describe("the visual client", () => {
  test("answers with the state the harness asked for", () => {
    const state: TendClientState = { status: "connecting" }

    expect(visualClient(state).getState()).toBe(state)
  })

  test("tells its subscribers when a new state is published", () => {
    const client = visualClient({ status: "connecting" })
    let notifications = 0
    const unsubscribe = client.subscribe(() => {
      notifications += 1
    })

    client.publish({
      status: "ready",
      settings: someSettings,
      snapshot: { revision: 2, contexts: [] },
    })
    expect(notifications).toBe(1)
    expect(client.getState().status).toBe("ready")

    unsubscribe()
    client.publish({ status: "connecting" })
    expect(notifications).toBe(1)
  })

  test("a published snapshot is a copy, unreachable from the fixture", () => {
    const client = visualClient({ status: "connecting" })
    const context = {
      id: "workers",
      title: "Workers",
      draw: null,
      view: null,
      sessions: [],
      frame: null,
    }
    const snapshot = { revision: 1, contexts: [context] }

    client.publish({ status: "ready", settings: someSettings, snapshot })

    context.title = "Rewritten after the fact"
    snapshot.contexts.push({ ...context, id: "smuggled" })

    const published = client.getState().snapshot
    expect(published).not.toBe(snapshot)
    expect(published?.contexts).toHaveLength(1)
    expect(published?.contexts[0]?.title).toBe("Workers")
    expect(Object.isFrozen(published)).toBe(true)
  })
})
