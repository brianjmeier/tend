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

export type FatalErrorKind = "unhandledRejection" | "uncaughtException"

/** The process-level owner of a failure nothing caught — an unhandled
 * rejection or an uncaught exception (rule D, docs/daemon-runtime-ownership.md).
 * Bun would otherwise exit 1 at once, skipping the signal owner's drain: socket
 * and lock left behind, the writer not drained. The handler reports the failure
 * and runs the same memoized shutdown a signal runs; the exit code becomes 1
 * however cleanly the drain finishes. CS-01 supersedes the report with the
 * persisted daemon log. */
export const createFatalErrorHandler = (options: {
  readonly report: (kind: FatalErrorKind, error: unknown) => void
  readonly shutdown: () => Promise<void>
}) => {
  let seen = false
  return {
    /** True once a fatal error has been handled; the exit code is then 1. */
    get seen() { return seen },
    /** The process outcome: the drain's own code, or 1 after a fatal error. */
    exitCode: (code: number): number => (seen ? 1 : code),
    handle: (kind: FatalErrorKind) => (error: unknown): void => {
      seen = true
      try { options.report(kind, error) } catch { /* Reporting never replaces the drain. */ }
      let drain: Promise<void>
      try { drain = options.shutdown() } catch (failure) { drain = Promise.reject(failure) }
      void drain.catch((failure: unknown) => { console.error("[tend] shutdown after a fatal error did not run:", failure) })
    },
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
