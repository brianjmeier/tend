/** Production initialization shared by the Durable Object and reconstruction tests. */

import {
  createRelayCore,
  RELAY_MACHINE_ENROLLMENTS_PER_MINUTE,
  type HomeSession,
  type PendingAuthentication,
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
import {
  claimsWorkerPendingAttachment,
  createWorkerAlarmClock,
  decodeWorkerPendingAttachment,
  rememberWorkerPending,
  type WorkerAlarmStorage,
} from "./worker-auth-deadline"

export type WorkerDoorContext<Socket extends WorkerHomeSocket> = {
  readonly storage: WorkerHomeFenceStorage
  /** The Durable Object's one alarm; absent means nothing is scheduled. */
  readonly alarm?: WorkerAlarmStorage
  getWebSockets(): Socket[]
}

export type WorkerDoorOptions = {
  readonly publicUrl?: string
  readonly domain?: string
  readonly allowedHomes?: string
  readonly homeFenceMode?: string
  /** What the hello says this relay's build is (`relayBuildOf` the
   *  deploy's stamp); unsaid, the tree's version alone. */
  readonly build?: string
  /** The unauthenticated-socket grace, for a test runtime that cannot
   *  reach the core's timers; production keeps `RELAY_AUTH_GRACE_MS`. */
  readonly authGraceMs?: number
  readonly report?: (message: string) => void
}

export type WorkerDoorState<Socket extends WorkerHomeSocket> = {
  readonly core: RelayCore
  readonly sessions: Map<Socket, HomeSession>
  /** The phones piped through the object, restored after a nap once the
   *  endpoints are, so each finds the one it was on. */
  readonly pipes: Map<Socket, PipeSession>
  /** A socket closed: forget its pending deadline and recompute the alarm. */
  readonly forgotten: (socket: Socket) => void
  /** The alarm woke: expire every due pending socket, then rearm for the
   *  earliest survivor. Adopted or authenticated sockets are never due. */
  readonly expireDue: (at: number) => Promise<void>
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
  const report = options.report ?? ((message) => console.error(message))
  const homeFenceConfiguration = configureWorkerHomeFences(
    context.storage,
    options.homeFenceMode,
  )
  const machineFences = createWorkerMachineFenceRegistry(context.storage)
  const allowedHomes = (options.allowedHomes ?? "")
    .split(",")
    .map((hostId) => hostId.trim())
    .filter((hostId) => hostId.length > 0)
  const pendingBySocket = new Map<Socket, PendingAuthentication>()
  const clock = createWorkerAlarmClock(context.alarm, report)

  const reschedule = () => {
    let earliest: number | undefined
    for (const pending of pendingBySocket.values()) {
      if (earliest === undefined || pending.deadline < earliest) earliest = pending.deadline
    }
    clock.schedule(earliest)
  }

  const core = createRelayCore({
    ...(options.publicUrl === undefined ? {} : { publicUrl: options.publicUrl }),
    ...(options.domain === undefined ? {} : { domain: options.domain }),
    ...(options.build === undefined ? {} : { build: options.build }),
    ...(options.authGraceMs === undefined ? {} : { authGraceMs: options.authGraceMs }),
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
    report,
    onHome: (home) => {
      pendingBySocket.delete(home.socket as Socket)
      rememberWorkerHome(home, homeFenceConfiguration)
      reschedule()
    },
    onMachine: (machine) => {
      pendingBySocket.delete(machine.socket as Socket)
      rememberWorkerMachine(machine)
      reschedule()
    },
    onAuthenticationPending: (socket, pending) => {
      const workerSocket = socket as Socket
      try {
        rememberWorkerPending(workerSocket, pending)
      } catch (error) {
        pendingBySocket.delete(workerSocket)
        reschedule()
        throw error
      }
      pendingBySocket.set(workerSocket, pending)
      reschedule()
    },
    onCode: (home) => rememberWorkerHome(home, homeFenceConfiguration),
  })
  const sessions = new Map<Socket, HomeSession>()
  const pipes = new Map<Socket, PipeSession>()

  /* Endpoints first, so every pipe finds the endpoint it was on. A pending
     attachment is a socket that never authenticated: it is recognized
     before the authenticated restores and keeps its remaining deadline. */
  const readableAttachment = (socket: Socket): { ok: true; value: unknown } | { ok: false } => {
    try {
      return { ok: true, value: socket.deserializeAttachment() }
    } catch {
      return { ok: false }
    }
  }
  const pipeSockets: Array<{ socket: Socket; known: RememberedPipe }> = []
  for (const socket of context.getWebSockets()) {
    const attachment = readableAttachment(socket)
    if (!attachment.ok) {
      socket.close(4401, "invalid endpoint attachment")
    } else if (claimsWorkerPipeAttachment(attachment.value)) {
      pipeSockets.push({ socket, known: attachment.value })
    } else if (claimsWorkerPendingAttachment(attachment.value)) {
      const pending = decodeWorkerPendingAttachment(attachment.value)
      if (pending === undefined) {
        socket.close(4401, "invalid pending authentication attachment")
      } else {
        const session = core.adoptPending(socket, pending)
        sessions.set(socket, session)
        pendingBySocket.set(socket, pending)
      }
    } else {
      let session: HomeSession | undefined
      if (claimsWorkerMachineAttachment(attachment.value)) {
        if (homeFenceConfiguration.kind === "fenced") {
          session = restoreWorkerMachine(core, socket, machineFences, attachment.value)
        } else {
          socket.close(4403, "machine home authority unavailable")
        }
      } else {
        session = restoreWorkerHome(core, socket, homeFenceConfiguration, attachment.value)
      }
      if (session !== undefined) sessions.set(socket, session)
    }
  }
  for (const { socket, known } of pipeSockets) {
    const pipe = core.adoptPipe(socket, known)
    if (pipe === undefined) {
      socket.close(4502, "home-away")
    } else {
      pipes.set(socket, pipe)
    }
  }
  reschedule()

  return {
    core,
    sessions,
    pipes,
    forgotten: (socket) => {
      pendingBySocket.delete(socket)
      reschedule()
    },
    expireDue: async (at) => {
      for (const [socket, session] of sessions) {
        session.expireAuthentication(at)
        if (session.pendingAuthentication === undefined) pendingBySocket.delete(socket)
      }
      reschedule()
      await clock.settled()
    },
  }
}
