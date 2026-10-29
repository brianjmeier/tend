import { realTimers } from "../runtime/timers"
import { ALL_ACCOUNTS_HERE } from "./accounts"
import { testIds } from "./ids"
const TEST_IDS = testIds(0)
import { join } from "node:path"
import { createStationChangeLog } from "../stations/station-change-log"
import { startStationHosting } from "../stations/station-hosting"
import { MAXIMUM_RECENT_STATION_VIEWS } from "../../../../packages/protocol/src/station-view-surface"
import { NO_MODEL_DISCOVERY } from "./test-daemon"
import { createDaemonLog, daemonLog, daemonLogPathFor } from "../runtime/daemon-log"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "./launch-environment"
import { hostedAgentToolInputs } from "../sessions/agent-tool-inputs"

const root = process.argv[2]
if (!root) throw new Error("An isolated proof root is required.")
const stateDirectory = join(root, "state")
daemonLog.bind(createDaemonLog({ path: daemonLogPathFor(stateDirectory), now: () => new Date(0) }))
const runtime = createDaemonRuntime()
try {
  const socketPath = join(root, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath })
  const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
  const host = startStationHosting({ randomId: () => crypto.randomUUID(), timers: realTimers, recentViews: MAXIMUM_RECENT_STATION_VIEWS, accounts: ALL_ACCOUNTS_HERE, runtime, modelDiscovery: NO_MODEL_DISCOVERY, leaseOpen: () => false, stationsRoot: join(root, "stations"), carryRoots: [], stateDirectory, writer, sessions, changes, pollIntervalMs: 50 })
  sessions.wireHosting(host)
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"), socketPath, writer,
    procedures: buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      drawStation: (id, draw) => host.drawStation(id, draw),
      actionTools: (audience) => host.actionTools(audience),
      agentToolInputs: hostedAgentToolInputs(sessions.toolSurfaceOf, host.actionToolsRevision),
      releaseMachinePin: async () => {},
      restartStation: async () => {},
      sendStationHome: async () => {},
      reloadStation: (id, fingerprint, invocationId) => host.reload(id, fingerprint, invocationId),
      credentials: {
        machine: "local",
        list: () => host.credentials(),
        enter: (input) => host.enterCredential(input),
      },
    }),
    views: host.views,
    resolveAgent: (token) => sessions.resolveAgent(token),
    resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
    resolveProcedure: makeActionProcedureResolver(host.invokeAction),
  })
  runtime.own(() => server.stop(), "services")
  await host.tick()
  host.startPolling()
  daemonLog.info(`Credential proof daemon serving on ${socketPath}`)

  process.on("SIGTERM", () => {
    void runtime.dispose().then(() => process.exit(0), (error) => {
      daemonLog.error("Credential proof daemon drain failed", error)
      process.exit(1)
    })
  })
  console.log(JSON.stringify({ ready: true, pid: process.pid }))
} catch (error) {
  await runtime.dispose()
  throw error
}
