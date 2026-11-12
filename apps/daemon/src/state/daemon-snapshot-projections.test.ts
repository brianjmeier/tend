import { expect, test } from "bun:test"

import { createDaemonSnapshotProjections } from "./daemon-snapshot-projections"
import {
  emptyStateDocument,
  type StationRecord,
  type StateDocument,
  type WireStation,
} from "./state-document"

const station = (id: string): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const wireStation = (id: string): WireStation => {
  const { defaults: _stored, ...record } = station(id)
  return { ...record, childRoles: [], sessions: [], frame: null }
}

const projectionsFor = (machineId: string, ...stationIds: string[]) => {
  const document: StateDocument = {
    ...emptyStateDocument(),
    stations: stationIds.map(station),
  }
  return createDaemonSnapshotProjections({
    machineId,
    documents: {
      current: () => document,
      subscribe: () => () => {},
    },
  })
}

test("a Mac desktop sees remote stations without publishing them through the Mac phone endpoint", () => {
  const projections = projectionsFor("local", "on-the-mac")

  const devbox = projections.mergedSnapshots?.machine(
    "brian@dev.internal",
    "dev",
  )
  devbox?.registerStation("on-the-devbox", "on-the-devbox")
  devbox?.beginStream("daemon-dev", "stream-dev").publish({
    revision: 8,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [wireStation("on-the-devbox")],
  })

  expect(projections.desktop.current().stations.map(({ id }) => id)).toEqual([
    "on-the-mac",
    "on-the-devbox",
  ])
  expect(projections.phone.current().stations.map(({ id }) => id)).toEqual([
    "on-the-mac",
  ])

  expect(projections.phone.current().machinePins).toEqual([
    { stationId: "on-the-mac", machineId: "local", isThisMachine: true, pinned: "local", declared: null },
  ])
  projections.mergedSnapshots?.declareMachines(new Map([["on-the-mac", "local"]]))
  expect(projections.phone.current().machinePins?.[0]?.declared).toBe("local")
  projections.mergedSnapshots?.stop()
})

test("HOME's phone snapshot names each peer it is updating, then settling while its stations build, and forgets it once none builds", () => {
  const projections = projectionsFor("local", "on-the-mac")
  const devbox = projections.mergedSnapshots!.machine("brian@dev.internal", "dev-brian")
  devbox.registerStation("on-the-devbox", "on-the-devbox")
  const stream = devbox.beginStream("daemon-dev", "stream-dev")
  stream.publish({ revision: 8, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [wireStation("on-the-devbox")] })
  expect(projections.phone.current().machineUpdates).toBeUndefined()
  devbox.setState({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  expect(projections.phone.current().machineUpdates).toEqual([
    { machineId: "brian@dev.internal", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "updating" },
  ])
  expect(projections.phone.current().stations.map(({ id }) => id)).toEqual(["on-the-mac"])
  const building = { kind: "building", detail: "Building this station; it goes live when its build finishes." } as const
  stream.publish({ revision: 9, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...wireStation("on-the-devbox"), frame: building }] })
  devbox.setState({ kind: "settling", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
  expect(projections.phone.current().machineUpdates).toEqual([
    { machineId: "brian@dev.internal", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "settling" },
  ])
  stream.publish({ revision: 10, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [wireStation("on-the-devbox")] })
  expect(projections.phone.current().machineUpdates).toBeUndefined()
  projections.mergedSnapshots!.stop()
})

test("HOME's phone hears a peer with no stations begin its update and end it the moment it answers", () => {
  const projections = projectionsFor("local", "on-the-mac")
  const heard: Array<readonly unknown[] | undefined> = []
  const unsubscribe = projections.phone.subscribe((snapshot) => { heard.push(snapshot.machineUpdates) })
  const devbox = projections.mergedSnapshots!.machine("brian@dev.internal", "dev-brian")
  devbox.setState({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  expect(projections.phone.current().machineUpdates).toEqual([
    { machineId: "brian@dev.internal", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "updating" },
  ])
  devbox.setState({ kind: "settling", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
  expect(projections.phone.current().machineUpdates).toBeUndefined()
  expect(heard.at(-1)).toBeUndefined()
  expect(heard.filter((updates) => updates !== undefined)).toHaveLength(1)
  unsubscribe()
  projections.mergedSnapshots!.stop()
})

test("a devbox publishes its owned stations through its own phone endpoint", () => {
  const projections = projectionsFor("brian@dev.internal", "on-the-devbox")

  expect(projections.desktop.current().stations.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
  expect(projections.phone.current().stations.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
})

test("a hosting daemon's phone pins name its machine without adding pins to the inter-daemon stream", () => {
  const projections = projectionsFor("brian@dev.internal", "owned")

  expect(projections.phone.current().machinePins).toEqual([
    { stationId: "owned", machineId: "brian@dev.internal", isThisMachine: true, pinned: "brian@dev.internal", declared: null },
  ])
  expect(projections.desktop.current().machinePins).toBeUndefined()
})

test("phone pin updates preserve local views and omit an ambiguous owner", () => {
  const projections = projectionsFor("local", "shared")
  const updates: unknown[] = []
  const unsubscribe = projections.phone.subscribe((snapshot) =>
    updates.push(snapshot.machinePins),
  )

  projections.mergedSnapshots!.declareMachines(new Map([["shared", "local"]]))
  expect(updates.at(-1)).toEqual([
    { stationId: "shared", machineId: "local", isThisMachine: true, pinned: "local", declared: "local" },
  ])

  const remote = projections.mergedSnapshots!.machine("brian@dev.internal", "dev")
  remote.registerStation("shared", "shared")
  expect(projections.phone.current().machinePins).toEqual([])
  expect(
    projections.phone.current().stations.map((item) => ({ id: item.id, view: item.view })),
  ).toEqual([{ id: "shared", view: null }])

  unsubscribe()
  projections.mergedSnapshots!.stop()
})

test("the first phone snapshot identifies local ownership before discovery publishes declarations", () => {
  const projections = projectionsFor("local", "owned")

  expect(projections.phone.current().machinePins).toEqual([
    { stationId: "owned", machineId: "local", isThisMachine: true, pinned: "local", declared: null },
  ])
  projections.mergedSnapshots!.stop()
})

test("HOME's page snapshot carries each machine out of reach, and drops it once it is back", () => {
  const projections = projectionsFor("local", "on-the-mac")
  const devbox = projections.mergedSnapshots!.machine("brian@dev.internal", "dev-brian")
  expect(projections.phone.current().machinesOutOfReach).toBeUndefined()
  const standing = { since: "2026-11-13T21:56:00.000Z", cause: "the connection dropped", alerting: true }
  devbox.setOutOfReach(standing)
  expect(projections.phone.current().machinesOutOfReach).toEqual([{ machineId: "brian@dev.internal", label: "dev-brian", ...standing }])
  devbox.setOutOfReach(null)
  expect(projections.phone.current().machinesOutOfReach).toBeUndefined()
  projections.mergedSnapshots!.stop()
})
