import { expect, test } from "bun:test"

import { createInstallationView, installationProcedureTarget, collectInstallationArchiveClaims, createInstallationArchiveCache, installationSessionOwner } from "./installation-view"
import type {
  WireStation,
  WireSession,
  WireSnapshot,
} from "./board-snapshot"
import type { SnapshotSource } from "./snapshot-merge"

const session = (id: string, machine: string): WireSession => ({   id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board: { template: { id: "garden", regions: [] }, proposals: [] },
})

const station = (
  id: string,
  sessions: readonly WireSession[],
): WireStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  childRoles: [],
  view: null,
  sessions: [...sessions],
  frame: null,
})

const fixedSource = (snapshot: WireSnapshot): SnapshotSource => ({
  current: () => snapshot,
  subscribe: () => () => {},
})

test("the installation view resolves one owning machine and refuses ambiguous ownership", () => {
  const view = createInstallationView({
    local: fixedSource({
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
      stations: [
        station("local", [session("local-session", "local")]),
        station("shared", [session("shared-session", "local")]),
      ],
    }),
  })
  const devbox = view.machine("brian@dev.internal", "dev")
  devbox.registerStation("remote", "remote")
  devbox.registerStation("shared", "shared")
  devbox.beginStream("daemon-dev", "stream-dev").publish({
    revision: 9,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      station("remote", [
        session("remote-session", "brian@dev.internal"),
      ]),
      station("shared", [
        session("shared-session", "brian@dev.internal"),
      ]),
    ],
  })

  expect(view.stationOwner("local")).toEqual({
    kind: "machine",
    machineId: "local",
  })
  expect(view.stationOwner("remote")).toEqual({
    kind: "machine",
    machineId: "brian@dev.internal",
  })
  expect(view.stationOwner("missing")).toEqual({ kind: "unknown" })
  expect(view.stationOwner("shared")).toEqual({ kind: "ambiguous" })

  expect(view.sessionOwner("local-session")).toEqual({
    kind: "machine",
    machineId: "local",
  })
  expect(view.sessionOwner("remote-session")).toEqual({
    kind: "machine",
    machineId: "brian@dev.internal",
  })
  expect(view.sessionOwner("missing-session")).toEqual({ kind: "unknown" })
  expect(view.sessionOwner("shared-session")).toEqual({ kind: "ambiguous" })

  view.stop()
})

test("one unavailable machine does not hide or degrade another machine", () => {
  const view = createInstallationView({
    local: fixedSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }),
  })
  const one = view.machine("brian@one.internal", "one")
  const two = view.machine("brian@two.internal", "two")
  one.registerStation("one-station", "one-station")
  two.registerStation("two-station", "two-station")
  one.beginStream("daemon-one", "stream-one").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("one-station", [])],
  })
  two.beginStream("daemon-two", "stream-two").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("two-station", [])],
  })

  one.setState("reconnecting")

  expect(
    view.current().stations.map(({ id, frame }) => ({ id, frame })),
  ).toEqual([
    {
      id: "one-station",
      frame: {
        kind: "reconnecting",
        detail: 'The machine "brian@one.internal" is unreachable.',
      },
    },
    { id: "two-station", frame: null },
  ])
  expect(view.stationOwner("two-station")).toEqual({
    kind: "machine",
    machineId: "brian@two.internal",
  })

  view.stop()
})

test("complete authenticated machine sources claim empty stations and remove absent ones", () => {
  const view = createInstallationView({ local: fixedSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }) })
  const home = view.machine("local", "local", { ownsSnapshot: true })
  const peer = view.machine("brian@peer", "peer", { ownsSnapshot: true })
  home.beginStream("home", "1").publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station("tunnels", [])] })
  const stream = peer.beginStream("peer", "1")
  stream.publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station("workers", [])] })
  expect(view.current().stations.map(station => station.id)).toEqual(["workers", "tunnels"])
  expect(view.stationOwner("workers")).toEqual({ kind: "machine", machineId: "brian@peer" })
  home.setState("reconnecting")
  expect(view.current().stations.find(station => station.id === "workers")?.frame).toBeNull()
  stream.publish({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  expect(view.stationOwner("workers")).toEqual({ kind: "unknown" })
  view.stop()
})

test("procedure targets are shared station, session, board and machine facts", () => {
  expect(installationProcedureTarget("actions.workers.run", {})).toEqual({ kind: "station", id: "workers" })
  expect(installationProcedureTarget("stations.start", { stationId: "workers" })).toEqual({ kind: "station", id: "workers" })
  expect(installationProcedureTarget("sessions.transcript", { id: "session" })).toEqual({ kind: "session", id: "session" })
  expect(installationProcedureTarget("board.comments.reply", { session: "session" })).toEqual({ kind: "session", id: "session" })
  expect(installationProcedureTarget("board.patch", { station: "workers", board: "plan" })).toEqual({ kind: "station", id: "workers" })
  expect(installationProcedureTarget("boards.present", { station: "workers", board: "plan" })).toEqual({ kind: "station", id: "workers" })
  expect(installationProcedureTarget("sessions.await", { session: { id: "session" } })).toEqual({ kind: "session", id: "session" })
  expect(installationProcedureTarget("accounts.add", { machine: "brian@peer" })).toEqual({ kind: "machine", id: "brian@peer" })
  expect(installationProcedureTarget("sessions.prompt", {})).toEqual({ kind: "invalid" })
  expect(installationProcedureTarget("gateway.status", {})).toEqual({ kind: "home" })
})

test("archived claims share deterministic representatives and refuse live/archive or repeated archive ownership", () => {
  const archive = collectInstallationArchiveClaims([
    { machineId: "peer", sessions: [{ id: "archived", stationId: "workers", displayName: "Peer" }, { id: "duplicate", stationId: "workers", displayName: "Peer" }] },
    { machineId: "local", sessions: [{ id: "duplicate", stationId: "tunnels", displayName: "Home" }] },
  ])
  expect(archive.sessions).toEqual([{ id: "archived", stationId: "workers", displayName: "Peer" }, { id: "duplicate", stationId: "tunnels", displayName: "Home" }])
  expect(installationSessionOwner({ kind: "unknown" }, archive.owners.get("archived"))).toEqual({ kind: "machine", machineId: "peer" })
  expect(installationSessionOwner({ kind: "unknown" }, archive.owners.get("duplicate"))).toEqual({ kind: "ambiguous" })
  expect(installationSessionOwner({ kind: "machine", machineId: "peer" }, archive.owners.get("archived"))).toEqual({ kind: "ambiguous" })
})

test("archive cache retains known offline claims, accepts exact empty refresh, and forgets retired sources", () => {
  const archives = createInstallationArchiveCache(() => {})
  const row = { id: "same", stationId: "old", displayName: "Archived" }
  archives.refresh([{ machineId: "local", sessions: [row] }, { machineId: "peer", sessions: [] }])
  expect(archives.refresh([{ machineId: "local" }, { machineId: "peer", sessions: [] }]).owners.get("same")).toHaveLength(1)
  expect(archives.refresh([{ machineId: "local", sessions: [] }, { machineId: "peer", sessions: [] }]).owners.has("same")).toBe(false)
  archives.refresh([{ machineId: "local", sessions: [row] }, { machineId: "peer" }])
  expect(archives.refresh([{ machineId: "peer" }]).owners.has("same")).toBe(false)
  archives.refresh([{ machineId: "local", sessions: [row] }])
  expect(archives.forgetMachine("local").owners.has("same")).toBe(false)
})

test("archive request order fences older complete replies and replies from retired sources", () => {
  const archives = createInstallationArchiveCache(() => {})
  const older = archives.beginRefresh(), newer = archives.beginRefresh()
  const row = { id: "same", stationId: "old", displayName: "Archived" }
  archives.refresh([{ machineId: "peer", sessions: [row] }], newer)
  expect(archives.refresh([{ machineId: "peer", sessions: [] }], older).owners.has("same")).toBe(true)
  const outstanding = archives.beginRefresh()
  archives.forgetMachine("peer")
  expect(archives.refresh([{ machineId: "peer", sessions: [row] }], outstanding).owners.has("same")).toBe(false)
  expect(archives.refresh([{ machineId: "peer", sessions: [] }]).owners.has("same")).toBe(false)
})
