/**
 * The daemon's entry: parse the shell's argv, restore the state document,
 * serve the wire, and let the next daemon retire this one (§12).
 *
 * A local daemon keeps state beside its socket — 0.1.7's paths, kept so the
 * cutover handshake can retire the installed daemon. A remote daemon may name
 * a persistent `--state-directory` while retaining its stable runtime socket;
 * omission preserves the old direct-launch layout. The shell also passes
 * `--stations-directory` (and legacy flags this entry ignores); hosting reads
 * it when discovery lands.
 */

import { createDaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"
import { createDaemonLog, daemonLog, daemonLogPathFor } from "../runtime/daemon-log"
import { startOwnedSubprocess } from "../runtime/disposable-subprocess"
import { createTraceCapture } from "../runtime/trace-capture"
import { realClock, realTimers } from "../runtime/timers"
import { discoverModelRows } from "../conversations/managed-model-discovery"
import { noteRecentModel, type ModelRef } from "../sessions/composer-recents"
import { dirname, join } from "node:path"
import { realpath } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { uptime } from "node:os"
import { bootIdentity, hostProcessGroupSignals } from "../conversations/process-groups"

import { cliLaunchForThisProcess } from "../../../cli/src/cli-launch"
import { startStationHosting } from "../stations/station-hosting"
import { createProgramPreflight } from "../stations/program-preflight"
import { repairStation } from "../stations/station-repair"
import { createStationLoadService } from "../stations/station-load"
import { answerStationHistory, createStationChangeLog } from "../stations/station-change-log"
import { openSourcePublicationAuthority, openSourcePublicationOrigin, createSourcePublicationRelay } from "../machines/remote-source-publication-relay"
import { collectStationTransferSnapshot } from "../stations/station-discovery"
import { claimDaemonLock } from "./daemon-lock"
import {
  stationTypesInstallSkipReason,
  installedStationTypesSentence,
} from "../stations/install-station-types-plan"
import {
  daemonHostingPollInterval,
  reconcileDaemonBeforeServing,
} from "./daemon-boot"
import { isDaemonMachineId, isRemoteMachineId } from "../machines/machine-id"
import { openMachineEndpoint } from "../machines/machine-endpoint"
import { loadMachineEndpointCredential } from "../machines/machine-endpoint-credential"
import {
  bootDaemonWithRollback,
  createDaemonShutdown,
  createPublishedEndpointOwner,
  installFatalHandlers,
  isDaemonStartupInterrupted,
  type DaemonShutdown,
} from "./daemon-sidecar-lifecycle"
import { startBootRevive } from "./boot-revive"
import { startDaemonServer } from "../transport/daemon-server"
import { createDaemonSnapshotProjections } from "../state/daemon-snapshot-projections"
import {
  createPhoneGateway,
  gatewayDocumentAt,
  explicitBindAddress,
} from "../phone/phone-gateway"
import { phoneHomePlacement } from "../phone/phone-home-placement"
import { resolvePhoneApp } from "../phone/phone-app"
import { EMBEDDED_PHONE_APP } from "../phone/phone-app.embedded"
import { captureRemoteArtifactGeneration } from "../machines/artifact-generation-capture"
import {
  supervisingPidFromArgument,
  watchSupervisingProcess,
} from "./daemon-supervisor"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"
import {
  assertEmbeddedProgramAdapterSources,
  createProgramAdapterPathPolicy,
  materializeProgramAdapters,
} from "../agents/source"
import { createConversationPager } from "../conversations/conversation-pages"
import { createConversationHost } from "../conversations/conversation-host"
import { openAgentAccounts } from "../conversations/agent-accounts"
import { createAgentSettings } from "../conversations/agent-settings"
import { createMachineFileStore } from "../machines/machine-files"
import { createSessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { openGrantJournal } from "../sessions/grant-journal"
import { startRemoteHostingController } from "../machines/remote-hosting"
import {
  createRemoteStationCoordinator,
  createSshMachineGateway,
} from "../machines/remote-stations"
import { createRemoteProcedureRouter } from "../machines/remote-routing"
import { openStateWriter, prepareStateDirectory } from "../state/state-writer"
import { migratePreRenameLayout, stationsRootAfterRename } from "../state/station-layout-migration"
import { relayUrlForStateDirectory } from "../phone/relay-url"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeTendToolInput, type StationSourceInput } from "../../../../packages/tend/src/index"
import { decodeHeartbeatPolicy } from "../../../../packages/protocol/src/connection-state"

/* The process-level owner of every defect nobody caught, installed before
   anything can throw. Until bootstrap builds the shutdown it can only log and
   leave; afterwards a fatal drains exactly as a signal does, exit status 1. */
let shutdown: DaemonShutdown | undefined
const fatal = installFatalHandlers({
  process,
  log: (message, detail) => daemonLog.error(message, detail),
  shutdown: () => shutdown,
  exit: (code) => process.exit(code),
})

/* Arc D ships the exact tested Pi-extension bytes inside this executable;
   it does not mutate or place files into an installed program profile. */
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
  /* A LaunchAgent or remote unit written before the station rename passes the old
     flag; it names the same root. Both at once name two roots. */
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

/** The heartbeat every connection keeps: 5 s and dead at 4 misses unless
 *  the shell's settings say otherwise (`--heartbeat-interval-ms`,
 *  `--heartbeat-misses`); a value outside its bounds refuses to boot. */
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

/* The diagnostic sink, bound to the state directory now that it is known.
   The shell already points stderr at this file; a direct launch gets the
   file and its terminal both. */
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
  stopOwners: runtime.dispose,
  removeLock: lockEndpoint.removeIfOwned,
  removeSocket: socketEndpoint.removeIfOwned,
  report: (error) => daemonLog.error("Shutdown did not finish cleanly.", error),
  exit: (code) => {
    daemonLog.info(`Tend daemon exiting ${code}.`)
    process.exit(code)
  },
})
shutdown = daemonShutdown
/* The shutdown reports each owner's drain failure itself; a rejection here
   means the drain could not run at all, and rule B keeps that from
   vanishing: it is logged, and the signal owner has nothing further to do. */
const reportShutdownFailure = (error: unknown) => daemonLog.error("Shutdown did not run.", error)
process.once("SIGTERM", () => {
  daemonLog.info("SIGTERM received; draining.")
  void daemonShutdown().catch(reportShutdownFailure)
})
process.once("SIGINT", () => {
  daemonLog.info("SIGINT received; draining.")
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
    const artifactGeneration =
      artifactManifestPath === undefined
        ? undefined
        : await captureRemoteArtifactGeneration(artifactManifestPath)
    runtime.checkpoint()

    /* Ownership first. Opening the state document has side effects — a
       migration, a boot from a kept generation, a quarantine, and the
       commit that records whichever happened — and every one of them
       belongs to the daemon that owns this state directory. A second
       instance racing a live one must be refused before it can touch the
       file, not after it has rewritten it (CS-05 review). The directory
       itself comes first: a direct launch's lock lives inside it. */
    await prepareStateDirectory(stateDirectory)
    await claimDaemonLock({
      path: lockPath,
      document: {
        version: 1,
        pid: process.pid,
        uid: process.getuid?.() ?? 0,
      },
    })
    await lockEndpoint.capture()
    runtime.checkpoint()

    const movedToStationNames = await migratePreRenameLayout(stateDirectory)
    if (movedToStationNames.length > 0) daemonLog.info("Moved state written before the station rename to station names.", { moved: movedToStationNames })
    runtime.checkpoint()

    const writer = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory,
      /* A publication handoff defect is a daemon defect, not the write's:
         the same fatal path as any uncaught throw, drained and exit 1. */
      onPublicationFailure: (error) => fatal(error, "state publication defect"),
    })
    runtime.checkpoint()

    const programAdapters = await materializeProgramAdapters({
      stateDirectory,
      cliLaunch: cliLaunchForThisProcess(),
    })
    runtime.checkpoint()

    const conversationPager = createConversationPager()
    runtime.own(() => conversationPager.close(), "services")
    const grantStore = await openSessionGrantStore({ path: join(stateDirectory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ path: join(stateDirectory, "grant-calls.json") })
    const agentAccounts = await openAgentAccounts({ spawn: (argv, options) => Bun.spawn(argv, options), environment: process.env, randomId: () => crypto.randomUUID(), stateDirectory, scope: runtime.scope("services"), timers: realTimers, clock: realClock })
    const sessions = createSessionHost({
      randomId: () => crypto.randomUUID(),
      clock: { now: realClock.now, timers: realTimers },
      conversationPager,
      grantStore,
      grantJournal,
      scope: runtime.scope(machineId === "local" ? "services" : "sessions"),
      writer,
      socketPath,
      machineId,
      programAdapterBinDirectory: programAdapters.binDirectory,
    })

    /* The conversation host, beside the terminal registry: pi children as
       direct daemon children (chat-surface plan §5). A fresh daemon has no
       children, so every conversation record claiming alive is reconciled
       to resting before the wire opens. */
    const machineFiles = createMachineFileStore({
      scope: runtime.scope("services"),
      machineId,
      directory: join(stateDirectory, "files"),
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
    runtime.checkpoint()
    const conversations = createConversationHost({ randomId: () => crypto.randomUUID(), environment: () => process.env, scope: runtime.scope("services"),
      writer,
      timers: realTimers,
      clock: realClock,
      boot: bootIdentity(Date.now(), uptime()),
      socketPath,
      machineId,
      conversationsDirectory: join(stateDirectory, "conversations"),
      files: machineFiles,
      programAdapterBinDirectory: programAdapters.binDirectory,
      policy: {
        accounts: agentAccounts,
        programOf: (stationId, programId) => hosting.agentPrograms(stationId).find((program) => program.id === programId),
        strategies: () => hosting.handoffStrategies(),
      },
    })
    await conversations.bootReconcile()
    sessions.wireConversations(conversations)

    const snapshotProjections = createDaemonSnapshotProjections({
      machineId,
      documents: writer,
    })
    const { mergedSnapshots } = snapshotProjections
    if (mergedSnapshots !== undefined) {
      runtime.own(() => mergedSnapshots.stop(), "merger")
    }

    const publicationStateDirectory = await realpath(stateDirectory)
    const publicationAuthority = await openSourcePublicationAuthority({ runtime, stateDirectory: publicationStateDirectory, machineId })
    const publicationOrigin = machineId === "local" ? undefined : await openSourcePublicationOrigin({ runtime, stateDirectory: publicationStateDirectory, machineId, authority: publicationAuthority })
    const remoteStations =
      machineId === "local" &&
      linuxRuntimePath !== undefined &&
      linuxDaemonBundlePath !== undefined &&
      linuxArtifactDescriptorPath !== undefined &&
      mergedSnapshots !== undefined
        ? createRemoteStationCoordinator({
            runtime,
            gateway: createSshMachineGateway({
              timers: realTimers,
              runtime,
              linuxRuntimePath,
              linuxDaemonBundlePath,
              linuxArtifactDescriptorPath,
              stateDirectory,
              heartbeat,
            }),
            merger: mergedSnapshots,
            stateDirectory,
            issuePublication: publicationAuthority.issue,
            collectSnapshot: (directory) => collectStationTransferSnapshot(directory, runtime),
            onLinkUp: () => publicationRelay?.rearm(),
          })
        : undefined
    if (remoteStations !== undefined) {
      runtime.own(() => remoteStations.stop())
    }

    let stationLoads: ReturnType<typeof createStationLoadService> | undefined
    /* The change log (WC-08): the owner writes it as a replacement or reload
       activates; a hosting daemon adopts what the owner ships with host.sync. */
    const stationChanges = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: realClock })
    const readStationHistory = (input: unknown) => answerStationHistory(stationChanges, input)
    const hosting = startStationHosting({
      runtime,
      stationsRoot,
      modelDiscovery: { discover: (program, cwd, signal) => discoverModelRows(program, cwd, signal, {
        spawn: (command, options) => Bun.spawn(command, options),
        environment: process.env,
        timers: realTimers,
        groupSignals: hostProcessGroupSignals,
      }), clock: realClock, timers: realTimers },
      ...(nativeStationsRoot === undefined ? {} : { nativeStationsRoot }),
      stateDirectory,
      writer,
      sessions,
      rehomeSessions: (from, to) => sessions.moveAll(from, to),
      machineId,
      remoteStations,
      changes: stationChanges,
      /* The check searches the PATH every launch inherits and refuses the one
         the launch policy refuses, so it never calls a launch healthy that the
         spawn will turn away. */
      programs: createProgramPreflight({
        path: process.env.PATH,
        launchPath: createProgramAdapterPathPolicy(programAdapters.binDirectory),
      }),
      loadStation: (stationId, input, lease, actor) => {
        if (publicationOrigin) return publicationOrigin.load(stationId, input, lease, actor)
        if (!stationLoads) return Promise.reject(new Error("Station loading is unavailable during startup."))
        return stationLoads.load({ kind: "station", stationId, ...(actor === undefined ? {} : { actor }) }, input, lease)
      },
      readStationHistory: (_stationId, input) => readStationHistory(input),
      /* The owner reads its root; a hosting daemon answers from what the
         owner shipped with the tree. */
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
    if (machineId === "local") stationLoads = createStationLoadService({ runtime, stationsRoot, stateDirectory, hosting, changes: stationChanges,
      verifyPublication: publicationAuthority.verify, remoteExecution: remoteStations !== undefined })
    const publicationRelay = remoteStations && stationLoads ? createSourcePublicationRelay({ runtime, authority: publicationAuthority,
      machines: remoteStations, loads: stationLoads }) : undefined

    const remoteHosting =
      machineId === "local"
        ? undefined
        : startRemoteHostingController({ runtime,
            stateDirectory,
            stationsRoot,
            machineId,
            hosting,
            writer,
            changes: stationChanges,
            acceptPublication: publicationAuthority.accept,
          })
    if (remoteHosting !== undefined) {
      runtime.own(() => remoteHosting.stop())
      publicationOrigin?.wireAuthorityGate(remoteHosting.withPublicationAuthorityGate!)
      publicationOrigin?.wirePublishedGeneration(remoteHosting.publishedGeneration)
    }

    /* Hosting IS the port (§6): move legality, arrivals and the session
       lifecycle hooks all read the same activations. */
    sessions.wireHosting(hosting)

    /* Boot reconciliation, before the wire opens: local discovery and durable
       remote declarations publish an honest first snapshot while network
       convergence remains owned by the same host in the background. */
    await reconcileDaemonBeforeServing({
      sourcePublications: stationLoads,
      remoteHosting,
      hosting,
      sessions,
    })
    // Complete one bounded recovery attempt before opening the local wire so
    // exact historical replays cannot race the authority gate. An offline peer
    // remains a reported/background retry and does not prevent daemon startup.
    await publicationRelay?.pollOnce().catch(() => undefined)
    publicationRelay?.start()
    runtime.checkpoint()

    /* The phone gateway (mobile-app-plan.md §3): default placement remains
       the reading daemon's network arm. Remote placement is an explicit,
       separately selected capability; daemon identity does not imply it. */
    const machineCredential =
      machineId === "local"
        ? undefined
        : await loadMachineEndpointCredential({
            stateDirectory,
            expectedMachineId: machineId,
          })
    const gatewayBind =
      phoneHome === "local-and-relay"
        ? explicitBindAddress(process.env.TEND_GATEWAY_BIND)
        : undefined
    const gateway =
      phoneHome !== "off" || machineCredential !== undefined
        ? await createPhoneGateway({
            timers: realTimers,
            scope: runtime.scope("services"),
            placement: phoneHome === "off" ? "relay-only" : phoneHome,
            document: gatewayDocumentAt(stateDirectory),
            ...(gatewayBind === undefined ? {} : { bind: gatewayBind }),
            phoneApp: resolvePhoneApp({ env: process.env, embedded: EMBEDDED_PHONE_APP }),
            /* The route a phone's proof must name on this machine's own
               relay route (LD-10a): the machine credential's, never a
               request's. */
            ...(machineCredential === undefined ? {} : { machineRoute: machineCredential.machineRouteId }),
            /* The home link: the outbound line to the Tend relay, so a phone
               reaches this daemon from anywhere. The relay is the app's own; a
               developer points a daemon elsewhere with TEND_RELAY_URL or
               <state>/relay.url. */
            ...(phoneHome === "off"
              ? {}
              : { relay: { url: await relayUrlForStateDirectory(stateDirectory) } }),
          })
        : undefined

    const composer = {
      note: (model: ModelRef) =>
        writer.writeIfChanged((document) => noteRecentModel(document, model)).then(() => undefined),
    }

    /* The bounded trace ring (TEL-01): the wire records a carried request's
       stages here; `tend diagnose` exports it through `diagnostics.read`. */
    const traces = createTraceCapture({ scope: runtime.scope("services") })
    const agents = createAgentSettings({
      machine: machineId,
      writer,
      stations: sessions.userVerbs(),
      accounts: agentAccounts,
    })
    const localProcedures = buildProcedures({
      sessions,
      agents,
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
      machineFiles,
      drawStation: (stationId, view) => hosting.drawStation(stationId, view),
      actionTools: (audience) => hosting.actionTools(audience),
      stationActions: () => hosting.localStationActions(),
      startAction: (stationId, action, input, program) =>
        hosting.invokeAction(stationId, action, input, undefined, { program }),
      reloadStation: (stationId, expectedFingerprint, retainedInvocationId) =>
        hosting.reload(stationId, expectedFingerprint, retainedInvocationId),
      releaseMachinePin: (stationId) => hosting.releaseMachinePin(stationId),
      stations: {
        directory: stationsRoot,
        list: async () => hosting.stations(),
        customize: (name) => hosting.customizeStation(name),
        configure: (name, values) => hosting.configureStation(name, values),
        repair: (name) => repairStation({ hosting, sessions }, name),
      },
      credentials: {
        machine: machineId,
        list: () => hosting.credentials(),
        enter: (input) => hosting.enterCredential(input),
      },
      remoteHosting,
      ...(gateway === undefined || phoneHome === "off" ? {} : { gateway }),
      connections: {
        rearm: (reason) => {
          remoteStations?.rearm(reason)
          gateway?.rearm(reason)
          publicationRelay?.rearm()
        },
      },
      updates: { commit: lease => conversations.commitUpdate(lease) },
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
          })
        : undefined

    let machineGatewayReady = false
    const server = await startDaemonServer({
      randomId: () => crypto.randomUUID(),
      clock: { now: () => performance.now(), timers: realTimers },
      machineSealBinding: () => {
        if (!machineGatewayReady || machineCredential === undefined || gateway === undefined || !gateway.status().enabled) return undefined
        const fingerprint = gateway.status().fingerprint
        if (fingerprint === null) return undefined
        return { version: 1, machineId, installationId: machineCredential.installationId, machineRouteId: machineCredential.machineRouteId, fingerprint }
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
      procedures: routedProcedures?.procedures ?? localProcedures,
      views: {
        get: (stationId, fingerprint) => {
          if (mergedSnapshots?.stationIsAmbiguous(stationId)) return undefined
          return (
            hosting.views.get(stationId, fingerprint) ??
            remoteStations?.views.get(stationId, fingerprint)
          )
        },
      },
      conversations,
      prepareUpdate: signal => conversations.prepareUpdate(signal, 30_000),
      ...(machineId === "local" ? {} : { prepareForcedUpdate: (signal: AbortSignal) => conversations.prepareForcedUpdate(signal) }),
      onCommittedUpdateClose: () => {
        daemonLog.info("Installed update hold closed; draining the old daemon.")
        queueMicrotask(() => { void daemonShutdown().catch(reportShutdownFailure) })
      },
      /* The reading daemon's relay (chat-surface S10): a remote session's
         stream is the hosting daemon's, piped whole. */
      ...(mergedSnapshots !== undefined && remoteStations !== undefined
        ? {
            /* A collision is refused before EITHER side answers — the
               local-first route must not short-circuit the guard. */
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
      resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
      resolveProcedure:
        routedProcedures?.resolveProcedure ?? localActionResolver,
    })
    /* A gateway open can dial or bind. The already-published server enters
       rollback custody before either operation can fail or be interrupted. */
    await socketEndpoint.capture()
    runtime.checkpoint()
    if (gateway !== undefined) await gateway.open(server.arm)
    machineGatewayReady = true
    runtime.checkpoint()
    const machineEndpoint =
      machineCredential === undefined || gateway === undefined
        ? undefined
        : await openMachineEndpoint({
            scope: runtime.scope("services"),
            stateDirectory,
            machineId,
            relayUrl: await relayUrlForStateDirectory(stateDirectory),
            answer: gateway.answerFromAway,
            openSealedPipe: gateway.openSealedPipe,
            credential: machineCredential,
          })
    runtime.checkpoint()
    /* The phone door is open before its carrier advertises the endpoint. */
    hosting.startPolling()
    runtime.checkpoint()

    /* Connected as it was: the conversations the previous daemon left alive
       come back on their own, after the wire is open so boot never waits on
       a child, through a person's own Revive so every owner hears it. A
       stop mid-sweep ends the sweep between items. */
    void startBootRevive(runtime, {
      clock: { now: realClock.now, timers: realTimers },
      document: writer.current(),
      machineId,
      revive: (id) => sessions.userVerbs().revive(id),
    }).catch((error: unknown) => daemonLog.error("The boot revive sweep failed.", error))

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
    /* Best-effort editor setup, after the socket is up. The gate is local
       because only here is dirname(stationsRoot) the user's editor-facing
       config directory — a remote daemon's stations root is transfer
       staging. The skip check costs a few stats; the emission costs
       seconds, so it runs in a child process and never holds this loop.
       (Reaching the install path implies a source tree, so the script
       exists and process.execPath is the real bun.) */
    const configDirectory = dirname(stationsRoot)
    const skip = stationTypesInstallSkipReason(configDirectory)
    if (skip !== null) {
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
  /* Rollback already drained every owner; the fatal path reports the reason
     and settles the exit status through the same memoized shutdown. */
  else fatal(error, "startup failure")
}
