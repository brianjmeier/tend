/**
 * The daemon's entry: parse the shell's argv, restore the state document,
 * serve the wire, and let the next daemon retire this one (§12).
 *
 * A local daemon keeps state beside its socket — 0.1.7's paths, kept so the
 * cutover handshake can retire the installed daemon. A remote daemon may name
 * a persistent `--state-directory` while retaining its stable runtime socket;
 * omission preserves the old direct-launch layout. The shell also passes
 * `--contexts-directory` (and legacy flags this entry ignores); hosting reads
 * it when discovery lands.
 */

import { createDaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"
import { createDaemonLog, daemonLog, daemonLogPathFor } from "../runtime/daemon-log"
import { startOwnedSubprocess } from "../runtime/disposable-subprocess"
import { createTraceCapture } from "../runtime/trace-capture"
import { noteRecentModel } from "../sessions/composer-recents"
import { dirname, join } from "node:path"
import { realpath } from "node:fs/promises"
import { fileURLToPath } from "node:url"

import { cliLaunchForThisProcess } from "../../../cli/src/cli-launch"
import { startContextHosting } from "../contexts/context-hosting"
import { createProgramPreflight } from "../contexts/program-preflight"
import { repairStation } from "../contexts/station-repair"
import { createContextLoadService } from "../contexts/context-load"
import { answerContextHistory, createContextChangeLog } from "../contexts/context-change-log"
import { openSourcePublicationAuthority, openSourcePublicationOrigin, createSourcePublicationRelay } from "../machines/remote-source-publication-relay"
import { collectContextTransferSnapshot } from "../contexts/context-discovery"
import { claimDaemonLock } from "./daemon-lock"
import {
  contextTypesInstallSkipReason,
  installedContextTypesSentence,
} from "../contexts/install-context-types-plan"
import {
  daemonHostingPollInterval,
  reconcileDaemonBeforeServing,
} from "./daemon-boot"
import { isDaemonMachineId, isRemoteMachineId } from "../machines/machine-id"
import { openMachineEndpoint } from "../machines/machine-endpoint"
import { loadMachineEndpointCredential } from "../machines/machine-endpoint-credential"
import { machinePhoneCredentialAdmission } from "../machines/managed-phone-activation-intent"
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
import { createMachineFileStore } from "../machines/machine-files"
import { openMachineEndpointLedger } from "../machines/machine-endpoint-ledger"
import { machinePhoneCatalog } from "../machines/machine-phone-catalog"
import { loadMachineGrantAuthority } from "../machines/machine-grant-authority"
import { createMachineGrantOwner } from "../machines/machine-device-grants"
import { createSessionHost } from "../sessions/session-host"
import { startRemoteHostingController } from "../machines/remote-hosting"
import {
  createRemoteContextCoordinator,
  createSshMachineGateway,
} from "../machines/remote-contexts"
import { createRemoteProcedureRouter } from "../machines/remote-routing"
import { openStateWriter, prepareStateDirectory } from "../state/state-writer"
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

const contextsRoot = (() => {
  const value = argumentValue("--contexts-directory")
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --contexts-directory.")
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

/* The diagnostic sink, bound to the state directory now that it is known.
   The shell already points stderr at this file; a direct launch gets the
   file and its terminal both. */
daemonLog.bind(createDaemonLog({ path: daemonLogPathFor(stateDirectory) }))
daemonLog.info(
  `Tend daemon ${TEND_BUILD_ID} starting: pid ${process.pid}, machine ${machineId}, socket ${socketPath}${
    supervisingPid === undefined ? "" : `, supervised by pid ${supervisingPid}`
  }`,
)

const lockEndpoint = createPublishedEndpointOwner(lockPath)
const socketEndpoint = createPublishedEndpointOwner(socketPath)

const runtime = createDaemonRuntime()
const daemonShutdown = createDaemonShutdown({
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
    const sessions = createSessionHost({
      conversationPager,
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
          ...document.contexts.flatMap((context) =>
            context.sessions.map((session) => session.id),
          ),
          ...document.archived.map(({ session }) => session.id),
        ])
      },
    })
    await machineFiles.start()
    runtime.checkpoint()
    const conversations = createConversationHost({ scope: runtime.scope("services"),
      writer,
      socketPath,
      machineId,
      conversationsDirectory: join(stateDirectory, "conversations"),
      files: machineFiles,
      programAdapterBinDirectory: programAdapters.binDirectory,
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
    const machineGateway =
      machineId === "local" &&
      linuxRuntimePath !== undefined &&
      linuxDaemonBundlePath !== undefined &&
      linuxArtifactDescriptorPath !== undefined &&
      mergedSnapshots !== undefined
        ? createSshMachineGateway({
              runtime,
              linuxRuntimePath,
              linuxDaemonBundlePath,
              linuxArtifactDescriptorPath,
              stateDirectory,
              heartbeat,
            })
        : undefined
    const remoteContexts = machineGateway === undefined || mergedSnapshots === undefined
        ? undefined
        : createRemoteContextCoordinator({
            runtime,
            gateway: machineGateway,
            merger: mergedSnapshots,
            stateDirectory,
            issuePublication: publicationAuthority.issue,
            collectSnapshot: (directory) => collectContextTransferSnapshot(directory, runtime),
            onLinkUp: () => publicationRelay?.rearm(),
          })
    if (remoteContexts !== undefined) {
      runtime.own(() => remoteContexts.stop())
    }

    let contextLoads: ReturnType<typeof createContextLoadService> | undefined
    /* The change log (WC-08): the owner writes it as a replacement or reload
       activates; a hosting daemon adopts what the owner ships with host.sync. */
    const contextChanges = createContextChangeLog({ scope: runtime.scope("services"), stateDirectory })
    const readContextHistory = (input: unknown) => answerContextHistory(contextChanges, input)
    const hosting = startContextHosting({
      runtime,
      contextsRoot,
      ...(nativeStationsRoot === undefined ? {} : { nativeStationsRoot }),
      stateDirectory,
      writer,
      sessions,
      rehomeSessions: (from, to) => sessions.moveAll(from, to),
      machineId,
      remoteContexts,
      changes: contextChanges,
      /* The check searches the PATH every launch inherits and refuses the one
         the launch policy refuses, so it never calls a launch healthy that the
         spawn will turn away. */
      programs: createProgramPreflight({
        path: process.env.PATH,
        launchPath: createProgramAdapterPathPolicy(programAdapters.binDirectory),
      }),
      loadContext: (contextId, input, lease, actor) => {
        if (publicationOrigin) return publicationOrigin.load(contextId, input, lease, actor)
        if (!contextLoads) return Promise.reject(new Error("Context loading is unavailable during startup."))
        return contextLoads.load({ kind: "context", contextId, ...(actor === undefined ? {} : { actor }) }, input, lease)
      },
      readContextHistory: (_contextId, input) => readContextHistory(input),
      /* The owner reads its root; a hosting daemon answers from what the
         owner shipped with the tree. */
      readContextSource: async (_contextId, input) => {
        if (contextLoads) return contextLoads.source(input)
        if (!remoteHosting) throw new Error("Context source reading is unavailable on this daemon.")
        const decoded = decodeTendToolInput("stations.source", input) as StationSourceInput
        const shipped = await remoteHosting.source(decoded.contextId, decoded.files === true ? { files: true } : {})
        if (!shipped) throw new Error(`The source of context "${decoded.contextId}" cannot be read: the owner has not shipped its reading of this tree; reload the context on the owner and ask again.`)
        return { contextId: decoded.contextId, ...shipped }
      },
      ...(mergedSnapshots === undefined ? {} : { machinePins: mergedSnapshots }),
      ...(daemonHostingPollInterval(machineId) === undefined
        ? {}
        : { pollIntervalMs: 0 }),
    })
    runtime.own(() => hosting.stop(), machineId === "local" ? "services" : "hosting")
    if (machineId === "local") contextLoads = createContextLoadService({ runtime, contextsRoot, stateDirectory, hosting, changes: contextChanges,
      verifyPublication: publicationAuthority.verify, remoteExecution: remoteContexts !== undefined })
    const publicationRelay = remoteContexts && contextLoads ? createSourcePublicationRelay({ runtime, authority: publicationAuthority,
      machines: remoteContexts, loads: contextLoads }) : undefined

    const remoteHosting =
      machineId === "local"
        ? undefined
        : startRemoteHostingController({ runtime,
            stateDirectory,
            contextsRoot,
            machineId,
            hosting,
            writer,
            changes: contextChanges,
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
      sourcePublications: contextLoads,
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
    /* A persistent machine service may auto-restart after activation has
       published its credential but before the activation intent commits. An
       intent of any shape keeps this ordinary boot inert. The separately
       owned activation probe must prove the new route before that marker can
       be cleared. An arbitrary remote state layout has no managed marker
       custody, so it can still host contexts but cannot open a phone door. */
    const machinePhoneAdmission = machineId === "local"
      ? "allowed"
      : stateDirectory !== join(dirname(stateDirectory), "state")
        ? "inert"
        : await machinePhoneCredentialAdmission({ stateDirectory })
    const admittedPhoneHome = machinePhoneAdmission === "inert" ? "off" : phoneHome
    const machineCredential =
      machineId === "local" || machinePhoneAdmission === "inert"
        ? undefined
        : await loadMachineEndpointCredential({
            stateDirectory,
            expectedMachineId: machineId,
          })
    const gatewayBind =
      admittedPhoneHome === "local-and-relay"
        ? explicitBindAddress(process.env.TEND_GATEWAY_BIND)
        : undefined
    const gateway =
      admittedPhoneHome !== "off" || machineCredential !== undefined
        ? await createPhoneGateway({
            scope: runtime.scope("services"),
            placement: admittedPhoneHome === "off" ? "relay-only" : admittedPhoneHome,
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
            ...(admittedPhoneHome === "off"
              ? {}
              : { relay: { url: await relayUrlForStateDirectory(stateDirectory) } }),
            ...(machineId !== "local" ? {} : { machineLines: async () => {
              const home = (await gatewayDocumentAt(stateDirectory).load()).home
              if (home === undefined || remoteContexts === undefined) return []
              const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: home.id })
              return machinePhoneCatalog({
                installationId: home.id,
                relayUrl: await relayUrlForStateDirectory(stateDirectory),
                intents: ledger.entries(),
                bindingFor: async intent => remoteContexts.clientForMachine(intent.machineId)?.readMachineSealBinding?.({
                  version: 1, machineId: intent.machineId, installationId: intent.installationId, machineRouteId: intent.machineRouteId,
                }),
              })
            } }),
            ...(machineId !== "local" || machineGateway === undefined ? {} : { grantConvergence: machineGateway }),
          })
        : undefined
    if (machineGateway !== undefined && gateway !== undefined) {
      machineGateway.setHomeGrantLease(gateway.withHomeGrantLease)
    }

    const grantAuthority = machineId !== "local" && stateDirectory === join(dirname(stateDirectory), "state")
      ? await loadMachineGrantAuthority({ installationRoot: dirname(stateDirectory), expectedMachineId: machineId })
      : undefined
    const machineGrants = grantAuthority === undefined ? undefined : await createMachineGrantOwner({
      scope: runtime.scope("services"), stateDirectory, machineId,
      installationId: grantAuthority.installationId,
      capabilityDigest: grantAuthority.capabilityDigest,
      onCommitted: projection => gateway?.replaceMachineGrantVerifier(projection),
    })
    if (gateway !== undefined && machineGrants !== undefined) gateway.replaceMachineGrantVerifier(machineGrants.current())

    const composer = {
      note: (model: { provider: string; modelId: string }) =>
        writer.writeIfChanged((document) => noteRecentModel(document, model)).then(() => undefined),
    }

    /* The bounded trace ring (TEL-01): the wire records a carried request's
       stages here; `tend diagnose` exports it through `diagnostics.read`. */
    const traces = createTraceCapture({ scope: runtime.scope("services") })
    const localProcedures = buildProcedures({
      sessions,
      diagnostics: { logPath: daemonLog.path, traces: () => traces.read() },
      loadContext: input => {
        if (!contextLoads) return Promise.reject(new Error("Remote context loading is not supported yet."))
        return contextLoads.load({ kind: "user" }, input)
      },
      readContextSource: input => {
        if (!contextLoads) return Promise.reject(new Error("Context source reading is unavailable on this daemon."))
        return contextLoads.source(input)
      },
      readContextHistory,
      composer,
      machineFiles,
      drawContext: (contextId, view) => hosting.drawContext(contextId, view),
      actionTools: (audience) => hosting.actionTools(audience),
      startAction: (contextId, action, input, program) =>
        hosting.invokeAction(contextId, action, input, undefined, { program }),
      reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
        hosting.reload(contextId, expectedFingerprint, retainedInvocationId),
      releaseMachinePin: (contextId) => hosting.releaseMachinePin(contextId),
      stations: {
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
      ...(gateway === undefined || admittedPhoneHome === "off" ? {} : { gateway }),
      connections: {
        rearm: (reason) => {
          remoteContexts?.rearm(reason)
          gateway?.rearm(reason)
          publicationRelay?.rearm()
        },
      },
    })
    const localActionResolver = makeActionProcedureResolver(
      hosting.invokeAction,
    )
    const routedProcedures =
      remoteContexts !== undefined && mergedSnapshots !== undefined
        ? createRemoteProcedureRouter({
            local: localProcedures,
            localAction: localActionResolver,
            view: mergedSnapshots,
            remote: remoteContexts,
            localFacts: hosting.declaredFacts,
          })
        : undefined

    let machineGatewayReady = false
    const server = await startDaemonServer({
      ...(machineGrants === undefined ? {} : { machineGrants }),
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
        get: (contextId, fingerprint) => {
          if (mergedSnapshots?.contextIsAmbiguous(contextId)) return undefined
          return (
            hosting.views.get(contextId, fingerprint) ??
            remoteContexts?.views.get(contextId, fingerprint)
          )
        },
      },
      conversations,
      /* The reading daemon's relay (chat-surface S10): a remote session's
         stream is the hosting daemon's, piped whole. */
      ...(mergedSnapshots !== undefined && remoteContexts !== undefined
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
              return remoteContexts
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
      document: writer.current(),
      revive: (id) => sessions.userVerbs().revive(id),
    }).catch((error: unknown) => daemonLog.error("The boot revive sweep failed.", error))

    return {
      writer,
      sessions,
      conversations,
      mergedSnapshots,
      remoteContexts,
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
       because only here is dirname(contextsRoot) the user's editor-facing
       config directory — a remote daemon's contexts root is transfer
       staging. The skip check costs a few stats; the emission costs
       seconds, so it runs in a child process and never holds this loop.
       (Reaching the install path implies a source tree, so the script
       exists and process.execPath is the real bun.) */
    const configDirectory = dirname(contextsRoot)
    const skip = contextTypesInstallSkipReason(configDirectory)
    if (skip !== null) {
      daemonLog.info(skip)
    } else {
      try {
        const installer = fileURLToPath(
          new URL("../../../../tooling/build/install-context-types.ts", import.meta.url),
        )
        const child = startOwnedSubprocess(runtime, () => Bun.spawn(
          [process.execPath, "run", installer, configDirectory],
          { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
        ))
        void child.exited.then(
          (code) =>
            daemonLog.info(
              code === 0
                ? installedContextTypesSentence(configDirectory)
                : `Context types were not installed (installer exited ${code}).`,
            ),
          (error: unknown) => daemonLog.warn("The context types installer could not be observed.", error),
        )
      } catch (error) {
        daemonLog.warn("Context types were not installed.", error)
      }
    }
  }
} catch (error) {
  if (isDaemonStartupInterrupted(error)) await daemonShutdown()
  /* Rollback already drained every owner; the fatal path reports the reason
     and settles the exit status through the same memoized shutdown. */
  else fatal(error, "startup failure")
}
