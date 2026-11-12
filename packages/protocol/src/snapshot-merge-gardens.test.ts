import { describe, expect, test } from "bun:test"

import type { WireSession, WireSnapshot, WireStation } from "./board-snapshot"
import type { WireGarden, WireHomeGarden } from "./garden-tree"
import { createSnapshotMerger, type SnapshotSource } from "./snapshot-merge"

const garden = (id: string, machine: string): WireGarden => ({
  id,
  name: id,
  parent: { kind: "home" },
  machine,
  board: { template: { id: "garden", regions: [] }, proposals: [] },
  roles: [],
})

const session = (id: string, machine: string, parentId?: string): WireSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board: { template: { id: "garden", regions: [] }, proposals: [] },
  ...(parentId === undefined ? {} : { parentId }),
})

const station = (id: string, sessions: WireSession[]): WireStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  childRoles: [],
  view: null,
  sessions,
  frame: null,
})

const HOME: WireHomeGarden = { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" } }

const snapshot = (revision: number, stations: WireStation[], gardens: WireGarden[], homeGarden: WireHomeGarden = HOME): WireSnapshot =>
  ({ revision, homeGarden, gardens, stations })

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

const treeOf = (merged: WireSnapshot) => merged.gardens.map(({ id, parent, machine }) => [id, parent.kind === "home" ? "home" : parent.id, machine])

describe("the merged snapshot's gardens", () => {
  test("a remote Tendy nests under the Tendy that started it on the reading machine, and its own child under it", () => {
    const local = sourceOf(snapshot(3, [station("leads", [session("lead", "local")])], [garden("lead", "local")]))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(snapshot(9, [station("workers", [session("far", REMOTE, "lead"), session("farther", REMOTE, "far")])], [garden("far", REMOTE), garden("farther", REMOTE)]))
    expect(treeOf(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE], ["farther", "far", REMOTE]])
  })

  test("a Tendy whose parent no machine shows is in Home", () => {
    const local = sourceOf(snapshot(3, [], []))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(snapshot(9, [station("workers", [session("stray", REMOTE, "unreachable")])], [garden("stray", REMOTE)]))
    expect(treeOf(merger.current())).toEqual([["stray", "home", REMOTE]])
  })

  test("a parent that arrives later takes its child in, and the merged snapshot is published again", () => {
    const local = sourceOf(snapshot(3, [], []))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE, "devbox")
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(snapshot(9, [station("workers", [session("far", REMOTE, "lead")])], [garden("far", REMOTE)]))
    const before = merger.current()
    local.publish(snapshot(4, [station("leads", [session("lead", "local")])], [garden("lead", "local")]))
    expect(merger.current().revision).toBeGreaterThan(before.revision)
    expect(treeOf(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE]])
  })

  test("a proposal on Home's board or a Tendy's alone publishes a new snapshot carrying it, and a remote's Home board is never shown", () => {
    const proposal = { id: "proposal-1", edit: { kind: "remove" as const, region: "tendies" }, by: { kind: "person" as const }, at: "2026-11-11T10:01:00.000Z" }
    const proposedHome: WireHomeGarden = { ...HOME, board: { ...HOME.board, proposals: [proposal] } }
    const stations = [station("leads", [session("lead", "local")])]
    const local = sourceOf(snapshot(3, stations, [garden("lead", "local")]))
    const merger = createSnapshotMerger({ local: local.source })
    merger.machine(REMOTE, "devbox").beginStream("daemon", "stream").publish(snapshot(9, [], [], { board: proposedHome.board, tendy: { kind: "tendy", id: "far" } }))
    expect(merger.current().homeGarden).toEqual(HOME)
    const first = merger.current().revision
    local.publish(snapshot(4, stations, [garden("lead", "local")], proposedHome))
    expect(merger.current().revision).toBeGreaterThan(first)
    expect(merger.current().homeGarden.board.proposals).toEqual([proposal])
    const second = merger.current().revision
    local.publish(snapshot(5, stations, [{ ...garden("lead", "local"), board: { template: { id: "garden", regions: [] }, proposals: [proposal] } }], proposedHome))
    expect(merger.current().revision).toBeGreaterThan(second)
    expect(merger.current().gardens[0]!.board.proposals).toEqual([proposal])
  })
})
