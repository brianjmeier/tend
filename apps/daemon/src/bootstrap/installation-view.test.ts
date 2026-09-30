import { expect, test } from "bun:test"

import { createInstallationView } from "./installation-view"
import type {
  WireStation,
  WireSession,
  WireSnapshot,
} from "../state/state-document"
import type { SnapshotSource } from "../state/snapshot-merge"

const session = (id: string, machine: string): WireSession => ({
  id,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const station = (
  id: string,
  sessions: readonly WireSession[],
): WireStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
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
    local: fixedSource({ revision: 0, stations: [] }),
  })
  const one = view.machine("brian@one.internal", "one")
  const two = view.machine("brian@two.internal", "two")
  one.registerStation("one-station", "one-station")
  two.registerStation("two-station", "two-station")
  one.beginStream("daemon-one", "stream-one").publish({
    revision: 1,
    stations: [station("one-station", [])],
  })
  two.beginStream("daemon-two", "stream-two").publish({
    revision: 1,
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
