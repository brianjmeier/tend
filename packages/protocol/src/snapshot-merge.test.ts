import { expect, test } from "bun:test"

import type { WireStation, WireSnapshot } from "./board-snapshot"
import {
  createSnapshotMerger,
  type SnapshotSource,
} from "./snapshot-merge"

const station = (
  id: string,
  title: string,
  machine = "local",
  updatedRevision = 0,
): WireStation => ({
  id,
  title,
  updatedRevision,
  draw: null,
  childRoles: [],
  view: null,
  sessions: [
    {       id: `${id}-session`,
      callsign: `called-${`${id}-session`}`,
      identityRevision: 0,
      displayName: `${title} session`,
      alive: true,
      machine,
      terminal: "fake",
      mail: { revision: 0, count: 0 },
      card: { station: null, agent: null },
      board: { template: { id: "garden", regions: [] }, proposals: [] },
    },
  ],
  frame: null,
})

test("the reading daemon re-mints visible station advances onto one comparable clock", () => {
  const local = mutableSource({
    revision: 9,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("local", "Local", "local", 7)],
  })
  const merger = createSnapshotMerger({ local: local.source })
  expect(merger.current()).toMatchObject({
    revision: 9,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{ id: "local", updatedRevision: 7 }],
  })

  const machine = merger.machine("remote@host", "remote")
  machine.registerStation("remote", "Remote")
  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 400,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("remote", "Remote", "remote@host", 399)],
  })
  const firstRemote = merger.current()
  const remote = firstRemote.stations.find(({ id }) => id === "remote")!
  expect(remote.updatedRevision).toBe(0)
  expect(remote.updatedRevision).not.toBe(399)
  expect(
    firstRemote.stations.find(({ id }) => id === "local")?.updatedRevision,
  ).toBe(7)

  stream.publish({
    revision: 401,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("remote", "Remote renamed", "remote@host", 400),
        draw: { stage: "active", detail: { one: 1, two: 2 } },
      },
    ],
  })
  const renamed = merger.current()
  expect(
    renamed.stations.find(({ id }) => id === "remote")?.updatedRevision,
  ).toBe(renamed.revision)

  const beforeMetadataOnly = merger.current()
  const reorderedDraw = Object.assign(Object.create(null), {
    detail: Object.assign(Object.create(null), { two: 2, one: 1 }),
    stage: "active",
  })
  stream.publish({
    revision: 402,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("remote", "Remote renamed", "remote@host", 401),
        draw: reorderedDraw,
      },
    ],
  })
  expect(merger.current()).toBe(beforeMetadataOnly)

  local.publish({
    revision: 10,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("local", "Local renamed", "local", 10)],
  })
  const localAdvance = merger.current()
  expect(
    localAdvance.stations.find(({ id }) => id === "local")?.updatedRevision,
  ).toBe(localAdvance.revision)
  expect(localAdvance.revision).toBeGreaterThan(10)
})

test("first remote observations are deterministic baselines, not apparent activity", () => {
  const local = mutableSource({
    revision: 5,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("local", "Local", "local", 4)],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const zed = merger.machine("zed@host", "zed")
  const alpha = merger.machine("alpha@host", "alpha")
  zed.registerStation("zed-station", "Zed")
  alpha.registerStation("alpha-station", "Alpha")

  expect(
    merger.current().stations.map(({ id, updatedRevision }) => ({
      id,
      updatedRevision,
    })),
  ).toEqual([
    { id: "local", updatedRevision: 4 },
    { id: "alpha-station", updatedRevision: 0 },
    { id: "zed-station", updatedRevision: 0 },
  ])

  zed.beginStream("daemon-z", "stream-z").publish({
    revision: 900,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("zed-station", "Zed", "zed@host", 899)],
  })
  alpha.beginStream("daemon-a", "stream-a").publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("alpha-station", "Alpha", "alpha@host", 1)],
  })
  expect(
    merger.current().stations.map(({ id, updatedRevision }) => ({
      id,
      updatedRevision,
    })),
  ).toEqual([
    { id: "local", updatedRevision: 4 },
    { id: "alpha-station", updatedRevision: 0 },
    { id: "zed-station", updatedRevision: 0 },
  ])

  const stream = alpha.beginStream("daemon-a", "stream-a-2")
  stream.publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("alpha-station", "Alpha updated", "alpha@host", 2)],
  })
  expect(
    merger.current().stations.find(({ id }) => id === "alpha-station")
      ?.updatedRevision,
  ).toBe(merger.current().revision)
})

const mutableSource = (initial: WireSnapshot) => {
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

test("the reading daemon owns revisions and deterministically merges machine snapshots", () => {
  const local = mutableSource({
    revision: 9,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("local", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const zed = merger.machine("zed@host", "zed")
  const alpha = merger.machine("alpha@host", "alpha")
  zed.registerStation("zed-station", "Zed")
  alpha.registerStation("alpha-station", "Alpha")

  const zedStream = zed.beginStream("daemon-z", "stream-z")
  zedStream.publish({
    revision: 50,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("zed-station", "Zed", "zed@host")],
  })
  const alphaStream = alpha.beginStream("daemon-a", "stream-a")
  alphaStream.publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("alpha-station", "Alpha", "alpha@host")],
  })

  expect(merger.current().stations.map(({ id }) => id)).toEqual([
    "local",
    "alpha-station",
    "zed-station",
  ])
  expect(merger.current().revision).toBeGreaterThan(0)
  expect(merger.current().revision).not.toBe(50)

  const before = merger.current().revision
  zedStream.publish({
    revision: 49,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("stale", "Stale", "zed@host")],
  })
  expect(merger.current().revision).toBe(before)
  expect(merger.current().stations.some(({ id }) => id === "stale")).toBe(false)
})

test("reconnect keeps the last machine snapshot, wears the approved failure, and rejects the retired stream", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "provisioning",
    detail: "Connecting to dev-brian…",
  })

  const oldStream = machine.beginStream("daemon-1", "stream-1")
  oldStream.publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal")],
  })
  machine.setState("reconnecting")
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
  expect(merger.machineForSession("workers-session")).toBe(
    "brian@dev.internal",
  )

  const currentStream = machine.beginStream("daemon-2", "stream-2")
  currentStream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Current", "brian@dev.internal"),
        draw: { current: true },
      },
    ],
  })
  const acceptedRevision = merger.current().revision
  oldStream.publish({
    revision: 4,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Late old", "brian@dev.internal")],
  })

  expect(merger.current().stations[0]?.title).toBe("Current")
  expect(merger.current().stations[0]?.frame).toBeNull()
  expect(merger.current().revision).toBe(acceptedRevision)
})

test("a machine joined on a newer build names both versions while it reconnects", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.setSkew({ remoteBuildId: "0.0.1-alpha.17", localBuildId: "0.0.1-alpha.16" })

  machine.setState("ready")
  const stream = machine.beginStream("daemon-1", "stream-1")
  stream.publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal")],
  })
  expect(merger.current().stations[0]?.frame).toBeNull()

  machine.setState("reconnecting")
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "reconnecting",
    detail:
      'The machine "brian@dev.internal" is unreachable. dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or choose the downgrade explicitly.',
  })

  machine.setSkew({
    remoteBuildId: "0.0.1-alpha.17",
    localBuildId: "0.0.1-alpha.16",
    choicePath: "/state/machines/brian@dev.internal/downgrade",
  })
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "reconnecting",
    detail:
      'The machine "brian@dev.internal" is unreachable. dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or write 0.0.1-alpha.17 to /state/machines/brian@dev.internal/downgrade to choose the downgrade.',
  })

  machine.setSkew(null)
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
})

test("an unregistered remote station retains machine reconnect and recovery state with its sessions", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal")],
  })

  machine.unregisterStation("workers")

  expect(merger.machineForStation("workers")).toBe("brian@dev.internal")
  expect(merger.machineForSession("workers-session")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current().stations.map(({ id }) => id)).toEqual(["workers"])

  machine.setState("reconnecting")
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
  machine.setState("ready")
  expect(merger.current().stations[0]?.frame).toBeNull()

  stream.publish({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  expect(merger.current().stations).toEqual([])
  expect(merger.machineForStation("workers")).toBeUndefined()
})

test("an ordinarily removed remote station remains a claimant until its retained sessions disappear", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("workers", "Remote workers")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Remote workers", "brian@dev.internal"),
        sessions: [
          {
            ...station("remote", "Remote", "brian@dev.internal").sessions[0]!,
            id: "remote-session",
          },
        ],
      },
    ],
  })
  remote.unregisterStation("workers")
  stream.publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Remote workers", "brian@dev.internal"),
        frame: {
          kind: "station-unavailable",
          detail: 'No directory declares "workers" anymore.',
        },
        sessions: [
          {
            ...station("remote", "Remote", "brian@dev.internal").sessions[0]!,
            id: "remote-session",
          },
        ],
      },
    ],
  })

  local.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Local workers"),
        sessions: [
          {
            ...station("local", "Local").sessions[0]!,
            id: "local-session",
          },
        ],
      },
    ],
  })

  expect(merger.stationIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForStation("workers")).toBeUndefined()
  expect(merger.current().stations[0]?.frame?.kind).toBe("duplicate-id")
  expect(merger.machineForSession("remote-session")).toBeUndefined()

  stream.publish({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  expect(merger.stationIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForStation("workers")).toBe("local")
})

test("a suspended remote station cannot replace a local profile after stale stream updates", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("workers", "Remote workers")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{
      ...station("workers", "Remote workers", "brian@dev.internal"),
      draw: { owner: "remote-first" },
    }],
  })
  remote.suspendStation("workers")
  expect(merger.machineForStation("workers")).toBeUndefined()
  expect(merger.current().stations[0]).toMatchObject({
    id: "workers",
    frame: { kind: "station-unavailable" },
  })
  stream.publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{
      ...station("workers", "Stale before local", "brian@dev.internal"),
      draw: { owner: "remote-stale-before-local" },
    }],
  })
  expect(merger.machineForStation("workers")).toBeUndefined()
  local.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{
      ...station("workers", "Local workers"),
      sessions: [],
      draw: { owner: "local" },
    }],
  })
  stream.publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{
      ...station("workers", "Stale remote", "brian@dev.internal"),
      draw: { owner: "remote-stale" },
    }],
  })

  expect(merger.stationIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForStation("workers")).toBe("local")
  expect(merger.current().stations[0]).toMatchObject({
    id: "workers",
    title: "Local workers",
    draw: { owner: "local" },
    sessions: [expect.objectContaining({ id: "workers-session" })],
  })
  expect(merger.machineForSession("workers-session")).toBe("brian@dev.internal")
})

test("a retired local station keeps its sessions while an ssh declaration owns the station", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Workers local"),
        draw: { owner: "local" },
        sessions: [
          {
            ...station("local", "Local").sessions[0]!,
            id: "local-session",
          },
        ],
        frame: {
          kind: "station-unavailable",
          detail: 'No directory declares "workers" anymore.',
        },
      },
    ],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("workers", "Workers remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Workers remote", "brian@dev.internal"),
        draw: { owner: "remote" },
        sessions: [],
      },
    ],
  })

  expect(merger.current().stations).toEqual([
    expect.objectContaining({
      id: "workers",
      title: "Workers remote",
      draw: { owner: "remote" },
      frame: null,
      sessions: [expect.objectContaining({ id: "local-session" })],
    }),
  ])
  expect(merger.stationIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForStation("workers")).toBe("brian@dev.internal")
  expect(merger.sessionIsAmbiguous("local-session")).toBe(false)
  expect(merger.machineForSession("local-session")).toBe("local")
})

test("an active local station still collides with an ssh declaration", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Active local"),
        frame: { kind: "loop-failing", detail: "The local loop failed." },
      },
    ],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("workers", "Remote workers")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("workers", "Remote workers", "brian@dev.internal"),
        sessions: [],
      },
    ],
  })

  expect(merger.stationIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForStation("workers")).toBeUndefined()
})

test("global collision arbitration publishes one labeled record and routes the ambiguous id nowhere", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("shared", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("shared", "Remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("shared", "Remote last-good", "brian@dev.internal"),
        draw: { lastGood: true },
        sessions: [],
      },
    ],
  })

  merger.setStationCollision(
    "shared",
    'The station "shared" has duplicate declarations.',
    "brian@dev.internal",
  )

  expect(merger.current().stations).toHaveLength(1)
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "duplicate-id",
    detail: 'The station "shared" has duplicate declarations.',
  })
  expect(merger.current().stations[0]?.title).toBe("Remote last-good")
  expect(merger.current().stations[0]?.draw).toEqual({ lastGood: true })
  expect(merger.stationIsAmbiguous("shared")).toBe(true)
  expect(merger.machineForStation("shared")).toBeUndefined()

  remote.unregisterStation("shared")
  merger.setStationCollision("shared", null)
  expect(merger.stationIsAmbiguous("shared")).toBe(false)
  expect(merger.machineForStation("shared")).toBe("local")
  expect(merger.current().stations[0]?.frame).toBeNull()
})

test("a collision freezes the originally active claimant until arbitration resumes", () => {
  const merger = createSnapshotMerger({
    local: mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }).source,
  })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("shared", "Remote")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("shared", "Original", "brian@dev.internal"),
        draw: { version: 1 },
        sessions: [],
      },
    ],
  })
  merger.setStationCollision(
    "shared",
    'The station "shared" has duplicate declarations.',
    "brian@dev.internal",
  )

  stream.publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("shared", "Later", "brian@dev.internal"),
        draw: { version: 2 },
      },
    ],
  })

  expect(merger.current().stations[0]).toEqual(
    expect.objectContaining({
      title: "Original",
      draw: { version: 1 },
      sessions: [],
      frame: {
        kind: "duplicate-id",
        detail: 'The station "shared" has duplicate declarations.',
      },
    }),
  )

  merger.setStationCollision("shared", null)
  expect(merger.current().stations[0]).toEqual(
    expect.objectContaining({ title: "Later", draw: { version: 2 } }),
  )
})

test("a session id observed on two machines is ambiguous and routes nowhere", () => {
  const merger = createSnapshotMerger({
    local: mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }).source,
  })
  for (const machineId of ["brian@one.internal", "brian@two.internal"]) {
    const machine = merger.machine(machineId, machineId)
    machine.registerStation(`${machineId}-station`, machineId)
    machine.beginStream(`daemon-${machineId}`, "stream").publish({
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
      stations: [
        {
          ...station(`${machineId}-station`, machineId, machineId),
          sessions: [
            {               id: "shared-session",
              callsign: "called-shared-session",
              identityRevision: 0,
              displayName: "Ambiguous",
              alive: true,
              machine: machineId,
              terminal: "fake",
              mail: { revision: 0, count: 0 },
              card: { station: null, agent: null },
              board: { template: { id: "garden", regions: [] }, proposals: [] },
            },
          ],
        },
      ],
    })
  }

  expect(merger.sessionIsAmbiguous("shared-session")).toBe(true)
  expect(merger.machineForSession("shared-session")).toBeUndefined()
})

test("a unique session claim is ambiguous while its owning station is ambiguous", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("shared", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerStation("shared", "Remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        ...station("shared", "Remote", "brian@dev.internal"),
        sessions: [],
      },
    ],
  })

  expect(merger.stationIsAmbiguous("shared")).toBe(true)
  expect(merger.sessionIsAmbiguous("shared-session")).toBe(true)
  expect(merger.machineForSession("shared-session")).toBeUndefined()
})

test("a machine pin names the holder and what the definition declares beside it", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("here", "Here")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  merger.declareMachines(new Map([["here", "local"]]))
  expect(merger.current().machinePins).toEqual([
    { stationId: "here", machineId: "local", isThisMachine: true, pinned: "local", declared: "local" },
  ])

  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerStation("away", "Away")
  merger.declareMachines(
    new Map([
      ["here", "local"],
      ["away", "dev-brian"],
    ]),
  )
  expect(merger.current().machinePins).toEqual([
    { stationId: "here", machineId: "local", isThisMachine: true, pinned: "local", declared: "local" },
    { stationId: "away", machineId: "brian@dev", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" },
  ])

  merger.declareMachines(
    new Map([
      ["here", "local"],
      ["away", "local"],
    ]),
  )
  expect(
    merger.current().machinePins?.find(({ stationId }) => stationId === "away"),
  ).toEqual({ stationId: "away", machineId: "brian@dev", isThisMachine: false, pinned: "dev-brian", declared: "local" })

  merger.declareMachines(new Map([["here", "local"]]))
  expect(
    merger.current().machinePins?.find(({ stationId }) => stationId === "away"),
  ).toEqual({ stationId: "away", machineId: "brian@dev", isThisMachine: false, pinned: "dev-brian", declared: null })
})

test("a peer's pin carries its machine id and is never this machine, whatever its label", () => {
  const local = mutableSource({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station("here", "Here")] })
  const merger = createSnapshotMerger({ local: local.source })
  merger.machine("brian@local.internal", "local").registerStation("spoof", "Spoof")
  merger.machine("brian@dev", "dev").registerStation("first", "First")
  merger.machine("root@dev", "dev").registerStation("second", "Second")
  merger.declareMachines(new Map())

  const pinOf = (stationId: string) => merger.current().machinePins?.find(pin => pin.stationId === stationId)
  expect(pinOf("here")).toMatchObject({ machineId: "local", isThisMachine: true, pinned: "local" })
  expect(pinOf("spoof")).toMatchObject({ machineId: "brian@local.internal", isThisMachine: false, pinned: "local" })
  expect(pinOf("first")).toMatchObject({ machineId: "brian@dev", isThisMachine: false, pinned: "dev" })
  expect(pinOf("second")).toMatchObject({ machineId: "root@dev", isThisMachine: false, pinned: "dev" })
})

test("the first human spelling renames a machine the boot knew only by id", () => {
  const local = mutableSource({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  merger
    .machine("brian@dev.internal", "brian@dev.internal")
    .registerStation("away", "Away")
  merger.declareMachines(new Map([["away", "dev-brian"]]))

  merger.machine("brian@dev.internal", "dev-brian")
  expect(
    merger.current().machinePins?.find(({ stationId }) => stationId === "away"),
  ).toEqual({ stationId: "away", machineId: "brian@dev.internal", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" })

  merger.machine("brian@dev.internal", "brian@dev.internal")
  expect(
    merger.current().machinePins?.find(({ stationId }) => stationId === "away"),
  ).toEqual({ stationId: "away", machineId: "brian@dev.internal", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" })
})

test("one machine under two spellings is agreement, not drift", () => {
  const local = mutableSource({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine(
    "brian@dev.internal",
    "brian@dev.internal",
  )
  machine.registerStation("away", "Away")
  merger.declareMachines(new Map([["away", "dev.internal"]]))
  expect(
    merger.current().machinePins?.find(({ stationId }) => stationId === "away"),
  ).toEqual({
    stationId: "away",
    machineId: "brian@dev.internal",
    isThisMachine: false,
    pinned: "brian@dev.internal",
    declared: "brian@dev.internal",
  })
})

test("a pin change alone publishes, and a station two machines claim takes none", () => {
  const local = mutableSource({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("shared", "Shared")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const seen: (readonly unknown[])[] = []
  merger.subscribe((snapshot) => seen.push(snapshot.machinePins ?? []))

  merger.declareMachines(new Map([["shared", "local"]]))
  expect(seen).toHaveLength(1)
  merger.declareMachines(new Map([["shared", "local"]]))
  expect(seen).toHaveLength(1)

  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerStation("shared", "Shared")
  expect(merger.stationIsAmbiguous("shared")).toBe(true)
  expect(merger.current().machinePins).toEqual([])
})

test("live sessions are counted from the pinned machine's own last-good word", () => {
  const local = mutableSource({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerStation("away", "Away")
  expect(merger.liveSessions("away", "brian@dev")).toBe(0)
  expect(merger.liveSessions("away", "nobody@nowhere")).toBe(0)

  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 2,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("away", "Away", "brian@dev")],
  })
  expect(merger.liveSessions("away", "brian@dev")).toBe(1)

  const asleep = station("away", "Away", "brian@dev")
  stream.publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      { ...asleep, sessions: asleep.sessions.map((s) => ({ ...s, alive: false })) },
    ],
  })
  expect(merger.liveSessions("away", "brian@dev")).toBe(0)
})


test("ordinary removed remote custody conflicts with a distinct remote declaration", () => {
  const merger = createSnapshotMerger({ local: mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }).source })
  const retained = merger.machine("brian@old.internal", "old")
  retained.beginStream("old", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{
      ...station("workers", "Old workers", "brian@old.internal"),
      frame: { kind: "station-unavailable", detail: "The source was removed." },
    }],
  })
  const next = merger.machine("brian@next.internal", "next")
  next.registerStation("workers", "New workers")
  expect(merger.stationIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForStation("workers")).toBeUndefined()
  expect(merger.machineForSession("workers-session")).toBeUndefined()

  retained.suspendStation("workers")
  expect(merger.stationIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForStation("workers")).toBe("brian@next.internal")
  expect(merger.machineForSession("workers-session")).toBe("brian@old.internal")
})

test("a typed connection state names the attempt, the failure and exhaustion in the reconnecting frame", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal")],
  })
  const frame = () => merger.current().stations[0]?.frame

  machine.setState({ kind: "connected" })
  expect(frame()).toBeNull()
  machine.setState({ kind: "heartbeat-missed", missed: 1, of: 4 })
  expect(frame()).toBeNull()
  expect(machine.connectionState()).toEqual({ kind: "heartbeat-missed", missed: 1, of: 4 })
  machine.setState({ kind: "reconnecting", attempt: 1 })
  expect(frame()).toEqual({ kind: "reconnecting", detail: 'The machine "brian@dev.internal" is unreachable.' })
  machine.setState({ kind: "reconnect-failed", attempt: 2, reason: "skew" })
  expect(frame()).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable. Reconnect attempt 2 failed: the daemon is another Tend build.',
    reason: "skew",
  })
  machine.setState({ kind: "exhausted", attempts: 9 })
  expect(frame()?.detail).toBe('The machine "brian@dev.internal" is still unreachable after 9 reconnect attempts; Tend keeps trying.')
  machine.setState({ kind: "exhausted", attempts: 40, reason: "auth-required" })
  expect(frame()?.reason).toBe("auth-required")
  machine.setState({ kind: "daemon-not-running" })
  expect(frame()?.detail).toBe('The machine "brian@dev.internal" answers, but no Tend daemon is running there.')
  machine.setState("reconnecting")
  expect(machine.connectionState()).toEqual({ kind: "daemon-not-running" })
  machine.setState("ready")
  expect(frame()).toBeNull()
  machine.setState("reconnecting")
  expect(machine.connectionState()).toEqual({ kind: "reconnecting", attempt: 1 })
})

test("a remote station nobody declared speaks for itself when a session on the same snapshot owns it", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  const stream = machine.beginStream("daemon", "stream")
  const owned: WireStation = {
    ...station("wf-review", "Review", "brian@dev.internal"),
    sessions: [],
    ownerSessionId: "workers-session",
    view: { href: "/v1/views/wf-review/fp-owned", fingerprint: "fp-owned" },
  }
  const stranger: WireStation = { ...owned, id: "wf-stranger", ownerSessionId: "nobody-session" }
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal"), owned, stranger],
  })

  expect(merger.current().stations.map(({ id }) => id).sort()).toEqual(["wf-review", "workers"])
  expect(merger.current().stations.find(({ id }) => id === "wf-review")?.ownerSessionId).toBe("workers-session")
  expect(merger.machineForStation("wf-review")).toBe("brian@dev.internal")
  expect(merger.machineForStation("wf-stranger")).toBeUndefined()
  expect(machine.referencedViewFingerprints("wf-review")).toEqual(["fp-owned"])
  expect(machine.referencedViewFingerprints("wf-stranger")).toEqual([])

  stream.publish({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...station("workers", "Workers", "brian@dev.internal"), sessions: [] }, owned] })
  expect(merger.current().stations.map(({ id }) => id)).toEqual(["workers"])
  expect(merger.machineForStation("wf-review")).toBeUndefined()
  expect(machine.referencedViewFingerprints("wf-review")).toEqual([])
})

const updatingTo86 = { kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null } as const

test("an updating machine keeps its last rows, frozen under the updating words, until a fresh snapshot replaces them", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon-1", "stream-1").publish({
    revision: 3,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [station("workers", "Workers", "brian@dev.internal")],
  })

  machine.setState(updatingTo86)

  expect(merger.current().stations).toMatchObject([{
    id: "workers",
    sessions: [{ id: "workers-session" }],
    frame: { kind: "provisioning", detail: "dev-brian · updating to alpha.86" },
  }])
  expect(machine.connectionState()).toEqual(updatingTo86)

  machine.setState({ ...updatingTo86, loading: { activated: 1, of: 2 } })
  machine.beginStream("daemon-2", "stream-1").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{ ...station("workers", "Workers on 86", "brian@dev.internal"), sessions: [] }],
  })
  expect(merger.current().stations).toMatchObject([{
    title: "Workers on 86",
    sessions: [],
    frame: { kind: "provisioning", detail: "dev-brian · alpha.86 · loading 1 of 2 stations" },
  }])

  machine.setState({ kind: "connected" })
  expect(merger.current().stations[0]?.frame).toBeNull()
  expect(machine.connectionState()).toEqual({ kind: "connected" })
})

test("a machine settling after its update counts the stations still building, frames only those rows, and reads connected once none is", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  for (const id of ["workers", "pantry", "notes"]) machine.registerStation(id, id)
  const building = { kind: "building", detail: "Building this station; it goes live when its build finishes." } as const
  const remote = (id: string, frame: WireStation["frame"]) => ({ ...station(id, id, "brian@dev.internal"), sessions: [], frame })
  const stream = machine.beginStream("daemon-2", "stream-1")
  machine.setState(updatingTo86)
  stream.publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remote("workers", null), remote("pantry", building), remote("notes", building)] })
  machine.setState({ kind: "settling", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })

  const loading = (count: number) => ({ kind: "provisioning" as const, detail: `dev-brian · alpha.86 · loading ${count} of 3 stations` })
  expect(machine.connectionState()).toEqual({ ...updatingTo86, loading: { activated: 1, of: 3 } })
  expect(merger.current().stations.map(({ id, frame }) => [id, frame])).toEqual([["workers", null], ["pantry", loading(1)], ["notes", loading(1)]])

  const failed = { kind: "reload-failing", detail: "This station's build failed: The disk is full. Tend keeps retrying it." } as const
  stream.publish({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remote("workers", null), remote("pantry", failed), remote("notes", building)] })
  expect(machine.connectionState()).toEqual({ ...updatingTo86, loading: { activated: 2, of: 3 } })
  expect(merger.current().stations.map(({ id, frame }) => [id, frame])).toEqual([["workers", null], ["pantry", failed], ["notes", loading(2)]])

  stream.publish({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remote("workers", null), remote("pantry", failed), remote("notes", null)] })
  expect(machine.connectionState()).toEqual({ kind: "connected" })
  expect(merger.current().stations.map(({ id, frame }) => [id, frame])).toEqual([["workers", null], ["pantry", failed], ["notes", null]])
})

test("a machine whose stations are all live when its update answers reads connected at once", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  const stream = machine.beginStream("daemon-2", "stream-1")
  machine.setState(updatingTo86)
  stream.publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...station("workers", "Workers", "brian@dev.internal"), sessions: [] }] })
  machine.setState({ kind: "settling", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
  expect(machine.connectionState()).toEqual({ kind: "connected" })
  expect(merger.current().stations[0]?.frame).toBeNull()
})

test("hearing the same settling again neither restarts a settled update nor republishes a settling one", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  const stream = machine.beginStream("daemon-2", "stream-1")
  const settling = { kind: "settling", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" } as const
  const building = { kind: "building", detail: "Building this station; it goes live when its build finishes." } as const
  machine.setState(updatingTo86)
  stream.publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...station("workers", "Workers", "brian@dev.internal"), sessions: [], frame: building }] })
  machine.setState(settling)
  const published = merger.current()
  machine.setState(settling)
  expect(merger.current()).toBe(published)
  expect(machine.connectionState()).toEqual({ ...updatingTo86, loading: { activated: 0, of: 1 } })
  stream.publish({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...station("workers", "Workers", "brian@dev.internal"), sessions: [] }] })
  expect(machine.connectionState()).toEqual({ kind: "connected" })
  machine.setState(settling)
  expect(machine.connectionState()).toEqual({ kind: "connected" })
  machine.setState(updatingTo86)
  machine.setState(settling)
  expect(machine.connectionState()).toEqual({ kind: "connected" })
})

test("a fresh merger seeded with a machine's retained snapshot shows its rows before any stream opens", () => {
  const local = mutableSource({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.restore({ revision: 40, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station("workers", "Workers", "brian@dev.internal")] })

  expect(merger.current().stations).toMatchObject([{
    id: "workers",
    sessions: [{ id: "workers-session" }],
    frame: { kind: "provisioning", detail: "Connecting to dev-brian…" },
  }])
  expect(merger.machineForSession("workers-session")).toBe("brian@dev.internal")

  machine.beginStream("daemon-1", "stream-1").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{ ...station("workers", "Workers live", "brian@dev.internal"), sessions: [] }],
  })
  machine.restore({ revision: 41, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station("workers", "Stale", "brian@dev.internal")] })
  expect(merger.current().stations).toMatchObject([{ title: "Workers live", sessions: [], frame: null }])
})

test("remote board snapshots preserve element anchors and advance when an anchor changes", () => {
  const local = mutableSource({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("remote@host", "remote")
  machine.registerStation("docs", "Docs")
  const stream = machine.beginStream("daemon", "stream")
  const publish = (element: string, revision: number) => stream.publish({ revision, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
    ...station("docs", "Docs", "remote@host", revision),
    boards: { review: { revision, shapes: [
      { id: "doc", kind: "html", x: 10, y: 20, w: 744, h: 700, html: '<p id="row">Finding</p>' },
      { id: "ink", kind: "path", anchor: { page: "doc", element }, points: [{ x: 4, y: 5 }, { x: 20, y: 5 }] },
    ] } },
  }] })
  publish("row", 1)
  const first = merger.current()
  expect(first.stations[0]!.boards!.review!.shapes[1]).toMatchObject({ anchor: { page: "doc", element: "row" } })
  publish("title", 2)
  expect(merger.current().revision).toBeGreaterThan(first.revision)
  expect(merger.current().stations[0]!.boards!.review!.shapes[1]).toMatchObject({ anchor: { page: "doc", element: "title" } })
})

test("a machine out of reach is listed with its standing, republishes when it changes, and leaves the list when it clears", () => {
  const merger = createSnapshotMerger({ local: { current: () => ({ revision: 0, stations: [] }), subscribe: () => () => {} } })
  const published: WireSnapshot[] = []
  merger.subscribe((snapshot) => published.push(snapshot))
  const machine = merger.machine("brian_theoai_ai@dev-brian", "dev-brian")
  const quiet = { since: "2026-11-13T21:56:00.000Z", cause: "the connection dropped", alerting: false }
  machine.setOutOfReach(quiet)
  expect(merger.machinesOutOfReach()).toEqual([{ machineId: "brian_theoai_ai@dev-brian", label: "dev-brian", ...quiet }])
  const afterQuiet = published.length
  machine.setOutOfReach({ ...quiet })
  expect(published.length).toBe(afterQuiet)
  machine.setOutOfReach({ ...quiet, alerting: true })
  expect(published.length).toBe(afterQuiet + 1)
  expect(merger.machinesOutOfReach()[0]?.alerting).toBe(true)
  expect(merger.current().machinesOutOfReach).toEqual(merger.machinesOutOfReach())
  machine.setOutOfReach(null)
  expect(merger.machinesOutOfReach()).toEqual([])
  expect(merger.current().machinesOutOfReach).toBeUndefined()
  expect(published.length).toBe(afterQuiet + 2)
})
