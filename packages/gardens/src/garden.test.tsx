import { describe, expect, test } from "bun:test"

import type { WireSnapshot } from "../../protocol/src/board-snapshot"
import type { TendBoardSnapshot } from "../../protocol/src/client"
import { lockedBoard } from "../../protocol/src/garden-board"
import { createSnapshotMerger, type SnapshotSource } from "../../protocol/src/snapshot-merge"
import { STARTER_BOARDS } from "../../protocol/src/garden-starter-boards"
import { SAMPLE_BOARDS } from "../../protocol/test-support/garden-boards"
import { role, snapshotOf, tendy, type Planted, type Role } from "../test-support/world"
import { gardenOf } from "./index"

const GARDEN = lockedBoard(SAMPLE_BOARDS.garden)
const HOME_BOARD = lockedBoard(SAMPLE_BOARDS.home)

const LEADS = role("leads", "Leads", { childRoles: ["workers"], agent: null, frame: null })
const WORKERS = role("workers", "Workers", { childRoles: [], agent: "pi", frame: null })

const REMOTE = { machineId: "brian@dev.internal", label: "dev-brian" } as const

const started = (id: string, parent: string | null, machine: string): Planted =>
  tendy(id, { name: id, role: "workers", parent, conversation: null, board: GARDEN, machine, minutes: 5 })

const near = (id: string, parent: string | null): Planted => started(id, parent, "local")

const machineSnapshot = (revision: number, roles: readonly Role[], tendies: readonly Planted[]): WireSnapshot =>
  snapshotOf({ revision, roles, tendies, home: HOME_BOARD, homeTendy: { kind: "none" }, pins: [] })

const grownIn = (snapshot: TendBoardSnapshot) => gardenOf(snapshot).tendies

const treeOf = (tendies: readonly Planted[]) => grownIn(machineSnapshot(1, [WORKERS], tendies)).map(({ session, parent }) => [session.id, parent])

describe("the tree of Tendies", () => {
  test("each Tendy grows under the Tendy that started it, parents before children, whatever order they arrive in", () => {
    expect(treeOf([near("child", "lead"), near("grandchild", "child"), near("lead", null)]))
      .toEqual([["lead", "home"], ["child", "lead"], ["grandchild", "child"]])
  })

  test("a Tendy whose parent is not in the tree is in Home, and so are Tendies caught in a loop", () => {
    expect(treeOf([near("stray", "unreachable"), near("a", "b"), near("b", "a"), near("self", "self")]))
      .toEqual([["stray", "home"], ["self", "home"], ["a", "home"], ["b", "a"]])
  })

  test("an unlisted Tendy is in no tree, and a Tendy it started is in Home", () => {
    const hidden = near("hidden", null)
    expect(treeOf([{ ...hidden, session: { ...hidden.session, unlisted: true } }, near("seen", "hidden")])).toEqual([["seen", "home"]])
  })

  test("a Tendy carries its own board, its machine, and the roles its station lets it start", () => {
    const drawn = lockedBoard(STARTER_BOARDS.blank)
    const [lead, far] = grownIn(
      machineSnapshot(1, [LEADS, WORKERS], [
        tendy("lead", { name: "lead", role: "leads", parent: null, conversation: null, board: drawn, machine: "local", minutes: 5 }),
        started("far", "lead", REMOTE.machineId),
      ]),
    )
    expect([lead, far].map((grown) => [grown!.session.id, grown!.session.displayName, grown!.parent, grown!.session.machine, grown!.session.board, grown!.station.childRoles, grown!.station.id])).toEqual([
      ["lead", "lead", "home", "local", drawn, ["workers"], "leads"],
      ["far", "far", "lead", REMOTE.machineId, GARDEN, [], "workers"],
    ])
  })
})

const publishing = (initial: WireSnapshot) => {
  let current = initial
  const subscribers = new Set<(snapshot: WireSnapshot) => void>()
  const source: SnapshotSource = {
    current: () => current,
    subscribe: (subscriber) => {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
  }
  const publish = (next: WireSnapshot): void => {
    current = next
    for (const subscriber of subscribers) subscriber(next)
  }
  return { source, publish }
}

const remoteTendy = (id: string, parent: string): Planted => started(id, parent, REMOTE.machineId)

const LEADS_ALONE = role("leads", "Leads", { childRoles: [], agent: null, frame: null })

const mergedTree = (merged: WireSnapshot) => grownIn(merged).map(({ session, parent }) => [session.id, parent, session.machine])

describe("the merged snapshot's tree of Tendies", () => {
  test("a remote Tendy nests under the Tendy that started it on the reading machine, and its own child under it", () => {
    const local = publishing(machineSnapshot(3, [LEADS_ALONE], [{ ...near("lead", null), role: "leads" }]))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("far", "lead"), remoteTendy("farther", "far")]))
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId], ["farther", "far", REMOTE.machineId]])
  })

  test("a Tendy whose parent no machine shows is in Home", () => {
    const merger = createSnapshotMerger({ local: publishing(machineSnapshot(3, [], [])).source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("stray", "unreachable")]))
    expect(mergedTree(merger.current())).toEqual([["stray", "home", REMOTE.machineId]])
  })

  test("a parent that arrives later takes its child in, and the merged snapshot is published again", () => {
    const local = publishing(machineSnapshot(3, [], []))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("far", "lead")]))
    const before = merger.current()
    local.publish(machineSnapshot(4, [LEADS_ALONE], [{ ...near("lead", null), role: "leads" }]))
    expect(merger.current().revision).toBeGreaterThan(before.revision)
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId]])
  })

  test("this machine's Tendies grow first, then each other machine's, whatever order the stations arrive in", () => {
    const reviewers = role("reviewers", "Reviewers", { childRoles: [], agent: null, frame: null })
    const tree = grownIn(machineSnapshot(1, [WORKERS, reviewers], [remoteTendy("far", "gone"), near("near", null), { ...started("other", null, "brian@another"), role: "reviewers" }])).map(({ session }) => session.id)
    expect(tree).toEqual(["near", "other", "far"])
  })
})
