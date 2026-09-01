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

test("a Mac desktop sees remote contexts without publishing them through the Mac phone endpoint", () => {
  const document: StateDocument = {
    ...emptyStateDocument(),
    contexts: [context("on-the-mac")],
  }
  const projections = createDaemonSnapshotProjections({
    machineId: "local",
    documents: {
      current: () => document,
      subscribe: () => () => {},
    },
  })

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

  projections.mergedSnapshots?.stop()
})

test("a devbox publishes its owned contexts through its own phone endpoint", () => {
  const document: StateDocument = {
    ...emptyStateDocument(),
    contexts: [context("on-the-devbox")],
  }
  const projections = createDaemonSnapshotProjections({
    machineId: "brian@dev.internal",
    documents: {
      current: () => document,
      subscribe: () => () => {},
    },
  })

  expect(projections.desktop.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
  expect(projections.phone.current().contexts.map(({ id }) => id)).toEqual([
    "on-the-devbox",
  ])
  expect(projections.mergedSnapshots).toBeUndefined()
})
