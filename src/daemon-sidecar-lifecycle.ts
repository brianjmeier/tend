import { lstat, unlink } from "node:fs/promises"

type AsyncStop = {
  stop(): Promise<void>
}

type SyncStop = {
  stop(): void
}

type StopOutcome =
  | { readonly status: "fulfilled" }
  | { readonly status: "rejected"; readonly reason: unknown }

const observe = (stop: () => void | Promise<void>): Promise<StopOutcome> => {
  try {
    return Promise.resolve(stop()).then(
      () => ({ status: "fulfilled" }),
      (reason: unknown) => ({ status: "rejected", reason }),
    )
  } catch (reason) {
    return Promise.resolve({ status: "rejected", reason })
  }
}

const firstFailure = (
  outcomes: readonly StopOutcome[],
): Extract<StopOutcome, { status: "rejected" }> | undefined =>
  outcomes.find(
    (outcome): outcome is Extract<StopOutcome, { status: "rejected" }> =>
      outcome.status === "rejected",
  )

type StartupCustody = {
  /** Owners in this phase all have admission closed before any drain is
   * awaited. This preserves cross-owner shutdown dependencies. */
  addOwner(stop: () => void | Promise<void>): void
  /** Final owners (notably the state writer) are drained only after every
   * ordinary owner, so active work cannot lose its persistence boundary. */
  addFinalOwner(stop: () => void | Promise<void>): void
  /** Refuse continuation past an awaited startup boundary after the shared
   * signal owner has closed boot admission. */
  checkpoint(): void
}

class DaemonStartupInterrupted extends Error {
  constructor() {
    super("Daemon startup was interrupted by shutdown.")
    this.name = "DaemonStartupInterrupted"
  }
}

export const isDaemonStartupInterrupted = (
  error: unknown,
): error is DaemonStartupInterrupted => error instanceof DaemonStartupInterrupted

/** Capture the exact filesystem object published at an endpoint, then remove
 * only that object. Both rollback and final shutdown retain this same token;
 * a successor rename is therefore never mistaken for the retiring daemon. */
export const createPublishedEndpointOwner = (path: string) => {
  let identity: { readonly device: number; readonly inode: number } | undefined
  let captured: Promise<void> | undefined
  let removed: Promise<void> | undefined

  return {
    capture: () =>
      (captured ??= lstat(path).then((status) => {
        identity = { device: status.dev, inode: status.ino }
      })),
    removeIfOwned: () =>
      (removed ??= (async () => {
        if (identity === undefined) return
        let current
        try {
          current = await lstat(path)
        } catch (error) {
          if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return
          throw error
        }
        if (current.dev !== identity.device || current.ino !== identity.inode) {
          return
        }
        try {
          await unlink(path)
        } catch (error) {
          if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error
        }
      })()),
  }
}

/** Hold every resource created during boot until startup is fully committed.
 * A partial failure closes all component admission, drains those owners, then
 * removes either filesystem endpoint even when its creator failed midway. */
export const bootDaemonWithRollback = async <Value>(options: {
  readonly start: (custody: StartupCustody) => Promise<Value>
  readonly removeLock: () => Promise<void>
  readonly removeSocket: () => Promise<void>
  readonly signal?: AbortSignal
}): Promise<Value> => {
  const owners: Array<() => void | Promise<void>> = []
  const finalOwners: Array<() => void | Promise<void>> = []
  const ownerOutcomes: Promise<StopOutcome>[] = []
  let stopping = false
  const beginStopping = () => {
    if (stopping) return
    stopping = true
    ownerOutcomes.push(...owners.map((stop) => observe(stop)))
  }
  const interrupted = () => {
    if (options.signal?.aborted) throw new DaemonStartupInterrupted()
  }
  options.signal?.addEventListener("abort", beginStopping, { once: true })
  if (options.signal?.aborted) beginStopping()
  try {
    const value = await options.start({
      addOwner: (stop) => {
        owners.push(stop)
        if (stopping) ownerOutcomes.push(observe(stop))
      },
      addFinalOwner: (stop) => finalOwners.push(stop),
      checkpoint: interrupted,
    })
    interrupted()
    return value
  } catch (startupFailure) {
    beginStopping()
    const settledOwners = await Promise.all(ownerOutcomes)
    const finalOutcomes = await Promise.all(
      finalOwners.map((stop) => observe(stop)),
    )
    const pathOutcomes = await Promise.all([
      observe(options.removeLock),
      observe(options.removeSocket),
    ])
    const cleanupFailures = [
      ...settledOwners,
      ...finalOutcomes,
      ...pathOutcomes,
    ].flatMap((outcome) =>
      outcome.status === "rejected" ? [outcome.reason] : [],
    )
    if (cleanupFailures.length === 0) throw startupFailure
    throw new AggregateError(
      [startupFailure, ...cleanupFailures],
      "Daemon startup failed and rollback did not finish cleanly.",
    )
  } finally {
    options.signal?.removeEventListener("abort", beginStopping)
  }
}

/** How long the owner drain may hold the process after a signal. Long enough
 * for every well-behaved owner to settle its work; short enough that admitted
 * context code blocking forever cannot turn SIGTERM into a hang. */
const OWNER_DRAIN_GRACE_MS = 5_000

/** One signal owner shared by SIGTERM and SIGINT. Component ownership closes
 * and drains once; lock/socket removal is then fully joined in stable order;
 * only that complete aggregate is allowed to choose the process outcome.
 *
 * The drain itself is bounded: the daemon admits code it does not control,
 * and a signal is a promise to the operating system, not a request to that
 * code. An owner still busy when the grace runs out is abandoned — reported,
 * counted as an unclean shutdown, and left behind while the endpoints are
 * removed and the process exits anyway. */
export const createDaemonShutdown = (options: {
  readonly stopOwners: () => Promise<void>
  readonly removeLock: () => Promise<void>
  readonly removeSocket: () => Promise<void>
  readonly report: (error: unknown) => void
  readonly exit: (code: number) => void
  readonly ownerGraceMs?: number
}): (() => Promise<void>) => {
  let shutdown: Promise<void> | undefined
  return () => {
    if (shutdown !== undefined) return shutdown
    const running = (async () => {
      const grace = options.ownerGraceMs ?? OWNER_DRAIN_GRACE_MS
      let graceTimer: ReturnType<typeof setTimeout> | undefined
      const owners = await Promise.race([
        observe(options.stopOwners),
        new Promise<StopOutcome>((resolve) => {
          graceTimer = setTimeout(
            () =>
              resolve({
                status: "rejected",
                reason: new Error(
                  `Shutdown abandoned the owner drain after ${grace}ms; admitted work never settled.`,
                ),
              }),
            grace,
          )
          graceTimer.unref?.()
        }),
      ]).finally(() => clearTimeout(graceTimer))
      const cleanup = await Promise.all([
        observe(options.removeLock),
        observe(options.removeSocket),
      ])
      const failure = firstFailure([owners, ...cleanup])
      if (failure !== undefined) options.report(failure.reason)
      options.exit(failure === undefined ? 0 : 1)
    })()
    shutdown = running
    return running
  }
}

/** A remote host activation may still need ordinary hosting and sessions to
 * reconcile or roll back. Close its admission first, drain it, and only then
 * retire those dependencies. */
export const stopRemoteHostingStack = async (services: {
  readonly remoteHosting: AsyncStop
  readonly hosting: AsyncStop
  readonly sessions: AsyncStop
}): Promise<void> => {
  const remoteHostingOutcome = await observe(() => services.remoteHosting.stop())
  const outcomes = [
    remoteHostingOutcome,
    await observe(() => services.hosting.stop()),
    await observe(() => services.sessions.stop()),
  ]
  const failure = firstFailure(outcomes)
  if (failure !== undefined) throw failure.reason
}

/** Close public and managed-work admission synchronously, then drain every
 * owner before the state writer disappears beneath managed work. */
export const stopDaemonLifecycle = async (services: {
  readonly server: AsyncStop
  readonly gateway?: AsyncStop
  readonly machineEndpoint?: AsyncStop
  readonly remoteContexts?: AsyncStop
  readonly remoteHosting?: AsyncStop
  readonly hosting: AsyncStop
  readonly sessions: AsyncStop
  /** The conversation host: its children die with the daemon, and its
   *  resting write needs the writer still open — so it drains before
   *  `writer.close()`. */
  readonly conversations?: AsyncStop
  readonly mergedSnapshots?: SyncStop
  readonly writer: { close(): Promise<void> }
}): Promise<void> => {
  const serverStopping = observe(() => services.server.stop())
  const gatewayStopping =
    services.gateway === undefined
      ? Promise.resolve<StopOutcome>({ status: "fulfilled" })
      : observe(() => services.gateway!.stop())
  const machineEndpointStopping =
    services.machineEndpoint === undefined
      ? Promise.resolve<StopOutcome>({ status: "fulfilled" })
      : observe(() => services.machineEndpoint!.stop())
  const conversationsStopping =
    services.conversations === undefined
      ? Promise.resolve<StopOutcome>({ status: "fulfilled" })
      : observe(() => services.conversations!.stop())
  const remoteContextsStopping =
    services.remoteContexts === undefined
      ? Promise.resolve<StopOutcome>({ status: "fulfilled" })
      : observe(() => services.remoteContexts!.stop())
  const hostingStackStopping =
    services.remoteHosting === undefined
      ? undefined
      : observe(() =>
          stopRemoteHostingStack({
            remoteHosting: services.remoteHosting!,
            hosting: services.hosting,
            sessions: services.sessions,
          }),
        )
  const hostingStopping =
    services.remoteHosting === undefined
      ? observe(() => services.hosting.stop())
      : undefined
  const sessionsStopping =
    services.remoteHosting === undefined
      ? observe(() => services.sessions.stop())
      : undefined

  const outcomes = [
    await serverStopping,
    await gatewayStopping,
    await machineEndpointStopping,
    await conversationsStopping,
    ...(hostingStackStopping === undefined
      ? [await hostingStopping!, await sessionsStopping!]
      : [await hostingStackStopping]),
    await remoteContextsStopping,
    await observe(() => services.mergedSnapshots?.stop()),
    await observe(() => services.writer.close()),
  ]
  const failure = firstFailure(outcomes)
  if (failure !== undefined) throw failure.reason
}
