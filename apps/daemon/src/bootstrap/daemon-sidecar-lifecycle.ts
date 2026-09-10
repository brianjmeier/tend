import { lstat, unlink } from "node:fs/promises"
import { DaemonStartupInterrupted, type DaemonRuntime } from "../runtime/daemon-runtime"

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

export const isDaemonStartupInterrupted = (error: unknown): error is DaemonStartupInterrupted =>
  error instanceof DaemonStartupInterrupted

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
  readonly runtime: DaemonRuntime
  readonly start: () => Promise<Value>
  readonly removeLock: () => Promise<void>
  readonly removeSocket: () => Promise<void>
}): Promise<Value> => {
  try {
    return await options.runtime.boot(options.start)
  } catch (startupFailure) {
    // Every owner drains before either endpoint goes; the endpoints go together.
    const outcomes = [
      await observe(options.runtime.dispose),
      ...await Promise.all([observe(options.removeLock), observe(options.removeSocket)]),
    ]
    const failures = outcomes.flatMap((outcome) => outcome.status === "rejected"
      ? outcome.reason instanceof AggregateError ? outcome.reason.errors : [outcome.reason]
      : [])
    if (failures.length === 0) throw startupFailure
    throw new AggregateError([startupFailure, ...failures],
      "Daemon startup failed and rollback did not finish cleanly.")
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
export type DaemonShutdown = (
  /** Present when a fatal error, not a signal, is what ends the daemon: the
   *  drain runs the same way, and the exit status is 1 whatever it finds. */
  fatal?: { readonly reason: unknown; readonly origin: string },
) => Promise<void>

export const createDaemonShutdown = (options: {
  readonly stopOwners: () => Promise<void>
  readonly removeLock: () => Promise<void>
  readonly removeSocket: () => Promise<void>
  readonly report: (error: unknown) => void
  readonly exit: (code: number) => void
  readonly ownerGraceMs?: number
}): DaemonShutdown => {
  let shutdown: Promise<void> | undefined
  return (fatal) => {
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
      options.exit(failure === undefined && fatal === undefined ? 0 : 1)
    })()
    shutdown = running
    return running
  }
}

export type FatalReporter = (reason: unknown, origin: string) => void

/** The one process-level owner of "something nobody caught".
 *
 * An unhandled rejection and an uncaught exception are the same event: a
 * defect the daemon cannot reason about, in a process that admits code it
 * does not control. Bun's default for either is to exit 1 on the spot, which
 * skips the drain — the socket and lock stay behind and the writer never
 * settles. This routes both through the memoized shutdown instead, so a fatal
 * error ends the daemon exactly as a signal does, except that the exit status
 * says it was fatal. The returned reporter is the same path for a defect a
 * module detects itself (the state writer's publication handoff).
 *
 * A second fatal while the drain is already running is logged and otherwise
 * ignored: the first one owns the exit. */
export const installFatalHandlers = (options: {
  readonly process: Pick<NodeJS.Process, "on">
  readonly log: (message: string, detail?: unknown) => void
  /** Absent until bootstrap has built the shutdown: a fatal before that can
   *  only log and leave. */
  readonly shutdown: () => DaemonShutdown | undefined
  readonly exit: (code: number) => void
}): FatalReporter => {
  let draining = false
  const fatal: FatalReporter = (reason, origin) => {
    if (draining) {
      options.log(`Another ${origin} arrived while the daemon was already draining; the first one owns the exit.`, reason)
      return
    }
    draining = true
    const shutdown = options.shutdown()
    if (shutdown === undefined) {
      options.log(`Fatal ${origin} before the daemon could drain; exiting 1.`, reason)
      options.exit(1)
      return
    }
    options.log(`Fatal ${origin}; draining the daemon and exiting 1.`, reason)
    /* The drain reports its own owner failures; a rejection here means it
       could not run at all, which is still this owner's to log (rule B). */
    void shutdown({ reason, origin }).catch((failure: unknown) => {
      options.log("Shutdown after a fatal error did not run.", failure)
    })
  }
  options.process.on("uncaughtException", (error: unknown, origin: string) => {
    fatal(error, origin === "unhandledRejection" ? "unhandled rejection" : "uncaught exception")
  })
  options.process.on("unhandledRejection", (reason: unknown) => {
    fatal(reason, "unhandled rejection")
  })
  return fatal
}
