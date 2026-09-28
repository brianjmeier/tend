import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
let expectedRuntimeCleanupFailure: Error | undefined
beforeRuntime(() => { runtime = createDaemonRuntime(); expectedRuntimeCleanupFailure = undefined })
afterRuntime(async () => {
  if (expectedRuntimeCleanupFailure === undefined) return runtime.dispose()
  const error = await runtime.dispose().then(() => undefined, error => error)
  expect(error).toBeInstanceOf(AggregateError)
  expect(error.errors).toContain(expectedRuntimeCleanupFailure)
})
import { afterEach, describe, expect, test } from "bun:test"
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  OWNED_REQUEST_SCOPE_MESSAGE,
  OWNED_CONTEXTS_PER_OWNER,
  type ContextHost,
  type SessionWiring,
} from "./context-hosting"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { unpinnedActivationMessage } from "../runtime/product-copy"
import { createProgramPreflight, type ProgramPreflight } from "./program-preflight"
import { MINIMUM_ZELLIJ_VERSION } from "../../../../packages/tend/src/terminals"
import { SHIPPED_AGENT_CATALOG } from "../../../../packages/tend/src/agents"
import type { Procedure } from "../transport/daemon-server"
import { startLoopHost } from "./loop-host"
import { openContextSourceFilesystem, type ContextSourceFilesystem } from "./context-source-filesystem"
import { contextChangeFiles, contextChangeLimits, createContextChangeLog, decodeShippedContextHistory, type ContextChangeLog } from "./context-change-log"
import * as sourceFilesystemModule from "./context-source-filesystem"
import type { AgentProgram, StationChange, StationChangeAuthor, StationLoadInput } from "../../../../packages/tend/src/index"
import {
  createRemoteContextCoordinator,
  type RemoteMachineGateway,
} from "../machines/remote-contexts"
import { createRemoteProcedureRouter } from "../machines/remote-routing"
import { createSessionHost, type ConversationCustody, type SessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { openGrantJournal } from "../sessions/grant-journal"
import { createSessionBoards } from "../sessions/session-boards"
import { repairStation } from "./station-repair"
import { createInstallationView } from "../bootstrap/installation-view"
import { projectSnapshot, type ContextRecord, type SessionRecord } from "../state/state-document"
import {
  openStateWriter,
  STATE_DOCUMENT_FILENAME,
  type StateWriter,
} from "../state/state-writer"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { MachineUnavailable } from "../machines/machine-failures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { Timers } from "../runtime/timers"
import {
  collectTestTransferSnapshot,
  createTestContextLoads,
  startTestHosting,
  testFingerprinter,
  type TestHostingOptions,
} from "../test-support/test-daemon"
type HostingOptions = TestHostingOptions
/** The one way this suite starts context hosting: the shared test factory
 *  (discovery in process, no background poll unless a case asks for one)
 *  on the test's runtime; everything else is the case's own. */
const startHosting = (options: Omit<TestHostingOptions, "runtime">) => startTestHosting({ runtime, ...options })
import { writeContextSourceBundle } from "../../../../tooling/build/context-source-bundle"

const running: Array<{ host: ContextHost; writer: StateWriter }> = []
const restores: Array<() => void> = []

afterEach(async () => {
  for (const { host, writer } of running.splice(0)) {
    await host.stop()
    await writer.close()
  }
  /* Only once every hosted station has stopped: a loop tick reads XDG_STATE_HOME afresh. */
  for (const restore of restores.splice(0)) restore()
})

/** Point the state root at a private directory until this test's hosts have stopped. */
const privateStateHome = (path: string) => {
  const previous = process.env.XDG_STATE_HOME
  process.env.XDG_STATE_HOME = path
  restores.push(() => {
    if (previous === undefined) delete process.env.XDG_STATE_HOME
    else process.env.XDG_STATE_HOME = previous
  })
}

const openWorld = async (
  extra: Pick<
    HostingOptions,
    "machinePins" | "loadContext" | "remoteContexts" | "ownedContextsPerOwner" | "programs"
  > & {
    native?: true
    grants?: true
  } = {},
) => {
  const { native, grants, ...hostingOptions } = extra
  const root = await mkdtemp(join(tmpdir(), "tend-hosting-"))
  const contextsRoot = join(root, "contexts")
  const nativeStationsRoot = join(root, "native")
  const stateDirectory = join(root, "state")
  await mkdir(contextsRoot, { recursive: true })
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
  const grantStore = grants === true ? await openSessionGrantStore({ path: join(stateDirectory, "session-grants.json") }) : undefined
  const grantJournal = grants === true ? await openGrantJournal({ path: join(stateDirectory, "grant-calls.json") }) : undefined
  const sessions = createSessionHost({ scope: runtime.scope("services"),
    writer,
    socketPath: join(root, "tend.sock"),
    ...(grantStore === undefined ? {} : { grantStore }),
    ...(grantJournal === undefined ? {} : { grantJournal }),
  })
  let contextLoads: ReturnType<typeof createTestContextLoads> | undefined
  const host = startHosting({
    contextsRoot,
    stateDirectory,
    writer,
    sessions,
    rehomeSessions: (from, to) => sessions.moveAll(from, to),
    ...(native === true
      ? {
          nativeStationsRoot,
          loadContext: (
            contextId: string,
            input: StationLoadInput,
            lease: import("../sessions/tend-handle").MutationLease,
            actor?: StationChangeAuthor,
          ) =>
            contextLoads === undefined
              ? Promise.reject(new Error("Context loading is unavailable during startup."))
              : contextLoads.load(
                  { kind: "context", contextId, ...(actor === undefined ? {} : { actor }) },
                  input,
                  lease,
                ),
        }
      : {}),
    ...hostingOptions,
  })
  sessions.wireHosting(host)
  if (native === true) {
    contextLoads = createTestContextLoads({ runtime, contextsRoot, stateDirectory, hosting: host })
  }
  running.push({ host, writer })
  return { contextsRoot, nativeStationsRoot, stateDirectory, writer, host, sessions, grantStore, grantJournal }
}

const openGatedWorld = async (remoteContexts?: HostingOptions["remoteContexts"], changes?: ContextChangeLog, openSourceFilesystem?: () => ContextSourceFilesystem) => {
  const root = await mkdtemp(join(tmpdir(), "tend-hosting-queued-"))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  await mkdir(contextsRoot, { recursive: true })
  const persistedWriter = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
  let gate:
    | {
        readonly entered: () => void
        readonly released: Promise<void>
      }
    | undefined
  const enterGate = async (): Promise<void> => {
    const held = gate
    gate = undefined
    if (held !== undefined) {
      held.entered()
      await held.released
    }
  }
  const writer: StateWriter = {
    current: persistedWriter.current,
    subscribe: persistedWriter.subscribe,
    close: persistedWriter.close,
    writeIfChanged: async (update, beforePublish) => {
      await enterGate()
      return persistedWriter.writeIfChanged(update, beforePublish)
    },
    write: async (update, beforePublish) => {
      await enterGate()
      return persistedWriter.write(update, beforePublish)
    },
  }
  const host = startHosting({
    contextsRoot,
    stateDirectory,
    writer,
    remoteContexts,
    changes,
    openSourceFilesystem,
  })
  running.push({ host, writer })
  return {
    contextsRoot,
    stateDirectory,
    writer,
    host,
    holdNextWrite: () => {
      let noteEntered!: () => void
      let release!: () => void
      const entered = new Promise<void>((resolve) => {
        noteEntered = resolve
      })
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      gate = { entered: noteEntered, released }
      return { entered, release }
    },
  }
}

const openFaultWorld = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-hosting-fault-"))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  await mkdir(contextsRoot, { recursive: true })
  const publicationFailures: unknown[] = []
  const writer = await openStateWriter({ scope: runtime.scope("writer"),
    stateDirectory,
    onPublicationFailure: (error) => publicationFailures.push(error),
  })
  const realSessions = createSessionHost({ scope: runtime.scope("services"),
    writer,
    socketPath: join(root, "tend.sock"),
  })
  let fault: "register" | "unregister" | "loop-setup" | "loop-start" | null =
    null
  const sessions: SessionWiring = {
    verbsFor: realSessions.verbsFor,
    prepareAdapterRegistry: (update, document) => {
      if (fault === "register" && update.replacements.length > 0) {
        throw new Error("register boundary failed")
      }
      if (fault === "unregister" && update.removeContextIds.length > 0) {
        throw new Error("unregister boundary failed")
      }
      return realSessions.prepareAdapterRegistry(update, document)
    },
  }
  const host = startHosting({
    contextsRoot,
    stateDirectory,
    writer,
    sessions,
    prepareLoopHost: (options) => {
      if (fault === "loop-setup") throw new Error("loop setup failed")
      const host = startLoopHost(options)
      return {
        host,
        prepareStart: () => {
          if (fault === "loop-start") {
            throw new Error("loop start preparation failed")
          }
          return host.start
        },
      }
    },
  })
  running.push({ host, writer })
  return {
    contextsRoot,
    writer,
    host,
    publicationFailures,
    failAt: (next: typeof fault) => {
      fault = next
    },
  }
}

/** A working context whose loop draws a mark every pass. */
const contextSource = (id: string, title: string, mark: string) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  loop: {
    every: "30s",
    async run(tend) {
      await tend.draw({ mark: ${JSON.stringify(mark)} })
    },
  },
})
`

const staticContextSource = (id: string, title: string) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
})
`

const sshContextSource = (id: string, title: string, host: string) => `
import { defineContext, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: ssh({ host: ${JSON.stringify(host)}, terminal }),
})
`

const actionContextSource = (
  id: string,
  title: string,
  answer: string,
  loop = "",
) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  actions: {
    version: {
      description: "Answer the active version",
      input: {},
      async run() { return { answer: ${JSON.stringify(answer)} } },
    },
  },
  ${loop}
})
`

const managedLoopContextSource = (
  id: string,
  title: string,
  symbol: string,
) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  loop: {
    every: "30s",
    async run(tend) {
      try {
        await tend.manage(() => (globalThis as any)[Symbol.for(${JSON.stringify(symbol)})]())
      } catch {}
      await tend.draw({ stale: true })
    },
  },
})
`

const writeContextDirectory = async (
  contextsRoot: string,
  name: string,
  source: string,
) => {
  const directory = join(contextsRoot, name)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.context.ts"), source)
  return directory
}

const contextsOf = (writer: StateWriter): ContextRecord[] =>
  writer.current().contexts

const boardRect = (id: string) => ({ id, kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: id })

const sessionsOf = (writer: StateWriter, contextId: string) =>
  contextsOf(writer).find((context) => context.id === contextId)?.sessions ?? []

const boardsOf = (writer: StateWriter, contextId: string) =>
  contextsOf(writer).find((context) => context.id === contextId)?.boards

const repairSession = (id: string): SessionRecord => ({
  id,
  displayName: "Fix fresh-typo",
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: "tok-repair",
  launch: { executable: "pi" },
  card: { context: null, agent: null },
  run: {
    kind: "conversation",
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  },
})

test("a refused transfer graph is isolated at boot and after activation, then recovers", async () => {
  const { host, writer, contextsRoot, sessions } = await openWorld()
  await writeFile(join(contextsRoot, "outside.ts"), "export const value = 1")
  const good = contextSource("healthy", "Healthy", "good")
  const source = contextSource("broken", "Repaired", "repaired")
  await writeContextDirectory(contextsRoot, "healthy", good)
  const directory = await writeContextDirectory(contextsRoot, "broken", 'import "../outside"\n' + source)
  await host.reconcileBeforeServing()
  await host.tick()
  expect(contextsOf(writer).find(c => c.id === "healthy")?.title).toBe("Healthy")
  expect(contextsOf(writer).find(c => c.id === "dir:broken")).toMatchObject({
    title: "broken", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }],
  })
  await writeContextDirectory(contextsRoot, "healthy", contextSource("healthy", "Healthy reloaded", "new"))
  await host.tick()
  await host.reload("healthy")
  expect(contextsOf(writer).find(c => c.id === "healthy")?.title).toBe("Healthy reloaded")
  await writeFile(join(directory, "tend.context.ts"), source)
  await host.tick()
  expect(contextsOf(writer).some(c => c.id === "dir:broken")).toBe(false)
  expect(contextsOf(writer).find(c => c.id === "broken")?.conditions).toEqual([])
  const session = await sessions.verbsFor("broken").spawn({ displayName: "retained", launch: { executable: "fake" } })
  const active = contextsOf(writer).find(c => c.id === "broken")!
  await writeFile(join(directory, "tend.context.ts"), 'import "../outside"\n' + source)
  await host.tick()
  const failed = contextsOf(writer).find(c => c.id === "broken")!
  expect(failed.sessions.map(s => s.id)).toContain(session.id)
  expect(failed.view).toEqual(active.view)
  expect(host.declaredFacts("broken")).toEqual({ machine: "local", terminal: "fake" })
  expect(failed.conditions).toContainEqual({ kind: "reload-failing", detail: expect.stringContaining("outside that context") })
  await writeFile(join(directory, "tend.context.ts"), source)
  await host.tick()
  expect(contextsOf(writer).find(c => c.id === "broken")?.conditions).toEqual([])
})

test("remote transfer preparation failure keeps a local activation until a valid handoff", async () => {
  let breakCollection = true
  let syncs = 0
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
    syncContext: async (input, beforeSync) => {
      if (breakCollection) await writeFile(join(input.directory, "tend.context.ts"),
        'import "../outside"\n' + sshContextSource("changing", "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      await beforeSync?.()
      expect(world.host.declaredFacts("changing")).toBeUndefined()
      syncs++
    },
    releaseContext: async () => {}, removeContext: async () => true,
    setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.contextsRoot, "outside.ts"), "export const value = 1")
  await writeContextDirectory(world.contextsRoot, "healthy", staticContextSource("healthy", "Healthy"))
  const localSource = actionContextSource("changing", "Local", "last good")
  const directory = await writeContextDirectory(world.contextsRoot, "changing", localSource)
  await world.host.tick()
  const pinPath = join(world.contextsRoot, "..", "state", "context-pins", "changing", "pin.json")
  const pin = await readFile(pinPath, "utf8")
  await writeFile(join(directory, "tend.context.ts"), sshContextSource("changing", "Remote", "isolated"))
  await world.host.tick()
  expect(syncs).toBe(0)
  expect(await readFile(pinPath, "utf8")).toBe(pin)
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  expect(contextsOf(world.writer).find(c => c.id === "changing")).toMatchObject({
    title: "Local", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }],
  })
  expect(world.host.declaredFacts("healthy")).toBeDefined()
  breakCollection = false
  await writeFile(join(directory, "tend.context.ts"), "export default { broken syntax")
  await world.host.tick()
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  await writeFile(join(directory, "tend.context.ts"), localSource)
  await world.host.tick()
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  expect(contextsOf(world.writer).find(c => c.id === "changing")?.conditions).toEqual([])
  await writeFile(join(directory, "tend.context.ts"), sshContextSource("changing", "Remote", "isolated"))
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(world.host.declaredFacts("changing")).toBeUndefined()
  // Assert the completed handoff; this cap only bounds a stalled runner.
}, 30_000)

test("the sync carries the owner's reading of a publishable tree and none for a tree with a symlink inside; inspectSource says which; an unchanged tree is read once across ticks, a changed one again", async () => {
  const shipped: Array<{ directoryName: string; source?: { destinationName: string; sourceDigest: string; manifest: { files: readonly { path: string }[] } } }> = []
  /* The real adapter, counting whole-tree readings. */
  let treeReads = 0
  const countingFilesystem = (): ContextSourceFilesystem => {
    const real = openContextSourceFilesystem()
    return { ...real, inspectTree: (directory) => { treeReads += 1; return real.inspectTree(directory) } }
  }
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
    syncContext: async input => { shipped.push({ directoryName: input.directoryName, ...(input.source ? { source: input.source } : {}) }) },
    releaseContext: async () => {}, removeContext: async () => true,
    setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  }, undefined, countingFilesystem)
  await writeContextDirectory(world.contextsRoot, "plain", sshContextSource("plain", "Plain", "isolated"))
  const linked = await writeContextDirectory(world.contextsRoot, "linked", sshContextSource("linked", "Linked", "isolated"))
  await mkdir(join(world.contextsRoot, "..", "lib"))
  await symlink(join(world.contextsRoot, "..", "lib"), join(linked, "lib"))
  await world.host.tick()
  const firstDigest = shipped.find(s => s.directoryName === "plain")!.source!.sourceDigest
  expect(shipped.find(s => s.directoryName === "plain")?.source).toMatchObject({ destinationName: "plain", sourceDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    manifest: { files: [{ path: "tend.context.ts" }] } })
  expect(shipped.find(s => s.directoryName === "linked")).toEqual({ directoryName: "linked" })
  expect(await world.host.inspectSource({ contextId: "plain" })).toMatchObject({ status: "ready", directoryName: "plain",
    source: { sourceDigest: shipped.find(s => s.directoryName === "plain")!.source!.sourceDigest } })
  expect(await world.host.inspectSource({ contextId: "linked" })).toMatchObject({ status: "unavailable", reason: expect.stringContaining("is not publishable") })
  expect(await world.host.inspectSource({ contextId: "nobody" })).toEqual({ status: "unavailable", reason: 'no running context "nobody"' })
  /* The reading is taken once per fingerprint: another tick ships the same reading without touching the plain tree — the one read is the linked tree, unpublishable and tried again; a rewrite reads plain again. */
  const readsAfterFirstTick = treeReads
  shipped.splice(0)
  await world.host.tick()
  expect(shipped.find(s => s.directoryName === "plain")?.source).toMatchObject({ destinationName: "plain", sourceDigest: firstDigest })
  expect(treeReads - readsAfterFirstTick).toBe(1)
  await writeFile(join(world.contextsRoot, "plain", "tend.context.ts"), sshContextSource("plain", "Plain again", "isolated"))
  shipped.splice(0)
  await world.host.tick()
  expect(treeReads).toBeGreaterThan(readsAfterFirstTick)
  expect(shipped.find(s => s.directoryName === "plain")?.source?.sourceDigest).not.toBe(firstDigest)
})

test("the sync carries the context's change log bounded to what a hosting daemon accepts: a log past the wire cap ships its newest entries and its first, decodable on the other side", async () => {
  const shipped: Array<{ directoryName: string; history?: readonly StationChange[] }> = []
  const stateDirectory = join(await mkdtemp(join(tmpdir(), "tend-hosting-changes-")), "state")
  const changes = createContextChangeLog({ scope: runtime.scope("services"), stateDirectory })
  const paths = (prefix: string) => Array.from({ length: contextChangeLimits.listedPaths }, (_, index) => `${prefix}/shared-module-with-a-long-descriptive-name-${String(index).padStart(3, "0")}.ts`)
  const manifestOf = (prefix: string, sha: string) => ({ version: 1 as const, files: [...paths(prefix), "tend.context.ts"].map(path => ({ path, byteLength: 1, sha256: sha.repeat(64) })) })
  /* A full window plus the first entry, every entry at its per-entry
     bounds, adopted in one write — the entries `record` would have written
     one by one (the log's own windowing is context-change-log.test's). */
  const files = contextChangeFiles(manifestOf("before", "a"), manifestOf("after", "b"))
  const newestFirst = Array.from({ length: contextChangeLimits.recent + 1 }, (_, index): StationChange => {
    const ordinal = contextChangeLimits.recent - index
    return { at: new Date(Date.UTC(2026, 8, 18, 12) + ordinal * 60_000).toISOString(), requestId: `replace-${ordinal}`, contextId: "plain",
      from: "a".repeat(64), to: "b".repeat(64), files, author: { kind: "session", id: "wf-1", machine: "local" },
      subject: `Change ${ordinal}`, body: "w".repeat(contextChangeLimits.bodyBytes) }
  })
  await changes.receive("plain", newestFirst)
  const log = await changes.history("plain")
  expect(log).toEqual(newestFirst)
  expect(Buffer.byteLength(JSON.stringify(log))).toBeGreaterThan(contextChangeLimits.shippedBytes)
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
    syncContext: async input => { shipped.push({ directoryName: input.directoryName, ...(input.history ? { history: input.history } : {}) }) },
    releaseContext: async () => {}, removeContext: async () => true,
    setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  }, changes)
  await writeContextDirectory(world.contextsRoot, "plain", sshContextSource("plain", "Plain", "isolated"))
  await world.host.tick()
  const history = shipped.find(s => s.directoryName === "plain")!.history!
  expect(history.length).toBeLessThan(log.length)
  expect(Buffer.byteLength(JSON.stringify(history))).toBeLessThanOrEqual(contextChangeLimits.shippedBytes)
  expect(history.slice(0, -1)).toEqual(log.slice(0, history.length - 1))
  expect(history.at(-1)).toEqual(log.at(-1))
  expect(decodeShippedContextHistory(JSON.parse(JSON.stringify(history)), "plain")).toEqual(history)
})

test("a failed first remote preparation remains identifiable and retries without a restart", async () => {
  let breakCollection = true
  let syncs = 0
  const failures: Array<string | null> = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
    syncContext: async input => {
      if (breakCollection) await writeFile(join(input.directory, "tend.context.ts"),
        'import "../outside"\n' + sshContextSource("remote", "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      syncs++
    },
    releaseContext: async () => {}, removeContext: async () => { throw new Error("Must retain remote ownership") },
    setReloadFailure: (_id, detail) => { failures.push(detail) },
    setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.contextsRoot, "outside.ts"), "export const value = 1")
  await writeContextDirectory(world.contextsRoot, "healthy", staticContextSource("healthy", "Healthy"))
  const source = sshContextSource("remote", "Remote", "isolated")
  const directory = await writeContextDirectory(world.contextsRoot, "remote-dir", source)
  await world.host.tick()
  expect(syncs).toBe(0)
  expect(contextsOf(world.writer).find(c => c.id === "dir:remote-dir")).toMatchObject({
    title: "remote-dir", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }],
  })
  breakCollection = false
  await writeFile(join(directory, "tend.context.ts"), source)
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(contextsOf(world.writer).some(c => c.id === "dir:remote-dir")).toBe(false)
  await writeFile(join(directory, "tend.context.ts"), 'import "../outside"\n' + source)
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(failures.at(-1)).toContain("outside that context")
  expect(world.host.declaredFacts("healthy")).toBeDefined()
  await writeFile(join(directory, "tend.context.ts"), source)
  await world.host.tick()
  expect(syncs).toBe(2)
  expect(failures.at(-1)).toBeNull()
})

test("boot restores the last-good controller, view and session when current source cannot be fingerprinted", async () => {
  const { host, writer, contextsRoot, stateDirectory, sessions } = await openWorld()
  await writeFile(join(contextsRoot, "outside.ts"), "export const value = 1")
  const source = actionContextSource("retained", "Retained", "pinned")
  const directory = await writeContextDirectory(contextsRoot, "retained-dir", source)
  await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>last good view</p> }")
  await host.tick()
  const session = await sessions.verbsFor("retained").spawn({ displayName: "Retained session", launch: { executable: "fake" } })
  const view = contextsOf(writer)[0]!.view!
  await writeFile(join(directory, "tend.context.ts"), 'import "../outside"\n' + source)
  await closeWorld(host, writer)
  const restarted = await restartWorld({ contextsRoot, stateDirectory })
  await restarted.host.reconcileBeforeServing()
  await restarted.host.tick()
  const context = contextsOf(restarted.writer).find(c => c.id === "retained")!
  expect(context.view).toEqual(view)
  expect(context.sessions.map(s => s.id)).toEqual([session.id])
  expect(context.conditions).toEqual([{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }])
  expect(await restarted.host.invokeAction("retained", "version", {})).toEqual({ answer: "pinned" })
  expect(restarted.host.views.get("retained", view.fingerprint)).toContain("last good view")
  await writeFile(join(directory, "tend.context.ts"), source)
  await restarted.host.tick()
  expect(contextsOf(restarted.writer).find(c => c.id === "retained")?.conditions).toEqual([])
})

test("a remote identity replacement proves its transfer before retiring the previous owner", async () => {
  let active: string | undefined
  let breakCollection = false
  const removed: string[] = []
  const failures: Array<{ id: string; detail: string | null }> = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => active ? { contextId: active } : undefined,
    ownershipClaims: () => active ? [{ contextId: active, sourceName: "remote-dir", host: "dev-box" }] : [],
    syncContext: async (input, beforeSync) => {
      if (breakCollection) await writeFile(join(input.directory, "tend.context.ts"),
        'import "../outside"\n' + sshContextSource(input.contextId, "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      if (await beforeSync?.() === false) return
      active = input.contextId
    },
    releaseContext: async () => {}, removeContext: async id => { removed.push(id); active = undefined; return true },
    setReloadFailure: (id, detail) => { failures.push({ id, detail }) },
    setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.contextsRoot, "outside.ts"), "export const value = 1")
  const directory = await writeContextDirectory(world.contextsRoot, "remote-dir", sshContextSource("old", "Remote", "isolated"))
  await world.host.tick()
  breakCollection = true
  const replacement = sshContextSource("replacement", "Remote", "isolated")
  await writeFile(join(directory, "tend.context.ts"), replacement)
  await world.host.tick()
  expect(active).toBe("old")
  expect(removed).toEqual([])
  expect(failures.at(-1)).toEqual({ id: "old", detail: expect.stringContaining("outside that context") })
  breakCollection = false
  await writeFile(join(directory, "tend.context.ts"), replacement)
  await world.host.tick()
  expect(active).toBe("replacement")
  expect(removed).toEqual(["old"])
})

test("an unreadable context source stays framed and retains its activation while healthy contexts run", async () => {
  const { contextsRoot, host, writer } = await openWorld()
  await writeContextDirectory(contextsRoot, "healthy", staticContextSource("healthy", "Healthy"))
  const directory = await writeContextDirectory(contextsRoot, "unreadable", actionContextSource("unreadable", "Retained", "last good"))
  const entry = join(directory, "tend.context.ts")
  await host.tick()
  try {
    await chmod(entry, 0o000)
    await host.tick()
    expect(contextsOf(writer).find(c => c.id === "unreadable")?.conditions[0]?.kind).toBe("reload-failing")
    expect(await host.invokeAction("unreadable", "version", {})).toEqual({ answer: "last good" })
    await chmod(entry, 0o600)
    await chmod(directory, 0o000)
    await host.tick()
    expect(contextsOf(writer).find(c => c.id === "unreadable")?.conditions[0]?.kind).toBe("reload-failing")
    expect(host.declaredFacts("healthy")).toBeDefined()
  } finally {
    await chmod(directory, 0o700)
    await chmod(entry, 0o600)
  }
  await host.tick()
  expect(contextsOf(writer).find(c => c.id === "unreadable")?.conditions).toEqual([])
})

test("one prepared remote handoff cannot erase another context's unprepared last-good draw", async () => {
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
    syncContext: async (input, beforeSync) => {
      if (input.contextId === "zulu") {
        expect(contextsOf(world.writer).find(c => c.id === "zulu")?.draw).toEqual({ retained: true })
        await writeFile(join(input.directory, "tend.context.ts"), 'import "../outside"\n' + sshContextSource("zulu", "Remote", "isolated"))
      }
      await collectTestTransferSnapshot(input.directory, runtime)
      await beforeSync?.()
    },
    releaseContext: async () => {}, removeContext: async () => true,
    setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.contextsRoot, "outside.ts"), "export const value = 1")
  for (const id of ["alpha", "zulu"]) await writeContextDirectory(world.contextsRoot, id, staticContextSource(id, "Local"))
  await world.host.tick()
  await world.host.drawContext("zulu", { retained: true })
  for (const id of ["alpha", "zulu"]) await writeContextDirectory(world.contextsRoot, id, sshContextSource(id, "Remote", "isolated"))
  await world.host.tick()
  expect(contextsOf(world.writer).find(c => c.id === "zulu")).toMatchObject({
    title: "Local", draw: { retained: true },
    conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }],
  })
})

test.each(["pre-wire", "tick"])("%s boot retains a prior local pin until the first remote transfer is prepared", async mode => {
  const world = await openWorld()
  const localSource = actionContextSource("retained", "Local", "pinned")
  const directory = await writeContextDirectory(world.contextsRoot, "retained", localSource)
  await writeFile(join(world.contextsRoot, "outside.ts"), "export const value = 1")
  await world.host.tick()
  await world.host.drawContext("retained", { pinned: true })
  await closeWorld(world.host, world.writer)
  const remoteSource = sshContextSource("retained", "Remote", "isolated")
  await writeFile(join(directory, "tend.context.ts"), remoteSource)
  let breakCollection = true
  const restarted = await restartWorld({ contextsRoot: world.contextsRoot, stateDirectory: world.stateDirectory,
    remoteContexts: {
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
      syncContext: async (input, beforeSync) => {
        if (breakCollection) await writeFile(join(directory, "tend.context.ts"), 'import "../outside"\n' + remoteSource)
        await collectTestTransferSnapshot(input.directory, runtime)
        await beforeSync?.()
      },
      releaseContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    },
  })
  if (mode === "pre-wire") await restarted.host.reconcileBeforeServing()
  await restarted.host.tick()
  expect(await restarted.host.invokeAction("retained", "version", {})).toEqual({ answer: "pinned" })
  expect(contextsOf(restarted.writer).find(c => c.id === "retained")).toMatchObject({
    title: "Local", draw: { pinned: true },
    conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that context") }],
  })
  breakCollection = false
  await writeFile(join(directory, "tend.context.ts"), remoteSource)
  await restarted.host.tick()
  expect(restarted.host.declaredFacts("retained")).toBeUndefined()
})

const closeWorld = async (host: ContextHost, writer: StateWriter) => {
  await host.stop()
  await writer.close()
  const index = running.findIndex((world) => world.host === host)
  if (index >= 0) running.splice(index, 1)
}

const restartWorld = async (input: {
  contextsRoot: string
  stateDirectory: string
  remoteContexts?: HostingOptions["remoteContexts"]
}) => {
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: input.stateDirectory })
  const host = startHosting({
    contextsRoot: input.contextsRoot,
    stateDirectory: input.stateDirectory,
    writer,
    remoteContexts: input.remoteContexts,
  })
  running.push({ host, writer })
  return { host, writer }
}

const eventually = async (check: () => void): Promise<void> => {
  for (;;) {
    try {
      check()
      return
    } catch {
      await Bun.sleep(15)
    }
  }
}

describe("the walking skeleton", () => {
  test("one context file on disk renders on the board, loop running", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("pr-babysitters")
    expect(context.title).toBe("PR Babysitters")
    expect(context.pendingVersion).toBeNull()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
  })

  test("an unchanged reconcile publishes no revision", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers"),
    )
    await host.tick()
    const revision = writer.current().revision
    let publications = 0
    const unsubscribe = writer.subscribe(() => {
      publications += 1
    })

    await host.tick()

    unsubscribe()
    expect(writer.current().revision).toBe(revision)
    expect(publications).toBe(0)
  })

  test("a restart keeps the activated controller and view pinned while the disk pair stands pending", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      actionContextSource("workers", "Workers", "pinned"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>pinned view</p> }`,
    )
    await host.tick()
    const pinnedFingerprint = contextsOf(writer)[0].view!.fingerprint
    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource("workers", "Workers", "disk"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>disk view</p> }`,
    )
    await closeWorld(host, writer)

    const restarted = await restartWorld({ contextsRoot, stateDirectory })
    await restarted.host.tick()

    expect(contextsOf(restarted.writer)[0].view?.fingerprint).toBe(
      pinnedFingerprint,
    )
    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "pinned",
    })
    expect(contextsOf(restarted.writer)[0].pendingVersion?.fingerprint).not.toBe(
      pinnedFingerprint,
    )
    expect(contextsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
    expect(restarted.host.views.get("workers", pinnedFingerprint)).toContain(
      "pinned view",
    )
  })

  test("a missing prior pin activates the disk pair behind an honest frame", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      actionContextSource("workers", "Workers", "pinned"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource("workers", "Workers", "disk"),
    )
    await closeWorld(host, writer)
    await rm(join(stateDirectory, "context-pins", "workers"), {
      recursive: true,
      force: true,
    })

    const restarted = await restartWorld({ contextsRoot, stateDirectory })
    await restarted.host.tick()

    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "disk",
    })
    expect(contextsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail:
        unpinnedActivationMessage("missing"),
    })
    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource("workers", "Workers", "reloaded"),
    )
    await restarted.host.tick()
    await restarted.host.reload("workers")
    expect(contextsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a pin from a different Tend activates the disk pair behind an honest frame", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      actionContextSource("workers", "Workers", "pinned"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource("workers", "Workers", "disk"),
    )
    await closeWorld(host, writer)
    const pinPath = join(stateDirectory, "context-pins", "workers", "pin.json")
    const pin = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(pinPath, JSON.stringify({ ...pin, buildId: "0.0.0-other" }))

    const restarted = await restartWorld({ contextsRoot, stateDirectory })
    await restarted.host.tick()

    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "disk",
    })
    expect(contextsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail:
        unpinnedActivationMessage("different-build"),
    })
  })

  test("a version bump over unchanged files re-pins at boot, and the frame leaves with the next pass", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers"),
    )
    await host.tick()
    await closeWorld(host, writer)
    /* What a version bump leaves on disk: the same files, and a receipt from
       the Tend that is gone (ledger 292). */
    const pinPath = join(stateDirectory, "context-pins", "workers", "pin.json")
    const pin = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(pinPath, JSON.stringify({ ...pin, buildId: "0.0.0-other" }))

    const restarted = await restartWorld({ contextsRoot, stateDirectory })
    await restarted.host.tick()

    /* The boot activates the disk pair and writes this build's receipt for
       it, so the frame it published speaks for that one pass. */
    expect(JSON.parse(await readFile(pinPath, "utf8"))).toMatchObject({
      buildId: TEND_BUILD_ID,
      fingerprint: pin.fingerprint,
    })
    expect(contextsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail: unpinnedActivationMessage("different-build"),
    })

    await restarted.host.tick()

    expect(contextsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a first activation writes its local receipt without an unpinned frame", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers"),
    )
    await host.tick()

    expect(
      JSON.parse(
        await readFile(
          join(stateDirectory, "context-pins", "workers", "pin.json"),
          "utf8",
        ),
      ),
    ).toMatchObject({ buildId: TEND_BUILD_ID })
    expect(contextsOf(writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a reload of the version already running re-pins it for this build", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>workers</p> }`,
    )
    await host.tick()
    const fingerprint = contextsOf(writer)[0].view!.fingerprint
    /* A receipt another Tend left behind under the pair that is running. */
    const pinPath = join(stateDirectory, "context-pins", "workers", "pin.json")
    const pin = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(pinPath, JSON.stringify({ ...pin, buildId: "0.0.0-other" }))

    expect(await host.reload("workers", fingerprint)).toMatchObject({
      fingerprint,
    })

    expect(JSON.parse(await readFile(pinPath, "utf8"))).toMatchObject({
      buildId: TEND_BUILD_ID,
      fingerprint,
    })
  })

  test("a failed reload leaves the prior activated receipt in place", async () => {
    const { contextsRoot, stateDirectory, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers"),
    )
    await host.tick()
    const pinPath = join(stateDirectory, "context-pins", "workers", "pin.json")
    const prior = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(join(directory, "tend.context.ts"), `throw new Error("broken")`)

    await host.tick()

    expect(JSON.parse(await readFile(pinPath, "utf8")).fingerprint).toBe(
      prior.fingerprint,
    )
  })

  test("a passing edit stands ready until explicit reload swaps the running version", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "The Babysitters", "v2"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("PR Babysitters")
    expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()
    const pendingFingerprint = contextsOf(writer)[0].pendingVersion!.fingerprint

    const receipt = await host.reload("pr-babysitters", pendingFingerprint)
    expect(receipt).toEqual({
      fingerprint: pendingFingerprint,
      revision: writer.current().revision,
    })
    expect(contextsOf(writer)[0].title).toBe("The Babysitters")
    expect(contextsOf(writer)[0].pendingVersion).toBeNull()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2" })
    })
  })

  test("a replay for the active fingerprint leaves a newer ready pair pending", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      staticContextSource("workers", "Workers two"),
    )
    await host.tick()
    const acceptedFingerprint = contextsOf(writer)[0].pendingVersion!.fingerprint
    const accepted = await host.reload("workers", acceptedFingerprint)
    expect(accepted.fingerprint).toBe(acceptedFingerprint)

    await writeFile(
      join(directory, "tend.context.ts"),
      staticContextSource("workers", "Workers three"),
    )
    await host.tick()
    const newerFingerprint = contextsOf(writer)[0].pendingVersion!.fingerprint
    const revision = writer.current().revision

    expect(await host.reload("workers", acceptedFingerprint)).toEqual({
      fingerprint: acceptedFingerprint,
      revision,
    })
    expect(writer.current().revision).toBe(revision)
    expect(contextsOf(writer)[0]).toMatchObject({
      title: "Workers two",
      pendingVersion: { fingerprint: newerFingerprint },
    })

    const retained = await host.reload(
      "workers",
      acceptedFingerprint,
      "already-active",
    )
    expect(retained).toEqual({
      fingerprint: acceptedFingerprint,
      revision: revision + 1,
    })
    expect(writer.current().invocations["already-active"]).toEqual({
      outcome: "result",
      result: retained,
    })
    expect(writer.current().retainedInvocations).toContain("already-active")
    expect(contextsOf(writer)[0]).toMatchObject({
      title: "Workers two",
      pendingVersion: { fingerprint: newerFingerprint },
    })
  })

  test("reload refuses when neither active nor ready matches the expected fingerprint", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers one"),
    )
    await host.tick()

    expect(
      await host
        .reload("workers", "not-the-active-fingerprint")
        .catch((error) => error.message),
    ).toBe('The context "workers" has no update ready to reload.')
  })

  test("concurrent per-context reloads preserve every accepted pair", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const workers = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers one", "workers-one"),
    )
    const planners = await writeContextDirectory(
      contextsRoot,
      "planners",
      contextSource("planners", "Planners one", "planners-one"),
    )
    await host.tick()

    await Promise.all([
      writeFile(
        join(workers, "tend.context.ts"),
        contextSource("workers", "Workers two", "workers-two"),
      ),
      writeFile(
        join(planners, "tend.context.ts"),
        contextSource("planners", "Planners two", "planners-two"),
      ),
    ])
    await host.tick()
    expect(contextsOf(writer).every((context) => context.pendingVersion)).toBe(
      true,
    )

    const pending = new Map(
      contextsOf(writer).map((context) => [
        context.id,
        context.pendingVersion!.fingerprint,
      ]),
    )
    const [workersReceipt, plannersReceipt] = await Promise.all([
      host.reload("workers", pending.get("workers"), "concurrent-workers"),
      host.reload("planners", pending.get("planners"), "concurrent-planners"),
    ])

    expect(
      contextsOf(writer).map(({ id, title, pendingVersion }) => ({
        id,
        title,
        pendingVersion,
      })),
    ).toEqual([
      { id: "planners", title: "Planners two", pendingVersion: null },
      { id: "workers", title: "Workers two", pendingVersion: null },
    ])
    expect(writer.current().invocations["concurrent-workers"]).toEqual({
      outcome: "result",
      result: workersReceipt,
    })
    expect(writer.current().invocations["concurrent-planners"]).toEqual({
      outcome: "result",
      result: plannersReceipt,
    })
    expect(writer.current().retainedInvocations).toEqual([
      "concurrent-workers",
      "concurrent-planners",
    ])
  })

  test("a persistence failure commits neither a retained receipt nor its activation", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      staticContextSource("workers", "Workers two"),
    )
    await host.tick()
    const pendingFingerprint = contextsOf(writer)[0].pendingVersion!.fingerprint
    const standingRevision = writer.current().revision
    // Block the replacement destination, independent of temporary filenames.
    const documentPath = join(stateDirectory, STATE_DOCUMENT_FILENAME)
    await rename(documentPath, `${documentPath}.saved`)
    await mkdir(documentPath)

    await expect(
      host.reload("workers", pendingFingerprint, "failed-persistence"),
    ).rejects.toThrow()

    expect(writer.current().revision).toBe(standingRevision)
    expect(contextsOf(writer)[0]).toMatchObject({
      title: "Workers one",
      pendingVersion: { fingerprint: pendingFingerprint },
    })
    expect(
      Object.hasOwn(writer.current().invocations, "failed-persistence"),
    ).toBe(false)
    expect(writer.current().retainedInvocations).not.toContain(
      "failed-persistence",
    )
  })

  test("stop drains a reload publication already queued behind the writer", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      staticContextSource("workers", "Workers two"),
    )
    await host.tick()

    const held = holdNextWrite()
    const reload = host.reload("workers")
    await held.entered
    let stopped = false
    const firstStop = host.stop()
    const secondStop = host.stop()
    const stopping = firstStop.then(() => {
      stopped = true
    })
    await Bun.sleep(0)

    expect(stopped).toBe(false)
    held.release()
    await reload
    await Promise.all([stopping, secondStop])
    expect(secondStop).toBe(firstStop)
    expect(contextsOf(writer)[0].title).toBe("Workers two")
  })

  test("stop drains a retained receipt publication for an already-active pair", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      staticContextSource("workers", "Workers one"),
    )
    await host.tick()
    const activeFingerprint = (await testFingerprinter(runtime)(directory))
      .whole

    const held = holdNextWrite()
    const replay = host.reload(
      "workers",
      activeFingerprint,
      "active-during-stop",
    )
    await held.entered
    let stopped = false
    const stopping = host.stop().then(() => {
      stopped = true
    })
    await Bun.sleep(0)

    expect(stopped).toBe(false)
    held.release()
    const receipt = await replay
    await stopping
    expect(writer.current().invocations["active-during-stop"]).toEqual({
      outcome: "result",
      result: receipt,
    })
  })

  test("stop closes new admission while admitted work drains", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      actionContextSource("workers", "Workers one", "one"),
    )
    await host.tick()
    await host.stop()
    const revision = writer.current().revision

    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource("workers", "Workers two", "two"),
    )
    await host.tick()
    expect(writer.current().revision).toBe(revision)
    await expect(
      host.reload("workers", "any-fingerprint"),
    ).rejects.toThrow('The context "workers" is not running.')
    await expect(
      host.invokeAction("workers", "version", {}),
    ).rejects.toThrow('The context "workers" is not running.')
    await expect(
      host.runArrival("workers", {
        id: "sess-1",
        displayName: "Session",
        alive: true,
      }),
    ).rejects.toThrow('The context "workers" is not running.')
  })

  test("stop joins every activation drain before reporting one loop failure", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-hosting-stop-failure-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const failure = new Error("alpha loop stop failed")
    expectedRuntimeCleanupFailure = failure
    let releaseBeta!: () => void
    const betaReleased = new Promise<void>((resolve) => {
      releaseBeta = resolve
    })
    const stopByContext = new Map<string, Promise<void>>()
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      prepareLoopHost: (options) => {
        const loop = {
          start: () => {},
          stop: () => {
            const existing = stopByContext.get(options.contextId)
            if (existing !== undefined) return existing
            const stopping =
              options.contextId === "alpha"
                ? Promise.reject(failure)
                : betaReleased
            stopByContext.set(options.contextId, stopping)
            return stopping
          },
          settled: async () => {},
        }
        return { host: loop, prepareStart: () => loop.start }
      },
    })
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("alpha", "Alpha", "one"),
    )
    await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("beta", "Beta", "two"),
    )
    await host.tick()

    try {
      let stopSettled = false
      const outcome = host.stop().then(
        () => ({ ok: true as const, error: undefined }),
        (error: unknown) => ({ ok: false as const, error }),
      ).finally(() => {
        stopSettled = true
      })
      await Bun.sleep(0)
      expect(stopSettled).toBe(false)

      releaseBeta()
      const stopped = await outcome
      expect(stopped.ok).toBe(false)
      expect(stopped.error).toBe(failure)
    } finally {
      releaseBeta()
      await host.stop().catch(() => undefined)
      await writer.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("removal retires managed work so a hung loop drains without a stale write", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const symbol = "tend.test.managed-removal"
    let started!: () => void
    const entered = new Promise<void>((resolve) => {
      started = resolve
    })
    let releaseResult!: () => void
    const result = new Promise<void>((resolve) => {
      releaseResult = resolve
    })
    let teardowns = 0
    Reflect.set(globalThis, Symbol.for(symbol), () => {
      started()
      return {
        result,
        teardown: () => {
          teardowns += 1
        },
      }
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      managedLoopContextSource("workers", "Workers", symbol),
    )

    try {
      await host.tick()
      await entered
      await rm(directory, { recursive: true })
      await host.tick()
      await eventually(() => expect(teardowns).toBe(1))
      await host.stop()
      expect(contextsOf(writer).some(({ id }) => id === "workers")).toBe(false)
    } finally {
      releaseResult()
      Reflect.deleteProperty(globalThis, Symbol.for(symbol))
    }
  })

  test("reload retires the old managed scope and gives the replacement a fresh one", async () => {
    const { contextsRoot, host } = await openWorld()
    const symbol = "tend.test.managed-reload"
    let starts = 0
    let teardowns = 0
    let releaseFirstTeardown!: () => void
    const firstTeardown = new Promise<void>((resolve) => {
      releaseFirstTeardown = resolve
    })
    Reflect.set(globalThis, Symbol.for(symbol), () => {
      starts += 1
      const sequence = starts
      return {
        result: new Promise<never>(() => {}),
        teardown: () => {
          teardowns += 1
          return sequence === 1 ? firstTeardown : undefined
        },
      }
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      managedLoopContextSource("workers", "Workers one", symbol),
    )

    try {
      await host.tick()
      await eventually(() => expect(starts).toBe(1))
      await writeFile(
        join(directory, "tend.context.ts"),
        managedLoopContextSource("workers", "Workers two", symbol),
      )
      await host.tick()
      let published = false
      const reloading = host.reload("workers").then(() => {
        published = true
      })
      await eventually(() => expect(published).toBe(true))

      await eventually(() => {
        expect(starts).toBe(2)
        expect(teardowns).toBe(1)
      })
      releaseFirstTeardown()
      await reloading
      await host.stop()
      expect(teardowns).toBe(2)
    } finally {
      releaseFirstTeardown()
      Reflect.deleteProperty(globalThis, Symbol.for(symbol))
    }
  })

  test("shutdown drains managed cleanup already retired by a completed reload", async () => {
    const { contextsRoot, host } = await openWorld()
    const symbol = "tend.test.managed-reload-shutdown"
    let starts = 0
    let teardowns = 0
    let releaseOldTeardown!: () => void
    const oldTeardown = new Promise<void>((resolve) => {
      releaseOldTeardown = resolve
    })
    Reflect.set(globalThis, Symbol.for(symbol), () => {
      starts += 1
      const sequence = starts
      return {
        result: new Promise<never>(() => {}),
        teardown: () => {
          teardowns += 1
          return sequence === 1 ? oldTeardown : undefined
        },
      }
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      managedLoopContextSource("workers", "Workers one", symbol),
    )

    try {
      await host.tick()
      await eventually(() => expect(starts).toBe(1))
      await writeFile(
        join(directory, "tend.context.ts"),
        managedLoopContextSource("workers", "Workers two", symbol),
      )
      await host.tick()
      await host.reload("workers")
      await eventually(() => {
        expect(starts).toBe(2)
        expect(teardowns).toBe(1)
      })

      let stopped = false
      const stopping = host.stop().then(() => {
        stopped = true
      })
      await expect(
        Promise.race([
          stopping.then(() => "stopped" as const),
          new Promise<"waiting">((resolve) =>
            setTimeout(() => resolve("waiting"), 0),
          ),
        ]),
      ).resolves.toBe("waiting")
      expect(teardowns).toBe(2)
      expect(stopped).toBe(false)

      releaseOldTeardown()
      await stopping
      expect(stopped).toBe(true)
    } finally {
      releaseOldTeardown()
      Reflect.deleteProperty(globalThis, Symbol.for(symbol))
    }
  })

  test("shutdown owns a replaced loop stop and reports its failure after it settles", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-hosting-retired-loop-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const retiredFailure = new Error("retired loop stop failed")
    expectedRuntimeCleanupFailure = retiredFailure
    let rejectRetired!: () => void
    const retiredStop = new Promise<void>((_resolve, reject) => {
      rejectRetired = () => reject(retiredFailure)
    })
    let created = 0
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      prepareLoopHost: () => {
        created += 1
        const sequence = created
        const loop = {
          start: () => {},
          stop: () => (sequence === 1 ? retiredStop : Promise.resolve()),
          settled: async () => {},
        }
        return { host: loop, prepareStart: () => loop.start }
      },
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers one", "one"),
    )

    try {
      await host.tick()
      await writeFile(
        join(directory, "tend.context.ts"),
        contextSource("workers", "Workers two", "two"),
      )
      await host.tick()
      await host.reload("workers")
      expect(created).toBe(2)

      let settled = false
      const stopping = host
        .stop()
        .then(
          () => ({ error: undefined }),
          (error: unknown) => ({ error }),
        )
        .finally(() => {
          settled = true
        })
      await Bun.sleep(0)
      expect(settled).toBe(false)

      rejectRetired()
      expect((await stopping).error).toBe(retiredFailure)
    } finally {
      rejectRetired()
      await host.stop().catch(() => undefined)
      await writer.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("shutdown triggers managed teardown before yielding and drains a hung result", async () => {
    const { contextsRoot, host } = await openWorld()
    const symbol = "tend.test.managed-shutdown"
    let started = false
    let teardowns = 0
    Reflect.set(globalThis, Symbol.for(symbol), () => {
      started = true
      return {
        result: new Promise<never>(() => {}),
        teardown: () => {
          teardowns += 1
        },
      }
    })
    await writeContextDirectory(
      contextsRoot,
      "workers",
      managedLoopContextSource("workers", "Workers", symbol),
    )

    try {
      await host.tick()
      await eventually(() => expect(started).toBe(true))
      const stopping = host.stop()
      expect(teardowns).toBe(1)
      await stopping
      expect(teardowns).toBe(1)
    } finally {
      Reflect.deleteProperty(globalThis, Symbol.for(symbol))
    }
  })

  test("a queued reload promotes its exact captured pair and leaves a newer passing pair pending", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha one"),
    )
    const blocker = await writeContextDirectory(
      contextsRoot,
      "blocker",
      staticContextSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await writeFile(
      join(blocker, "tend.view.tsx"),
      `export default function View() { return <p>blocker</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.context.ts"),
      staticContextSource("blocker", "Blocker two"),
    )
    await host.tick()
    const alphaTwo = contextsOf(writer).find(
      (context) => context.id === "alpha",
    )!.pendingVersion!.fingerprint

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha", alphaTwo, "queued-alpha-two")

    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("alpha", "Alpha three"),
    )
    const alphaThree = (
      await testFingerprinter(runtime)(alpha)
    ).whole
    const discovering = host.tick()
    expect(host.views.get("alpha", alphaThree)).toBeUndefined()

    held.release()
    await blockingReload
    const receipt = await alphaReload
    await discovering

    const current = contextsOf(writer).find((context) => context.id === "alpha")!
    expect(receipt.fingerprint).toBe(alphaTwo)
    expect(writer.current().invocations["queued-alpha-two"]).toEqual({
      outcome: "result",
      result: receipt,
    })
    expect(current.title).toBe("Alpha two")
    expect(current.pendingVersion).toEqual({ fingerprint: alphaThree })
  })

  test("a retained active identity with no sessions still blocks a differently named declaration", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const original = await writeContextDirectory(contextsRoot, "original", staticContextSource("shared", "Last good"))
    await host.tick()
    await writeFile(join(original, "tend.context.ts"), staticContextSource("renamed", "Pending identity"))
    await host.tick()
    await writeContextDirectory(contextsRoot, "competitor", staticContextSource("shared", "Competitor"))
    await host.tick()
    expect(contextsOf(writer).find(context => context.id === "shared")).toMatchObject({
      title: "Last good", sessions: [], conditions: [expect.objectContaining({ kind: "duplicate-id" })],
    })
    await expect(host.reload("shared")).rejects.toThrow('The context "shared" has duplicate declarations.')
  })

  test("a failed declaration retains its zero-session last-good identity against a competitor", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const original = await writeContextDirectory(contextsRoot, "original", staticContextSource("shared", "Last good"))
    await host.tick()
    await writeFile(join(original, "tend.context.ts"), 'throw new Error("broken source"); export default {}')
    await writeContextDirectory(contextsRoot, "competitor", staticContextSource("shared", "Competitor"))
    await host.tick()
    const shared = contextsOf(writer).find(context => context.id === "shared")!
    expect(shared.title).toBe("Last good")
    expect(shared.sessions).toEqual([])
    expect(shared.conditions.map(condition => condition.kind)).toEqual(["duplicate-id", "reload-failing"])
  })

  test("pre-wire reconciliation settles when root shutdown precedes the hosting phase", async () => {
    const { host } = await openGatedWorld()
    const releaseServices = Promise.withResolvers<void>()
    runtime.own(() => releaseServices.promise, "services")
    const disposing = runtime.dispose()
    let settled = false
    const reconciliation = host.reconcileBeforeServing().then(() => { settled = true })
    try {
      await Bun.sleep(0)
      expect(settled).toBe(true)
      await reconciliation
    } finally {
      releaseServices.resolve()
      await disposing
    }
  })

  test("root disposal owns a held reconciliation and refuses fresh hosting work", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    let reconciliations = 0
    const { host } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
      syncContext: async () => {}, releaseContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {},
      reconcileSources: async () => { reconciliations += 1; entered.resolve(); await release.promise },
    })
    const polling = host.tick()
    await entered.promise
    let disposed = false
    const disposing = runtime.dispose().then(() => { disposed = true })
    await Promise.resolve()
    try {
      expect(disposed).toBe(false)
      await host.tick()
      await expect(host.releaseMachinePin("late")).rejects.toThrow(/not held/)
      await expect(host.reload("late")).rejects.toThrow(/not running/)
    } finally { release.resolve() }
    await polling
    await disposing
    expect(reconciliations).toBe(1)
  })

  test("a queued local pair is not replaced by a later SSH declaration during claim refresh", async () => {
    let syncs = 0
    const { contextsRoot, writer, host, holdNextWrite } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
      syncContext: async () => { syncs += 1 }, releaseContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    })
    const alpha = await writeContextDirectory(contextsRoot, "alpha", staticContextSource("alpha", "One"))
    const blocker = await writeContextDirectory(contextsRoot, "blocker", staticContextSource("blocker", "One"))
    await host.tick()
    await writeFile(join(alpha, "tend.context.ts"), staticContextSource("alpha", "Captured local"))
    await writeFile(join(blocker, "tend.context.ts"), staticContextSource("blocker", "Two"))
    await host.tick()
    const fingerprint = contextsOf(writer).find(context => context.id === "alpha")!.pendingVersion!.fingerprint
    const held = holdNextWrite()
    const blocking = host.reload("blocker")
    await held.entered
    const reload = host.reload("alpha", fingerprint)
    await writeFile(join(alpha, "tend.context.ts"), sshContextSource("alpha", "Later remote", "dev-brian"))
    held.release()
    await blocking
    expect((await reload).fingerprint).toBe(fingerprint)
    expect(contextsOf(writer).find(context => context.id === "alpha")?.title).toBe("Captured local")
    expect(syncs).toBe(0)
  })

  test.each([false, true])("a queued reload refreshes durable claims without another poll (captured rename: %s)", async (renamed) => {
    const targetId = renamed ? "middle" : "alpha"
    let claims: Array<{ contextId: string; sourceName: string; host: string }> = []
    const { contextsRoot, writer, host, holdNextWrite } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => claims,
      syncContext: async () => {}, releaseContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    })
    const alpha = await writeContextDirectory(contextsRoot, "alpha", staticContextSource("alpha", "One"))
    const blocker = await writeContextDirectory(contextsRoot, "blocker", staticContextSource("blocker", "One"))
    await host.tick()
    await writeFile(join(alpha, "tend.context.ts"), staticContextSource(targetId, "Two"))
    await writeFile(join(blocker, "tend.context.ts"), staticContextSource("blocker", "Two"))
    await host.tick()
    const held = holdNextWrite()
    const blocking = host.reload("blocker")
    await held.entered
    const reload = host.reload("alpha").then(() => undefined, error => error)
    if (renamed) await writeFile(join(alpha, "tend.context.ts"), staticContextSource("newest", "Later source"))
    claims = [{ contextId: targetId, sourceName: "offline-remote", host: "dev-box" }]
    held.release()
    await blocking
    expect(await reload).toMatchObject({ message: `The context "${targetId}" has duplicate declarations.` })
    expect(contextsOf(writer).find(context => context.id === "alpha")?.title).toBe("One")
  })

  test.each([false, true])("a pin release owns its reconciliation after a coalesced poll (shutdown: %s)", async (shutdown) => {
    const entered = Promise.withResolvers<void>(), releasePass = Promise.withResolvers<void>()
    const releaseEntered = Promise.withResolvers<void>(), releasePin = Promise.withResolvers<void>()
    const events: string[] = []
    let held = false
    const { host } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
      syncContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {},
      reconcileSources: async () => {
        events.push("pass")
        if (!held) { held = true; entered.resolve(); await releasePass.promise }
      },
      releaseContext: async () => { events.push("release"); releaseEntered.resolve(); await releasePin.promise },
    })
    const polling = host.tick()
    await entered.promise
    expect(host.tick()).toBe(polling)
    const releasing = host.releaseMachinePin("held")
    try { expect(events).toEqual(["pass"]) }
    finally { releasePass.resolve() }
    await polling
    await releaseEntered.promise
    let stopped = false
    const stopping = shutdown ? host.stop().then(() => { stopped = true }) : Promise.resolve()
    await Promise.resolve()
    expect(stopped).toBe(false)
    if (shutdown) await expect(host.releaseMachinePin("late")).rejects.toThrow(/not held/)
    releasePin.resolve()
    await releasing
    await stopping
    expect(events).toEqual(shutdown ? ["pass", "release"] : ["pass", "release", "pass"])
  })

  test("duplicate queued reloads cannot both acknowledge the same pending pair", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha one"),
    )
    const blocker = await writeContextDirectory(
      contextsRoot,
      "blocker",
      staticContextSource("blocker", "Blocker one"),
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.context.ts"),
      staticContextSource("blocker", "Blocker two"),
    )
    await host.tick()

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const first = host.reload("alpha")
    const duplicate = host.reload("alpha")
    held.release()
    await blockingReload
    const results = await Promise.allSettled([first, duplicate])

    expect(results.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ])
    expect(contextsOf(writer).find((context) => context.id === "alpha")!.title)
      .toBe("Alpha two")
  })

  test("a cross-directory id claim appearing while reload is queued refuses the stale target", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha one"),
    )
    const beta = await writeContextDirectory(
      contextsRoot,
      "beta",
      staticContextSource("beta", "Beta one"),
    )
    const blocker = await writeContextDirectory(
      contextsRoot,
      "blocker",
      staticContextSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(beta, "tend.view.tsx"),
      `export default function View() { return <p>beta</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("shared", "Alpha shared"),
    )
    await writeFile(
      join(blocker, "tend.context.ts"),
      staticContextSource("blocker", "Blocker two"),
    )
    await host.tick()

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await writeFile(
      join(beta, "tend.context.ts"),
      staticContextSource("shared", "Beta shared"),
    )
    const betaShared = (
      await testFingerprinter(runtime)(beta)
    ).whole
    const discovering = host.tick()
    expect(host.views.get("beta", betaShared)).toBeUndefined()

    held.release()
    await blockingReload
    await expect(alphaReload).rejects.toThrow(
      'The context "shared" has duplicate declarations.',
    )
    await discovering
    expect(contextsOf(writer).some((context) => context.id === "shared")).toBe(
      false,
    )
    expect(contextsOf(writer).find((context) => context.id === "alpha")!.title)
      .toBe("Alpha one")
  })

  test("removing a directory while its reload is queued cannot produce a success receipt", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha one"),
    )
    const blocker = await writeContextDirectory(
      contextsRoot,
      "blocker",
      staticContextSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.context.ts"),
      staticContextSource("blocker", "Blocker two"),
    )
    await host.tick()
    const pending = contextsOf(writer).find(
      (context) => context.id === "alpha",
    )!.pendingVersion!.fingerprint

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await rm(alpha, { recursive: true })
    const discovering = host.tick()
    /* The removal pass has an async directory read before it retires alpha.
       Yield through that read without using early view disappearance as the
       signal: the published href must remain serviceable until commit. */
    await Bun.sleep(0)
    expect(host.views.get("alpha", pending)).toBeDefined()

    held.release()
    await blockingReload
    await expect(alphaReload).rejects.toThrow(
      'The context "alpha" has no update ready to reload.',
    )
    await discovering
    expect(host.views.get("alpha", pending)).toBeUndefined()
  })

  test("a removed directory keeps its published actions and view until removal commits", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      actionContextSource("alpha", "Alpha", "one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await host.tick()
    const fingerprint = contextsOf(writer)[0].view!.fingerprint

    const held = holdNextWrite()
    await rm(alpha, { recursive: true })
    const removing = host.tick()
    await held.entered
    let action: unknown
    let source: string | undefined
    try {
      action = await host
        .invokeAction("alpha", "version", {})
        .catch((error) => error)
      source = host.views.get("alpha", fingerprint)
    } finally {
      held.release()
      await removing
    }

    expect(action).toEqual({ answer: "one" })
    expect(source).toContain("alpha")
    await expect(host.invokeAction("alpha", "version", {})).rejects.toThrow(
      'The context "alpha" is not running.',
    )
    expect(host.views.get("alpha", fingerprint)).toBeUndefined()
  })

  test("a queued id-changing reload installs that exact id and leaves a newer id change pending", async () => {
    const { contextsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeContextDirectory(
      contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha one"),
    )
    const blocker = await writeContextDirectory(
      contextsRoot,
      "blocker",
      staticContextSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await writeFile(
      join(blocker, "tend.view.tsx"),
      `export default function View() { return <p>blocker</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("middle", "Middle"),
    )
    await writeFile(
      join(blocker, "tend.context.ts"),
      staticContextSource("blocker", "Blocker two"),
    )
    await host.tick()
    const middleFingerprint = contextsOf(writer).find(
      (context) => context.id === "alpha",
    )!.pendingVersion!.fingerprint

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await writeFile(
      join(alpha, "tend.context.ts"),
      staticContextSource("newest", "Newest"),
    )
    const newestFingerprint = (
      await testFingerprinter(runtime)(alpha)
    ).whole
    const discovering = host.tick()
    expect(host.views.get("newest", newestFingerprint)).toBeUndefined()

    held.release()
    await blockingReload
    const receipt = await alphaReload
    await discovering

    expect(receipt.fingerprint).toBe(middleFingerprint)
    expect(contextsOf(writer).some((context) => context.id === "alpha")).toBe(
      false,
    )
    const middle = contextsOf(writer).find((context) => context.id === "middle")!
    expect(middle.title).toBe("Middle")
    expect(middle.pendingVersion).toEqual({ fingerprint: newestFingerprint })
  })

  test.each([
    ["register", "workers", "Workers two", false],
    ["unregister", "renamed", "Renamed", false],
    ["loop-setup", "workers", "Workers two", true],
    ["loop-start", "workers", "Workers two", true],
  ] as const)(
    "a %s handoff fault cannot publish state that the runtime did not install",
    async (boundary, nextId, nextTitle, withLoop) => {
      const {
        contextsRoot,
        writer,
        host,
        publicationFailures,
        failAt,
      } = await openFaultWorld()
      const directory = await writeContextDirectory(
        contextsRoot,
        "workers",
        actionContextSource("workers", "Workers one", "one"),
      )
      await host.tick()
      await writeFile(
        join(directory, "tend.context.ts"),
        actionContextSource(
          nextId,
          nextTitle,
          "two",
          withLoop
            ? `loop: { every: "30s", async run() {} },`
            : undefined,
        ),
      )
      await host.tick()
      const standing = contextsOf(writer)[0]
      expect(standing.title).toBe("Workers one")
      expect(standing.pendingVersion).not.toBeNull()

      failAt(boundary)
      await expect(
        host.reload(
          "workers",
          standing.pendingVersion!.fingerprint,
          `preparation-${boundary}`,
        ),
      ).rejects.toThrow()

      expect(contextsOf(writer)[0].id).toBe("workers")
      expect(contextsOf(writer)[0].title).toBe("Workers one")
      expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()
      expect(await host.invokeAction("workers", "version", {})).toEqual({
        answer: "one",
      })
      expect(publicationFailures).toEqual([])
      expect(
        Object.hasOwn(
          writer.current().invocations,
          `preparation-${boundary}`,
        ),
      ).toBe(false)
      expect(writer.current().retainedInvocations).not.toContain(
        `preparation-${boundary}`,
      )
    },
  )

  test("the accepted reload publishes before its first loop turn can enter user code", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-hosting-loop-order-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const scheduled: Array<() => void> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      timers: {
        setTimeout: (callback) => {
          scheduled.push(callback)
          return callback
        },
        clearTimeout: () => {},
      },
    })
    running.push({ host, writer })
    const events: string[] = []
    const gateKey = `tend-loop-order-${crypto.randomUUID()}`
    let noteRunEntered!: () => void
    const runEntered = new Promise<void>(resolve => { noteRunEntered = resolve })
    let releaseRun!: () => void
    const runGate = new Promise<void>((resolve) => {
      releaseRun = resolve
    })
    Reflect.set(globalThis, Symbol.for(gateKey), () => {
      events.push("loop-entered")
      noteRunEntered()
      return runGate
    })
    try {
      const directory = await writeContextDirectory(
        contextsRoot,
        "workers",
        actionContextSource("workers", "Workers one", "one"),
      )
      await host.tick()
      await writeFile(
        join(directory, "tend.context.ts"),
        actionContextSource(
          "workers",
          "Workers two",
          "two",
          `loop: {
            every: "30s",
            async run() {
              await (globalThis as any)[Symbol.for(${JSON.stringify(gateKey)})]()
            },
          },`,
        ),
      )
      await host.tick()
      let publishedAnswer: unknown
      writer.subscribe((document) => {
        if (document.contexts[0]?.title === "Workers two") {
          events.push("subscriber")
          publishedAnswer = document.invocations["loop-order-reload"]
        }
      })

      const receipt = await host.reload(
        "workers",
        contextsOf(writer)[0].pendingVersion!.fingerprint,
        "loop-order-reload",
      )
      events.push("receipt")

      expect(events).toEqual(["subscriber", "receipt"])
      expect(publishedAnswer).toEqual({ outcome: "result", result: receipt })
      expect(scheduled).toHaveLength(1)
      scheduled[0]!()
      await runEntered
      expect(events).toEqual(["subscriber", "receipt", "loop-entered"])
      releaseRun()
    } finally {
      Reflect.deleteProperty(globalThis, Symbol.for(gateKey))
      releaseRun()
    }
  })

  test("a post-publication loop scheduler throw cannot reject an accepted reload", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-hosting-loop-schedule-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const scheduled: Array<() => void> = []
    let scheduleAttempts = 0
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      timers: {
        setTimeout: (callback, delayMs) => {
          scheduleAttempts += 1
          if (delayMs === 0 && scheduleAttempts === 1) {
            throw new Error("timer schedule failed")
          }
          scheduled.push(callback)
          return callback
        },
        clearTimeout: () => {},
      },
    })
    running.push({ host, writer })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      actionContextSource("workers", "Workers one", "one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      actionContextSource(
        "workers",
        "Workers two",
        "two",
        `loop: { every: "30s", async run() {} },`,
      ),
    )
    await host.tick()

    const events: string[] = []
    writer.subscribe((document) => {
      if (document.contexts[0]?.title === "Workers two") {
        events.push("subscriber")
      }
    })
    const receipt = await host.reload("workers")
    events.push("receipt")

    expect(events).toEqual(["subscriber", "receipt"])
    expect(receipt.revision).toBe(writer.current().revision)
    expect(contextsOf(writer)[0]!.title).toBe("Workers two")
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "two",
    })
    await eventually(() =>
      expect(contextsOf(writer)[0]!.conditions).toContainEqual({
        kind: "loop-failing",
        detail: "timer schedule failed",
      }),
    )
    await eventually(() => expect(scheduled).toHaveLength(1))
  })

  test("reload refuses with the approved sentence when no version is pending", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers", "v1"),
    )
    await host.tick()

    expect(await host.reload("workers").catch((error) => error.message)).toBe(
      'The context "workers" has no update ready to reload.',
    )
  })

  test("a context declaring an agent records it on the board with its face, and a start through its action binds the conversation it spawns to the picked program from the machine's catalog (AG-03)", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld()
    /* An authored program as the station's agent, with its own name and
       mark: the board carries both, so the start picker wears them before
       any read (the same face a conversation on it would wear). The
       action prepares something before it spawns — as Workers prepares a
       workspace — so a refused start must refuse before the action runs. */
    const prepared = Symbol.for("ag03-prepared")
    Reflect.set(globalThis, prepared, 0)
    try {
      await writeContextDirectory(
        contextsRoot,
        "chats",
        `
        import { defineContext, local, type Terminal } from "tend"
        import { pi } from "tend/agents"
        const terminal: Terminal = {
          id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
          kill: async () => {}, attach: () => ({ argv: ["fake"] }),
        }
        const acme = { ...pi(), id: "acme-agent", label: "Acme agent", icon: "M12 3 L22 20 L2 20 Z" }
        export default defineContext({
          id: "chats", title: "Chats", machine: local({ terminal, agent: acme }),
          actions: {
            chat: {
              description: "Start a conversation", input: {},
              async run(tend, _input, ctx) {
                const symbol = Symbol.for("ag03-prepared")
                Reflect.set(globalThis, symbol, (Reflect.get(globalThis, symbol) ?? 0) + 1)
                const spawned = await tend.sessions.spawn({ displayName: "Chat", conversation: {} })
                return { ...spawned, selectedProgram: ctx.start?.program ?? null }
              },
            },
          },
        })
        `,
      )
      await host.tick()
      const face = { agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" }
      expect(writer.current().contexts.find((context) => context.id === "chats")).toMatchObject(face)
      expect(host.declaredFacts("chats")?.agent).toBe("acme-agent")
      const spawned: string[] = []
      sessions.wireConversations({
        spawnInto: async (_contextId: string, input: { program: { id: string } }) => {
          spawned.push(input.program.id)
          return { id: `conv-${spawned.length}` }
        },
      } as never)
      expect(await host.invokeAction("chats", "chat", {})).toEqual({ id: "conv-1", selectedProgram: null })
      expect(await host.invokeAction("chats", "chat", {}, undefined, { program: "codex" })).toEqual({ id: "conv-2", selectedProgram: "codex" })
      expect(Reflect.get(globalThis, prepared)).toBe(2)
      /* A program the context does not offer refuses before the action
         prepares anything: nothing runs, nothing spawns. */
      await expect(host.invokeAction("chats", "chat", {}, undefined, { program: "kimi" })).rejects.toThrow(
        'The context "chats" does not offer a program "kimi".',
      )
      expect(Reflect.get(globalThis, prepared)).toBe(2)
      expect(spawned).toEqual(["acme-agent", "codex"])
    } finally {
      Reflect.deleteProperty(globalThis, prepared)
    }
  })

  test("old actions keep dispatching until reload, then the new action answers", async () => {
    const { contextsRoot, host } = await openWorld()
    const source = (answer: string) => `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers", title: "Workers", machine: local({ terminal }),
        actions: {
          version: {
            description: "Answer the active version", input: {},
            async run() { return { answer: ${JSON.stringify(answer)} } },
          },
        },
      })
    `
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      source("old"),
    )
    await host.tick()
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "old",
    })

    await writeFile(join(directory, "tend.context.ts"), source("new"))
    await host.tick()
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "old",
    })

    await host.reload("workers")
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "new",
    })
  })

  test.each(["toString", "constructor", "__proto__"])(
    "prototype-named action %s is absent unless the context owns it",
    async (actionName) => {
      const { contextsRoot, host } = await openWorld()
      await writeContextDirectory(
        contextsRoot,
        "workers",
        actionContextSource("workers", "Workers", "one"),
      )
      await host.tick()

      await expect(
        host.invokeAction("workers", actionName, {}),
      ).rejects.toThrow(
        `The context "workers" has no action "${actionName}".`,
      )
    },
  )

  test("a broken edit keeps the last working version, wearing reload-failing", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("busted edit")\nexport default {}`,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.title).toBe("PR Babysitters")
    expect(context.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
    expect(context.conditions[0].detail).toContain("busted edit")

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "Fixed", "v3"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("PR Babysitters")
    expect(contextsOf(writer)[0].conditions).toEqual([])
    expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()
    await host.reload("pr-babysitters")
    expect(contextsOf(writer)[0].title).toBe("Fixed")
  })

  test("renaming the entry to tend.station.ts keeps the edit reloadable", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("PR Babysitters")

    await rename(
      join(directory, "tend.context.ts"),
      join(directory, "tend.station.ts"),
    )
    await writeFile(
      join(directory, "tend.station.ts"),
      contextSource("pr-babysitters", "Renamed", "v2"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].conditions).toEqual([])
    expect(contextsOf(writer)[0].title).toBe("PR Babysitters")
    expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()

    await host.reload("pr-babysitters")
    expect(contextsOf(writer)[0].title).toBe("Renamed")
  })

  test("a failed entry-graph activation keeps the previous code and view together", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      import { title } from "./context-helper"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({ id: "workers", title, machine: local({ terminal }) })
      `,
    )
    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title = "Old"`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>old view</p> }`,
    )
    await host.tick()
    const first = contextsOf(writer)[0]
    const firstView = first.view!
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )

    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title =`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>new view</p> }`,
    )
    await host.tick()
    const failed = contextsOf(writer)[0]
    expect(failed.title).toBe("Old")
    expect(failed.view).toEqual(firstView)
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )
    expect(failed.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])

    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title = "New"`,
    )
    await host.tick()
    const ready = contextsOf(writer)[0]
    expect(ready.title).toBe("Old")
    expect(ready.view).toEqual(firstView)
    expect(ready.pendingVersion).not.toBeNull()
    expect(
      host.views.get("workers", ready.pendingVersion!.fingerprint),
    ).toContain(
      "new view",
    )

    await host.reload("workers")
    const fixed = contextsOf(writer)[0]
    expect(fixed.title).toBe("New")
    expect(fixed.view?.fingerprint).toBe(ready.pendingVersion!.fingerprint)
    expect(fixed.pendingVersion).toBeNull()
  })

  test("a view-only edit waits for reload without evaluating the context again", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const key = `tend-view-only-${crypto.randomUUID()}`
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const bag = globalThis as Record<string, number>
      bag[${JSON.stringify(key)}] = (bag[${JSON.stringify(key)}] ?? 0) + 1
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({ id: "workers", title: "Workers", machine: local({ terminal }) })
      `,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>view one</p> }`,
    )
    await host.tick()
    const activeView = contextsOf(writer)[0].view!
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)

    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>view two</p> }`,
    )
    await host.tick()
    const ready = contextsOf(writer)[0]
    expect(ready.view).toEqual(activeView)
    expect(ready.pendingVersion).not.toBeNull()
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)

    await host.reload("workers")
    expect(contextsOf(writer)[0].view?.fingerprint).toBe(
      ready.pendingVersion!.fingerprint,
    )
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)
  })

  test("an external symlink target edit stands as the pending version", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      import { title } from "./title"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({ id: "workers", title, machine: local({ terminal }) })
      `,
    )
    const externalTitle = join(contextsRoot, "shared-title.ts")
    await writeFile(externalTitle, `export const title = "Before"`)
    await symlink(externalTitle, join(directory, "title.ts"))
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("Before")

    await writeFile(externalTitle, `export const title = "After"`)
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("Before")
    expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()

    await host.reload("workers")
    expect(contextsOf(writer)[0].title).toBe("After")
  })

  test("ready-then-edited keeps the newest passing build standing", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "One", "one"),
    )
    await host.tick()

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("workers", "Two", "two"),
    )
    await host.tick()
    const passingTwo = contextsOf(writer)[0].pendingVersion
    expect(passingTwo).not.toBeNull()

    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("three is broken")\nexport default {}`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].pendingVersion).toEqual(passingTwo)
    expect(contextsOf(writer)[0].conditions[0].kind).toBe("reload-failing")

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("workers", "Four", "four"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].pendingVersion).not.toEqual(passingTwo)
    expect(contextsOf(writer)[0].conditions).toEqual([])
    await host.reload("workers")
    expect(contextsOf(writer)[0].title).toBe("Four")
  })

  test("a view reload keeps its prior immutable href and serves the newest", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers", "v1"),
    )
    const fingerprints: string[] = []
    for (let version = 0; version < 2; version += 1) {
      await writeFile(
        join(directory, "tend.view.tsx"),
        `export default function View() { return <p>view ${version}</p> }`,
      )
      await host.tick()
      const context = contextsOf(writer)[0]
      fingerprints.push(
        context.pendingVersion?.fingerprint ?? context.view!.fingerprint,
      )
    }

    expect(host.views.get("workers", fingerprints[0]!)).toContain("view 0")
    expect(host.views.get("workers", fingerprints[1]!)).toContain("view 1")
  })

  test("a non-ENOENT view stat failure keeps the last view and narrates reload-failing", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers", "v1"),
    )
    const viewPath = join(directory, "tend.view.tsx")
    await writeFile(
      viewPath,
      `export default function View() { return <p>standing</p> }`,
    )
    await host.tick()
    const standing = contextsOf(writer)[0].view
    await unlink(viewPath)
    await symlink("tend.view.tsx", viewPath)

    await host.tick()

    expect(contextsOf(writer)[0].view).toEqual(standing)
    expect(contextsOf(writer)[0].conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
  })

  test("a directory that has never built shows as a directory-titled region", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "fresh-typo",
      `import { nope } from "tend"\nexport default nope`,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("dir:fresh-typo")
    expect(context.title).toBe("fresh-typo")
    expect(context.conditions[0].kind).toBe("reload-failing")

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("real-now", "Real Now", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual(["real-now"])
  })

  test("sessions born under a gravestone come home when the directory first evaluates", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "fresh-typo",
      `import { nope } from "tend"\nexport default nope`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].id).toBe("dir:fresh-typo")

    sessions.wireConversations({
      spawnInto: async (contextId: string) => {
        await writer.write((document) => ({
          ...document,
          contexts: document.contexts.map((context) =>
            context.id === contextId
              ? { ...context, sessions: [...context.sessions, repairSession("repair-1")] }
              : context,
          ),
        }))
        return { id: "repair-1" }
      },
    } as never)
    await sessions.userVerbs().spawnInto("dir:fresh-typo", {
      displayName: "Fix fresh-typo",
      conversation: { prompt: "brief", cwd: directory },
    })
    expect(sessionsOf(writer, "dir:fresh-typo").map((session) => session.id)).toEqual(["repair-1"])

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("real-now", "Real Now", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual(["real-now"])
    expect(sessionsOf(writer, "real-now").map((session) => session.id)).toEqual(["repair-1"])
  })

  test("two directories declaring one id: neither activates, the frame names the duplicate context", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(contextsOf(writer).length).toBe(1)
    expect(context.id).toBe("shared")
    expect(context.title).toBe("shared")
    expect(context.conditions[0].kind).toBe("duplicate-id")
    expect(context.conditions[0].detail).toBe(
      'The context "shared" has duplicate declarations.',
    )
    /* Neither activated: no loop, no draw — give a would-be loop a moment. */
    await Bun.sleep(50)
    expect(context.draw).toBeNull()
  })

  test("a running context outlives a late duplicate, frozen at its version", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "a" })
    })
    const betaDirectory = await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.title).toBe("Alpha")
    expect(context.conditions[0].kind).toBe("duplicate-id")

    await rm(betaDirectory, { recursive: true })
    await host.tick()
    expect(contextsOf(writer)[0].conditions).toEqual([])
    expect(contextsOf(writer)[0].title).toBe("Alpha")
  })

  test("a running context outlives a late duplicate that sorts FIRST", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "zzz",
      contextSource("shared", "The Real One", "real"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "real" })
    })
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: [
          {
            id: "sess-1",
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { context: null, agent: null },
          },
        ],
      })),
    }))
    await writeContextDirectory(
      contextsRoot,
      "aaa",
      contextSource("shared", "The Impostor", "impostor"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(contextsOf(writer).length).toBe(1)
    expect(context.title).toBe("The Real One")
    expect(context.draw).toEqual({ mark: "real" })
    expect(context.sessions.length).toBe(1)
    expect(context.conditions[0].kind).toBe("duplicate-id")
  })

  test("a superseded activation's straggler draw never lands", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "V1",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run(tend) {
            await Bun.sleep(150)
            await tend.draw({ from: "v1-stale" })
          },
        },
      })
      `,
    )
    await host.tick()
    /* v1's first run is now mid-sleep. Reload to v2 before it wakes. */
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "V2", "v2-live"),
    )
    await host.tick()
    await host.reload("pr-babysitters")
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    })
    /* Let v1's straggler wake, try to draw, and be refused. */
    await Bun.sleep(250)
    expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    expect(contextsOf(writer)[0].title).toBe("V2")
  })

  test("a reload to a loop-less config takes loop-failing off the frame", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "Failing",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run() {
            throw new Error("boom")
          },
        },
      })
      `,
    )
    await host.tick()
    await eventually(() => {
      expect(
        contextsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "loop-failing",
        ),
      ).toBe(true)
    })
    await writeFile(
      join(directory, "tend.context.ts"),
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "Loopless",
        machine: local({ terminal }),
      })
      `,
    )
    await host.tick()
    await host.reload("pr-babysitters")
    expect(contextsOf(writer)[0].title).toBe("Loopless")
    expect(contextsOf(writer)[0].conditions).toEqual([])
  })

  test("a removed directory with no sessions leaves the board", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer).length).toBe(1)
    await rm(directory, { recursive: true })
    await host.tick()
    expect(contextsOf(writer)).toEqual([])
  })

  test("a removed directory with sessions keeps its region under context-unavailable", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>custom</p> }`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].view).not.toBeNull()
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: [
          {
            id: "sess-1",
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { context: null, agent: null },
          },
        ],
      })),
    }))
    await rm(directory, { recursive: true })
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("pr-babysitters")
    expect(context.sessions.length).toBe(1)
    expect(context.conditions).toEqual([
      expect.objectContaining({ kind: "context-unavailable" }),
    ])
    expect(context.view).toBeNull()
  })

  test("a changed id removes one context and adds another", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("old-name", "Old", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].id).toBe("old-name")
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("new-name", "New", "v2"),
    )
    await host.tick()
    await host.reload("old-name")
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual(["new-name"])
  })

  test("an ssh context is refused until machines land, with the reason named", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "remote",
      `
      import { defineContext, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("dir:remote")
    expect(context.conditions[0].detail).toContain("ssh")
  })

  test("the reading daemon delegates ssh discovery without activating the context locally", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-delegate-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const delegated: Array<{
      contextId: string
      title: string
      host: string
      terminalId: string
      fingerprint: string
      directoryName: string
    }> = []
    const removed: string[] = []
    const reloadFailures: Array<{
      contextId: string
      detail: string | null
    }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async (input) => {
          delegated.push({
            contextId: input.contextId,
            title: input.title,
            host: input.host,
            terminalId: input.terminalId,
            fingerprint: input.fingerprint,
            directoryName: input.directoryName,
          })
        },
        releaseContext: async () => {},
        removeContext: async (contextId) => {
          removed.push(contextId)
          return true
        },
        setReloadFailure: (contextId, detail) => {
          reloadFailures.push({ contextId, detail })
        },
        setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const remoteDirectory = await writeContextDirectory(
      contextsRoot,
      "remote-home",
      `
      import { defineContext, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )

    await host.tick()

    expect(writer.current().contexts).toEqual([])
    expect(delegated).toHaveLength(1)
    expect(delegated[0]).toMatchObject({
      contextId: "remote",
      title: "Remote",
      host: "dev-brian",
      terminalId: "fake",
      directoryName: "remote-home",
    })
    expect(delegated[0]?.fingerprint).toMatch(/^[0-9]+$/)

    await writeFile(
      join(remoteDirectory, "tend.context.ts"),
      "export default this is not valid TypeScript",
    )
    await host.tick()
    expect(removed).toEqual([])
    expect(delegated).toHaveLength(1)
    expect(reloadFailures.at(-1)).toEqual({
      contextId: "remote",
      detail: expect.stringContaining("could not be built"),
    })

    await writeFile(
      join(remoteDirectory, "tend.context.ts"),
      `
      import { defineContext, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "remote",
        title: "Recovered",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )
    await host.tick()
    expect(removed).toEqual([])
    expect(delegated.at(-1)?.title).toBe("Recovered")
    expect(reloadFailures.at(-1)).toEqual({
      contextId: "remote",
      detail: null,
    })

    const renamedDirectory = join(contextsRoot, "remote-renamed")
    await rename(remoteDirectory, renamedDirectory)
    await host.tick()
    expect(removed).toEqual([])
    expect(delegated.at(-1)?.directoryName).toBe("remote-renamed")

    await rm(renamedDirectory, {
      recursive: true,
      force: true,
    })
    await host.tick()
    expect(removed).toEqual(["remote"])
  })

  test("pre-wire reconciliation publishes local truth without awaiting remote convergence", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pre-wire-local-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    let noteSyncEntered!: () => void
    let releaseSync!: () => void
    const syncEntered = new Promise<void>((resolve) => {
      noteSyncEntered = resolve
    })
    const syncHeld = new Promise<void>((resolve) => {
      releaseSync = resolve
    })
    let syncCompleted = false
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async () => {
          noteSyncEntered()
          await syncHeld
          syncCompleted = true
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "shells",
      staticContextSource("shells", "Shells"),
    )
    await writeContextDirectory(
      contextsRoot,
      "workers",
      sshContextSource("workers", "Workers", "dev-brian"),
    )

    await host.reconcileBeforeServing()

    expect(contextsOf(writer).map(({ id }) => id)).toEqual(["shells"])
    expect(host.declaredFacts("shells")).toBeDefined()
    expect(syncCompleted).toBe(false)
    await syncEntered

    const convergence = host.tick()
    await Promise.resolve()
    expect(syncCompleted).toBe(false)
    releaseSync()
    await convergence
    expect(syncCompleted).toBe(true)
  })

  test("pre-wire reconciliation fences a new remote duplicate before either owner activates", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pre-wire-collision-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const collisions: Array<{ contextId: string; detail: string | null }> = []
    let syncs = 0
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async () => {
          syncs += 1
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail) => {
          collisions.push({ contextId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "local-home",
      staticContextSource("shared", "Local"),
    )
    await writeContextDirectory(
      contextsRoot,
      "remote-home",
      sshContextSource("shared", "Remote", "dev-brian"),
    )

    await host.reconcileBeforeServing()

    expect(host.declaredFacts("shared")).toBeUndefined()
    expect(contextsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [expect.objectContaining({ kind: "duplicate-id" })],
      }),
    ])
    expect(collisions.at(-1)?.detail).toBe(
      'The context "shared" has duplicate declarations.',
    )
    expect(syncs).toBe(0)
    await host.tick()
  })

  test("pre-wire reconciliation activates a local replacement while remote ownership is suspended", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pre-wire-transition-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    let suspended = false
    let removals = 0
    const localIdentities: Array<readonly { sourceName: string; contextId: string }[]> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: (sourceName) =>
          !suspended && sourceName === "shared-home" ? { contextId: "shared" } : undefined,
        ownershipClaims: () => suspended ? [] : [
          { contextId: "shared", sourceName: "shared-home", host: "dev-box" },
        ],
        syncContext: async () => {},
        releaseContext: async () => {},
        removeContext: async () => { removals += 1; return false },
        suspendContext: async () => { suspended = true },
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async (_names, sources) => { localIdentities.push(sources ?? []) },
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "shared-home",
      staticContextSource("shared", "Local replacement"),
    )

    await host.reconcileBeforeServing()

    expect(suspended).toBe(true)
    expect(removals).toBe(0)
    expect(host.declaredFacts("shared")).toBeDefined()
    await writeContextDirectory(contextsRoot, "shared-home", staticContextSource("changed", "Changed local identity"))
    await host.tick()
    expect(localIdentities.at(-1)).toEqual([{ sourceName: "shared-home", contextId: "changed" }])
    expect(host.declaredFacts("shared")).toBeDefined()
  })

  test("an SSH-to-local edit with a simultaneous duplicate freezes its durable remote owner before suspension", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-suspend-duplicate-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    let suspended = false
    const sideEffects: string[] = []
    const collisions: Array<{ detail: string | null; owner?: "local" | "remote" }> = []
    const host = startHosting({
      contextsRoot, stateDirectory, writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: name => !suspended && name === "shared-home" ? { contextId: "shared" } : undefined,
        ownershipClaims: () => suspended ? [] : [{ contextId: "shared", sourceName: "shared-home", host: "dev-box" }],
        syncContext: async () => { sideEffects.push("sync") },
        releaseContext: async () => { sideEffects.push("release") },
        removeContext: async () => { sideEffects.push("remove"); return false },
        suspendContext: async () => { sideEffects.push("suspend"); suspended = true },
        setReloadFailure: () => {},
        setCollision: (_id, detail, owner) => { collisions.push({ detail, owner }) },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(contextsRoot, "shared-home", staticContextSource("shared", "Local replacement"))
    const duplicate = await writeContextDirectory(contextsRoot, "duplicate-home", staticContextSource("shared", "Competitor"))
    await host.reconcileBeforeServing()
    await host.tick()
    expect(sideEffects).toEqual([])
    expect(collisions.at(-1)).toEqual({ detail: 'The context "shared" has duplicate declarations.', owner: "remote" })
    expect(host.declaredFacts("shared")).toBeUndefined()

    await rm(duplicate, { recursive: true, force: true })
    await host.tick()
    expect(sideEffects).toEqual(["suspend"])
    expect(host.declaredFacts("shared")).toBeDefined()
  })

  /** A host's poll timers on the shared test clock, with every arm counted
   *  as it happens: `arms()` is how many polls were ever armed, which a
   *  cleared handle cannot take back (the poll wait clears its own timer
   *  when stop interrupts it), while `clock.armed()` says what is still
   *  pending. A test that says "no later poll" needs both. */
  const pollTimers = (clock: ReturnType<typeof testClock>) => {
    let arms = 0
    const timers: Timers = {
      setTimeout: (callback, delayMs) => {
        arms += 1
        return clock.timers.setTimeout(callback, delayMs)
      },
      clearTimeout: clock.timers.clearTimeout,
    }
    return { timers, arms: () => arms }
  }

  test("stop joins first background convergence without arming a later poll", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pre-wire-stop-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    let noteSyncEntered!: () => void
    let releaseSync!: () => void
    const syncEntered = new Promise<void>((resolve) => {
      noteSyncEntered = resolve
    })
    const syncHeld = new Promise<void>((resolve) => {
      releaseSync = resolve
    })
    let reconciliations = 0
    const clock = testClock()
    const polls = pollTimers(clock)
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async () => {
          noteSyncEntered()
          await syncHeld
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async () => {
          reconciliations += 1
        },
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "workers",
      sshContextSource("workers", "Workers", "dev-brian"),
    )

    await host.reconcileBeforeServing()
    host.startPolling()
    await syncEntered
    let stopped = false
    const stopping = host.stop().then(() => {
      stopped = true
    })
    await Promise.resolve()
    expect(stopped).toBe(false)
    releaseSync()
    await stopping

    expect(reconciliations).toBe(0)
    expect(polls.arms()).toBe(0)
    expect(clock.armed()).toBe(0)
  })

  test("a post-wire first-convergence defect is owned, reported, and retried by polling", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pre-wire-failure-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const failure = new Error("remote convergence defect")
    const reported: unknown[] = []
    const reloadFailures: Array<{
      contextId: string
      detail: string | null
    }> = []
    const clock = testClock()
    const polls = pollTimers(clock)
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      reportReconciliationFailure: (error) => {
        reported.push(error)
      },
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async () => {
          throw failure
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: (contextId, detail) => {
          reloadFailures.push({ contextId, detail })
        },
        setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "workers",
      sshContextSource("workers", "Workers", "dev-brian"),
    )

    await host.reconcileBeforeServing()
    host.startPolling()
    await eventually(() => expect(reported).toEqual([failure]))
    expect(reloadFailures.at(-1)).toEqual({
      contextId: "workers",
      detail: "remote convergence defect",
    })
    expect(polls.arms()).toBe(1)
    expect(clock.armed()).toBe(1)
  })

  /** A polled host on the shared test clock: its poll arms there and fires
   *  only when the test says so, so the cadence is observable one turn at
   *  a time. `polls()` is every arm so far; `fire()` is the next one. */
  const openPolledWorld = async (
    remote: Partial<NonNullable<HostingOptions["remoteContexts"]>> = {},
  ) => {
    const root = await mkdtemp(join(tmpdir(), "tend-hosting-polled-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const clock = testClock()
    const polls = pollTimers(clock)
    const reported: unknown[] = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      reportReconciliationFailure: (error) => {
        reported.push(error)
      },
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async () => {},
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async () => {},
        ...remote,
      },
    })
    running.push({ host, writer })
    return { host, writer, reported, polls: polls.arms, fire: () => clock.next() }
  }

  test("a polled pass in flight at root disposal is joined, not orphaned", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    let reconciliations = 0
    const { host, polls, fire } = await openPolledWorld({
      reconcileSources: async () => { reconciliations += 1; entered.resolve(); await release.promise },
    })
    host.startPolling()
    await eventually(() => expect(polls()).toBe(1))
    await fire()
    await entered.promise
    let disposed = false
    const disposing = runtime.dispose().then(() => { disposed = true })
    await Bun.sleep(0)
    expect(disposed).toBe(false)
    release.resolve()
    await disposing
    expect(reconciliations).toBe(1)
    // The joined pass ends the cadence; shutdown arms nothing behind it.
    expect(polls()).toBe(1)
  })

  test("a pass failing while root disposal joins it is still reported", async () => {
    const failure = new Error("remote convergence defect")
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const { host, polls, fire, reported } = await openPolledWorld({
      reconcileSources: async () => { entered.resolve(); await release.promise; throw failure },
    })
    host.startPolling()
    await eventually(() => expect(polls()).toBe(1))
    await fire()
    await entered.promise
    const disposing = runtime.dispose()
    await Bun.sleep(0)
    expect(reported).toEqual([])
    release.resolve()
    // Disposal owns no handle on the pass: the report is its only witness.
    await disposing
    expect(reported).toEqual([failure])
  })

  test("a pass failing while an owned stop joins it is reported and surfaced by shutdown", async () => {
    const failure = new Error("remote convergence defect")
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const { host, writer, polls, fire, reported } = await openPolledWorld({
      reconcileSources: async () => { entered.resolve(); await release.promise; throw failure },
    })
    // The remote-machine shape: shutdown stops hosting through the hosting layer.
    runtime.own(() => host.stop(), "hosting")
    expectedRuntimeCleanupFailure = failure
    host.startPolling()
    await eventually(() => expect(polls()).toBe(1))
    await fire()
    await entered.promise
    const disposing = runtime.dispose()
    await Bun.sleep(0)
    expect(reported).toEqual([])
    release.resolve()
    const error = await disposing.then(() => undefined, (error: unknown) => error)
    expect(error).toBeInstanceOf(AggregateError)
    expect((error as AggregateError).errors).toContain(failure)
    expect(reported).toEqual([failure])
    // stop() already settled with the failure; the fixture must not re-await it.
    running.pop()
    await writer.close()
  })

  test("a failed pass is latched until polling owns it, and the next pass clears the latch", async () => {
    const failure = new Error("remote convergence defect")
    let failNext = true
    let failed = Promise.withResolvers<void>()
    const { host, polls, fire, reported } = await openPolledWorld({
      reconcileSources: async () => {
        if (!failNext) return
        failNext = false
        failed.resolve()
        throw failure
      },
    })
    await host.reconcileBeforeServing()
    await failed.promise
    await Bun.sleep(0)
    // The background convergence failed before anything owned polling: held, not lost.
    expect(reported).toEqual([])
    host.startPolling()
    await eventually(() => expect(reported).toEqual([failure]))
    expect(polls()).toBe(1)
    await fire()
    await eventually(() => expect(polls()).toBe(2))
    // A clean pass reports nothing: the latch was cleared, not re-read.
    expect(reported).toEqual([failure])
    failNext = true
    failed = Promise.withResolvers<void>()
    await fire()
    await eventually(() => expect(reported).toEqual([failure, failure]))
    expect(polls()).toBe(3)
  })

  test("a poll firing over a caller's pass joins it rather than running a second", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    let reconciliations = 0
    const { host, polls, fire } = await openPolledWorld({
      reconcileSources: async () => { reconciliations += 1; entered.resolve(); await release.promise },
    })
    host.startPolling()
    await eventually(() => expect(polls()).toBe(1))
    const polling = host.tick()
    await entered.promise
    await fire()
    expect(host.tick()).toBe(polling)
    await Bun.sleep(0)
    expect(reconciliations).toBe(1)
    release.resolve()
    await polling
    // The poll re-arms only once the pass it joined has settled.
    await eventually(() => expect(polls()).toBe(2))
    expect(reconciliations).toBe(1)
  })

  test("an unchanged ssh context recovers on the next hosting poll after its first daemon admission fails", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-recovery-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const merger = createInstallationView({
      local: {
        current: () => projectSnapshot(writer.current()),
        subscribe: (subscriber) =>
          writer.subscribe((document) => subscriber(projectSnapshot(document))),
      },
    })
    const machineId = "brian@dev.internal"
    const remoteCalls: string[] = []
    const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
      rpc: async (name, input) => {
        remoteCalls.push(name)
        if (name === "host.sync") {
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        }
        if (name === "host.activate") {
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
        }
        throw new Error(`unexpected ${name}`)
      },
      view: async () => "",
      readSnapshots: async (handlers) => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        await handlers.onSnapshot({
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              updatedRevision: 1,
              draw: null,
              view: null,
              pendingVersion: null,
              sessions: [],
              frame: null,
            },
          ],
        })
        await new Promise<void>((resolve) =>
          handlers.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        )
      },
    }
    let daemonAdmissions = 0
    const gateway: RemoteMachineGateway = {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => {
          daemonAdmissions += 1
          if (daemonAdmissions === 1) {
            throw new MachineUnavailable({ machineId })
          }
          return client
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    }
    const coordinator = createRemoteContextCoordinator({ runtime,
      gateway,
      merger,
      collectFiles: async () => [
        { path: "tend.context.ts", contents: "Ynl0ZXM=" },
      ],
    })
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: coordinator,
    })

    try {
      await writeContextDirectory(
        contextsRoot,
        "workers-home",
        sshContextSource("workers", "Workers", "dev-brian"),
      )

      await host.tick()

      expect(coordinator.clientForContext("workers")).toBeUndefined()
      /* The typed state (CS-03) narrates the failed admission after the
         sentence: `Reconnect attempt 1 failed: the connection dropped.` */
      expect(merger.current().contexts).toEqual([
        expect.objectContaining({
          id: "workers",
          frame: {
            kind: "reconnecting",
            detail: expect.stringMatching(new RegExp(`^The machine "${machineId}" is unreachable\\.`)),
          },
        }),
      ])

      await host.tick()

      expect(coordinator.clientForContext("workers")).toBe(client)
      expect(remoteCalls).toEqual(["host.sync", "host.activate"])
      await eventually(() => {
        expect(merger.current().contexts).toEqual([
          expect.objectContaining({ id: "workers", frame: null }),
        ])
      })
    } finally {
      await host.stop()
      await coordinator.stop()
      merger.stop()
      await writer.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a local-to-ssh edit durably retires its activation and adapter before remote ownership", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-local-remote-handoff-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const merger = createInstallationView({
      local: {
        current: () => projectSnapshot(writer.current()),
        subscribe: (subscriber) =>
          writer.subscribe((document) => subscriber(projectSnapshot(document))),
      },
    })
    const machineId = "brian@dev.internal"
    const remoteMachine = merger.machine(machineId, "dev-brian")
    const realSessions = createSessionHost({ scope: runtime.scope("services"),
      writer,
      socketPath: join(root, "tend.sock"),
    })
    const registeredAdapters = new Set<string>()
    const sessions: SessionWiring = {
      verbsFor: realSessions.verbsFor,
      prepareAdapterRegistry: (update, document) => {
        const prepared = realSessions.prepareAdapterRegistry(update, document)
        return {
          commit: () => {
            prepared.commit()
            for (const contextId of update.removeContextIds) {
              registeredAdapters.delete(contextId)
            }
            for (const replacement of update.replacements) {
              registeredAdapters.add(replacement.contextId)
            }
          },
        }
      },
    }
    let host!: ContextHost
    const observations: Array<{
      documentSessionOnly: boolean
      activationRetired: boolean
      adapterRetired: boolean
      singleContextRecord: boolean
    }> = []
    let syncAttempts = 0
    host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      sessions,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async (_input, beforeSync) => {
          if (await beforeSync?.() === false) return
          syncAttempts += 1
          const record = writer
            .current()
            .contexts.find(({ id }) => id === "workers")
          observations.push({
            documentSessionOnly:
              record?.sessions.length === 1 &&
              record.view === null &&
              record.pendingVersion === null &&
              record.conditions.some(
                ({ kind }) => kind === "context-unavailable",
              ),
            activationRetired: host.declaredFacts("workers") === undefined,
            adapterRetired: !registeredAdapters.has("workers"),
            singleContextRecord:
              merger.current().contexts.filter(({ id }) => id === "workers")
                .length === 1 && !merger.contextIsAmbiguous("workers"),
          })
          if (syncAttempts === 1) throw new Error("remote unavailable")
          remoteMachine.registerContext("workers", "Workers remote")
          remoteMachine.beginStream("daemon", "stream").publish({
            revision: 1,
            contexts: [
              {
                id: "workers",
                title: "Workers remote",
                updatedRevision: 1,
                draw: { owner: "remote" },
                view: null,
                pendingVersion: null,
                sessions: [],
                frame: null,
              },
            ],
          })
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    realSessions.wireHosting(host)
    running.push({ host, writer })
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers-home",
      actionContextSource("workers", "Workers local", "local"),
    )
    await host.tick()
    expect(registeredAdapters.has("workers")).toBe(true)
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "local",
    })
    const retained = await realSessions.verbsFor("workers").spawn({
      displayName: "Local worker",
      launch: { executable: "sh" },
    })

    await writeFile(
      join(directory, "tend.context.ts"),
      sshContextSource("workers", "Workers remote", "dev-brian"),
    )
    await expect(host.tick()).rejects.toThrow("remote unavailable")

    expect(observations).toEqual([
      {
        documentSessionOnly: true,
        activationRetired: true,
        adapterRetired: true,
        singleContextRecord: true,
      },
    ])
    expect(merger.machineForContext("workers")).toBe("local")
    expect(merger.machineForSession(retained.id)).toBe("local")
    await expect(
      host.invokeAction("workers", "version", {}),
    ).rejects.toThrow('The context "workers" is not running.')

    await expect(host.tick()).resolves.toBeUndefined()
    expect(syncAttempts).toBe(2)
    expect(observations[1]).toEqual({
      documentSessionOnly: true,
      activationRetired: true,
      adapterRetired: true,
      singleContextRecord: true,
    })
    expect(merger.current().contexts).toEqual([
      expect.objectContaining({
        id: "workers",
        title: "Workers remote",
        draw: { owner: "remote" },
        frame: null,
        sessions: [expect.objectContaining({ id: retained.id })],
      }),
    ])
    expect(merger.contextIsAmbiguous("workers")).toBe(false)
    expect(merger.machineForContext("workers")).toBe(machineId)
    expect(merger.machineForSession(retained.id)).toBe("local")

    const localCalls: Array<{ name: string; input: unknown }> = []
    const localProcedure = (name: string, result: unknown): Procedure =>
      async (input) => {
        localCalls.push({ name, input })
        return result
      }
    const remoteCalls: Array<{
      name: string
      input: Record<string, unknown>
    }> = []
    const remoteClient: DaemonChannelClient = {
      openConversationStream: async () => {
        throw new Error("no conversation stream in this fixture")
      },
      rpc: async (name, input) => {
        remoteCalls.push({ name, input })
        return name === "sessions.archived"
          ? { sessions: [] }
          : { remote: name }
      },
      view: async () => "",
      readSnapshots: async () => {},
    }
    const routed = createRemoteProcedureRouter({
      local: {
        "sessions.spawn": localProcedure("sessions.spawn", {
          local: "sessions.spawn",
        }),
        "sessions.kill": localProcedure("sessions.kill", {
          local: "sessions.kill",
        }),
        "sessions.archived": localProcedure("sessions.archived", {
          sessions: [],
        }),
      },
      localAction: (name) => localProcedure(name, { local: name }),
      view: merger,
      remote: {
        activate: async (_contextId, fingerprint) => ({
          fingerprint,
          revision: 1,
        }),
        clientForContext: (contextId) =>
          contextId === "workers" ? remoteClient : undefined,
        clientForMachine: (candidate) =>
          candidate === machineId ? remoteClient : undefined,
        terminalForContext: (contextId) =>
          contextId === "workers" ? "fake" : undefined,
        machineIds: () => [machineId],
        wrapAttach: (_machineId, command) => command,
      },
      localFacts: (contextId) => host.declaredFacts(contextId),
    })

    await expect(
      routed.procedures["sessions.spawn"]!({
        contextId: "workers",
        displayName: "Remote worker",
        launch: { executable: "sh" },
      }),
    ).resolves.toEqual({ remote: "sessions.spawn" })
    await expect(
      routed.resolveProcedure("actions.workers.version")!({}),
    ).resolves.toEqual({ remote: "actions.workers.version" })
    await expect(
      routed.procedures["sessions.kill"]!({ id: retained.id }),
    ).resolves.toEqual({ local: "sessions.kill" })
    expect(
      remoteCalls.filter(({ name }) => name !== "sessions.archived"),
    ).toEqual([
      {
        name: "sessions.spawn",
        input: {
          contextId: "workers",
          displayName: "Remote worker",
          launch: { executable: "sh" },
        },
      },
      { name: "actions.workers.version", input: {} },
    ])
    expect(
      localCalls.filter(({ name }) => name !== "sessions.archived"),
    ).toEqual([{ name: "sessions.kill", input: { id: retained.id } }])
    merger.stop()
  })

  test("a local and remote declaration collide before either activation and recover when one leaves", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-global-duplicate-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ contextId: string; detail: string | null }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail) => {
          collisions.push({ contextId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "local-home",
      staticContextSource("shared", "Local"),
    )
    const remote = await writeContextDirectory(
      contextsRoot,
      "remote-home",
      sshContextSource("shared", "Remote", "dev-brian"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(contextsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [
          {
            kind: "duplicate-id",
            detail: 'The context "shared" has duplicate declarations.',
          },
        ],
      }),
    ])
    expect(collisions.at(-1)).toEqual({
      contextId: "shared",
      detail: 'The context "shared" has duplicate declarations.',
    })

    await rm(remote, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({ contextId: "shared", detail: null })
    expect(contextsOf(writer)[0]?.title).toBe("Local")
  })

  test("a restarted unreachable durable owner blocks a differently named local claimant before activation", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-durable-duplicate-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const collisions: Array<{
      contextId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const removals: string[] = []
    const reconciliations: string[][] = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [
          { contextId: "shared", sourceName: "old-remote-home", host: "dev-box" },
        ],
        syncContext: async () => {
          throw new Error("the competing local source must not sync remotely")
        },
        releaseContext: async () => {},
        removeContext: async (contextId) => {
          removals.push(contextId)
          return false
        },
        setReloadFailure: () => {},
        setCollision: (contextId, detail, frozenOwner) => {
          collisions.push({ contextId, detail, frozenOwner })
        },
        reconcileSources: async (names) => {
          reconciliations.push([...names])
        },
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "new-local-home",
      staticContextSource("shared", "Local competitor"),
    )

    await host.tick()

    expect(contextsOf(writer)).toEqual([])
    expect(removals).toEqual([])
    expect(collisions.at(-1)).toEqual({
      contextId: "shared",
      detail: 'The context "shared" has duplicate declarations.',
      frozenOwner: "remote",
    })
    expect(reconciliations).toEqual([
      ["new-local-home", "old-remote-home"],
    ])
  })

  test("two remote declarations collide before either machine is contacted", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-duplicate-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ contextId: string; detail: string | null }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail) => {
          collisions.push({ contextId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "remote-one",
      sshContextSource("shared", "One", "dev-one"),
    )
    await writeContextDirectory(
      contextsRoot,
      "remote-two",
      sshContextSource("shared", "Two", "dev-two"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(collisions.at(-1)?.detail).toBe(
      'The context "shared" has duplicate declarations.',
    )
    expect(contextsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [expect.objectContaining({ kind: "duplicate-id" })],
      }),
    ])
  })

  test("a running remote claimant freezes when a duplicate appears and resumes when it leaves", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-freeze-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ contextId: string; detail: string | null }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail) => {
          collisions.push({ contextId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "remote-one",
      sshContextSource("shared", "One", "dev-one"),
    )
    await host.tick()
    expect(syncs).toEqual(["remote-one"])

    const duplicate = await writeContextDirectory(
      contextsRoot,
      "remote-two",
      sshContextSource("shared", "Two", "dev-two"),
    )
    await host.tick()
    expect(syncs).toEqual(["remote-one"])
    expect(collisions.at(-1)?.detail).toBe(
      'The context "shared" has duplicate declarations.',
    )
    expect(contextsOf(writer)).toEqual([])

    await rm(duplicate, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({ contextId: "shared", detail: null })
    expect(syncs).toEqual(["remote-one", "remote-one"])
  })

  test("a running local claimant freezes ahead of a late remote duplicate", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-local-remote-freeze-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{
      contextId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail, frozenOwner) => {
          collisions.push({ contextId, detail, frozenOwner })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const local = await writeContextDirectory(
      contextsRoot,
      "local-home",
      staticContextSource("shared", "Local last-good"),
    )
    await host.tick()
    await writeFile(
      join(local, "tend.context.ts"),
      staticContextSource("shared", "Local pending"),
    )
    const remote = await writeContextDirectory(
      contextsRoot,
      "remote-home",
      sshContextSource("shared", "Remote", "dev-brian"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(contextsOf(writer)[0]?.title).toBe("Local last-good")
    expect(contextsOf(writer)[0]?.conditions[0]?.kind).toBe("duplicate-id")
    expect(collisions.at(-1)?.frozenOwner).toBe("local")

    await rm(remote, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({
      contextId: "shared",
      detail: null,
      frozenOwner: "local",
    })
    expect(contextsOf(writer)[0]?.conditions).toEqual([])
  })

  test("a running remote claimant freezes ahead of a late local duplicate", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-local-freeze-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{
      contextId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        ownershipClaims: () => [],
        syncContext: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseContext: async () => {},
        removeContext: async () => true,
        setReloadFailure: () => {},
        setCollision: (contextId, detail, frozenOwner) => {
          collisions.push({ contextId, detail, frozenOwner })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "remote-home",
      sshContextSource("shared", "Remote last-good", "dev-brian"),
    )
    await host.tick()
    const local = await writeContextDirectory(
      contextsRoot,
      "local-home",
      staticContextSource("shared", "Local"),
    )

    await host.tick()

    expect(syncs).toEqual(["remote-home"])
    expect(contextsOf(writer)).toEqual([])
    expect(collisions.at(-1)?.frozenOwner).toBe("remote")

    await rm(local, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({
      contextId: "shared",
      detail: null,
      frozenOwner: "remote",
    })
    expect(syncs).toEqual(["remote-home", "remote-home"])
  })

  test("a remotely assigned daemon hosts the synced ssh context under its canonical machine id", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-hosting-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const machineId = "brian@dev.internal"
    const sessions = createSessionHost({ scope: runtime.scope("services"),
      writer,
      socketPath: join(root, "tend.sock"),
      machineId,
    })
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      sessions,
      machineId,
    })
    running.push({ host, writer })
    await writeContextDirectory(
      contextsRoot,
      "remote",
      `
      import { defineContext, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
        loop: { every: "30s", run(tend, ctx) { return tend.draw({ machine: ctx.machine }) } },
        actions: { machine: { description: "Read hosting identity.", input: {}, run(_tend, _input, ctx) { return { machine: ctx.machine } } } },
      })
      `,
    )

    await host.tick()

    await eventually(() => expect(contextsOf(writer)[0]?.draw).toEqual({ machine: machineId }))
    expect(await host.invokeAction("remote", "machine", {})).toEqual({ machine: machineId })
    expect(contextsOf(writer)[0]?.id).toBe("remote")
    expect(host.declaredFacts("remote")).toEqual({
      machine: machineId,
      terminal: "fake",
    })
  })

  test("a context's loop spawns into itself through the wired session host", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run(tend, ctx) {
            if (ctx.sessions.length === 0) {
              await tend.sessions.spawn({
                displayName: "Worker 1",
                launch: { executable: "sh" },
              })
            }
          },
        },
      })
      `,
    )
    await host.tick()
    await eventually(() => {
      const [context] = contextsOf(writer)
      expect(context.sessions.length).toBe(1)
    })
    const [session] = contextsOf(writer)[0].sessions
    expect(session.displayName).toBe("Worker 1")
    expect(session.terminal).toBe("fake")
    expect(session.machine).toBe("local")
    expect(session.alive).toBe(true)
    expect(session.token.length).toBeGreaterThan(0)
  })

  test("an action runs with validated input, the handle, and fresh props", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          "hello": {
            description: "Say hello and paint it.",
            input: { name: "string", shout: { type: "boolean", optional: true } },
            async run(tend, input: { name: string; shout?: boolean }, ctx) {
              await tend.draw({ greeted: input.name })
              return {
                greeting: input.shout ? input.name.toUpperCase() : input.name,
                sessions: ctx.sessions.length,
              }
            },
          },
        },
      })
      `,
    )
    await host.tick()
    const result = await host.invokeAction("workers", "hello", {
      name: "brian",
      shout: true,
    })
    expect(result).toEqual({ greeting: "BRIAN", sessions: 0 })
    expect(contextsOf(writer)[0].draw).toEqual({ greeted: "brian" })

    await expect(
      host.invokeAction("workers", "hello", { shout: true }),
    ).rejects.toThrow(/name/)
    await expect(
      host.invokeAction("workers", "hello", { name: "x", extra: 1 }),
    ).rejects.toThrow(/extra/)
    await expect(
      host.invokeAction("workers", "nope", {}),
    ).rejects.toThrow(/nope/)
    await expect(host.invokeAction("ghost", "hello", {})).rejects.toThrow(
      /ghost/,
    )
  })

  test("an action knows its caller, and a user-only action is the user's alone", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          machines: {
            description: "Read the recorded session machines.", input: {},
            run(_tend, _input, ctx) { return { machine: ctx.machine, sessions: ctx.sessions.map(session => ({ id: session.id, machine: session.machine })) } },
          },
          who: {
            description: "Name the caller.",
            input: {},
            run(_tend, _input, ctx) {
              return { caller: ctx.caller }
            },
          },
          "shut-down": {
            description: "Only the user shuts the shop.",
            input: {},
            access: "user",
            run() {
              return { closed: true }
            },
          },
        },
      })
      `,
    )
    await host.tick()

    expect(await host.invokeAction("workers", "who", {})).toEqual({
      caller: { kind: "user" },
    })
    expect(await host.invokeAction("workers", "shut-down", {})).toEqual({
      closed: true,
    })

    const { id } = await sessions.userVerbs().spawnInto("workers", {
      displayName: "Agent",
      launch: { executable: "sh" },
    })
    const token = contextsOf(writer)[0].sessions[0]!.token
    expect(await host.invokeAction("workers", "machines", {})).toEqual({ machine: "local", sessions: [{ id, machine: "local" }] })
    await expect(host.invokeAction("workers", "who", {}, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources: ["@action"],
      operations: ["actions.workers.who"], epoch: "who-one" })
    expect(await host.invokeAction("workers", "who", {}, token)).toEqual({
      caller: { kind: "agent", sessionId: id },
    })
    expect(
      await host.invokeAction("workers", "who", {}, {
        sessionId: id,
        contextId: "workers",
      }),
    ).toEqual({ caller: { kind: "agent", sessionId: id } })
    await expect(
      host.invokeAction("workers", "shut-down", {}, token),
    ).rejects.toThrow(
      'The action "shut-down" is the user\'s; the Tend session credential cannot reach it.',
    )
    await expect(
      host.invokeAction("workers", "shut-down", {}, {
        sessionId: id,
        contextId: "workers",
      }),
    ).rejects.toThrow(
      'The action "shut-down" is the user\'s; the Tend session credential cannot reach it.',
    )

    expect(
      host.actionTools({ kind: "user" }).map((tool) => tool.name),
    ).toEqual(["actions.workers.machines", "actions.workers.who", "actions.workers.shut-down"])
    expect(
      host
        .actionTools({ kind: "agent", contextId: "workers" })
        .map((tool) => tool.name),
    ).toEqual(["actions.workers.machines", "actions.workers.who"])
  })

  test("a published all-access action needs an exact session capability across contexts", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld({ grants: true })
    const source = (id: string, actions: string) => `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: ${JSON.stringify(id)},
        title: ${JSON.stringify(id)},
        machine: local({ terminal }),
        actions: { ${actions} },
      })
    `
    await writeContextDirectory(
      contextsRoot,
      "workers",
      source(
        "workers",
        `local: {
          description: "Stay within Workers.",
          input: {},
          run() { return { local: true } },
        }`,
      ),
    )
    await writeContextDirectory(
      contextsRoot,
      "prs",
      source(
        "prs",
        `watch: {
          description: "Watch a pull request.",
          input: { pr: "number" },
          access: "all",
          run(_tend, input, ctx) {
            return { contextId: ctx.id, caller: ctx.caller, pr: input.pr }
          },
        },
        report: {
          description: "Report from a PR lane.",
          input: {},
          run() { return { reported: true } },
        }`,
      ),
    )
    await host.tick()

    const { id } = await sessions.userVerbs().spawnInto("workers", {
      displayName: "Agent",
      launch: { executable: "sh" },
    })
    const token = contextsOf(writer)
      .find(({ id: contextId }) => contextId === "workers")!
      .sessions[0]!.token

    expect(
      host
        .actionTools({ kind: "agent", contextId: "workers" })
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["actions.prs.watch", "actions.workers.local"])
    await expect(host.invokeAction("prs", "watch", { pr: 3129 }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources: ["@action"],
      operations: ["actions.prs.watch"], epoch: "watch-prs" })
    expect(await host.invokeAction("prs", "watch", { pr: 3129 }, token)).toEqual({
      contextId: "prs",
      caller: { kind: "agent", sessionId: id },
      pr: 3129,
    })
    expect(
      await host.invokeAction("prs", "watch", { pr: 3130 }, {
        sessionId: id,
        contextId: "workers",
      }),
    ).toEqual({
      contextId: "prs",
      caller: { kind: "agent", sessionId: id },
      pr: 3130,
    })
    await expect(
      host.invokeAction("prs", "report", {}, token),
    ).rejects.toThrow("cannot reach that procedure")
    await expect(
      host.invokeAction("prs", "report", {}, {
        sessionId: id,
        contextId: "workers",
      }),
    ).rejects.toThrow("cannot reach that procedure")
  })

  test("a direct action bootstraps its owning context's declared session capability", async () => {
    const { contextsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    await writeContextDirectory(contextsRoot, "workers", `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineContext({ id: "workers", title: "Workers", machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.workers.review"] }] } },
        actions: { review: { description: "Review.", input: {}, run(_tend, _input, ctx) { return { caller: ctx.caller } } } },
      })
    `)
    await host.tick()
    const session = await sessions.userVerbs().spawnInto("workers", { displayName: "Existing", launch: { executable: "sh" } })
    const token = writer.current().contexts.find((context) => context.id === "workers")!.sessions.find((entry) => entry.id === session.id)!.token
    expect(await host.invokeAction("workers", "review", {}, token)).toEqual({ caller: { kind: "agent", sessionId: session.id } })
    expect(await grantJournal!.list()).toMatchObject([{ operation: "actions.workers.review", resource: "@action", outcome: "succeeded" }])
  })

  test("a Day-owned agent reaches only the granted Workers action and resource", async () => {
    const { contextsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    const source = (id: string, actions: string) => `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineContext({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(id)}, machine: local({ terminal }), actions: { ${actions} } })
    `
    await writeContextDirectory(contextsRoot, "day", source("day", ""))
    await writeContextDirectory(contextsRoot, "workers", source("workers", `answer: {
      description: "Answer for one worker.", input: { workerId: "string" }, access: "user", delegable: true, grantResource: "workerId",
      run(_tend, input, ctx) { return { workerId: input.workerId, caller: ctx.caller } },
    }, refuse: {
      description: "Refuse one worker's ask.", input: { workerId: "string" }, access: "user", delegable: true, grantResource: "workerId",
      run() { throw new Error("The answer was held.") },
    }`))
    await host.tick()
    const double = await sessions.userVerbs().spawnInto("day", { displayName: "Double", launch: { executable: "sh" } })
    const worker = await sessions.userVerbs().spawnInto("workers", { displayName: "Worker", launch: { executable: "sh" } })
    const other = await sessions.userVerbs().spawnInto("workers", { displayName: "Other worker", launch: { executable: "sh" } })
    const token = writer.current().contexts.find((context) => context.id === "day")!.sessions.find((session) => session.id === double.id)!.token
    expect(token).toBeDefined()
    expect(host.actionTools({ kind: "agent", contextId: "day" }).map((tool) => tool.name)).toContain("actions.workers.answer")
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    const grant = await sessions.verbsFor("day").mintGrant!({ sessionId: double.id, for: "user", resources: [worker.id], operations: ["actions.workers.answer", "actions.workers.refuse"], epoch: "afk-one" })
    expect(await host.invokeAction("workers", "answer", { workerId: worker.id }, token)).toEqual({ workerId: worker.id, caller: { kind: "agent", sessionId: double.id } })
    expect(await grantJournal!.list()).toMatchObject([{ grantId: grant.id, sessionId: double.id, operation: "actions.workers.answer", resource: worker.id, outcome: "succeeded" }])
    await expect(host.invokeAction("workers", "refuse", { workerId: worker.id }, token)).rejects.toThrow("The answer was held.")
    expect(await grantJournal!.list()).toMatchObject([{ outcome: "succeeded" }, { operation: "actions.workers.refuse", outcome: "unknown" }])
    await expect(host.invokeAction("workers", "answer", { workerId: other.id }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").revokeGrant!({ id: grant.id })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").mintGrant!({ sessionId: double.id, for: "user", resources: [worker.id], operations: ["actions.workers.answer"], epoch: "afk-two" })
    await writer.write((document) => {
      const moved = document.contexts.find((context) => context.id === "day")!.sessions.find((session) => session.id === double.id)!
      return { ...document, contexts: document.contexts.map((context) => context.id === "day"
        ? { ...context, sessions: context.sessions.filter((session) => session.id !== double.id) }
        : context.id === "workers" ? { ...context, sessions: [...context.sessions, moved] } : context) }
    })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    expect(await grantJournal!.list()).toHaveLength(2)
  })

  test("a hosted action advertises and receives nested prototype fields as inert own data", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      const prototypeFields = {
        ["__proto__"]: "string",
        constructor: "string",
        toString: "string",
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          inspect: {
            description: "Inspect inert input.",
            input: {
              ...prototypeFields,
              nested: { type: "object", properties: prototypeFields },
            },
            run(_tend, input) {
              return {
                rootPrototypeIsNull: Object.getPrototypeOf(input) === null,
                nestedPrototypeIsNull:
                  Object.getPrototypeOf(input.nested) === null,
                rootKeys: Object.keys(input),
                nestedKeys: Object.keys(input.nested),
                echoed: input,
              }
            },
          },
          cycle: {
            description: "Return an impossible JSON result.",
            input: {},
            run() {
              const result: Record<string, unknown> = {}
              result.self = result
              return result
            },
          },
        },
      })
      `,
    )
    await host.tick()
    const input = JSON.parse(`{
      "__proto__":"top proto",
      "constructor":"top constructor",
      "toString":"top string",
      "nested":{
        "__proto__":"nested proto",
        "constructor":"nested constructor",
        "toString":"nested string"
      }
    }`)
    const [tool] = host.actionTools({ kind: "user" })

    expect(Object.keys(tool!.input.properties!)).toEqual([
      "__proto__",
      "constructor",
      "toString",
      "nested",
    ])
    const result = await host.invokeAction("workers", "inspect", input) as {
      rootPrototypeIsNull: boolean
      nestedPrototypeIsNull: boolean
      rootKeys: string[]
      nestedKeys: string[]
      echoed: Record<string, unknown> & { nested: Record<string, unknown> }
    }
    expect(result).toEqual({
      rootPrototypeIsNull: true,
      nestedPrototypeIsNull: true,
      rootKeys: ["__proto__", "constructor", "toString", "nested"],
      nestedKeys: ["__proto__", "constructor", "toString"],
      echoed: input,
    })
    expect(Object.keys(result.echoed)).toEqual(Object.keys(input))
    expect(Object.keys(result.echoed.nested)).toEqual(Object.keys(input.nested))
    await expect(host.invokeAction("workers", "cycle", {})).rejects.toThrow(
      "the action result cannot be carried as JSON — it contains a cycle.",
    )
  })

  test("a hosted action result receives JSON's toJSON property keys", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          keys: {
            description: "Return key-sensitive JSON.",
            input: {},
            run() {
              const calls: string[][] = []
              return {
                toJSON(rootKey: string) {
                  calls.push(["root", rootKey])
                  return {
                    rootKey,
                    nested: {
                      toJSON(propertyKey: string) {
                        calls.push(["nested", propertyKey])
                        return { key: propertyKey }
                      },
                    },
                    list: [{
                      toJSON(indexKey: string) {
                        calls.push(["array", indexKey])
                        return { key: indexKey }
                      },
                    }],
                    calls,
                    toJSON(replacementKey: string) {
                      calls.push(["replacement", replacementKey])
                      return { wrong: replacementKey }
                    },
                  }
                },
              }
            },
          },
        },
      })
      `,
    )
    await host.tick()

    expect(await host.invokeAction("workers", "keys", {})).toEqual({
      rootKey: "",
      nested: { key: "nested" },
      list: [{ key: "0" }],
      calls: [
        ["root", ""],
        ["nested", "nested"],
        ["array", "0"],
      ],
    })
  })

  test("a hosted action carries boxed primitives and ignores array hooks", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          boxed: {
            description: "Return boxed JSON.",
            input: {},
            run() {
              const list = [new Number(3), new Boolean(true), new String("x")]
              Object.defineProperty(list, "map", {
                get() { throw new Error("array map was read") },
              })
              return {
                number: new Number(7),
                boolean: new Boolean(false),
                string: new String("ab"),
                list,
              }
            },
          },
          "boxed-bigint": {
            description: "Refuse boxed BigInt.",
            input: {},
            run() { return { value: Object(1n) } },
          },
        },
      })
      `,
    )
    await host.tick()

    expect(await host.invokeAction("workers", "boxed", {})).toEqual({
      number: 7,
      boolean: false,
      string: "ab",
      list: [3, true, "x"],
    })
    await expect(
      host.invokeAction("workers", "boxed-bigint", {}),
    ).rejects.toThrow(
      "the action result.value is a bigint, which JSON cannot carry.",
    )
  })

  test("a real move greets its arrival; a throwing arrival wears the frame", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "source",
      contextSource("source", "Source", "s"),
    )
    await writeContextDirectory(
      contextsRoot,
      "greeting",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-9"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "greeting",
        title: "Greeting",
        machine: local({ terminal }),
        arrival: {
          async run(tend, session) {
            if (session.displayName.includes("bad")) {
              throw new Error("this one is refused at the door")
            }
            await tend.draw({ greeted: session.displayName })
          },
        },
      })
      `,
    )
    await host.tick()
    const spawn = await sessions
      .verbsFor("source")
      .spawn({ displayName: "Welcome", launch: { executable: "sh" } })
    await sessions.verbsFor("source").move(spawn.id, "greeting")
    await eventually(() => {
      const greeting = contextsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.sessions.length).toBe(1)
      expect(greeting.draw).toEqual({ greeted: "Welcome" })
    })

    const bad = await sessions
      .verbsFor("source")
      .spawn({ displayName: "bad apple", launch: { executable: "sh" } })
    await sessions.verbsFor("source").move(bad.id, "greeting")
    await eventually(() => {
      const greeting = contextsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.conditions).toEqual([
        { kind: "arrival-failing", detail: "this one is refused at the door" },
      ])
    })
  })

  test("an arrival finishing after replacement cannot narrate on the new activation", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const gateSymbol = Symbol.for("tend.test.replaced-arrival")
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    Reflect.set(globalThis, gateSymbol, () => {
      entered()
      return gate
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "greeting",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "greeting",
        title: "Old greeting",
        machine: local({ terminal }),
        arrival: {
          async run() {
            await (globalThis as any)[Symbol.for("tend.test.replaced-arrival")]()
            throw new Error("obsolete arrival failure")
          },
        },
      })
      `,
    )
    try {
      await host.tick()
      const pending = host.runArrival("greeting", {
        id: "sess-1",
        displayName: "Hello",
        alive: true,
      })
      await started
      await writeFile(
        join(directory, "tend.context.ts"),
        contextSource("greeting", "New greeting", "new"),
      )
      await host.tick()
      await host.reload("greeting")
      release()
      await pending

      expect(contextsOf(writer)[0].title).toBe("New greeting")
      expect(
        contextsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "arrival-failing",
        ),
      ).toBe(false)
    } finally {
      Reflect.deleteProperty(globalThis, gateSymbol)
    }
  })

  test("a duplicate standoff over a dormant record keeps its sessions (§11)", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    /* A record with sessions whose directory is gone — the daemon knows it
       only from the document (a restart, or a removed dir). */
    await writer.write((document) => ({
      ...document,
      contexts: [
        {
          id: "shared",
          title: "The Real Title",
          updatedRevision: 0,
          draw: { standing: true },
          view: {
            href: "/v1/views/shared/stale",
            fingerprint: "stale",
          },
          pendingVersion: null,
          conditions: [],
          sessions: [
            {
              id: "sess-1",
              displayName: "Survivor",
              alive: true,
              machine: "local",
              terminal: "fake",
              terminalSessionId: "t-1",
              token: "tok",
              launch: { executable: "sh" },
              card: { context: null, agent: null },
            },
          ],
        },
      ],
    }))
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("shared")
    expect(context.title).toBe("The Real Title")
    expect(context.draw).toEqual({ standing: true })
    expect(context.sessions.length).toBe(1)
    expect(context.conditions[0].kind).toBe("duplicate-id")
    expect(context.view).toBeNull()
  })

  test("the board order is the sorted discovery order", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "zulu",
      contextSource("zulu-context", "Z", "z"),
    )
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("alpha-context", "A", "a"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual([
      "alpha-context",
      "zulu-context",
    ])
  })

  test("draws persist across a reload — the region is not blanked", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    /* The broken edit must not blank what the working version drew. */
    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("busted")\nexport default {}`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
  })

  test("a station's board survives reconciliation unchanged, as a session's does", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(contextsRoot, "workers", staticContextSource("workers", "Workers"))
    await host.tick()
    await createSessionBoards({ writer }).patch(
      { context: "workers", board: "plan", create: true, ops: [{ op: "add", shape: boardRect("parser") }] },
      { kind: "user" },
    )
    const drawn = boardsOf(writer, "workers")
    expect(drawn?.plan?.shapes).toEqual([boardRect("parser")])
    const revision = writer.current().revision

    await host.tick()

    expect(boardsOf(writer, "workers")).toEqual(drawn)
    /* Nothing changed, so the pass publishes nothing. */
    expect(writer.current().revision).toBe(revision)
  })

  test("a station's board survives a daemon restart from the state document", async () => {
    const world = await openWorld()
    await writeContextDirectory(world.contextsRoot, "workers", staticContextSource("workers", "Workers"))
    await world.host.tick()
    await createSessionBoards({ writer: world.writer }).patch(
      { context: "workers", board: "plan", create: true, ops: [{ op: "add", shape: boardRect("parser") }] },
      { kind: "user" },
    )
    const drawn = boardsOf(world.writer, "workers")
    expect(drawn?.plan?.shapes).toEqual([boardRect("parser")])
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld({
      contextsRoot: world.contextsRoot,
      stateDirectory: world.stateDirectory,
    })
    await restarted.host.tick()

    expect(boardsOf(restarted.writer, "workers")).toEqual(drawn)
  })

  test("the board hears what each definition declares, and a released pin hands the context back", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-machine-pin-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const declarations: Array<ReadonlyMap<string, string>> = []
    const released: string[] = []
    let pinnedRemotely = true
    /* The pin outlives an unreachable machine: removal keeps failing, which
       is exactly the standoff the release verb exists to end. */
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
      machinePins: {
        declareMachines: (machines) => declarations.push(new Map(machines)),
      },
      remoteContexts: {
        ready: async () => {},
        ownershipForSource: (directoryName) =>
          pinnedRemotely && directoryName === "roamer-home"
            ? { contextId: "roamer" }
            : undefined,
        ownershipClaims: () =>
          pinnedRemotely
            ? [{ contextId: "roamer", sourceName: "roamer-home", host: "dev-box" }]
            : [],
        syncContext: async () => {},
        releaseContext: async (contextId) => {
          released.push(contextId)
          pinnedRemotely = false
        },
        removeContext: async () => false,
        setReloadFailure: () => {},
        setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const roamer = (machine: string) => `
      import { defineContext, local, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "roamer",
        title: "Roamer",
        machine: ${machine},
      })
      `
    const directory = await writeContextDirectory(
      contextsRoot,
      "roamer-home",
      roamer(`ssh({ host: "dev-brian", terminal })`),
    )

    await host.tick()
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "dev-brian"]]))
    expect(contextsOf(writer)).toEqual([])

    /* The definition comes home while the pin cannot be handed back. The
       board now carries both names — that disagreement is the whole point. */
    await writeFile(
      join(directory, "tend.context.ts"),
      roamer(`local({ terminal })`),
    )
    await host.tick()
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "local"]]))
    expect(contextsOf(writer)).toEqual([])

    await host.releaseMachinePin("roamer")
    expect(released).toEqual(["roamer"])
    expect(contextsOf(writer).map(({ id }) => id)).toEqual(["roamer"])
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "local"]]))
  })

  test("a context no pin holds is refused a release rather than quietly reconciled", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-machine-pin-absent-"))
    const contextsRoot = join(root, "contexts")
    const stateDirectory = join(root, "state")
    await mkdir(contextsRoot, { recursive: true })
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const host = startHosting({
      contextsRoot,
      stateDirectory,
      writer,
    })
    running.push({ host, writer })
    await expect(host.releaseMachinePin("roamer")).rejects.toThrow(
      /is not held by another machine/,
    )
  })
})

describe("native stations from the shipped root", () => {
  const nativeSource = (id: string, title: string, marker: string) =>
    `${staticContextSource(id, title)}\n// ${marker}\n`

  test("a native station hosts from the second root and lists as a native", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "shells",
      staticContextSource("shells", "Shells"),
    )
    await world.host.tick()

    expect(contextsOf(world.writer).map(({ id, title }) => [id, title])).toEqual([
      ["shells", "Shells"],
    ])
    expect(world.host.stations()).toEqual([
      { name: "shells", origin: "native", contextId: "shells", title: "Shells" },
    ])
  })

  test("a fresh install's Workers, bundled with its shipped settings, reaches its first draw with no frame failure (LD-09)", async () => {
    const world = await openWorld({ native: true })
    /* The resource the app ships: the bundle writer's own tree and settings.json. */
    const resource = join(world.stateDirectory, "..", "resource")
    await writeContextSourceBundle(join(import.meta.dir, "../../../.."), resource)
    await cp(join(resource, "native", "workers"), join(world.nativeStationsRoot, "workers"), { recursive: true })
    /* Workers keeps its roster, asks and requests under the state root: a private one. */
    privateStateHome(join(world.stateDirectory, "..", "xdg-state"))
    await world.host.tick()
    const workers = () => contextsOf(world.writer).find((context) => context.id === "workers")
    await eventually(() => {
      const record = workers()
      expect(record?.draw !== null || record?.conditions.some((condition) => condition.kind === "loop-failing")).toBe(true)
    })
    expect(workers()?.conditions).toEqual([])
    expect(workers()?.draw).toMatchObject({ workers: [], repositories: [], machine: "local" })
    expect(workers()?.draw).not.toHaveProperty("login")
  })

  test("the same name in both roots hosts the user's directory, not the native", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "shells",
      staticContextSource("shells", "Native Shells"),
    )
    await writeContextDirectory(
      world.contextsRoot,
      "shells",
      staticContextSource("shells", "My Shells"),
    )
    await world.host.tick()

    expect(contextsOf(world.writer).find((context) => context.id === "shells")?.title).toBe(
      "My Shells",
    )
    expect(world.host.stations()).toEqual([
      { name: "shells", origin: "written", contextId: "shells", title: "My Shells" },
    ])
  })

  test("a native with no overlay hosts from the composed directory and inspectSource reads it", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "shells",
      nativeSource("shells", "Shells", "native-source-marker"),
    )
    await world.host.tick()

    const composed = join(world.stateDirectory, "stations", "shells")
    expect(
      await readFile(join(composed, "tend.context.ts"), "utf8"),
    ).toContain("native-source-marker")

    const inspection = await world.host.inspectSource({ contextId: "shells" })
    expect(inspection.status).toBe("ready")
    if (inspection.status !== "ready") throw new Error("expected a ready native source")
    const entry = inspection.source.files.find((file) => file.path === "tend.context.ts")
    expect(Buffer.from(entry!.contents, "base64").toString()).toContain("native-source-marker")
  })

  test("a change in the shipped tree recomposes and stands a pending version", async () => {
    const world = await openWorld({ native: true })
    const directory = await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      nativeSource("alpha", "Alpha", "shipped-one"),
    )
    await world.host.tick()
    expect(contextsOf(world.writer)[0].pendingVersion).toBeNull()

    await writeFile(
      join(directory, "tend.context.ts"),
      nativeSource("alpha", "Alpha", "shipped-two"),
    )
    await world.host.tick()

    const composed = join(world.stateDirectory, "stations", "alpha", "tend.context.ts")
    expect(await readFile(composed, "utf8")).toContain("shipped-two")
    expect(contextsOf(world.writer)[0].pendingVersion).not.toBeNull()
  })

  test("replacing a native is refused with the daemon's sentence", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "shells",
      staticContextSource("shells", "Shells"),
    )
    await world.host.tick()

    const filesystem = openContextSourceFilesystem()
    const parent = filesystem.openRoot(realpathSync(world.contextsRoot))
    const expectedParentIdentity = filesystem.identity(parent)
    parent.close()
    try {
      expect(
        await world.host.preflightReplacement({
          directoryName: "shells",
          expectedContextId: "shells",
          expectedSourceDigest: "f".repeat(64),
          expectedParentIdentity,
          filesystem,
        }),
      ).toEqual({ status: "rejected", reason: "native" })
      await expect(
        world.host.installPreparedReplacement(
          { directoryName: "shells" } as unknown as Parameters<
            ContextHost["installPreparedReplacement"]
          >[0],
        ),
      ).rejects.toThrow("A shipped station cannot be replaced; customize it first.")
    } finally {
      filesystem.close()
    }
  })

  test("customize copies a shipped station into the user's root and the station is then written", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      nativeSource("alpha", "Alpha", "native-marker"),
    )
    await world.host.tick()

    await world.host.customizeStation("alpha")
    await expect(world.host.customizeStation("alpha")).rejects.toThrow(
      'The station "alpha" is not a shipped station.',
    )

    const copied = await readFile(
      join(world.contextsRoot, "alpha", "tend.context.ts"),
      "utf8",
    )
    const shipped = await readFile(
      join(world.nativeStationsRoot, "alpha", "tend.context.ts"),
      "utf8",
    )
    expect(copied).toBe(shipped)

    await writeContextDirectory(
      world.contextsRoot,
      "alpha",
      nativeSource("alpha", "Alpha", "written-marker"),
    )
    await world.host.tick()

    expect(world.host.stations()).toEqual([
      { name: "alpha", origin: "written", contextId: "alpha", title: "Alpha" },
    ])
    const inspection = await world.host.inspectSource({ contextId: "alpha" })
    expect(inspection.status).toBe("ready")
    if (inspection.status !== "ready") throw new Error("expected a ready written source")
    const entry = inspection.source.files.find((file) => file.path === "tend.context.ts")
    expect(Buffer.from(entry!.contents, "base64").toString()).toContain("written-marker")
  })

  test("customize refuses a written station and a destination already holding an entry", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha"),
    )
    await writeContextDirectory(
      world.contextsRoot,
      "mine",
      staticContextSource("mine", "Mine"),
    )
    await world.host.tick()

    await expect(world.host.customizeStation("mine")).rejects.toThrow(
      'The station "mine" is not a shipped station.',
    )
    /* An entry lands at the destination without a pass seeing it: the state
       still says native, but a written station now stands there. */
    await writeContextDirectory(
      world.contextsRoot,
      "alpha",
      staticContextSource("alpha", "Alpha"),
    )
    await expect(world.host.customizeStation("alpha")).rejects.toThrow(
      'The station "alpha" already has a copy in the stations directory.',
    )
  })
})

describe("provider credentials", () => {
  const credentialSource = (id: string, credentials: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal }),
  credentials: ${credentials},
  actions: {
    read: {
      description: "Read a credential",
      input: { name: { type: "string" } },
      async run(tend, input: { name: string }) { return { value: await tend.credentials.read(input.name) } },
    },
    rotate: {
      description: "Write a credential back",
      input: { name: { type: "string" }, value: { type: "string" } },
      async run(tend, input: { name: string; value: string }) {
        await tend.credentials.write(input.name, input.value)
        return {}
      },
    },
  },
})
`

  test("a station reads what the person entered on this host, and refuses in the daemon's words before", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(contextsRoot, "day", credentialSource("day", '["LINEAR_API_KEY"]'))
    await host.tick()

    await expect(host.invokeAction("day", "read", { name: "LINEAR_API_KEY" })).rejects.toThrow(
      'The credential "LINEAR_API_KEY" is not entered; enter it in Settings › Credentials.',
    )
    await host.enterCredential({ name: "LINEAR_API_KEY", value: "lin_api_entered" })

    expect(await host.invokeAction("day", "read", { name: "LINEAR_API_KEY" })).toEqual({ value: "lin_api_entered" })
  })

  test("the writable station writes back into its host's 0600 store; a read-only one is refused", async () => {
    const { contextsRoot, stateDirectory, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "day",
      credentialSource("day", '[{ name: "GOOGLE_REFRESH_TOKEN", writable: true }]'),
    )
    await writeContextDirectory(contextsRoot, "backlog", credentialSource("backlog", '["GOOGLE_REFRESH_TOKEN"]'))
    await host.tick()
    await host.enterCredential({ name: "GOOGLE_REFRESH_TOKEN", value: "first" })

    await host.invokeAction("day", "rotate", { name: "GOOGLE_REFRESH_TOKEN", value: "rotated" })
    await expect(
      host.invokeAction("backlog", "rotate", { name: "GOOGLE_REFRESH_TOKEN", value: "stolen" }),
    ).rejects.toThrow('The credential "GOOGLE_REFRESH_TOKEN" is written back only by "day".')

    const file = join(stateDirectory, "credentials", "GOOGLE_REFRESH_TOKEN")
    expect(await readFile(file, "utf8")).toBe("rotated")
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(await host.invokeAction("backlog", "read", { name: "GOOGLE_REFRESH_TOKEN" })).toEqual({ value: "rotated" })
  })

  test("the host lists every declared credential once, with who declares it and whether it is entered", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "day",
      credentialSource("day", '["LINEAR_API_KEY", { name: "GOOGLE_REFRESH_TOKEN", writable: true }]'),
    )
    await writeContextDirectory(contextsRoot, "backlog", credentialSource("backlog", '["LINEAR_API_KEY"]'))
    await host.tick()
    await host.enterCredential({ name: "LINEAR_API_KEY", value: "lin_api_entered" })

    expect(await host.credentials()).toEqual([
      { name: "GOOGLE_REFRESH_TOKEN", entered: false, stations: [{ id: "day", writable: true }] },
      {
        name: "LINEAR_API_KEY",
        entered: true,
        stations: [{ id: "backlog", writable: false }, { id: "day", writable: false }],
      },
    ])
    await expect(host.enterCredential({ name: "JEV_KEY", value: "x" })).rejects.toThrow(
      'No station on this host declares the credential "JEV_KEY".',
    )
  })
})

describe("station settings", () => {
  const settingsSource =(id: string, title: string, settings: string) => `
import { defineContext, local, setting, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  settings: { ${settings} },
  actions: {
    read: {
      description: "Read a configured value",
      input: {},
      run(tend) { return { login: tend.settings.login } },
    },
  },
})
`
  const writeSettings = (contextsRoot: string, name: string, values: object) =>
    writeFile(join(contextsRoot, name, "settings.json"), JSON.stringify(values))
  /* A station declaring its own agent program, so a spawn into it can be
     told apart from one that got the daemon's repair program. */
  const agentSettingsSource = (executable: string) => `
import { defineContext, local, setting, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: "alpha",
  title: "Alpha",
  machine: local({ terminal, agent: pi({ executable: ${JSON.stringify(executable)} }) }),
  settings: { login: setting.text({ title: "Login", default: "me" }) },
})
`
  /* The conversation host's custody, recording what the session verbs
     hand it: where the conversation spawns, which program runs, what it is
     told first and where it stands. Nothing launches. */
  const recordRepairSpawns = (sessions: SessionHost) => {
    const spawned: Array<{ contextId: string; displayName: string; executable: string; prompt?: string; cwd?: string }> = []
    /* Only the verb a repair reaches, typed against the real custody so its
       signature cannot drift; a spawn path that reached any other member
       would fail here as an undefined call. */
    const custody: Pick<ConversationCustody, "spawnInto"> = {
      spawnInto: async (contextId, input) => {
        spawned.push({
          contextId,
          displayName: input.displayName,
          executable: input.program.command({ stateDir: "/state" }).executable,
          ...(input.prompt === undefined ? {} : { prompt: input.prompt }),
          ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
        })
        return { id: `fix-${spawned.length}` }
      },
    }
    sessions.wireConversations(custody as ConversationCustody)
    return spawned
  }

  test("a missing required setting refuses evaluation and stands as needs setup", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await host.tick()

    const refusal =
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    expect(contextsOf(writer)[0].id).toBe("dir:alpha")
    expect(contextsOf(writer)[0].conditions[0]).toEqual({
      kind: "reload-failing",
      detail: refusal,
    })
    /* The schema the refused definition declared still reaches the row and
       the configure verb: a station refused by its settings is exactly the
       one the sheet and an agent must be able to fill in. */
    expect(host.stations()).toEqual([
      {
        name: "alpha",
        origin: "written",
        needsSetup: refusal,
        settings: {
          schema: { login: { kind: "text", title: "Login" } },
          values: {},
          file: join(contextsRoot, "alpha", "settings.json"),
        },
      },
    ])
    await host.configureStation("alpha", { login: "you" })
    await host.tick()
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
    expect(host.stations()[0]!.settings?.values).toEqual({ login: "you" })
  })

  test("the file's values reach the handle as tend.settings", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeSettings(contextsRoot, "alpha", { login: "me" })
    await host.tick()

    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })
    const [row] = host.stations()
    expect(row?.settings?.values).toEqual({ login: "me" })
    expect(row?.settings?.file).toBe(join(contextsRoot, "alpha", "settings.json"))
    expect(row?.needsSetup).toBeUndefined()
  })

  test("a normal reload publishes the replacement settings schema immediately", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeSettings(contextsRoot, "alpha", { login: "me" })
    await host.tick()
    expect(host.stations()[0]?.settings?.schema).toEqual({
      login: { kind: "text", title: "Login" },
    })

    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource(
        "alpha",
        "Alpha",
        'login: setting.text({ title: "Login" }), token: setting.text({ title: "Access token" })',
      ),
    )
    await host.tick()

    expect(host.stations()[0]?.settings?.schema).toEqual({
      login: { kind: "text", title: "Login" },
      token: { kind: "text", title: "Access token" },
    })
    expect(host.stations()[0]?.needsSetup).toContain('The setting "token"')
  })

  test("machineOf chooses the ssh machine the settings name", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      `
      import { defineContext, local, ssh, setting, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "alpha",
        title: "Alpha",
        machine: local({ terminal }),
        settings: { machine: setting.machine({ title: "Where" }) },
        machineOf: (settings) => settings.machine === "local"
          ? local({ terminal })
          : ssh({ host: settings.machine, terminal }),
      })
      `,
    )
    await writeSettings(contextsRoot, "alpha", { machine: "devbox" })
    await host.tick()

    expect(contextsOf(writer)[0].conditions[0]?.detail).toContain("declares an ssh machine")
  })

  test("configureStation writes the file and the next pass stands it pending", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await host.tick()
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })

    await host.configureStation("alpha", { login: "you" })
    await expect(
      readFile(join(contextsRoot, "alpha", "settings.json"), "utf8"),
    ).resolves.toBe('{\n  "login": "you"\n}\n')
    expect(contextsOf(writer)[0].pendingVersion).not.toBeNull()

    const pending = contextsOf(writer)[0].pendingVersion!.fingerprint
    await host.reload("alpha", pending)
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("a settings-only reload runs the new tend/settings import and pins it across restart", async () => {
    const { contextsRoot, stateDirectory, writer, host } = await openWorld()
    await writeContextDirectory(contextsRoot, "alpha", `
      import { defineContext, local, setting, type Terminal } from "tend"
      import values from "tend/settings"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "alpha", title: "Alpha", machine: local({ terminal }),
        settings: { login: setting.text({ title: "Login", default: "me" }) },
        actions: { read: { description: "Read the imported value", input: {},
          run() { return { login: values.login } } } },
      })
    `)
    await writeSettings(contextsRoot, "alpha", { login: "old" })
    await host.tick()
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "old" })

    await host.configureStation("alpha", { login: "new" })
    const pending = contextsOf(writer)[0].pendingVersion?.fingerprint
    expect(pending).toBeDefined()
    await host.reload("alpha", pending)
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "new" })

    await closeWorld(host, writer)
    const restarted = await restartWorld({ contextsRoot, stateDirectory })
    await restarted.host.tick()
    expect(await restarted.host.invokeAction("alpha", "read", {})).toEqual({ login: "new" })
  })

  test("a settings-only machine change hands the built controller to the new host", async () => {
    const shipped: Array<{ host: string; source: string }> = []
    const world = await openWorld({ remoteContexts: {
      ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
      syncContext: async (input, beforeSync) => {
        await beforeSync?.()
        shipped.push({ host: input.host, source: input.directory })
      },
      releaseContext: async () => {}, removeContext: async () => true,
      setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    } })
    await writeContextDirectory(world.contextsRoot, "alpha", `
      import { defineContext, local, ssh, setting, type Terminal } from "tend"
      import values from "tend/settings"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "alpha", title: "Alpha",
        machine: values.machine === "local" ? local({ terminal }) : ssh({ host: values.machine, terminal }),
        settings: { machine: setting.machine({ title: "Where" }) },
      })
    `)
    await writeSettings(world.contextsRoot, "alpha", { machine: "local" })
    await world.host.tick()
    expect(world.host.declaredFacts("alpha")?.machine).toBe("local")

    await world.host.configureStation("alpha", { machine: "devbox" })
    expect(shipped).toEqual([{ host: "devbox", source: join(world.contextsRoot, "alpha") }])
    expect(world.host.declaredFacts("alpha")).toBeUndefined()
  })

  test("an unknown setting refuses and nothing is written", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await host.tick()

    await expect(host.configureStation("alpha", { nope: "x" })).rejects.toThrow(
      'The setting "nope" is not one "alpha" declares.',
    )
    await expect(
      readFile(join(contextsRoot, "alpha", "settings.json"), "utf8"),
    ).rejects.toThrow()
    await expect(host.configureStation("ghost", {})).rejects.toThrow(
      'There is no station named "ghost".',
    )
  })

  test("configureStation on a shipped station writes the overlay and reload applies it", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await world.host.tick()
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })

    await world.host.configureStation("alpha", { login: "you" })
    await expect(
      readFile(join(world.contextsRoot, "alpha", "settings.json"), "utf8"),
    ).resolves.toBe('{\n  "login": "you"\n}\n')
    expect(contextsOf(world.writer)[0].pendingVersion).not.toBeNull()

    const pending = contextsOf(world.writer)[0].pendingVersion!.fingerprint
    await world.host.reload("alpha", pending)
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("an overlay holding only settings.json does not shadow the native", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await mkdir(join(world.contextsRoot, "alpha"), { recursive: true })
    await writeSettings(world.contextsRoot, "alpha", { login: "you" })
    await world.host.tick()

    expect(world.host.stations()).toEqual([
      {
        name: "alpha",
        origin: "native",
        contextId: "alpha",
        title: "Alpha",
        settings: {
          schema: { login: { kind: "text", title: "Login", default: "me" } },
          values: { login: "you" },
          file: join(world.contextsRoot, "alpha", "settings.json"),
        },
      },
    ])
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("customize over a standing overlay keeps the person's settings and writes the station", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await mkdir(join(world.contextsRoot, "alpha"), { recursive: true })
    await writeSettings(world.contextsRoot, "alpha", { login: "you" })
    await world.host.tick()

    await world.host.customizeStation("alpha")

    expect(
      JSON.parse(await readFile(join(world.contextsRoot, "alpha", "settings.json"), "utf8")),
    ).toEqual({ login: "you" })
    await world.host.tick()
    expect(world.host.stations()).toEqual([
      {
        name: "alpha",
        origin: "written",
        contextId: "alpha",
        title: "Alpha",
        settings: {
          schema: { login: { kind: "text", title: "Login", default: "me" } },
          values: { login: "you" },
          file: join(world.contextsRoot, "alpha", "settings.json"),
        },
      },
    ])
  })

  test("the repair brief names the refusal, the settings file and the schema", async () => {
    const { contextsRoot, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeFile(join(directory, "README.md"), "# Alpha\n")
    await host.tick()

    const refusal =
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    expect(await host.repairBrief("alpha")).toEqual({
      contextId: "dir:alpha",
      directory,
      title: "alpha",
      brief: [
        `Tend could not run the station "alpha" at ${directory}.`,
        `The daemon said: ${refusal}`,
        `Its settings file is ${join(directory, "settings.json")}. It declares: ${JSON.stringify({ login: { kind: "text", title: "Login" } }, null, 2)}`,
        `Read ${join(directory, "README.md")} for what the station is.`,
        `Edit the files under ${directory}; Tend re-reads the directory on every change and the station starts when it evaluates. Say what you changed when you are done.`,
      ].join("\n"),
    })
  })

  test("the repair brief for a directory that cannot build names the daemon's sentence", async () => {
    const { contextsRoot, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "typo",
      `import { nope } from "tend"\nexport default nope`,
    )
    await host.tick()

    const brief = await host.repairBrief("typo")
    expect(brief.contextId).toBe("dir:typo")
    expect(brief.title).toBe("typo")
    expect(brief.brief.split("\n")[0]).toBe(
      `Tend could not run the station "typo" at ${directory}.`,
    )
    expect(brief.brief).toContain("The daemon said: ")
    expect(brief.brief).not.toContain("Its settings file is")
    expect(brief.brief).toContain(`Edit the files under ${directory};`)
  })

  test("the repair brief for a running station says its settings refused", async () => {
    const { contextsRoot, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await host.tick()
    await writeFile(join(directory, "settings.json"), JSON.stringify({ nope: "x" }))
    await host.tick()

    const brief = await host.repairBrief("alpha")
    expect(brief.contextId).toBe("alpha")
    expect(brief.title).toBe("Alpha")
    expect(brief.brief.split("\n")[0]).toBe(
      `The station "alpha" at ${directory} refused its settings.`,
    )
    expect(brief.brief).toContain(
      'The daemon said: The setting "nope" is not one "alpha" declares.',
    )
    expect(brief.brief).toContain(
      `Its settings file is ${join(directory, "settings.json")}.`,
    )
  })

  test("the repair brief for a shipped station names its read-only code and the person's overlay", async () => {
    const world = await openWorld({ native: true })
    await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await world.host.tick()

    const overlay = join(world.contextsRoot, "alpha")
    const composed = join(world.stateDirectory, "stations", "alpha")
    const brief = await world.host.repairBrief("alpha")
    expect(brief.contextId).toBe("alpha")
    expect(brief.title).toBe("Alpha")
    expect(brief.directory).toBe(overlay)
    expect(brief.brief).toContain(
      `The shipped code is at ${composed}, read-only; the person's files for it live at ${overlay}; settings are ${join(overlay, "settings.json")}.`,
    )
    expect(await readdir(overlay)).toEqual([])
    await expect(world.host.repairBrief("ghost")).rejects.toThrow(
      'There is no station named "ghost".',
    )
  })

  test("a repair brief for a directory Tend could not read names no file it never read", async () => {
    const { contextsRoot, host } = await openWorld()
    const directory = await writeContextDirectory(contextsRoot, "twins", staticContextSource("twins", "Twins"))
    await writeFile(join(directory, "tend.station.ts"), staticContextSource("twins", "Twins"))
    await host.tick()

    expect((await host.repairBrief("twins")).brief.split("\n")).toEqual([
      `Tend could not run the station "twins" at ${directory}.`,
      `The daemon said: ${directory} holds both tend.station.ts and tend.context.ts — keep one.`,
      `Edit the files under ${directory}; Tend re-reads the directory on every change and the station starts when it evaluates. Say what you changed when you are done.`,
    ])
  })

  test("the repair brief for a syntax error names the file that refused and the station's README", async () => {
    const { contextsRoot, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "typo",
      "export default defineContext({ this is not a module",
    )
    await writeFile(join(directory, "README.md"), "# Typo\n")
    await host.tick()

    const lines = (await host.repairBrief("typo")).brief.split("\n")
    expect(lines[0]).toBe(`Tend could not run the station "typo" at ${directory}.`)
    expect(lines[1]).toStartWith("The daemon said: The context could not be built: ")
    expect(lines.slice(2)).toEqual([
      `The file that refused is ${join(directory, "tend.context.ts")}, or a file it imports.`,
      `Read ${join(directory, "README.md")} for what the station is.`,
      `Edit the files under ${directory}; Tend re-reads the directory on every change and the station starts when it evaluates. Say what you changed when you are done.`,
    ])
  })

  test("a shipped station with no settings needs setup, and its brief names the overlay's settings file, the schema and the shipped README", async () => {
    const world = await openWorld({ native: true })
    const shipped = await writeContextDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeFile(join(shipped, "README.md"), "# Alpha\n")
    await world.host.tick()
    expect(world.host.stations()[0]?.needsSetup).toBe(
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.',
    )

    const overlay = join(world.contextsRoot, "alpha")
    const composed = join(world.stateDirectory, "stations", "alpha")
    const brief = await world.host.repairBrief("alpha")
    expect(brief.contextId).toBe("dir:alpha")
    expect(brief.directory).toBe(overlay)
    expect(brief.brief.split("\n")).toEqual([
      `Tend could not run the station "alpha" at ${overlay}.`,
      'The daemon said: The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.',
      `The shipped code is at ${composed}, read-only; the person's files for it live at ${overlay}; settings are ${join(overlay, "settings.json")}.`,
      ...`Its settings file is ${join(overlay, "settings.json")}. It declares: ${JSON.stringify({ login: { kind: "text", title: "Login" } }, null, 2)}`.split("\n"),
      `Read ${join(composed, "README.md")} for what the station is.`,
      `Edit the files under ${overlay}; Tend re-reads the directory on every change and the station starts when it evaluates. Say what you changed when you are done.`,
    ])
  })

  test("a directory that never evaluated lends the repair program; a running station keeps its own", async () => {
    const { contextsRoot, host } = await openWorld()
    await writeContextDirectory(contextsRoot, "typo", `import { nope } from "tend"\nexport default nope`)
    await writeContextDirectory(contextsRoot, "alpha", agentSettingsSource("station-pi"))
    await host.tick()

    const commandOf = (contextId: string) => host.agentProgram(contextId)?.command({ stateDir: "/state" })
    expect(host.agentProgram("dir:typo")?.id).toBe("pi")
    expect(commandOf("dir:typo")?.executable).toBe("pi")
    expect(commandOf("alpha")?.executable).toBe("station-pi")
    expect(host.agentProgram("dir:ghost")).toBeUndefined()
    expect(host.agentProgram("ghost")).toBeUndefined()
  })

  test("Fix with an agent spawns a conversation in the station's own directory for a syntax error, a missing setting and a shipped station with no settings", async () => {
    const world = await openWorld({ native: true })
    const typo = await writeContextDirectory(world.contextsRoot, "typo", "export default defineContext({ this is not a module")
    const missing = await writeContextDirectory(
      world.contextsRoot,
      "missing",
      settingsSource("missing", "Missing", 'login: setting.text({ title: "Login" })'),
    )
    await writeContextDirectory(
      world.nativeStationsRoot,
      "shipped",
      settingsSource("shipped", "Shipped", 'login: setting.text({ title: "Login" })'),
    )
    await world.host.tick()
    const spawned = recordRepairSpawns(world.sessions)

    const answers = [
      await repairStation({ hosting: world.host, sessions: world.sessions }, "typo"),
      await repairStation({ hosting: world.host, sessions: world.sessions }, "missing"),
      await repairStation({ hosting: world.host, sessions: world.sessions }, "shipped"),
    ]

    expect(answers).toEqual([{ sessionId: "fix-1" }, { sessionId: "fix-2" }, { sessionId: "fix-3" }])
    const briefs = await Promise.all(["typo", "missing", "shipped"].map((name) => world.host.repairBrief(name)))
    expect(spawned).toEqual([
      { contextId: "dir:typo", displayName: "Fix typo", executable: "pi", prompt: briefs[0]!.brief, cwd: typo },
      { contextId: "dir:missing", displayName: "Fix missing", executable: "pi", prompt: briefs[1]!.brief, cwd: missing },
      { contextId: "dir:shipped", displayName: "Fix shipped", executable: "pi", prompt: briefs[2]!.brief, cwd: join(world.contextsRoot, "shipped") },
    ])
    expect(spawned[0]!.prompt).toContain(`The file that refused is ${join(typo, "tend.context.ts")}`)
    expect(spawned[1]!.prompt).toContain(`Its settings file is ${join(missing, "settings.json")}.`)
    expect(spawned[2]!.prompt).toContain(`Its settings file is ${join(world.contextsRoot, "shipped", "settings.json")}.`)
  })

  test("a running station whose settings refused after a change spawns its repair into the station itself, with its own agent", async () => {
    const { contextsRoot, host, sessions } = await openWorld()
    const directory = await writeContextDirectory(contextsRoot, "alpha", agentSettingsSource("station-pi"))
    await host.tick()
    await writeFile(join(directory, "settings.json"), JSON.stringify({ nope: "x" }))
    await host.tick()
    const spawned = recordRepairSpawns(sessions)

    expect(await repairStation({ hosting: host, sessions }, "alpha")).toEqual({ sessionId: "fix-1" })
    expect(spawned).toEqual([
      {
        contextId: "alpha",
        displayName: "Fix Alpha",
        executable: "station-pi",
        prompt: (await host.repairBrief("alpha")).brief,
        cwd: directory,
      },
    ])
  })
})

describe("session lifecycle dispatch (§6)", () => {
  const keeperSource = (log: string, mark: string) => `
import { defineContext, local, type Terminal } from "tend"
import { appendFile } from "node:fs/promises"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: "keepers",
  title: "Keepers",
  machine: local({ terminal }),
  sessionLifecycle: {
    async remove(_tend, event, ctx) {
      await appendFile(
        ${JSON.stringify(log)},
        ${JSON.stringify(mark)} + ":" + event.reason + ":" + ctx.sessions.length + ":" + (event.session.subtitle ?? "none")
          + (event.session.refs === undefined ? "" : ":" + event.session.refs.map((ref) => ref.kind + "/" + ref.id).join(",") + ":" + ctx.sessions.flatMap((session) => session.refs ?? []).map((ref) => ref.id).join(","))
          + "\\n",
      )
    },
  },
})
`

  test("the hook that runs is the owner's current activation, not the code that spawned the session", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld()
    const log = join(await mkdtemp(join(tmpdir(), "tend-keepers-")), "hooks")
    const directory = await writeContextDirectory(
      contextsRoot,
      "keepers",
      keeperSource(log, "v1"),
    )
    await host.tick()
    const { id } = await sessions.verbsFor("keepers").spawn({
      displayName: "Kept",
      subtitle: "Quiet identity",
      refs: [{ kind: "ticket", id: "TEN-1", target: { context: "backlog", desk: "TEN-1" } }],
      launch: { executable: "sh" },
    })

    /* A newer version takes over before the session is ever archived. */
    await writeFile(
      join(directory, "tend.context.ts"),
      keeperSource(log, "v2"),
    )
    await host.tick()
    await host.reload("keepers", contextsOf(writer)[0].pendingVersion!.fingerprint)

    await sessions.userVerbs().archive(id)

    /* v2's hook ran, and its props were the owner's own — the one session
       it still had while the disposition waited. */
    expect((await Bun.file(log).text()).trim()).toBe("v2:archive:1:Quiet identity:ticket/TEN-1:TEN-1")
  })

  test("an owner that declares no restore hook simply has nothing to run", async () => {
    const { contextsRoot, host, sessions } = await openWorld()
    const log = join(await mkdtemp(join(tmpdir(), "tend-keepers-")), "hooks")
    await writeContextDirectory(contextsRoot, "keepers", keeperSource(log, "v1"))
    await host.tick()
    const { id } = await sessions.verbsFor("keepers").spawn({
      displayName: "Kept",
      subtitle: "Quiet identity",
      launch: { executable: "sh" },
    })

    await sessions.userVerbs().archive(id)
    await sessions.userVerbs().restore(id)

    expect((await Bun.file(log).text()).trim()).toBe("v1:archive:1:Quiet identity")
  })

  test("a session that moved away is still released by the context that made it", async () => {
    const { contextsRoot, host, sessions } = await openWorld()
    const log = join(await mkdtemp(join(tmpdir(), "tend-keepers-")), "hooks")
    await writeContextDirectory(contextsRoot, "keepers", keeperSource(log, "v1"))
    await writeContextDirectory(
      contextsRoot,
      "parkers",
      `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: "parkers",
  title: "Parkers",
  machine: local({ terminal }),
})
`,
    )
    await host.tick()
    const { id } = await sessions.verbsFor("keepers").spawn({
      displayName: "Kept",
      subtitle: "Quiet identity",
      launch: { executable: "sh" },
    })

    await sessions.userVerbs().move(id, "parkers")
    await sessions.userVerbs().archive(id)

    /* "keepers" ran the hook although the session now sits in "parkers" —
       and its props are its OWN sessions, which no longer include it. The
       event carries the session it is being asked to release. */
    expect((await Bun.file(log).text()).trim()).toBe("v1:archive:0:Quiet identity")
  })
})


describe("session-owned contexts", () => {
  const fakeTerminalSource = `
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}`
  /** A context whose actions front `tend.stations.host` and `release` — the
   *  way an owner reaches the verbs, since neither is a wire verb. */
  const ownerSource = (id: string) => `
import { defineContext, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: "Owner",
  machine: local({ terminal }),
  actions: {
    activate: {
      description: "Host a tree for one of my sessions.",
      input: { directory: "string", session: "string", contextId: "string", ownerContextId: { type: "string", optional: true } },
      run(tend, input) {
        return tend.stations.host({
          directory: input.directory,
          owner: { session: input.session, contextId: input.ownerContextId ?? ${JSON.stringify(id)} },
          expectedContextId: input.contextId,
        })
      },
    },
    release: {
      description: "Let a hosted tree go.",
      input: { contextId: "string" },
      async run(tend, input) {
        await tend.stations.release({ contextId: input.contextId })
        return {}
      },
    },
  },
})
`
  const nodeSource = (id: string, mark: string, extra = "") => `
import { defineContext, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: "Node " + ${JSON.stringify(id)},
  machine: local({ terminal }),
  sessionCapabilities: {
    forSession() {
      return [{ resources: ["@action"], operations: ["ping", "shared", "spawn", "peek", "nest"].map(name => "actions." + ${JSON.stringify(id)} + "." + name) }]
    },
  },
  actions: {
    ping: { description: "Answer the mark.", input: {}, run() { return { mark: ${JSON.stringify(mark)} } } },
    shared: { description: "An export.", input: {}, access: "all", run() { return { shared: true } } },
    spawn: {
      description: "Try to spawn.", input: {},
      async run(tend) { await tend.sessions.spawn({ displayName: "child", launch: { executable: "sh" } }); return {} },
    },
    peek: {
      description: "Read requests.", input: { contextId: { type: "string", optional: true } },
      run(tend, input: { contextId?: string }) { return tend.requests.list(input.contextId === undefined ? {} : { contextId: input.contextId }) },
    },
    nest: {
      description: "Try to activate.", input: {},
      async run(tend) {
        await tend.stations.host({ directory: "/nowhere", owner: { session: "s", contextId: ${JSON.stringify(id)} }, expectedContextId: "deeper" })
        return {}
      },
    },
  },
  ${extra}
})
`
  const loopSource = `loop: { every: "30s", async run(tend) { await tend.draw({ looped: true }) } },`

  const writeTree = async (id: string, mark: string, extra = "") => {
    const directory = await mkdtemp(join(tmpdir(), "tend-owned-"))
    await writeFile(join(directory, "tend.context.ts"), nodeSource(id, mark, extra))
    return directory
  }

  const openOwnerWorld = async (hosting: Pick<HostingOptions, "ownedContextsPerOwner"> = {}) => {
    /* The machine each definition names, as the pins hear it. */
    let declaredMachines: ReadonlyMap<string, string> = new Map()
    const world = await openWorld({ ...hosting, grants: true, machinePins: { declareMachines: (machines) => { declaredMachines = machines } } })
    await writeContextDirectory(world.contextsRoot, "owner", ownerSource("owner"))
    await world.host.tick()
    const { id: session } = await world.sessions.verbsFor("owner").spawn({ displayName: "Worker", launch: { executable: "sh" } })
    const activate = (directory: string, contextId: string, input: { session?: string; ownerContextId?: string } = {}) =>
      world.host.invokeAction("owner", "activate", { directory, session, contextId, ...input }) as Promise<{ contextId: string; fingerprint: string; revision: number }>
    const release = (contextId: string, owner = "owner") => world.host.invokeAction(owner, "release", { contextId })
    const contextOf = (id: string) => contextsOf(world.writer).find(context => context.id === id)
    const records = async () => JSON.parse(await readFile(join(world.stateDirectory, "owned-contexts-v1.json"), "utf8")) as Array<{ contextId: string; owner: { session: string } }>
    return { ...world, session, activate, release, contextOf, records, declaredMachines: () => declaredMachines }
  }

  test("an owner activates a tree outside the root; it survives passes, serves its own agent, and exports nothing across contexts", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-review", "one")
    const receipt = await world.activate(directory, "wf-review")
    expect(receipt.contextId).toBe("wf-review")
    expect(receipt.revision).toBe(world.writer.current().revision)

    const node = world.contextOf("wf-review")!
    expect(node.title).toBe("Node wf-review")
    expect(node.ownerSessionId).toBe(world.session)
    expect(node.view).toBeNull()
    expect(node.conditions).toEqual([])
    expect(projectSnapshot(world.writer.current()).contexts.find(context => context.id === "wf-review")?.ownerSessionId).toBe(world.session)
    expect(await world.records()).toMatchObject([{ contextId: "wf-review", owner: { session: world.session, contextId: "owner" } }])
    /* The record is the daemon's own file: owner-only, replaced whole, no staging copy left beside it. */
    expect((await stat(join(world.stateDirectory, "owned-contexts-v1.json"))).mode & 0o777).toBe(0o600)
    expect((await readdir(world.stateDirectory)).filter(name => name.startsWith("owned-contexts-v1.json"))).toEqual(["owned-contexts-v1.json"])

    await world.host.tick()
    await world.host.tick()
    expect(world.contextOf("wf-review")?.ownerSessionId).toBe(world.session)
    /* Kept through the pass like a declared directory, and its machine — its owner's — declared with the others. */
    expect(world.declaredMachines().get("wf-review")).toBe("local")
    expect(await world.host.invokeAction("wf-review", "ping", {})).toEqual({ mark: "one" })
    expect(world.host.declaredFacts("wf-review")).toEqual({ machine: "local", terminal: "fake" })

    /* Its own agent sees the node's actions; the owner's agent sees no
       export from it — `all` is served as `context`. */
    expect(world.host.actionTools({ kind: "agent", contextId: "wf-review" }).map(({ name }) => name).sort())
      .toEqual(["actions.wf-review.nest", "actions.wf-review.peek", "actions.wf-review.ping", "actions.wf-review.shared", "actions.wf-review.spawn"])
    expect(world.host.actionTools({ kind: "agent", contextId: "owner" }).map(({ name }) => name))
      .toEqual(["actions.owner.activate", "actions.owner.release"])
    await world.sessions.userVerbs().move(world.session, "wf-review")
    expect(await world.host.invokeAction("wf-review", "shared", {}, { sessionId: world.session, contextId: "wf-review" })).toEqual({ shared: true })
    await expect(world.host.invokeAction("wf-review", "shared", {}, { sessionId: world.session, contextId: "owner" }))
      .rejects.toThrow("cannot reach that procedure")

    /* The owned handle spawns nothing and hosts nothing. */
    await expect(world.host.invokeAction("wf-review", "spawn", {})).rejects.toThrow("A session-owned context spawns no sessions; delegate from its owner.")
    await expect(world.host.invokeAction("wf-review", "nest", {})).rejects.toThrow("A session-owned context has no contexts.* verbs; its owner hosts, loads and releases for it.")

    /* It reads its own requests and no other context's — no wider than the
       session that owns it may read. */
    await world.sessions.requests.open({ to: "wf-review", kind: "note", input: 1, id: "to-node" }, { kind: "user" })
    await world.sessions.requests.open({ to: "owner", kind: "note", input: 2, id: "to-owner" }, { kind: "user" })
    expect(((await world.host.invokeAction("wf-review", "peek", {})) as { requests: Array<{ id: string }> }).requests.map(({ id }) => id))
      .toEqual(["to-node"])
    expect(((await world.host.invokeAction("wf-review", "peek", { contextId: "wf-review" })) as { requests: Array<{ id: string }> }).requests.map(({ id }) => id))
      .toEqual(["to-node"])
    await expect(world.host.invokeAction("wf-review", "peek", { contextId: "owner" })).rejects.toThrow(OWNED_REQUEST_SCOPE_MESSAGE)

    /* The user may reload nothing here: the tree is the owner's, not the root's. */
    await expect(world.host.reload("wf-review")).rejects.toThrow("has no update ready to reload")
  })

  test("the same fingerprint is the standing activation; a changed tree re-activates in place", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-build", "one")
    const first = await world.activate(directory, "wf-build")
    const again = await world.activate(directory, "wf-build")
    expect(again.fingerprint).toBe(first.fingerprint)
    expect(again.revision).toBe(world.writer.current().revision)

    await writeFile(join(directory, "tend.context.ts"), nodeSource("wf-build", "two"))
    const changed = await world.activate(directory, "wf-build")
    expect(changed.fingerprint).not.toBe(first.fingerprint)
    expect(changed.revision).toBeGreaterThan(first.revision)
    expect(await world.host.invokeAction("wf-build", "ping", {})).toEqual({ mark: "two" })
    expect(world.contextOf("wf-build")?.pendingVersion).toBeNull()
    expect(world.contextOf("wf-build")?.conditions).toEqual([])
    expect(contextsOf(world.writer).filter(context => context.id === "wf-build")).toHaveLength(1)
  })

  test("a broken edit keeps the running owned version behind reload-failing", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-build", "two")
    await world.activate(directory, "wf-build")
    await writeFile(join(directory, "tend.context.ts"), nodeSource("wf-build", "three", loopSource))
    await expect(world.activate(directory, "wf-build")).rejects.toThrow("a session-owned context declares no loop")
    expect(await world.host.invokeAction("wf-build", "ping", {})).toEqual({ mark: "two" })
    expect(world.contextOf("wf-build")?.conditions).toMatchObject([{ kind: "reload-failing" }])
    expect(world.contextOf("wf-build")?.ownerSessionId).toBe(world.session)
  })

  test("refusals: a loop, a tree under the root, a symlink inside, another id, a wrong owner, a stranger's session, a missing directory", async () => {
    const world = await openOwnerWorld()
    await expect(world.activate(await writeTree("wf-loop", "x", loopSource), "wf-loop"))
      .rejects.toThrow("a session-owned context declares no loop")
    expect(world.contextOf("wf-loop")).toBeUndefined()

    const inRoot = await writeContextDirectory(world.contextsRoot, "inside", nodeSource("wf-inside", "x"))
    await expect(world.activate(inRoot, "wf-inside")).rejects.toThrow("under the contexts root")

    const linked = await writeTree("wf-linked", "x")
    await symlink(join(linked, "tend.context.ts"), join(linked, "alias.ts"))
    await expect(world.activate(linked, "wf-linked")).rejects.toThrow("not publishable")

    await expect(world.activate(await writeTree("wf-other", "x"), "wf-named")).rejects.toThrow('the tree declares "wf-other"')

    const tree = await writeTree("wf-plain", "x")
    await expect(world.activate(tree, "wf-plain", { ownerContextId: "someone" })).rejects.toThrow('the owner is named as "someone", but "owner" is asking')
    await expect(world.activate(tree, "wf-plain", { session: "nobody" })).rejects.toThrow('the session "nobody" is not in "owner"')
    await expect(world.activate(join(tree, "missing"), "wf-plain")).rejects.toThrow("there is no directory at")
    expect(contextsOf(world.writer).map(({ id }) => id)).toEqual(["owner"])
  })

  test("one session owns at most its bound of contexts, sixteen by default, which a caller may only reduce", async () => {
    /* The daemon's bound is pinned, and no caller can raise it; the refusal
       is reached at a bound of two stood over the host, so the case
       activates three trees, not seventeen. */
    expect(OWNED_CONTEXTS_PER_OWNER).toBe(16)
    const world = await openOwnerWorld({ ownedContextsPerOwner: 2 })
    expect(() => startHosting({ contextsRoot: world.contextsRoot, stateDirectory: world.stateDirectory, writer: world.writer, ownedContextsPerOwner: OWNED_CONTEXTS_PER_OWNER + 1 }))
      .toThrow("The owned-context bound may only reduce the daemon's.")
    for (let index = 0; index < 2; index += 1) {
      await world.activate(await writeTree(`wf-${index}`, "x"), `wf-${index}`)
    }
    await expect(world.activate(await writeTree("wf-2", "x"), "wf-2"))
      .rejects.toThrow(`the session "${world.session}" already owns 2 contexts`)
    expect(contextsOf(world.writer)).toHaveLength(3)
    expect(world.contextOf("wf-2")).toBeUndefined()
  })

  test("the owner's session archived retires what it owned and drops the record; its sessions stand under context-unavailable", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-gone", "x")
    await world.activate(directory, "wf-gone")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-gone", { displayName: "Inside", launch: { executable: "sh" } })

    await world.sessions.userVerbs().archive(world.session)

    await eventually(() => {
      expect(world.contextOf("wf-gone")?.conditions).toMatchObject([{ kind: "context-unavailable" }])
    })
    expect(world.contextOf("wf-gone")?.ownerSessionId).toBeUndefined()
    expect(world.contextOf("wf-gone")?.sessions.map(({ id }) => id)).toEqual([inside])
    expect(await world.records()).toEqual([])
    await expect(world.host.invokeAction("wf-gone", "ping", {})).rejects.toThrow('The context "wf-gone" is not running.')
    /* The retirement is final across passes: nothing seeds it back. */
    await world.host.tick()
    expect(world.contextOf("wf-gone")?.conditions).toMatchObject([{ kind: "context-unavailable" }])
  })

  test("release by the owner's context retires the hosted context and drops its record; sessions inside stand context-unavailable; the same id again answers quietly; a stranger's context and a root context are refused", async () => {
    const world = await openOwnerWorld()
    await writeContextDirectory(world.contextsRoot, "stranger", ownerSource("stranger"))
    await world.host.tick()
    const directory = await writeTree("wf-done", "x")
    await world.activate(directory, "wf-done")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-done", { displayName: "Inside", launch: { executable: "sh" } })

    await expect(world.release("wf-done", "stranger")).rejects.toThrow(`The session-owned context "wf-done" cannot be released: its owner "${world.session}" is not in "stranger".`)
    await expect(world.release("owner")).rejects.toThrow('The session-owned context "owner" cannot be released: it is not session-owned.')
    await expect(world.release("not a context id")).rejects.toThrow("The session-owned context id is invalid.")
    expect(world.contextOf("wf-done")?.ownerSessionId).toBe(world.session)

    const before = world.writer.current().revision
    expect(await world.release("wf-done")).toEqual({})
    expect(world.writer.current().revision).toBeGreaterThan(before)
    expect(world.contextOf("wf-done")?.conditions).toMatchObject([{ kind: "context-unavailable" }])
    expect(world.contextOf("wf-done")?.ownerSessionId).toBeUndefined()
    expect(world.contextOf("wf-done")?.sessions.map(({ id }) => id)).toEqual([inside])
    expect(await world.records()).toEqual([])
    await expect(world.host.invokeAction("wf-done", "ping", {})).rejects.toThrow('The context "wf-done" is not running.')

    /* Released is released: nothing to say twice, nothing seeded back by a pass, and the owner may host again. */
    expect(await world.release("wf-done")).toEqual({})
    expect(await world.release("wf-never")).toEqual({})
    await world.host.tick()
    expect(world.contextOf("wf-done")?.conditions).toMatchObject([{ kind: "context-unavailable" }])
    expect(await Bun.file(join(directory, "tend.context.ts")).exists()).toBe(true)
    const again = await world.activate(directory, "wf-done")
    expect(again.contextId).toBe("wf-done")
    expect(world.contextOf("wf-done")?.ownerSessionId).toBe(world.session)
    expect(world.contextOf("wf-done")?.conditions).toEqual([])
  })

  test("a released context is not re-hosted at boot", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-let-go", "x")
    await world.activate(directory, "wf-let-go")
    await world.release("wf-let-go")
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld(world)
    await restarted.host.reconcileBeforeServing()
    expect(contextsOf(restarted.writer).map(({ id }) => id)).toEqual(["owner"])
    expect(await world.records()).toEqual([])
  })

  test("boot restores an owned context while its owner stands, and reclaims the record once the owner is gone", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-boot", "x")
    await world.activate(directory, "wf-boot")
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld(world)
    await restarted.host.reconcileBeforeServing()
    const restored = contextsOf(restarted.writer).find(context => context.id === "wf-boot")
    expect(restored?.ownerSessionId).toBe(world.session)
    expect(restored?.conditions).toEqual([])
    expect(await restarted.host.invokeAction("wf-boot", "ping", {})).toEqual({ mark: "x" })
    await restarted.host.tick()
    expect(contextsOf(restarted.writer).find(context => context.id === "wf-boot")?.ownerSessionId).toBe(world.session)

    /* A tree that no longer builds comes back as reload-failing, owner kept. */
    await closeWorld(restarted.host, restarted.writer)
    await writeFile(join(directory, "tend.context.ts"), nodeSource("wf-boot", "y", loopSource))
    const failing = await restartWorld(world)
    await failing.host.reconcileBeforeServing()
    const kept = contextsOf(failing.writer).find(context => context.id === "wf-boot")
    expect(kept?.ownerSessionId).toBe(world.session)
    expect(kept?.conditions).toMatchObject([{ kind: "reload-failing", detail: expect.stringContaining("declares no loop") }])
    expect(await world.records()).toMatchObject([{ contextId: "wf-boot" }])

    /* The owner leaves while the daemon is down: the record goes, the tree stays. */
    await closeWorld(failing.host, failing.writer)
    const editor = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: world.stateDirectory })
    await editor.write(document => ({
      ...document,
      contexts: document.contexts.map(context => ({ ...context, sessions: context.sessions.filter(({ id }) => id !== world.session) })),
    }))
    await editor.close()
    const orphaned = await restartWorld(world)
    await orphaned.host.reconcileBeforeServing()
    expect(contextsOf(orphaned.writer).map(({ id }) => id)).toEqual(["owner"])
    expect(await world.records()).toEqual([])
    expect(await Bun.file(join(directory, "tend.context.ts")).exists()).toBe(true)
  })
})

test("context code never holds the person's draft: not in its props' glance, not on a board read, not on the comment read", async () => {
  const { host, writer, contextsRoot, sessions } = await openWorld()
  await writeContextDirectory(
    contextsRoot,
    "workers",
    `
    import { defineContext, local, type Terminal } from "tend"
    const terminal: Terminal = {
      id: "fake",
      spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
      alive: async () => true,
      kill: async () => {},
      attach: () => ({ argv: ["fake"] }),
    }
    export default defineContext({
      id: "workers",
      title: "Workers",
      machine: local({ terminal }),
      actions: {
        look: {
          description: "Everything this context can read of the planning board.",
          input: {},
          async run(tend, _input, ctx) {
            return {
              props: ctx.sessions,
              board: await tend.board.read({ session: "sess-plan" }),
              comments: await tend.board.comments.list({ session: "sess-plan", state: "all" }),
            }
          },
        },
        write: {
          description: "Try to write the person's words.",
          input: {},
          async run(tend) {
            try {
              await tend.board.comments.draft({ session: "sess-plan", board: "review", target: { shape: "note", at: { x: 1, y: 1 } }, body: "mine" })
              return { refused: false }
            } catch (error) {
              return { refused: (error as Error).message }
            }
          },
        },
      },
    })
    `,
  )
  await host.tick()
  await writer.write(document => ({
    ...document,
    contexts: document.contexts.map(context => context.id !== "workers" ? context : {
      ...context,
      sessions: [...context.sessions, { ...repairSession("sess-plan"), token: "tok-plan" }],
    }),
  }))
  const person = { kind: "user" } as const
  /* The sent batch is spoken into the lane; this lane only listens. */
  sessions.wireConversations({ deliverMail: async () => {} } as never)
  await sessions.boards.patch({ session: "sess-plan", board: "review", create: true, ops: [{ op: "add", shape: { id: "note", kind: "rect", x: 0, y: 0, w: 100, h: 40 } }] }, person)
  await sessions.boardComments.draft({ session: "sess-plan", board: "review", target: { shape: "note", at: { x: 5, y: 5 } }, body: "sent words" }, person)
  await sessions.boardComments.send({ session: "sess-plan", board: "review", to: "sess-plan" }, person)
  await sessions.boardComments.draft({ session: "sess-plan", board: "review", target: { shape: "note", at: { x: 9, y: 9 } }, body: "UNSENT WORDS" }, person)

  const seen = JSON.stringify(await host.invokeAction("workers", "look", {}))
  expect(seen).toContain("sent words")
  expect(seen).not.toContain("UNSENT WORDS")
  expect(await host.invokeAction("workers", "write", {})).toEqual({
    refused: "Only the person drafts, sends and deletes board comments; a session or a context replies to sent comments and resolves them.",
  })
})

describe("the first-run check on a context's programs (LD-02)", () => {
  /** A PATH holding only what a test installs, standing in for the daemon's. */
  const fakePath = async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-hosting-path-"))
    return {
      directory,
      install: async (name: string, script = "exit 0") => {
        await writeFile(join(directory, name), `#!/bin/sh\n${script}\n`)
        await chmod(join(directory, name), 0o755)
      },
    }
  }
  const programsSource = (title: string) => `
import { defineContext, local } from "tend"
import { zellij } from "tend/terminals"
import { pi } from "tend/agents"
export default defineContext({
  id: "first-run",
  title: ${JSON.stringify(title)},
  machine: local({ terminal: zellij(), agent: pi() }),
})
`
  const terminalOnlySource = (title: string) => `
import { defineContext, local } from "tend"
import { zellij } from "tend/terminals"
export default defineContext({
  id: "first-run",
  title: ${JSON.stringify(title)},
  machine: local({ terminal: zellij() }),
})
`
  const readPid = async (file: string): Promise<number | undefined> => {
    try {
      const pid = Number.parseInt((await readFile(file, "utf8")).trim(), 10)
      return Number.isInteger(pid) && pid > 0 ? pid : undefined
    } catch {
      return undefined
    }
  }
  const pidFrom = async (file: string): Promise<number | undefined> => {
    const deadline = Date.now() + 3_000
    for (;;) {
      const pid = await readPid(file)
      if (pid !== undefined) return pid
      if (Date.now() > deadline) return undefined
      await Bun.sleep(10)
    }
  }
  const frameOf = (writer: StateWriter) =>
    contextsOf(writer).find((c) => c.id === "first-run")?.conditions.find((c) => c.kind === "program-missing")

  test("a context that declares programs it cannot find wears only its terminal's install guidance, before anything spawns", async () => {
    const path = await fakePath()
    const { contextsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ path: path.directory }) })
    await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => {
      expect(frameOf(writer)).toEqual({
        kind: "program-missing",
        detail: `zellij is not on PATH: install zellij ${MINIMUM_ZELLIJ_VERSION} or newer (https://zellij.dev/documentation/installation). Tend checks again when a changed context reloads or the daemon restarts.`,
      })
    })
    /* The frame is the check's, and only the check's: the record is real and
       unframed by hosting itself. A missing configured agent is no global
       problem, and the declared fact still carries it. */
    expect(contextsOf(writer).find((c) => c.id === "first-run")?.conditions).toHaveLength(1)
    expect(host.declaredFacts("first-run")).toEqual({ machine: "local", terminal: "zellij", agent: "pi" })
  })

  test("a present terminal with a missing configured agent wears no global problem", async () => {
    const path = await fakePath()
    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    const { contextsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ path: path.directory }) })
    await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await host.tick()
    /* stop joins the forked `check().then(narrate)` chain, so the answer has
       been heard before the frame is read. */
    await host.stop()
    expect(frameOf(writer)).toBeUndefined()
    expect(host.declaredFacts("first-run")).toEqual({ machine: "local", terminal: "zellij", agent: "pi" })
  })

  test("a reload checks again: an installed program leaves the frame, an old one is named by its version", async () => {
    const path = await fakePath()
    const { contextsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ path: path.directory }) })
    const directory = await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => expect(frameOf(writer)?.detail).toContain("zellij is not on PATH"))

    await path.install("zellij", 'echo "zellij 0.44.0"')
    await writeFile(join(directory, "tend.context.ts"), programsSource("Second run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => {
      expect(contextsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Second run")
      expect(frameOf(writer)?.detail).toBe(
        `zellij 0.44.0 is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string). Tend checks again when a changed context reloads or the daemon restarts.`,
      )
    })

    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    await writeFile(join(directory, "tend.context.ts"), programsSource("Third run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => {
      expect(contextsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Third run")
      expect(frameOf(writer)).toBeUndefined()
    })
  })

  test("a reload failure takes precedence over the programs it cannot find on the frame", async () => {
    const path = await fakePath()
    const { contextsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ path: path.directory }) })
    const directory = await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await writeFile(join(contextsRoot, "outside.ts"), "export const value = 1")
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer).find((c) => c.id === "first-run")?.conditions.map((c) => c.kind)).toEqual(["program-missing"])
      expect(projectSnapshot(writer.current()).contexts.find((c) => c.id === "first-run")?.frame?.kind).toBe("program-missing")
    })

    await writeFile(join(directory, "tend.context.ts"), 'import "../outside"\n' + programsSource("Broken run"))
    await host.tick()
    await eventually(() => {
      const conditions = contextsOf(writer).find((c) => c.id === "first-run")?.conditions.map((c) => c.kind) ?? []
      expect(conditions).toContain("program-missing")
      expect(conditions).toContain("reload-failing")
      expect(projectSnapshot(writer.current()).contexts.find((c) => c.id === "first-run")?.frame?.kind).toBe("reload-failing")
    })
  })

  test("a check answering after its activation was replaced cannot paint the new one", async () => {
    let release!: (answer: string | null) => void
    const answers: Array<Promise<string | null>> = [
      new Promise<string | null>((resolve) => { release = resolve }),
      Promise.resolve(null),
    ]
    const programs: ProgramPreflight = { check: () => answers.shift()! }
    const { contextsRoot, writer, host } = await openWorld({ programs })
    const directory = await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await writeFile(join(directory, "tend.context.ts"), programsSource("Second run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => expect(contextsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Second run"))
    release("an obsolete answer")
    /* The replaced activation's scope joins its forked check — the whole
       `check().then(narrate)` chain — before it drains, and hosting's stop
       drains every retired scope. Awaiting it is awaiting the late answer's
       narration, wherever the machine's clock stood. */
    await host.stop()
    expect(frameOf(writer)).toBeUndefined()
    expect(answers).toHaveLength(0)
  })

  test("an unchanged context does not reload, so an install after the check waits for a changed source or a restart", async () => {
    const path = await fakePath()
    const { contextsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ path: path.directory }) })
    await writeContextDirectory(contextsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => expect(frameOf(writer)?.detail).toContain("zellij is not on PATH"))

    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    await host.tick()
    /* What the frame's last sentence promises, and no more: with the source
       unchanged there is nothing to reload, and the frame stands. */
    expect(await host.reload("first-run").catch((error) => error.message)).toBe(
      'The context "first-run" has no update ready to reload.',
    )
    expect(frameOf(writer)?.detail).toContain("zellij is not on PATH")
  })

  test("a retiring activation aborts a hung program check, reaps its process, and settles within the join bound", async () => {
    const path = await fakePath()
    const pidFile = join(path.directory, "zellij.pid")
    await path.install("zellij", `echo $$ > ${JSON.stringify(pidFile)}\nexec /bin/sleep 30`)
    try {
      const { contextsRoot, host } = await openWorld({
        programs: createProgramPreflight({ path: path.directory }),
      })
      await writeContextDirectory(contextsRoot, "first-run", terminalOnlySource("First run"))
      await host.tick()
      const pid = await pidFrom(pidFile)
      expect(pid).toBeNumber()
      expect(() => process.kill(pid!, 0)).not.toThrow()
      const startedAt = Date.now()
      await host.stop()
      expect(Date.now() - startedAt).toBeLessThan(5_000)
      expect(() => process.kill(pid!, 0)).toThrow()
    } finally {
      await rm(path.directory, { recursive: true, force: true })
    }
  })

  test("a live activation with a hung probe times out, reaps its process, and clears the frame", async () => {
    const path = await fakePath()
    const pidFile = join(path.directory, "zellij.pid")
    await path.install("zellij", `echo $$ > ${JSON.stringify(pidFile)}\nexec /bin/sleep 30`)
    try {
      const { contextsRoot, writer, host } = await openWorld({
        programs: createProgramPreflight({ path: path.directory }),
      })
      await writeContextDirectory(contextsRoot, "first-run", terminalOnlySource("First run"))
      await host.tick()
      const pid = await pidFrom(pidFile)
      expect(pid).toBeNumber()
      await eventually(() => {
        expect(() => process.kill(pid!, 0)).toThrow()
      })
      await eventually(() => {
        expect(frameOf(writer)).toBeUndefined()
      })
      await host.stop()
    } finally {
      await rm(path.directory, { recursive: true, force: true })
    }
  })
})

test("a running context offers every program its machine declares, and an unavailable context none", async () => {
  const { host, contextsRoot } = await openWorld()
  const source = `
import { defineContext, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
const custom = { id: "custom", label: "Custom", transport: pi().transport, command: () => ({ executable: "custom", args: [] }) }
export default defineContext({
  id: "agents",
  title: "Agents",
  machine: local({ terminal, agents: [custom] }),
})
`
  await writeContextDirectory(contextsRoot, "agents", source)
  await host.reconcileBeforeServing()
  await host.tick()
  expect(host.agentPrograms("agents").map((program) => program.id)).toEqual([
    ...SHIPPED_AGENT_CATALOG.map((program) => program.id),
    "custom",
  ])
  expect(host.agentPrograms("absent")).toEqual([])
})

test("a selected program warms its activation-owned catalog without a session", async () => {
  const { host, contextsRoot, writer } = await openWorld()
  const fake = `import { createInterface } from "node:readline"; for await (const line of createInterface({ input: process.stdin })) { const f = JSON.parse(line); if (f.method === "initialize") console.log(JSON.stringify({ id: f.id, result: { userAgent: "fake" } })); if (f.method === "model/list") console.log(JSON.stringify({ id: f.id, result: { data: [{ id: "exact-value", model: "underlying-slug", displayName: "Exact value", hidden: false }], nextCursor: null } })); }`
  const source = `
import { defineContext, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
const agent = { id: "catalog-fixture", transport: pi().transport, command: () => ({ executable: "unused", args: [] }), modelDiscovery: { protocol: "codex-app-server" as const, command: () => ({ executable: ${JSON.stringify(process.execPath)}, args: ["-e", ${JSON.stringify(fake)}] }) } }
export default defineContext({ id: "inventory", title: "Inventory", machine: local({ terminal, agent }) })
`
  await writeContextDirectory(contextsRoot, "inventory", source)
  await host.reconcileBeforeServing()
  const catalog = host.agentPrograms("inventory").find(program => program.id === "catalog-fixture")?.modelCatalog
  expect(catalog).toBeDefined()
  expect(contextsOf(writer).find(context => context.id === "inventory")?.sessions).toEqual([])
  let rows: readonly unknown[] | undefined
  for (let attempt = 0; attempt < 100; attempt++) {
    try { rows = (await catalog!({ signal: new AbortController().signal })).rows; break }
    catch { await Bun.sleep(15) }
  }
  expect(rows).toEqual([{ value: "exact-value", name: "Exact value" }])
  expect(contextsOf(writer).find(context => context.id === "inventory")?.sessions).toEqual([])
})
