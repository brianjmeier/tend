import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import { StationBuilding } from "./station-building"
import { carryOwnerWithoutTrees } from "../test-support/carry-hosting"
import { inProcessDiscoveryWorker } from "../test-support/in-process-discovery-worker"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { Cause } from "effect"
import { createVersionProbeRunner } from "./program-preflight-runner"
import { readinessSignal } from "../conversations/test-support/waits"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { hostProcessGroupSignals } from "../conversations/process-groups"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let fixtureClock: ReturnType<typeof testClock>
let changes: ReturnType<typeof readinessSignal>
let runtime: DaemonRuntime
let expectedRuntimeCleanupFailure: Error | undefined
beforeRuntime(() => { runtime = createDaemonRuntime(); fixtureClock = testClock({ startsAt: 0 }); changes = readinessSignal(); expectedRuntimeCleanupFailure = undefined })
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
import { join } from "node:path"

import {
  OWNED_REQUEST_SCOPE_MESSAGE,
  OWNED_STATIONS_PER_OWNER,
  STATION_QUIET_WINDOW_MS,
  duplicateCarrySlotMessage,
  type StationHost,
  type SessionWiring,
} from "./station-hosting"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { unpinnedActivationMessage } from "../runtime/product-copy"
import { createProgramPreflight, type ProgramPreflight } from "./program-preflight"
import { MINIMUM_ZELLIJ_VERSION } from "../../../../packages/tend/src/terminals"
import { SHIPPED_AGENT_CATALOG } from "../../../../packages/tend/src/agents"
import type { Procedure } from "../transport/daemon-server"
import { startLoopHost } from "./loop-host"
import { FIRST_PASS_STAGGER_MS } from "./first-passes"
import { openStationSourceFilesystem, type StationSourceFilesystem } from "./station-source-filesystem"
import { stationChangeFiles, stationChangeLimits, createStationChangeLog, decodeShippedStationHistory, type StationChangeLog } from "./station-change-log"
import * as sourceFilesystemModule from "./station-source-filesystem"
import type { AgentProgram, StationActionListing, StationChange, StationChangeAuthor, StationLoadInput } from "../../../../packages/tend/src/index"
import {
  createRemoteStationCoordinator,
  type RemoteMachineGateway,
} from "../machines/remote-stations"
import { createRemoteProcedureRouter } from "../machines/remote-routing"
import { createSessionHost } from "../sessions/session-host"
import { createStateSnapshotSource } from "../state/daemon-snapshot-projections"
import { buildProcedures } from "../transport/procedures"
import { agentToolInputsOf } from "../sessions/agent-tool-inputs"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { createSessionBoards } from "../sessions/session-boards"
import { createInstallationView } from "../../../../packages/protocol/src/installation-view"
import { everySession, projectSnapshot, type FrameCondition, type StationRecord, type SessionRecord } from "../state/state-document"
import {
  openStateWriter,
  STATE_DOCUMENT_FILENAME,
  type StateWriter,
} from "../state/state-writer"
import { TEND_BUILD_ID, frameTraitOf } from "../../../../packages/protocol/src/wire-vocabulary"
import { MachineUnavailable, PublicationAuthorityBusy } from "../machines/machine-failures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { discoverModelInventory } from "../conversations/managed-model-discovery"
import { directoryExists } from "../runtime/spawn-folder"
import { realTimers, type Timers } from "../runtime/timers"
import { pidFileArrives, writesPidFile } from "../test-support/pid-file"
import {
  collectTestTransferSnapshot,
  createTestStationLoads,
  startTestHosting,
  testFingerprinter,
  type TestHostingOptions,
} from "../test-support/test-daemon"
import { expectFirstTitled } from "../test-support/station-titled"
type HostingOptions = TestHostingOptions
const startHosting = (options: Omit<TestHostingOptions, "runtime">) => {
  const host = startTestHosting({ runtime, timers: fixtureClock, ...options,
    ...(options.reportReconciliationFailure === undefined ? {} : { reportReconciliationFailure: error => {
      try { options.reportReconciliationFailure!(error) }
      finally { changes.changed() }
    } }),
  })
  runtime.own(options.writer.subscribe(changes.changed), "services")
  return host
}
import { writeStationSourceBundle } from "../../../../tooling/build/station-source-bundle"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const running: Array<{ host: StationHost; writer: StateWriter }> = []
const restores: Array<() => void> = []

afterEach(async () => {
  changes.close()
  for (const { host, writer } of running.splice(0)) {
    await host.stop()
    await writer.close()
  }
  for (const restore of restores.splice(0)) restore()
})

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
    "machinePins" | "loadStation" | "remoteStations" | "ownedStationsPerOwner" | "programs" | "modelDiscovery" | "leaseOpen" | "pollIntervalMs" | "logLine" | "recentViews" | "discoveryWorker" | "readStationHealth"
  > & {
    native?: true
    grants?: true
    servesState?: true
  } = {},
) => {
  const { native, grants, servesState, ...hostingOptions } = extra
  const root = await temporary.create("tend-hosting-")
  const stationsRoot = join(root, "stations")
  const nativeStationsRoot = join(root, "native")
  const stateDirectory = join(root, "state")
  await mkdir(stationsRoot, { recursive: true })
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
  const grantStore = grants === true ? await openSessionGrantStore({ id: testIds(0), path: join(stateDirectory, "session-grants.json") }) : undefined
  const grantJournal = grants === true ? await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(stateDirectory, "grant-calls.json") }) : undefined
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"),
    writer,
    socketPath: join(root, "tend.sock"),
    ...(grantStore === undefined ? {} : { grantStore }),
    ...(grantJournal === undefined ? {} : { grantJournal }),
  })
  let stationLoads: ReturnType<typeof createTestStationLoads> | undefined
  const host = startHosting({
    stationsRoot,
    stateDirectory,
    writer,
    sessions,
    rehomeSessions: (from, to) => sessions.moveAll(from, to),
    sendHome: (id, to) => sessions.userVerbs().move(id, to),
    ...(servesState === true ? { servedSnapshots: createStateSnapshotSource(writer) } : {}),
    ...(native === true
      ? {
          nativeStationsRoot,
          loadStation: (
            stationId: string,
            input: StationLoadInput,
            lease: import("../sessions/tend-handle").MutationLease,
            actor?: StationChangeAuthor,
          ) =>
            stationLoads === undefined
              ? Promise.reject(new Error("Station loading is unavailable during startup."))
              : stationLoads.load(
                  { kind: "station", stationId, ...(actor === undefined ? {} : { actor }) },
                  input,
                  lease,
                ),
        }
      : {}),
    ...hostingOptions,
  })
  sessions.wireHosting(host)
  if (native === true) {
    stationLoads = createTestStationLoads({ runtime, stationsRoot, stateDirectory, hosting: host })
  }
  running.push({ host, writer })
  return { stationsRoot, nativeStationsRoot, stateDirectory, writer, host, sessions, grantStore, grantJournal, clock: fixtureClock }
}

const openGatedWorld = async (remoteStations?: HostingOptions["remoteStations"], changes?: StationChangeLog, openSourceFilesystem?: () => StationSourceFilesystem, mainThread?: MainThreadWatch) => {
  const root = await temporary.create("tend-hosting-queued-")
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  await mkdir(stationsRoot, { recursive: true })
  const persistedWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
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
    files: persistedWriter.files,
    current: persistedWriter.current,
    change: persistedWriter.change,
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
    stationsRoot,
    stateDirectory,
    writer,
    remoteStations,
    changes,
    openSourceFilesystem,
    ...(mainThread === undefined ? {} : { mainThread }),
  })
  running.push({ host, writer })
  return {
    stationsRoot,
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
  const root = await temporary.create("tend-hosting-fault-")
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  await mkdir(stationsRoot, { recursive: true })
  const publicationFailures: unknown[] = []
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory,
    onPublicationFailure: (error) => publicationFailures.push(error),
  })
  const realSessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"),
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
      if (fault === "unregister" && update.removeStationIds.length > 0) {
        throw new Error("unregister boundary failed")
      }
      return realSessions.prepareAdapterRegistry(update, document)
    },
  }
  const host = startHosting({
    stationsRoot,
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
    stationsRoot,
    writer,
    host,
    publicationFailures,
    failAt: (next: typeof fault) => {
      fault = next
    },
  }
}

const stationSource = (id: string, title: string, mark: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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

const staticStationSource = (id: string, title: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
})
`

const sshStationSource = (id: string, title: string, host: string) => `
import { defineStation, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: ssh({ host: ${JSON.stringify(host)}, terminal }),
})
`

const actionStationSource = (
  id: string,
  title: string,
  answer: string,
  loop = "",
) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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

const managedLoopStationSource = (
  id: string,
  title: string,
  symbol: string,
) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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

const writeStationDirectory = async (
  stationsRoot: string,
  name: string,
  source: string,
) => {
  const directory = join(stationsRoot, name)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.station.ts"), source)
  return directory
}

const stationsOf = (writer: StateWriter): StationRecord[] =>
  writer.current().stations

const wholeOf = async (directory: string): Promise<string> =>
  (await testFingerprinter(runtime)(directory)).whole

const quietly = async (host: StationHost, elapsedMs: number): Promise<void> => {
  await fixtureClock.advance(elapsedMs)
  await host.tick()
}

const boardRect = (id: string) => ({ id, kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: id })

const sessionsOf = (writer: StateWriter, stationId: string) =>
  stationsOf(writer).find((station) => station.id === stationId)?.sessions ?? []

const boardsOf = (writer: StateWriter, stationId: string) =>
  stationsOf(writer).find((station) => station.id === stationId)?.boards

const repairSession = (id: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: "Fix fresh-typo",
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: "tok-repair",
  launch: { executable: "pi" },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  },
})

const schemaStationSource = (field: string, answer: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "schemas",
  title: "Schemas",
  machine: local({ terminal }),
  actions: {
    ask: {
      title: "Ask",
      description: "Ask a question",
      input: { ${field}: { type: "string", optional: true } },
      async run() { return { answer: ${JSON.stringify(answer)} } },
    },
  },
})
`

test("a station publishes a fingerprint of its action schemas that moves when a reload changes only an input schema, and stays when only the code behind it changes", async () => {
  const { host, writer, stationsRoot } = await openWorld()
  await writeStationDirectory(stationsRoot, "schemas", schemaStationSource("question", "one"))
  await host.reconcileBeforeServing()
  await host.tick()
  const published = () => stationsOf(writer).find((station) => station.id === "schemas")
  const first = published()!.actionsFingerprint
  expect(first).toEqual(expect.any(String))
  await writeStationDirectory(stationsRoot, "schemas", schemaStationSource("question", "two"))
  await host.tick()
  await host.reload("schemas")
  expect(published()!.actionsFingerprint).toBe(first)
  await writeStationDirectory(stationsRoot, "schemas", schemaStationSource("topic", "two"))
  await host.tick()
  await host.reload("schemas")
  expect(published()!.actions).toEqual([{ name: "ask", title: "Ask", takesInput: false }])
  expect(published()!.actionsFingerprint).not.toBe(first)
})

test("a refused transfer graph is isolated at boot and after activation, then recovers", async () => {
  const { host, writer, stationsRoot, sessions } = await openWorld()
  await writeFile(join(stationsRoot, "outside.ts"), "export const value = 1")
  const good = stationSource("healthy", "Healthy", "good")
  const source = stationSource("broken", "Repaired", "repaired")
  await writeStationDirectory(stationsRoot, "healthy", good)
  const directory = await writeStationDirectory(stationsRoot, "broken", 'import "../outside"\n' + source)
  await host.reconcileBeforeServing()
  await host.tick()
  expect(stationsOf(writer).find(c => c.id === "healthy")?.title).toBe("Healthy")
  expect(stationsOf(writer).find(c => c.id === "dir:broken")).toMatchObject({
    title: "broken", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }],
  })
  await writeStationDirectory(stationsRoot, "healthy", stationSource("healthy", "Healthy reloaded", "new"))
  await host.tick()
  await host.reload("healthy")
  expect(stationsOf(writer).find(c => c.id === "healthy")?.title).toBe("Healthy reloaded")
  await writeFile(join(directory, "tend.station.ts"), source)
  await host.tick()
  expect(stationsOf(writer).some(c => c.id === "dir:broken")).toBe(false)
  expect(stationsOf(writer).find(c => c.id === "broken")?.conditions).toEqual([])
  const session = await sessions.verbsFor("broken").spawn({ displayName: "retained", launch: { executable: "fake" } })
  const active = stationsOf(writer).find(c => c.id === "broken")!
  await writeFile(join(directory, "tend.station.ts"), 'import "../outside"\n' + source)
  await host.tick()
  const failed = stationsOf(writer).find(c => c.id === "broken")!
  expect(failed.sessions.map(s => s.id)).toContain(session.id)
  expect(failed.view).toEqual(active.view)
  expect(host.declaredFacts("broken")).toEqual({ machine: "local", terminal: "fake" })
  expect(failed.conditions).toContainEqual({ kind: "reload-failing", detail: expect.stringContaining("outside that station") })
  await writeFile(join(directory, "tend.station.ts"), source)
  await host.tick()
  expect(stationsOf(writer).find(c => c.id === "broken")?.conditions).toEqual([])
})

test("remote transfer preparation failure keeps a local activation until a valid handoff", async () => {
  let breakCollection = true
  let syncs = 0
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async (input, beforeSync) => {
      if (breakCollection) await writeFile(join(input.directory, "tend.station.ts"),
        'import "../outside"\n' + sshStationSource("changing", "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      await beforeSync?.()
      expect(world.host.declaredFacts("changing")).toBeUndefined()
      syncs++
    },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.stationsRoot, "outside.ts"), "export const value = 1")
  await writeStationDirectory(world.stationsRoot, "healthy", staticStationSource("healthy", "Healthy"))
  const localSource = actionStationSource("changing", "Local", "last good")
  const directory = await writeStationDirectory(world.stationsRoot, "changing", localSource)
  await world.host.tick()
  const pinPath = join(world.stationsRoot, "..", "state", "station-pins", "changing", "pin.json")
  const pin = await readFile(pinPath, "utf8")
  await writeFile(join(directory, "tend.station.ts"), sshStationSource("changing", "Remote", "isolated"))
  await world.host.tick()
  expect(syncs).toBe(0)
  expect(await readFile(pinPath, "utf8")).toBe(pin)
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  expect(stationsOf(world.writer).find(c => c.id === "changing")).toMatchObject({
    title: "Local", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }],
  })
  expect(world.host.declaredFacts("healthy")).toBeDefined()
  breakCollection = false
  await writeFile(join(directory, "tend.station.ts"), "export default { broken syntax")
  await world.host.tick()
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  await writeFile(join(directory, "tend.station.ts"), localSource)
  await world.host.tick()
  expect(await world.host.invokeAction("changing", "version", {})).toEqual({ answer: "last good" })
  expect(stationsOf(world.writer).find(c => c.id === "changing")?.conditions).toEqual([])
  await writeFile(join(directory, "tend.station.ts"), sshStationSource("changing", "Remote", "isolated"))
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(world.host.declaredFacts("changing")).toBeUndefined()
}, 30_000)

test("the sync carries the owner's reading of a publishable tree and none for a tree with a symlink inside; inspectSource says which; an unchanged tree is read once across ticks, a changed one again", async () => {
  const shipped: Array<{ directoryName: string; source?: { destinationName: string; sourceDigest: string; manifest: { files: readonly { path: string }[] } } }> = []
  let treeReads = 0
  const countingFilesystem = (): StationSourceFilesystem => {
    const real = openStationSourceFilesystem()
    return { ...real, inspectTree: (directory) => { treeReads += 1; return real.inspectTree(directory) } }
  }
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async input => { shipped.push({ directoryName: input.directoryName, ...(input.source ? { source: input.source } : {}) }) },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  }, undefined, countingFilesystem)
  await writeStationDirectory(world.stationsRoot, "plain", sshStationSource("plain", "Plain", "isolated"))
  const linked = await writeStationDirectory(world.stationsRoot, "linked", sshStationSource("linked", "Linked", "isolated"))
  await mkdir(join(world.stationsRoot, "..", "lib"))
  await symlink(join(world.stationsRoot, "..", "lib"), join(linked, "lib"))
  await world.host.tick()
  const firstDigest = shipped.find(s => s.directoryName === "plain")!.source!.sourceDigest
  expect(shipped.find(s => s.directoryName === "plain")?.source).toMatchObject({ destinationName: "plain", sourceDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    manifest: { files: [{ path: "tend.station.ts" }] } })
  expect(shipped.find(s => s.directoryName === "linked")).toEqual({ directoryName: "linked" })
  expect(await world.host.inspectSource({ stationId: "plain" })).toMatchObject({ status: "ready", directoryName: "plain",
    source: { sourceDigest: shipped.find(s => s.directoryName === "plain")!.source!.sourceDigest } })
  expect(await world.host.inspectSource({ stationId: "linked" })).toMatchObject({ status: "unavailable", reason: expect.stringContaining("is not publishable") })
  expect(await world.host.inspectSource({ stationId: "nobody" })).toEqual({ status: "unavailable", reason: 'no running station "nobody"' })
  const readsAfterFirstTick = treeReads
  shipped.splice(0)
  await world.host.tick()
  expect(shipped.find(s => s.directoryName === "plain")?.source).toMatchObject({ destinationName: "plain", sourceDigest: firstDigest })
  expect(treeReads - readsAfterFirstTick).toBe(1)
  await writeFile(join(world.stationsRoot, "plain", "tend.station.ts"), sshStationSource("plain", "Plain again", "isolated"))
  shipped.splice(0)
  await world.host.tick()
  expect(treeReads).toBeGreaterThan(readsAfterFirstTick)
  expect(shipped.find(s => s.directoryName === "plain")?.source?.sourceDigest).not.toBe(firstDigest)
})

test("each hosting pass runs under its name on the main-thread watch, with the remote sync inside it", async () => {
  const named: string[] = []
  const mainThread: MainThreadWatch = { ...UNWATCHED, during: (operation, work) => { named.push(operation); return work() } }
  const syncedWithin: string[][] = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async () => { syncedWithin.push([...named]) },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  }, undefined, undefined, mainThread)
  await writeStationDirectory(world.stationsRoot, "plain", sshStationSource("plain", "Plain", "isolated"))
  named.splice(0)
  await world.host.tick()
  expect(named).toContain("hosting stations pass")
  expect(syncedWithin.at(-1)).toContain("hosting stations pass")
})

test("the sync carries the station's change log bounded to what a hosting daemon accepts: a log past the wire cap ships its newest entries and its first, decodable on the other side", async () => {
  const shipped: Array<{ directoryName: string; history?: readonly StationChange[] }> = []
  const stateDirectory = join(await temporary.create("tend-hosting-changes-"), "state")
  const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
  const paths = (prefix: string) => Array.from({ length: stationChangeLimits.listedPaths }, (_, index) => `${prefix}/shared-module-with-a-long-descriptive-name-${String(index).padStart(3, "0")}.ts`)
  const manifestOf = (prefix: string, sha: string) => ({ version: 1 as const, files: [...paths(prefix), "tend.station.ts"].map(path => ({ path, byteLength: 1, sha256: sha.repeat(64) })) })
  const files = stationChangeFiles(manifestOf("before", "a"), manifestOf("after", "b"))
  const newestFirst = Array.from({ length: stationChangeLimits.recent + 1 }, (_, index): StationChange => {
    const ordinal = stationChangeLimits.recent - index
    return { at: new Date(Date.UTC(2026, 8, 18, 12) + ordinal * 60_000).toISOString(), requestId: `replace-${ordinal}`, stationId: "plain",
      from: "a".repeat(64), to: "b".repeat(64), files, author: { kind: "session", id: "wf-1", machine: "local" },
      subject: `Change ${ordinal}`, body: "w".repeat(stationChangeLimits.bodyBytes) }
  })
  await changes.receive("plain", newestFirst)
  const log = await changes.history("plain")
  expect(log).toEqual(newestFirst)
  expect(Buffer.byteLength(JSON.stringify(log))).toBeGreaterThan(stationChangeLimits.shippedBytes)
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async input => { shipped.push({ directoryName: input.directoryName, ...(input.history ? { history: input.history } : {}) }) },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  }, changes)
  await writeStationDirectory(world.stationsRoot, "plain", sshStationSource("plain", "Plain", "isolated"))
  await world.host.tick()
  const history = shipped.find(s => s.directoryName === "plain")!.history!
  expect(history.length).toBeLessThan(log.length)
  expect(Buffer.byteLength(JSON.stringify(history))).toBeLessThanOrEqual(stationChangeLimits.shippedBytes)
  expect(history.slice(0, -1)).toEqual(log.slice(0, history.length - 1))
  expect(history.at(-1)).toEqual(log.at(-1))
  expect(decodeShippedStationHistory(JSON.parse(JSON.stringify(history)), "plain")).toEqual(history)
})

test("a failed first remote preparation remains identifiable and retries without a restart", async () => {
  let breakCollection = true
  let syncs = 0
  const failures: Array<string | null> = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async input => {
      if (breakCollection) await writeFile(join(input.directory, "tend.station.ts"),
        'import "../outside"\n' + sshStationSource("remote", "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      syncs++
    },
    releaseStation: async () => {}, removeStation: async () => { throw new Error("Must retain remote ownership") },
    setReloadFailure: (_id, detail) => { failures.push(detail) },
    setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.stationsRoot, "outside.ts"), "export const value = 1")
  await writeStationDirectory(world.stationsRoot, "healthy", staticStationSource("healthy", "Healthy"))
  const source = sshStationSource("remote", "Remote", "isolated")
  const directory = await writeStationDirectory(world.stationsRoot, "remote-dir", source)
  await world.host.tick()
  expect(syncs).toBe(0)
  expect(stationsOf(world.writer).find(c => c.id === "dir:remote-dir")).toMatchObject({
    title: "remote-dir", conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }],
  })
  breakCollection = false
  await writeFile(join(directory, "tend.station.ts"), source)
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(stationsOf(world.writer).some(c => c.id === "dir:remote-dir")).toBe(false)
  await writeFile(join(directory, "tend.station.ts"), 'import "../outside"\n' + source)
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(failures.at(-1)).toContain("outside that station")
  expect(world.host.declaredFacts("healthy")).toBeDefined()
  await writeFile(join(directory, "tend.station.ts"), source)
  await world.host.tick()
  expect(syncs).toBe(2)
  expect(failures.at(-1)).toBeNull()
})

test("a resync the remote coordinator wants runs another pass on its own, which syncs the station's current fingerprint", async () => {
  const fingerprints: string[] = []
  const secondSync = Promise.withResolvers<void>()
  let wantResync: (() => void) | undefined
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    onResyncWanted: listener => { wantResync = listener },
    syncStation: async input => {
      fingerprints.push(input.fingerprint)
      if (fingerprints.length === 1) {
        await writeFile(join(input.directory, "tend.station.ts"), sshStationSource("remote", "Remote after the pull", "isolated"))
        wantResync!()
        return
      }
      secondSync.resolve()
    },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeStationDirectory(world.stationsRoot, "remote-dir", sshStationSource("remote", "Remote", "isolated"))
  await world.host.tick()
  await secondSync.promise
  expect(fingerprints).toHaveLength(2)
  expect(fingerprints[1]).not.toBe(fingerprints[0])
})

test("a remote sync held by publication authority reconciliation stays pending, never a failed build, and goes through on the next pass", async () => {
  let isAuthorityBusy = true
  let syncs = 0
  const failures: Array<string | null> = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async () => {
      if (isAuthorityBusy) throw new PublicationAuthorityBusy()
      syncs++
    },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: (_id, detail) => { failures.push(detail) },
    setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeStationDirectory(world.stationsRoot, "healthy", staticStationSource("healthy", "Healthy"))
  await writeStationDirectory(world.stationsRoot, "shells-dir", sshStationSource("shells", "Shells", "isolated"))
  await world.host.tick()
  expect(syncs).toBe(0)
  expect(failures).toEqual([])
  expect(stationsOf(world.writer).flatMap(c => c.conditions).filter(condition => condition.kind === "reload-failing")).toEqual([])
  expect(world.host.declaredFacts("healthy")).toBeDefined()
  isAuthorityBusy = false
  await world.host.tick()
  expect(syncs).toBe(1)
  expect(failures).toEqual([null])
})

test("boot restores the last-good controller, view and session when current source cannot be fingerprinted", async () => {
  const { host, writer, stationsRoot, stateDirectory, sessions } = await openWorld()
  await writeFile(join(stationsRoot, "outside.ts"), "export const value = 1")
  const source = actionStationSource("retained", "Retained", "pinned")
  const directory = await writeStationDirectory(stationsRoot, "retained-dir", source)
  await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>last good view</p> }")
  await host.tick()
  const session = await sessions.verbsFor("retained").spawn({ displayName: "Retained session", launch: { executable: "fake" } })
  const view = stationsOf(writer)[0]!.view!
  await writeFile(join(directory, "tend.station.ts"), 'import "../outside"\n' + source)
  await closeWorld(host, writer)
  const restarted = await restartWorld({ stationsRoot, stateDirectory })
  await restarted.host.reconcileBeforeServing()
  await restarted.host.tick()
  const station = stationsOf(restarted.writer).find(c => c.id === "retained")!
  expect(station.view).toEqual(view)
  expect(station.sessions.map(s => s.id)).toEqual([session.id])
  expect(station.conditions).toEqual([{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }])
  expect(await restarted.host.invokeAction("retained", "version", {})).toEqual({ answer: "pinned" })
  expect(restarted.host.views.get("retained", view.fingerprint)).toContain("last good view")
  await writeFile(join(directory, "tend.station.ts"), source)
  await restarted.host.tick()
  expect(stationsOf(restarted.writer).find(c => c.id === "retained")?.conditions).toEqual([])
})

test("a restart that serves before its first pass marks each station building, refuses its calls, and reconcile clears it", async () => {
  const { stationsRoot, stateDirectory, writer, host } = await openWorld()
  await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "pinned"))
  await host.tick()
  await closeWorld(host, writer)
  const restarted = await restartWorld({ stationsRoot, stateDirectory })
  await restarted.host.markStationsBuilding()
  expect(stationsOf(restarted.writer).find(c => c.id === "workers")?.conditions).toEqual([
    { kind: "building", detail: "Building this station; it goes live when its build finishes." },
  ])
  await expect(restarted.host.invokeAction("workers", "version", {})).rejects.toBeInstanceOf(StationBuilding)
  await restarted.host.reconcileBeforeServing()
  expect(stationsOf(restarted.writer).find(c => c.id === "workers")?.conditions).toEqual([])
  expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({ answer: "pinned" })
})

test("the stations read live only once a pass finishes, not when the board is marked building", async () => {
  const { stationsRoot, stateDirectory, writer, host } = await openWorld()
  await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "pinned"))
  await host.tick()
  await closeWorld(host, writer)
  const restarted = await restartWorld({ stationsRoot, stateDirectory })
  let live = false
  void restarted.host.live().then(() => { live = true })
  await restarted.host.markStationsBuilding()
  await Promise.resolve()
  expect(live).toBe(false)
  await restarted.host.reconcileBeforeServing()
  await Promise.resolve()
  expect(live).toBe(true)
})

test("a build that keeps failing replaces Building with the failure and its latest error, until a pass brings the station live", async () => {
  const { stationsRoot, stateDirectory, writer, host } = await openWorld()
  await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "pinned"))
  await host.tick()
  await closeWorld(host, writer)
  const restarted = await restartWorld({ stationsRoot, stateDirectory })
  const conditionsOf = () => stationsOf(restarted.writer).find(c => c.id === "workers")?.conditions
  await restarted.host.markStationsBuilding()
  await restarted.host.showBuildFailing(new Error("The discovery worker crashed."))
  expect(conditionsOf()).toEqual([
    { kind: "reload-failing", detail: "This station's build failed: The discovery worker crashed. Tend keeps retrying it." },
  ])
  await restarted.host.showBuildFailing(new Error("The disk is full."))
  expect(conditionsOf()).toEqual([
    { kind: "reload-failing", detail: "This station's build failed: The disk is full. Tend keeps retrying it." },
  ])
  await restarted.host.reconcileBeforeServing()
  expect(conditionsOf()).toEqual([])
  await restarted.host.showBuildFailing(new Error("A late failure."))
  expect(conditionsOf()).toEqual([])
  expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({ answer: "pinned" })
})

test("a station with no record still refuses as not running while the board is building", async () => {
  const { stationsRoot, stateDirectory, writer, host } = await openWorld()
  await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "pinned"))
  await host.tick()
  await closeWorld(host, writer)
  const restarted = await restartWorld({ stationsRoot, stateDirectory })
  await restarted.host.markStationsBuilding()
  await expect(restarted.host.invokeAction("ghost", "version", {})).rejects.toThrow('The station "ghost" is not running.')
})

test("an action call to a station that is gone or no longer offers the action names the station, why, and what to do", async () => {
  const { stationsRoot, host } = await openWorld()
  await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "pinned"))
  await host.tick()
  await expect(host.invokeAction("ghost", "version", {})).rejects.toThrow(
    'The station "ghost" is not running. It is unloaded, or reloading after a change; its actions return when it loads again, so retry shortly, and tell the person if it stays down.',
  )
  await expect(host.invokeAction("workers", "report", {})).rejects.toThrow(
    'The station "workers" has no action "report". Its code no longer offers it; list your tools again to see what it offers now, and tell the person if the work needs it.',
  )
})

test("a remote identity replacement proves its transfer before retiring the previous owner", async () => {
  let active: string | undefined
  let breakCollection = false
  const removed: string[] = []
  const failures: Array<{ id: string; detail: string | null }> = []
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => active ? { stationId: active } : undefined,
    machineForStation: () => undefined, ownershipClaims: () => active ? [{ stationId: active, sourceName: "remote-dir", host: "dev-box" }] : [],
    syncStation: async (input, beforeSync) => {
      if (breakCollection) await writeFile(join(input.directory, "tend.station.ts"),
        'import "../outside"\n' + sshStationSource(input.stationId, "Remote", "isolated"))
      await collectTestTransferSnapshot(input.directory, runtime)
      if (await beforeSync?.() === false) return
      active = input.stationId
    },
    releaseStation: async () => {}, removeStation: async id => { removed.push(id); active = undefined; return true },
    setReloadFailure: (id, detail) => { failures.push({ id, detail }) },
    setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.stationsRoot, "outside.ts"), "export const value = 1")
  const directory = await writeStationDirectory(world.stationsRoot, "remote-dir", sshStationSource("old", "Remote", "isolated"))
  await world.host.tick()
  breakCollection = true
  const replacement = sshStationSource("replacement", "Remote", "isolated")
  await writeFile(join(directory, "tend.station.ts"), replacement)
  await world.host.tick()
  expect(active).toBe("old")
  expect(removed).toEqual([])
  expect(failures.at(-1)).toEqual({ id: "old", detail: expect.stringContaining("outside that station") })
  breakCollection = false
  await writeFile(join(directory, "tend.station.ts"), replacement)
  await world.host.tick()
  expect(active).toBe("replacement")
  expect(removed).toEqual(["old"])
})

test("an unreadable station source stays framed and retains its activation while healthy stations run", async () => {
  const { stationsRoot, host, writer } = await openWorld()
  await writeStationDirectory(stationsRoot, "healthy", staticStationSource("healthy", "Healthy"))
  const directory = await writeStationDirectory(stationsRoot, "unreadable", actionStationSource("unreadable", "Retained", "last good"))
  const entry = join(directory, "tend.station.ts")
  await host.tick()
  try {
    await chmod(entry, 0o000)
    await host.tick()
    expect(stationsOf(writer).find(c => c.id === "unreadable")?.conditions[0]?.kind).toBe("reload-failing")
    expect(await host.invokeAction("unreadable", "version", {})).toEqual({ answer: "last good" })
    await chmod(entry, 0o600)
    await chmod(directory, 0o000)
    await host.tick()
    expect(stationsOf(writer).find(c => c.id === "unreadable")?.conditions[0]?.kind).toBe("reload-failing")
    expect(host.declaredFacts("healthy")).toBeDefined()
  } finally {
    await chmod(directory, 0o700)
    await chmod(entry, 0o600)
  }
  await host.tick()
  expect(stationsOf(writer).find(c => c.id === "unreadable")?.conditions).toEqual([])
})

test("one prepared remote handoff cannot erase another station's unprepared last-good draw", async () => {
  const world = await openGatedWorld({
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async (input, beforeSync) => {
      if (input.stationId === "zulu") {
        expect(stationsOf(world.writer).find(c => c.id === "zulu")?.draw).toEqual({ retained: true })
        await writeFile(join(input.directory, "tend.station.ts"), 'import "../outside"\n' + sshStationSource("zulu", "Remote", "isolated"))
      }
      await collectTestTransferSnapshot(input.directory, runtime)
      await beforeSync?.()
    },
    releaseStation: async () => {}, removeStation: async () => true,
    setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
  })
  await writeFile(join(world.stationsRoot, "outside.ts"), "export const value = 1")
  for (const id of ["alpha", "zulu"]) await writeStationDirectory(world.stationsRoot, id, staticStationSource(id, "Local"))
  await world.host.tick()
  await world.host.drawStation("zulu", { retained: true })
  for (const id of ["alpha", "zulu"]) await writeStationDirectory(world.stationsRoot, id, sshStationSource(id, "Remote", "isolated"))
  await world.host.tick()
  expect(stationsOf(world.writer).find(c => c.id === "zulu")).toMatchObject({
    title: "Local", draw: { retained: true },
    conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }],
  })
})

test.each(["pre-wire", "tick"])("%s boot retains a prior local pin until the first remote transfer is prepared", async mode => {
  const world = await openWorld()
  const localSource = actionStationSource("retained", "Local", "pinned")
  const directory = await writeStationDirectory(world.stationsRoot, "retained", localSource)
  await writeFile(join(world.stationsRoot, "outside.ts"), "export const value = 1")
  await world.host.tick()
  await world.host.drawStation("retained", { pinned: true })
  await closeWorld(world.host, world.writer)
  const remoteSource = sshStationSource("retained", "Remote", "isolated")
  await writeFile(join(directory, "tend.station.ts"), remoteSource)
  let breakCollection = true
  const restarted = await restartWorld({ stationsRoot: world.stationsRoot, stateDirectory: world.stateDirectory,
    remoteStations: {
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async (input, beforeSync) => {
        if (breakCollection) await writeFile(join(directory, "tend.station.ts"), 'import "../outside"\n' + remoteSource)
        await collectTestTransferSnapshot(input.directory, runtime)
        await beforeSync?.()
      },
      releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    },
  })
  if (mode === "pre-wire") await restarted.host.reconcileBeforeServing()
  await restarted.host.tick()
  expect(await restarted.host.invokeAction("retained", "version", {})).toEqual({ answer: "pinned" })
  expect(stationsOf(restarted.writer).find(c => c.id === "retained")).toMatchObject({
    title: "Local", draw: { pinned: true },
    conditions: [{ kind: "reload-failing", detail: expect.stringContaining("outside that station") }],
  })
  breakCollection = false
  await writeFile(join(directory, "tend.station.ts"), remoteSource)
  await restarted.host.tick()
  expect(restarted.host.declaredFacts("retained")).toBeUndefined()
})

const closeWorld = async (host: StationHost, writer: StateWriter) => {
  await host.stop()
  await writer.close()
  const index = running.findIndex((world) => world.host === host)
  if (index >= 0) running.splice(index, 1)
}

const restartWorld = async (input: {
  stationsRoot: string
  stateDirectory: string
  remoteStations?: HostingOptions["remoteStations"]
  withSessions?: true
}) => {
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: input.stateDirectory })
  const sessions = input.withSessions === true
    ? createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(input.stateDirectory, "tend.sock") })
    : undefined
  const host = startHosting({
    stationsRoot: input.stationsRoot,
    stateDirectory: input.stateDirectory,
    writer,
    remoteStations: input.remoteStations,
    ...(sessions === undefined ? {} : { sessions, sendHome: (id: string, to: string) => sessions.userVerbs().move(id, to) }),
  })
  sessions?.wireHosting(host)
  running.push({ host, writer })
  return { host, writer }
}

const eventually = async (check: () => void): Promise<void> => {
  for (;;) {
    await fixtureClock.advance(0)
    const observed = changes.revision()
    try { check(); return }
    catch {
      await Promise.race([
        changes.next(observed),
        fixtureClock.whenPending(pending => pending.includes(0)),
      ])
    }
  }
}

const busyFirstPassSource = (id: string) => `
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
  loop: {
    every: "30s",
    async run(tend) {
      const startedAt = performance.now()
      for (let chunk = 0; chunk < 5; chunk += 1) {
        const until = performance.now() + 100
        while (performance.now() < until) {}
        await new Promise((resolve) => setImmediate(resolve))
      }
      await tend.draw({ startedAt, endedAt: performance.now() })
    },
  },
})
`

test("ten stations whose first passes each hold 500 ms of work start them one after another", async () => {
  const { stationsRoot, writer, host } = await openWorld()
  const ids = Array.from({ length: 10 }, (_, index) => `busy-${String(index)}`)
  for (const id of ids) await writeStationDirectory(stationsRoot, id, busyFirstPassSource(id))
  await host.tick()
  type Pass = { startedAt: number; endedAt: number }
  const passes = (): Pass[] => stationsOf(writer).map((station) => station.draw as Pass | null).filter((draw): draw is Pass => draw !== null)
  await eventually(() => { expect(passes()).toHaveLength(10) })
  const ordered = passes().sort((left, right) => left.startedAt - right.startedAt)
  for (const [at, pass] of ordered.entries()) {
    expect(pass.endedAt - pass.startedAt).toBeLessThan(FIRST_PASS_STAGGER_MS)
    if (at > 0) expect(pass.startedAt).toBeGreaterThanOrEqual(ordered[at - 1]!.endedAt)
  }
}, 30_000)

test.each([
  ["an interrupted pass is a clean shutdown", new Cause.InterruptedException(), undefined],
  ["a pass that failed still fails the shutdown", new Error("the disk went away"), "the disk went away"],
] as const)("stop joins the hosting pass in flight: %s", async (_, failure, reported) => {
  let held: ReturnType<typeof Promise.withResolvers<unknown>> | undefined
  const entered = Promise.withResolvers<void>()
  const discoveryWorker: StationDiscoveryWorker = (request, options) => {
    if (held === undefined) return inProcessDiscoveryWorker(request, options)
    entered.resolve()
    return held.promise
  }
  const { stationsRoot, host, writer } = await openWorld({ discoveryWorker })
  await writeStationDirectory(stationsRoot, "workers", staticStationSource("workers", "Workers"))
  await host.tick()
  held = Promise.withResolvers()
  const passing = host.tick()
  await entered.promise

  const stopping = host.stop()
  held.reject(failure)
  await passing.catch(() => undefined)

  if (reported === undefined) expect(await stopping).toBeUndefined()
  else await expect(stopping).rejects.toThrow(reported)
  running.splice(running.findIndex((world) => world.host === host), 1)
  await writer.close()
})

describe("the walking skeleton", () => {
  test("an unchanged reconcile publishes no revision", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers"),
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
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      actionStationSource("workers", "Workers", "pinned"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>pinned view</p> }`,
    )
    await host.tick()
    const pinnedFingerprint = stationsOf(writer)[0].view!.fingerprint
    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource("workers", "Workers", "disk"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>disk view</p> }`,
    )
    await closeWorld(host, writer)

    const restarted = await restartWorld({ stationsRoot, stateDirectory })
    await restarted.host.tick()

    expect(stationsOf(restarted.writer)[0].view?.fingerprint).toBe(
      pinnedFingerprint,
    )
    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "pinned",
    })
    expect(stationsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
    expect(restarted.host.views.get("workers", pinnedFingerprint)).toContain(
      "pinned view",
    )
  })

  test("a missing prior pin activates the disk pair behind an honest frame", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      actionStationSource("workers", "Workers", "pinned"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource("workers", "Workers", "disk"),
    )
    await closeWorld(host, writer)
    await rm(join(stateDirectory, "station-pins", "workers"), {
      recursive: true,
      force: true,
    })

    const restarted = await restartWorld({ stationsRoot, stateDirectory })
    await restarted.host.tick()

    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "disk",
    })
    expect(stationsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail:
        unpinnedActivationMessage("missing"),
    })
    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource("workers", "Workers", "reloaded"),
    )
    await restarted.host.tick()
    await restarted.host.reload("workers")
    expect(stationsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a pin from a different Tend activates the disk pair behind an honest frame", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      actionStationSource("workers", "Workers", "pinned"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource("workers", "Workers", "disk"),
    )
    await closeWorld(host, writer)
    const pinPath = join(stateDirectory, "station-pins", "workers", "pin.json")
    const pin = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(pinPath, JSON.stringify({ ...pin, buildId: "0.0.0-other" }))

    const restarted = await restartWorld({ stationsRoot, stateDirectory })
    await restarted.host.tick()

    expect(await restarted.host.invokeAction("workers", "version", {})).toEqual({
      answer: "disk",
    })
    expect(stationsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail:
        unpinnedActivationMessage("different-build"),
    })
  })

  test("a version bump over unchanged files re-pins at boot, and the frame leaves with the next pass", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers"),
    )
    await host.tick()
    await closeWorld(host, writer)
    const pinPath = join(stateDirectory, "station-pins", "workers", "pin.json")
    const pin = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(pinPath, JSON.stringify({ ...pin, buildId: "0.0.0-other" }))

    const restarted = await restartWorld({ stationsRoot, stateDirectory })
    await restarted.host.tick()

    expect(JSON.parse(await readFile(pinPath, "utf8"))).toMatchObject({
      buildId: TEND_BUILD_ID,
      fingerprint: pin.fingerprint,
    })
    expect(stationsOf(restarted.writer)[0].conditions).toContainEqual({
      kind: "unpinned-activation",
      detail: unpinnedActivationMessage("different-build"),
    })

    await restarted.host.tick()

    expect(stationsOf(restarted.writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a first activation writes its local receipt without an unpinned frame", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers"),
    )
    await host.tick()

    expect(
      JSON.parse(
        await readFile(
          join(stateDirectory, "station-pins", "workers", "pin.json"),
          "utf8",
        ),
      ),
    ).toMatchObject({ buildId: TEND_BUILD_ID })
    expect(stationsOf(writer)[0].conditions).not.toContainEqual(
      expect.objectContaining({ kind: "unpinned-activation" }),
    )
  })

  test("a reload of the version already running re-pins it for this build", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>workers</p> }`,
    )
    await host.tick()
    const fingerprint = stationsOf(writer)[0].view!.fingerprint
    const pinPath = join(stateDirectory, "station-pins", "workers", "pin.json")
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
    const { stationsRoot, stateDirectory, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers"),
    )
    await host.tick()
    const pinPath = join(stateDirectory, "station-pins", "workers", "pin.json")
    const prior = JSON.parse(await readFile(pinPath, "utf8"))
    await writeFile(join(directory, "tend.station.ts"), `throw new Error("broken")`)

    await host.tick()

    expect(JSON.parse(await readFile(pinPath, "utf8")).fingerprint).toBe(
      prior.fingerprint,
    )
  })

  test("a passing edit stands ready until explicit reload swaps the running version", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    expect(stationsOf(writer)[0]).toMatchObject({ id: "pr-babysitters", title: "PR Babysitters" })
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "The Babysitters", "v2"),
    )
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "PR Babysitters")
    expect(stationsOf(writer)[0].draw).toEqual({ mark: "v1" })
    const pendingFingerprint = await wholeOf(directory)

    const receipt = await host.reload("pr-babysitters", pendingFingerprint)
    expect(receipt).toEqual({
      fingerprint: pendingFingerprint,
      revision: writer.current().revision,
    })
    await expectFirstTitled({ writer, stationsRoot, runtime }, "The Babysitters")
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "v2" })
    })
  })

  test("a reload while Tend is switching builds is refused and goes through once the switch is off", async () => {
    let lease = false
    const { stationsRoot, writer, host } = await openWorld({ leaseOpen: () => lease })
    const directory = await writeStationDirectory(stationsRoot, "babysitters", stationSource("pr-babysitters", "PR Babysitters", "v1"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), stationSource("pr-babysitters", "The Babysitters", "v2"))
    await host.tick()
    const pendingFingerprint = await wholeOf(directory)
    lease = true
    await expect(host.reload("pr-babysitters", pendingFingerprint)).rejects.toThrow("Tend is switching builds.")
    await expectFirstTitled({ writer, stationsRoot, runtime }, "PR Babysitters")
    lease = false
    await host.reload("pr-babysitters", pendingFingerprint)
    await expectFirstTitled({ writer, stationsRoot, runtime }, "The Babysitters")
  })

  test("the poll skips its pass while Tend is switching builds", async () => {
    let lease = true
    const { stationsRoot, writer, host } = await openWorld({ leaseOpen: () => lease, pollIntervalMs: 500 })
    await writeStationDirectory(stationsRoot, "babysitters", stationSource("pr-babysitters", "PR Babysitters", "v1"))
    host.startPolling()
    await fixtureClock.whenPending(pending => pending.includes(500))
    await fixtureClock.advance(500)
    await fixtureClock.whenPending(pending => pending.includes(500))
    await fixtureClock.advance(500)
    await fixtureClock.whenPending(pending => pending.includes(500))
    expect(stationsOf(writer)).toEqual([])
    lease = false
    await fixtureClock.advance(500)
    await eventually(() => {
      expect(stationsOf(writer).map(station => station.id)).toEqual(["pr-babysitters"])
    })
  })

  test("a replay for the active fingerprint leaves a newer ready pair pending", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      staticStationSource("workers", "Workers two"),
    )
    await host.tick()
    const acceptedFingerprint = await wholeOf(directory)
    const accepted = await host.reload("workers", acceptedFingerprint)
    expect(accepted.fingerprint).toBe(acceptedFingerprint)

    await writeFile(
      join(directory, "tend.station.ts"),
      staticStationSource("workers", "Workers three"),
    )
    await host.tick()
    const newerFingerprint = await wholeOf(directory)
    const revision = writer.current().revision

    expect(await host.reload("workers", acceptedFingerprint)).toEqual({
      fingerprint: acceptedFingerprint,
      revision,
    })
    expect(writer.current().revision).toBe(revision)
    expect(stationsOf(writer)[0]).toMatchObject({
      title: "Workers two",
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
    expect(stationsOf(writer)[0]).toMatchObject({
      title: "Workers two",
    })
  })

  test("reload refuses when neither active nor ready matches the expected fingerprint", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers one"),
    )
    await host.tick()

    expect(
      await host
        .reload("workers", "not-the-active-fingerprint")
        .catch((error) => error.message),
    ).toBe('The station "workers" has no update ready to reload.')
    expect(await host.reload("workers").catch((error) => error.message)).toBe(
      'The station "workers" has no update ready to reload.',
    )
  })

  test("a reload asking for the wrong fingerprint names the version that is ready", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", staticStationSource("workers", "Workers one"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), staticStationSource("workers", "Workers two"))
    await host.tick()
    const ready = await wholeOf(directory)
    expect(await host.reload("workers", "not-the-ready-fingerprint").catch((error) => error.message))
      .toBe(`The station "workers" has ${ready} ready to reload, not not-the-ready-fingerprint.`)
  })

  test("concurrent per-station reloads preserve every accepted pair", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const workers = await writeStationDirectory(
      stationsRoot,
      "workers",
      stationSource("workers", "Workers one", "workers-one"),
    )
    const planners = await writeStationDirectory(
      stationsRoot,
      "planners",
      stationSource("planners", "Planners one", "planners-one"),
    )
    await host.tick()

    await Promise.all([
      writeFile(
        join(workers, "tend.station.ts"),
        stationSource("workers", "Workers two", "workers-two"),
      ),
      writeFile(
        join(planners, "tend.station.ts"),
        stationSource("planners", "Planners two", "planners-two"),
      ),
    ])
    await host.tick()

    const pending = new Map([
      ["workers", await wholeOf(workers)],
      ["planners", await wholeOf(planners)],
    ])
    const [workersReceipt, plannersReceipt] = await Promise.all([
      host.reload("workers", pending.get("workers"), "concurrent-workers"),
      host.reload("planners", pending.get("planners"), "concurrent-planners"),
    ])

    expect(
      stationsOf(writer).map(({ id, title }) => ({
        id,
        title,
      })),
    ).toEqual([
      { id: "planners", title: "Planners two" },
      { id: "workers", title: "Workers two" },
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
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      staticStationSource("workers", "Workers two"),
    )
    await host.tick()
    const pendingFingerprint = await wholeOf(directory)
    const standingRevision = writer.current().revision
    const documentPath = join(stateDirectory, STATE_DOCUMENT_FILENAME)
    await rename(documentPath, `${documentPath}.saved`)
    await mkdir(documentPath)

    await expect(
      host.reload("workers", pendingFingerprint, "failed-persistence"),
    ).rejects.toThrow()

    expect(writer.current().revision).toBe(standingRevision)
    expect(stationsOf(writer)[0]).toMatchObject({
      title: "Workers one",
    })
    expect(
      Object.hasOwn(writer.current().invocations, "failed-persistence"),
    ).toBe(false)
    expect(writer.current().retainedInvocations).not.toContain(
      "failed-persistence",
    )
  })

  test("stop drains a reload publication already queued behind the writer", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      staticStationSource("workers", "Workers two"),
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
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Workers two")
  })

  test("stop drains a retained receipt publication for an already-active pair", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      staticStationSource("workers", "Workers one"),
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
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      actionStationSource("workers", "Workers one", "one"),
    )
    await host.tick()
    await host.stop()
    const revision = writer.current().revision

    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource("workers", "Workers two", "two"),
    )
    await host.tick()
    expect(writer.current().revision).toBe(revision)
    await expect(
      host.reload("workers", "any-fingerprint"),
    ).rejects.toThrow('The station "workers" is not running.')
    await expect(
      host.invokeAction("workers", "version", {}),
    ).rejects.toThrow('The station "workers" is not running.')
    await expect(
      host.runArrival("workers", {
        id: "sess-1",
        displayName: "Session",
        alive: true,
      }),
    ).rejects.toThrow('The station "workers" is not running.')
  })

  test("stop joins every activation drain before reporting one loop failure", async () => {
    const root = await temporary.create("tend-hosting-stop-failure-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const failure = new Error("alpha loop stop failed")
    expectedRuntimeCleanupFailure = failure
    let releaseBeta!: () => void
    const betaReleased = new Promise<void>((resolve) => {
      releaseBeta = resolve
    })
    const stopByStation = new Map<string, Promise<void>>()
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      prepareLoopHost: (options) => {
        const loop = {
          start: () => {},
          stop: () => {
            const existing = stopByStation.get(options.stationId)
            if (existing !== undefined) return existing
            const stopping =
              options.stationId === "alpha"
                ? Promise.reject(failure)
                : betaReleased
            stopByStation.set(options.stationId, stopping)
            return stopping
          },
          settled: async () => {},
        }
        return { host: loop, prepareStart: () => loop.start }
      },
    })
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      stationSource("alpha", "Alpha", "one"),
    )
    await writeStationDirectory(
      stationsRoot,
      "beta",
      stationSource("beta", "Beta", "two"),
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
    const { stationsRoot, writer, host } = await openWorld()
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
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      managedLoopStationSource("workers", "Workers", symbol),
    )

    try {
      await host.tick()
      await fixtureClock.advance(0)
      await entered
      await rm(directory, { recursive: true })
      await host.tick()
      await eventually(() => expect(teardowns).toBe(1))
      await host.stop()
      expect(stationsOf(writer).some(({ id }) => id === "workers")).toBe(false)
    } finally {
      releaseResult()
      Reflect.deleteProperty(globalThis, Symbol.for(symbol))
    }
  })

  test("reload retires the old managed scope and gives the replacement a fresh one", async () => {
    const { stationsRoot, host } = await openWorld()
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
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      managedLoopStationSource("workers", "Workers one", symbol),
    )

    try {
      await host.tick()
      await eventually(() => expect(starts).toBe(1))
      await writeFile(
        join(directory, "tend.station.ts"),
        managedLoopStationSource("workers", "Workers two", symbol),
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
    const { stationsRoot, host } = await openWorld()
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
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      managedLoopStationSource("workers", "Workers one", symbol),
    )

    try {
      await host.tick()
      await eventually(() => expect(starts).toBe(1))
      await writeFile(
        join(directory, "tend.station.ts"),
        managedLoopStationSource("workers", "Workers two", symbol),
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
    const root = await temporary.create("tend-hosting-retired-loop-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const retiredFailure = new Error("retired loop stop failed")
    expectedRuntimeCleanupFailure = retiredFailure
    let rejectRetired!: () => void
    const retiredStop = new Promise<void>((_resolve, reject) => {
      rejectRetired = () => reject(retiredFailure)
    })
    let created = 0
    const host = startHosting({
      stationsRoot,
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
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      stationSource("workers", "Workers one", "one"),
    )

    try {
      await host.tick()
      await writeFile(
        join(directory, "tend.station.ts"),
        stationSource("workers", "Workers two", "two"),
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
    const { stationsRoot, host } = await openWorld()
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
    await writeStationDirectory(
      stationsRoot,
      "workers",
      managedLoopStationSource("workers", "Workers", symbol),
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
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha one"),
    )
    const blocker = await writeStationDirectory(
      stationsRoot,
      "blocker",
      staticStationSource("blocker", "Blocker one"),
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
      join(alpha, "tend.station.ts"),
      staticStationSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.station.ts"),
      staticStationSource("blocker", "Blocker two"),
    )
    await host.tick()
    const alphaTwo = await wholeOf(alpha)

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha", alphaTwo, "queued-alpha-two")

    await writeFile(
      join(alpha, "tend.station.ts"),
      staticStationSource("alpha", "Alpha three"),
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

    const current = stationsOf(writer).find((station) => station.id === "alpha")!
    expect(receipt.fingerprint).toBe(alphaTwo)
    expect(writer.current().invocations["queued-alpha-two"]).toEqual({
      outcome: "result",
      result: receipt,
    })
    expect(current.title).toBe("Alpha two")
  })

  test("a retained active identity with no sessions still blocks a differently named declaration", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const original = await writeStationDirectory(stationsRoot, "original", staticStationSource("shared", "Last good"))
    await host.tick()
    await writeFile(join(original, "tend.station.ts"), staticStationSource("renamed", "Pending identity"))
    await host.tick()
    await writeStationDirectory(stationsRoot, "competitor", staticStationSource("shared", "Competitor"))
    await host.tick()
    expect(stationsOf(writer).find(station => station.id === "shared")).toMatchObject({
      title: "Last good", sessions: [], conditions: [expect.objectContaining({ kind: "duplicate-id" })],
    })
    await expect(host.reload("shared")).rejects.toThrow('The station "shared" has duplicate declarations.')
  })

  test("a failed declaration retains its zero-session last-good identity against a competitor", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const original = await writeStationDirectory(stationsRoot, "original", staticStationSource("shared", "Last good"))
    await host.tick()
    await writeFile(join(original, "tend.station.ts"), 'throw new Error("broken source"); export default {}')
    await writeStationDirectory(stationsRoot, "competitor", staticStationSource("shared", "Competitor"))
    await host.tick()
    const shared = stationsOf(writer).find(station => station.id === "shared")!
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
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async () => {}, releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {},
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
    const { stationsRoot, writer, host, holdNextWrite } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async () => { syncs += 1 }, releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    })
    const alpha = await writeStationDirectory(stationsRoot, "alpha", staticStationSource("alpha", "One"))
    const blocker = await writeStationDirectory(stationsRoot, "blocker", staticStationSource("blocker", "One"))
    await host.tick()
    await writeFile(join(alpha, "tend.station.ts"), staticStationSource("alpha", "Captured local"))
    await writeFile(join(blocker, "tend.station.ts"), staticStationSource("blocker", "Two"))
    await host.tick()
    const fingerprint = await wholeOf(alpha)
    const held = holdNextWrite()
    const blocking = host.reload("blocker")
    await held.entered
    const reload = host.reload("alpha", fingerprint)
    await writeFile(join(alpha, "tend.station.ts"), sshStationSource("alpha", "Later remote", "dev-brian"))
    held.release()
    await blocking
    expect((await reload).fingerprint).toBe(fingerprint)
    expect(stationsOf(writer).find(station => station.id === "alpha")?.title).toBe("Captured local")
    expect(syncs).toBe(0)
  })

  test.each([false, true])("a queued reload refreshes durable claims without another poll (captured rename: %s)", async (renamed) => {
    const targetId = renamed ? "middle" : "alpha"
    let claims: Array<{ stationId: string; sourceName: string; host: string }> = []
    const { stationsRoot, writer, host, holdNextWrite } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => claims,
      syncStation: async () => {}, releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    })
    const alpha = await writeStationDirectory(stationsRoot, "alpha", staticStationSource("alpha", "One"))
    const blocker = await writeStationDirectory(stationsRoot, "blocker", staticStationSource("blocker", "One"))
    await host.tick()
    await writeFile(join(alpha, "tend.station.ts"), staticStationSource(targetId, "Two"))
    await writeFile(join(blocker, "tend.station.ts"), staticStationSource("blocker", "Two"))
    await host.tick()
    const held = holdNextWrite()
    const blocking = host.reload("blocker")
    await held.entered
    const reload = host.reload("alpha").then(() => undefined, error => error)
    if (renamed) await writeFile(join(alpha, "tend.station.ts"), staticStationSource("newest", "Later source"))
    claims = [{ stationId: targetId, sourceName: "offline-remote", host: "dev-box" }]
    held.release()
    await blocking
    expect(await reload).toMatchObject({ message: `The station "${targetId}" has duplicate declarations.` })
    expect(stationsOf(writer).find(station => station.id === "alpha")?.title).toBe("One")
  })

  test.each([false, true])("a pin release owns its reconciliation after a coalesced poll (shutdown: %s)", async (shutdown) => {
    const entered = Promise.withResolvers<void>(), releasePass = Promise.withResolvers<void>()
    const releaseEntered = Promise.withResolvers<void>(), releasePin = Promise.withResolvers<void>()
    const events: string[] = []
    let held = false
    const { host } = await openGatedWorld({
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {},
      reconcileSources: async () => {
        events.push("pass")
        if (!held) { held = true; entered.resolve(); await releasePass.promise }
      },
      releaseStation: async () => { events.push("release"); releaseEntered.resolve(); await releasePin.promise },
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
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha one"),
    )
    const blocker = await writeStationDirectory(
      stationsRoot,
      "blocker",
      staticStationSource("blocker", "Blocker one"),
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.station.ts"),
      staticStationSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.station.ts"),
      staticStationSource("blocker", "Blocker two"),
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
    expect(stationsOf(writer).find((station) => station.id === "alpha")!.title)
      .toBe("Alpha two")
  })

  test("a cross-directory id claim appearing while reload is queued refuses the stale target", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha one"),
    )
    const beta = await writeStationDirectory(
      stationsRoot,
      "beta",
      staticStationSource("beta", "Beta one"),
    )
    const blocker = await writeStationDirectory(
      stationsRoot,
      "blocker",
      staticStationSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(beta, "tend.view.tsx"),
      `export default function View() { return <p>beta</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.station.ts"),
      staticStationSource("shared", "Alpha shared"),
    )
    await writeFile(
      join(blocker, "tend.station.ts"),
      staticStationSource("blocker", "Blocker two"),
    )
    await host.tick()

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await writeFile(
      join(beta, "tend.station.ts"),
      staticStationSource("shared", "Beta shared"),
    )
    const betaShared = (
      await testFingerprinter(runtime)(beta)
    ).whole
    const discovering = host.tick()
    expect(host.views.get("beta", betaShared)).toBeUndefined()

    held.release()
    await blockingReload
    await expect(alphaReload).rejects.toThrow(
      'The station "shared" has duplicate declarations.',
    )
    await discovering
    expect(stationsOf(writer).some((station) => station.id === "shared")).toBe(
      false,
    )
    expect(stationsOf(writer).find((station) => station.id === "alpha")!.title)
      .toBe("Alpha one")
  })

  test("removing a directory while its reload is queued cannot produce a success receipt", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha one"),
    )
    const blocker = await writeStationDirectory(
      stationsRoot,
      "blocker",
      staticStationSource("blocker", "Blocker one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await host.tick()
    await writeFile(
      join(alpha, "tend.station.ts"),
      staticStationSource("alpha", "Alpha two"),
    )
    await writeFile(
      join(blocker, "tend.station.ts"),
      staticStationSource("blocker", "Blocker two"),
    )
    await host.tick()
    const pending = await wholeOf(alpha)

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await rm(alpha, { recursive: true })
    const discovering = host.tick()
    await Bun.sleep(0)
    expect(host.views.get("alpha", pending)).toBeDefined()

    held.release()
    await blockingReload
    await expect(alphaReload).rejects.toThrow(
      'The station "alpha" has no update ready to reload.',
    )
    await discovering
    expect(host.views.get("alpha", pending)).toBeUndefined()
  })

  test("a removed directory keeps its published actions and view until removal commits", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      actionStationSource("alpha", "Alpha", "one"),
    )
    await writeFile(
      join(alpha, "tend.view.tsx"),
      `export default function View() { return <p>alpha</p> }`,
    )
    await host.tick()
    const fingerprint = stationsOf(writer)[0].view!.fingerprint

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
      'The station "alpha" is not running.',
    )
    expect(host.views.get("alpha", fingerprint)).toBeUndefined()
  })

  test("a queued id-changing reload installs that exact id and leaves a newer id change pending", async () => {
    const { stationsRoot, writer, host, holdNextWrite } =
      await openGatedWorld()
    const alpha = await writeStationDirectory(
      stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha one"),
    )
    const blocker = await writeStationDirectory(
      stationsRoot,
      "blocker",
      staticStationSource("blocker", "Blocker one"),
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
      join(alpha, "tend.station.ts"),
      staticStationSource("middle", "Middle"),
    )
    await writeFile(
      join(blocker, "tend.station.ts"),
      staticStationSource("blocker", "Blocker two"),
    )
    await host.tick()
    const middleFingerprint = await wholeOf(alpha)

    const held = holdNextWrite()
    const blockingReload = host.reload("blocker")
    await held.entered
    const alphaReload = host.reload("alpha")
    await writeFile(
      join(alpha, "tend.station.ts"),
      staticStationSource("newest", "Newest"),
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
    expect(stationsOf(writer).some((station) => station.id === "alpha")).toBe(
      false,
    )
    const middle = stationsOf(writer).find((station) => station.id === "middle")!
    expect(middle.title).toBe("Middle")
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
        stationsRoot,
        writer,
        host,
        publicationFailures,
        failAt,
      } = await openFaultWorld()
      const directory = await writeStationDirectory(
        stationsRoot,
        "workers",
        actionStationSource("workers", "Workers one", "one"),
      )
      await host.tick()
      await writeFile(
        join(directory, "tend.station.ts"),
        actionStationSource(
          nextId,
          nextTitle,
          "two",
          withLoop
            ? `loop: { every: "30s", async run() {} },`
            : undefined,
        ),
      )
      await host.tick()
      const standing = stationsOf(writer)[0]
      expect(standing.title).toBe("Workers one")

      failAt(boundary)
      await expect(
        host.reload(
          "workers",
          await wholeOf(directory),
          `preparation-${boundary}`,
        ),
      ).rejects.toThrow()

      expect(stationsOf(writer)[0].id).toBe("workers")
      await expectFirstTitled({ writer, stationsRoot, runtime }, "Workers one")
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
    const root = await temporary.create("tend-hosting-loop-order-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const clock = testClock({ startsAt: 0 })
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      timers: clock,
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
      const directory = await writeStationDirectory(
        stationsRoot,
        "workers",
        actionStationSource("workers", "Workers one", "one"),
      )
      await host.tick()
      await writeFile(
        join(directory, "tend.station.ts"),
        actionStationSource(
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
        if (document.stations[0]?.title === "Workers two") {
          events.push("subscriber")
          publishedAnswer = document.invocations["loop-order-reload"]
        }
      })

      const receipt = await host.reload(
        "workers",
        await wholeOf(directory),
        "loop-order-reload",
      )
      events.push("receipt")

      expect(events).toEqual(["subscriber", "receipt"])
      expect(publishedAnswer).toEqual({ outcome: "result", result: receipt })
      await clock.advance(0)
      await runEntered
      expect(events).toEqual(["subscriber", "receipt", "loop-entered"])
      releaseRun()
    } finally {
      Reflect.deleteProperty(globalThis, Symbol.for(gateKey))
      releaseRun()
    }
  })

  test("a post-publication loop scheduler throw cannot reject an accepted reload", async () => {
    const root = await temporary.create("tend-hosting-loop-schedule-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const clock = testClock({ startsAt: 0 })
    let scheduleAttempts = 0
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      timers: {
        setTimeout: (callback, delayMs) => {
          if (delayMs === 0) scheduleAttempts += 1
          if (delayMs === 0 && scheduleAttempts === 1) {
            throw new Error("timer schedule failed")
          }
          return clock.setTimeout(callback, delayMs)
        },
        clearTimeout: clock.clearTimeout,
      },
    })
    running.push({ host, writer })
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      actionStationSource("workers", "Workers one", "one"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      actionStationSource(
        "workers",
        "Workers two",
        "two",
        `loop: { every: "30s", async run() {} },`,
      ),
    )
    await host.tick()

    const events: string[] = []
    writer.subscribe((document) => {
      if (document.stations[0]?.title === "Workers two") {
        events.push("subscriber")
      }
    })
    const receipt = await host.reload("workers")
    events.push("receipt")

    expect(events).toEqual(["subscriber", "receipt"])
    expect(receipt.revision).toBe(writer.current().revision)
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Workers two")
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "two",
    })
    await eventually(() =>
      expect(stationsOf(writer)[0]!.conditions).toContainEqual({
        kind: "loop-failing",
        detail: "timer schedule failed",
      }),
    )
    await clock.whenPending(pending => pending.includes(0))
  })

  test("a station declaring an agent records it on the board with its face, and a start through its action binds the conversation it spawns to the picked program from the machine's catalog (AG-03)", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld()
    const prepared = Symbol.for("ag03-prepared")
    Reflect.set(globalThis, prepared, 0)
    try {
      await writeStationDirectory(
        stationsRoot,
        "chats",
        `
        import { defineStation, local, type Terminal } from "tend"
        import { pi } from "tend/agents"
        const terminal: Terminal = {
          id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
          kill: async () => {}, attach: () => ({ argv: ["fake"] }),
        }
        const acme = { ...pi(), id: "acme-agent", label: "Acme agent", icon: "M12 3 L22 20 L2 20 Z" }
        export default defineStation({ starterBoard: "blank", childRoles: [],
          id: "chats", title: "Chats", machine: local({ terminal, agent: acme }),
          actions: {
            chat: {
              description: "Start a conversation", input: {},
              async run(tend, _input, ctx) {
                const symbol = Symbol.for("ag03-prepared")
                Reflect.set(globalThis, symbol, (Reflect.get(globalThis, symbol) ?? 0) + 1)
                const spawned = await tend.sessions.spawn({ displayName: "Chat", conversation: { keepAlive: false } })
                return { ...spawned, selectedStart: ctx.start ?? null, agentChoice: ctx.agentChoice.kind === "available" ? ctx.agentChoice.choice : null }
              },
            },
          },
        })
        `,
      )
      await host.tick()
      const face = { agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" }
      expect(writer.current().stations.find((station) => station.id === "chats")).toMatchObject(face)
      expect(host.declaredFacts("chats")?.agent).toBe("acme-agent")
      const spawned: string[] = []
      sessions.wireConversations({
        spawnInto: async (_stationId: string, input: { program: { id: string } }) => {
          spawned.push(input.program.id)
          return { id: `conv-${spawned.length}` }
        },
      } as never)
      expect(await host.invokeAction("chats", "chat", {})).toEqual({ id: "conv-1", selectedStart: null, agentChoice: { program: "acme-agent" } })
      expect(await host.invokeAction("chats", "chat", {}, undefined, { program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" })).toEqual({ id: "conv-2", selectedStart: { program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" }, agentChoice: { program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" } })
      expect(Reflect.get(globalThis, prepared)).toBe(2)
      await expect(host.invokeAction("chats", "chat", {}, undefined, { program: "kimi" })).rejects.toThrow(/does not offer the agent "kimi"/)
      expect(Reflect.get(globalThis, prepared)).toBe(2)
      expect(spawned).toEqual(["acme-agent", "codex"])
    } finally {
      Reflect.deleteProperty(globalThis, prepared)
    }
  })

  test("a closure's ctx carries the activation's signal, which aborts when hosting stops", async () => {
    const seen = Symbol.for("tend.test.activation-signal")
    const { stationsRoot, host } = await openWorld()
    try {
      await writeStationDirectory(stationsRoot, "reader", `
        import { defineStation, local, type Terminal } from "tend"
        const terminal: Terminal = {
          id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
          kill: async () => {}, attach: () => ({ argv: ["fake"] }),
        }
        export default defineStation({ starterBoard: "blank", childRoles: [],
          id: "reader", title: "Reader", machine: local({ terminal }),
          actions: { hold: { description: "Keeps its signal", input: {}, async run(_tend, _input, ctx) {
            Reflect.set(globalThis, Symbol.for("tend.test.activation-signal"), ctx.signal)
            return { aborted: ctx.signal.aborted }
          } } },
        })
      `)
      await host.tick()
      expect(await host.invokeAction("reader", "hold", {})).toEqual({ aborted: false })
      const signal = Reflect.get(globalThis, seen) as AbortSignal

      await host.stop()

      expect(signal.aborted).toBe(true)
    } finally {
      Reflect.deleteProperty(globalThis, seen)
    }
  })

  test("a station reads the ladder that serves it as its fallback — the one compaction floor — and null when no ladder names it", async () => {
    const { stationsRoot, host, writer } = await openWorld()
    await writeStationDirectory(stationsRoot, "reader", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "reader", title: "Reader", machine: local({ terminal }),
        actions: { floor: { description: "The policy's fallback", input: {}, async run(_tend, _input, ctx) { return { fallback: ctx.fallback } } } },
      })
    `)
    await host.tick()
    expect(await host.invokeAction("reader", "floor", {})).toEqual({ fallback: null })
    const fallback = { rungs: [{ program: "pi" }], rules: { onWarning: "stay", compactFromPercent: 35, returnOnReset: true, probes: [] } } as const
    await writer.write((document) => ({ ...document, agents: { ladders: { elsewhere: { ...fallback, stations: ["workers"] } } } }))
    expect(await host.invokeAction("reader", "floor", {})).toEqual({ fallback: null })
    await writer.write((document) => ({ ...document, agents: { ladders: { reading: { ...fallback, stations: ["reader"] } } } }))
    expect(await host.invokeAction("reader", "floor", {})).toEqual({ fallback: { ...fallback, stations: ["reader"] } })
  })

  test("a fenced station served by a ladder its fence refuses wears the crossing when it activates", async () => {
    const { stationsRoot, host, writer } = await openWorld()
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
    await writer.write((document) => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "pi", account: "own" }], rules, stations: ["guarded"] } } } }))
    await writeStationDirectory(stationsRoot, "guarded", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "guarded", title: "Guarded", machine: local({ terminal }), agents: { programs: ["pi"], credentials: { pi: ["tag"] } },
      })
    `)
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([{
      kind: "ladder-crosses-fence",
      detail: 'The station "Guarded" is served by the ladder "default" (pi · own), which its fence refuses: its rung 1 crosses it: pi on its own sign-in is outside its fence. Apply a ladder for "Guarded" whose rungs its fence admits in Settings › Agents.',
    }])
  })

  test("a reload keeps a fenced station's crossing in its one store attempt, and a reload that fences it newly wears the crossing in that same attempt", async () => {
    const { stationsRoot, host, writer } = await openWorld()
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
    await writer.write((document) => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "pi", account: "own" }], rules, stations: ["guarded"] } } } }))
    const guarded = (title: string, fenced: boolean) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "guarded", title: ${JSON.stringify(title)}, machine: local({ terminal }),
        ${fenced ? `agents: { programs: ["pi"], credentials: { pi: ["tag"] } },` : ""}
      })
    `
    await writeStationDirectory(stationsRoot, "guarded", guarded("Guarded", false))
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    let storeAttempts = 0
    const writeIfChanged = writer.writeIfChanged
    const write = writer.write
    writer.writeIfChanged = (...args) => { storeAttempts += 1; return writeIfChanged(...args) }
    writer.write = (...args) => { storeAttempts += 1; return write(...args) }
    const crossing = (title: string): FrameCondition[] => [{
      kind: "ladder-crosses-fence",
      detail: `The station "${title}" is served by the ladder "default" (pi · own), which its fence refuses: its rung 1 crosses it: pi on its own sign-in is outside its fence. Apply a ladder for "${title}" whose rungs its fence admits in Settings › Agents.`,
    }]

    await writeStationDirectory(stationsRoot, "guarded", guarded("Fenced", true))
    await host.tick()
    storeAttempts = 0
    await host.reload("guarded")
    expect(storeAttempts).toBe(1)
    expect(stationsOf(writer)[0].conditions).toEqual(crossing("Fenced"))

    await writeStationDirectory(stationsRoot, "guarded", guarded("Still fenced", true))
    await host.tick()
    storeAttempts = 0
    await host.reload("guarded")
    expect(storeAttempts).toBe(1)
    expect(stationsOf(writer)[0].conditions).toEqual(crossing("Still fenced"))
  })

  test("old actions keep dispatching until reload, then the new action answers", async () => {
    const { stationsRoot, host } = await openWorld()
    const source = (answer: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers", title: "Workers", machine: local({ terminal }),
        actions: {
          version: {
            description: "Answer the active version", input: {},
            async run() { return { answer: ${JSON.stringify(answer)} } },
          },
        },
      })
    `
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      source("old"),
    )
    await host.tick()
    expect(await host.invokeAction("workers", "version", {})).toEqual({
      answer: "old",
    })

    await writeFile(join(directory, "tend.station.ts"), source("new"))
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
    "prototype-named action %s is absent unless the station owns it",
    async (actionName) => {
      const { stationsRoot, host } = await openWorld()
      await writeStationDirectory(
        stationsRoot,
        "workers",
        actionStationSource("workers", "Workers", "one"),
      )
      await host.tick()

      await expect(
        host.invokeAction("workers", actionName, {}),
      ).rejects.toThrow(
        `The station "workers" has no action "${actionName}".`,
      )
    },
  )

  test("a broken edit keeps the last working version, wearing reload-failing", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    await writeFile(
      join(directory, "tend.station.ts"),
      `throw new Error("busted edit")\nexport default {}`,
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(station.title).toBe("PR Babysitters")
    expect(station.draw).toEqual({ mark: "v1" })
    expect(station.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
    expect(station.conditions[0].detail).toContain("busted edit")

    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "Fixed", "v3"),
    )
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "PR Babysitters")
    expect(stationsOf(writer)[0].conditions).toEqual([])
    await host.reload("pr-babysitters")
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Fixed")
  })

  test("a pre-rename tend.context.ts entry loads, and renaming it to tend.station.ts keeps the edit reloadable", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await rename(join(directory, "tend.station.ts"), join(directory, "tend.context.ts"))
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "PR Babysitters")

    await rename(
      join(directory, "tend.context.ts"),
      join(directory, "tend.station.ts"),
    )
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "Renamed", "v2"),
    )
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    await expectFirstTitled({ writer, stationsRoot, runtime }, "PR Babysitters")

    await host.reload("pr-babysitters")
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Renamed")
  })

  test("a failed entry-graph activation keeps the previous code and view together", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      import { title } from "./station-helper"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title, machine: local({ terminal }) })
      `,
    )
    await writeFile(
      join(directory, "station-helper.ts"),
      `export const title = "Old"`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>old view</p> }`,
    )
    await host.tick()
    const first = stationsOf(writer)[0]
    const firstView = first.view!
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )

    await writeFile(
      join(directory, "station-helper.ts"),
      `export const title =`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>new view</p> }`,
    )
    await host.tick()
    const failed = stationsOf(writer)[0]
    expect(failed.title).toBe("Old")
    expect(failed.view).toEqual(firstView)
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )
    expect(failed.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])

    await writeFile(
      join(directory, "station-helper.ts"),
      `export const title = "New"`,
    )
    await host.tick()
    const ready = stationsOf(writer)[0]
    const readyFingerprint = await wholeOf(directory)
    expect(ready.title).toBe("Old")
    expect(ready.view).toEqual(firstView)
    expect(
      host.views.get("workers", readyFingerprint),
    ).toContain(
      "new view",
    )

    await host.reload("workers")
    const fixed = stationsOf(writer)[0]
    expect(fixed.title).toBe("New")
    expect(fixed.view?.fingerprint).toBe(readyFingerprint)
  })

  test("a view-only edit waits for reload without evaluating the station again", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const key = `tend-view-only-${crypto.randomUUID()}`
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const bag = globalThis as Record<string, number>
      bag[${JSON.stringify(key)}] = (bag[${JSON.stringify(key)}] ?? 0) + 1
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }) })
      `,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>view one</p> }`,
    )
    await host.tick()
    const activeView = stationsOf(writer)[0].view!
    const firstWhole = await wholeOf(directory)
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)

    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>view two</p> }`,
    )
    await host.tick()
    const ready = stationsOf(writer)[0]
    expect(ready.view).toEqual(activeView)
    expect(host.views.get("workers", firstWhole)).toContain("view one")
    expect(host.views.get("workers", await wholeOf(directory))).toContain("view two")
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)

    await host.reload("workers")
    expect(stationsOf(writer)[0].view?.fingerprint).toBe(
      await wholeOf(directory),
    )
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1)
  })

  test("an external symlink target edit stands as the pending version", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      import { title } from "./title"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title, machine: local({ terminal }) })
      `,
    )
    const externalTitle = join(stationsRoot, "shared-title.ts")
    await writeFile(externalTitle, `export const title = "Before"`)
    await symlink(externalTitle, join(directory, "title.ts"))
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Before")

    await writeFile(externalTitle, `export const title = "After"`)
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Before")

    await host.reload("workers")
    await expectFirstTitled({ writer, stationsRoot, runtime }, "After")
  })

  test("a station standing in for its failed build names the build error and the symlink it read", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      import { title } from "./title"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ id: "workers", title, machine: local({ terminal }) })
      `,
    )
    const missingTitle = join(stationsRoot, "shared-title.ts")
    await symlink(missingTitle, join(directory, "title.ts"))
    await host.tick()

    const failure = await expectFirstTitled({ writer, stationsRoot, runtime }, "Before").then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    const text = (failure as Error).message
    expect(text).toContain(`"dir:workers" is titled "workers", not "Before"`)
    expect(text).toContain("reload-failing")
    expect(text).toContain(stationsOf(writer)[0].conditions.find(condition => condition.kind === "reload-failing")!.detail)
    expect(text).toContain(`title.ts -> ${missingTitle} (missing)`)
  })

  test("ready-then-edited keeps the newest passing build standing", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      stationSource("workers", "One", "one"),
    )
    await host.tick()

    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("workers", "Two", "two"),
    )
    await host.tick()

    await writeFile(
      join(directory, "tend.station.ts"),
      `throw new Error("three is broken")\nexport default {}`,
    )
    await host.tick()
    await fixtureClock.advance(STATION_QUIET_WINDOW_MS)
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "One")
    expect(stationsOf(writer)[0].conditions[0].kind).toBe("reload-failing")

    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("workers", "Four", "four"),
    )
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    await fixtureClock.advance(STATION_QUIET_WINDOW_MS)
    await host.tick()
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Four")
  })

  test("a non-ENOENT view stat failure keeps the last view and narrates reload-failing", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers",
      stationSource("workers", "Workers", "v1"),
    )
    const viewPath = join(directory, "tend.view.tsx")
    await writeFile(
      viewPath,
      `export default function View() { return <p>standing</p> }`,
    )
    await host.tick()
    const standing = stationsOf(writer)[0].view
    await unlink(viewPath)
    await symlink("tend.view.tsx", viewPath)

    await host.tick()

    expect(stationsOf(writer)[0].view).toEqual(standing)
    expect(stationsOf(writer)[0].conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
  })

  test("sessions an older build left under a gravestone come home when the directory first evaluates", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "fresh-typo",
      `import { nope } from "tend"\nexport default nope`,
    )
    await host.tick()
    expect(stationsOf(writer)[0]).toMatchObject({
      id: "dir:fresh-typo",
      title: "fresh-typo",
      conditions: [expect.objectContaining({ kind: "reload-failing" })],
    })

    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "dir:fresh-typo"
          ? { ...station, sessions: [...station.sessions, repairSession("repair-1")] }
          : station,
      ),
    }))
    expect(sessionsOf(writer, "dir:fresh-typo").map((session) => session.id)).toEqual(["repair-1"])

    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("real-now", "Real Now", "v1"),
    )
    await host.tick()
    expect(stationsOf(writer).map((entry) => entry.id)).toEqual(["real-now"])
    expect(sessionsOf(writer, "real-now").map((session) => session.id)).toEqual(["repair-1"])
  })

  test("two directories declaring one id: neither activates, the frame names the duplicate station", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      stationSource("shared", "Alpha", "a"),
    )
    await writeStationDirectory(
      stationsRoot,
      "beta",
      stationSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(stationsOf(writer).length).toBe(1)
    expect(station.id).toBe("shared")
    expect(station.title).toBe("shared")
    expect(station.conditions[0].kind).toBe("duplicate-id")
    expect(station.conditions[0].detail).toBe(
      'The station "shared" has duplicate declarations.',
    )
    await Bun.sleep(50)
    expect(stationsOf(writer)[0].draw).toBeNull()
  })

  test("a running station outlives a late duplicate, frozen at its version", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      stationSource("shared", "Alpha", "a"),
    )
    await host.tick()
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "a" })
    })
    const betaDirectory = await writeStationDirectory(
      stationsRoot,
      "beta",
      stationSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(station.title).toBe("Alpha")
    expect(station.conditions[0].kind).toBe("duplicate-id")

    await rm(betaDirectory, { recursive: true })
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    await expectFirstTitled({ writer, stationsRoot, runtime }, "Alpha")
  })

  test("a running station outlives a late duplicate that sorts FIRST", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "zzz",
      stationSource("shared", "The Real One", "real"),
    )
    await host.tick()
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "real" })
    })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [
          {
            id: "sess-1",
            callsign: "called-sess-1",
            identityRevision: 0,
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
          },
        ],
      })),
    }))
    await writeStationDirectory(
      stationsRoot,
      "aaa",
      stationSource("shared", "The Impostor", "impostor"),
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(stationsOf(writer).length).toBe(1)
    expect(station.title).toBe("The Real One")
    expect(station.draw).toEqual({ mark: "real" })
    expect(station.sessions.length).toBe(1)
    expect(station.conditions[0].kind).toBe("duplicate-id")
  })

  test("a superseded activation's straggler draw never lands", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "V2", "v2-live"),
    )
    await host.tick()
    await host.reload("pr-babysitters")
    await eventually(() => {
      expect(stationsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    })
    await Bun.sleep(250)
    expect(stationsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    await expectFirstTitled({ writer, stationsRoot, runtime }, "V2")
  })

  const refusedLoopSource = (id: string, title: string, refusal: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: ${JSON.stringify(id)},
        title: ${JSON.stringify(title)},
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run() {
            throw new Error(${JSON.stringify(refusal)})
          },
        },
      })
      `

  const gatedActionSource = (id: string, title: string, answer: string, gate: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  actions: {
    version: {
      description: "Answer the active version once the gate opens",
      input: {},
      async run(tend) {
        await (globalThis as any)[Symbol.for(${JSON.stringify(gate)})]
        await tend.draw({ answered: ${JSON.stringify(answer)} })
        return { answer: ${JSON.stringify(answer)} }
      },
    },
  },
})
`

  test("a saved version that builds runs on its own once the directory has been quiet for the window, and not before", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", stationSource("workers", "Workers", "v1"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), stationSource("workers", "Workers two", "v2"))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS - 1)
    expect(stationsOf(writer)[0].title).toBe("Workers")

    await quietly(host, 1)
    expect(stationsOf(writer)[0].title).toBe("Workers two")
    expect(stationsOf(writer)[0].conditions).toEqual([])
  })

  test("a burst of saves inside the window activates once, on the last save, and its history names the station, the subject and the files", async () => {
    const stateDirectory = join(await temporary.create("tend-hosting-quiet-burst-"), "state")
    const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
    const { stationsRoot, writer, host } = await openGatedWorld(undefined, changes)
    const directory = await writeStationDirectory(stationsRoot, "workers", staticStationSource("workers", "One"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), staticStationSource("workers", "Two"))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)
    expect(stationsOf(writer)[0].title).toBe("Two")

    await writeFile(join(directory, "tend.station.ts"), staticStationSource("workers", "Three"))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS / 2)
    await writeFile(join(directory, "notes.ts"), "export const notes = 1")
    await writeFile(join(directory, "tend.station.ts"), staticStationSource("workers", "Four"))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS / 2)
    expect(stationsOf(writer)[0].title).toBe("Two")

    await quietly(host, STATION_QUIET_WINDOW_MS / 2)
    expect(stationsOf(writer)[0].title).toBe("Four")
    const history = await changes.history("workers")
    expect(history.map(({ author, subject, body }) => ({ author, subject, body }))).toEqual([
      { author: { kind: "station", id: "workers" }, subject: "Reloaded on its own", body: "" },
      { author: { kind: "station", id: "workers" }, subject: "Reloaded on its own", body: "" },
    ])
    expect(history[0]!.files).toEqual({ added: ["notes.ts"], changed: ["tend.station.ts"], removed: [], omitted: 0 })
  })

  test("a version that starts on its own but whose pin cannot be kept still runs its loop and still enters History", async () => {
    const stateDirectory = join(await temporary.create("tend-hosting-quiet-pin-"), "state")
    const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
    const world = await openGatedWorld(undefined, changes)
    const directory = await writeStationDirectory(world.stationsRoot, "workers", stationSource("workers", "One", "one"))
    await world.host.tick()
    await eventually(() => expect(stationsOf(world.writer)[0].draw).toEqual({ mark: "one" }))
    const pins = join(world.stateDirectory, "station-pins")
    await chmod(pins, 0o500)
    try {
      await writeFile(join(directory, "tend.station.ts"), stationSource("workers", "Two", "two"))
      await world.host.tick()
      await quietly(world.host, STATION_QUIET_WINDOW_MS).catch(() => undefined)
      expect(stationsOf(world.writer)[0].title).toBe("Two")
      await eventually(() => expect(stationsOf(world.writer)[0].draw).toEqual({ mark: "two" }))
      expect((await changes.history("workers")).map(({ subject }) => subject)).toEqual(["Reloaded on its own"])
    } finally {
      await chmod(pins, 0o700)
    }
  })

  test("a version whose tend.station.ts throws leaves the running version answering and wears reload-failing", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "running"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), `throw new Error("the edit is broken")\nexport default {}`)
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)

    expect(stationsOf(writer)[0].title).toBe("Workers")
    expect(stationsOf(writer)[0].conditions).toEqual([
      { kind: "reload-failing", detail: expect.stringContaining("the edit is broken") },
    ])
    expect(await host.invokeAction("workers", "version", {})).toEqual({ answer: "running" })
  })

  test("a version whose view does not build leaves the running version and its view standing, and the frame says the view's failure", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", actionStationSource("workers", "Workers", "running"))
    await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>standing view</p> }")
    await host.tick()
    const standing = stationsOf(writer)[0].view!

    await writeFile(join(directory, "tend.station.ts"), actionStationSource("workers", "Workers two", "new"))
    await writeFile(join(directory, "tend.view.tsx"), "export default function View( { return <p>broken</p> }")
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)

    const station = stationsOf(writer)[0]
    expect(station.title).toBe("Workers")
    expect(station.view).toEqual(standing)
    expect(host.views.get("workers", standing.fingerprint)).toContain("standing view")
    expect(station.conditions).toEqual([{ kind: "reload-failing", detail: expect.stringContaining("station view build failed") }])
    expect(await host.invokeAction("workers", "version", {})).toEqual({ answer: "running" })
  })

  test("an action started on the old version finishes with its result after the swap, and the old view is served until it does", async () => {
    const gate = `tend-drain-${crypto.randomUUID()}`
    const opened = Promise.withResolvers<void>()
    ;(globalThis as Record<symbol, unknown>)[Symbol.for(gate)] = opened.promise
    const recentViews = 1
    const { stationsRoot, writer, host } = await openWorld({ recentViews })
    const directory = await writeStationDirectory(stationsRoot, "workers", gatedActionSource("workers", "Workers", "old", gate))
    await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>view 0</p> }")
    await host.tick()
    const first = stationsOf(writer)[0].view!
    const answered = host.invokeAction("workers", "version", {})

    for (let version = 1; version <= recentViews; version += 1) {
      await writeFile(join(directory, "tend.view.tsx"), `export default function View() { return <p>view ${version}</p> }`)
      if (version === 1) await writeFile(join(directory, "tend.station.ts"), gatedActionSource("workers", "Workers two", "new", gate))
      await host.tick()
      await quietly(host, STATION_QUIET_WINDOW_MS)
    }
    expect(stationsOf(writer)[0].title).toBe("Workers two")
    expect(stationsOf(writer)[0].view!.fingerprint).not.toBe(first.fingerprint)
    expect(host.views.get("workers", first.fingerprint)).toContain("view 0")

    opened.resolve()
    expect(await answered).toEqual({ answer: "old" })
    expect(host.views.get("workers", first.fingerprint)).toBeUndefined()
    expect(await host.invokeAction("workers", "version", {})).toEqual({ answer: "new" })
  }, 30_000)

  test("a version whose station id another directory claims is refused and wears the collision", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", staticStationSource("workers", "Workers"))
    await writeStationDirectory(stationsRoot, "planners", staticStationSource("planners", "Planners"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), staticStationSource("planners", "Workers as planners"))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)

    const workers = stationsOf(writer).find(station => station.id === "workers")!
    expect(workers.title).toBe("Workers")
    expect(stationsOf(writer).find(station => station.id === "planners")!.title).toBe("Planners")
    expect(stationsOf(writer).flatMap(station => station.conditions)).toContainEqual({ kind: "duplicate-id", detail: expect.stringContaining("planners") })
  })

  test("a version that fails to load in place shows failing with the reason, is not retried, and host.reload still loads it", async () => {
    const { stationsRoot, writer, host, failAt } = await openFaultWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", stationSource("workers", "Workers", "v1"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), stationSource("workers", "Workers two", "v2"))
    failAt("loop-setup")
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)

    expect(stationsOf(writer)[0].title).toBe("Workers")
    expect(stationsOf(writer)[0].conditions).toContainEqual({
      kind: "reload-failing",
      detail: "The new version would not load: loop setup failed",
    })

    failAt(null)
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)
    expect(stationsOf(writer)[0].title).toBe("Workers")

    await host.reload("workers")
    expect(stationsOf(writer)[0].title).toBe("Workers two")
    expect(stationsOf(writer)[0].conditions.some(condition => condition.kind === "reload-failing")).toBe(false)
  })

  test("a failing loop's health carries the stack its code threw, naming the station's own file and line", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const source = [
      `import { defineStation, local, type Terminal } from "tend"`,
      `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`,
      `const head = (queue: readonly string[]): string => {`,
      `  if (queue.length === 0) throw new Error("the queue is empty")`,
      `  return queue[0]!`,
      `}`,
      `export default defineStation({ starterBoard: "blank", childRoles: [], id: "queue", title: "Queue", machine: local({ terminal }), loop: { every: "30s", async run() { head([]) } } })`,
    ].join("\n")
    await writeStationDirectory(stationsRoot, "queue", source)
    await host.tick()
    await eventually(() => { expect(stationsOf(writer)[0]!.conditions.map((condition) => condition.kind)).toContain("loop-failing") })
    const stack = host.health().find((station) => station.stationId === "queue")!.stack
    expect(stack[0]).toMatch(/^at head \(queue\/tend\.station\.ts:4:\d+\)$/)
    expect(stack[1]).toMatch(/^at .*\(?queue\/tend\.station\.ts:7:\d+\)?$/)
  })

  test("a reload to a loop-less config takes loop-failing off the frame", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
        stationsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "loop-failing",
        ),
      ).toBe(true)
    })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "pr-babysitters",
        title: "Loopless",
        machine: local({ terminal }),
      })
      `,
    )
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)
    expect(stationsOf(writer)[0].title).toBe("Loopless")
    expect(stationsOf(writer)[0].conditions).toEqual([])
  })

  test("a removed directory with no sessions leaves the board", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    expect(stationsOf(writer).length).toBe(1)
    await rm(directory, { recursive: true })
    await host.tick()
    expect(stationsOf(writer)).toEqual([])
  })

  test("a removed directory with sessions keeps its region under station-unavailable", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>custom</p> }`,
    )
    await host.tick()
    expect(stationsOf(writer)[0].view).not.toBeNull()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [
          {
            id: "sess-1",
            callsign: "called-sess-1",
            identityRevision: 0,
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
          },
        ],
      })),
    }))
    await rm(directory, { recursive: true })
    await host.tick()
    const [station] = stationsOf(writer)
    expect(station.id).toBe("pr-babysitters")
    expect(station.sessions.length).toBe(1)
    expect(station.conditions).toEqual([
      expect.objectContaining({ kind: "station-unavailable" }),
    ])
    expect(station.view).toBeNull()
  })

  test("a changed id removes one station and adds another", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(
      stationsRoot,
      "babysitters",
      stationSource("old-name", "Old", "v1"),
    )
    await host.tick()
    expect(stationsOf(writer)[0].id).toBe("old-name")
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("new-name", "New", "v2"),
    )
    await host.tick()
    await host.reload("old-name")
    expect(stationsOf(writer).map((entry) => entry.id)).toEqual(["new-name"])
  })

  test("an ssh station is refused until machines land, with the reason named", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "remote",
      `
      import { defineStation, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(station.id).toBe("dir:remote")
    expect(station.conditions[0].detail).toContain("ssh")
  })

  test("the reading daemon delegates ssh discovery without activating the station locally", async () => {
    const root = await temporary.create("tend-remote-delegate-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const delegated: Array<{
      stationId: string
      title: string
      host: string
      terminalId: string
      fingerprint: string
      directoryName: string
    }> = []
    const removed: string[] = []
    const reloadFailures: Array<{
      stationId: string
      detail: string | null
    }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async (input) => {
          delegated.push({
            stationId: input.stationId,
            title: input.title,
            host: input.host,
            terminalId: input.terminalId,
            fingerprint: input.fingerprint,
            directoryName: input.directoryName,
          })
        },
        releaseStation: async () => {},
        removeStation: async (stationId) => {
          removed.push(stationId)
          return true
        },
        setReloadFailure: (stationId, detail) => {
          reloadFailures.push({ stationId, detail })
        },
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const remoteDirectory = await writeStationDirectory(
      stationsRoot,
      "remote-home",
      `
      import { defineStation, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )

    await host.tick()

    expect(writer.current().stations).toEqual([])
    expect(delegated).toHaveLength(1)
    expect(delegated[0]).toMatchObject({
      stationId: "remote",
      title: "Remote",
      host: "dev-brian",
      terminalId: "fake",
      directoryName: "remote-home",
    })
    expect(delegated[0]?.fingerprint).toMatch(/^[0-9]+$/)

    await writeFile(
      join(remoteDirectory, "tend.station.ts"),
      "export default this is not valid TypeScript",
    )
    await host.tick()
    expect(removed).toEqual([])
    expect(delegated).toHaveLength(1)
    expect(reloadFailures.at(-1)).toEqual({
      stationId: "remote",
      detail: expect.stringContaining("could not be built"),
    })

    await writeFile(
      join(remoteDirectory, "tend.station.ts"),
      `
      import { defineStation, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
      stationId: "remote",
      detail: null,
    })

    const renamedDirectory = join(stationsRoot, "remote-renamed")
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
    const root = await temporary.create("tend-pre-wire-local-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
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
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async () => {
          noteSyncEntered()
          await syncHeld
          syncCompleted = true
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "shells",
      staticStationSource("shells", "Shells"),
    )
    await writeStationDirectory(
      stationsRoot,
      "workers",
      sshStationSource("workers", "Workers", "dev-brian"),
    )

    await host.reconcileBeforeServing()

    expect(stationsOf(writer).map(({ id }) => id)).toEqual(["shells"])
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
    const root = await temporary.create("tend-pre-wire-collision-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const collisions: Array<{ stationId: string; detail: string | null }> = []
    let syncs = 0
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async () => {
          syncs += 1
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail) => {
          collisions.push({ stationId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "local-home",
      staticStationSource("shared", "Local"),
    )
    await writeStationDirectory(
      stationsRoot,
      "remote-home",
      sshStationSource("shared", "Remote", "dev-brian"),
    )

    await host.reconcileBeforeServing()

    expect(host.declaredFacts("shared")).toBeUndefined()
    expect(stationsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [expect.objectContaining({ kind: "duplicate-id" })],
      }),
    ])
    expect(collisions.at(-1)?.detail).toBe(
      'The station "shared" has duplicate declarations.',
    )
    expect(syncs).toBe(0)
    await host.tick()
  })

  test("pre-wire reconciliation activates a local replacement while remote ownership is suspended", async () => {
    const root = await temporary.create("tend-pre-wire-transition-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    let suspended = false
    let removals = 0
    const localIdentities: Array<readonly { sourceName: string; stationId: string }[]> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: (sourceName) =>
          !suspended && sourceName === "shared-home" ? { stationId: "shared" } : undefined,
        machineForStation: () => undefined, ownershipClaims: () => suspended ? [] : [
          { stationId: "shared", sourceName: "shared-home", host: "dev-box" },
        ],
        syncStation: async () => {},
        releaseStation: async () => {},
        removeStation: async () => { removals += 1; return false },
        suspendStation: async () => { suspended = true },
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async (_names, sources) => { localIdentities.push(sources ?? []) },
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "shared-home",
      staticStationSource("shared", "Local replacement"),
    )

    await host.reconcileBeforeServing()

    expect(suspended).toBe(true)
    expect(removals).toBe(0)
    expect(host.declaredFacts("shared")).toBeDefined()
    await writeStationDirectory(stationsRoot, "shared-home", staticStationSource("changed", "Changed local identity"))
    await host.tick()
    expect(localIdentities.at(-1)).toEqual([{ sourceName: "shared-home", stationId: "changed" }])
    expect(host.declaredFacts("shared")).toBeDefined()
  })

  test("an SSH-to-local edit with a simultaneous duplicate freezes its durable remote owner before suspension", async () => {
    const root = await temporary.create("tend-suspend-duplicate-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    let suspended = false
    const sideEffects: string[] = []
    const collisions: Array<{ detail: string | null; owner?: "local" | "remote" }> = []
    const host = startHosting({
      stationsRoot, stateDirectory, writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: name => !suspended && name === "shared-home" ? { stationId: "shared" } : undefined,
        machineForStation: () => undefined, ownershipClaims: () => suspended ? [] : [{ stationId: "shared", sourceName: "shared-home", host: "dev-box" }],
        syncStation: async () => { sideEffects.push("sync") },
        releaseStation: async () => { sideEffects.push("release") },
        removeStation: async () => { sideEffects.push("remove"); return false },
        suspendStation: async () => { sideEffects.push("suspend"); suspended = true },
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (_id, detail, owner) => { collisions.push({ detail, owner }) },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(stationsRoot, "shared-home", staticStationSource("shared", "Local replacement"))
    const duplicate = await writeStationDirectory(stationsRoot, "duplicate-home", staticStationSource("shared", "Competitor"))
    await host.reconcileBeforeServing()
    await host.tick()
    expect(sideEffects).toEqual([])
    expect(collisions.at(-1)).toEqual({ detail: 'The station "shared" has duplicate declarations.', owner: "remote" })
    expect(host.declaredFacts("shared")).toBeUndefined()

    await rm(duplicate, { recursive: true, force: true })
    await host.tick()
    expect(sideEffects).toEqual(["suspend"])
    expect(host.declaredFacts("shared")).toBeDefined()
  })

  const pollTimers = (clock: ReturnType<typeof testClock>) => {
    let arms = 0
    const timers: Timers = {
      setTimeout: (callback, delayMs) => {
        if (delayMs === 500) arms += 1
        const handle = clock.timers.setTimeout(callback, delayMs)
        changes.changed()
        return handle
      },
      clearTimeout: clock.timers.clearTimeout,
    }
    return { timers, arms: () => arms }
  }

  test("stop joins first background convergence without arming a later poll", async () => {
    const root = await temporary.create("tend-pre-wire-stop-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    let noteSyncEntered!: () => void
    let releaseSync!: () => void
    const syncEntered = new Promise<void>((resolve) => {
      noteSyncEntered = resolve
    })
    const syncHeld = new Promise<void>((resolve) => {
      releaseSync = resolve
    })
    let reconciliations = 0
    const clock = testClock({ startsAt: 0 })
    const polls = pollTimers(clock)
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async () => {
          noteSyncEntered()
          await syncHeld
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {
          reconciliations += 1
        },
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      sshStationSource("workers", "Workers", "dev-brian"),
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
    const root = await temporary.create("tend-pre-wire-failure-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const failure = new Error("remote convergence defect")
    const reported: unknown[] = []
    const reloadFailures: Array<{
      stationId: string
      detail: string | null
    }> = []
    const clock = testClock({ startsAt: 0 })
    const polls = pollTimers(clock)
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      reportReconciliationFailure: (error) => {
        reported.push(error)
      },
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async () => {
          throw failure
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: (stationId, detail) => {
          reloadFailures.push({ stationId, detail })
        },
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      sshStationSource("workers", "Workers", "dev-brian"),
    )

    await host.reconcileBeforeServing()
    host.startPolling()
    await eventually(() => expect(reported).toEqual([failure]))
    expect(reloadFailures.at(-1)).toEqual({
      stationId: "workers",
      detail: "remote convergence defect",
    })
    expect(polls.arms()).toBe(1)
    expect(clock.armed()).toBe(1)
  })

  const openPolledWorld = async (
    remote: Partial<NonNullable<HostingOptions["remoteStations"]>> = {},
  ) => {
    const root = await temporary.create("tend-hosting-polled-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const clock = testClock({ startsAt: 0 })
    const polls = pollTimers(clock)
    const reported: unknown[] = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 500,
      timers: polls.timers,
      reportReconciliationFailure: (error) => {
        reported.push(error)
      },
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async () => {},
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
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
    await disposing
    expect(reported).toEqual([failure])
  })

  test("a pass failing while an owned stop joins it is reported and surfaced by shutdown", async () => {
    const failure = new Error("remote convergence defect")
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const { host, writer, polls, fire, reported } = await openPolledWorld({
      reconcileSources: async () => { entered.resolve(); await release.promise; throw failure },
    })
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
    expect(reported).toEqual([])
    host.startPolling()
    await eventually(() => expect(reported).toEqual([failure]))
    expect(polls()).toBe(1)
    await fire()
    await eventually(() => expect(polls()).toBe(2))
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
    await eventually(() => expect(polls()).toBe(2))
    expect(reconciliations).toBe(1)
  })

  test("a remote version the host refuses to start keeps the pass going, wears its reason, and is not activated again on the next poll", async () => {
    const root = await temporary.create("tend-remote-refused-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const merger = createInstallationView({
      local: {
        current: () => projectSnapshot(writer.current()),
        subscribe: (subscriber) =>
          writer.subscribe((document) => subscriber(projectSnapshot(document))),
      },
    })
    const remoteCalls: string[] = []
    let activeFingerprint: string | null = null
    let refuseActivation = false
    const client: DaemonChannelClient = {
      openConversationStream: async () => {
        throw new Error("no conversation stream in this fixture")
      },
      rpc: async (name, input) => {
        remoteCalls.push(name)
        if (name === "host.sync") {
          return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint }
        }
        if (name === "host.activate") {
          if (refuseActivation) throw new Error("loop setup failed")
          activeFingerprint = input.fingerprint as string
          return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
        }
        throw new Error(`unexpected ${name}`)
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async (handlers) => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        await handlers.onSnapshot({
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [{ id: "remote", title: "Remote", updatedRevision: 1, draw: null, childRoles: [], view: null, sessions: [], frame: null }],
        })
        await new Promise<void>((resolve) =>
          handlers.signal?.addEventListener("abort", () => resolve(), { once: true }),
        )
      },
    }
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway: {
        resolve: async () => ({
          id: "brian@dev.internal",
          label: "dev-brian",
          deployDaemon: async () => client,
          wrapAttach: (command) => command,
        }),
        stop: async () => {},
      },
      merger,
      collectFiles: async () => [{ path: "tend.station.ts", contents: "Ynl0ZXM=" }],
    })
    const failures: unknown[] = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: coordinator,
      reportReconciliationFailure: (error) => failures.push(error),
    })

    try {
      const remoteDirectory = await writeStationDirectory(stationsRoot, "a-remote", sshStationSource("remote", "Remote", "dev-brian"))
      const localDirectory = await writeStationDirectory(stationsRoot, "b-local", stationSource("local", "Local", "v1"))
      await host.tick()
      expect(remoteCalls).toEqual(["host.sync", "host.activate"])

      refuseActivation = true
      remoteCalls.length = 0
      await writeFile(join(remoteDirectory, "tend.station.ts"), sshStationSource("remote", "Remote two", "dev-brian"))
      await writeFile(join(localDirectory, "tend.station.ts"), stationSource("local", "Local two", "v2"))
      await host.tick()
      await quietly(host, STATION_QUIET_WINDOW_MS)

      expect(failures).toEqual([])
      expect(stationsOf(writer).find(station => station.id === "local")?.title).toBe("Local two")
      expect(remoteCalls.filter(name => name === "host.activate")).toEqual(["host.activate"])
      expect(merger.current().stations.find(station => station.id === "remote")?.frame).toEqual({
        kind: "reload-failing",
        detail: "The new version would not load: loop setup failed",
      })
    } finally {
      await host.stop()
      await coordinator.stop()
      merger.stop()
      await writer.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an unchanged ssh station recovers on the next hosting poll after its first daemon admission fails", async () => {
    const root = await temporary.create("tend-remote-recovery-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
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
      ping: async () => true,
      readSnapshots: async (handlers) => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        await handlers.onSnapshot({
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [
            {
              id: "workers",
              title: "Workers",
              updatedRevision: 1,
              draw: null,
              childRoles: [],
              view: null,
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
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger,
      collectFiles: async () => [
        { path: "tend.station.ts", contents: "Ynl0ZXM=" },
      ],
    })
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: coordinator,
    })

    try {
      await writeStationDirectory(
        stationsRoot,
        "workers-home",
        sshStationSource("workers", "Workers", "dev-brian"),
      )

      await host.tick()

      expect(coordinator.clientForStation("workers")).toBeUndefined()
      expect(merger.current().stations).toEqual([
        expect.objectContaining({
          id: "workers",
          frame: {
            kind: "reconnecting",
            detail: expect.stringMatching(new RegExp(`^The machine "${machineId}" is unreachable\\.`)),
            reason: "transport",
          },
        }),
      ])

      await host.tick()

      expect(coordinator.clientForStation("workers")).toBe(client)
      expect(remoteCalls).toEqual(["host.sync", "host.activate"])
      await eventually(() => {
        expect(merger.current().stations).toEqual([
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
    const root = await temporary.create("tend-local-remote-handoff-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const merger = createInstallationView({
      local: {
        current: () => projectSnapshot(writer.current()),
        subscribe: (subscriber) =>
          writer.subscribe((document) => subscriber(projectSnapshot(document))),
      },
    })
    const machineId = "brian@dev.internal"
    const remoteMachine = merger.machine(machineId, "dev-brian")
    const realSessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"),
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
            for (const stationId of update.removeStationIds) {
              registeredAdapters.delete(stationId)
            }
            for (const replacement of update.replacements) {
              registeredAdapters.add(replacement.stationId)
            }
          },
        }
      },
    }
    let host!: StationHost
    const observations: Array<{
      documentSessionOnly: boolean
      activationRetired: boolean
      adapterRetired: boolean
      singleStationRecord: boolean
    }> = []
    let syncAttempts = 0
    host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      sessions,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async (_input, beforeSync) => {
          if (await beforeSync?.() === false) return
          syncAttempts += 1
          const record = writer
            .current()
            .stations.find(({ id }) => id === "workers")
          observations.push({
            documentSessionOnly:
              record?.sessions.length === 1 &&
              record.view === null &&
              record.conditions.some(
                ({ kind }) => kind === "station-unavailable",
              ),
            activationRetired: host.declaredFacts("workers") === undefined,
            adapterRetired: !registeredAdapters.has("workers"),
            singleStationRecord:
              merger.current().stations.filter(({ id }) => id === "workers")
                .length === 1 && !merger.stationIsAmbiguous("workers"),
          })
          if (syncAttempts === 1) throw new Error("remote unavailable")
          remoteMachine.registerStation("workers", "Workers remote")
          remoteMachine.beginStream("daemon", "stream").publish({
            revision: 1,
            homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
            stations: [
              {
                id: "workers",
                title: "Workers remote",
                updatedRevision: 1,
                draw: { owner: "remote" },
                childRoles: [],
                view: null,
                sessions: [],
                frame: null,
              },
            ],
          })
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    realSessions.wireHosting(host)
    running.push({ host, writer })
    const directory = await writeStationDirectory(
      stationsRoot,
      "workers-home",
      actionStationSource("workers", "Workers local", "local"),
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
      join(directory, "tend.station.ts"),
      sshStationSource("workers", "Workers remote", "dev-brian"),
    )
    await expect(host.tick()).rejects.toThrow("remote unavailable")

    expect(observations).toEqual([
      {
        documentSessionOnly: true,
        activationRetired: true,
        adapterRetired: true,
        singleStationRecord: true,
      },
    ])
    expect(merger.machineForStation("workers")).toBe("local")
    expect(merger.machineForSession(retained.id)).toBe("local")
    await expect(
      host.invokeAction("workers", "version", {}),
    ).rejects.toThrow('The station "workers" is not running.')

    await expect(host.tick()).resolves.toBeUndefined()
    expect(syncAttempts).toBe(2)
    expect(observations[1]).toEqual({
      documentSessionOnly: true,
      activationRetired: true,
      adapterRetired: true,
      singleStationRecord: true,
    })
    expect(merger.current().stations).toEqual([
      expect.objectContaining({
        id: "workers",
        title: "Workers remote",
        draw: { owner: "remote" },
        frame: null,
        sessions: [expect.objectContaining({ id: retained.id })],
      }),
    ])
    expect(merger.stationIsAmbiguous("workers")).toBe(false)
    expect(merger.machineForStation("workers")).toBe(machineId)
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
      ping: async () => true,
      readSnapshots: async () => {},
    }
    const routed = createRemoteProcedureRouter({
      local: {
        "sessions.spawn": localProcedure("sessions.spawn", {
          local: "sessions.spawn",
        }),
        "sessions.archive": localProcedure("sessions.archive", {
          local: "sessions.archive",
        }),
        "sessions.archived": localProcedure("sessions.archived", {
          sessions: [],
        }),
      },
      localAction: (name) => localProcedure(name, { local: name }),
      admitAgentAction: (_call, forward) => forward(),
      admitAgentMail: (_call, forward) => forward(),
      admitInstallationRead: (_call, _forward, local) => local(),
      view: merger,
      remote: {
        activate: async (_stationId, fingerprint) => ({
          fingerprint: fingerprint ?? "synced",
          revision: 1,
        }),
        clientForStation: (stationId) =>
          stationId === "workers" ? remoteClient : undefined,
        updatingTo: () => null, unreachableCause: () => undefined,
        clientForMachine: (candidate) =>
          candidate === machineId ? remoteClient : undefined,
        terminalForStation: (stationId) =>
          stationId === "workers" ? "fake" : undefined,
        machineIds: () => [machineId],
        wrapAttach: (_machineId, command) => command,
      },
      localFacts: (stationId) => host.declaredFacts(stationId),
    })

    await expect(
      routed.procedures["sessions.spawn"]!({
        stationId: "workers",
        displayName: "Remote worker",
        launch: { executable: "sh" },
      }),
    ).resolves.toEqual({ remote: "sessions.spawn" })
    await expect(
      routed.resolveProcedure("actions.workers.version")!({}),
    ).resolves.toEqual({ remote: "actions.workers.version" })
    await expect(
      routed.procedures["sessions.archive"]!({ id: retained.id }),
    ).resolves.toEqual({ local: "sessions.archive" })
    expect(
      remoteCalls.filter(({ name }) => name !== "sessions.archived"),
    ).toEqual([
      {
        name: "sessions.spawn",
        input: {
          stationId: "workers",
          displayName: "Remote worker",
          launch: { executable: "sh" },
        },
      },
      { name: "actions.workers.version", input: {} },
    ])
    expect(
      localCalls.filter(({ name }) => name !== "sessions.archived"),
    ).toEqual([{ name: "sessions.archive", input: { id: retained.id } }])
    merger.stop()
  })

  test("a local and remote declaration collide before either activation and recover when one leaves", async () => {
    const root = await temporary.create("tend-global-duplicate-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ stationId: string; detail: string | null }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail) => {
          collisions.push({ stationId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "local-home",
      staticStationSource("shared", "Local"),
    )
    const remote = await writeStationDirectory(
      stationsRoot,
      "remote-home",
      sshStationSource("shared", "Remote", "dev-brian"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(stationsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [
          {
            kind: "duplicate-id",
            detail: 'The station "shared" has duplicate declarations.',
          },
        ],
      }),
    ])
    expect(collisions.at(-1)).toEqual({
      stationId: "shared",
      detail: 'The station "shared" has duplicate declarations.',
    })

    await rm(remote, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({ stationId: "shared", detail: null })
    expect(stationsOf(writer)[0]?.title).toBe("Local")
  })

  test("a restarted unreachable durable owner blocks a differently named local claimant before activation", async () => {
    const root = await temporary.create("tend-durable-duplicate-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const collisions: Array<{
      stationId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const removals: string[] = []
    const reconciliations: string[][] = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [
          { stationId: "shared", sourceName: "old-remote-home", host: "dev-box" },
        ],
        syncStation: async () => {
          throw new Error("the competing local source must not sync remotely")
        },
        releaseStation: async () => {},
        removeStation: async (stationId) => {
          removals.push(stationId)
          return false
        },
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail, frozenOwner) => {
          collisions.push({ stationId, detail, frozenOwner })
        },
        reconcileSources: async (names) => {
          reconciliations.push([...names])
        },
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "new-local-home",
      staticStationSource("shared", "Local competitor"),
    )

    await host.tick()

    expect(stationsOf(writer)).toEqual([])
    expect(removals).toEqual([])
    expect(collisions.at(-1)).toEqual({
      stationId: "shared",
      detail: 'The station "shared" has duplicate declarations.',
      frozenOwner: "remote",
    })
    expect(reconciliations).toEqual([
      ["new-local-home", "old-remote-home"],
    ])
  })

  test("two remote declarations collide before either machine is contacted", async () => {
    const root = await temporary.create("tend-remote-duplicate-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ stationId: string; detail: string | null }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail) => {
          collisions.push({ stationId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "remote-one",
      sshStationSource("shared", "One", "dev-one"),
    )
    await writeStationDirectory(
      stationsRoot,
      "remote-two",
      sshStationSource("shared", "Two", "dev-two"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(collisions.at(-1)?.detail).toBe(
      'The station "shared" has duplicate declarations.',
    )
    expect(stationsOf(writer)).toEqual([
      expect.objectContaining({
        id: "shared",
        conditions: [expect.objectContaining({ kind: "duplicate-id" })],
      }),
    ])
  })

  test("a running remote claimant freezes when a duplicate appears and resumes when it leaves", async () => {
    const root = await temporary.create("tend-remote-freeze-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{ stationId: string; detail: string | null }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail) => {
          collisions.push({ stationId, detail })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "remote-one",
      sshStationSource("shared", "One", "dev-one"),
    )
    await host.tick()
    expect(syncs).toEqual(["remote-one"])

    const duplicate = await writeStationDirectory(
      stationsRoot,
      "remote-two",
      sshStationSource("shared", "Two", "dev-two"),
    )
    await host.tick()
    expect(syncs).toEqual(["remote-one"])
    expect(collisions.at(-1)?.detail).toBe(
      'The station "shared" has duplicate declarations.',
    )
    expect(stationsOf(writer)).toEqual([])

    await rm(duplicate, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({ stationId: "shared", detail: null })
    expect(syncs).toEqual(["remote-one", "remote-one"])
  })

  test("a running local claimant freezes ahead of a late remote duplicate", async () => {
    const root = await temporary.create("tend-local-remote-freeze-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{
      stationId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail, frozenOwner) => {
          collisions.push({ stationId, detail, frozenOwner })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const local = await writeStationDirectory(
      stationsRoot,
      "local-home",
      staticStationSource("shared", "Local last-good"),
    )
    await host.tick()
    await writeFile(
      join(local, "tend.station.ts"),
      staticStationSource("shared", "Local pending"),
    )
    const remote = await writeStationDirectory(
      stationsRoot,
      "remote-home",
      sshStationSource("shared", "Remote", "dev-brian"),
    )

    await host.tick()

    expect(syncs).toEqual([])
    expect(stationsOf(writer)[0]?.title).toBe("Local last-good")
    expect(stationsOf(writer)[0]?.conditions[0]?.kind).toBe("duplicate-id")
    expect(collisions.at(-1)?.frozenOwner).toBe("local")

    await rm(remote, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({
      stationId: "shared",
      detail: null,
      frozenOwner: "local",
    })
    expect(stationsOf(writer)[0]?.conditions).toEqual([])
  })

  test("a running remote claimant freezes ahead of a late local duplicate", async () => {
    const root = await temporary.create("tend-remote-local-freeze-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const syncs: string[] = []
    const collisions: Array<{
      stationId: string
      detail: string | null
      frozenOwner?: "local" | "remote"
    }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      remoteStations: {
        ready: async () => {},
        ownershipForSource: () => undefined,
        machineForStation: () => undefined, ownershipClaims: () => [],
        syncStation: async ({ directoryName }) => {
          syncs.push(directoryName)
        },
        releaseStation: async () => {},
        removeStation: async () => true,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: (stationId, detail, frozenOwner) => {
          collisions.push({ stationId, detail, frozenOwner })
        },
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "remote-home",
      sshStationSource("shared", "Remote last-good", "dev-brian"),
    )
    await host.tick()
    const local = await writeStationDirectory(
      stationsRoot,
      "local-home",
      staticStationSource("shared", "Local"),
    )

    await host.tick()

    expect(syncs).toEqual(["remote-home"])
    expect(stationsOf(writer)).toEqual([])
    expect(collisions.at(-1)?.frozenOwner).toBe("remote")

    await rm(local, { recursive: true, force: true })
    await host.tick()
    expect(collisions.at(-1)).toEqual({
      stationId: "shared",
      detail: null,
      frozenOwner: "remote",
    })
    expect(syncs).toEqual(["remote-home", "remote-home"])
  })

  test("a remotely assigned daemon hosts the synced ssh station under its canonical machine id", async () => {
    const root = await temporary.create("tend-remote-hosting-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const machineId = "brian@dev.internal"
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"),
      writer,
      socketPath: join(root, "tend.sock"),
      machineId,
    })
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      sessions,
      machineId,
    })
    running.push({ host, writer })
    await writeStationDirectory(
      stationsRoot,
      "remote",
      `
      import { defineStation, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
        loop: { every: "30s", run(tend, ctx) { return tend.draw({ machine: ctx.machine }) } },
        actions: { machine: { description: "Read hosting identity.", input: {}, run(_tend, _input, ctx) { return { machine: ctx.machine } } } },
      })
      `,
    )

    await host.tick()

    await eventually(() => expect(stationsOf(writer)[0]?.draw).toEqual({ machine: machineId }))
    expect(await host.invokeAction("remote", "machine", {})).toEqual({ machine: machineId })
    expect(stationsOf(writer)[0]?.id).toBe("remote")
    expect(host.declaredFacts("remote")).toEqual({
      machine: machineId,
      terminal: "fake",
    })
  })

  test("a station's loop spawns into itself through the wired session host", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
      const [station] = stationsOf(writer)
      expect(station.sessions.length).toBe(1)
    })
    const [session] = stationsOf(writer)[0].sessions
    expect(session.displayName).toBe("Worker 1")
    expect(session.terminal).toBe("fake")
    expect(session.machine).toBe("local")
    expect(session.alive).toBe(true)
    expect(session.token.length).toBeGreaterThan(0)
  })

  test("an action runs with validated input, the handle, and fresh props", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    expect(stationsOf(writer)[0].draw).toEqual({ greeted: "brian" })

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

  test("an action whose code broke is logged as an error, and one that refused as a warning", async () => {
    const lines: unknown[] = []
    const { stationsRoot, host } = await openWorld({ logLine: (level, message) => { lines.push({ level, message }) } })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          broken: { description: "Breaks.", input: {}, async run() { const held = undefined as unknown as { head: string }; return { head: held.head } } },
          refusing: { description: "Refuses.", input: {}, async run() { throw new Error("Not while the person is away.") } },
          fine: { description: "Works.", input: {}, async run() { return {} } },
          whence: { description: "Says where it was pressed from.", input: {}, async run(_tend, _input, ctx) { return { from: ctx.from ?? null } } },
        },
      })
      `,
    )
    await host.tick()
    await expect(host.invokeAction("workers", "broken", {})).rejects.toThrow(TypeError)
    await expect(host.invokeAction("workers", "refusing", {})).rejects.toThrow("Not while the person is away.")
    await host.invokeAction("workers", "fine", {})
    expect(await host.invokeAction("workers", "whence", {}, undefined, undefined, { page: "Pull requests" })).toEqual({ from: { page: "Pull requests" } })
    expect(await host.invokeAction("workers", "whence", {})).toEqual({ from: null })
    expect(lines).toEqual([
      { level: "error", message: expect.stringMatching(/^\[tend\] actions\.workers\.broken threw TypeError: /) },
      { level: "warn", message: "[tend] actions.workers.refusing answered: Not while the person is away." },
    ])
  })

  test("an action knows its caller, and a user-only action is the user's alone", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          machines: {
            description: "Read the recorded session machines.", input: {},
            run(_tend, _input, ctx) { return { machine: ctx.machine, sessions: ctx.sessions.map(session => ({ id: session.id, callsign: session.callsign, machine: session.machine })) } },
          },
          who: {
            description: "Name the caller.",
            input: { refs: { type: "string", optional: true } },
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
      refs: [{ kind: "workers-lead", id: "lead" }],
      launch: { executable: "sh" },
    })
    const token = stationsOf(writer)[0].sessions[0]!.token
    const callsign = stationsOf(writer)[0].sessions[0]!.callsign
    expect(callsign).toMatch(/^[a-z]+-[a-z]+$/)
    expect(await host.invokeAction("workers", "machines", {})).toEqual({ machine: "local", sessions: [{ id, callsign, machine: "local" }] })
    await expect(host.invokeAction("workers", "who", {}, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources: ["@action"],
      operations: ["actions.workers.who"], epoch: "who-one" })
    expect(await host.invokeAction("workers", "who", {}, token)).toEqual({
      caller: { kind: "agent", sessionId: id, callsign, stationId: "workers", refs: [{ kind: "workers-lead", id: "lead" }] },
    })
    expect(await host.invokeAction("workers", "who", { refs: "project-lead" }, token)).toEqual({
      caller: { kind: "agent", sessionId: id, callsign, stationId: "workers", refs: [{ kind: "workers-lead", id: "lead" }] },
    })
    expect(
      await host.invokeAction("workers", "who", {}, {
        sessionId: id,
        stationId: "workers",
        callsign: "far-otter",
      }),
    ).toEqual({ caller: { kind: "agent", sessionId: id, callsign: "far-otter", stationId: "workers", refs: [] } })
    await expect(
      host.invokeAction("workers", "shut-down", {}, token),
    ).rejects.toThrow(
      'The action "shut-down" is the user\'s; the Tend session credential cannot reach it.',
    )
    await expect(
      host.invokeAction("workers", "shut-down", {}, {
        sessionId: id,
        stationId: "workers",
        callsign: "far-otter",
      }),
    ).rejects.toThrow(
      'The action "shut-down" is the user\'s; the Tend session credential cannot reach it.',
    )

    expect(
      host.actionTools({ kind: "user" }).map((tool) => tool.name),
    ).toEqual(["actions.workers.machines", "actions.workers.who", "actions.workers.shut-down"])
    expect(
      host
        .actionTools({ kind: "agent", stationId: "workers" })
        .map((tool) => tool.name),
    ).toEqual(["actions.workers.machines", "actions.workers.who"])
  })

  test("a read-only action an agent called is run late for that agent when it came through Tend's own door; any other action or door is not", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          inspect: { description: "Inspect.", input: { workerId: "string" }, readOnly: true, run(_tend, input, ctx) { return { workerId: input.workerId, caller: ctx.caller } } },
          retry: { description: "Retry.", input: { workerId: "string" }, run() { return { retried: true } } },
        },
      })
      `,
    )
    await host.tick()
    const { id } = await sessions.userVerbs().spawnInto("workers", { displayName: "Agent", launch: { executable: "sh" } })
    const callsign = stationsOf(writer)[0].sessions[0]!.callsign
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources: ["@action"], operations: ["actions.workers.inspect"], epoch: "inspect" })
    const callOf = (tool: string) => ({ sessionId: id, caller: { stationId: "workers", displayName: "Agent", refs: [] }, door: "tend", kind: "tend" as const, tool, subject: tool, input: { workerId: "w-1" }, cwd: null, policy: null, via: null })
    expect(await host.lateRead(callOf("actions.workers.inspect"))!()).toEqual({ workerId: "w-1", caller: { kind: "agent", sessionId: id, callsign, stationId: "workers", refs: [] } })
    expect(host.lateRead({ ...callOf("mcp__tend__actions_workers_inspect"), door: "claude-code" })).toBeNull()
    expect(host.lateRead(callOf("actions.workers.retry"))).toBeNull()
    expect(host.lateRead(callOf("Bash"))).toBeNull()
    expect(host.lateRead({ ...callOf("actions.workers.inspect"), via: { kind: "on-behalf", stationId: "workers" } })).toBeNull()
  })

  test("a station reads the questions each session it holds has raised, in full", async () => {
    const { stationsRoot, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          asked: {
            description: "Read the asks of each session.", input: {},
            run(_tend, _input, ctx) { return ctx.sessions.map(session => session.asks.map(ask => ({ id: ask.id, raisedBy: ask.raisedBy, open: ask.answer === null, question: ask.questions[0].question }))) },
          },
        },
      })
      `,
    )
    await host.tick()
    const { id } = await sessions.userVerbs().spawnInto("workers", { displayName: "Agent", launch: { executable: "sh" } })
    expect(await host.invokeAction("workers", "asked", {})).toEqual([[]])
    const raised = await sessions.verbsFor("workers").ask(id, { context: "c", questions: [{ question: "Which?", options: [] }], waits: true })
    expect(await host.invokeAction("workers", "asked", {})).toEqual([[{ id: raised.id, raisedBy: { kind: "station", stationId: "workers" }, open: true, question: "Which?" }]])
    await sessions.verbsFor("workers").withdrawAsk(id, { ask: raised.id, why: "settled in chat", answeredElsewhere: "Brian said go" })
    expect(await host.invokeAction("workers", "asked", {})).toEqual([[{ id: raised.id, raisedBy: { kind: "station", stationId: "workers" }, open: false, question: "Which?" }]])
  })

  test("a station answers a held session's question for the person only as the session the action gate admitted: no grant is refused, the granted Lead succeeds", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          answer: {
            description: "Answer a question for the person.",
            input: { sessionId: { type: "string" }, ask: { type: "string" } },
            access: "user",
            delegable: true,
            async run(tend, input, ctx) {
              await tend.sessions.answerAsk(input.sessionId, { ask: input.ask, values: ["A"], by: { kind: "session", sessionId: ctx.caller.sessionId } })
              return {}
            },
          },
        },
      })
      `,
    )
    await host.tick()
    const asker = await sessions.userVerbs().spawnInto("workers", { displayName: "Asker", launch: { executable: "sh" } })
    const lead = await sessions.userVerbs().spawnInto("workers", { displayName: "Lead", launch: { executable: "sh" } })
    const tokenOf = (id: string) => stationsOf(writer)[0].sessions.find((session: SessionRecord) => session.id === id)!.token
    const raised = await sessions.agentVerbs(asker.id, tokenOf(asker.id)).ask({ context: "c", questions: [{ question: "Which?", options: [] }], waits: true })
    await expect(host.invokeAction("workers", "answer", { sessionId: asker.id, ask: raised.ask }, tokenOf(lead.id))).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").mintGrant!({ sessionId: lead.id, for: "user", resources: ["@action"], operations: ["actions.workers.answer"], epoch: "lead-answers" })
    await host.invokeAction("workers", "answer", { sessionId: asker.id, ask: raised.ask }, tokenOf(lead.id))
    const answered = stationsOf(writer)[0].sessions.find((session: SessionRecord) => session.id === asker.id)!.asks[0]
    expect(answered.answer).toMatchObject({ by: { kind: "session", sessionId: lead.id, name: "Lead" }, values: ["A"] })
  })

  test("a published all-access action needs an exact session capability across stations", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    const source = (id: string, actions: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: ${JSON.stringify(id)},
        title: ${JSON.stringify(id)},
        machine: local({ terminal }),
        actions: { ${actions} },
      })
    `
    await writeStationDirectory(
      stationsRoot,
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
    await writeStationDirectory(
      stationsRoot,
      "prs",
      source(
        "prs",
        `watch: {
          description: "Watch a pull request.",
          input: { pr: "number" },
          access: "all",
          run(_tend, input, ctx) {
            return { stationId: ctx.id, caller: ctx.caller, pr: input.pr }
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
    const { token, callsign } = stationsOf(writer)
      .find(({ id: stationId }) => stationId === "workers")!
      .sessions[0]!

    expect(
      host
        .actionTools({ kind: "agent", stationId: "workers" })
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["actions.prs.watch", "actions.workers.local"])
    await expect(host.invokeAction("prs", "watch", { pr: 3129 }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources: ["@action"],
      operations: ["actions.prs.watch"], epoch: "watch-prs" })
    expect(await host.invokeAction("prs", "watch", { pr: 3129 }, token)).toEqual({
      stationId: "prs",
      caller: { kind: "agent", sessionId: id, callsign, stationId: "workers", refs: [] },
      pr: 3129,
    })
    expect(
      await host.invokeAction("prs", "watch", { pr: 3130 }, {
        sessionId: id,
        stationId: "workers",
        callsign: "far-otter",
      }),
    ).toEqual({
      stationId: "prs",
      caller: { kind: "agent", sessionId: id, callsign: "far-otter", stationId: "workers", refs: [] },
      pr: 3130,
    })
    await expect(
      host.invokeAction("prs", "report", {}, token),
    ).rejects.toThrow("cannot reach that procedure")
    await expect(
      host.invokeAction("prs", "report", {}, {
        sessionId: id,
        stationId: "workers",
        callsign: "far-otter",
      }),
    ).rejects.toThrow("cannot reach that procedure")
  })

  test("a direct action bootstraps its owning station's declared session capability", async () => {
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.workers.review"] }] } },
        actions: { review: { description: "Review.", input: {}, run(_tend, _input, ctx) { return { caller: ctx.caller } } } },
      })
    `)
    await host.tick()
    const session = await sessions.userVerbs().spawnInto("workers", { displayName: "Existing", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "workers")!.sessions.find((entry) => entry.id === session.id)!.token
    expect(await host.invokeAction("workers", "review", {}, token)).toEqual({ caller: { kind: "agent", sessionId: session.id, callsign: writer.current().stations.flatMap((station) => station.sessions).find((entry) => entry.id === session.id)!.callsign, stationId: "workers", refs: [] } })
    expect(await grantJournal!.list()).toMatchObject([{ operation: "actions.workers.review", resource: "@action", outcome: "succeeded" }])
  })

  describe("a capability declaration is asked again only when what it read changes", () => {
    const declaring = async (forSession: string, mail: string) => {
      const world = await openWorld({ grants: true })
      const symbol = `tend.test.declarations.${crypto.randomUUID()}`
      const counts = { forSession: 0, mail: 0 }
      Reflect.set(globalThis, Symbol.for(symbol), (kind: "forSession" | "mail") => { counts[kind] += 1 })
      const source = (version: string) => `
        import { defineStation, local, type Terminal } from "tend"
        const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
          alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
        const counted = (kind: string) => (globalThis as any)[Symbol.for(${JSON.stringify(symbol)})](kind)
        export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: ${JSON.stringify(version)}, machine: local({ terminal }),
          sessionCapabilities: {
            forSession(session, ctx) { counted("forSession"); ${forSession} },
            mail(session, ctx) { counted("mail"); ${mail} },
          },
        })
      `
      await writeStationDirectory(world.stationsRoot, "workers", source("one"))
      await world.host.tick()
      const reload = async () => {
        await writeStationDirectory(world.stationsRoot, "workers", source("two"))
        await world.host.tick()
        await world.host.reload("workers")
      }
      return { ...world, counts, symbol, reload, forget: () => Reflect.deleteProperty(globalThis, Symbol.for(symbol)) }
    }
    const plain = { id: "plain", displayName: "Plain", alive: true }

    test("one that reads only its session runs once per station version and session state", async () => {
      const world = await declaring(
        `return session.refs?.some((ref) => ref.kind === "reviewer") ? [{ resources: ["@action"], operations: ["actions.workers.judge"] }] : []`,
        `return session.refs?.some((ref) => ref.kind === "reviewer") ? "granted" : "base"`)
      try {
        for (let call = 0; call < 5; call += 1) {
          expect(await world.host.runSessionCapabilities("workers", plain)).toEqual([])
          expect(await world.host.runSessionMailPolicy("workers", plain)).toBe("base")
        }
        expect(world.counts).toEqual({ forSession: 1, mail: 1 })
        const reviewer = { ...plain, refs: [{ kind: "reviewer", id: "1" }] }
        expect(await world.host.runSessionCapabilities("workers", reviewer)).toEqual([{ resources: ["@action"], operations: ["actions.workers.judge"] }])
        expect(await world.host.runSessionMailPolicy("workers", reviewer)).toBe("granted")
        expect(world.counts).toEqual({ forSession: 2, mail: 2 })
        await world.reload()
        await world.host.runSessionCapabilities("workers", reviewer)
        await world.host.runSessionMailPolicy("workers", reviewer)
        expect(world.counts).toEqual({ forSession: 3, mail: 3 })
      } finally {
        world.forget()
      }
    })

    test("one that reads the station's live sessions runs again when they change", async () => {
      const world = await declaring(
        `return ctx.sessions.length > 0 ? [{ resources: ["@action"], operations: ["actions.workers.judge"] }] : []`,
        `return ctx.sessions.length > 0 ? "granted" : "base"`)
      try {
        expect(await world.host.runSessionCapabilities("workers", plain)).toEqual([])
        expect(await world.host.runSessionMailPolicy("workers", plain)).toBe("base")
        expect(await world.host.runSessionCapabilities("workers", plain)).toEqual([])
        expect(world.counts).toEqual({ forSession: 1, mail: 1 })
        await world.sessions.userVerbs().spawnInto("workers", { displayName: "Arrived", launch: { executable: "sh" } })
        expect(await world.host.runSessionCapabilities("workers", plain)).toEqual([{ resources: ["@action"], operations: ["actions.workers.judge"] }])
        expect(await world.host.runSessionMailPolicy("workers", plain)).toBe("granted")
        expect(world.counts).toEqual({ forSession: 2, mail: 2 })
      } finally {
        world.forget()
      }
    })

    test("a Safety reviewer's repeated judge calls at a stable state, while other stations churn, neither rebuild its catalogue nor re-run its declaration", async () => {
      const world = await declaring(
        `return session.refs?.some((ref) => ref.kind === "safety-reviewer") ? [{ resources: ["@action"], operations: ["actions.workers.judge"] }] : []`,
        `return "base"`)
      try {
        await writeStationDirectory(world.stationsRoot, "workers", `
          import { defineStation, local, type Terminal } from "tend"
          const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
            alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
          const counted = (kind: string) => (globalThis as any)[Symbol.for(${JSON.stringify(world.symbol)})](kind)
          export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Safety", machine: local({ terminal }),
            sessionCapabilities: {
              forSession(session) { counted("forSession"); return session.refs?.some((ref) => ref.kind === "safety-reviewer") ? [{ resources: ["@action"], operations: ["actions.workers.judge"] }] : [] },
              mail() { counted("mail"); return "base" },
            },
            actions: { judge: { description: "Judge a call.", input: {}, run: () => ({ verdict: "allow" }) } },
          })
        `)
        await world.host.tick()
        await world.host.reload("workers")
        let builds = 0
        const procedures = buildProcedures({ sessions: world.sessions,
          agentToolInputs: agentToolInputsOf({ surfaceOf: world.sessions.toolSurfaceOf, actionToolsRevision: world.host.actionToolsRevision, snapshots: createStateSnapshotSource(world.writer) }),
          sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(world.sessions, process.cwd()) }),
          loadStation: async () => { throw new Error("unused") }, drawStation: async () => {},
          actionTools: (audience) => { builds += 1; return world.host.actionTools(audience) },
          releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {}, reloadStation: async () => ({ fingerprint: "unused", revision: 0 }) })
        const reviewer = await world.sessions.userVerbs().spawnInto("workers", { displayName: "Reviewer", refs: [{ kind: "safety-reviewer", id: "1" }], launch: { executable: "sh" } })
        const callsign = world.writer.current().stations.flatMap((station) => station.sessions).find((entry) => entry.id === reviewer.id)!.callsign
        const agent = { caller: { kind: "agent" as const, sessionId: reviewer.id, callsign, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
        const churn = (call: number) => world.writer.write((document) => ({ ...document, stations: [...document.stations.filter((station) => station.id !== "churn"),
          { ...document.stations.find((station) => station.id === "workers")!, id: "churn", title: "Churn", sessions: [],
            view: { href: `/v1/views/churn/${String(call)}`, fingerprint: `churn-${String(call)}` },
            conditions: [{ kind: call % 2 === 0 ? "reload-failing" : "stopped", detail: "churn" }] }] } as never))
        await churn(-1)
        await world.host.invokeAction("workers", "judge", {}, { sessionId: reviewer.id, stationId: "workers", callsign })
        await procedures.tools!({}, agent)
        await procedures.tools!({}, agent)
        const counts = { ...world.counts }
        builds = 0
        for (let call = 0; call < 5; call += 1) {
          expect(await world.host.invokeAction("workers", "judge", {}, { sessionId: reviewer.id, stationId: "workers", callsign })).toEqual({ verdict: "allow" })
          expect(((await procedures.tools!({}, agent)) as { tools: { name: string }[] }).tools.map(({ name }) => name)).toContain("actions.workers.judge")
          await churn(call)
        }
        expect(builds).toBe(0)
        expect(world.counts.forSession - counts.forSession).toBe(0)
      } finally {
        world.forget()
      }
    })

    test("one that awaits may read what Tend cannot see, so it runs every time", async () => {
      const world = await declaring(`return Promise.resolve([])`, `return Promise.resolve("base" as const)`)
      try {
        for (let call = 0; call < 3; call += 1) {
          await world.host.runSessionCapabilities("workers", plain)
          await world.host.runSessionMailPolicy("workers", plain)
        }
        expect(world.counts).toEqual({ forSession: 3, mail: 3 })
      } finally {
        world.forget()
      }
    })
  })

  test("sessionCapabilities.mail returns a validated owner-session policy and omission defaults to base", async () => {
    const { stationsRoot, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        sessionCapabilities: {
          forSession() { return [] },
          mail(session) { return session.refs?.some((ref) => ref.kind === "pr") ? "granted" : "base" },
        },
      })
    `)
    await host.reconcileBeforeServing()
    await host.tick()
    expect(await host.runSessionMailPolicy("workers", { id: "plain", displayName: "Plain", alive: true })).toBe("base")
    expect(await host.runSessionMailPolicy("workers", { id: "linked", displayName: "Linked", alive: true, refs: [{ kind: "pr", id: "18" }] })).toBe("granted")

    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [] }, mail(session) {
          return (session.id === "undefined" ? undefined : session.id === "null" ? null : "other") as any
        } },
      })
    `)
    await host.tick()
    await host.reload("workers")
    for (const id of ["invalid", "undefined", "null"]) {
      await expect(host.runSessionMailPolicy("workers", { id, displayName: "Invalid", alive: true }))
        .rejects.toThrow('sessionCapabilities.mail must return "base" or "granted".')
    }
    expect(await host.runSessionMailPolicy("missing", { id: "plain", displayName: "Plain", alive: true }).catch((error) => error.message))
      .toContain('The station "missing" is not running.')
  })

  test("a Day-owned agent reaches only the granted Workers action and resource", async () => {
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    const source = (id: string, actions: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: ${JSON.stringify(id)}, machine: local({ terminal }), actions: { ${actions} } })
    `
    await writeStationDirectory(stationsRoot, "day", source("day", ""))
    await writeStationDirectory(stationsRoot, "workers", source("workers", `answer: {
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
    const token = writer.current().stations.find((station) => station.id === "day")!.sessions.find((session) => session.id === double.id)!.token
    expect(token).toBeDefined()
    const discovered = host.actionTools({ kind: "agent", stationId: "day" }).find((tool) => tool.name === "actions.workers.answer")
    expect(discovered).toMatchObject({ grantFor: "user", grantResource: "workerId" })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    const grant = await sessions.verbsFor("day").mintGrant!({ sessionId: double.id, for: "user", resources: [worker.id], operations: ["actions.workers.answer", "actions.workers.refuse"], epoch: "afk-one" })
    expect(await host.invokeAction("workers", "answer", { workerId: worker.id }, token)).toEqual({ workerId: worker.id, caller: { kind: "agent", sessionId: double.id, callsign: writer.current().stations.flatMap((station) => station.sessions).find((entry) => entry.id === double.id)!.callsign, stationId: "day", refs: [] } })
    expect(await grantJournal!.list()).toMatchObject([{ grantId: grant.id, sessionId: double.id, operation: "actions.workers.answer", resource: worker.id, outcome: "succeeded" }])
    await expect(host.invokeAction("workers", "refuse", { workerId: worker.id }, token)).rejects.toThrow("The answer was held.")
    expect(await grantJournal!.list()).toMatchObject([{ outcome: "succeeded" }, { operation: "actions.workers.refuse", outcome: "unknown" }])
    await expect(host.invokeAction("workers", "answer", { workerId: other.id }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").revokeGrant!({ id: grant.id })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").mintGrant!({ sessionId: double.id, for: "user", resources: [worker.id], operations: ["actions.workers.answer"], epoch: "afk-two" })
    await writer.write((document) => {
      const moved = document.stations.find((station) => station.id === "day")!.sessions.find((session) => session.id === double.id)!
      return { ...document, stations: document.stations.map((station) => station.id === "day"
        ? { ...station, sessions: station.sessions.filter((session) => session.id !== double.id) }
        : station.id === "workers" ? { ...station, sessions: [...station.sessions, moved] } : station) }
    })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id }, token)).rejects.toThrow("no current grant")
    expect(await grantJournal!.list()).toHaveLength(2)
  })

  test("a station lists every running station's agent-callable actions", async () => {
    const { stationsRoot, host } = await openWorld()
    const source = (id: string, actions: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: ${JSON.stringify(id.toUpperCase())}, machine: local({ terminal }), actions: { ${actions} } })
    `
    await writeStationDirectory(stationsRoot, "day", source("day", `pick: { description: "List what may be picked.", input: {}, access: "user", run: (tend) => tend.stations.actions() }`))
    await writeStationDirectory(stationsRoot, "prs", source("prs", `close: {
      description: "Close a pull request.", input: { pr: "number", confirmed: { type: "boolean", optional: true } }, access: "user", delegable: true, confirm: "confirmed",
      run(_tend, input) { return { closed: input.pr } },
    }, refresh: { description: "Read again.", input: {}, title: "Refresh", access: "user", run() { return {} } },
    fix: { description: "Fix a pull request.", input: { pr: "number" }, title: "Fix", access: "all", run() { return {} } },
    report: { description: "A worker's report.", input: {}, run() { return {} } }`))
    await host.tick()
    expect(await host.invokeAction("day", "pick", {})).toEqual([
      { station: "prs", stationTitle: "PRS", action: "close", operation: "actions.prs.close", description: "Close a pull request.", access: "user", delegable: true, confirm: "confirmed", runsOn: "here" },
      { station: "prs", stationTitle: "PRS", action: "fix", operation: "actions.prs.fix", title: "Fix", description: "Fix a pull request.", access: "all", delegable: false, runsOn: "here" },
    ])
  })

  test("DAY-07: a station's listing adds what the machines this daemon reaches host, each naming its host; one this daemon hosts too stays its own; a daemon's own answer is only its own", async () => {
    const remote = (station: string): StationActionListing => ({ station, stationTitle: station, action: "fix", operation: `actions.${station}.fix`, description: "Fix it.", access: "all", delegable: false, runsOn: { host: "dev-brian" } })
    const { stationsRoot, host } = await openWorld({ remoteStations: {
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async () => {}, releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
      actionListings: async () => [remote("workers"), remote("prs")],
    } })
    const terminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }), actions: { pick: { description: "List.", input: {}, access: "user", run: (tend) => tend.stations.actions() } } })
    `)
    await writeStationDirectory(stationsRoot, "prs", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "prs", title: "PRs", machine: local({ terminal }), actions: { fix: { description: "Fix here.", input: {}, access: "all", run() { return {} } } } })
    `)
    await host.tick()
    const here = { station: "prs", stationTitle: "PRs", action: "fix", operation: "actions.prs.fix", description: "Fix here.", access: "all", delegable: false, runsOn: "here" }
    expect(await host.invokeAction("day", "pick", {})).toEqual([here, remote("workers")])
    expect(host.localStationActions()).toEqual([here as StationActionListing])
  })

  test("DAY-07 (Brian, 2026-10-02): an agent's call to a reached machine's action is admitted here — its grant, its issuer's review, its journal — before it crosses; an ungranted, unconfirmed or unlisted one never crosses", async () => {
    const remote = (action: string, extra: Partial<StationActionListing> = {}): StationActionListing =>
      ({ station: "workers", stationTitle: "Workers", action, operation: `actions.workers.${action}`, description: "On the devbox.", access: "user", delegable: true, runsOn: { host: "dev-brian" }, ...extra })
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true, remoteStations: {
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async () => {}, releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
      actionListings: async () => [remote("mute"), remote("close", { confirm: "confirmed" }), remote("reply", { grantResource: "workerId" }), remote("fix", { access: "all", delegable: false })],
    } })
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }),
        grantReview: { review: (_tend, { call }) => call.input.why === "no" ? { allow: false, reason: "Not that." } : { allow: true } } })
    `)
    await host.tick()
    const assistant = await sessions.userVerbs().spawnInto("day", { displayName: "Assistant", launch: { executable: "sh" } })
    const crossed: string[] = []
    const forward = (operation: string) => async () => { crossed.push(operation); return { ok: operation } }
    const call = (action: string, input: Record<string, unknown>) =>
      host.admitRemoteAgentAction({ sessionId: assistant.id, stationId: "day", station: "workers", action, input }, forward(`actions.workers.${action}`))

    await expect(call("mute", {})).rejects.toThrow("The Tend session credential has no current grant for that procedure.")
    await sessions.verbsFor("day").mintGrant!({ sessionId: assistant.id, for: "user", resources: ["@action"], operations: ["actions.workers.mute", "actions.workers.close"], epoch: "reach", review: "issuer" })
    await sessions.verbsFor("day").mintGrant!({ sessionId: assistant.id, for: "session", resources: ["@action"], operations: ["actions.workers.fix"], epoch: "fix" })
    expect(await call("mute", {})).toEqual({ ok: "actions.workers.mute" })
    expect(await call("fix", {})).toEqual({ ok: "actions.workers.fix" })
    await expect(call("mute", { why: "no" })).rejects.toThrow("Not that.")
    await expect(call("close", {})).rejects.toThrow('The action "close" asks for confirmation: a call sets confirmed: true.')
    expect(await call("close", { confirmed: true })).toEqual({ ok: "actions.workers.close" })
    await expect(call("reply", { workerId: "w-1" })).rejects.toThrow("no current grant")
    await expect(call("reply", {})).rejects.toThrow('no current grant for action "reply"')
    await expect(call("gone", {})).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    expect(crossed).toEqual(["actions.workers.mute", "actions.workers.fix", "actions.workers.close"])
    expect((await grantJournal!.list()).map((each) => [each.operation, each.outcome])).toEqual([
      ["actions.workers.mute", "succeeded"], ["actions.workers.fix", "succeeded"], ["actions.workers.mute", "refused"], ["actions.workers.close", "succeeded"],
    ])
    expect(writer.current().stations.some((station) => station.id === "workers")).toBe(false)
  })

  test("DAY-07: a hosting daemon runs an identity forwarded over the daemon channel without a grant of its own, judging access and confirmation itself; a session credential of its own still needs its grant", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }), actions: {
        mute: { description: "Mute.", input: {}, access: "user", delegable: true, run(_tend, _input, ctx) { return { caller: ctx.caller } } },
        close: { description: "Close.", input: { confirmed: { type: "boolean", optional: true } }, access: "user", delegable: true, confirm: "confirmed", run() { return {} } },
        own: { description: "Its own agents only.", input: {}, run() { return {} } },
        mine: { description: "The person's alone.", input: {}, access: "user", run() { return {} } },
      } })
    `)
    await host.tick()
    const far = { sessionId: "s-far", stationId: "day", callsign: "far-otter" }
    expect(await host.invokeAction("workers", "mute", {}, far)).toEqual({ caller: { kind: "agent", sessionId: "s-far", callsign: "far-otter", stationId: "day", refs: [] } })
    await expect(host.invokeAction("workers", "close", {}, far)).rejects.toThrow("asks for confirmation")
    await expect(host.invokeAction("workers", "own", {}, far)).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    await expect(host.invokeAction("workers", "mine", {}, far)).rejects.toThrow("cannot reach")
    await writeStationDirectory(stationsRoot, "planner", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "planner", title: "Planner", machine: local({ terminal }) })
    `)
    await host.tick()
    const planned = await sessions.userVerbs().spawnInto("planner", { displayName: "Planner", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "planner")!.sessions.find((session) => session.id === planned.id)!.token
    await expect(host.invokeAction("workers", "mute", {}, token)).rejects.toThrow("no current grant")
  })

  test("one seam: the person, a granted agent and a double meet the same confirmation, review and record on Close", async () => {
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    const terminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }),
        grantReview: { review: (_tend, { call }) => call.input.pr === 13 ? { allow: false, reason: "Not that one." } : { allow: true } } })
    `)
    await writeStationDirectory(stationsRoot, "prs", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "prs", title: "PRs", machine: local({ terminal }), actions: { close: {
        description: "Close a pull request.", input: { pr: "number", confirmed: { type: "boolean", optional: true } }, access: "user", delegable: true, confirm: "confirmed",
        run(_tend, input, ctx) { return { closed: input.pr, by: ctx.caller.kind } },
      } } })
    `)
    await host.tick()
    const assistant = await sessions.userVerbs().spawnInto("day", { displayName: "Assistant", launch: { executable: "sh" } })
    const double = await sessions.userVerbs().spawnInto("day", { displayName: "Double", launch: { executable: "sh" } })
    const tokenOf = (id: string) => writer.current().stations.find((station) => station.id === "day")!.sessions.find((session) => session.id === id)!.token
    const scope = { for: "user" as const, resources: ["@action"], operations: ["actions.prs.close"] }
    await sessions.verbsFor("day").mintGrant!({ ...scope, sessionId: assistant.id, epoch: "picked" })
    await sessions.verbsFor("day").mintGrant!({ ...scope, sessionId: double.id, epoch: "afk", review: "issuer" })
    const callers = [undefined, tokenOf(assistant.id), tokenOf(double.id)]

    for (const token of callers) {
      await expect(host.invokeAction("prs", "close", { pr: 12 }, token)).rejects.toThrow("asks for confirmation: a call sets confirmed: true")
    }
    expect(await grantJournal!.list()).toEqual([])
    const closed = await Promise.all(callers.map((token) => host.invokeAction("prs", "close", { pr: 12, confirmed: true }, token)))
    expect(closed).toEqual([{ closed: 12, by: "user" }, { closed: 12, by: "agent" }, { closed: 12, by: "agent" }])
    await expect(host.invokeAction("prs", "close", { pr: 13, confirmed: true }, tokenOf(double.id))).rejects.toThrow("CALL_REFUSED\nOperation: actions.prs.close\nReason: Not that one.")
    expect(await host.invokeAction("prs", "close", { pr: 13, confirmed: true }, tokenOf(assistant.id))).toEqual({ closed: 13, by: "agent" })

    const journal = await grantJournal!.list()
    const recordOf = (sessionId: string | null, pr: number) => journal.find((call) =>
      ("sessionId" in call ? call.sessionId : null) === sessionId && JSON.stringify("input" in call ? call.input : null).includes(`"pr":${pr}`))
    expect(journal.filter((call) => "by" in call)).toMatchObject([{ by: "person", operation: "actions.prs.close", outcome: "succeeded" }])
    expect(journal.filter((call) => "by" in call)[0]).not.toHaveProperty("input")
    expect(recordOf(assistant.id, 12)).toMatchObject({ operation: "actions.prs.close", outcome: "succeeded" })
    expect(recordOf(double.id, 12)).toMatchObject({ operation: "actions.prs.close", outcome: "succeeded", review: { verdict: "allowed" } })
    expect(recordOf(double.id, 13)).toMatchObject({ outcome: "refused", review: { verdict: "refused", reason: "Not that one." } })
    expect(recordOf(assistant.id, 13)).not.toHaveProperty("review")
  })

  describe("a station acts for a session it holds", () => {
    const terminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
    const openActing = async () => {
      const world = await openWorld({ grants: true })
      await writeStationDirectory(world.stationsRoot, "holder", `
        import { defineStation, local, type Terminal } from "tend"
        ${terminal}
        export default defineStation({ starterBoard: "blank", childRoles: [], id: "holder", title: "Holder", machine: local({ terminal }),
          sessionCapabilities: { forSession(session) {
            return session.displayName === "Granted" ? [{ resources: ["@action"], operations: ["actions.target.note", "actions.target.keep", "actions.target.close"] }] : []
          } },
          actions: { act: { description: "Act for a session.", input: { as: "string", operation: "string" }, access: "user",
            run: (tend, input) => tend.actions.invoke({ as: input.as, operation: input.operation, input: { text: "hi", confirmed: true } }) },
            check: { description: "Check acting for a session.", input: { as: "string", operation: "string" }, access: "user",
            run: (tend, input) => tend.actions.check({ as: input.as, operation: input.operation, input: { text: "hi", confirmed: true } }) },
            keep: { description: "The person's.", input: { text: "string", confirmed: "boolean" }, access: "user", run() { return { kept: true } } } } })
      `)
      await writeStationDirectory(world.stationsRoot, "target", `
        import { defineStation, local, type Terminal } from "tend"
        ${terminal}
        const text = { text: "string", confirmed: { type: "boolean", optional: true } } as const
        export default defineStation({ starterBoard: "blank", childRoles: [], id: "target", title: "Target", machine: local({ terminal }), actions: {
          note: { description: "Note.", input: text, access: "all", policy: { callerRef: "holder-lead", words: "Only notes Brian asked for." }, run(_tend, input, ctx) { return { text: input.text, caller: ctx.caller } } },
          keep: { description: "The person's.", input: text, access: "user", run() { return { kept: true } } },
          close: { description: "Close.", input: text, access: "all", confirm: "confirmed", run() { return { closed: true } } },
          calls: { description: "Read.", input: {}, access: "user", run: (tend) => tend.stations.calls() },
        } })
      `)
      await writeStationDirectory(world.stationsRoot, "elsewhere", `
        import { defineStation, local, type Terminal } from "tend"
        ${terminal}
        export default defineStation({ starterBoard: "blank", childRoles: [], id: "elsewhere", title: "Elsewhere", machine: local({ terminal }) })
      `)
      await world.host.tick()
      const spawn = (stationId: string, displayName: string) => world.sessions.userVerbs().spawnInto(stationId, { displayName, launch: { executable: "sh" } })
      const act = (as: string, operation: string) => world.host.invokeAction("holder", "act", { as, operation })
      const check = (as: string, operation: string) => world.host.invokeAction("holder", "check", { as, operation })
      const agentCalls = async () => (await world.grantJournal!.list()).filter((call) => !("by" in call))
      return { ...world, spawn, act, check, agentCalls }
    }

    test("an action runs as the held session when its station's grants admit it, and is journaled on its behalf", async () => {
      const { spawn, act, host, agentCalls, writer } = await openActing()
      const granted = await spawn("holder", "Granted")
      expect(await act(granted.id, "actions.target.note")).toEqual({ text: "hi", caller: { kind: "agent", sessionId: granted.id, callsign: writer.current().stations.flatMap((station) => station.sessions).find((entry) => entry.id === granted.id)!.callsign, stationId: "holder", refs: [] } })
      expect(await agentCalls()).toMatchObject([
        { sessionId: granted.id, operation: "actions.target.note", outcome: "succeeded", via: { kind: "on-behalf", stationId: "holder" } },
      ])
      const read = await host.invokeAction("target", "calls", {}) as { calls: Array<Record<string, unknown>> }
      expect(read.calls.map((call) => [call.action, call.caller, call.via])).toEqual([
        ["note", { kind: "agent", sessionId: granted.id }, { kind: "on-behalf", stationId: "holder" }],
        ["calls", { kind: "user" }, undefined],
      ])
    })

    test("an action run for a held session meets the permission gate under that session's grant and the action's policy, and a refusal stops it", async () => {
      const world = await openActing()
      await writeStationDirectory(world.stationsRoot, "safety", `
        import { defineStation, local, type Terminal } from "tend"
        ${terminal}
        export default defineStation({ starterBoard: "blank", childRoles: [], id: "safety", title: "Safety", machine: local({ terminal }),
          checker: { check: (_tend, request) => request.call.tool === "actions.target.note"
            ? { allow: false, reason: request.call.sessionId + " under " + request.call.policy }
            : { allow: true, reason: "fine" } } })
      `)
      await world.host.tick()
      await world.writer.write((document) => ({ ...document, agents: { ...document.agents, permissions: { checker: "safety", gated: ["tend"], warnAfter: 3, stopAfter: 5 } } }))
      const granted = await world.sessions.userVerbs().spawnInto("holder", { displayName: "Granted", refs: [{ kind: "holder-lead", id: "lead" }], launch: { executable: "sh" } })
      const refusal = await world.act(granted.id, "actions.target.note").catch((error: Error) => error.message)
      expect(refusal).toStartWith("PERMISSION_DENIED\nCall: actions.target.note")
      expect(refusal).toContain(`Reason: ${granted.id} under Only notes Brian asked for.`)
      expect(world.sessions.gate.checks({ sessionId: granted.id })).toMatchObject([
        { verdict: "refused", by: "checker", tool: "actions.target.note" },
      ])
      const read = await world.host.invokeAction("target", "calls", {}) as { calls: Array<Record<string, unknown>> }
      expect(read.calls.filter((call) => call.action === "note")).toEqual([])
    })

    test("a held session without the grant is refused, and nothing runs", async () => {
      const { spawn, act, agentCalls } = await openActing()
      const plain = await spawn("holder", "Plain")
      await expect(act(plain.id, "actions.target.note")).rejects.toThrow("no current grant")
      expect(await agentCalls()).toEqual([])
    })

    test("a session the station does not hold is refused before admission", async () => {
      const { spawn, act, agentCalls } = await openActing()
      const foreign = await spawn("elsewhere", "Granted")
      await expect(act(foreign.id, "actions.target.note")).rejects.toThrow('The station "holder" does not hold the session')
      await expect(act("nobody", "actions.target.note")).rejects.toThrow('The station "holder" does not hold the session "nobody"')
      expect(await agentCalls()).toEqual([])
    })

    test("the person's own action, one that asks for confirmation and one this daemon does not host are refused even under a grant", async () => {
      const { spawn, act, agentCalls } = await openActing()
      const granted = await spawn("holder", "Granted")
      await expect(act(granted.id, "actions.holder.keep")).rejects.toThrow('The action "keep" is the user\'s')
      await expect(act(granted.id, "actions.target.keep")).rejects.toThrow("cannot reach that procedure")
      await expect(act(granted.id, "actions.target.close")).rejects.toThrow('The action "close" asks for confirmation; a station acting for a session cannot give it.')
      await expect(act(granted.id, "actions.remote.note")).rejects.toThrow('The station "remote" is not hosted on this daemon')
      await expect(act(granted.id, "target.note")).rejects.toThrow("names no action")
      expect(await agentCalls()).toEqual([])
    })

    test("a check answers what invoking would meet, refusals word for word, and neither runs nor journals the action", async () => {
      const { spawn, check, host, agentCalls } = await openActing()
      const granted = await spawn("holder", "Granted")
      const plain = await spawn("holder", "Plain")
      const foreign = await spawn("elsewhere", "Granted")
      expect(await check(granted.id, "actions.target.note")).toEqual({ ok: true })
      const refusals = [
        [plain.id, "actions.target.note", "The Tend session credential has no current grant for that procedure."],
        [foreign.id, "actions.target.note", `The station "holder" does not hold the session "${foreign.id}" now; it acts only for a session it holds.`],
        [granted.id, "actions.holder.keep", 'The action "keep" is the user\'s; the Tend session credential cannot reach it.'],
        [granted.id, "actions.target.keep", "The Tend session credential cannot reach that procedure."],
        [granted.id, "actions.target.close", 'The action "close" asks for confirmation; a station acting for a session cannot give it.'],
        [granted.id, "actions.remote.note", 'The station "remote" is not hosted on this daemon; a station acts for a session only on its own daemon.'],
        [granted.id, "target.note", '"target.note" names no action; an operation reads actions.<station>.<action>.'],
      ] as const
      for (const [as, operation, refusal] of refusals) expect(await check(as, operation)).toEqual({ ok: false, refusal })
      expect(await agentCalls()).toEqual([])
      const read = await host.invokeAction("target", "calls", {}) as { calls: Array<Record<string, unknown>> }
      expect(read.calls.map((call) => call.action)).toEqual(["calls"])
    })
  })

  test("a station reads the journal of calls made to its own actions — the person's and agents' — and nothing of another station's", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    const terminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }), actions: { calls: { description: "Read.", input: {}, access: "user", run: (tend) => tend.stations.calls() } } })
    `)
    await writeStationDirectory(stationsRoot, "prs", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "prs", title: "PRs", machine: local({ terminal }), actions: {
        mute: { description: "Mute.", input: { pr: "number" }, access: "user", delegable: true, run(_tend, input) { return { muted: input.pr } } },
        calls: { description: "Read.", input: {}, access: "user", run: (tend) => tend.stations.calls({ limit: 10 }) },
      } })
    `)
    await host.tick()
    const assistant = await sessions.userVerbs().spawnInto("day", { displayName: "Assistant", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "day")!.sessions.find((session) => session.id === assistant.id)!.token
    await sessions.verbsFor("day").mintGrant!({ sessionId: assistant.id, for: "user", resources: ["@action"], operations: ["actions.prs.mute"], epoch: "picked" })
    await host.invokeAction("prs", "mute", { pr: 1 })
    await host.invokeAction("prs", "mute", { pr: 2 }, token)
    const read = await host.invokeAction("prs", "calls", {}) as { calls: Array<Record<string, unknown>>; next: string | null }
    expect(read.calls.map((call) => [call.action, call.caller, call.outcome])).toEqual([
      ["mute", { kind: "user" }, "succeeded"],
      ["mute", { kind: "agent", sessionId: assistant.id }, "succeeded"],
      ["calls", { kind: "user" }, "admitted"],
    ])
    expect(read.calls[0]).toHaveProperty("inputHash")
    expect(read.calls[0]).not.toHaveProperty("input")
    expect(read.next).toBeNull()
    expect(((await host.invokeAction("day", "calls", {})) as { calls: Array<{ action: string }> }).calls.map((call) => call.action)).toEqual(["calls"])
  })

  test("a station-local action may be delegable: the station's own agents keep their session route, another station's agent needs a user grant", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    const terminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }), actions: { pick: { description: "List.", input: {}, access: "user", run: (tend) => tend.stations.actions() } } })
    `)
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      ${terminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.workers.archive"] }] } },
        actions: { archive: { description: "Archive a worker.", input: {}, access: "station", delegable: true, run(_tend, _input, ctx) { return { caller: ctx.caller.kind } } } } })
    `)
    await host.tick()
    expect(await host.invokeAction("day", "pick", {})).toEqual([
      { station: "workers", stationTitle: "Workers", action: "archive", operation: "actions.workers.archive", description: "Archive a worker.", access: "station", delegable: true, runsOn: "here" },
    ])
    expect(host.actionTools({ kind: "agent", stationId: "workers" }).find((tool) => tool.name === "actions.workers.archive")?.grantFor).toBe("session")
    expect(host.actionTools({ kind: "agent", stationId: "day" }).find((tool) => tool.name === "actions.workers.archive")?.grantFor).toBe("user")
    const own = await sessions.userVerbs().spawnInto("workers", { displayName: "Worker", launch: { executable: "sh" } })
    const foreign = await sessions.userVerbs().spawnInto("day", { displayName: "Assistant", launch: { executable: "sh" } })
    const tokenOf = (stationId: string, id: string) => writer.current().stations.find((station) => station.id === stationId)!.sessions.find((session) => session.id === id)!.token
    expect(await host.invokeAction("workers", "archive", {}, tokenOf("workers", own.id))).toEqual({ caller: "agent" })
    await expect(host.invokeAction("workers", "archive", {}, tokenOf("day", foreign.id))).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").mintGrant!({ sessionId: foreign.id, for: "session", resources: ["@action"], operations: ["actions.workers.archive"], epoch: "session" })
    await expect(host.invokeAction("workers", "archive", {}, tokenOf("day", foreign.id))).rejects.toThrow("no current grant")
    await sessions.verbsFor("day").mintGrant!({ sessionId: foreign.id, for: "user", resources: ["@action"], operations: ["actions.workers.archive"], epoch: "user" })
    expect(await host.invokeAction("workers", "archive", {}, tokenOf("day", foreign.id))).toEqual({ caller: "agent" })
    expect(await host.invokeAction("workers", "archive", {})).toEqual({ caller: "user" })
  })

  test("the issuing station reviews every call under its reviewed grant before the action runs", async () => {
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    await writeStationDirectory(stationsRoot, "day", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "day", title: "Day", machine: local({ terminal }),
        grantReview: { async review(tend, { grant, call }) {
          const read = (id) => tend.sessions.transcript({ id }).then(() => "read", (error) => error.message)
          const caller = await read(call.sessionId)
          if (caller !== 'The session "' + call.sessionId + '" is not a conversation.') throw new Error("the caller's transcript was refused: " + caller)
          const target = await read(grant.resources[0])
          if (!target.includes("a station reads only its own sessions")) throw new Error("the target's transcript crossed stations: " + target)
          return call.input.answer === "merge it" ? { allow: false, reason: "Merging is the person's call." } : { allow: true }
        } },
      })
    `)
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }), actions: { answer: {
        description: "Answer for one worker.", input: { workerId: "string", answer: "string" }, access: "user", delegable: true, grantResource: "workerId",
        run(_tend, input) { return { answered: input.answer } },
      } } })
    `)
    await host.tick()
    const double = await sessions.userVerbs().spawnInto("day", { displayName: "Double", launch: { executable: "sh" } })
    const worker = await sessions.userVerbs().spawnInto("workers", { displayName: "Worker", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "day")!.sessions.find((session) => session.id === double.id)!.token
    const toolsBefore = host.actionTools({ kind: "agent", stationId: "day" })
    await sessions.verbsFor("day").mintGrant!({ sessionId: double.id, for: "user", resources: [worker.id],
      operations: ["actions.workers.answer"], epoch: "afk-one", review: "issuer" })
    expect(host.actionTools({ kind: "agent", stationId: "day" })).toEqual(toolsBefore)
    expect(await host.invokeAction("workers", "answer", { workerId: worker.id, answer: "yes, run the tests" }, token)).toEqual({ answered: "yes, run the tests" })
    await expect(host.invokeAction("workers", "answer", { workerId: worker.id, answer: "merge it" }, token))
      .rejects.toThrow("CALL_REFUSED\nOperation: actions.workers.answer\nReason: Merging is the person's call.")
    expect(await grantJournal!.list()).toMatchObject([
      { operation: "actions.workers.answer", outcome: "succeeded", review: { verdict: "allowed" } },
      { operation: "actions.workers.answer", outcome: "refused", review: { verdict: "refused", reason: "Merging is the person's call." } },
    ])
  })

  test("a call cancelled while its admission waits on a busy review leaves at once with the stop's reason, never runs, and the next call is served", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld({ grants: true })
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      const ran: string[] = []
      let releaseFirst = () => {}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        grantReview: { async review(tend, { call }) {
          if (call.input.answer === "first") {
            await tend.draw({ reviewing: "first" })
            await new Promise<void>((resolve) => { releaseFirst = resolve })
          } else releaseFirst()
          return { allow: true }
        } },
        actions: {
          verdict: { description: "Answer one check.", input: { answer: "string" },
            run(_tend, input) { ran.push(input.answer); return { answered: input.answer } } },
          ran: { description: "Name the answers that ran.", input: {}, access: "user", run() { return { ran } } },
        } })
    `)
    await host.tick()
    const session = await sessions.userVerbs().spawnInto("workers", { displayName: "Reviewer", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "workers")!.sessions.find((entry) => entry.id === session.id)!.token
    await sessions.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "session", resources: ["@action"],
      operations: ["actions.workers.verdict"], epoch: "reviewed", review: "issuer" })
    const stop = new AbortController()
    const reason = new Error("the daemon is stopping")
    const first = host.invokeAction("workers", "verdict", { answer: "first" }, token, undefined, undefined, stop.signal).then(() => "ran", (error: unknown) => error)
    await eventually(() => { expect(stationsOf(writer).find((station) => station.id === "workers")?.draw).toEqual({ reviewing: "first" }) })
    stop.abort(reason)
    const second = host.invokeAction("workers", "verdict", { answer: "second" }, token).then(() => "second answered")

    expect(await Promise.race([first, second])).toBe(reason)
    expect(await second).toBe("second answered")
    expect(await host.invokeAction("workers", "ran", {})).toEqual({ ran: ["second"] })
  })

  test("a call cancelled while its action is busy leaves at once with the stop's reason, and the action hears the stop", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        actions: {
          busy: { description: "Wait until stopped.", input: {}, async run(tend, _input, ctx) {
            await tend.draw({ busy: true })
            if (!ctx.signal.aborted) await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve(), { once: true }))
            await tend.draw({ heard: String(ctx.signal.reason?.message) })
            return {}
          } },
        } })
    `)
    await host.tick()
    const stop = new AbortController()
    const reason = new Error("the call was cancelled")
    const busy = host.invokeAction("workers", "busy", {}, undefined, undefined, undefined, stop.signal).then(() => "ran", (error: unknown) => error)
    await eventually(() => { expect(stationsOf(writer).find((station) => station.id === "workers")?.draw).toEqual({ busy: true }) })
    stop.abort(reason)
    expect(await busy).toBe(reason)
    await eventually(() => { expect(stationsOf(writer).find((station) => station.id === "workers")?.draw).toEqual({ heard: "the call was cancelled" }) })
  })

  test("a reviewed grant whose issuer declares no review refuses every call", async () => {
    const { stationsRoot, writer, host, sessions, grantJournal } = await openWorld({ grants: true })
    await writeStationDirectory(stationsRoot, "workers", `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal }),
        actions: { tidy: { description: "Tidy.", input: {}, run() { return { tidied: true } } } } })
    `)
    await host.tick()
    const session = await sessions.userVerbs().spawnInto("workers", { displayName: "Agent", launch: { executable: "sh" } })
    const token = writer.current().stations.find((station) => station.id === "workers")!.sessions.find((entry) => entry.id === session.id)!.token
    await sessions.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "session", resources: ["@action"],
      operations: ["actions.workers.tidy"], epoch: "reviewed", review: "issuer" })
    await expect(host.invokeAction("workers", "tidy", {}, token)).rejects.toThrow('CALL_REVIEW_UNAVAILABLE\nOperation: actions.workers.tidy\nDiagnostics: The station "workers" declares no grantReview.')
    expect(await grantJournal!.list()).toMatchObject([{ outcome: "refused", review: { verdict: "failed" } }])
  })

  test("a hosted action advertises and receives nested prototype fields as inert own data", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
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
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "workers",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    const { stationsRoot, writer, host, sessions } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "source",
      stationSource("source", "Source", "s"),
    )
    await writeStationDirectory(
      stationsRoot,
      "greeting",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-9"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
      const greeting = stationsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.sessions.length).toBe(1)
      expect(greeting.draw).toEqual({ greeted: "Welcome" })
    })

    const bad = await sessions
      .verbsFor("source")
      .spawn({ displayName: "bad apple", launch: { executable: "sh" } })
    await sessions.verbsFor("source").move(bad.id, "greeting")
    await eventually(() => {
      const greeting = stationsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.conditions).toEqual([
        { kind: "arrival-failing", detail: "this one is refused at the door" },
      ])
    })
  })

  test.each(["replacement", "restart"] as const)("a %s retires the previous activation's arrival failure", async (mode) => {
    const { stationsRoot, stateDirectory, writer, host, sessions } = await openWorld()
    const source = (title: string, failure: string) => stationSource("greeting", title, "same loop").replace("  loop: {", `
      arrival: {
        async run(tend, session) {
          if (session.displayName === "bad") throw new Error(${JSON.stringify(failure)})
          await tend.draw({ greeted: session.id })
        },
      },
      loop: {`)
    const directory = await writeStationDirectory(stationsRoot, "greeting", source("Old greeting", "old arrival failure"))
    await host.tick()
    const bad = { id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "bad", alive: true }
    await host.runArrival("greeting", bad)
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "arrival-failing", detail: "old arrival failure" }])

    let active = host
    if (mode === "replacement") {
      await writeFile(join(directory, "tend.station.ts"), source("New greeting", "current arrival failure"))
      await host.tick()
      await quietly(host, STATION_QUIET_WINDOW_MS)
      expect(stationsOf(writer)[0].title).toBe("New greeting")
    } else {
      await host.stop()
      active = startHosting({ stationsRoot, stateDirectory, writer, sessions })
      sessions.wireHosting(active)
      running.find(item => item.host === host)!.host = active
      await active.tick()
    }
    expect(stationsOf(writer)[0].conditions).toEqual([])
    await active.runArrival("greeting", bad)
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "arrival-failing", detail: mode === "replacement" ? "current arrival failure" : "old arrival failure" }])
    await active.runArrival("greeting", { ...bad, displayName: "good" })
    expect(stationsOf(writer)[0].conditions).toEqual([])
  })

  test("the station holding a session hears the person's prompt to it with its words; another station does not", async () => {
    const { stationsRoot, writer, host, sessions } = await openWorld()
    const hearing = (id: string) => stationSource(id, id, "quiet").replace("  loop: {", `
      prompted: { async run(tend, { session, words }) { await tend.draw({ heard: [session.displayName, words] }) } },
      loop: {`)
    await writeStationDirectory(stationsRoot, "holder", hearing("holder"))
    await writeStationDirectory(stationsRoot, "bystander", hearing("bystander"))
    await host.tick()
    const spawn = await sessions.verbsFor("holder").spawn({ displayName: "Draft", launch: { executable: "sh" } })
    sessions.personPrompted(spawn.id, "Fix the flaky test")
    await eventually(() => expect(stationsOf(writer).find((station) => station.id === "holder")?.draw).toEqual({ heard: ["Draft", "Fix the flaky test"] }))
    expect(stationsOf(writer).find((station) => station.id === "bystander")?.draw).toBeNull()
  })

  test("a reload lets a heard prompt still running finish before it retires the activation that heard it", async () => {
    const { stationsRoot, host, sessions } = await openWorld()
    const gateKey = `tend-prompted-drain-${crypto.randomUUID()}`
    const heard: boolean[] = []
    let noteEntered!: () => void
    const entered = new Promise<void>((resolve) => { noteEntered = resolve })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    Reflect.set(globalThis, Symbol.for(gateKey), async (signal: AbortSignal) => {
      noteEntered()
      await gate
      heard.push(signal.aborted)
    })
    try {
      const holding = (version: string) => stationSource("holder", "Holder", version).replace("  loop: {", `
        prompted: { async run(tend, event, ctx) { await (globalThis as any)[Symbol.for(${JSON.stringify(gateKey)})](ctx.signal) } },
        loop: {`)
      const directory = await writeStationDirectory(stationsRoot, "holder", holding("one"))
      await host.tick()
      const spawn = await sessions.verbsFor("holder").spawn({ displayName: "Draft", launch: { executable: "sh" } })
      sessions.personPrompted(spawn.id, "Fix the flaky test")
      await entered
      await writeFile(join(directory, "tend.station.ts"), holding("two"))
      await host.tick()
      await host.reload("holder", await wholeOf(directory))
      release()
      await eventually(() => expect(heard).toEqual([false]))
    } finally {
      Reflect.deleteProperty(globalThis, Symbol.for(gateKey))
      release()
    }
  })

  test("a view-only reload retains the current activation's arrival failure", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const directory = await writeStationDirectory(stationsRoot, "greeting", stationSource("greeting", "Greeting", "same loop").replace("  loop: {", `
      arrival: { async run() { throw new Error("current arrival failure") } },
      loop: {`))
    await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>first view</p> }")
    await host.tick()
    const originalView = stationsOf(writer)[0].view
    await host.runArrival("greeting", { id: "sess-1", displayName: "Hello", alive: true })
    await writeFile(join(directory, "tend.view.tsx"), "export default function View() { return <p>new view</p> }")
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)
    expect(stationsOf(writer)[0].view).not.toEqual(originalView)
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "arrival-failing", detail: "current arrival failure" }])
  })

  test("an arrival finishing after replacement cannot narrate on the new activation", async () => {
    const { stationsRoot, writer, host } = await openWorld()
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
    const directory = await writeStationDirectory(
      stationsRoot,
      "greeting",
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
        join(directory, "tend.station.ts"),
        stationSource("greeting", "New greeting", "new"),
      )
      await host.tick()
      await host.reload("greeting")
      release()
      await pending

      expect(stationsOf(writer)[0].title).toBe("New greeting")
      expect(
        stationsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "arrival-failing",
        ),
      ).toBe(false)
    } finally {
      Reflect.deleteProperty(globalThis, gateSymbol)
    }
  })

  test("a duplicate standoff over a dormant record keeps its sessions (§11)", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: [
        {
          id: "shared",
          title: "The Real Title",
          updatedRevision: 0,
          draw: { standing: true },
          view: {
            href: "/v1/views/shared/stale",
            fingerprint: "stale",
          },
          conditions: [],
          sessions: [
            {
              id: "sess-1",
              callsign: "called-sess-1",
              identityRevision: 0,
              displayName: "Survivor",
              alive: true,
              machine: "local",
              terminal: "fake",
              terminalSessionId: "t-1",
              token: "tok",
              launch: { executable: "sh" },
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
            },
          ],
        },
      ],
    }))
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      stationSource("shared", "Alpha", "a"),
    )
    await writeStationDirectory(
      stationsRoot,
      "beta",
      stationSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [station] = stationsOf(writer)
    expect(station.id).toBe("shared")
    expect(station.title).toBe("The Real Title")
    expect(station.draw).toEqual({ standing: true })
    expect(station.sessions.length).toBe(1)
    expect(station.conditions[0].kind).toBe("duplicate-id")
    expect(station.view).toBeNull()
  })

  test("the board order is the sorted discovery order", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "zulu",
      stationSource("zulu-station", "Z", "z"),
    )
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      stationSource("alpha-station", "A", "a"),
    )
    await host.tick()
    expect(stationsOf(writer).map((entry) => entry.id)).toEqual([
      "alpha-station",
      "zulu-station",
    ])
  })

  test("a station's board survives reconciliation unchanged, as a session's does", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "workers", staticStationSource("workers", "Workers"))
    await host.tick()
    await createSessionBoards({ writer, now: () => new Date(), mintId: () => "bc-test", capturePages: async () => new Map() }).patch(
      { station: "workers", board: "plan", create: true, ops: [{ op: "add", shape: boardRect("parser") }] },
      { kind: "user" },
    )
    const drawn = boardsOf(writer, "workers")
    expect(drawn?.plan?.shapes).toEqual([boardRect("parser")])
    const revision = writer.current().revision

    await host.tick()

    expect(boardsOf(writer, "workers")).toEqual(drawn)
    expect(writer.current().revision).toBe(revision)
  })

  test("a station's board survives a daemon restart from the state document", async () => {
    const world = await openWorld()
    await writeStationDirectory(world.stationsRoot, "workers", staticStationSource("workers", "Workers"))
    await world.host.tick()
    await createSessionBoards({ writer: world.writer, now: () => new Date(), mintId: () => "bc-test", capturePages: async () => new Map() }).patch(
      { station: "workers", board: "plan", create: true, ops: [{ op: "add", shape: boardRect("parser") }] },
      { kind: "user" },
    )
    const drawn = boardsOf(world.writer, "workers")
    expect(drawn?.plan?.shapes).toEqual([boardRect("parser")])
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld({
      stationsRoot: world.stationsRoot,
      stateDirectory: world.stateDirectory,
    })
    await restarted.host.tick()

    expect(boardsOf(restarted.writer, "workers")).toEqual(drawn)
  })

  test("the board hears what each definition declares, and a released pin hands the station back", async () => {
    const root = await temporary.create("tend-machine-pin-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const declarations: Array<ReadonlyMap<string, string>> = []
    const released: string[] = []
    let pinnedRemotely = true
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      machinePins: {
        declareMachines: (machines) => declarations.push(new Map(machines)),
      },
      remoteStations: {
        ready: async () => {},
        ownershipForSource: (directoryName) =>
          pinnedRemotely && directoryName === "roamer-home"
            ? { stationId: "roamer" }
            : undefined,
        machineForStation: () => undefined, ownershipClaims: () =>
          pinnedRemotely
            ? [{ stationId: "roamer", sourceName: "roamer-home", host: "dev-box" }]
            : [],
        syncStation: async () => {},
        releaseStation: async (stationId) => {
          released.push(stationId)
          pinnedRemotely = false
        },
        removeStation: async () => false,
        setReloadFailure: () => {},
        setCarryCondition: () => {}, setCollision: () => {},
        reconcileSources: async () => {},
      },
    })
    running.push({ host, writer })
    const roamer = (machine: string) => `
      import { defineStation, local, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "roamer",
        title: "Roamer",
        machine: ${machine},
      })
      `
    const directory = await writeStationDirectory(
      stationsRoot,
      "roamer-home",
      roamer(`ssh({ host: "dev-brian", terminal })`),
    )

    await host.tick()
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "dev-brian"]]))
    expect(stationsOf(writer)).toEqual([])

    await writeFile(
      join(directory, "tend.station.ts"),
      roamer(`local({ terminal })`),
    )
    await host.tick()
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "local"]]))
    expect(stationsOf(writer)).toEqual([])

    await host.releaseMachinePin("roamer")
    expect(released).toEqual(["roamer"])
    expect(stationsOf(writer).map(({ id }) => id)).toEqual(["roamer"])
    expect(declarations.at(-1)).toEqual(new Map([["roamer", "local"]]))
  })

  test("a station no pin holds is refused a release rather than quietly reconciled", async () => {
    const root = await temporary.create("tend-machine-pin-absent-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    await mkdir(stationsRoot, { recursive: true })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const host = startHosting({
      stationsRoot,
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
    `${staticStationSource(id, title)}\n// ${marker}\n`

  test("a native station hosts from the second root and lists as a native", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "shells",
      staticStationSource("shells", "Shells"),
    )
    await world.host.tick()

    expect(stationsOf(world.writer).map(({ id, title }) => [id, title])).toEqual([
      ["shells", "Shells"],
    ])
    expect(world.host.stations()).toEqual([
      { name: "shells", origin: "native", stationId: "shells", title: "Shells" },
    ])
  })

  test("a fresh install's Workers, bundled with its shipped settings, reaches its first draw with no frame failure (LD-09)", async () => {
    const world = await openWorld({ native: true })
    const resource = join(world.stateDirectory, "..", "resource")
    await writeStationSourceBundle(join(import.meta.dir, "../../../.."), resource)
    await cp(join(resource, "native", "workers"), join(world.nativeStationsRoot, "workers"), { recursive: true })
    privateStateHome(join(world.stateDirectory, "..", "xdg-state"))
    await world.host.tick()
    const workers = () => stationsOf(world.writer).find((station) => station.id === "workers")
    await eventually(() => {
      const record = workers()
      expect(record?.draw !== null || record?.conditions.some((condition) => condition.kind === "loop-failing")).toBe(true)
    })
    expect(workers()?.conditions).toEqual([])
    expect(workers()?.draw).toMatchObject({ workers: [], repositories: [], machine: "local" })
    expect(workers()?.draw).not.toHaveProperty("login")
  }, 30_000)

  test("the same name in both roots hosts the user's directory, not the native", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "shells",
      staticStationSource("shells", "Native Shells"),
    )
    await writeStationDirectory(
      world.stationsRoot,
      "shells",
      staticStationSource("shells", "My Shells"),
    )
    await world.host.tick()

    expect(stationsOf(world.writer).find((station) => station.id === "shells")?.title).toBe(
      "My Shells",
    )
    expect(world.host.stations()).toEqual([
      { name: "shells", origin: "written", stationId: "shells", title: "My Shells" },
    ])
  })

  test("a native with no overlay hosts from the composed directory and inspectSource reads it", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "shells",
      nativeSource("shells", "Shells", "native-source-marker"),
    )
    await world.host.tick()

    const composed = join(world.stateDirectory, "stations", "shells")
    expect(
      await readFile(join(composed, "tend.station.ts"), "utf8"),
    ).toContain("native-source-marker")

    const inspection = await world.host.inspectSource({ stationId: "shells" })
    expect(inspection.status).toBe("ready")
    if (inspection.status !== "ready") throw new Error("expected a ready native source")
    const entry = inspection.source.files.find((file) => file.path === "tend.station.ts")
    expect(Buffer.from(entry!.contents, "base64").toString()).toContain("native-source-marker")
  })

  test("a change in the shipped tree recomposes and stands a pending version", async () => {
    const world = await openWorld({ native: true })
    const directory = await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      nativeSource("alpha", "Alpha", "shipped-one"),
    )
    await world.host.tick()

    await writeFile(
      join(directory, "tend.station.ts"),
      nativeSource("alpha", "Alpha", "shipped-two"),
    )
    await world.host.tick()

    const composed = join(world.stateDirectory, "stations", "alpha", "tend.station.ts")
    expect(await readFile(composed, "utf8")).toContain("shipped-two")
  })

  test("replacing a native is refused with the daemon's sentence", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "shells",
      staticStationSource("shells", "Shells"),
    )
    await world.host.tick()

    const filesystem = openStationSourceFilesystem()
    const parent = filesystem.openRoot(realpathSync(world.stationsRoot))
    const expectedParentIdentity = filesystem.identity(parent)
    parent.close()
    try {
      expect(
        await world.host.preflightReplacement({
          directoryName: "shells",
          expectedStationId: "shells",
          expectedSourceDigest: "f".repeat(64),
          expectedParentIdentity,
          filesystem,
        }),
      ).toEqual({ status: "rejected", reason: "native" })
      await expect(
        world.host.installPreparedReplacement(
          { directoryName: "shells" } as unknown as Parameters<
            StationHost["installPreparedReplacement"]
          >[0],
        ),
      ).rejects.toThrow("A shipped station cannot be replaced; customize it first.")
    } finally {
      filesystem.close()
    }
  })

  test("customize copies a shipped station into the user's root and the station is then written", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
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
      join(world.stationsRoot, "alpha", "tend.station.ts"),
      "utf8",
    )
    const shipped = await readFile(
      join(world.nativeStationsRoot, "alpha", "tend.station.ts"),
      "utf8",
    )
    expect(copied).toBe(shipped)

    await writeStationDirectory(
      world.stationsRoot,
      "alpha",
      nativeSource("alpha", "Alpha", "written-marker"),
    )
    await world.host.tick()

    expect(world.host.stations()).toEqual([
      { name: "alpha", origin: "written", stationId: "alpha", title: "Alpha" },
    ])
    const inspection = await world.host.inspectSource({ stationId: "alpha" })
    expect(inspection.status).toBe("ready")
    if (inspection.status !== "ready") throw new Error("expected a ready written source")
    const entry = inspection.source.files.find((file) => file.path === "tend.station.ts")
    expect(Buffer.from(entry!.contents, "base64").toString()).toContain("written-marker")
  })

  test("customize refuses a written station and a destination already holding an entry", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha"),
    )
    await writeStationDirectory(
      world.stationsRoot,
      "mine",
      staticStationSource("mine", "Mine"),
    )
    await world.host.tick()

    await expect(world.host.customizeStation("mine")).rejects.toThrow(
      'The station "mine" is not a shipped station.',
    )
    await writeStationDirectory(
      world.stationsRoot,
      "alpha",
      staticStationSource("alpha", "Alpha"),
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
export default defineStation({ starterBoard: "blank", childRoles: [],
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
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "day", credentialSource("day", '["LINEAR_API_KEY"]'))
    await host.tick()

    await expect(host.invokeAction("day", "read", { name: "LINEAR_API_KEY" })).rejects.toThrow(
      'The credential "LINEAR_API_KEY" is not entered; enter it in Settings › Credentials.',
    )
    await host.enterCredential({ name: "LINEAR_API_KEY", value: "lin_api_entered" })

    expect(await host.invokeAction("day", "read", { name: "LINEAR_API_KEY" })).toEqual({ value: "lin_api_entered" })
  })

  test("the writable station writes back into its host's 0600 store; a read-only one is refused", async () => {
    const { stationsRoot, stateDirectory, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "day",
      credentialSource("day", '[{ name: "GOOGLE_REFRESH_TOKEN", writable: true }]'),
    )
    await writeStationDirectory(stationsRoot, "backlog", credentialSource("backlog", '["GOOGLE_REFRESH_TOKEN"]'))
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
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "day",
      credentialSource("day", '["LINEAR_API_KEY", { name: "GOOGLE_REFRESH_TOKEN", writable: true }]'),
    )
    await writeStationDirectory(stationsRoot, "backlog", credentialSource("backlog", '["LINEAR_API_KEY"]'))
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
import { defineStation, local, setting, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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
  const writeSettings = (stationsRoot: string, name: string, values: object) =>
    writeFile(join(stationsRoot, name, "settings.json"), JSON.stringify(values))
  const agentSettingsSource = (executable: string) => `
import { defineStation, local, setting, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "alpha",
  title: "Alpha",
  machine: local({ terminal, agent: pi({ executable: ${JSON.stringify(executable)} }) }),
  settings: { login: setting.text({ title: "Login", default: "me" }) },
})
`

  test("a missing required setting refuses evaluation and stands as needs setup, wearing settings-refused rather than a build failure", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await host.tick()

    const refusal =
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    expect(stationsOf(writer)[0].id).toBe("dir:alpha")
    expect(stationsOf(writer)[0].conditions).toEqual([{
      kind: "settings-refused",
      detail: refusal,
    }])
    expect(host.stations()).toEqual([
      {
        name: "alpha",
        origin: "written",
        needsSetup: refusal,
        settings: {
          schema: { login: { kind: "text", title: "Login" } },
          values: {},
          file: join(stationsRoot, "alpha", "settings.json"),
        },
      },
    ])
    await host.configureStation("alpha", { login: "you" })
    await host.tick()
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
    expect(host.stations()[0]!.settings?.values).toEqual({ login: "you" })
  })

  test("a station whose own code throws words that read like a settings refusal is a code failure: it wears reload-failing and does not stand as needs setup", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    const thrown = 'The setting "login" of "alpha" was read before the code set it.'
    const source = settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })')
      .replace("machine: local({ terminal }),", `machine: local({ terminal }),\n  machineOf: () => { throw new Error(${JSON.stringify(thrown)}) },`)
    await writeStationDirectory(stationsRoot, "alpha", source)
    await host.tick()

    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "reload-failing", detail: thrown }])
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
  })

  const topLevelSettingsSource = (settings: string, check: string) =>
    settingsSource("alpha", "Alpha", settings)
      .replace('import { defineStation, local, setting, type Terminal } from "tend"', `import { defineStation, local, setting, settingsOf, SettingsRefusal, type Terminal } from "tend"\nimport values from "tend/settings"\nconst SETTINGS = { ${settings} }`)
      .replace("export default defineStation({ starterBoard: \"blank\", childRoles: [],", `const admitted = settingsOf(SETTINGS, values, "alpha")\n${check}\nexport default defineStation({ starterBoard: \"blank\", childRoles: [],`)
  const checkedSettingsSource = (refusal: string) =>
    topLevelSettingsSource('cap: setting.text({ title: "Cap", default: "5" })', `const cap = Number(admitted.cap)\nif (!Number.isSafeInteger(cap) || cap < 1 || cap > 9) throw ${refusal}`)

  test("a station whose own settings check throws SettingsRefusal from tend wears settings-refused and stands as needs setup, so Configure fixes it", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", checkedSettingsSource('new SettingsRefusal(`Alpha\'s cap is a whole number from 1 to 9 — got ${JSON.stringify(cap)}.`, SETTINGS)'))
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])

    await host.configureStation("alpha", { cap: "0" })
    await host.tick()
    const refusal = "Alpha's cap is a whole number from 1 to 9 — got 0."
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: refusal }])
    expect(frameTraitOf("settings-refused")?.recovery).toBe("configure")
    expect(host.stations()[0]!.needsSetup).toBe(refusal)
    expect(host.stations()[0]!.settings?.schema).toEqual({ cap: { kind: "text", title: "Cap", default: "5" } })

    await host.configureStation("alpha", { cap: "3" })
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
  })

  test("a station whose own settings check throws a plain Error wears reload-failing, not settings-refused", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", checkedSettingsSource('new Error(`Alpha\'s cap is a whole number from 1 to 9 — got ${JSON.stringify(cap)}.`)'))
    await writeSettings(stationsRoot, "alpha", { cap: "0" })
    await host.tick()

    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "reload-failing", detail: "The station's top level failed: Alpha's cap is a whole number from 1 to 9 — got 0." }])
    expect(frameTraitOf("reload-failing")?.recovery).not.toBe("configure")
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
  })

  test("a station whose own settings check refuses on its very first load still offers its settings to Configure", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", checkedSettingsSource('new SettingsRefusal(`Alpha\'s cap is a whole number from 1 to 9 — got ${JSON.stringify(cap)}.`, SETTINGS)'))
    await writeSettings(stationsRoot, "alpha", { cap: "0" })
    await host.tick()

    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: "Alpha's cap is a whole number from 1 to 9 — got 0." }])
    expect(host.stations()[0]!.settings?.schema).toEqual({ cap: { kind: "text", title: "Cap", default: "5" } })

    await host.configureStation("alpha", { cap: "3" })
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    expect(host.stations()[0]!.settings?.values).toEqual({ cap: "3" })
  })

  test("a station whose top level reads a required setting that is not set offers its settings to Configure on its very first load", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", topLevelSettingsSource('login: setting.text({ title: "Login" })', "void admitted"))
    await host.tick()

    const refusal = 'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: refusal }])
    expect(host.stations()[0]!.needsSetup).toBe(refusal)
    expect(host.stations()[0]!.settings?.schema).toEqual({ login: { kind: "text", title: "Login" } })

    await host.configureStation("alpha", { login: "me" })
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
    expect(host.stations()[0]!.needsSetup).toBeUndefined()
  })

  test("a settings file that is not JSON on a station's very first load, read at its top level, is refused in those words and still offers its settings to Configure", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", topLevelSettingsSource('login: setting.text({ title: "Login" })', "void admitted"))
    await writeFile(join(stationsRoot, "alpha", "settings.json"), "{ login")
    await host.tick()

    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: expect.stringContaining('The settings file of "alpha" is not valid JSON') }])
    expect(host.stations()[0]!.settings?.schema).toEqual({ login: { kind: "text", title: "Login" } })

    await host.configureStation("alpha", { login: "me" })
    await host.tick()
    expect(stationsOf(writer)[0].conditions).toEqual([])
  })

  test("a settings file that is not JSON is a settings refusal, and stands as needs setup", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'))
    await writeFile(join(stationsRoot, "alpha", "settings.json"), "{ login")
    await host.tick()

    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: expect.stringContaining('The settings file of "alpha" is not valid JSON') }])
    expect(host.stations()[0]!.needsSetup).toContain('The settings file of "alpha" is not valid JSON')
    expect(host.stations()[0]!.settings?.schema).toEqual({ login: { kind: "text", title: "Login" } })
  })

  test("the file's values reach the handle as tend.settings", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeSettings(stationsRoot, "alpha", { login: "me" })
    await host.tick()

    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })
    const [row] = host.stations()
    expect(row?.settings?.values).toEqual({ login: "me" })
    expect(row?.settings?.file).toBe(join(stationsRoot, "alpha", "settings.json"))
    expect(row?.needsSetup).toBeUndefined()
  })

  test("a normal reload publishes the replacement settings schema immediately", async () => {
    const { stationsRoot, host, writer } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeSettings(stationsRoot, "alpha", { login: "me" })
    await host.tick()
    expect(host.stations()[0]?.settings?.schema).toEqual({
      login: { kind: "text", title: "Login" },
    })

    await writeStationDirectory(
      stationsRoot,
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
    expect(stationsOf(writer)[0].conditions).toEqual([{ kind: "settings-refused", detail: expect.stringContaining('The setting "token"') }])
  })

  test("machineOf chooses the ssh machine the settings name", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      `
      import { defineStation, local, ssh, setting, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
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
    await writeSettings(stationsRoot, "alpha", { machine: "devbox" })
    await host.tick()

    expect(stationsOf(writer)[0].conditions[0]?.detail).toContain("declares an ssh machine")
  })

  test("configureStation writes the file and a reload runs it", async () => {
    const { stationsRoot, writer, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await host.tick()
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })

    await host.configureStation("alpha", { login: "you" })
    await expect(
      readFile(join(stationsRoot, "alpha", "settings.json"), "utf8"),
    ).resolves.toBe('{\n  "login": "you"\n}\n')

    await host.reload("alpha")
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("a settings-only reload runs the new tend/settings import and pins it across restart", async () => {
    const { stationsRoot, stateDirectory, writer, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", `
      import { defineStation, local, setting, type Terminal } from "tend"
      import values from "tend/settings"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "alpha", title: "Alpha", machine: local({ terminal }),
        settings: { login: setting.text({ title: "Login", default: "me" }) },
        actions: { read: { description: "Read the imported value", input: {},
          run() { return { login: values.login } } } },
      })
    `)
    await writeSettings(stationsRoot, "alpha", { login: "old" })
    await host.tick()
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "old" })

    await host.configureStation("alpha", { login: "new" })
    await host.reload("alpha")
    expect(await host.invokeAction("alpha", "read", {})).toEqual({ login: "new" })

    await closeWorld(host, writer)
    const restarted = await restartWorld({ stationsRoot, stateDirectory })
    await restarted.host.tick()
    expect(await restarted.host.invokeAction("alpha", "read", {})).toEqual({ login: "new" })
  })

  test("a settings-only machine change hands the built controller to the new host", async () => {
    const shipped: Array<{ host: string; source: string }> = []
    const world = await openWorld({ remoteStations: {
      ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
      syncStation: async (input, beforeSync) => {
        await beforeSync?.()
        shipped.push({ host: input.host, source: input.directory })
      },
      releaseStation: async () => {}, removeStation: async () => true,
      setReloadFailure: () => {}, setCarryCondition: () => {}, setCollision: () => {}, reconcileSources: async () => {},
    } })
    await writeStationDirectory(world.stationsRoot, "alpha", `
      import { defineStation, local, ssh, setting, type Terminal } from "tend"
      import values from "tend/settings"
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "alpha", title: "Alpha",
        machine: values.machine === "local" ? local({ terminal }) : ssh({ host: values.machine, terminal }),
        settings: { machine: setting.machine({ title: "Where" }) },
      })
    `)
    await writeSettings(world.stationsRoot, "alpha", { machine: "local" })
    await world.host.tick()
    expect(world.host.declaredFacts("alpha")?.machine).toBe("local")

    await world.host.configureStation("alpha", { machine: "devbox" })
    expect(shipped).toEqual([{ host: "devbox", source: join(world.stationsRoot, "alpha") }])
    expect(world.host.declaredFacts("alpha")).toBeUndefined()
  })

  test("an unknown setting refuses and nothing is written", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(
      stationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await host.tick()

    await expect(host.configureStation("alpha", { nope: "x" })).rejects.toThrow(
      'The setting "nope" is not one "alpha" declares.',
    )
    await expect(
      readFile(join(stationsRoot, "alpha", "settings.json"), "utf8"),
    ).rejects.toThrow()
    await expect(host.configureStation("ghost", {})).rejects.toThrow(
      'There is no station named "ghost".',
    )
  })

  test("configureStation on a shipped station writes the overlay and reload applies it", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await world.host.tick()
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "me" })

    await world.host.configureStation("alpha", { login: "you" })
    await expect(
      readFile(join(world.stationsRoot, "alpha", "settings.json"), "utf8"),
    ).resolves.toBe('{\n  "login": "you"\n}\n')

    await world.host.reload("alpha")
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("an overlay holding only settings.json does not shadow the native", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await mkdir(join(world.stationsRoot, "alpha"), { recursive: true })
    await writeSettings(world.stationsRoot, "alpha", { login: "you" })
    await world.host.tick()

    expect(world.host.stations()).toEqual([
      {
        name: "alpha",
        origin: "native",
        stationId: "alpha",
        title: "Alpha",
        settings: {
          schema: { login: { kind: "text", title: "Login", default: "me" } },
          values: { login: "you" },
          file: join(world.stationsRoot, "alpha", "settings.json"),
        },
      },
    ])
    expect(await world.host.invokeAction("alpha", "read", {})).toEqual({ login: "you" })
  })

  test("customize over a standing overlay keeps the person's settings and writes the station", async () => {
    const world = await openWorld({ native: true })
    await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login", default: "me" })'),
    )
    await mkdir(join(world.stationsRoot, "alpha"), { recursive: true })
    await writeSettings(world.stationsRoot, "alpha", { login: "you" })
    await world.host.tick()

    await world.host.customizeStation("alpha")

    expect(
      JSON.parse(await readFile(join(world.stationsRoot, "alpha", "settings.json"), "utf8")),
    ).toEqual({ login: "you" })
    await world.host.tick()
    expect(world.host.stations()).toEqual([
      {
        name: "alpha",
        origin: "written",
        stationId: "alpha",
        title: "Alpha",
        settings: {
          schema: { login: { kind: "text", title: "Login", default: "me" } },
          values: { login: "you" },
          file: join(world.stationsRoot, "alpha", "settings.json"),
        },
      },
    ])
  })

  test("health names each station's directory, the version it runs and the frames it wears", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "alpha", stationSource("alpha", "Alpha", "a"))
    await writeStationDirectory(stationsRoot, "typo", `import { nope } from "tend"\nexport default nope`)
    await host.tick()

    const first = host.health().find((station) => station.stationId === "alpha")!.activation!.fingerprint
    await writeStationDirectory(stationsRoot, "alpha", stationSource("alpha", "Alpha", "b"))
    await host.tick()
    const running = await host.reload("alpha")
    const health = host.health()
    expect(running.fingerprint).not.toBe(first)
    expect(health.find((station) => station.stationId === "alpha")).toEqual({
      stationId: "alpha", title: "Alpha", destinationName: "alpha", activation: { fingerprint: running.fingerprint }, conditions: [], stack: [],
    })
    expect(health.find((station) => station.stationId === "dir:typo")).toEqual({
      stationId: "dir:typo", title: "typo", destinationName: "typo", activation: null,
      conditions: [{ kind: "reload-failing", detail: expect.stringContaining("No matching export") }], stack: [],
    })
  })

  test("a shipped station with no settings needs setup", async () => {
    const world = await openWorld({ native: true })
    const shipped = await writeStationDirectory(
      world.nativeStationsRoot,
      "alpha",
      settingsSource("alpha", "Alpha", 'login: setting.text({ title: "Login" })'),
    )
    await writeFile(join(shipped, "README.md"), "# Alpha\n")
    await world.host.tick()
    expect(world.host.stations()[0]?.needsSetup).toBe(
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.',
    )
  })

  test("a directory that never evaluated lends no agent program, so no conversation is born under it; a running station keeps its own", async () => {
    const { stationsRoot, host } = await openWorld()
    await writeStationDirectory(stationsRoot, "typo", `import { nope } from "tend"\nexport default nope`)
    await writeStationDirectory(stationsRoot, "alpha", agentSettingsSource("station-pi"))
    await host.tick()

    const commandOf = (stationId: string) => {
      const program = host.agentProgram(stationId)
      return program?.command({ newId: testIds(0), stateDir: "/state", files: Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, `/state/${name}`])) })
    }
    expect(host.agentProgram("dir:typo")).toBeUndefined()
    expect(commandOf("alpha")?.executable).toBe("station-pi")
    expect(host.agentProgram("dir:ghost")).toBeUndefined()
    expect(host.agentProgram("ghost")).toBeUndefined()
  })
})

describe("session lifecycle dispatch (§6)", () => {
  const keeperSource = (log: string, mark: string) => `
import { defineStation, local, type Terminal } from "tend"
import { appendFile } from "node:fs/promises"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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
    const { stationsRoot, writer, host, sessions } = await openWorld()
    const log = join(await temporary.create("tend-keepers-"), "hooks")
    const directory = await writeStationDirectory(
      stationsRoot,
      "keepers",
      keeperSource(log, "v1"),
    )
    await host.tick()
    const { id } = await sessions.verbsFor("keepers").spawn({
      displayName: "Kept",
      subtitle: "Quiet identity",
      refs: [{ kind: "ticket", id: "TEN-1", target: { station: "backlog", desk: "TEN-1" } }],
      launch: { executable: "sh" },
    })

    await writeFile(
      join(directory, "tend.station.ts"),
      keeperSource(log, "v2"),
    )
    await host.tick()
    await host.reload("keepers", await wholeOf(directory))

    await sessions.userVerbs().archive(id)

    expect((await Bun.file(log).text()).trim()).toBe("v2:archive:1:Quiet identity:ticket/TEN-1:TEN-1")
  })

  test("an owner that declares no restore hook simply has nothing to run", async () => {
    const { stationsRoot, host, sessions } = await openWorld()
    const log = join(await temporary.create("tend-keepers-"), "hooks")
    await writeStationDirectory(stationsRoot, "keepers", keeperSource(log, "v1"))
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

  test("a session that moved away is still released by the station that made it", async () => {
    const { stationsRoot, host, sessions } = await openWorld()
    const log = join(await temporary.create("tend-keepers-"), "hooks")
    await writeStationDirectory(stationsRoot, "keepers", keeperSource(log, "v1"))
    await writeStationDirectory(
      stationsRoot,
      "parkers",
      `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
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

    expect((await Bun.file(log).text()).trim()).toBe("v1:archive:0:Quiet identity")
  })
})


describe("a checker hears the sessions it judges", () => {
  const fakeTerminal = `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
    alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`
  const checkerSource = (gated: string) => `
import { defineStation, local, type Terminal } from "tend"
${fakeTerminal}
const heard: string[][] = []
let tried = 0
export default defineStation({ starterBoard: "blank", childRoles: [], id: "safety", title: "Safety", machine: local({ terminal }),
  checker: { check: () => ({ allow: true, reason: "fine" }), gated: ${gated} } })
`
  const hearing = "async (tend, sessions) => { heard.push(sessions.map((session) => session.sessionId + \"@\" + session.station)); await tend.draw({ heard }) }"
  const openChecked = async (gated: readonly string[], logLine?: NonNullable<Parameters<typeof openWorld>[0]>["logLine"]) => {
    const world = await openWorld(logLine === undefined ? {} : { logLine })
    await writeStationDirectory(world.stationsRoot, "elsewhere", `
      import { defineStation, local, type Terminal } from "tend"
      ${fakeTerminal}
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "elsewhere", title: "Elsewhere", machine: local({ terminal }) })
    `)
    await world.host.tick()
    await world.writer.write((document) => ({ ...document, agents: { ...document.agents, permissions: { checker: "safety", gated: [...gated], warnAfter: 3, stopAfter: 5 } } }))
    const spawn = async (stationId: string) => (await world.sessions.verbsFor(stationId).spawn({ displayName: "Judged", launch: { executable: "sh" } })).id
    const drawn = () => stationsOf(world.writer).find((station) => station.id === "safety")?.draw
    return { ...world, spawn, drawn }
  }

  test("the checker hears every gated session when it starts, again when one starts or is archived, and never its own", async () => {
    const world = await openChecked(["tend"])
    const first = await world.spawn("elsewhere")
    await writeStationDirectory(world.stationsRoot, "safety", checkerSource(hearing))
    await world.host.tick()
    await eventually(() => { expect(world.drawn()).toEqual({ heard: [[`${first}@elsewhere`]] }) })
    await world.spawn("safety")
    const second = await world.spawn("elsewhere")
    await eventually(() => { expect((world.drawn() as { heard: string[][] }).heard.at(-1)).toEqual([`${first}@elsewhere`, `${second}@elsewhere`]) })
    await world.sessions.userVerbs().archive(first)
    await eventually(() => { expect((world.drawn() as { heard: string[][] }).heard.at(-1)).toEqual([`${second}@elsewhere`]) })
    expect((world.drawn() as { heard: string[][] }).heard).toEqual([[`${first}@elsewhere`], [`${first}@elsewhere`, `${second}@elsewhere`], [`${second}@elsewhere`]])
  })

  test("a session whose door the gate leaves open is never listed", async () => {
    const world = await openChecked(["claude-code"])
    await world.spawn("elsewhere")
    await writeStationDirectory(world.stationsRoot, "safety", checkerSource(hearing))
    await world.host.tick()
    await eventually(() => { expect(world.drawn()).toEqual({ heard: [[]] }) })
  })

  test("a gated closure that throws is reported and never fails the session start", async () => {
    const lines: Array<{ level: string; message: string }> = []
    const world = await openChecked(["tend"], (level, message) => { lines.push({ level, message }) })
    await writeStationDirectory(world.stationsRoot, "safety", checkerSource("async (tend) => { tried += 1; await tend.draw({ tried }); throw new Error(\"the reviewer could not start\") }"))
    await world.host.tick()
    await eventually(() => { expect(world.drawn()).toEqual({ tried: 1 }) })
    const started = await world.spawn("elsewhere")
    expect(world.writer.current().stations.flatMap((station) => station.sessions).some((session) => session.id === started)).toBe(true)
    await eventually(() => { expect(world.drawn()).toEqual({ tried: 2 }) })
    expect(lines).toContainEqual({ level: "error", message: '[tend] the station "safety" failed hearing gated sessions:' })
  })
})

describe("session-owned stations", () => {
  const fakeTerminalSource = `
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}`
  const ownerSource = (id: string) => `
import { defineStation, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: "Owner",
  machine: local({ terminal }),
  actions: {
    activate: {
      description: "Host a tree for one of my sessions.",
      input: { directory: "string", session: "string", stationId: "string", ownerStationId: { type: "string", optional: true } },
      run(tend, input) {
        return tend.stations.host({
          directory: input.directory,
          owner: { session: input.session, stationId: input.ownerStationId ?? ${JSON.stringify(id)} },
          expectedStationId: input.stationId,
        })
      },
    },
    release: {
      description: "Let a hosted tree go.",
      input: { stationId: "string" },
      async run(tend, input) {
        await tend.stations.release({ stationId: input.stationId })
        return {}
      },
    },
    sessions: {
      description: "Name the sessions this station reaches.",
      input: {},
      access: "user",
      run(_tend, _input, ctx) { return ctx.sessions.map((session) => [session.id, session.hostedIn ?? null]) },
    },
  },
})
`
  const nodeSource = (id: string, mark: string, extra = "") => `
import { defineStation, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineStation({ starterBoard: "blank", childRoles: [],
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
      description: "Read requests.", input: { stationId: { type: "string", optional: true } },
      run(tend, input: { stationId?: string }) { return tend.requests.list(input.stationId === undefined ? {} : { stationId: input.stationId }) },
    },
    nest: {
      description: "Try to activate.", input: {},
      async run(tend) {
        await tend.stations.host({ directory: "/nowhere", owner: { session: "s", stationId: ${JSON.stringify(id)} }, expectedStationId: "deeper" })
        return {}
      },
    },
  },
  ${extra}
})
`
  const loopSource = `loop: { every: "30s", async run(tend) { await tend.draw({ looped: true }) } },`

  const writeTree = async (id: string, mark: string, extra = "") => {
    const directory = await temporary.create("tend-owned-")
    await writeFile(join(directory, "tend.station.ts"), nodeSource(id, mark, extra))
    return directory
  }

  const openOwnerWorld = async (hosting: Pick<HostingOptions, "ownedStationsPerOwner" | "requestUpdate"> = {}) => {
    let declaredMachines: ReadonlyMap<string, string> = new Map()
    const world = await openWorld({ ...hosting, grants: true, machinePins: { declareMachines: (machines) => { declaredMachines = machines } } })
    await writeStationDirectory(world.stationsRoot, "owner", ownerSource("owner"))
    await world.host.tick()
    const { id: session } = await world.sessions.verbsFor("owner").spawn({ displayName: "Worker", launch: { executable: "sh" } })
    const activate = (directory: string, stationId: string, input: { session?: string; ownerStationId?: string } = {}) =>
      world.host.invokeAction("owner", "activate", { directory, session, stationId, ...input }) as Promise<{ stationId: string; fingerprint: string; revision: number }>
    const release = (stationId: string, owner = "owner") => world.host.invokeAction(owner, "release", { stationId })
    const stationOf = (id: string) => stationsOf(world.writer).find(station => station.id === id)
    const records = async () => JSON.parse(await readFile(join(world.stateDirectory, "owned-stations-v1.json"), "utf8")) as Array<{ stationId: string; owner: { session: string } }>
    return { ...world, session, activate, release, stationOf, records, declaredMachines: () => declaredMachines }
  }

  test("an owned tree runs its owner's machine and programs, not its own declaration, and succeeds no removed station", async () => {
    const world = await openOwnerWorld()
    await writeStationDirectory(world.stationsRoot, "teacher", `
import { defineStation, local, type Terminal } from "tend"
import { pi } from "tend/agents"
${fakeTerminalSource}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "teacher",
  title: "Teacher",
  succeeds: ["gone"],
  machine: local({ terminal, agent: { ...pi(), id: "taught", label: "Taught" } }),
  actions: {
    activate: {
      description: "Host a tree for one of my sessions.",
      input: { directory: "string", session: "string", stationId: "string" },
      run(tend, input) {
        return tend.stations.host({ directory: input.directory, owner: { session: input.session, stationId: "teacher" }, expectedStationId: input.stationId })
      },
    },
  },
})
`)
    await world.host.tick()
    const { id: session } = await world.sessions.verbsFor("teacher").spawn({ displayName: "Worker", launch: { executable: "sh" } })
    const nodeTree = async (id: string, terminalId: string) => {
      const directory = await temporary.create("tend-owned-")
      await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: ${JSON.stringify(terminalId)},
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: "Taught node", succeeds: ["gone"], machine: local({ terminal }) })
`)
      return directory
    }
    await expect(world.host.invokeAction("teacher", "activate", { directory: await nodeTree("wf-elsewhere", "other-terminal"), session, stationId: "wf-elsewhere" }))
      .rejects.toThrow('its owner "teacher" runs local with fake')
    await world.host.invokeAction("teacher", "activate", { directory: await nodeTree("wf-taught", "fake"), session, stationId: "wf-taught" })

    expect(world.host.declaredFacts("wf-taught")).toEqual({ machine: "local", terminal: "fake", agent: "taught" })
    expect(world.stationOf("wf-taught")).toMatchObject({ agent: "taught", agentLabel: "Taught" })
    expect(world.host.agentProgram("wf-taught")?.label).toBe("Taught")
    expect(world.host.agentPrograms("wf-taught").map(program => program.id)).toEqual(world.host.agentPrograms("teacher").map(program => program.id))
    expect(world.host.agentPrograms("wf-taught").map(program => program.id)).toContain("taught")
    expect(world.host.resolvesAs("wf-taught")).toBe("teacher")
    expect(world.host.resolvesAs("teacher")).toBe("teacher")
    expect(world.host.succeedsOf("teacher")).toEqual(["gone"])
    expect(world.host.succeedsOf("wf-taught")).toEqual([])
  })

  test("a session-owned station cannot ask the Tend app to install or switch an update", async () => {
    const asked: string[] = []
    const world = await openOwnerWorld({ requestUpdate: async (verb) => { asked.push(verb); return { phase: "waiting", currentVersion: "0.0.1-alpha.137" } } })
    const directory = await temporary.create("tend-owned-")
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "wf-installing",
  title: "Installing node",
  machine: local({ terminal }),
  actions: {
    install: { description: "Install.", input: {}, access: "user", run: (tend) => tend.updates.install({}) },
    switchNow: { description: "Switch.", input: {}, access: "user", run: (tend) => tend.updates.switch({}) },
  },
})
`)
    await world.activate(directory, "wf-installing")
    await expect(world.host.invokeAction("wf-installing", "install", {})).rejects.toThrow("Update status is unavailable on this daemon.")
    await expect(world.host.invokeAction("wf-installing", "switchNow", {})).rejects.toThrow("Update status is unavailable on this daemon.")
    expect(asked).toEqual([])
  })

  test("a session-owned station can neither act for a session nor check acting for one; its owner acts", async () => {
    const world = await openOwnerWorld()
    const directory = await temporary.create("tend-owned-")
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from "tend"
${fakeTerminalSource}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "wf-acting",
  title: "Acting node",
  machine: local({ terminal }),
  actions: {
    act: { description: "Act.", input: { as: "string" }, access: "user", run: (tend, input) => tend.actions.invoke({ as: input.as, operation: "actions.owner.sessions", input: {} }) },
    check: { description: "Check.", input: { as: "string" }, access: "user", run: (tend, input) => tend.actions.check({ as: input.as, operation: "actions.owner.sessions", input: {} }) },
  },
})
`)
    await world.activate(directory, "wf-acting")
    await expect(world.host.invokeAction("wf-acting", "act", { as: world.session })).rejects.toThrow("A session-owned station cannot act for a session; its owner acts.")
    await expect(world.host.invokeAction("wf-acting", "check", { as: world.session })).rejects.toThrow("A session-owned station cannot act for a session; its owner acts.")
  })

  test("an owner activates a tree outside the root; it survives passes, serves its own agent, and exports nothing across stations", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-review", "one")
    const receipt = await world.activate(directory, "wf-review")
    expect(receipt.stationId).toBe("wf-review")
    expect(receipt.revision).toBe(world.writer.current().revision)

    const node = world.stationOf("wf-review")!
    expect(node.title).toBe("Node wf-review")
    expect(node.ownerSessionId).toBe(world.session)
    expect(node.view).toBeNull()
    expect(node.conditions).toEqual([])
    expect(projectSnapshot(world.writer.current()).stations.find(station => station.id === "wf-review")?.ownerSessionId).toBe(world.session)
    expect(await world.records()).toMatchObject([{ stationId: "wf-review", owner: { session: world.session, stationId: "owner" } }])
    expect((await stat(join(world.stateDirectory, "owned-stations-v1.json"))).mode & 0o777).toBe(0o600)
    expect((await readdir(world.stateDirectory)).filter(name => name.startsWith("owned-stations-v1.json"))).toEqual(["owned-stations-v1.json"])

    await world.host.tick()
    await world.host.tick()
    expect(world.stationOf("wf-review")?.ownerSessionId).toBe(world.session)
    expect(world.declaredMachines().get("wf-review")).toBe("local")
    expect(await world.host.invokeAction("wf-review", "ping", {})).toEqual({ mark: "one" })
    expect(world.host.declaredFacts("wf-review")).toEqual({ machine: "local", terminal: "fake" })

    expect(world.host.actionTools({ kind: "agent", stationId: "wf-review" }).map(({ name }) => name).sort())
      .toEqual(["actions.wf-review.nest", "actions.wf-review.peek", "actions.wf-review.ping", "actions.wf-review.shared", "actions.wf-review.spawn"])
    expect(world.host.actionTools({ kind: "agent", stationId: "owner" }).map(({ name }) => name))
      .toEqual(["actions.owner.activate", "actions.owner.release"])
    await world.sessions.userVerbs().move(world.session, "wf-review")
    expect(await world.host.invokeAction("wf-review", "shared", {}, { sessionId: world.session, stationId: "wf-review", callsign: "far-otter" })).toEqual({ shared: true })
    await expect(world.host.invokeAction("wf-review", "shared", {}, { sessionId: world.session, stationId: "owner", callsign: "far-otter" }))
      .rejects.toThrow("cannot reach that procedure")

    await expect(world.host.invokeAction("wf-review", "spawn", {})).rejects.toThrow("A session-owned station spawns no sessions; delegate from its owner.")
    await expect(world.host.invokeAction("wf-review", "nest", {})).rejects.toThrow("A session-owned station has no stations.* verbs; its owner hosts, loads and releases for it.")

    await world.sessions.requests.open({ to: "wf-review", kind: "note", input: 1, id: "to-node" }, { kind: "user" })
    await world.sessions.requests.open({ to: "owner", kind: "note", input: 2, id: "to-owner" }, { kind: "user" })
    expect(((await world.host.invokeAction("wf-review", "peek", {})) as { requests: Array<{ id: string }> }).requests.map(({ id }) => id))
      .toEqual(["to-node"])
    expect(((await world.host.invokeAction("wf-review", "peek", { stationId: "wf-review" })) as { requests: Array<{ id: string }> }).requests.map(({ id }) => id))
      .toEqual(["to-node"])
    await expect(world.host.invokeAction("wf-review", "peek", { stationId: "owner" })).rejects.toThrow(OWNED_REQUEST_SCOPE_MESSAGE)

    await expect(world.host.reload("wf-review")).rejects.toThrow("has no update ready to reload")
  })

  test("the same fingerprint is the standing activation; a changed tree re-activates in place", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-build", "one")
    const first = await world.activate(directory, "wf-build")
    const again = await world.activate(directory, "wf-build")
    expect(again.fingerprint).toBe(first.fingerprint)
    expect(again.revision).toBe(world.writer.current().revision)

    await writeFile(join(directory, "tend.station.ts"), nodeSource("wf-build", "two"))
    const changed = await world.activate(directory, "wf-build")
    expect(changed.fingerprint).not.toBe(first.fingerprint)
    expect(changed.revision).toBeGreaterThan(first.revision)
    expect(await world.host.invokeAction("wf-build", "ping", {})).toEqual({ mark: "two" })
    expect(world.stationOf("wf-build")?.conditions).toEqual([])
    expect(stationsOf(world.writer).filter(station => station.id === "wf-build")).toHaveLength(1)
  })

  test("a broken edit keeps the running owned version behind reload-failing", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-build", "two")
    await world.activate(directory, "wf-build")
    await writeFile(join(directory, "tend.station.ts"), nodeSource("wf-build", "three", loopSource))
    await expect(world.activate(directory, "wf-build")).rejects.toThrow("a session-owned station declares no loop")
    expect(await world.host.invokeAction("wf-build", "ping", {})).toEqual({ mark: "two" })
    expect(world.stationOf("wf-build")?.conditions).toMatchObject([{ kind: "reload-failing" }])
    expect(world.stationOf("wf-build")?.ownerSessionId).toBe(world.session)
  })

  test("a station's sessions include those standing in a station one of its sessions owns, each naming that station; the node's own list is only its own", async () => {
    const world = await openOwnerWorld()
    await world.activate(await writeTree("wf-node", "x"), "wf-node")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-node", { displayName: "Inside", launch: { executable: "sh" } })
    expect(await world.host.invokeAction("owner", "sessions", {})).toEqual([[world.session, null], [inside, "wf-node"]])
    expect(world.stationOf("wf-node")?.sessions.map(({ id }) => id)).toEqual([inside])
  })

  test("refusals: a loop, a tree under the root, a symlink inside, another id, a wrong owner, a stranger's session, a missing directory", async () => {
    const world = await openOwnerWorld()
    await expect(world.activate(await writeTree("wf-loop", "x", loopSource), "wf-loop"))
      .rejects.toThrow("a session-owned station declares no loop")
    expect(world.stationOf("wf-loop")).toBeUndefined()

    const inRoot = await writeStationDirectory(world.stationsRoot, "inside", nodeSource("wf-inside", "x"))
    await expect(world.activate(inRoot, "wf-inside")).rejects.toThrow("under the stations root")

    const linked = await writeTree("wf-linked", "x")
    await symlink(join(linked, "tend.station.ts"), join(linked, "alias.ts"))
    await expect(world.activate(linked, "wf-linked")).rejects.toThrow("not publishable")

    await expect(world.activate(await writeTree("wf-other", "x"), "wf-named")).rejects.toThrow('the tree declares "wf-other"')

    const tree = await writeTree("wf-plain", "x")
    await expect(world.activate(tree, "wf-plain", { ownerStationId: "someone" })).rejects.toThrow('the owner is named as "someone", but "owner" is asking')
    await expect(world.activate(tree, "wf-plain", { session: "nobody" })).rejects.toThrow('the session "nobody" is not in "owner"')
    await expect(world.activate(join(tree, "missing"), "wf-plain")).rejects.toThrow("there is no directory at")
    expect(stationsOf(world.writer).map(({ id }) => id)).toEqual(["owner"])
  })

  test("one session owns at most its bound of stations, sixteen by default, which a caller may only reduce", async () => {
    expect(OWNED_STATIONS_PER_OWNER).toBe(16)
    const world = await openOwnerWorld({ ownedStationsPerOwner: 2 })
    expect(() => startHosting({ stationsRoot: world.stationsRoot, stateDirectory: world.stateDirectory, writer: world.writer, ownedStationsPerOwner: OWNED_STATIONS_PER_OWNER + 1 }))
      .toThrow("The owned-station bound may only reduce the daemon's.")
    for (let index = 0; index < 2; index += 1) {
      await world.activate(await writeTree(`wf-${index}`, "x"), `wf-${index}`)
    }
    await expect(world.activate(await writeTree("wf-2", "x"), "wf-2"))
      .rejects.toThrow(`the session "${world.session}" already owns 2 stations`)
    expect(stationsOf(world.writer)).toHaveLength(3)
    expect(world.stationOf("wf-2")).toBeUndefined()
  })

  test("the owner's session archived retires what it owned and drops the record; its running sessions stand under owner-gone", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-gone", "x")
    await world.activate(directory, "wf-gone")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-gone", { displayName: "Inside", launch: { executable: "sh" } })

    await world.sessions.userVerbs().archive(world.session)

    await eventually(() => {
      expect(world.stationOf("wf-gone")?.conditions).toMatchObject([{ kind: "owner-gone" }])
    })
    expect(world.stationOf("wf-gone")?.ownerSessionId).toBeUndefined()
    expect(world.stationOf("wf-gone")?.sessions.map(({ id }) => id)).toEqual([inside])
    expect(await world.records()).toEqual([])
    await expect(world.host.invokeAction("wf-gone", "ping", {})).rejects.toThrow('The station "wf-gone" is not running.')
    await world.host.tick()
    expect(world.stationOf("wf-gone")?.conditions).toMatchObject([{ kind: "owner-gone" }])
  })

  test("release by the owner's station retires the hosted station and drops its record; running sessions inside stand owner-gone; releasing it again sends them home; an id nothing holds answers quietly; a stranger's station and a root station are refused", async () => {
    const world = await openOwnerWorld()
    await writeStationDirectory(world.stationsRoot, "stranger", ownerSource("stranger"))
    await world.host.tick()
    const directory = await writeTree("wf-done", "x")
    await world.activate(directory, "wf-done")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-done", { displayName: "Inside", launch: { executable: "sh" } })

    await expect(world.release("wf-done", "stranger")).rejects.toThrow(`The session-owned station "wf-done" cannot be released: its owner "${world.session}" is not in "stranger".`)
    await expect(world.release("owner")).rejects.toThrow('The session-owned station "owner" cannot be released: it is not session-owned.')
    await expect(world.release("not a station id")).rejects.toThrow("The session-owned station id is invalid.")
    expect(world.stationOf("wf-done")?.ownerSessionId).toBe(world.session)

    const before = world.writer.current().revision
    expect(await world.release("wf-done")).toEqual({})
    expect(world.writer.current().revision).toBeGreaterThan(before)
    expect(world.stationOf("wf-done")?.conditions).toMatchObject([{ kind: "owner-gone" }])
    expect(world.stationOf("wf-done")?.ownerSessionId).toBeUndefined()
    expect(world.stationOf("wf-done")?.sessions.map(({ id }) => id)).toEqual([inside])
    expect(await world.records()).toEqual([])
    await expect(world.host.invokeAction("wf-done", "ping", {})).rejects.toThrow('The station "wf-done" is not running.')

    expect(await world.release("wf-done")).toEqual({})
    expect(world.stationOf("wf-done")).toBeUndefined()
    expect(stationsOf(world.writer).find(station => station.id === "owner")?.sessions.map(({ id }) => id)).toContain(inside)
    expect(await world.release("wf-never")).toEqual({})
    await world.host.tick()
    expect(await Bun.file(join(directory, "tend.station.ts")).exists()).toBe(true)
    const again = await world.activate(directory, "wf-done")
    expect(again.stationId).toBe("wf-done")
    expect(world.stationOf("wf-done")?.ownerSessionId).toBe(world.session)
    expect(world.stationOf("wf-done")?.conditions).toEqual([])
  })

  const rest = (world: { writer: StateWriter }, ...ids: string[]) => world.writer.write(document => ({
    ...document,
    stations: document.stations.map(station => ({ ...station, sessions: station.sessions.map(session => ids.includes(session.id) ? { ...session, alive: false } : session) })),
  }))
  const whereIs = (world: { writer: StateWriter }, id: string) => stationsOf(world.writer).find(station => station.sessions.some(session => session.id === id))?.id

  test("an owner leaving with resting sessions in its station leaves no shell: each goes home, to where it was moved from or else to the owner's station, keeping its record", async () => {
    const world = await openOwnerWorld()
    await writeStationDirectory(world.stationsRoot, "desk", ownerSource("desk"))
    await world.host.tick()
    await world.activate(await writeTree("wf-rest", "x"), "wf-rest")
    const { id: moved } = await world.sessions.userVerbs().spawnInto("desk", { displayName: "Moved", launch: { executable: "sh" } })
    await world.sessions.userVerbs().move(moved, "wf-rest")
    const { id: born } = await world.sessions.userVerbs().spawnInto("wf-rest", { displayName: "Born", launch: { executable: "sh" } })
    await rest(world, moved, born)
    const before = everySession(world.writer.current()).filter(({ id }) => id === moved || id === born).map(({ id, callsign, displayName }) => ({ id, callsign, displayName }))

    await world.sessions.userVerbs().archive(world.session)

    await eventually(() => {
      expect(world.stationOf("wf-rest")).toBeUndefined()
      expect(whereIs(world, moved)).toBe("desk")
      expect(whereIs(world, born)).toBe("owner")
    })
    expect(everySession(world.writer.current()).filter(({ id }) => id === moved || id === born).map(({ id, callsign, displayName }) => ({ id, callsign, displayName }))).toEqual(before)
  })

  test("a running session keeps the shell, shown as outliving its owner, until it rests; then it goes home and the shell goes", async () => {
    const world = await openOwnerWorld()
    await world.activate(await writeTree("wf-busy", "x"), "wf-busy")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-busy", { displayName: "Inside", launch: { executable: "sh" } })

    await world.sessions.userVerbs().archive(world.session)

    await eventually(() => {
      expect(world.stationOf("wf-busy")?.conditions).toEqual([{ kind: "owner-gone", detail: 'The session that owned "wf-busy" is gone. Inside stays here while it runs, then goes home.' }])
    })
    expect(world.stationOf("wf-busy")?.formerOwner).toEqual({ stationId: "owner" })
    expect(world.stationOf("wf-busy")?.sessions.map(({ id }) => id)).toEqual([inside])
    await world.host.tick()
    expect(whereIs(world, inside)).toBe("wf-busy")

    await rest(world, inside)

    await eventually(() => {
      expect(world.stationOf("wf-busy")).toBeUndefined()
      expect(whereIs(world, inside)).toBe("owner")
    })
  })

  test("the person's Send them home press takes every session out of a shell, running or not, and the shell goes; a station that is no shell is refused", async () => {
    const world = await openOwnerWorld()
    await world.activate(await writeTree("wf-press", "x"), "wf-press")
    const { id: inside } = await world.sessions.userVerbs().spawnInto("wf-press", { displayName: "Inside", launch: { executable: "sh" } })
    await world.sessions.userVerbs().archive(world.session)
    await eventually(() => expect(world.stationOf("wf-press")?.conditions).toMatchObject([{ kind: "owner-gone" }]))

    await expect(world.host.sendHome("owner")).rejects.toThrow('The station "owner" has no sessions to send home: its owner is not gone.')
    await world.host.sendHome("wf-press")

    expect(world.stationOf("wf-press")).toBeUndefined()
    expect(whereIs(world, inside)).toBe("owner")
  })

  test("the station that owned a shell sees its sessions, may move them and release the shell; another station is refused, saying why", async () => {
    const world = await openOwnerWorld()
    await writeStationDirectory(world.stationsRoot, "stranger", ownerSource("stranger"))
    await world.host.tick()
    await world.activate(await writeTree("wf-left", "x"), "wf-left")
    const { id: first } = await world.sessions.userVerbs().spawnInto("wf-left", { displayName: "First", launch: { executable: "sh" } })
    const { id: second } = await world.sessions.userVerbs().spawnInto("wf-left", { displayName: "Second", launch: { executable: "sh" } })
    await world.sessions.userVerbs().archive(world.session)
    await eventually(() => expect(world.stationOf("wf-left")?.conditions).toMatchObject([{ kind: "owner-gone" }]))

    expect(await world.host.invokeAction("owner", "sessions", {})).toEqual(expect.arrayContaining([[first, "wf-left"], [second, "wf-left"]]))
    expect(await world.host.invokeAction("stranger", "sessions", {})).toEqual([])
    await expect(world.sessions.verbsFor("stranger").move(first, "stranger")).rejects.toThrow(`The session "${first}" belongs to "wf-left"`)
    await expect(world.release("wf-left", "stranger")).rejects.toThrow('The session-owned station "wf-left" cannot be released: its owner is gone and "stranger" did not own it.')

    await world.sessions.verbsFor("owner").move(first, "owner")
    expect(whereIs(world, first)).toBe("owner")
    expect(await world.release("wf-left")).toEqual({})
    expect(world.stationOf("wf-left")).toBeUndefined()
    expect(whereIs(world, second)).toBe("owner")
    expect(await world.release("wf-left")).toEqual({})
  })

  test("a shell an older build left is cleared at start: its resting sessions go home", async () => {
    const world = await openOwnerWorld()
    await closeWorld(world.host, world.writer)
    const editor = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: world.stateDirectory })
    await editor.write(document => {
      const owner = document.stations.find(({ id }) => id === "owner")!
      const left = { ...owner.sessions[0]!, id: "sess-left", callsign: "left-over", token: "tok-left", alive: false, movedFrom: ["owner"] }
      return {
        ...document,
        stations: [...document.stations, { id: "wf-old", title: "Old", updatedRevision: 1, draw: null, view: null, conditions: [{ kind: "station-unavailable", detail: 'No directory declares "wf-old" anymore.' }], sessions: [left], formerOwner: { stationId: null } }],
      }
    })
    await editor.close()

    const restarted = await restartWorld({ ...world, withSessions: true })
    await restarted.host.reconcileBeforeServing()

    await eventually(() => {
      expect(stationsOf(restarted.writer).map(({ id }) => id)).toEqual(["owner"])
      expect(whereIs(restarted, "sess-left")).toBe("owner")
    })
  })

  test("a released station is not re-hosted at boot", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-let-go", "x")
    await world.activate(directory, "wf-let-go")
    await world.release("wf-let-go")
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld(world)
    await restarted.host.reconcileBeforeServing()
    expect(stationsOf(restarted.writer).map(({ id }) => id)).toEqual(["owner"])
    expect(await world.records()).toEqual([])
  })

  test("boot restores an owned station while its owner stands, and reclaims the record once the owner is gone", async () => {
    const world = await openOwnerWorld()
    const directory = await writeTree("wf-boot", "x")
    await world.activate(directory, "wf-boot")
    await closeWorld(world.host, world.writer)

    const restarted = await restartWorld(world)
    await restarted.host.reconcileBeforeServing()
    const restored = stationsOf(restarted.writer).find(station => station.id === "wf-boot")
    expect(restored?.ownerSessionId).toBe(world.session)
    expect(restored?.conditions).toEqual([])
    expect(await restarted.host.invokeAction("wf-boot", "ping", {})).toEqual({ mark: "x" })
    await restarted.host.tick()
    expect(stationsOf(restarted.writer).find(station => station.id === "wf-boot")?.ownerSessionId).toBe(world.session)

    await closeWorld(restarted.host, restarted.writer)
    await writeFile(join(directory, "tend.station.ts"), nodeSource("wf-boot", "y", loopSource))
    const failing = await restartWorld(world)
    await failing.host.reconcileBeforeServing()
    const kept = stationsOf(failing.writer).find(station => station.id === "wf-boot")
    expect(kept?.ownerSessionId).toBe(world.session)
    expect(kept?.conditions).toMatchObject([{ kind: "reload-failing", detail: expect.stringContaining("declares no loop") }])
    expect(await world.records()).toMatchObject([{ stationId: "wf-boot" }])

    await closeWorld(failing.host, failing.writer)
    const editor = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: world.stateDirectory })
    await editor.write(document => ({
      ...document,
      stations: document.stations.map(station => ({ ...station, sessions: station.sessions.filter(({ id }) => id !== world.session) })),
    }))
    await editor.close()
    const orphaned = await restartWorld(world)
    await orphaned.host.reconcileBeforeServing()
    expect(stationsOf(orphaned.writer).map(({ id }) => id)).toEqual(["owner"])
    expect(await world.records()).toEqual([])
    expect(await Bun.file(join(directory, "tend.station.ts")).exists()).toBe(true)
  })
})

test("station code never holds the person's draft: not in its props' glance, not on a board read, not on the comment read", async () => {
  const { host, writer, stationsRoot, sessions } = await openWorld()
  await writeStationDirectory(
    stationsRoot,
    "workers",
    `
    import { defineStation, local, type Terminal } from "tend"
    const terminal: Terminal = {
      id: "fake",
      spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
      alive: async () => true,
      kill: async () => {},
      attach: () => ({ argv: ["fake"] }),
    }
    export default defineStation({ starterBoard: "blank", childRoles: [],
      id: "workers",
      title: "Workers",
      machine: local({ terminal }),
      actions: {
        look: {
          description: "Everything this station can read of the planning board.",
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
              await tend.board.comments.draft({ session: "sess-plan", board: "review", id: "bc-mine", target: { shape: "note", at: { x: 1, y: 1 } }, body: "mine" })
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
    stations: document.stations.map(station => station.id !== "workers" ? station : {
      ...station,
      sessions: [...station.sessions, { ...repairSession("sess-plan"), token: "tok-plan" }],
    }),
  }))
  const person = { kind: "user" } as const
  sessions.wireConversations({ deliverMail: async () => {} } as never)
  await sessions.boards.patch({ session: "sess-plan", board: "review", create: true, ops: [{ op: "add", shape: { id: "note", kind: "rect", x: 0, y: 0, w: 100, h: 40 } }] }, person)
  await sessions.boardComments.draft({ session: "sess-plan", board: "review", id: "bc-sent", target: { shape: "note", at: { x: 5, y: 5 } }, body: "sent words" }, person)
  await sessions.boardComments.send({ session: "sess-plan", board: "review", to: "sess-plan" }, person)
  await sessions.boardComments.draft({ session: "sess-plan", board: "review", id: "bc-unsent", target: { shape: "note", at: { x: 9, y: 9 } }, body: "UNSENT WORDS" }, person)

  const seen = JSON.stringify(await host.invokeAction("workers", "look", {}))
  expect(seen).toContain("sent words")
  expect(seen).not.toContain("UNSENT WORDS")
  expect(await host.invokeAction("workers", "write", {})).toEqual({
    refused: "Only the person drafts, sends and deletes board comments; a session or a station replies to sent comments and resolves them.",
  })
})

describe("the first-run check on a station's programs (LD-02)", () => {
  const fakePath = async () => {
    const directory = await temporary.create("tend-hosting-path-")
    return {
      directory,
      install: async (name: string, script = "exit 0") => {
        await writeFile(join(directory, name), `#!/bin/sh\n${script}\n`)
        await chmod(join(directory, name), 0o755)
      },
    }
  }
  const programsSource = (title: string) => `
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
import { pi } from "tend/agents"
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "first-run",
  title: ${JSON.stringify(title)},
  machine: local({ terminal: zellij(), agent: pi() }),
})
`
  const terminalOnlySource = (title: string) => `
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "first-run",
  title: ${JSON.stringify(title)},
  machine: local({ terminal: zellij() }),
})
`
  const frameOf = (writer: StateWriter) =>
    stationsOf(writer).find((c) => c.id === "first-run")?.conditions.find((c) => c.kind === "program-missing")

  test("a station that declares programs it cannot find wears only its terminal's install guidance, before anything spawns", async () => {
    const path = await fakePath()
    const { stationsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}) })
    await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => {
      expect(frameOf(writer)).toEqual({
        kind: "program-missing",
        detail: `zellij is not on PATH: install zellij ${MINIMUM_ZELLIJ_VERSION} or newer (https://zellij.dev/documentation/installation). Tend checks again when a changed station reloads or the daemon restarts.`,
      })
    })
    expect(stationsOf(writer).find((c) => c.id === "first-run")?.conditions).toHaveLength(1)
    expect(host.declaredFacts("first-run")).toEqual({ machine: "local", terminal: "zellij", agent: "pi" })
  })

  test("a present terminal with a missing configured agent wears no global problem", async () => {
    const path = await fakePath()
    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    const { stationsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}) })
    await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await host.stop()
    expect(frameOf(writer)).toBeUndefined()
    expect(host.declaredFacts("first-run")).toEqual({ machine: "local", terminal: "zellij", agent: "pi" })
  })

  test("a reload checks again: an installed program leaves the frame, an old one is named by its version", async () => {
    const path = await fakePath()
    const { stationsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}) })
    const directory = await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => expect(frameOf(writer)?.detail).toContain("zellij is not on PATH"))

    await path.install("zellij", 'echo "zellij 0.44.0"')
    await writeFile(join(directory, "tend.station.ts"), programsSource("Second run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => {
      expect(stationsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Second run")
      expect(frameOf(writer)?.detail).toBe(
        `zellij 0.44.0 is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string). Tend checks again when a changed station reloads or the daemon restarts.`,
      )
    })

    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    await writeFile(join(directory, "tend.station.ts"), programsSource("Third run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => {
      expect(stationsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Third run")
      expect(frameOf(writer)).toBeUndefined()
    })
  })

  test("a reload failure takes precedence over the programs it cannot find on the frame", async () => {
    const path = await fakePath()
    const { stationsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}) })
    const directory = await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await writeFile(join(stationsRoot, "outside.ts"), "export const value = 1")
    await host.tick()
    await eventually(() => {
      expect(stationsOf(writer).find((c) => c.id === "first-run")?.conditions.map((c) => c.kind)).toEqual(["program-missing"])
      expect(projectSnapshot(writer.current()).stations.find((c) => c.id === "first-run")?.frame?.kind).toBe("program-missing")
    })

    await writeFile(join(directory, "tend.station.ts"), 'import "../outside"\n' + programsSource("Broken run"))
    await host.tick()
    await eventually(() => {
      const conditions = stationsOf(writer).find((c) => c.id === "first-run")?.conditions.map((c) => c.kind) ?? []
      expect(conditions).toContain("program-missing")
      expect(conditions).toContain("reload-failing")
      expect(projectSnapshot(writer.current()).stations.find((c) => c.id === "first-run")?.frame?.kind).toBe("reload-failing")
    })
  })

  test("a check answering after its activation was replaced cannot paint the new one", async () => {
    let release!: (answer: string | null) => void
    const answers: Array<Promise<string | null>> = [
      new Promise<string | null>((resolve) => { release = resolve }),
      Promise.resolve(null),
    ]
    const programs: ProgramPreflight = { check: () => answers.shift()! }
    const { stationsRoot, writer, host } = await openWorld({ programs })
    const directory = await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await writeFile(join(directory, "tend.station.ts"), programsSource("Second run"))
    await host.tick()
    await host.reload("first-run")
    await eventually(() => expect(stationsOf(writer).find((c) => c.id === "first-run")?.title).toBe("Second run"))
    release("an obsolete answer")
    await host.stop()
    expect(frameOf(writer)).toBeUndefined()
    expect(answers).toHaveLength(0)
  })

  test("an unchanged station does not reload, so an install after the check waits for a changed source or a restart", async () => {
    const path = await fakePath()
    const { stationsRoot, writer, host } = await openWorld({ programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}) })
    await writeStationDirectory(stationsRoot, "first-run", programsSource("First run"))
    await host.tick()
    await eventually(() => expect(frameOf(writer)?.detail).toContain("zellij is not on PATH"))

    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    await host.tick()
    expect(await host.reload("first-run").catch((error) => error.message)).toBe(
      'The station "first-run" has no update ready to reload.',
    )
    expect(frameOf(writer)?.detail).toContain("zellij is not on PATH")
  })

  test("a retiring activation aborts a hung program check, reaps its process, and settles within the join bound", async () => {
    const path = await fakePath()
    const pidFile = join(path.directory, "zellij.pid")
    await path.install("zellij", `${writesPidFile(pidFile)}\nexec /bin/sleep 30`)
    try {
      const { stationsRoot, host } = await openWorld({
        programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), timers: fixtureClock}),
      })
      await writeStationDirectory(stationsRoot, "first-run", terminalOnlySource("First run"))
      await host.tick()
      const pid = await pidFileArrives(pidFile, realTimers)
      expect(pid).toBeNumber()
      expect(() => process.kill(pid, 0)).not.toThrow()
      const startedAt = Date.now()
      await host.stop()
      expect(Date.now() - startedAt).toBeLessThan(5_000)
      expect(() => process.kill(pid, 0)).toThrow()
    } finally {
      await rm(path.directory, { recursive: true, force: true })
    }
  }, 120_000)

  test("a live activation with a hung probe times out, reaps its process, and clears the frame", async () => {
    const path = await fakePath()
    const pidFile = join(path.directory, "zellij.pid")
    await path.install("zellij", `echo $$ > ${JSON.stringify(pidFile)}\nprintf ready\nexec /bin/sleep 30`)
    try {
      const started = Promise.withResolvers<Bun.Subprocess<"ignore", "pipe", "pipe">>()
      const acknowledged = Promise.withResolvers<void>()
      const runner = createVersionProbeRunner({ timers: fixtureClock, environment: {},
        spawn: (argv, options) => {
          const child = Bun.spawn(argv, options)
          started.resolve(child)
          return {
            exited: child.exited, stderr: child.stderr, kill: child.kill.bind(child),
            stdout: child.stdout.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
              transform(bytes, controller) { acknowledged.resolve(); controller.enqueue(bytes) },
            })),
          }
        },
      })
      const { stationsRoot, writer, host } = await openWorld({
        programs: createProgramPreflight({ launchEnvironment: launchEnvironmentOf({ PATH: path.directory }), runner }),
      })
      await writeStationDirectory(stationsRoot, "first-run", terminalOnlySource("First run"))
      await host.tick()
      const child = await started.promise
      await acknowledged.promise
      const pid = Number(await readFile(pidFile, "utf8"))
      expect(pid).toBeNumber()
      expect(pid).toBe(child.pid)
      await fixtureClock.whenPending(pending => pending.includes(2_000))
      await fixtureClock.advance(2_000)
      await child.exited
      expect(() => process.kill(pid, 0)).toThrow()
      expect(frameOf(writer)).toBeUndefined()
      await host.stop()
    } finally {
      await rm(path.directory, { recursive: true, force: true })
    }
  })
})

test("a running station offers every program its machine declares, and an unavailable station none", async () => {
  const { host, stationsRoot } = await openWorld()
  const source = `
import { defineStation, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
const custom = { id: "custom", label: "Custom", effort: { kind: "none" as const }, transport: pi().transport, command: () => ({ executable: "custom", args: [] }) }
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "agents",
  title: "Agents",
  machine: local({ terminal, agents: [custom] }),
})
`
  await writeStationDirectory(stationsRoot, "agents", source)
  await host.reconcileBeforeServing()
  await host.tick()
  expect(host.agentPrograms("agents").map((program) => program.id)).toEqual([
    ...SHIPPED_AGENT_CATALOG.map((program) => program.id),
    "custom",
  ])
  expect(host.agentPrograms("absent")).toEqual([])
})

test("a declared program warms its catalog without a session", async () => {
  const clock = testClock({ startsAt: Date.parse("2026-10-02T12:00:00.000Z") })
  const { host, stationsRoot, writer } = await openWorld({ modelDiscovery: { discover: (program, cwd, signal) => discoverModelInventory(program, cwd, signal, {
    spawn: (command, options) => Bun.spawn(command, options), launchEnvironment: launchEnvironmentOf({}),
    files: { lease: async () => { throw new Error("The catalog fixture declares no program files.") } },
    timers: clock.timers, folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  }), clock, timers: clock.timers } })
  const fake = `import { createInterface } from "node:readline"; for await (const line of createInterface({ input: process.stdin })) { const f = JSON.parse(line); if (f.method === "initialize") console.log(JSON.stringify({ id: f.id, result: { userAgent: "fake" } })); if (f.method === "config/read") console.log(JSON.stringify({ id: f.id, result: { config: { model: null, model_reasoning_effort: null }, origins: {} } })); if (f.method === "model/list") console.log(JSON.stringify({ id: f.id, result: { data: [{ id: "exact-value", model: "underlying-slug", displayName: "Exact value", hidden: false }], nextCursor: null } })); }`
  const source = `
import { defineStation, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
const agent = { id: "catalog-fixture", effort: { kind: "none" as const }, transport: pi().transport, command: () => ({ executable: "unused", args: [] }), modelDiscovery: { protocol: "codex-app-server" as const, command: () => ({ executable: ${JSON.stringify(process.execPath)}, args: ["-e", ${JSON.stringify(fake)}] }) } }
export default defineStation({ starterBoard: "blank", childRoles: [], id: "inventory", title: "Inventory", machine: local({ terminal, agent }) })
`
  await writeStationDirectory(stationsRoot, "inventory", source)
  await host.reconcileBeforeServing()
  const catalog = host.agentPrograms("inventory").find(program => program.id === "catalog-fixture")?.modelCatalog
  expect(catalog).toBeDefined()
  expect(stationsOf(writer).find(station => station.id === "inventory")?.sessions).toEqual([])
  let rows: readonly unknown[] | undefined
  for (let attempt = 0; attempt < 100; attempt++) {
    try { rows = (await catalog!({ signal: new AbortController().signal })).rows; break }
    catch { await Bun.sleep(15) }
  }
  expect(rows).toEqual([{ value: "exact-value", name: "Exact value" }])
  expect(stationsOf(writer).find(station => station.id === "inventory")?.sessions).toEqual([])
})

test("an action receives its spawning machine's resolved choice once, while an unavailable agent does not block unrelated actions", async () => {
  const { host, stationsRoot, writer } = await openWorld()
  const source = `
    import { defineStation, local, type Terminal } from "tend"
    import { claudeCode } from "tend/agents"
    const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
    export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal, agent: claudeCode() }), actions: {
      choice: { description: "Read launch choice.", access: "user", input: {}, run(_tend, _input, ctx) { return ctx.agentChoice } },
    } })`
  await writeStationDirectory(stationsRoot, "workers", source)
  await host.reconcileBeforeServing()
  await writer.write(document => ({ ...document, agents: { default: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" } } }))
  expect(await host.invokeAction("workers", "choice", {})).toMatchObject({ kind: "available", choice: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" }, preview: { program: { id: "codex" }, effort: { kind: "named", name: "high" } } })
  await writer.write(document => ({ ...document, stations: document.stations.map(station => station.id === "workers" ? { ...station, defaults: { agent: { program: "claude-code", model: { modelId: "sonnet" }, effort: "medium" } } } : station) }))
  expect(await host.invokeAction("workers", "choice", {})).toMatchObject({ kind: "available", choice: { program: "claude-code", model: { modelId: "sonnet" }, effort: "medium" } })
  expect(await host.invokeAction("workers", "choice", {}, undefined, { program: "pi" })).toMatchObject({ kind: "available", choice: { program: "pi" } })
  await writer.write(document => ({ ...document, stations: document.stations.map(station => station.id === "workers" ? { ...station, defaults: undefined } : station), agents: { default: { program: "not-offered" } } }))
  expect(await host.invokeAction("workers", "choice", {})).toMatchObject({ kind: "available", choice: { program: "claude-code" } })
  await writer.write(document => ({ ...document, stations: document.stations.map(station => station.id === "workers" ? { ...station, defaults: { agent: { program: "not-offered" } } } : station) }))
  expect(await host.invokeAction("workers", "choice", {})).toMatchObject({ kind: "unavailable", reason: expect.stringContaining("does not offer") })
})

test("a station publishes the spawning machine's policy choice before any Worker exists, and updates it when policy changes", async () => {
  const clock = testClock({ startsAt: Date.parse("2026-10-02T12:00:00.000Z") })
  const { host, stationsRoot, writer } = await openWorld({ modelDiscovery: {
    clock, timers: clock.timers,
    discover: async program => {
      if (program.id === "codex") return { rows: [{ value: "gpt-policy", name: "GPT Policy" }], nativeDefault: { scope: "workspace" as const, model: { value: "gpt-native", name: "GPT Native" }, effort: "medium" } }
      if (program.id === "claude-code") return { rows: [{ value: "sonnet", name: "Sonnet 5.5" }, { value: "opus", name: "Opus 5.5" }], aliases: { scope: "workspace" as const, rows: [{ value: "default", name: "Opus 5.5" }] } }
      throw new Error("No catalog")
    },
  } })
  const source = `
    import { defineStation, local, type Terminal } from "tend"
    import { claudeCode } from "tend/agents"
    const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
    export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal, agent: claudeCode({ model: "sonnet", effort: "low" }) }) })`
  await writeStationDirectory(stationsRoot, "workers", source)
  const previewNamed = (name: string): Promise<NonNullable<ReturnType<typeof stationsOf>[number]["launchPreview"]>> => {
    const current = stationsOf(writer).find(station => station.id === "workers")?.launchPreview
    if (current?.model.kind === "named" && current.model.name === name) return Promise.resolve(current)
    return new Promise(resolve => {
      const stop = writer.subscribe(document => {
        const preview = document.stations.find(station => station.id === "workers")?.launchPreview
        if (preview?.model.kind !== "named" || preview.model.name !== name) return
        stop()
        resolve(preview)
      })
    })
  }
  const beforeReady = previewNamed("Sonnet 5.5")
  await host.reconcileBeforeServing()
  const initial = await beforeReady
  const before = stationsOf(writer).find(station => station.id === "workers")!
  expect(before.sessions).toEqual([])
  expect(initial).toMatchObject({ program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", name: "Sonnet 5.5" }, effort: { kind: "named", name: "low" } })
  const afterReady = previewNamed("GPT Policy")
  await writer.write(document => ({ ...document, agents: { default: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" } } }))
  const after = await afterReady
  expect(after).toMatchObject({ program: { id: "codex", label: "Codex" }, model: { kind: "named", name: "GPT Policy" }, effort: { kind: "named", name: "high" } })
})

test("Claude Code is known at rest where no station declares it, asked once however many stations offer it", async () => {
  const asked: string[] = []
  const learned = Promise.withResolvers<void>()
  const clock = testClock({ startsAt: Date.parse("2026-10-02T12:00:00.000Z") })
  const { host, stationsRoot } = await openWorld({ modelDiscovery: {
    discover: async (program) => {
      asked.push(program.id)
      if (program.id !== "claude-code") throw new Error("The model catalog is unavailable; retry shortly.")
      learned.resolve()
      return { rows: [{ value: "opus", name: "Opus 5.5" }] }
    },
    clock,
    timers: clock.timers,
  } })
  const source = (id: string) => `
import { defineStation, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: ${JSON.stringify(id)}, machine: local({ terminal, agent: pi() }) })
`
  await writeStationDirectory(stationsRoot, "first", source("first"))
  await writeStationDirectory(stationsRoot, "second", source("second"))
  await host.reconcileBeforeServing()
  await learned.promise
  await new Promise(resolve => setImmediate(resolve))
  for (const stationId of ["first", "second"]) {
    const claude = host.agentPrograms(stationId).find(program => program.id === "claude-code")
    const catalog = await claude!.modelCatalog!({ signal: new AbortController().signal })
    expect(catalog).toMatchObject({
      rows: [{ value: "opus", name: "Opus 5.5" }], updatedAt: "2026-10-02T12:00:00.000Z", stale: false,
    })
    expect(catalog.observationCwd).toBe(join(stationsRoot, "first"))
  }
  expect(asked.filter(id => id === "claude-code")).toEqual(["claude-code"])
})

describe("carried trees", () => {
  const carryingStationSource = (id: string, carries: readonly { from: string; slot: string }[]) =>
    sshStationSource(id, id, "devbox").replace(
      'machine: ssh({ host: "devbox", terminal }),',
      `machine: ssh({ host: "devbox", terminal }),\n  carries: ${JSON.stringify(carries.map(carry => ({ ...carry, requestsTo: "workers" })))},`,
    )

  const openCarryWorld = async (discoveryWorker?: StationDiscoveryWorker) => {
    const root = await temporary.create("tend-hosting-carry-")
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    const setup = join(root, "setup")
    const elsewhere = join(root, "elsewhere")
    await mkdir(stationsRoot, { recursive: true })
    for (const tree of [setup, elsewhere]) {
      await mkdir(join(tree, "pi"), { recursive: true })
      await writeFile(join(tree, ".tend-carry"), "pi/\n")
      await writeFile(join(tree, "pi", "AGENTS.md"), "agents")
    }
    await symlink(join(elsewhere, "pi", "AGENTS.md"), join(setup, "pi", "linked.md"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const synced: Array<{ stationId: string; carries: readonly { slot: string; from: string; digest: string; files: readonly { path: string }[] }[] }> = []
    const frames: Array<{ stationId: string; kind: string; detail: string | null }> = []
    const host = startHosting({
      stationsRoot,
      stateDirectory,
      writer,
      carryRoots: [setup],
      discoveryWorker,
      remoteStations: {
        ready: async () => {}, ownershipForSource: () => undefined, ownershipClaims: () => [],
        syncStation: async input => { synced.push({ stationId: input.stationId, carries: input.carries }) },
        releaseStation: async () => {}, removeStation: async () => true,
        setReloadFailure: () => {}, setCollision: () => {}, reconcileSources: async () => {},
        setCarryCondition: (stationId, kind, detail) => { frames.push({ stationId, kind, detail }) },
        machineForStation: stationId => stationId === "carrier" ? "brian@dev.internal" : undefined,
      },
    })
    running.push({ host, writer })
    const frameOf = (stationId: string, kind: string) => [...frames].reverse().find(frame => frame.stationId === stationId && frame.kind === kind)?.detail
    const lastSync = (stationId: string) => [...synced].reverse().find(sync => sync.stationId === stationId)!
    return { stationsRoot, setup, elsewhere, host, writer, frameOf, lastSync }
  }

  test("a carry outside the carry roots wears carry-refused while the station still syncs, and the declaration carries the admitted tree's digest", async () => {
    const world = await openCarryWorld()
    await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [
      { from: "../setup", slot: "setup" },
      { from: world.elsewhere, slot: "notes" },
    ]))
    await world.host.tick()
    const sync = world.lastSync("carrier")
    expect(sync.carries.map(carry => [carry.slot, carry.from, carry.files.map(file => file.path)]))
      .toEqual([["setup", realpathSync(world.setup), ["pi/AGENTS.md"]]])
    expect(sync.carries[0]!.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(world.frameOf("carrier", "carry-refused")).toBe(`${world.elsewhere} is outside the carry roots`)
    expect(world.frameOf("carrier", "carry-skipped")).toBe("1 symlink in setup: pi/linked.md")
    const firstDigest = sync.carries[0]!.digest
    await writeFile(join(world.setup, "pi", "AGENTS.md"), "agents, changed")
    await world.host.tick()
    expect(world.lastSync("carrier").carries[0]!.digest).not.toBe(firstDigest)
  })

  test("a link inside a carry root is carried rather than skipped, so the station never wears carry-skipped for it", async () => {
    const world = await openCarryWorld()
    await rm(join(world.setup, "pi", "linked.md"))
    await symlink("AGENTS.md", join(world.setup, "pi", "inside.md"))
    await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: "../setup", slot: "setup" }]))
    await world.host.tick()
    expect(world.lastSync("carrier").carries.map(carry => carry.files.map(file => file.path))).toEqual([["pi/AGENTS.md", "pi/inside.md"]])
    expect(world.frameOf("carrier", "carry-skipped")).toBeNull()
  })

  test("carriedDeclarations names the station's directory, the machine it carries to, and only the carries the fence admitted, with each resolved from", async () => {
    const world = await openCarryWorld()
    await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [
      { from: "../setup", slot: "setup" },
      { from: world.elsewhere, slot: "notes" },
    ]))
    await world.host.tick()
    const declared = world.host.carriedDeclarations("carrier")
    expect(declared?.directoryName).toBe("carrier")
    expect(declared?.machineId).toBe("brian@dev.internal")
    expect(declared?.carries.map(carry => [carry.slot, carry.from, carry.files.map(file => file.path)])).toEqual([["setup", realpathSync(world.setup), ["pi/AGENTS.md"]]])
    expect(world.host.carriedDeclarations("nobody")).toBeUndefined()
  })

  test("a changed declaration wears carry-declared for exactly one pass", async () => {
    const world = await openCarryWorld()
    const directory = await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: "../setup", slot: "setup" }]))
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBe("../setup → setup, 1 file")
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBeNull()
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBeNull()
    await writeFile(join(directory, "tend.station.ts"), carryingStationSource("carrier", [{ from: "../setup", slot: "renamed" }]))
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBe("../setup → renamed, 1 file")
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBeNull()
  })

  test("an unreadable file in a carried tree wears carry-refused while the station still syncs and the next station still reconciles", async () => {
    const world = await openCarryWorld()
    const locked = join(world.setup, "pi", "locked.md")
    await writeFile(locked, "secret")
    await chmod(locked, 0o000)
    try {
      await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: "../setup", slot: "setup" }]))
      await writeStationDirectory(world.stationsRoot, "neighbor", sshStationSource("neighbor", "neighbor", "devbox"))
      await world.host.tick()
      expect(world.lastSync("carrier").carries).toEqual([])
      expect(world.frameOf("carrier", "carry-refused")).toContain(locked)
      expect(world.frameOf("carrier", "carry-declared")).toBeNull()
      expect(world.lastSync("neighbor").carries).toEqual([])
      await chmod(locked, 0o644)
      await world.host.tick()
      expect(world.lastSync("carrier").carries.map(carry => carry.files.map(file => file.path)))
        .toEqual([["pi/AGENTS.md", "pi/locked.md"]])
      expect(world.frameOf("carrier", "carry-refused")).toBeNull()
      expect(world.frameOf("carrier", "carry-declared")).toBe("../setup → setup, 2 files")
    } finally {
      await chmod(locked, 0o644)
    }
  })

  test("a discovery worker that fails on carried trees refuses the carry without stopping the pass", async () => {
    const world = await openCarryWorld(async (request, options) => {
      if (request.kind === "carried") throw new Error("the worker crashed")
      return inProcessDiscoveryWorker(request, options)
    })
    await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: "../setup", slot: "setup" }, { from: "../setup/pi", slot: "pi" }]))
    await writeStationDirectory(world.stationsRoot, "neighbor", sshStationSource("neighbor", "neighbor", "devbox"))
    await world.host.tick()
    expect(world.lastSync("carrier").carries).toEqual([])
    expect(world.frameOf("carrier", "carry-refused")).toBe("the carried trees could not be read: the worker crashed")
    expect(world.lastSync("neighbor").carries).toEqual([])
  })

  test("a from inside the carry roots that links outside them is refused", async () => {
    const world = await openCarryWorld()
    await symlink(world.elsewhere, join(world.setup, "escape"))
    await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: join(world.setup, "escape"), slot: "setup" }]))
    await world.host.tick()
    expect(world.lastSync("carrier").carries).toEqual([])
    expect(world.frameOf("carrier", "carry-refused")).toBe(`${join(world.setup, "escape")} is outside the carry roots`)
  })

  test("dropping the last carry wears carry-declared once", async () => {
    const world = await openCarryWorld()
    const directory = await writeStationDirectory(world.stationsRoot, "carrier", carryingStationSource("carrier", [{ from: "../setup", slot: "setup" }]))
    await world.host.tick()
    await world.host.tick()
    await writeFile(join(directory, "tend.station.ts"), carryingStationSource("carrier", []))
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBe("No trees are carried.")
    await world.host.tick()
    expect(world.frameOf("carrier", "carry-declared")).toBeNull()
  })

  test("two stations carrying into one slot are both refused that slot", async () => {
    const world = await openCarryWorld()
    await writeStationDirectory(world.stationsRoot, "first", carryingStationSource("first", [{ from: "../setup", slot: "setup" }]))
    await writeStationDirectory(world.stationsRoot, "second", carryingStationSource("second", [{ from: "../setup", slot: "setup" }]))
    await world.host.tick()
    for (const stationId of ["first", "second"]) {
      expect(world.lastSync(stationId).carries).toEqual([])
      expect(world.frameOf(stationId, "carry-refused")).toBe(duplicateCarrySlotMessage("setup"))
    }
  })

  test("a local station whose settings choose a local machine for its carries is refused at reload", async () => {
    const world = await openCarryWorld()
    await writeStationDirectory(world.stationsRoot, "chooser", `
import { defineStation, local, ssh, setting, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "chooser",
  title: "Chooser",
  machine: ssh({ host: "devbox", terminal }),
  carries: [{ from: "../setup", slot: "setup", requestsTo: "workers" }],
  settings: { here: setting.switch({ title: "Run here", default: true }) },
  machineOf: () => local({ terminal }),
})
`)
    await world.host.tick()
    expect(stationsOf(world.writer).find(station => station.id === "dir:chooser")?.conditions).toEqual([{ kind: "reload-failing", detail: expect.stringContaining("carries needs an ssh machine") }])
  })
})

describe("a station's leaked failure", () => {
  const SEAM = "tend.test.leaky-restart"
  const leakingStation = `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
const seam = (globalThis as any)[Symbol.for(${JSON.stringify(SEAM)})]
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "leaky",
  title: "Leaky",
  machine: local({ terminal }),
  loop: {
    every: "30s",
    async run() {
      if (seam.leakOnStart) {
        seam.leakOnStart = false
        seam.contain(new Error("The restarted code failed as it started."))
      }
    },
  },
  actions: {
    leak: { description: "Leak a failure", input: {}, async run() { seam.contain(new Error("The first failure.")); return {} } },
  },
})
`

  const stoppedLeaky = async () => {
    const seam: { leakOnStart: boolean; contain: (reason: unknown) => boolean } = { leakOnStart: false, contain: () => false }
    const slots = globalThis as unknown as Record<symbol, unknown>
    slots[Symbol.for(SEAM)] = seam
    restores.push(() => { delete slots[Symbol.for(SEAM)] })
    const world = await openWorld()
    seam.contain = (reason) => world.host.containFailure(reason)
    const directory = await writeStationDirectory(world.stationsRoot, "leaky", leakingStation)
    await world.host.tick()
    await eventually(() => { expect(stationsOf(world.writer).find((station) => station.id === "leaky")?.conditions).toEqual([]) })
    seam.leakOnStart = true
    await world.host.invokeAction("leaky", "leak", {})
    await eventually(() => { expect(stationsOf(world.writer).find((station) => station.id === "leaky")?.conditions).toEqual([{ kind: "stopped-after-failure", detail: expect.stringContaining("The restarted code failed as it started.") }]) })
    return { ...world, directory, seam }
  }

  test("a station that hears station health hears it at start and again when this machine's health changes, with what the health read answers", async () => {
    const heard: string[][] = []
    const slots = globalThis as unknown as Record<symbol, unknown>
    slots[Symbol.for("tend.test.health-heard")] = (ids: string[]) => { heard.push(ids) }
    restores.push(() => { delete slots[Symbol.for("tend.test.health-heard")] })
    let reads = 0
    const { stationsRoot, host } = await openWorld({
      servesState: true,
      readStationHealth: async () => ({ hosts: [{ machine: "local", local: true, stations: [{ stationId: `read-${String(++reads)}`, title: "R", destinationName: null, activation: null, conditions: [], stack: [] }] }], unreachable: [] }),
    })
    await writeStationDirectory(stationsRoot, "listener", [
      `import { defineStation, local, type Terminal } from "tend"`,
      `const terminal: Terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }`,
      `const heard = (globalThis as any)[Symbol.for("tend.test.health-heard")]`,
      `export default defineStation({ starterBoard: "blank", childRoles: [], id: "listener", title: "Listener", machine: local({ terminal }), stationHealth: { run: (_tend, health) => { heard(health.hosts.flatMap((h) => h.stations.map((s) => s.stationId))) } } })`,
    ].join("\n"))
    await host.tick()
    await eventually(() => { expect(heard[0]).toEqual(["read-1"]) })
    const before = heard.length
    await writeStationDirectory(stationsRoot, "alpha", stationSource("alpha", "Alpha", "a"))
    await host.tick()
    await eventually(() => { expect(heard.length).toBeGreaterThan(before) })
  })

  test("health names a stopped station's directory, that it runs no version, and where in its own source its code threw", async () => {
    const { host } = await stoppedLeaky()
    const leaky = host.health().find((station) => station.stationId === "leaky")
    expect(leaky).toEqual({
      stationId: "leaky", title: "Leaky", destinationName: "leaky", activation: null,
      conditions: [{ kind: "stopped-after-failure", detail: expect.stringContaining("The restarted code failed as it started.") }],
      stack: expect.any(Array),
    })
    const line = leakingStation.split("\n").findIndex((text) => text.includes("The restarted code failed as it started.")) + 1
    expect(leaky!.stack[0]).toMatch(new RegExp(`^at .*\\(?leaky/tend\\.station\\.ts:${line}:\\d+\\)?$`))
  })

  test("a stopped station's source can still be read and replaced, so a fix lands on it and runs", async () => {
    const { host, writer, stationsRoot, stateDirectory } = await stoppedLeaky()
    const loads = createTestStationLoads({ runtime, stationsRoot, stateDirectory, hosting: host })
    const read = await loads.source({ stationId: "leaky" })
    expect(read.destinationName).toBe("leaky")
    const fixed = join(realpathSync(await temporary.create("tend-hosting-fixed-")), "leaky")
    await mkdir(fixed, { recursive: true })
    await writeFile(join(fixed, "tend.station.ts"), leakingStation.replace('title: "Leaky"', 'title: "Leaky fixed"'))
    const landed = await loads.load({ kind: "user" }, {
      requestId: "fix-leaky", source: { machine: "local", directory: fixed }, destinationName: "leaky",
      operation: { kind: "replace", expectedStationId: "leaky", expectedSourceDigest: read.sourceDigest },
      change: { subject: "Stop leaking on start" },
    })
    expect(landed).toMatchObject({ stationId: "leaky", activation: { machine: "local" } })
    await eventually(() => {
      const record = stationsOf(writer).find((station) => station.id === "leaky")
      expect(record?.title).toBe("Leaky fixed")
      expect(record?.conditions).toEqual([])
    })
  })

  test("a source change starts a stopped station again on the new version, which has its own restart to spend", async () => {
    const { host, writer, directory } = await stoppedLeaky()
    await writeFile(join(directory, "tend.station.ts"), leakingStation.replace('title: "Leaky"', 'title: "Leaky two"'))
    await host.tick()
    await quietly(host, STATION_QUIET_WINDOW_MS)
    await eventually(() => {
      const record = stationsOf(writer).find((station) => station.id === "leaky")
      expect(record?.title).toBe("Leaky two")
      expect(record?.conditions).toEqual([])
    })
    await host.invokeAction("leaky", "leak", {})
    await eventually(() => {
      expect(stationsOf(writer).find((station) => station.id === "leaky")?.conditions).toEqual([
        { kind: "restarted-after-failure", detail: expect.stringContaining("The first failure.") },
      ])
    })
  })
})

describe("work a retired activation left running", () => {
  const SEAM = "tend.test.retired-work"
  const lingeringStation = (title: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
const seam = (globalThis as any)[Symbol.for(${JSON.stringify(SEAM)})]
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "lingering",
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  actions: {
    linger: {
      description: "Starts work it does not await",
      input: {},
      async run(tend) {
        void (async () => { await seam.gate; await tend.draw({ late: true }) })().catch((error) => { seam.heard(seam.contain(error)) })
        return {}
      },
    },
  },
})
`

  test("a rejection from a retired activation's handle is logged once against its station and the daemon keeps running", async () => {
    let release = () => {}
    let heard = (_contained: boolean) => {}
    const contained = new Promise<boolean>((resolve) => { heard = resolve })
    const seam = { gate: new Promise<void>((resolve) => { release = resolve }), heard: (answer: boolean) => { heard(answer) }, contain: (_reason: unknown) => false }
    const slots = globalThis as unknown as Record<symbol, unknown>
    slots[Symbol.for(SEAM)] = seam
    restores.push(() => { delete slots[Symbol.for(SEAM)] })
    const lines: { level: string; message: string }[] = []
    const world = await openWorld({ logLine: (level, message) => { lines.push({ level, message }) } })
    seam.contain = (reason) => world.host.containFailure(reason)
    const directory = await writeStationDirectory(world.stationsRoot, "lingering", lingeringStation("Lingering"))
    await world.host.tick()
    await world.host.invokeAction("lingering", "linger", {})
    await writeFile(join(directory, "tend.station.ts"), lingeringStation("Lingering two"))
    await world.host.tick()
    await quietly(world.host, STATION_QUIET_WINDOW_MS)
    await eventually(() => { expect(stationsOf(world.writer).find((station) => station.id === "lingering")?.title).toBe("Lingering two") })
    release()
    expect(await contained).toBe(true)
    expect(lines.filter(({ message }) => message.includes("lingering"))).toEqual([
      { level: "warn", message: `[tend] "lingering" work from a retired activation stopped:` },
    ])
    expect(stationsOf(world.writer).find((station) => station.id === "lingering")?.conditions).toEqual([])
  })

  test("a rejection from daemon code that no station owns is not contained, so it stays fatal", async () => {
    const world = await openWorld()
    await writeStationDirectory(world.stationsRoot, "alpha", stationSource("alpha", "Alpha", "a"))
    await world.host.tick()
    expect(world.host.containFailure(new Error("A daemon defect."))).toBe(false)
  })
})

test("a seat the station cannot resolve behaves as a seatless session of that station, while a spawn into an undeclared seat is still refused and a landing preview carries its seat", async () => {
  const { stationsRoot, host, sessions, writer } = await openWorld()
  await writer.write((document) => ({ ...document, agents: { ladders: { attended: { stations: [], rungs: [{ program: "pi" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } } } } }))
  const crew = (body: string) => `
import { defineStation, local, type Terminal } from "tend"
import { pi } from "tend/agents"
const terminal: Terminal = {
  id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
  kill: async () => {}, attach: () => ({ argv: ["fake"] }),
}
${body}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "crew", title: "Crew", machine: local({ terminal, agent: pi() }),
  agents: { programs: ["pi", "codex"], seats: { lead: { fence: { programs: ["pi"] }, ladder: "attended" } } },
  actions: {
    captain: { description: "Seat a captain", input: {}, run: (tend) => tend.sessions.spawn({ displayName: "Captain", conversation: { keepAlive: false, seat: "captain" } }) },
    preview: { description: "Preview a lead", input: {}, run: (tend) => tend.sessions.landing({ stationId: "crew", program: "pi", seat: "lead" }) },
  },
})
`
  await writeStationDirectory(stationsRoot, "crew", crew(""))
  await host.tick()
  const landings: unknown[] = []
  sessions.wireConversations({
    spawnInto: async () => ({ id: "conv-1" }),
    landing: (_stationId: string, choice: { program: { id: string } }, seat?: string) => { landings.push({ program: choice.program.id, seat }); return { program: choice.program.id } },
  } as never)

  expect(host.fenceOf("crew", "lead")).toEqual({ programs: ["pi"] })
  expect(host.seatLadderOf("crew", "lead")).toBe("attended")
  expect(host.fenceOf("crew", "captain")).toMatchObject({ programs: ["pi", "codex"] })
  expect(host.seatLadderOf("crew", "captain")).toBeNull()
  await expect(host.invokeAction("crew", "captain", {})).rejects.toThrow(/declares no seat "captain"/)
  expect(await host.invokeAction("crew", "preview", {})).toEqual({ program: "pi" })
  expect(landings).toEqual([{ program: "pi", seat: "lead" }])

  await writeStationDirectory(stationsRoot, "broken", crew(`throw new Error("broken failed to load")`).replace('id: "crew"', 'id: "broken"'))
  await host.tick()
  expect(host.fenceOf("broken", "lead")).toEqual({})
  expect(host.seatLadderOf("broken", "lead")).toBeNull()
  expect(host.fenceOf("absent", "lead")).toEqual({})
})
