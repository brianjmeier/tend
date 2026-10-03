import { testIds } from "./ids"
const TEST_IDS = testIds(0)
/**
 * The one way a test boots daemon owners that run discovery (REL-02).
 *
 * Every owner that fingerprints, snapshots or builds a station takes a
 * discovery worker; the daemon's default is a disposable Bun child per job
 * (a process spawn and a fresh module graph each). A test about hosting,
 * loading, the journal or a transfer is not a test of that boundary, so
 * everything here hands in `inProcessDiscoveryWorker` — the very entry the
 * child runs, without the process (`in-process-discovery-worker.ts`).
 *
 * `test-daemon.test.ts` holds the tree to it: a test file that imports one
 * of these entries from its owner module instead of from here fails, unless
 * it is one of the named files that prove the real child.
 *
 *   const world = await bootTestHosting({ runtime, stationsRoot, stateDirectory })
 *   const server = await serveTestDaemon(runtime, world, socketPath)
 *
 * The pieces stand alone too (`startTestHosting`, `createTestStationLoads`,
 * `testFingerprinter`, ...), for a suite that wires its own world.
 */
import { join } from "node:path"
import type { ModelDiscovery } from "../conversations/managed-model-discovery"
import { testClock } from "../../../../packages/protocol/src/test-clock"

import {
  collectStationTransferFiles,
  collectStationTransferSnapshot,
  fingerprintStationDirectories,
  inspectStationDirectories,
  makeDirectoryFingerprinter,
  type DiscoveryJobOptions,
} from "../stations/station-discovery"
import { startStationHosting, type StationHost } from "../stations/station-hosting"
import { createStationLoadService } from "../stations/station-load"
import { buildCapturedStationSource, prepareCapturedStationSource } from "../stations/station-source-build"
import { openStationSourceJournal } from "../stations/station-source-journal"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost, type SessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { openGrantJournal } from "../sessions/grant-journal"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"
import { inProcessDiscoveryWorker } from "./in-process-discovery-worker"

type HostingOptions = Parameters<typeof startStationHosting>[0]
type LoadOptions = Parameters<typeof createStationLoadService>[0]
type JournalOptions = Parameters<typeof openStationSourceJournal>[0]
type SessionHostOptions = Parameters<typeof createSessionHost>[0]
type WriterOptions = Parameters<typeof openStateWriter>[0]
type ProcedureOptions = Parameters<typeof buildProcedures>[0]
type ServerOptions = Parameters<typeof startDaemonServer>[0]

/** Discovery job options on the in-process worker. */
export const testDiscovery = (runtime: DaemonRuntime): DiscoveryJobOptions => ({ runtime, worker: inProcessDiscoveryWorker })

export const testFingerprinter = (runtime: DaemonRuntime) => makeDirectoryFingerprinter(runtime, inProcessDiscoveryWorker)
export const fingerprintTestDirectories = (directories: readonly string[], runtime: DaemonRuntime) =>
  fingerprintStationDirectories(directories, testDiscovery(runtime))
export const inspectTestDirectories = (directories: readonly string[], runtime: DaemonRuntime) =>
  inspectStationDirectories(directories, testDiscovery(runtime))
export const collectTestTransferSnapshot = (directory: string, runtime: DaemonRuntime) =>
  collectStationTransferSnapshot(directory, runtime, inProcessDiscoveryWorker)
export const collectTestTransferFiles = (directory: string, runtime: DaemonRuntime) =>
  collectStationTransferFiles(directory, runtime, inProcessDiscoveryWorker)
export const prepareTestSource = (options: Omit<Parameters<typeof prepareCapturedStationSource>[0], "worker">) =>
  prepareCapturedStationSource({ ...options, worker: inProcessDiscoveryWorker })
export const buildTestSource = (options: Omit<Parameters<typeof buildCapturedStationSource>[0], "worker">) =>
  buildCapturedStationSource({ ...options, worker: inProcessDiscoveryWorker })

/** A machine whose programs never answer for their models: a hosting test
 *  is not a test of model discovery, so it asks no real program and arms
 *  no retry — each ask waits, on a clock that never moves, until it is
 *  abandoned. */
const FROZEN = testClock()
export const NO_MODEL_DISCOVERY: ModelDiscovery = {
  discover: (_program, _cwd, signal) => new Promise((_resolve, reject) => {
    const abandoned = () => reject(new Error("The model catalog is unavailable; retry shortly."))
    if (signal.aborted) abandoned()
    signal.addEventListener("abort", abandoned, { once: true })
  }),
  clock: FROZEN,
  timers: FROZEN.timers,
}

export type TestHostingOptions = Omit<HostingOptions, "discoveryWorker" | "pollIntervalMs" | "modelDiscovery"> & {
  readonly pollIntervalMs?: number
  readonly modelDiscovery?: ModelDiscovery
}
/** Station hosting on the in-process worker, polled only when the test
 *  ticks it (`pollIntervalMs: 0`) unless the case says otherwise, and
 *  learning no models unless the case hands in how. */
export const startTestHosting = (options: TestHostingOptions): StationHost =>
  startStationHosting({ pollIntervalMs: 0, modelDiscovery: NO_MODEL_DISCOVERY, ...options, discoveryWorker: inProcessDiscoveryWorker })

export const createTestStationLoads = (options: Omit<LoadOptions, "discoveryWorker">) =>
  createStationLoadService({ ...options, discoveryWorker: inProcessDiscoveryWorker })

export const openTestSourceJournal = (options: Omit<JournalOptions, "discoveryWorker">) =>
  openStationSourceJournal({ ...options, discoveryWorker: inProcessDiscoveryWorker })

export type TestHostingWorld = {
  readonly writer: StateWriter
  readonly sessions: SessionHost
  readonly host: StationHost
}

/** The daemon's owners as the sidecar wires them for a local station root:
 *  the state writer, the session host and station hosting, wired to each
 *  other, on the runtime's own phases. `socketPath` defaults to
 *  `<state>/tend.sock`. What a case adds (a machine id, a clock, hosting's
 *  delegates) goes in `sessions` and `hosting`. */
export const bootTestHosting = async (options: {
  readonly runtime: DaemonRuntime
  readonly stationsRoot: string
  readonly stateDirectory: string
  readonly socketPath?: string
  readonly machineId?: string
  /** The writer to host over, when the case opened its own. */
  readonly writer?: StateWriter
  readonly writerOptions?: Partial<Omit<WriterOptions, "scope" | "stateDirectory">>
  readonly sessions?: Partial<Omit<SessionHostOptions, "scope" | "writer" | "socketPath" | "machineId">>
  readonly hosting?: Partial<Omit<TestHostingOptions, "runtime" | "writer" | "sessions" | "stationsRoot" | "stateDirectory" | "machineId">>
}): Promise<TestHostingWorld> => {
  const { runtime, stationsRoot, stateDirectory, machineId } = options
  const writer = options.writer
    ?? await openStateWriter({ ...options.writerOptions, scope: runtime.scope("writer"), stateDirectory })
  const grantStore = await openSessionGrantStore({ path: join(stateDirectory, "session-grants.json") })
  const grantJournal = await openGrantJournal({ path: join(stateDirectory, "grant-calls.json") })
  const sessions = createSessionHost({randomId: TEST_IDS,
    clock: testClock(),
    ...options.sessions,
    scope: runtime.scope("services"),
    writer,
    grantStore,
    grantJournal,
    socketPath: options.socketPath ?? join(stateDirectory, "tend.sock"),
    ...(machineId === undefined ? {} : { machineId }),
  })
  const host = startTestHosting({
    ...options.hosting,
    runtime,
    stationsRoot,
    stateDirectory,
    writer,
    sessions,
    ...(machineId === undefined ? {} : { machineId }),
  })
  sessions.wireHosting(host)
  return { writer, sessions, host }
}

/** The procedures a local daemon serves over a hosting world. */
export const testProcedures = (world: TestHostingWorld, extra: Partial<Omit<ProcedureOptions, "sessions">> = {}) =>
  buildProcedures({
    sessions: world.sessions,
    drawStation: (stationId, view) => world.host.drawStation(stationId, view),
    actionTools: (audience) => world.host.actionTools(audience),
    releaseMachinePin: async () => {},
    reloadStation: (stationId, expectedFingerprint, retainedInvocationId) =>
      world.host.reload(stationId, expectedFingerprint, retainedInvocationId),
    ...extra,
  })

/** The daemon's RPC server over a hosting world, owned by the runtime's
 *  services phase. `procedures` replaces the standard set; `server` adds to
 *  or overrides the server's own options. */
export const serveTestDaemon = async (
  runtime: DaemonRuntime,
  world: TestHostingWorld,
  socketPath: string,
  options: {
    readonly procedures?: ServerOptions["procedures"]
    readonly server?: Partial<Omit<ServerOptions, "scope" | "socketPath" | "writer" | "procedures">>
  } = {},
) => {
  const server = await startDaemonServer({
    randomId: TEST_IDS,
    clock: testClock(),
    scope: runtime.scope("services"),
    socketPath,
    writer: world.writer,
    procedures: options.procedures ?? testProcedures(world),
    views: world.host.views,
    resolveAgent: (token) => world.sessions.resolveAgent(token),
    resolveStartingAgent: (token) => world.sessions.resolveStartingAgent(token),
    resolveProcedure: makeActionProcedureResolver(world.host.invokeAction),
    ...options.server,
  })
  runtime.own(() => server.stop(), "services")
  return server
}
