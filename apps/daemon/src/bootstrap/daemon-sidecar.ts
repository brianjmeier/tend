import { dialWebSocket } from "../phone/relay-link"
import { createRemoteUpdateLine, createUpdateLine } from "../transport/update-status"
import { APP_UPDATE_SOCKET, createAppUpdates } from "../transport/app-updates"
import { agentToolInputsOf } from "../sessions/agent-tool-inputs"
import { secureRandom } from "../runtime/random"

import { createDaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"
import { createDaemonLog, daemonLog, daemonLogPathFor } from "../runtime/daemon-log"
import { fileSystemDirectoryWatch, fileSystemFingerprint, GOOGLE_CLOUD_SIGN_IN_ENTRIES, googleCloudConfigDirectory, watchSignIn } from "../machines/sign-in-watch"
import { startOwnedSubprocess } from "../runtime/disposable-subprocess"
import { createTraceCapture } from "../runtime/trace-capture"
import { realClock, realTimers } from "../runtime/timers"
import { jscProfiler, sampleWindows } from "../runtime/cpu-sample"
import { heapBytesOf } from "../runtime/heap-bytes"
import { mainThreadCpuMs } from "../runtime/main-thread-cpu"
import { watchMainThread } from "../runtime/main-thread-watch"
import { openRemoteOwnershipLedger } from "../machines/remote-ownership"
import { schedulerRetryBackoff } from "../runtime/backoff-schedules"
import { SHUTDOWN_GRACE_MS } from "../runtime/shutdown-budget"
import { discoverModelInventory } from "../conversations/managed-model-discovery"
import { directoryExists } from "../runtime/spawn-folder"
import { discoveryFileLeases } from "../conversations/launch-files"
import { noteRecentModel, type ModelRef } from "../sessions/composer-recents"
import { nodePageFiltersFiles, openPageFilters } from "../state/page-filters"
import { nodePaletteHistoryFiles, openPaletteHistory } from "../state/palette-history"
import { PALETTE_HISTORY_BOUNDS } from "../../../../packages/protocol/src/palette-history"
import { existsSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { readFile, realpath, stat } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { homedir, tmpdir, uptime, userInfo } from "node:os"
import { bootIdentity, hostProcessGroupSignals } from "../conversations/process-groups"

import { cliLaunchForThisProcess } from "../../../cli/src/cli-launch"
import { startStationHosting } from "../stations/station-hosting"
import { MAXIMUM_RECENT_STATION_VIEWS } from "../../../../packages/protocol/src/station-view-surface"
import { createProgramPreflight } from "../stations/program-preflight"
import { shellLaunchEnvironment } from "./shell-launch-path"
import { createStationLoadService } from "../stations/station-load"
import { answerStationHistory, createStationChangeLog } from "../stations/station-change-log"
import { openSourcePublicationAuthority, openSourcePublicationOrigin, createSourcePublicationRelay } from "../machines/remote-source-publication-relay"
import { collectStationTransferSnapshot } from "../stations/station-discovery"
import { claimDaemonLock } from "./daemon-lock"
import {
  stationTypesInstallSkipReason,
  installedStationTypesSentence,
  packagedStationTypesDirectory,
} from "../stations/install-station-types-plan"
import { installPackagedStationTypes, nodeStationTypesFs } from "../stations/packaged-station-types"
import {
  createBootStamps,
  daemonHostingPollInterval,
  reconcileStationsAfterServing,
  restoreDaemonBeforeServing,
} from "./daemon-boot"
import { isDaemonMachineId, isRemoteMachineId } from "../machines/machine-id"
import { openMachineEndpoint } from "../machines/machine-endpoint"
import { readMachineEndpointKey, routeOfMachineEndpointKey } from "../machines/machine-endpoint-key"
import { recordedRouteOf } from "../machines/machine-endpoint-ledger"
import { machinePhoneCredentialAdmission } from "../machines/managed-phone-activation-intent"
import {
  bootDaemonWithRollback,
  createDaemonShutdown,
  createPublishedEndpointOwner,
  probeDaemonSocketInactive,
  installFatalHandlers,
  isDaemonStartupInterrupted,
  type DaemonShutdown,
} from "./daemon-sidecar-lifecycle"
import { standsIn, startBootRevive } from "./boot-revive"
import { createUpdateHolds, describeWaiting, NO_DEPLOYS, NO_REMOTE_OPERATIONS } from "./update-holds"
import { startDaemonServer } from "../transport/daemon-server"
import { writeOwnerFile } from "../state/owner-file"
import { createDaemonSnapshotProjections } from "../state/daemon-snapshot-projections"
import {
  createPhoneGateway,
  gatewayDocumentAt,
  explicitBindAddress,
  GatewayDocumentRefused,
} from "../phone/phone-gateway"
import { phoneHomePlacement } from "../phone/phone-home-placement"
import { captureRemoteArtifactGeneration } from "../machines/artifact-generation-capture"
import {
  supervisingPidFromArgument,
  watchSupervisingProcess,
} from "./daemon-supervisor"
import { agentActionProjection, buildProcedures, installationReadAdmission, makeActionProcedureResolver, remoteAgentMailAdmission } from "../transport/procedures"
import {
  assertEmbeddedProgramAdapterSources,
  createProgramAdapterPathPolicy,
  materializeProgramAdapters,
  piSignInPathIn,
} from "../agents/source"
import { createConversationPager } from "../conversations/conversation-pages"
import { boundedStatusRun, createConversationHost } from "../conversations/conversation-host"
import { openAgentAccounts } from "../conversations/agent-accounts"
import { PI_SIGN_IN } from "../../../../packages/tend/src/program-accounts"
import { catalogModels, createAgentSettings } from "../conversations/agent-settings"
import { createMachineFileStore, freeBytesOn } from "../machines/machine-files"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { createMachineEndpointLedgerOwner } from "../machines/machine-endpoint-ledger"
import { machinePhoneCatalog } from "../machines/machine-phone-catalog"
import { loadMachineGrantAuthority } from "../machines/machine-grant-authority"
import { createMachineGrantOwner } from "../machines/machine-device-grants"
import { createSessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { CARRY_RUN_DEADLINE_MS, carryStepRunner, nodeCarryFilesystem, startRemoteHostingController } from "../machines/remote-hosting"
import { createAttachmentPty } from "../sessions/terminal-attachments"
import {
  createRemoteStationCoordinator,
  createSshMachineGateway,
} from "../machines/remote-stations"
import { createRemoteProcedureRouter } from "../machines/remote-routing"
import { createDownloads, localDownloadSource, nodeDownloadsIo, remoteDownloadSource } from "../machines/downloads"
import { createGivenFiles, nodeGivenFilesIo } from "../sessions/given-files"
import { openStateWriter, prepareStateDirectory } from "../state/state-writer"
import { migratePreRenameLayout, stationsRootAfterRename } from "../state/station-layout-migration"
import { relayUrlForStateDirectory, usableRelayOrigin } from "../phone/relay-url"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { pinnedToolsOf } from "../../../../packages/protocol/src/proxied-servers"
import { createProxiedMcp, PROXIED_REDIRECT_URL } from "../proxied-mcp/proxied-mcp"
import { createProxiedProcedures } from "../proxied-mcp/proxied-procedures"
import { openMacKeychain, openSecretFiles, runSecurity } from "../proxied-mcp/secret-store"
import { decodeReportListing } from "../../../../packages/protocol/src/reports-wire"
import { openReports, reportSessionOf } from "../reports/reports"
import { createLogGroups } from "../diagnostics/log-groups"
import { realLogFile } from "../diagnostics/log-file"
import { decodeStationHealthListing } from "../../../../packages/protocol/src/station-health-wire"
import { decodeLogGroupListing } from "../../../../packages/protocol/src/log-groups-wire"
import { decodeMemoryListing } from "../../../../packages/protocol/src/memory-wire"
import { createMachineMemory } from "../machines/machine-memory"
import { realCpuProbe, realMemoryProbe, realProcessLister, realResidentReader, realSystemdUser } from "../machines/memory-probe"
import { bindAccounts } from "./account-bindings"
import { inform, report as daemonReport } from "../runtime/report"
import { createHomeMailOutbox, homeMailDelivery, rosterSender, rosterSessions, routeMailHome, startHomeMailCourier } from "../machines/home-mail"
import { referableSessions } from "../state/callsign"
import { decodeTendToolInput, type StationSourceInput } from "../../../../packages/tend/src/index"
import { decodeHeartbeatPolicy } from "../../../../packages/protocol/src/connection-state"
import { restoreStateDocument } from "../state/state-document-version"
import { isDaemonPrepareInvocation, nodePrepareFilesystem, runDaemonPrepare } from "./daemon-prepare"
import { openAskSessionsOf } from "../sessions/open-asks"
import { createIsolateRunner, spawnIsolate } from "../isolate/isolate-runner"
import { isolateCommand } from "../isolate/isolate-command"

if (isDaemonPrepareInvocation(Bun.argv)) {
  process.exit(await runDaemonPrepare(Bun.argv.slice(2), {
    buildId: TEND_BUILD_ID,
    now: realClock.now,
    files: nodePrepareFilesystem(tmpdir()),
    restore: restoreStateDocument,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  }))
}

let shutdown: DaemonShutdown | undefined
let containStationFailure: (reason: unknown) => boolean = () => false
let draining: () => string = () => "draining."
const fatal = installFatalHandlers({
  process,
  log: (message, detail) => daemonLog.error(message, detail),
  shutdown: () => shutdown,
  contain: (reason) => containStationFailure(reason),
  exit: (code) => process.exit(code),
})

assertEmbeddedProgramAdapterSources()

const argumentValue = (flag: string): string | undefined => {
  const at = Bun.argv.indexOf(flag)
  return at === -1 ? undefined : Bun.argv[at + 1]
}

const supervisingPid = supervisingPidFromArgument(
  argumentValue("--supervising-pid"),
)

const socketPath = (() => {
  const value = argumentValue("--socket-path")
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --socket-path.")
  }
  return value
})()

const launchedStationsRoot = (() => {
  const current = argumentValue("--stations-directory")
  const legacy = argumentValue("--contexts-directory")
  if (current !== undefined && legacy !== undefined) {
    throw new Error("The Tend daemon takes --stations-directory or the older --contexts-directory, not both.")
  }
  const value = current ?? legacy
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --stations-directory.")
  }
  return value
})()

const nativeStationsRoot = (() => {
  const value = argumentValue("--native-stations-directory")
  if (value === undefined) return undefined
  if (!value.startsWith("/")) throw new Error("The Tend daemon needs an absolute --native-stations-directory.")
  return value
})()

const machineId = (() => {
  const value = argumentValue("--machine-id") ?? "local"
  if (!isDaemonMachineId(value)) {
    throw new Error("The Tend daemon received an invalid --machine-id.")
  }
  return value
})()

const selectedRemotePhoneHome = (() => {
  const value = argumentValue("--phone-home-machine-id")
  if (value === undefined) return undefined
  if (!isRemoteMachineId(value)) {
    throw new Error(
      "The Tend daemon received an invalid --phone-home-machine-id.",
    )
  }
  return value
})()

const phoneHome = phoneHomePlacement({
  machineId,
  ...(selectedRemotePhoneHome === undefined
    ? {}
    : { selectedRemoteMachineId: selectedRemotePhoneHome }),
})

const artifactManifestPath = (() => {
  if (machineId === "local") return undefined
  const value = argumentValue("--artifact-manifest-path")
  if (value === undefined || !value.startsWith("/")) {
    throw new Error(
      "The remote Tend daemon needs an absolute --artifact-manifest-path.",
    )
  }
  return value
})()

const linuxRuntimePath = (() => {
  const value = argumentValue("--linux-runtime-path")
  if (machineId !== "local") return undefined
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --linux-runtime-path.")
  }
  return value
})()

const linuxDaemonBundlePath = (() => {
  const value = argumentValue("--linux-daemon-bundle-path")
  if (machineId !== "local") return undefined
  if (value === undefined || !value.startsWith("/")) {
    throw new Error(
      "The Tend daemon needs an absolute --linux-daemon-bundle-path.",
    )
  }
  return value
})()

const linuxArtifactDescriptorPath = (() => {
  const value = argumentValue("--linux-artifact-descriptor-path")
  if (machineId !== "local") return undefined
  if (value === undefined || !value.startsWith("/")) {
    throw new Error(
      "The Tend daemon needs an absolute --linux-artifact-descriptor-path.",
    )
  }
  return value
})()

const heartbeat = (() => {
  const integer = (flag: string): number | undefined => {
    const value = argumentValue(flag)
    if (value === undefined) return undefined
    if (!/^[0-9]{1,7}$/.test(value)) throw new Error(`The Tend daemon received an invalid ${flag}.`)
    return Number(value)
  }
  return decodeHeartbeatPolicy(
    { intervalMs: integer("--heartbeat-interval-ms"), missesBeforeDead: integer("--heartbeat-misses") },
    (why) => { throw new Error(`The Tend daemon received a heartbeat it cannot keep: ${why}.`) },
  )
})()

const carryRoots = Bun.argv.flatMap((argument, index) => {
  if (argument !== "--carry-root") return []
  const value = Bun.argv[index + 1]
  if (value === undefined || !value.startsWith("/") || value.includes("\0")) {
    throw new Error("Each --carry-root names an absolute directory.")
  }
  return [value]
})

const lockPath = `${socketPath}.lock`
const stateDirectory = (() => {
  const value = argumentValue("--state-directory")
  if (value === undefined) return dirname(socketPath)
  if (machineId === "local" || !value.startsWith("/")) {
    throw new Error(
      "Only a remote Tend daemon may name an absolute --state-directory.",
    )
  }
  return value
})()
const stationsRoot = stationsRootAfterRename(launchedStationsRoot, stateDirectory)
const stationTypes = machineId === "local"
  ? { directory: join(dirname(stationsRoot), "types"), tsconfig: join(dirname(stationsRoot), "tsconfig.json"), build: TEND_BUILD_ID }
  : undefined

daemonLog.bind(createDaemonLog({ path: daemonLogPathFor(stateDirectory), now: () => new Date() }))
daemonLog.info(
  `Tend daemon ${TEND_BUILD_ID} starting: pid ${process.pid}, machine ${machineId}, socket ${socketPath}${
    supervisingPid === undefined ? "" : `, supervised by pid ${supervisingPid}`
  }`,
)

const lockEndpoint = createPublishedEndpointOwner(lockPath)
const socketEndpoint = createPublishedEndpointOwner(socketPath)

const runtime = createDaemonRuntime()
const daemonShutdown = createDaemonShutdown({
  timers: realTimers,
  graceMs: SHUTDOWN_GRACE_MS,
  stopOwners: () => runtime.shutdown(realTimers),
  drainProgress: runtime.drainProgress,
  removeLock: lockEndpoint.removeIfOwned,
  removeSocket: socketEndpoint.removeIfOwned,
  report: (error) => daemonLog.error("Shutdown did not finish cleanly.", error),
  exit: (code) => {
    daemonLog.info(`Tend daemon exiting ${code}.`)
    process.exit(code)
  },
})
shutdown = daemonShutdown
const reportShutdownFailure = (error: unknown) => daemonLog.error("Shutdown did not run.", error)
process.once("SIGTERM", () => {
  daemonLog.info(`SIGTERM received; ${draining()}`)
  void daemonShutdown().catch(reportShutdownFailure)
})
process.once("SIGINT", () => {
  daemonLog.info(`SIGINT received; ${draining()}`)
  void daemonShutdown().catch(reportShutdownFailure)
})
watchSupervisingProcess({
  runtime,
  timers: realTimers,
  supervisingPid,
  intervalMs: 2_000,
  onSupervisorExit: () => {
    daemonLog.info("The supervising Tend shell exited; draining.")
    void daemonShutdown().catch(reportShutdownFailure)
  },
})

const boot = bootDaemonWithRollback({
  runtime,
  removeLock: lockEndpoint.removeIfOwned,
  removeSocket: socketEndpoint.removeIfOwned,
  start: async () => {
    runtime.checkpoint()
    const stamp = createBootStamps({ clock: realClock, log: daemonLog })
    const launchEnvironmentAnswer = shellLaunchEnvironment({
      scope: runtime.scope("services"),
      shell: process.env.SHELL || userInfo().shell || undefined,
      variables: process.env,
      spawn: (argv) => Bun.spawn(argv, { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: true }),
      groupSignals: hostProcessGroupSignals,
      timers: realTimers,
      report: daemonReport,
    })
    const artifactGeneration =
      artifactManifestPath === undefined
        ? undefined
        : await captureRemoteArtifactGeneration(artifactManifestPath)
    stamp("artifact generation captured")
    runtime.checkpoint()

    await prepareStateDirectory(stateDirectory)
    const lockScope = runtime.scope("services")
    let lockFailure: unknown
    let lockFailed = false
    try {
      await claimDaemonLock({
        path: lockPath,
        document: {
          version: 1,
          pid: process.pid,
          uid: process.getuid?.() ?? 0,
        },
        socketPath,
        socketIsInactive: path => probeDaemonSocketInactive({ scope: lockScope, timers: realTimers, path }),
      })
      await lockEndpoint.capture()
    } catch (error) { lockFailure = error; lockFailed = true; throw error }
    finally {
      try { await lockScope.close() }
      catch (cleanup) {
        if (lockFailed) throw new AggregateError([lockFailure, cleanup], "Daemon lock acquisition and probe cleanup failed.")
        throw cleanup
      }
    }
    stamp("lock claimed")
    runtime.checkpoint()

    const movedToStationNames = await migratePreRenameLayout(stateDirectory)
    if (movedToStationNames.length > 0) daemonLog.info("Moved state written before the station rename to station names.", { moved: movedToStationNames })
    stamp("pre-rename layout migrated")
    runtime.checkpoint()

    const launchEnvironment = await launchEnvironmentAnswer
    stamp("launch PATH read")
    const agentAccounts = await openAgentAccounts({ spawn: (argv, options) => Bun.spawn(argv, options), signInPrograms: { [PI_SIGN_IN]: piSignInPathIn(stateDirectory) }, statusRun: boundedStatusRun(realTimers), watch: fileSystemDirectoryWatch, fingerprint: fileSystemFingerprint, writeRegistry: (path, contents) => writeOwnerFile(path, contents, 0o600), report: daemonReport, launchEnvironment, randomId: () => crypto.randomUUID(), stateDirectory, scope: runtime.scope("services"), timers: realTimers, clock: realClock })
    stamp("agent accounts opened")
    runtime.checkpoint()

    const mainThread = watchMainThread({
      clock: { now: () => performance.now(), ...realTimers },
      warn: (line) => daemonLog.warn(line),
      sampler: sampleWindows({
        clock: { now: () => performance.now() },
        profiler: jscProfiler((error) => daemonLog.warn(`[tend] the main-thread sampler stopped: ${String(error)}`)),
        alwaysOn: process.env.TEND_SAMPLE_MAIN_THREAD === "1",
      }),
      heapBytes: heapBytesOf(process),
      nextTurn: () => new Promise<void>(resolve => setImmediate(resolve)),
      cpuMs: mainThreadCpuMs(process),
    })
    runtime.own(() => mainThread.stop(), "services")
    const timersOf = (owner: string) => mainThread.timers(`the ${owner} timers`, realTimers)
    const clockOf = (owner: string) => ({ now: realClock.now, ...timersOf(owner) })
    const writer = await mainThread.phase("the state document load", () => openStateWriter({
      mainThread,
      now: realClock.now,
      scope: runtime.scope("writer"),
      stateDirectory,
      onPublicationFailure: (error) => fatal(error, "state publication defect"),
    }))
    stamp("state writer opened")
    runtime.checkpoint()

    const programAdapters = await materializeProgramAdapters({
      stateDirectory,
      cliLaunch: cliLaunchForThisProcess(),
    })
    stamp("program adapters materialized")
    runtime.checkpoint()

    const conversationPager = createConversationPager({ incarnation: crypto.randomUUID() })
    runtime.own(() => conversationPager.close(), "services")
    const grantStore = await openSessionGrantStore({ id: () => crypto.randomUUID(), path: join(stateDirectory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: () => crypto.randomUUID(), path: join(stateDirectory, "grant-calls.json") })
    const stationVersionOf = (stationId: string): string | null => hosting.publicationGeneration(stationId)?.fingerprint ?? null
    const reports = await openReports({
      directory: join(stateDirectory, "reports"),
      machine: machineId,
      build: TEND_BUILD_ID,
      clock: realClock,
      journal: grantJournal,
      sessionOf: (sessionId) => reportSessionOf(writer.current(), sessionId, stationVersionOf),
      stationVersionOf,
    })
    stamp("grants opened")
    const sessions = createSessionHost({
      randomId: () => crypto.randomUUID(),
      clock: clockOf("sessions"),
      conversationPager,
      grantStore,
      grantJournal,
      scope: runtime.scope(machineId === "local" ? "services" : "sessions"),
      writer,
      socketPath,
      machineId,
      programAdapterBinDirectory: programAdapters.binDirectory,
      launchEnvironment,
      directoryStands: (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true,
      fileStamp: async (path) => {
        const standing = await stat(path).catch(() => undefined)
        return standing === undefined ? "missing" : `${String(standing.ino)}:${String(standing.size)}:${String(standing.mtimeMs)}`
      },
      mainThread,
    })

    const machineFiles = createMachineFileStore({ timers: clockOf("machine files"), now: realClock.now, randomId: () => crypto.randomUUID(),
      scope: runtime.scope("services"),
      machineId,
      directory: join(stateDirectory, "files"),
      availableBytes: freeBytesOn(join(stateDirectory, "files")),
      sessionIds: () => {
        const document = writer.current()
        return new Set([
          ...document.stations.flatMap((station) =>
            station.sessions.map((session) => session.id),
          ),
          ...document.archived.map(({ session }) => session.id),
        ])
      },
    })
    await machineFiles.start()
    sessions.wireMachineFiles(machineFiles)
    const liveSessionsOf = (document: ReturnType<typeof writer.current>) =>
      new Map(document.stations.flatMap((station) => station.sessions.map((session) => [session.id, session.callsign] as const)))
    const givenFiles = createGivenFiles({ directory: join(stateDirectory, "given"), io: nodeGivenFilesIo, now: realClock.now,
      randomId: () => crypto.randomUUID(), timers: timersOf("given files"), callsignOf: (sessionId) => liveSessionsOf(writer.current()).get(sessionId) })
    await givenFiles.start()
    const releaseGivenFiles = (document: ReturnType<typeof writer.current>): void => {
      givenFiles.reconcile(new Set(liveSessionsOf(document).keys())).catch((error: unknown) => {
        daemonReport("[tend] the staged copies of an archived session's given files could not be discarded:", error)
      })
    }
    releaseGivenFiles(writer.current())
    runtime.own(writer.subscribe(releaseGivenFiles), "services")
    stamp("machine files started")
    const machineMemory = createMachineMemory({
      machine: machineId,
      scope: runtime.scope("services"),
      probe: realMemoryProbe(process.platform),
      cpu: realCpuProbe(process.platform),
      resident: realResidentReader(process.platform),
      systemd: realSystemdUser(process.platform, process.env),
      processes: realProcessLister(process.platform),
      randomId: () => crypto.randomUUID(),
      tell: (sessionId, text) => conversations.tellFromTend(sessionId, text),
      clock: clockOf("machine memory"),
      writer,
      report: daemonReport,
    })
    sessions.wireHeavyCommands(machineMemory.heavy)
    runtime.checkpoint()
    const conversations = createConversationHost({ memory: { wait: machineMemory.starts.wait, launch: machineMemory.sessions.launch }, randomId: () => crypto.randomUUID(), launchEnvironment, scope: runtime.scope("services"),
      turnBegan: (sessionId) => sessions.gate.turnBegan(sessionId),
      personPrompted: (sessionId, words) => sessions.personPrompted(sessionId, words),
      toolsListed: (child, abandon) => sessions.whenToolsListed(child, abandon),
      reprovisionLaunch: (sessionId) => sessions.reprovisionLaunch(sessionId),
      startFailed: (notice) => sessions.startFailed(notice),
      gated: (door) => sessions.gate.covers(door),
      judgeCall: (sessionId, door, call) => sessions.judgeMappedCall(sessionId, door, call),
      gardenRoleOf: (stationId) => sessions.gardenRoleOf(stationId),
      writer,
      timers: timersOf("conversations"),
      mainThread,
      clock: clockOf("conversations"),
      boot: bootIdentity(Date.now(), uptime()),
      socketPath,
      machineId,
      conversationsDirectory: join(stateDirectory, "conversations"),
      files: machineFiles,
      programAdapterBinDirectory: programAdapters.binDirectory,
      startingAgentLifecycle: sessions.conversationStartingAgentLifecycle,
      policy: {
        accounts: agentAccounts,
        programOf: (stationId, programId) => hosting.agentPrograms(stationId).find((program) => program.id === programId),
        modelGate: (stationId) => hosting.modelGate(stationId),
        fenceOf: (stationId, seat) => hosting.fenceOf(stationId, seat),
        seatLadderOf: (stationId, seat) => hosting.seatLadderOf(stationId, seat),
        strategies: () => hosting.handoffStrategies(),
        signedOut: (notice) => sessions.signedOut(notice),
        catalogModelOf: catalogModels({
          stationIds: () => writer.current().stations.map(station => station.id),
          offers: (stationId, program) => hosting.agentPrograms(stationId).some(candidate => candidate.id === program),
          models: (input) => sessions.userVerbs().models(input),
        }),
      },
    })
    for (const unbind of bindAccounts({ accounts: agentAccounts, sessions, conversations, report: daemonReport })) runtime.own(unbind, "services")
    await mainThread.phase("the conversation restore", () => conversations.bootReconcile())
    stamp("conversations reconciled")
    sessions.wireConversations(conversations)

    const snapshotProjections = createDaemonSnapshotProjections({
      machineId,
      documents: writer,
    })
    const { mergedSnapshots } = snapshotProjections
    if (mergedSnapshots !== undefined) {
      runtime.own(() => mergedSnapshots.stop(), "merger")
    }

    const endpointLedgers = machineId === "local" ? createMachineEndpointLedgerOwner({ stateDirectory }) : undefined

    const publicationStateDirectory = await realpath(stateDirectory)
    const publicationAuthority = await mainThread.phase("the source publication authority open", () => openSourcePublicationAuthority({ runtime, stateDirectory: publicationStateDirectory, machineId }))
    const publicationOrigin = machineId === "local" ? undefined : await openSourcePublicationOrigin({ runtime, stateDirectory: publicationStateDirectory, machineId, authority: publicationAuthority })
    stamp("publication authority opened")
    let canActivateOwnMachinePhone = (): boolean => false
    const machineGateway =
      machineId === "local" && linuxRuntimePath !== undefined &&
      linuxDaemonBundlePath !== undefined && linuxArtifactDescriptorPath !== undefined &&
      mergedSnapshots !== undefined
        ? createSshMachineGateway({
            environment: process.env,
            now: realClock.now, timers: timersOf("machine gateway"), randomId: () => crypto.randomUUID(), runtime,
            linuxRuntimePath, linuxDaemonBundlePath, linuxArtifactDescriptorPath,
            stateDirectory, heartbeat, endpointLedgers,
            automaticPhoneActivation: true,
            canActivateMachinePhone: () => canActivateOwnMachinePhone(),
            leaseOpen: () => conversations.leaseOpen(),
          })
        : undefined
    const rearmMachinePhoneAccess = (): void => {
      if (canActivateOwnMachinePhone()) machineGateway?.rearmPhoneAccess()
    }
    const remoteStations = machineGateway === undefined || mergedSnapshots === undefined
      ? undefined
      : createRemoteStationCoordinator({
          randomId: () => crypto.randomUUID(), runtime, gateway: machineGateway,
          clock: clockOf("remote stations"), log: daemonLog,
          carries: { readFile: path => readFile(path), requests: sessions.requests },
          merger: mergedSnapshots, stateDirectory,
          issuePublication: publicationAuthority.issue,
          collectSnapshot: directory => collectStationTransferSnapshot(directory, runtime),
          openOwnershipLedger: ledger => mainThread.phase("the remote machine snapshot read", () => openRemoteOwnershipLedger(ledger)),
          onLinkUp: () => publicationRelay?.rearm(),
        })
    if (remoteStations !== undefined) runtime.own(() => remoteStations.stop())

    let stationLoads: ReturnType<typeof createStationLoadService> | undefined
    const stationChanges = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: clockOf("station changes") })
    const readStationHistory = (input: unknown) => answerStationHistory(stationChanges, input)
    const updateLine = machineId === "local" ? createUpdateLine(createAppUpdates(join(dirname(socketPath), APP_UPDATE_SOCKET), (url, init) => fetch(url, init))) : createRemoteUpdateLine(machineId)
    const logGroups = createLogGroups({ path: daemonLogPathFor(stateDirectory), file: realLogFile })
    const proceduresServed = Promise.withResolvers<ReturnType<typeof buildProcedures>>()
    const isolate = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: timersOf("isolate") })
    const hosting = startStationHosting({ randomId: () => crypto.randomUUID(), timers: timersOf("hosting"), mainThread, recentViews: MAXIMUM_RECENT_STATION_VIEWS, accounts: agentAccounts,
      leaseOpen: () => conversations.leaseOpen(),
      runtime,
      stationsRoot,
      carryRoots,
      modelDiscovery: { discover: (program, cwd, signal) => discoverModelInventory(program, cwd, signal, {
        spawn: (command, options) => Bun.spawn(command, options),
        launchEnvironment,
        files: discoveryFileLeases(join(stateDirectory, "model-discovery"), () => crypto.randomUUID()),
        timers: timersOf("model discovery"),
        groupSignals: hostProcessGroupSignals,
        folderExists: directoryExists,
      }), clock: clockOf("model discovery"), timers: timersOf("model discovery") },
      ...(nativeStationsRoot === undefined ? {} : { nativeStationsRoot }),
      stateDirectory,
      writer,
      sessions,
      rehomeSessions: (from, to) => sessions.moveAll(from, to),
      sendHome: (id, to) => sessions.userVerbs().move(id, to),
      machineId,
      remoteStations,
      changes: stationChanges,
      programs: createProgramPreflight({ timers: timersOf("program preflight"), launchEnvironment,
        launchPath: createProgramAdapterPathPolicy(programAdapters.binDirectory),
      }),
      loadStation: (stationId, input, lease, actor) => {
        if (publicationOrigin) return publicationOrigin.load(stationId, input, lease, actor)
        if (!stationLoads) return Promise.reject(new Error("Station loading is unavailable during startup."))
        return stationLoads.load({ kind: "station", stationId, ...(actor === undefined ? {} : { actor }) }, input, lease)
      },
      readStationHistory: (_stationId, input) => readStationHistory(input),
      readUpdateStatus: async () => updateLine.status(),
      requestUpdate: (verb, input) => verb === "install" ? updateLine.install(input) : updateLine.switch(input),
      readLogGroups: async () => decodeLogGroupListing(await (await proceduresServed.promise)["logs.groups"]!({})),
      ...(stationTypes === undefined ? {} : { readStationTypes: async () => stationTypes }),
      readStationHealth: async () => decodeStationHealthListing(await (await proceduresServed.promise)["stations.health"]!({})),
      isolate,
      servedSnapshots: snapshotProjections.desktop,
      memory: {
        machines: async () => decodeMemoryListing(await (await proceduresServed.promise)["memory.machines"]!({})),
        admission: machineMemory.admission,
      },
      reports: {
        file: (stationId, input) => reports.fileByStation(stationId, input),
        list: async (input) => decodeReportListing(await (await proceduresServed.promise)["reports.list"]!(input)),
      },
      readStationSource: async (_stationId, input) => {
        if (stationLoads) return stationLoads.source(input)
        if (!remoteHosting) throw new Error("Station source reading is unavailable on this daemon.")
        const decoded = decodeTendToolInput("stations.source", input) as StationSourceInput
        const shipped = await remoteHosting.source(decoded.stationId, decoded.files === true ? { files: true } : {})
        if (!shipped) throw new Error(`The source of station "${decoded.stationId}" cannot be read: the owner has not shipped its reading of this tree; reload the station on the owner and ask again.`)
        return { stationId: decoded.stationId, ...shipped }
      },
      ...(mergedSnapshots === undefined ? {} : { machinePins: mergedSnapshots }),
      ...(daemonHostingPollInterval(machineId) === undefined
        ? {}
        : { pollIntervalMs: 0 }),
    })
    runtime.own(() => hosting.stop(), machineId === "local" ? "services" : "hosting")
    containStationFailure = (reason) => hosting.containFailure(reason)
    if (machineId === "local") stationLoads = createStationLoadService({ timers: timersOf("station loads"), runtime, stationsRoot, stateDirectory, hosting, changes: stationChanges,
      verifyPublication: publicationAuthority.verify, remoteExecution: remoteStations !== undefined })
    const publicationRelay = remoteStations && stationLoads ? createSourcePublicationRelay({ pollIntervalMs: 1000, idleIntervalMs: 15_000, runtime, authority: publicationAuthority,
      machines: remoteStations, loads: stationLoads }) : undefined

    const remoteHosting =
      machineId === "local"
        ? undefined
        : startRemoteHostingController({ randomId: () => crypto.randomUUID(), runtime,
            stateDirectory,
            stationsRoot,
            machineId,
            hosting,
            writer,
            changes: stationChanges,
            acceptPublication: publicationAuthority.accept,
            carry: { filesystem: nodeCarryFilesystem, run: carryStepRunner(launchEnvironment), timers: timersOf("carry"), clock: clockOf("carry"), log: (line) => daemonLog.info(line), runDeadlineMs: CARRY_RUN_DEADLINE_MS },
          })
    if (remoteHosting !== undefined) {
      runtime.own(() => remoteHosting.stop())
      publicationOrigin?.wireAuthorityGate(remoteHosting.withPublicationAuthorityGate!)
      publicationOrigin?.wirePublishedGeneration(remoteHosting.publishedGeneration)
    }

    sessions.wireHosting(hosting)

    await mainThread.phase("the source reservation restore", () => restoreDaemonBeforeServing({
      sourcePublications: stationLoads,
      remoteHosting,
    }))
    stamp("source reservations restored")
    await hosting.markStationsBuilding()
    runtime.checkpoint()

    /* The phone gateway (mobile-app-plan.md §3): default placement remains
       the reading daemon's network arm. Remote placement is an explicit,
       separately selected capability; daemon identity does not imply it. */
    /* A persistent machine service may auto-restart after activation has
       published its credential but before the activation intent commits. An
       intent of any shape keeps this ordinary boot inert. The separately
       owned activation probe must prove the new route before that marker can
       be cleared. An arbitrary remote state layout has no managed marker
       custody, so it can still host stations but cannot open a phone door. */
    const machinePhoneAdmission = machineId === "local"
      ? "allowed"
      : stateDirectory !== join(dirname(stateDirectory), "state")
        ? "inert"
        : await machinePhoneCredentialAdmission({ stateDirectory })
    const admittedPhoneHome = machinePhoneAdmission === "inert" ? "off" : phoneHome
    const grantAuthority = machineId !== "local" && stateDirectory === join(dirname(stateDirectory), "state")
      ? await loadMachineGrantAuthority({ installationRoot: dirname(stateDirectory), expectedMachineId: machineId })
      : undefined
    const machineKey =
      machineId === "local" || machinePhoneAdmission === "inert" || grantAuthority === undefined
        ? undefined
        : await readMachineEndpointKey({
            stateDirectory,
            expected: { machineId, installationId: grantAuthority.installationId },
            ownerUid: process.getuid?.(),
          })
    const machineRoute =
      machineKey === undefined
        ? undefined
        : await routeOfMachineEndpointKey(crypto.subtle, machineKey)
    const relayEnvironment = process.env.TEND_RELAY_URL?.trim() ?? ""
    if (relayEnvironment.length > 0 && usableRelayOrigin(relayEnvironment) === undefined) {
      daemonLog.warn(`TEND_RELAY_URL ${JSON.stringify(relayEnvironment)} is not a relay Tend can use; Tend uses the saved or default relay.`)
    }
    const gatewayBind =
      admittedPhoneHome === "local-and-relay"
        ? explicitBindAddress(process.env.TEND_GATEWAY_BIND)
        : undefined
    const gateway =
      admittedPhoneHome !== "off" || machineRoute !== undefined
        ? await createPhoneGateway({
            now: realClock.now, random: secureRandom, randomId: () => crypto.randomUUID(),
            subtle: crypto.subtle,
            timers: timersOf("phone gateway"),
            scope: runtime.scope("services"),
            lan: "off",
            placement: admittedPhoneHome === "off" ? "relay-only" : admittedPhoneHome,
            document: gatewayDocumentAt(stateDirectory),
            ...(gatewayBind === undefined ? {} : { bind: gatewayBind }),
            ...(machineRoute === undefined ? {} : { machineRoute }),
            /* The home link: the outbound line to the Tend relay, so a phone
               reaches this daemon from anywhere. The relay is the app's own; a
               developer points a daemon elsewhere with TEND_RELAY_URL or
               <state>/relay.url. */
            ...(admittedPhoneHome === "off"
              ? {}
              : { relay: { timers: timersOf("relay"), dial: dialWebSocket, log: daemonLog, url: await relayUrlForStateDirectory(stateDirectory, process.env), onRelayConnected: rearmMachinePhoneAccess } }),
            ...(machineId !== "local" ? {} : { machineLines: async () => {
              const document = await gatewayDocumentAt(stateDirectory).load()
              const home = document.home
              if (home === undefined || remoteStations === undefined || endpointLedgers === undefined || machineGateway === undefined) return []
              const confirmed = new Set(machineGateway.status(document).machines.filter(machine => machine.state === "confirmed").map(machine => machine.machineId))
              const ledger = await endpointLedgers.forInstallation(home.id)
              return machinePhoneCatalog({
                installationId: home.id,
                relayUrl: document.relayUrl ?? await relayUrlForStateDirectory(stateDirectory, process.env),
                intents: ledger.entries().filter(intent => confirmed.has(intent.machineId)),
                bindingFor: async intent => {
                  const route = recordedRouteOf(intent)
                  if (route === undefined) return undefined
                  return remoteStations.clientForMachine(intent.machineId)?.readMachineSealBinding?.({
                    version: 1, machineId: intent.machineId, installationId: intent.installationId, machineRouteId: route,
                  })
                },
              })
            } }),
            ...(machineId !== "local" || machineGateway === undefined ? {} : { grantConvergence: machineGateway }),
          }).catch((error: unknown) => {
            if (!(error instanceof GatewayDocumentRefused)) throw error
            daemonLog.error(error.message)
            return undefined
          })
        : undefined
    if (machineGateway !== undefined && gateway !== undefined) {
      canActivateOwnMachinePhone = () => {
        const status = gateway.status()
        return status.enabled && status.away?.state === "connected"
      }
      machineGateway.setHomeGrantLease(gateway.withHomeGrantLease)
      remoteStations?.rearm("phone door")
      rearmMachinePhoneAccess()
    }

    const machineGrants = grantAuthority === undefined ? undefined : await createMachineGrantOwner({
      scope: runtime.scope("services"), stateDirectory, machineId,
      installationId: grantAuthority.installationId,
      capabilityDigest: grantAuthority.capabilityDigest,
      onCommitted: projection => gateway?.replaceMachineGrantVerifier(projection),
      write: (path, text) => writeOwnerFile(path, text, 0o600),
    })
    if (gateway !== undefined && machineGrants !== undefined) gateway.replaceMachineGrantVerifier(machineGrants.current())

    if (remoteStations !== undefined) {
      const stopWatchingSignIn = watchSignIn({
        directory: googleCloudConfigDirectory(process.env, homedir()),
        entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES,
        watch: fileSystemDirectoryWatch,
        timers: timersOf("sign-in watch"),
        fingerprint: fileSystemFingerprint,
        onSignIn: () => remoteStations.rearm("sign-in"),
        report: daemonReport,
      })
      runtime.own(async (reason) => stopWatchingSignIn(reason))
    }

    const composer = {
      note: (model: ModelRef) =>
        writer.writeIfChanged((document) => noteRecentModel(document, model)).then(() => undefined),
    }

    const pageFilters = await openPageFilters({ path: join(stateDirectory, "page-filters.json"), files: nodePageFiltersFiles, scope: runtime.scope("services") })
    runtime.own(() => pageFilters.close(), "services")
    const paletteHistory = await openPaletteHistory({ path: join(stateDirectory, "palette-history.json"), files: nodePaletteHistoryFiles, scope: runtime.scope("services"), clock: realClock, limit: PALETTE_HISTORY_BOUNDS.runs })
    runtime.own(() => paletteHistory.close(), "services")
    const traces = createTraceCapture({ scope: runtime.scope("services") })
    const proxiedMcp = createProxiedMcp({
      machine: machineId,
      servers: () => writer.current().agents?.proxied ?? {},
      secrets: process.platform === "darwin" ? openMacKeychain(runSecurity) : openSecretFiles(join(stateDirectory, "proxied-mcp")),
      fetch: (input, init) => fetch(input, init),
      randomKey: () => crypto.randomUUID(),
      redirectUrl: PROXIED_REDIRECT_URL,
      clientVersion: TEND_BUILD_ID,
    })
    const proxied = createProxiedProcedures({
      proxied: proxiedMcp,
      sessions,
      pinned: () => pinnedToolsOf(writer.current().agents?.proxied ?? {}),
    })
    const agents = createAgentSettings({
      proxied: proxiedMcp,
      machine: machineId,
      writer,
      stations: {
        ...sessions.userVerbs(),
        seatsOf: (stationId) => hosting.seatsOf(stationId),
        programForPreview: ({ stationId, program }) => hosting.agentPrograms(stationId).find(candidate => candidate.id === program),
      },
      accounts: agentAccounts,
      probes: conversations,
    })
    const sessionFiles = createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) })
    sessions.wireFiles(sessionFiles)
    const downloads = machineId !== "local" ? undefined : createDownloads({
      scope: runtime.scope("services"),
      root: join(homedir(), "Downloads", "Tend"),
      statePath: join(stateDirectory, "downloads.json"),
      io: nodeDownloadsIo,
      timers: timersOf("downloads"),
      now: realClock.now,
      randomId: () => crypto.randomUUID(),
      report: daemonReport,
      inform,
      sources: () => [
        localDownloadSource({ given: givenFiles, io: nodeDownloadsIo }),
        ...(remoteStations?.machineIds() ?? []).map((remoteMachine) => remoteDownloadSource({ machine: remoteMachine, io: nodeDownloadsIo,
          rpc: (name, input, options) => {
            const client = remoteStations?.clientForMachine(remoteMachine)
            if (client === undefined) return Promise.reject(new Error(`${remoteMachine} is out of reach.`))
            return client.rpc(name, input, options)
          } })),
      ],
    })
    await downloads?.start()
    const agentToolInputs = agentToolInputsOf({
      surfaceOf: sessions.toolSurfaceOf,
      actionToolsRevision: hosting.actionToolsRevision,
      snapshots: snapshotProjections.desktop,
    })
    const localProcedures = buildProcedures({
      sessions,
      agentToolInputs,
      savedPrograms: { isolate, clock: realClock, report: daemonReport },
      agents,
      proxied,
      diagnostics: { logPath: daemonLog.path, traces: () => traces.read() },
      loadStation: input => {
        if (!stationLoads) return Promise.reject(new Error("Remote station loading is not supported yet."))
        return stationLoads.load({ kind: "user" }, input)
      },
      readStationSource: input => {
        if (!stationLoads) return Promise.reject(new Error("Station source reading is unavailable on this daemon."))
        return stationLoads.source(input)
      },
      readStationHistory,
      composer,
      pageFilters,
      paletteHistory,
      machineFiles,
      givenFiles,
      ...(downloads === undefined ? {} : { downloads }),
      sessionFiles,
      drawStation: (stationId, view) => hosting.drawStation(stationId, view),
      actionTools: (audience) => hosting.actionTools(audience),
      stationActions: () => hosting.localStationActions(),
      startAction: (stationId, action, input, start) =>
        hosting.invokeAction(stationId, action, input, undefined, start),
      pressAction: (stationId, action, input, page) =>
        hosting.invokeAction(stationId, action, input, undefined, undefined, { page }),
      reloadStation: (stationId, expectedFingerprint, retainedInvocationId) =>
        hosting.reload(stationId, expectedFingerprint, retainedInvocationId),
      releaseMachinePin: (stationId) => hosting.releaseMachinePin(stationId),
      restartStation: (stationId) => hosting.restart(stationId),
      sendStationHome: (stationId) => hosting.sendHome(stationId),
      stations: {
        directory: stationsRoot,
        list: async () => hosting.stations(),
        customize: (name) => hosting.customizeStation(name),
        configure: (name, values) => hosting.configureStation(name, values),
      },
      credentials: {
        machine: machineId,
        list: () => hosting.credentials(),
        enter: (input) => hosting.enterCredential(input),
      },
      remoteHosting,
      ...(gateway === undefined || admittedPhoneHome === "off" ? {} : { gateway }),
      ...(machineGrants === undefined || gateway === undefined ? {} : { machineGrants: { owner: machineGrants, gateway } }),
      connections: {
        rearm: (reason) => {
          remoteStations?.rearm(reason)
          gateway?.rearm(reason)
          publicationRelay?.rearm()
        },
      },
      updates: { commit: lease => conversations.commitUpdate(lease) },
      updateLine,
      ...(stationTypes === undefined ? {} : { stationTypes }),
      reports,
      logGroups: { machine: machineId, groups: logGroups },
      stationHealth: { machine: machineId, read: () => hosting.health() },
      openAsks: { machine: machineId, read: () => openAskSessionsOf(writer.current()) },
      memory: machineMemory,
    })
    const localActionResolver = makeActionProcedureResolver(
      hosting.invokeAction,
    )
    const routedProcedures =
      remoteStations !== undefined && mergedSnapshots !== undefined
        ? createRemoteProcedureRouter({
            local: localProcedures,
            localAction: localActionResolver,
            view: mergedSnapshots,
            remote: remoteStations,
            localFacts: hosting.declaredFacts,
            admitAgentAction: hosting.admitRemoteAgentAction,
            admitAgentMail: remoteAgentMailAdmission(sessions),
            admitInstallationRead: installationReadAdmission(sessions),
            agentDiscovery: { project: agentActionProjection(sessions), clock: realClock },
          })
        : undefined
    if (routedProcedures !== undefined && mergedSnapshots !== undefined) {
      sessions.wireTendiesElsewhere((id) => mergedSnapshots.current().stations.some((station) => station.sessions.some((session) => session.id === id)))
    }
    const homeMail = machineId === "local"
      ? undefined
      : createHomeMailOutbox({ machine: machineId, timers: timersOf("home mail"), randomId: () => crypto.randomUUID() })
    const servedProcedures = routedProcedures?.procedures ?? (homeMail === undefined ? localProcedures : {
      ...localProcedures,
      ...homeMail.procedures,
      "sessions.send": routeMailHome({
        local: localProcedures["sessions.send"]!,
        sessions: () => referableSessions(writer.current()),
        admitAgentMail: remoteAgentMailAdmission(sessions),
        outbox: homeMail,
      }),
    })
    if (routedProcedures !== undefined && remoteStations !== undefined && mergedSnapshots !== undefined) {
      startHomeMailCourier({
        scope: runtime.scope("services"),
        timers: timersOf("home mail courier"),
        machines: remoteStations,
        deliver: homeMailDelivery({
          sessions: () => [...rosterSessions(mergedSnapshots.current()), ...referableSessions(writer.current())],
          senderOf: (sessionId, machineId) => rosterSender(mergedSnapshots, sessionId, machineId),
          send: routedProcedures.procedures["sessions.send"]!,
        }),
        report: daemonReport,
      })
    }
    proceduresServed.resolve(servedProcedures)

    const updates = createUpdateHolds({
      conversations,
      remote: remoteStations ?? NO_REMOTE_OPERATIONS,
      deploys: machineGateway ?? NO_DEPLOYS,
      onCommittedClose: () => {
        daemonLog.info(`Installed update hold closed; draining the old daemon with ${describeWaiting(updates.waiting())}.`)
        queueMicrotask(() => { void daemonShutdown().catch(reportShutdownFailure) })
      },
    })
    draining = () => `draining with ${describeWaiting(updates.waiting())}.`
    let machineGatewayReady = false
    const server = await startDaemonServer({
      randomId: () => crypto.randomUUID(),
      mainThread,
      clock: { now: () => performance.now(), ...timersOf("server") },
      attachmentBackend: createAttachmentPty({ sleep: (milliseconds) => Bun.sleep(milliseconds), randomId: () => crypto.randomUUID(), launchEnvironment }),
      ...(machineGrants === undefined ? {} : { machineGrants }),
      machineSealBinding: () => {
        if (!machineGatewayReady || machineKey === undefined || machineRoute === undefined || gateway === undefined || !gateway.status().enabled) return undefined
        const fingerprint = gateway.status().fingerprint
        if (fingerprint === null) return undefined
        return { version: 1, machineId, installationId: machineKey.installationId, machineRouteId: machineRoute, fingerprint }
      },
      conversationPager,
      scope: runtime.scope("services"),
      socketPath,
      traces,
      ...(publicationOrigin === undefined ? {} : { publicationRpc: publicationOrigin.dispatch }),
      ...(machineId === "local" ? {} : { registerPublicationOwner: publicationAuthority.registerOwner }),
      ...(artifactGeneration === undefined ? {} : { artifactGeneration }),
      writer,
      snapshots: snapshotProjections.desktop,
      gatewaySnapshots: snapshotProjections.phone,
      subscribeToolChanges: sessions.subscribeToolChanges,
      subscribeRelists: sessions.subscribeRelists,
      agentToolInputs,
      procedures: servedProcedures,
      views: {
        get: (stationId, fingerprint) => {
          if (mergedSnapshots?.stationIsAmbiguous(stationId)) return undefined
          return (
            hosting.views.get(stationId, fingerprint) ??
            remoteStations?.views.get(stationId, fingerprint)
          )
        },
      },
      gatewayViews: {
        get: (stationId, fingerprint) =>
          mergedSnapshots?.stationIsAmbiguous(stationId) ? undefined : hosting.views.get(stationId, fingerprint),
      },
      conversations,
      updates,
      ...(mergedSnapshots !== undefined && remoteStations !== undefined
        ? {
            refuseConversationStream: (sessionId: string) =>
              mergedSnapshots.sessionIsAmbiguous(sessionId),
            conversationStreamProxy: async (sessionId: string, scope: DaemonScope) => {
              const machineId = mergedSnapshots.machineForSession(sessionId)
              if (machineId === undefined || machineId === "local") {
                return undefined
              }
              return remoteStations
                .clientForMachine(machineId)
                ?.openConversationStream(sessionId, scope)
            },
          }
        : {}),
      resolveAgent: (token) => sessions.resolveAgent(token),
      agentBridgeClosed: (child) => sessions.noteBridgeClosed(child),
      resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
      resolveProcedure:
        routedProcedures?.resolveProcedure ?? localActionResolver,
      proxiedProcedure: proxied.resolve,
    })
    await socketEndpoint.capture()
    stamp("server listening")
    runtime.checkpoint()
    const stationsLive = reconcileStationsAfterServing({
      scope: runtime.scope("services"),
      timers: timersOf("station reconcile"),
      backoff: schedulerRetryBackoff(),
      hosting,
      sessions,
      onLive: () => {
        stamp("local hosting pass done")
        publicationRelay?.start()
      },
      onFailure: (error) => {
        daemonLog.error("Boot: the first station pass failed; stations stay building and the pass retries.", error)
        publicationRelay?.start()
      },
    })
    if (gateway !== undefined) await gateway.open(server.arm)
    machineGatewayReady = true
    runtime.checkpoint()
    const machineEndpoint =
      machineKey === undefined || gateway === undefined
        ? undefined
        : await openMachineEndpoint({
            clock: clockOf("machine endpoint"),
            scope: runtime.scope("services"),
            relayUrl: await relayUrlForStateDirectory(stateDirectory, process.env),
            dial: dialWebSocket,
            log: daemonLog,
            openSealedPipe: gateway.openSealedPipe,
            key: machineKey,
            subtle: crypto.subtle,
          })
    runtime.checkpoint()
    hosting.startPolling()
    runtime.checkpoint()

    const bootRevive = (async () => {
      if (await stationsLive !== "live") return
      conversations.armReleasedReturns()
      await startBootRevive(runtime, {
        clock: clockOf("boot revive"),
        document: writer.current(),
        machineId,
        stands: standsIn(() => writer.current(), machineId),
        revive: (id) => mainThread.phase(`the boot revive of "${id}"`, () => sessions.userVerbs().reviveForTend(id, { then: "continue" })),
      })
    })().catch((error: unknown) => daemonLog.error("The boot revive sweep failed.", error))
    runtime.own(() => bootRevive.then(() => undefined), "services")

    return {
      writer,
      sessions,
      conversations,
      mergedSnapshots,
      remoteStations,
      remoteHosting,
      hosting,
      server,
      gateway,
      machineEndpoint,
    }
  },
})

try {
  await boot
  runtime.checkpoint()
  daemonLog.info("Tend daemon ready.")
  if (machineId === "local") {
    const configDirectory = dirname(stationsRoot)
    const packagedTypes = nativeStationsRoot === undefined ? undefined : packagedStationTypesDirectory(nativeStationsRoot)
    const skip = stationTypesInstallSkipReason(configDirectory)
    if (packagedTypes !== undefined && existsSync(packagedTypes)) {
      try {
        daemonLog.info(installPackagedStationTypes({ fs: nodeStationTypesFs, packaged: packagedTypes, configDirectory, build: TEND_BUILD_ID }))
      } catch (error) {
        daemonLog.warn("Station types were not installed.", error)
      }
    } else if (skip !== null) {
      daemonLog.info(skip)
    } else {
      try {
        const installer = fileURLToPath(
          new URL("../../../../tooling/build/install-station-types.ts", import.meta.url),
        )
        const child = startOwnedSubprocess(runtime, () => Bun.spawn(
          [process.execPath, "run", installer, configDirectory],
          { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
        ))
        void child.exited.then(
          (code) =>
            daemonLog.info(
              code === 0
                ? installedStationTypesSentence(configDirectory)
                : `Station types were not installed (installer exited ${code}).`,
            ),
          (error: unknown) => daemonLog.warn("The station types installer could not be observed.", error),
        )
      } catch (error) {
        daemonLog.warn("Station types were not installed.", error)
      }
    }
  }
} catch (error) {
  if (isDaemonStartupInterrupted(error)) await daemonShutdown()
  else fatal(error, "startup failure")
}
