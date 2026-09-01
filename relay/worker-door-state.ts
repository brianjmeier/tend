/** Production initialization shared by the Durable Object and reconstruction tests. */

import {
  createRelayCore,
  RELAY_MACHINE_ENROLLMENTS_PER_MINUTE,
  type HomeSession,
  type RelayCore,
} from "./relay-core"
import {
  configureWorkerHomeFences,
  rememberWorkerHome,
  restoreWorkerHome,
  type WorkerHomeFenceStorage,
  type WorkerHomeSocket,
} from "./worker-home-fence"
import {
  createWorkerMachineFenceRegistry,
  claimsWorkerMachineAttachment,
  rememberWorkerMachine,
  restoreWorkerMachine,
} from "./worker-machine-fence"
import { createWorkerMachineEnrollmentRateWindow } from "./worker-rate-window"

export type WorkerDoorContext<Socket extends WorkerHomeSocket> = {
  readonly storage: WorkerHomeFenceStorage
  getWebSockets(): Socket[]
}

export type WorkerDoorOptions = {
  readonly publicUrl?: string
  readonly domain?: string
  readonly allowedHomes?: string
  readonly homeFenceMode?: string
  readonly report?: (message: string) => void
}

export type WorkerDoorState<Socket extends WorkerHomeSocket> = {
  readonly core: RelayCore
  readonly sessions: Map<Socket, HomeSession>
}

export const createWorkerDoorState = <Socket extends WorkerHomeSocket>(
  context: WorkerDoorContext<Socket>,
  options: WorkerDoorOptions = {},
): WorkerDoorState<Socket> => {
  const homeFenceConfiguration = configureWorkerHomeFences(
    context.storage,
    options.homeFenceMode,
  )
  const machineFences = createWorkerMachineFenceRegistry(context.storage)
  const allowedHomes = (options.allowedHomes ?? "")
    .split(",")
    .map((hostId) => hostId.trim())
    .filter((hostId) => hostId.length > 0)
  const core = createRelayCore({
    ...(options.publicUrl === undefined ? {} : { publicUrl: options.publicUrl }),
    ...(options.domain === undefined ? {} : { domain: options.domain }),
    allowedHomes,
    ...(homeFenceConfiguration.kind === "fenced"
      ? { homeFences: homeFenceConfiguration.homeFences }
      : {}),
    machineFences,
    machineEnrollment: machineFences,
    machineEnrollmentRateLimit: createWorkerMachineEnrollmentRateWindow(
      context.storage,
      { limit: RELAY_MACHINE_ENROLLMENTS_PER_MINUTE, windowMs: 60_000 },
    ),
    report: options.report ?? ((message) => console.error(message)),
    streamEnding: "close",
    onHome: (home) => rememberWorkerHome(home, homeFenceConfiguration),
    onMachine: rememberWorkerMachine,
    onCode: (home) => rememberWorkerHome(home, homeFenceConfiguration),
  })
  const sessions = new Map<Socket, HomeSession>()

  for (const socket of context.getWebSockets()) {
    let attachment: unknown
    try {
      attachment = socket.deserializeAttachment()
    } catch {
      socket.close(4401, "invalid endpoint attachment")
      continue
    }
    const session = claimsWorkerMachineAttachment(attachment)
      ? restoreWorkerMachine(core, socket, machineFences, attachment)
      : restoreWorkerHome(core, socket, homeFenceConfiguration, attachment)
    if (session !== undefined) sessions.set(socket, session)
  }

  return { core, sessions }
}
