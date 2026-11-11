import { describe, expect, test } from "bun:test"

import type { WireSession, WireSnapshot, WireStation } from "./board-snapshot"
import { HOME_GARDEN_ID, type WireGarden } from "./garden-tree"
import { createSnapshotMerger, type SnapshotSource } from "./snapshot-merge"

const garden = (id: string, name: string): WireGarden => ({
  id,
  name,
  parent: { kind: "home" },
  machine: "local",
  createdAt: "2026-11-11T10:00:00.000Z",
  board: { template: { id: "garden", regions: [] }, proposals: [] },
  roles: [],
})

const session = (id: string, machine: string, gardenId: string): WireSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  gardenId,
})

const station = (id: string, sessions: WireSession[]): WireStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})

const sourceOf = (initial: WireSnapshot) => {
  let current = initial
  const subscribers = new Set<(snapshot: WireSnapshot) => void>()
  const source: SnapshotSource = {
    current: () => current,
    subscribe: (subscriber) => {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
  }
  return {
    source,
    publish(snapshot: WireSnapshot) {
      current = snapshot
      for (const subscriber of subscribers) subscriber(snapshot)
    },
  }
}

const REMOTE = "brian@devbox"

const gardenOf = (snapshot: WireSnapshot, sessionId: string): string | undefined =>
  snapshot.stations.flatMap((each) => each.sessions).find((each) => each.id === sessionId)?.gardenId

describe("the merged snapshot's gardens", () => {
  test("are the reading daemon's tree; a machine's own tree is not merged in", () => {
    const local = sourceOf({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-a", "Reviews")], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    merger.machine(REMOTE, "devbox").beginStream("daemon", "stream").publish({ revision: 9, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-remote", "Theirs")], stations: [] })
    expect(merger.current().gardens).toEqual([garden("garden-a", "Reviews")])
  })

  test("a session running on a machine shows in the garden it names", () => {
    const local = sourceOf({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-a", "Reviews")], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish({ revision: 9, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [station("workers", [session("sess-remote", REMOTE, "garden-a")])] })
    expect(gardenOf(merger.current(), "sess-remote")).toBe("garden-a")
  })

  test("a session in a garden the reading daemon does not hold shows in Home", () => {
    const local = sourceOf({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish({ revision: 9, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [station("workers", [session("sess-remote", REMOTE, "garden-gone")])] })
    expect(gardenOf(merger.current(), "sess-remote")).toBe(HOME_GARDEN_ID)
  })

  test("a garden planted on the reading daemon is published, and a session waiting for it moves into it", () => {
    const local = sourceOf({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish({ revision: 9, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [station("workers", [session("sess-remote", REMOTE, "garden-a")])] })
    const before = merger.current()
    local.publish({ revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-a", "Reviews")], stations: [] })
    const after = merger.current()
    expect(after.revision).toBeGreaterThan(before.revision)
    expect(after.gardens).toEqual([garden("garden-a", "Reviews")])
    expect(gardenOf(after, "sess-remote")).toBe("garden-a")
  })

  test("renaming a garden alone publishes a new snapshot", () => {
    const local = sourceOf({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-a", "Reviews")], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    const before = merger.current()
    local.publish({ revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [garden("garden-a", "Hard reviews")], stations: [] })
    expect(merger.current().revision).toBeGreaterThan(before.revision)
    expect(merger.current().gardens.map((each) => each.name)).toEqual(["Hard reviews"])
  })

  test("a proposal on Home's board or a garden's alone publishes a new snapshot carrying it, and a remote's Home board is never shown", () => {
    const bare = { board: { template: { id: "home", regions: [] }, proposals: [] } }
    const proposal = { id: "proposal-1", edit: { kind: "remove" as const, region: "tendies" }, by: { kind: "person" as const }, at: "2026-11-11T10:01:00.000Z" }
    const local = sourceOf({ revision: 3, homeGarden: bare, gardens: [garden("garden-a", "Reviews")], stations: [] })
    const merger = createSnapshotMerger({ local: local.source })
    merger.machine(REMOTE, "devbox").beginStream("daemon", "stream").publish({ revision: 9, homeGarden: { board: { ...bare.board, proposals: [proposal] } }, gardens: [], stations: [] })
    expect(merger.current().homeGarden).toEqual(bare)
    const first = merger.current().revision
    local.publish({ revision: 4, homeGarden: { board: { ...bare.board, proposals: [proposal] } }, gardens: [garden("garden-a", "Reviews")], stations: [] })
    expect(merger.current().revision).toBeGreaterThan(first)
    expect(merger.current().homeGarden.board.proposals).toEqual([proposal])
    const second = merger.current().revision
    const proposed = { ...garden("garden-a", "Reviews"), board: { template: { id: "garden", regions: [] }, proposals: [proposal] } }
    local.publish({ revision: 5, homeGarden: { board: { ...bare.board, proposals: [proposal] } }, gardens: [proposed], stations: [] })
    expect(merger.current().revision).toBeGreaterThan(second)
    expect(merger.current().gardens[0]!.board.proposals).toEqual([proposal])
  })
})
