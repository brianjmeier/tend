import { testIds } from "./ids"
const TEST_IDS = testIds(0)
import { ALL_ACCOUNTS_HERE } from "./accounts"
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
import { MAXIMUM_RECENT_STATION_VIEWS } from "../../../../packages/protocol/src/station-view-surface"
import { createStationLoadService } from "../stations/station-load"
import { buildCapturedStationSource, prepareCapturedStationSource } from "../stations/station-source-build"
import { openStationSourceJournal } from "../stations/station-source-journal"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost, type SessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { projectSnapshot, type StateDocument } from "../state/state-document"
import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-home"
import { nestTendies } from "../../../../packages/protocol/src/garden-tree"
import { listedSessions } from "../../../../packages/protocol/src/listed-sessions"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"
import { inProcessDiscoveryWorker } from "./in-process-discovery-worker"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "./launch-environment"
import { hostedAgentToolInputs } from "../sessions/agent-tool-inputs"

type HostingOptions = Parameters<typeof startStationHosting>[0]

export const gardenTendiesOf = (document: StateDocument) => {
  const held = projectSnapshot(document).stations.flatMap((station) =>
    listedSessions(station.sessions).map((session) => ({ id: session.id, parentId: session.parentId, board: session.board, roles: station.childRoles })))
  return nestTendies(held).map(({ node: { id, board, roles }, parent }) => ({ id, parent: parent ?? HOME_GARDEN_ID, board, roles }))
}
type LoadOptions = Parameters<typeof createStationLoadService>[0]
type JournalOptions = Parameters<typeof openStationSourceJournal>[0]
type SessionHostOptions = Parameters<typeof createSessionHost>[0]
type WriterOptions = Parameters<typeof openStateWriter>[0]
type ProcedureOptions = Parameters<typeof buildProcedures>[0]
type ServerOptions = Parameters<typeof startDaemonServer>[0]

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
export const prepareTestSource = (options: Omit<Parameters<typeof prepareCapturedStationSource>[0], "worker" | "timers"> & Partial<Pick<Parameters<typeof prepareCapturedStationSource>[0], "timers">>) =>
  prepareCapturedStationSource({ timers: testClock({ startsAt: 0 }).timers, ...options, worker: inProcessDiscoveryWorker })
export const buildTestSource = (options: Omit<Parameters<typeof buildCapturedStationSource>[0], "worker">) =>
  buildCapturedStationSource({ ...options, worker: inProcessDiscoveryWorker })

const FROZEN = testClock({ startsAt: 0 })
export const NO_MODEL_DISCOVERY: ModelDiscovery = {
  discover: (_program, _cwd, signal) => new Promise((_resolve, reject) => {
    const abandoned = () => reject(new Error("The model catalog is unavailable; retry shortly."))
    if (signal.aborted) abandoned()
    signal.addEventListener("abort", abandoned, { once: true })
  }),
  clock: FROZEN,
  timers: FROZEN.timers,
}

export type TestHostingOptions = Omit<HostingOptions, "discoveryWorker" | "pollIntervalMs" | "modelDiscovery" | "timers" | "randomId" | "leaseOpen" | "carryRoots" | "recentViews" | "accounts"> & Partial<Pick<HostingOptions, "timers" | "randomId" | "leaseOpen" | "carryRoots" | "discoveryWorker" | "recentViews" | "accounts">> & {
  readonly pollIntervalMs?: number
  readonly modelDiscovery?: ModelDiscovery
}
export const startTestHosting = (options: TestHostingOptions): StationHost =>
  startStationHosting({ timers: testClock({ startsAt: 0 }).timers, recentViews: MAXIMUM_RECENT_STATION_VIEWS, accounts: ALL_ACCOUNTS_HERE, randomId: TEST_IDS, pollIntervalMs: 0, modelDiscovery: NO_MODEL_DISCOVERY, leaseOpen: () => false, carryRoots: [], discoveryWorker: inProcessDiscoveryWorker, ...options })

export const createTestStationLoads = (options: Omit<LoadOptions, "discoveryWorker" | "timers"> & Partial<Pick<LoadOptions, "timers">>) =>
  createStationLoadService({ timers: testClock({ startsAt: 0 }).timers, ...options, discoveryWorker: inProcessDiscoveryWorker })

export const openTestSourceJournal = (options: Omit<JournalOptions, "discoveryWorker" | "timers"> & Partial<Pick<JournalOptions, "timers">>) =>
  openStationSourceJournal({ timers: testClock({ startsAt: 0 }).timers, ...options, discoveryWorker: inProcessDiscoveryWorker })

export type TestHostingWorld = {
  readonly writer: StateWriter
  readonly sessions: SessionHost
  readonly host: StationHost
}

export const bootTestHosting = async (options: {
  readonly runtime: DaemonRuntime
  readonly stationsRoot: string
  readonly stateDirectory: string
  readonly socketPath?: string
  readonly machineId?: string
  readonly writer?: StateWriter
  readonly writerOptions?: Partial<Omit<WriterOptions, "scope" | "stateDirectory">>
  readonly sessions?: Partial<Omit<SessionHostOptions, "scope" | "writer" | "socketPath" | "machineId">>
  readonly hosting?: Partial<Omit<TestHostingOptions, "runtime" | "writer" | "sessions" | "stationsRoot" | "stateDirectory" | "machineId">>
}): Promise<TestHostingWorld> => {
  const { runtime, stationsRoot, stateDirectory, machineId } = options
  const writer = options.writer
    ?? await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, ...options.writerOptions, scope: runtime.scope("writer"), stateDirectory })
  let grantIds = testIds(0)
  let callIds = testIds(0)
  const grantStore = await openSessionGrantStore({ id: () => grantIds(), path: join(stateDirectory, "session-grants.json") })
  const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: () => callIds(), path: join(stateDirectory, "grant-calls.json") })
  grantIds = testIds((await grantStore.list()).length)
  callIds = testIds((await grantJournal.list()).length)
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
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

export const testProcedures = (world: TestHostingWorld, extra: Partial<Omit<ProcedureOptions, "sessions">> = {}) => {
  const sessionFiles = createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(world.sessions, process.cwd()) })
  world.sessions.wireFiles(sessionFiles)
  return buildProcedures({
    sessions: world.sessions,
    sessionFiles,
    drawStation: (stationId, view) => world.host.drawStation(stationId, view),
    actionTools: (audience) => world.host.actionTools(audience),
    agentToolInputs: hostedAgentToolInputs(world.sessions.toolSurfaceOf, world.host.actionToolsRevision),
    releaseMachinePin: async () => {},
    restartStation: async () => {},
    sendStationHome: async () => {},
    reloadStation: (stationId, expectedFingerprint, retainedInvocationId) =>
      world.host.reload(stationId, expectedFingerprint, retainedInvocationId),
    ...extra,
  })
}

export const serveTestDaemon = async (
  runtime: DaemonRuntime,
  world: TestHostingWorld,
  socketPath: string,
  options: {
    readonly procedures?: ServerOptions["procedures"]
    readonly server?: Partial<Omit<ServerOptions, "scope" | "socketPath" | "writer" | "procedures">>
  } = {},
) => {
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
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
