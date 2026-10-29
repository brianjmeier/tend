import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../../../apps/daemon/src/sessions/session-files"
import { rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { randomUUID } from "node:crypto"
import { buildProcedures } from "../../../apps/daemon/src/transport/procedures"
import { startDaemonServer } from "../../../apps/daemon/src/transport/daemon-server"
import { openWorld, type World } from "../../../tests/acceptance/world"
import { hostProcessTimers, privateProcesses } from "../../../tests/acceptance/private-process"
import { createOwnedAgentSettings } from "./agent-settings-fixture"
import { createOwnedGateway } from "./gateway-fixture"
import { hostedAgentToolInputs } from "../../../apps/daemon/src/sessions/agent-tool-inputs"

export async function openAuditWorld(adoptRoot?: string, prepared: { agentSettings?: boolean; gateway?: boolean } = {}): Promise<World> {
  let world!: World
  let gateway: Awaited<ReturnType<typeof createOwnedGateway>> | undefined
  let settings: ReturnType<typeof buildProcedures> | undefined
  const forward = (name: string): ReturnType<typeof buildProcedures>[string] => (input, execution) => settingsProcedures()[name]!(input, execution)
  const settingsProcedures = () => settings ??= buildProcedures({
    sessions: world.sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(world.sessions, process.cwd()) }),
    agentToolInputs: hostedAgentToolInputs(world.sessions.toolSurfaceOf, world.host.actionToolsRevision),
    drawStation: (station, draw) => world.host.drawStation(station, draw),
    actionTools: audience => world.host.actionTools(audience),
    reloadStation: (station, fingerprint, retainedInvocationId) => world.host.reload(station, fingerprint, retainedInvocationId),
    releaseMachinePin: station => world.host.releaseMachinePin(station),
    restartStation: station => world.host.restart(station),
    sendStationHome: station => world.host.sendHome(station),
    ...(prepared.agentSettings ? { agents: createOwnedAgentSettings(world) } : {}),
    ...(gateway ? { gateway } : {}),
    credentials: { machine: "local", list: () => world.host.credentials(), enter: input => world.host.enterCredential(input) },
    stations: {
      directory: world.stationsRoot,
      list: async () => world.host.stations(),
      customize: name => world.host.customizeStation(name),
      configure: (name, values) => world.host.configureStation(name, values),
    },
  })
  world = await openWorld({ id: randomUUID, startServer: async options => {
    settings = undefined
    gateway = prepared.gateway ? await createOwnedGateway(options.scope, join(dirname(options.socketPath), "state", "qa-phone")) : undefined
    return startDaemonServer({ ...options, procedures: {
      ...options.procedures,
      "stations.list": (input, execution) => settingsProcedures()["stations.list"]!(input, execution),
      "stations.configure": (input, execution) => settingsProcedures()["stations.configure"]!(input, execution),
      "credentials.list": (input, execution) => settingsProcedures()["credentials.list"]!(input, execution),
      "credentials.enter": (input, execution) => settingsProcedures()["credentials.enter"]!(input, execution),
      ...(prepared.gateway ? Object.fromEntries(["gateway.status", "gateway.configure", "devices.pair", "devices.revoke", "gateway.relay", "gateway.rekey"].map(name => [name, forward(name)])) : {}),
      ...(prepared.agentSettings ? Object.fromEntries(["agents.policy", "agents.configure", "accounts.list", "accounts.add", "accounts.remove", "accounts.schedule", "accounts.probe", "accounts.signIn.begin", "accounts.signIn.complete", "accounts.signIn.status"].map(name => [name, forward(name)])) : {}),
    } })
  } })
  if (adoptRoot) {
    const fresh = world.root
    await world.runtime.dispose()
    await rm(fresh, { recursive: true })
    await privateProcesses(join(adoptRoot, "home"), hostProcessTimers).adopt(process.pid)
    Object.assign(world, { root: adoptRoot, stationsRoot: join(adoptRoot, "stations"), stateDirectory: join(adoptRoot, "state"), stateHome: join(adoptRoot, "state-home"), home: join(adoptRoot, "home"), socketPath: join(adoptRoot, "tend.sock"), repository: join(adoptRoot, "monorepo.git") })
    await world.restart()
  }
  return world
}
