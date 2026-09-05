import { expect, test } from "bun:test"

import { createDaemonSnapshotProjections } from "./daemon-snapshot-projections"
import {
  emptyStateDocument,
  type ContextRecord,
  type StateDocument,
  type WireContext,
} from "./state-document"

const context = (id: string): ContextRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const wireContext = (id: string): WireContext => ({
  ...context(id),
  sessions: [],
  frame: null,
})

/** Projections over one still document holding the named contexts. */
const projectionsFor = (machineId: string, ...contextIds: string[]) => {
  const document: StateDocument = {
    ...emptyStateDocument(),
    contexts: contextIds.map(context),
  }
  return createDaemonSnapshotProjections({
    machineId,
    documents: {
      current: () => document,
      subscribe: () => () => {},
    },
  })
}

test("a Mac desktop sees remote contexts without publishing them through the Mac phone endpoint", () => {
  const projections = projectionsFor("local", "on-the-mac")

  const devbox = projections.mergedSnapshots?.machine(
    "brian@dev.internal",
    "dev",
  )
  devbox?.registerContext("on-the-devbox", "on-the-devbox")
  devbox?.beginStream("daemon-dev", "stream-dev").publish({
    revision: 8,
    contexts: [wireContext("on-the-devbox")],
  })

  expect(projections.desktop.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-mac",
    "on-the-devbox",
  ])
  expect(projections.phone.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-mac",
  ])

  expect(projections.phone.current().machinePins).toEqual([
    { contextId: "on-the-mac", pinned: "local", declared: null },
  ])
  projections.mergedSnapshots?.declareMachines(new Map([["on-the-mac", "local"]]))
  expect(projections.phone.current().machinePins?.[0]?.declared).toBe("local")
  projections.mergedSnapshots?.stop()
})

test("a devbox publishes its owned contexts through its own phone endpoint", () => {
  const projections = projectionsFor("brian@dev.internal", "on-the-devbox")

  expect(projections.desktop.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
  expect(projections.phone.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
})

test("a hosting daemon's phone pins name its machine without adding pins to the inter-daemon stream", () => {
  const projections = projectionsFor("brian@dev.internal", "owned")

  expect(projections.phone.current().machinePins).toEqual([
    { contextId: "owned", pinned: "brian@dev.internal", declared: null },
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
    { contextId: "shared", pinned: "local", declared: "local" },
  ])

  const remote = projections.mergedSnapshots!.machine("brian@dev.internal", "dev")
  remote.registerContext("shared", "shared")
  expect(projections.phone.current().machinePins).toEqual([])
  expect(
    projections.phone.current().contexts.map((item) => ({ id: item.id, view: item.view })),
  ).toEqual([{ id: "shared", view: null }])

  unsubscribe()
  projections.mergedSnapshots!.stop()
})

test("the first phone snapshot identifies local ownership before discovery publishes declarations", () => {
  const projections = projectionsFor("local", "owned")

  expect(projections.phone.current().machinePins).toEqual([
    { contextId: "owned", pinned: "local", declared: null },
  ])
  projections.mergedSnapshots!.stop()
})
