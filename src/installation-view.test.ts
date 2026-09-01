import { expect, test } from "bun:test"

import { createInstallationView } from "./installation-view"
import type {
  WireContext,
  WireSession,
  WireSnapshot,
} from "./state-document"
import type { SnapshotSource } from "./snapshot-merge"

const session = (id: string, machine: string): WireSession => ({
  id,
  displayName: id,
  alive: true,
  machine,
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const context = (
  id: string,
  sessions: readonly WireSession[],
): WireContext => ({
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
      contexts: [
        context("local", [session("local-session", "local")]),
        context("shared", [session("shared-session", "local")]),
      ],
    }),
  })
  const devbox = view.machine("brian@dev.internal", "dev")
  devbox.registerContext("remote", "remote")
  devbox.registerContext("shared", "shared")
  devbox.beginStream("daemon-dev", "stream-dev").publish({
    revision: 9,
    contexts: [
      context("remote", [
        session("remote-session", "brian@dev.internal"),
      ]),
      context("shared", [
        session("shared-session", "brian@dev.internal"),
      ]),
    ],
  })

  expect(view.contextOwner("local")).toEqual({
    kind: "machine",
    machineId: "local",
  })
  expect(view.contextOwner("remote")).toEqual({
    kind: "machine",
    machineId: "brian@dev.internal",
  })
  expect(view.contextOwner("missing")).toEqual({ kind: "unknown" })
  expect(view.contextOwner("shared")).toEqual({ kind: "ambiguous" })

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
