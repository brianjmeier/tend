import { expect, test } from "bun:test"

import type { WireContext, WireSnapshot } from "./state-document"
import {
  createSnapshotMerger,
  type SnapshotSource,
} from "./snapshot-merge"

const context = (
  id: string,
  title: string,
  machine = "local",
  updatedRevision = 0,
): WireContext => ({
  id,
  title,
  updatedRevision,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [
    {
      id: `${id}-session`,
      displayName: `${title} session`,
      alive: true,
      machine,
      terminal: "fake",
      mail: { revision: 0, count: 0 },
      card: { context: null, agent: null },
    },
  ],
  frame: null,
})

test("the reading daemon re-mints visible context advances onto one comparable clock", () => {
  const local = mutableSource({
    revision: 9,
    contexts: [context("local", "Local", "local", 7)],
  })
  const merger = createSnapshotMerger({ local: local.source })
  expect(merger.current()).toMatchObject({
    revision: 9,
    contexts: [{ id: "local", updatedRevision: 7 }],
  })

  const machine = merger.machine("remote@host", "remote")
  machine.registerContext("remote", "Remote")
  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 400,
    contexts: [context("remote", "Remote", "remote@host", 399)],
  })
  const firstRemote = merger.current()
  const remote = firstRemote.contexts.find(({ id }) => id === "remote")!
  expect(remote.updatedRevision).toBe(0)
  expect(remote.updatedRevision).not.toBe(399)
  expect(
    firstRemote.contexts.find(({ id }) => id === "local")?.updatedRevision,
  ).toBe(7)

  stream.publish({
    revision: 401,
    contexts: [
      {
        ...context("remote", "Remote renamed", "remote@host", 400),
        draw: { stage: "active", detail: { one: 1, two: 2 } },
      },
    ],
  })
  const renamed = merger.current()
  expect(
    renamed.contexts.find(({ id }) => id === "remote")?.updatedRevision,
  ).toBe(renamed.revision)

  const beforeMetadataOnly = merger.current()
  const reorderedDraw = Object.assign(Object.create(null), {
    detail: Object.assign(Object.create(null), { two: 2, one: 1 }),
    stage: "active",
  })
  stream.publish({
    revision: 402,
    contexts: [
      {
        ...context("remote", "Remote renamed", "remote@host", 401),
        draw: reorderedDraw,
      },
    ],
  })
  expect(merger.current()).toBe(beforeMetadataOnly)

  local.publish({
    revision: 10,
    contexts: [context("local", "Local renamed", "local", 10)],
  })
  const localAdvance = merger.current()
  expect(
    localAdvance.contexts.find(({ id }) => id === "local")?.updatedRevision,
  ).toBe(localAdvance.revision)
  expect(localAdvance.revision).toBeGreaterThan(10)
})

test("first remote observations are deterministic baselines, not apparent activity", () => {
  const local = mutableSource({
    revision: 5,
    contexts: [context("local", "Local", "local", 4)],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const zed = merger.machine("zed@host", "zed")
  const alpha = merger.machine("alpha@host", "alpha")
  zed.registerContext("zed-context", "Zed")
  alpha.registerContext("alpha-context", "Alpha")

  expect(
    merger.current().contexts.map(({ id, updatedRevision }) => ({
      id,
      updatedRevision,
    })),
  ).toEqual([
    { id: "local", updatedRevision: 4 },
    { id: "alpha-context", updatedRevision: 0 },
    { id: "zed-context", updatedRevision: 0 },
  ])

  zed.beginStream("daemon-z", "stream-z").publish({
    revision: 900,
    contexts: [context("zed-context", "Zed", "zed@host", 899)],
  })
  alpha.beginStream("daemon-a", "stream-a").publish({
    revision: 2,
    contexts: [context("alpha-context", "Alpha", "alpha@host", 1)],
  })
  expect(
    merger.current().contexts.map(({ id, updatedRevision }) => ({
      id,
      updatedRevision,
    })),
  ).toEqual([
    { id: "local", updatedRevision: 4 },
    { id: "alpha-context", updatedRevision: 0 },
    { id: "zed-context", updatedRevision: 0 },
  ])

  const stream = alpha.beginStream("daemon-a", "stream-a-2")
  stream.publish({
    revision: 3,
    contexts: [context("alpha-context", "Alpha updated", "alpha@host", 2)],
  })
  expect(
    merger.current().contexts.find(({ id }) => id === "alpha-context")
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
    contexts: [context("local", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const zed = merger.machine("zed@host", "zed")
  const alpha = merger.machine("alpha@host", "alpha")
  zed.registerContext("zed-context", "Zed")
  alpha.registerContext("alpha-context", "Alpha")

  const zedStream = zed.beginStream("daemon-z", "stream-z")
  zedStream.publish({
    revision: 50,
    contexts: [context("zed-context", "Zed", "zed@host")],
  })
  const alphaStream = alpha.beginStream("daemon-a", "stream-a")
  alphaStream.publish({
    revision: 2,
    contexts: [context("alpha-context", "Alpha", "alpha@host")],
  })

  expect(merger.current().contexts.map(({ id }) => id)).toEqual([
    "local",
    "alpha-context",
    "zed-context",
  ])
  expect(merger.current().revision).toBeGreaterThan(0)
  expect(merger.current().revision).not.toBe(50)

  const before = merger.current().revision
  zedStream.publish({
    revision: 49,
    contexts: [context("stale", "Stale", "zed@host")],
  })
  expect(merger.current().revision).toBe(before)
  expect(merger.current().contexts.some(({ id }) => id === "stale")).toBe(false)
})

test("reconnect keeps the last machine snapshot, wears the approved failure, and rejects the retired stream", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "provisioning",
    detail: "Uploading the Tend daemon to dev-brian…",
  })

  const oldStream = machine.beginStream("daemon-1", "stream-1")
  oldStream.publish({
    revision: 3,
    contexts: [context("workers", "Workers", "brian@dev.internal")],
  })
  machine.setState("reconnecting")
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
  expect(merger.machineForSession("workers-session")).toBe(
    "brian@dev.internal",
  )

  const currentStream = machine.beginStream("daemon-2", "stream-2")
  currentStream.publish({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Current", "brian@dev.internal"),
        draw: { current: true },
      },
    ],
  })
  const acceptedRevision = merger.current().revision
  oldStream.publish({
    revision: 4,
    contexts: [context("workers", "Late old", "brian@dev.internal")],
  })

  expect(merger.current().contexts[0]?.title).toBe("Current")
  expect(merger.current().contexts[0]?.frame).toBeNull()
  expect(merger.current().revision).toBe(acceptedRevision)
})

test("a machine joined on a newer build names both versions while it reconnects", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  machine.setSkew({ remoteBuildId: "0.0.1-alpha.17", localBuildId: "0.0.1-alpha.16" })

  machine.setState("ready")
  const stream = machine.beginStream("daemon-1", "stream-1")
  stream.publish({
    revision: 3,
    contexts: [context("workers", "Workers", "brian@dev.internal")],
  })
  /* A healthy newer daemon serves the board; nothing to frame. */
  expect(merger.current().contexts[0]?.frame).toBeNull()

  machine.setState("reconnecting")
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "reconnecting",
    detail:
      'The machine "brian@dev.internal" is unreachable. dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or choose the downgrade explicitly.',
  })

  /* When the reading daemon offers a place for the choice, the frame says
     where, so the person can choose from the board's sentence alone. */
  machine.setSkew({
    remoteBuildId: "0.0.1-alpha.17",
    localBuildId: "0.0.1-alpha.16",
    choicePath: "/state/machines/brian@dev.internal/downgrade",
  })
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "reconnecting",
    detail:
      'The machine "brian@dev.internal" is unreachable. dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or write 0.0.1-alpha.17 to /state/machines/brian@dev.internal/downgrade to choose the downgrade.',
  })

  machine.setSkew(null)
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
})

test("a remote pending fingerprint is overlaid until activation catches up", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [context("workers", "Workers", "brian@dev.internal")],
  })

  machine.setPending("workers", "fp-next")
  expect(merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-next",
  })
  machine.setPending("workers", null)
  expect(merger.current().contexts[0]?.pendingVersion).toBeNull()
})

test("an unregistered remote context retains machine reconnect and recovery state with its sessions", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    contexts: [context("workers", "Workers", "brian@dev.internal")],
  })

  machine.unregisterContext("workers")

  expect(merger.machineForContext("workers")).toBe("brian@dev.internal")
  expect(merger.machineForSession("workers-session")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current().contexts.map(({ id }) => id)).toEqual(["workers"])

  machine.setState("reconnecting")
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable.',
  })
  machine.setState("ready")
  expect(merger.current().contexts[0]?.frame).toBeNull()

  stream.publish({ revision: 2, contexts: [] })
  expect(merger.current().contexts).toEqual([])
  expect(merger.machineForContext("workers")).toBeUndefined()
})

test("an ordinarily removed remote context remains a claimant until its retained sessions disappear", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("workers", "Remote workers")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Remote workers", "brian@dev.internal"),
        sessions: [
          {
            ...context("remote", "Remote", "brian@dev.internal").sessions[0]!,
            id: "remote-session",
          },
        ],
      },
    ],
  })
  remote.unregisterContext("workers")
  stream.publish({
    revision: 2,
    contexts: [
      {
        ...context("workers", "Remote workers", "brian@dev.internal"),
        frame: {
          kind: "context-unavailable",
          detail: 'No directory declares "workers" anymore.',
        },
        sessions: [
          {
            ...context("remote", "Remote", "brian@dev.internal").sessions[0]!,
            id: "remote-session",
          },
        ],
      },
    ],
  })

  local.publish({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Local workers"),
        sessions: [
          {
            ...context("local", "Local").sessions[0]!,
            id: "local-session",
          },
        ],
      },
    ],
  })

  expect(merger.contextIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForContext("workers")).toBeUndefined()
  expect(merger.current().contexts[0]?.frame?.kind).toBe("duplicate-id")
  expect(merger.machineForSession("remote-session")).toBeUndefined()

  stream.publish({ revision: 3, contexts: [] })
  expect(merger.contextIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForContext("workers")).toBe("local")
})

test("a suspended remote context cannot replace a local profile after stale stream updates", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("workers", "Remote workers")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    contexts: [{
      ...context("workers", "Remote workers", "brian@dev.internal"),
      draw: { owner: "remote-first" },
    }],
  })
  remote.suspendContext("workers")
  /* A local source can still fail to build after suspension. The retained
     remote record stays visible as history but never resumes ownership. */
  expect(merger.machineForContext("workers")).toBeUndefined()
  expect(merger.current().contexts[0]).toMatchObject({
    id: "workers",
    frame: { kind: "context-unavailable" },
  })
  stream.publish({
    revision: 2,
    contexts: [{
      ...context("workers", "Stale before local", "brian@dev.internal"),
      draw: { owner: "remote-stale-before-local" },
    }],
  })
  expect(merger.machineForContext("workers")).toBeUndefined()
  local.publish({
    revision: 1,
    contexts: [{
      ...context("workers", "Local workers"),
      sessions: [],
      draw: { owner: "local" },
    }],
  })
  stream.publish({
    revision: 3,
    contexts: [{
      ...context("workers", "Stale remote", "brian@dev.internal"),
      draw: { owner: "remote-stale" },
    }],
  })

  expect(merger.contextIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForContext("workers")).toBe("local")
  expect(merger.current().contexts[0]).toMatchObject({
    id: "workers",
    title: "Local workers",
    draw: { owner: "local" },
    sessions: [expect.objectContaining({ id: "workers-session" })],
  })
  expect(merger.machineForSession("workers-session")).toBe("brian@dev.internal")
})

test("a retired local context keeps its sessions while an ssh declaration owns the context", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Workers local"),
        draw: { owner: "local" },
        sessions: [
          {
            ...context("local", "Local").sessions[0]!,
            id: "local-session",
          },
        ],
        frame: {
          kind: "context-unavailable",
          detail: 'No directory declares "workers" anymore.',
        },
      },
    ],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("workers", "Workers remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Workers remote", "brian@dev.internal"),
        draw: { owner: "remote" },
        sessions: [],
      },
    ],
  })

  expect(merger.current().contexts).toEqual([
    expect.objectContaining({
      id: "workers",
      title: "Workers remote",
      draw: { owner: "remote" },
      frame: null,
      sessions: [expect.objectContaining({ id: "local-session" })],
    }),
  ])
  expect(merger.contextIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForContext("workers")).toBe("brian@dev.internal")
  expect(merger.sessionIsAmbiguous("local-session")).toBe(false)
  expect(merger.machineForSession("local-session")).toBe("local")
})

test("an active local context still collides with an ssh declaration", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Active local"),
        frame: { kind: "loop-failing", detail: "The local loop failed." },
      },
    ],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("workers", "Remote workers")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [
      {
        ...context("workers", "Remote workers", "brian@dev.internal"),
        sessions: [],
      },
    ],
  })

  expect(merger.contextIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForContext("workers")).toBeUndefined()
})

test("global collision arbitration publishes one labeled record and routes the ambiguous id nowhere", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [context("shared", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("shared", "Remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [
      {
        ...context("shared", "Remote last-good", "brian@dev.internal"),
        draw: { lastGood: true },
        sessions: [],
      },
    ],
  })

  merger.setContextCollision(
    "shared",
    'The context "shared" has duplicate declarations.',
    "brian@dev.internal",
  )

  expect(merger.current().contexts).toHaveLength(1)
  expect(merger.current().contexts[0]?.frame).toEqual({
    kind: "duplicate-id",
    detail: 'The context "shared" has duplicate declarations.',
  })
  expect(merger.current().contexts[0]?.title).toBe("Remote last-good")
  expect(merger.current().contexts[0]?.draw).toEqual({ lastGood: true })
  expect(merger.contextIsAmbiguous("shared")).toBe(true)
  expect(merger.machineForContext("shared")).toBeUndefined()

  remote.unregisterContext("shared")
  merger.setContextCollision("shared", null)
  expect(merger.contextIsAmbiguous("shared")).toBe(false)
  expect(merger.machineForContext("shared")).toBe("local")
  expect(merger.current().contexts[0]?.frame).toBeNull()
})

test("a collision freezes the originally active claimant until arbitration resumes", () => {
  const merger = createSnapshotMerger({
    local: mutableSource({ revision: 0, contexts: [] }).source,
  })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("shared", "Remote")
  const stream = remote.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    contexts: [
      {
        ...context("shared", "Original", "brian@dev.internal"),
        draw: { version: 1 },
        sessions: [],
      },
    ],
  })
  merger.setContextCollision(
    "shared",
    'The context "shared" has duplicate declarations.',
    "brian@dev.internal",
  )

  stream.publish({
    revision: 2,
    contexts: [
      {
        ...context("shared", "Later", "brian@dev.internal"),
        draw: { version: 2 },
      },
    ],
  })

  expect(merger.current().contexts[0]).toEqual(
    expect.objectContaining({
      title: "Original",
      draw: { version: 1 },
      sessions: [],
      frame: {
        kind: "duplicate-id",
        detail: 'The context "shared" has duplicate declarations.',
      },
    }),
  )

  merger.setContextCollision("shared", null)
  expect(merger.current().contexts[0]).toEqual(
    expect.objectContaining({ title: "Later", draw: { version: 2 } }),
  )
})

test("a session id observed on two machines is ambiguous and routes nowhere", () => {
  const merger = createSnapshotMerger({
    local: mutableSource({ revision: 0, contexts: [] }).source,
  })
  for (const machineId of ["brian@one.internal", "brian@two.internal"]) {
    const machine = merger.machine(machineId, machineId)
    machine.registerContext(`${machineId}-context`, machineId)
    machine.beginStream(`daemon-${machineId}`, "stream").publish({
      revision: 1,
      contexts: [
        {
          ...context(`${machineId}-context`, machineId, machineId),
          sessions: [
            {
              id: "shared-session",
              displayName: "Ambiguous",
              alive: true,
              machine: machineId,
              terminal: "fake",
              mail: { revision: 0, count: 0 },
              card: { context: null, agent: null },
            },
          ],
        },
      ],
    })
  }

  expect(merger.sessionIsAmbiguous("shared-session")).toBe(true)
  expect(merger.machineForSession("shared-session")).toBeUndefined()
})

test("a unique session claim is ambiguous while its owning context is ambiguous", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [context("shared", "Local")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const remote = merger.machine("brian@dev.internal", "dev-brian")
  remote.registerContext("shared", "Remote")
  remote.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [
      {
        ...context("shared", "Remote", "brian@dev.internal"),
        sessions: [],
      },
    ],
  })

  expect(merger.contextIsAmbiguous("shared")).toBe(true)
  expect(merger.sessionIsAmbiguous("shared-session")).toBe(true)
  expect(merger.machineForSession("shared-session")).toBeUndefined()
})

test("a machine pin names the holder and what the definition declares beside it", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [context("here", "Here")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  merger.declareMachines(new Map([["here", "local"]]))
  expect(merger.current().machinePins).toEqual([
    { contextId: "here", pinned: "local", declared: "local" },
  ])

  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerContext("away", "Away")
  merger.declareMachines(
    new Map([
      ["here", "local"],
      ["away", "dev-brian"],
    ]),
  )
  expect(merger.current().machinePins).toEqual([
    { contextId: "here", pinned: "local", declared: "local" },
    { contextId: "away", pinned: "dev-brian", declared: "dev-brian" },
  ])

  /* The definition moved home; the ledger has not. Both names stand. */
  merger.declareMachines(
    new Map([
      ["here", "local"],
      ["away", "local"],
    ]),
  )
  expect(
    merger.current().machinePins?.find(({ contextId }) => contextId === "away"),
  ).toEqual({ contextId: "away", pinned: "dev-brian", declared: "local" })

  /* A directory that stopped declaring anything leaves the pin half-blank
     rather than claiming the definition agrees. */
  merger.declareMachines(new Map([["here", "local"]]))
  expect(
    merger.current().machinePins?.find(({ contextId }) => contextId === "away"),
  ).toEqual({ contextId: "away", pinned: "dev-brian", declared: null })
})

test("the first human spelling renames a machine the boot knew only by id", () => {
  /* Boot restores the machine by its canonical id; the declaration's host
     arrives later through the same door. The friendlier name takes the
     label — and the pins — while the id itself never overwrites it back. */
  const local = mutableSource({ revision: 1, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  merger
    .machine("brian@dev.internal", "brian@dev.internal")
    .registerContext("away", "Away")
  merger.declareMachines(new Map([["away", "dev-brian"]]))

  merger.machine("brian@dev.internal", "dev-brian")
  expect(
    merger.current().machinePins?.find(({ contextId }) => contextId === "away"),
  ).toEqual({ contextId: "away", pinned: "dev-brian", declared: "dev-brian" })

  /* A later boot-path registration speaks the id again; the name stands. */
  merger.machine("brian@dev.internal", "brian@dev.internal")
  expect(
    merger.current().machinePins?.find(({ contextId }) => contextId === "away"),
  ).toEqual({ contextId: "away", pinned: "dev-brian", declared: "dev-brian" })
})

test("one machine under two spellings is agreement, not drift", () => {
  /* The ledger knows the holder by its canonical `user@hostname` id — the
     resolve that would teach the merger its label has not happened yet —
     while the definition says the bare host. The board once drew that as
     `brian@dev.internal → dev.internal` with a control offering to "move"
     a context to the machine it is already on. */
  const local = mutableSource({ revision: 1, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine(
    "brian@dev.internal",
    "brian@dev.internal",
  )
  machine.registerContext("away", "Away")
  merger.declareMachines(new Map([["away", "dev.internal"]]))
  expect(
    merger.current().machinePins?.find(({ contextId }) => contextId === "away"),
  ).toEqual({
    contextId: "away",
    pinned: "brian@dev.internal",
    declared: "brian@dev.internal",
  })
})

test("a pin change alone publishes, and a context two machines claim takes none", () => {
  const local = mutableSource({
    revision: 1,
    contexts: [context("shared", "Shared")],
  })
  const merger = createSnapshotMerger({ local: local.source })
  const seen: (readonly unknown[])[] = []
  merger.subscribe((snapshot) => seen.push(snapshot.machinePins ?? []))

  merger.declareMachines(new Map([["shared", "local"]]))
  expect(seen).toHaveLength(1)
  /* The same world twice is not news. */
  merger.declareMachines(new Map([["shared", "local"]]))
  expect(seen).toHaveLength(1)

  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerContext("shared", "Shared")
  expect(merger.contextIsAmbiguous("shared")).toBe(true)
  expect(merger.current().machinePins).toEqual([])
})

test("live sessions are counted from the pinned machine's own last-good word", () => {
  const local = mutableSource({ revision: 1, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev", "dev-brian")
  machine.registerContext("away", "Away")
  expect(merger.liveSessions("away", "brian@dev")).toBe(0)
  expect(merger.liveSessions("away", "nobody@nowhere")).toBe(0)

  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 2,
    contexts: [context("away", "Away", "brian@dev")],
  })
  expect(merger.liveSessions("away", "brian@dev")).toBe(1)

  const asleep = context("away", "Away", "brian@dev")
  stream.publish({
    revision: 3,
    contexts: [
      { ...asleep, sessions: asleep.sessions.map((s) => ({ ...s, alive: false })) },
    ],
  })
  expect(merger.liveSessions("away", "brian@dev")).toBe(0)
})

test("the inbox merges: remote items wear the reader's marks, a kept local copy wins, unread is recounted", () => {
  const item = (id: string, at: string, read = false) => ({
    id,
    kind: "needs" as const,
    title: id,
    what: "asks a question",
    source: "Workers",
    contextId: "workers",
    at,
    read,
    needsYou: true,
    unresolved: true,
    target: { kind: "session" as const, id },
  })
  const marks = new Set<string>()
  const local = mutableSource({
    revision: 1,
    contexts: [context("local", "Local", "local", 1)],
    inbox: { items: [item("local-1", "2026-09-03T10:00:00Z")], unread: 1 },
  })
  const merger = createSnapshotMerger({ local: local.source, readMarks: () => marks })
  expect(merger.current().inbox).toEqual({ items: [item("local-1", "2026-09-03T10:00:00Z")], unread: 1 })

  const machine = merger.machine("remote@host", "remote")
  machine.registerContext("remote", "Remote")
  const stream = machine.beginStream("daemon", "stream")
  stream.publish({
    revision: 5,
    contexts: [context("remote", "Remote", "remote@host", 4)],
    inbox: { items: [item("remote-1", "2026-09-03T11:00:00Z")], unread: 1 },
  })
  expect(merger.current().inbox?.items.map((row) => [row.id, row.read])).toEqual([
    ["remote-1", false],
    ["local-1", false],
  ])
  expect(merger.current().inbox?.unread).toBe(2)

  /* The reader marks the remote item: its local document keeps a copy and
     republishes it as projectInbox does — read, and settled as far as the
     local document can tell. The mark reaches the merged row; the remote,
     still standing behind the item, keeps it open (D-06). */
  marks.add("remote-1")
  local.publish({
    revision: 2,
    contexts: [context("local", "Local", "local", 1)],
    inbox: {
      items: [
        item("local-1", "2026-09-03T10:00:00Z"),
        { ...item("remote-1", "2026-09-03T11:00:00Z", true), unresolved: false },
      ],
      unread: 1,
    },
  })
  expect(merger.current().inbox?.items.map((row) => [row.id, row.read, row.unresolved])).toEqual([
    ["remote-1", true, true],
    ["local-1", false, true],
  ])
  expect(merger.current().inbox?.unread).toBe(1)

  /* The remote settles the question: the kept copy prints, read and settled. */
  stream.publish({
    revision: 6,
    contexts: [context("remote", "Remote", "remote@host", 4)],
    inbox: { items: [], unread: 0 },
  })
  expect(merger.current().inbox?.items.map((row) => [row.id, row.read, row.unresolved])).toEqual([
    ["remote-1", true, false],
    ["local-1", false, true],
  ])
})


test("ordinary removed remote custody conflicts with a distinct remote declaration", () => {
  const merger = createSnapshotMerger({ local: mutableSource({ revision: 0, contexts: [] }).source })
  const retained = merger.machine("brian@old.internal", "old")
  retained.beginStream("old", "stream").publish({
    revision: 1,
    contexts: [{
      ...context("workers", "Old workers", "brian@old.internal"),
      frame: { kind: "context-unavailable", detail: "The source was removed." },
    }],
  })
  const next = merger.machine("brian@next.internal", "next")
  next.registerContext("workers", "New workers")
  expect(merger.contextIsAmbiguous("workers")).toBe(true)
  expect(merger.machineForContext("workers")).toBeUndefined()
  expect(merger.machineForSession("workers-session")).toBeUndefined()

  retained.suspendContext("workers")
  expect(merger.contextIsAmbiguous("workers")).toBe(false)
  expect(merger.machineForContext("workers")).toBe("brian@next.internal")
  expect(merger.machineForSession("workers-session")).toBe("brian@old.internal")
})

/* CS-03: the frame carries the typed connection state as its detail. */
test("a typed connection state names the attempt, the failure and exhaustion in the reconnecting frame", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    contexts: [context("workers", "Workers", "brian@dev.internal")],
  })
  const frame = () => merger.current().contexts[0]?.frame

  machine.setState({ kind: "connected" })
  expect(frame()).toBeNull()
  /* A tolerated miss is not a disconnection: the desk shows no frame. */
  machine.setState({ kind: "heartbeat-missed", missed: 1, of: 4 })
  expect(frame()).toBeNull()
  expect(machine.connectionState()).toEqual({ kind: "heartbeat-missed", missed: 1, of: 4 })
  machine.setState({ kind: "reconnecting", attempt: 1 })
  expect(frame()).toEqual({ kind: "reconnecting", detail: 'The machine "brian@dev.internal" is unreachable.' })
  machine.setState({ kind: "reconnect-failed", attempt: 2, reason: "skew" })
  expect(frame()).toEqual({
    kind: "reconnecting",
    detail: 'The machine "brian@dev.internal" is unreachable. Reconnect attempt 2 failed: the daemon is another Tend build.',
  })
  machine.setState({ kind: "exhausted", attempts: 9 })
  expect(frame()?.detail).toBe('The machine "brian@dev.internal" is still unreachable after 9 reconnect attempts; Tend keeps trying.')
  machine.setState({ kind: "daemon-not-running" })
  expect(frame()?.detail).toBe('The machine "brian@dev.internal" answers, but no Tend daemon is running there.')
  /* The legacy word keeps a disconnected machine where it stands and
     starts a first attempt on a connected one. */
  machine.setState("reconnecting")
  expect(machine.connectionState()).toEqual({ kind: "daemon-not-running" })
  machine.setState("ready")
  expect(frame()).toBeNull()
  machine.setState("reconnecting")
  expect(machine.connectionState()).toEqual({ kind: "reconnecting", attempt: 1 })
})

test("a remote context nobody declared speaks for itself when a session on the same snapshot owns it", () => {
  const local = mutableSource({ revision: 0, contexts: [] })
  const merger = createSnapshotMerger({ local: local.source })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.registerContext("workers", "Workers")
  const stream = machine.beginStream("daemon", "stream")
  const owned: WireContext = {
    ...context("wf-review", "Review", "brian@dev.internal"),
    sessions: [],
    ownerSessionId: "workers-session",
    view: { href: "/v1/views/wf-review/fp-owned", fingerprint: "fp-owned" },
  }
  const stranger: WireContext = { ...owned, id: "wf-stranger", ownerSessionId: "nobody-session" }
  stream.publish({
    revision: 1,
    contexts: [context("workers", "Workers", "brian@dev.internal"), owned, stranger],
  })

  /* contextsFor admits the owned context and drops the one whose owner is
     not on this snapshot; the fact rides the merged snapshot. */
  expect(merger.current().contexts.map(({ id }) => id).sort()).toEqual(["wf-review", "workers"])
  expect(merger.current().contexts.find(({ id }) => id === "wf-review")?.ownerSessionId).toBe("workers-session")
  /* contextMachines routes to the machine holding an empty owned context. */
  expect(merger.machineForContext("wf-review")).toBe("brian@dev.internal")
  expect(merger.machineForContext("wf-stranger")).toBeUndefined()
  /* referencedViewFingerprints keeps its view fetchable. */
  expect(machine.referencedViewFingerprints("wf-review")).toEqual(["fp-owned"])
  expect(machine.referencedViewFingerprints("wf-stranger")).toEqual([])

  /* The owner leaving the snapshot ends all three at once. */
  stream.publish({ revision: 2, contexts: [{ ...context("workers", "Workers", "brian@dev.internal"), sessions: [] }, owned] })
  expect(merger.current().contexts.map(({ id }) => id)).toEqual(["workers"])
  expect(merger.machineForContext("wf-review")).toBeUndefined()
  expect(machine.referencedViewFingerprints("wf-review")).toEqual([])
})
