/** Production initialization shared by the Durable Object and reconstruction tests. */

import {
  createRelayCore,
  RELAY_MACHINE_ENROLLMENTS_PER_MINUTE,
  type HomeSession,
  type PipeSession,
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
  /** The phones piped through the object, restored after a nap once the
   *  endpoints are, so each finds the one it was on. */
  readonly pipes: Map<Socket, PipeSession>
}

/** What a phone's pipe socket remembers for a nap: the endpoint's key and
 *  the id the relay gave the pipe on that endpoint's socket. */
type RememberedPipe = { readonly kind: "pipe"; readonly key: string; readonly id: number }

const claimsWorkerPipeAttachment = (value: unknown): value is RememberedPipe =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "pipe" &&
  typeof (value as { key?: unknown }).key === "string" &&
  typeof (value as { id?: unknown }).id === "number"

export const rememberWorkerPipe = (socket: WorkerHomeSocket, pipe: PipeSession): void => {
  socket.serializeAttachment({ kind: "pipe", key: pipe.key, id: pipe.id } satisfies RememberedPipe)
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
  const pipes = new Map<Socket, PipeSession>()

  /* Endpoints first, so every pipe finds the endpoint it was on. */
  const pipeSockets: Array<{ socket: Socket; known: RememberedPipe }> = []
  for (const socket of context.getWebSockets()) {
    let attachment: unknown
    try {
      attachment = socket.deserializeAttachment()
    } catch {
      socket.close(4401, "invalid endpoint attachment")
      continue
    }
    if (claimsWorkerPipeAttachment(attachment)) {
      pipeSockets.push({ socket, known: attachment })
      continue
    }
    const session = claimsWorkerMachineAttachment(attachment)
      ? restoreWorkerMachine(core, socket, machineFences, attachment)
      : restoreWorkerHome(core, socket, homeFenceConfiguration, attachment)
    if (session !== undefined) sessions.set(socket, session)
  }
  for (const { socket, known } of pipeSockets) {
    const pipe = core.adoptPipe(socket, known)
    if (pipe === undefined) {
      socket.close(4502, "home-away")
      continue
    }
    pipes.set(socket, pipe)
  }

  return { core, sessions, pipes }
}
