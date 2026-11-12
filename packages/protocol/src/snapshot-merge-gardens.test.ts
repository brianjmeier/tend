import { describe, expect, test } from "bun:test"

import type { WireSession, WireSnapshot, WireStation } from "./board-snapshot"
import type { GardenBoard } from "./garden-board"
import type { WireHomeGarden } from "./garden-home"
import { createSnapshotMerger, type SnapshotSource } from "./snapshot-merge"

const LOCKED: GardenBoard = { template: { id: "garden", regions: [] }, proposals: [] }

const session = (id: string, machine: string, board: GardenBoard): WireSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board,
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

const snapshot = (revision: number, stations: WireStation[], homeGarden: WireHomeGarden): WireSnapshot => ({ revision, homeGarden, stations })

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

describe("the merged snapshot's gardens", () => {
  test("a proposal on Home's board or a Tendy's alone publishes a new snapshot carrying it, and a remote's Home board is never shown", () => {
    const proposal = { id: "proposal-1", edit: { kind: "remove" as const, region: "tendies" }, by: { kind: "person" as const }, at: "2026-11-11T10:01:00.000Z" }
    const proposedHome: WireHomeGarden = { ...HOME, board: { ...HOME.board, proposals: [proposal] } }
    const local = sourceOf(snapshot(3, [station("leads", [session("lead", "local", LOCKED)])], HOME))
    const merger = createSnapshotMerger({ local: local.source })
    merger.machine(REMOTE, "devbox").beginStream("daemon", "stream").publish(snapshot(9, [], { board: proposedHome.board, tendy: { kind: "tendy", id: "far" } }))
    expect(merger.current().homeGarden).toEqual(HOME)
    const first = merger.current().revision
    local.publish(snapshot(4, [station("leads", [session("lead", "local", LOCKED)])], proposedHome))
    expect(merger.current().revision).toBeGreaterThan(first)
    expect(merger.current().homeGarden.board.proposals).toEqual([proposal])
    const second = merger.current().revision
    local.publish(snapshot(5, [station("leads", [session("lead", "local", { ...LOCKED, proposals: [proposal] })])], proposedHome))
    expect(merger.current().revision).toBeGreaterThan(second)
    expect(merger.current().stations[0]!.sessions[0]!.board.proposals).toEqual([proposal])
  })
})
