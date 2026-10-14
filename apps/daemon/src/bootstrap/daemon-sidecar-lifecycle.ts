import { lstat, unlink } from "node:fs/promises"
import { Socket } from "node:net"
import { withDeadline } from "../runtime/deadline"
import type { Timers } from "../runtime/timers"
import { DaemonStartupInterrupted, type DaemonRuntime, type DaemonScope, type DrainProgress } from "../runtime/daemon-runtime"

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

// Supplemental liveness evidence for a socket already held by a dead-owner
// lock handoff. This probe itself never grants unlink authority.
export const probeDaemonSocketInactive = async (options: {
  readonly scope: DaemonScope
  readonly timers: Timers
  readonly path: string
}): Promise<boolean> => {
  const socket = new Socket()
  const result = Promise.withResolvers<boolean>()
  const closed = Promise.withResolvers<void>()
  const scope = options.scope.child(() => {
    socket.destroy()
    result.reject(new DaemonStartupInterrupted())
  })
  socket.once("close", () => closed.resolve())
  socket.once("connect", () => result.resolve(false))
  socket.once("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "ECONNREFUSED") result.resolve(true)
    else result.reject(error)
  })
  scope.own(() => withDeadline(closed.promise, {
    ms: 1_000, timers: options.timers,
    expired: () => { throw new Error("The stale daemon socket probe did not close within1000ms.") },
  }))
  let primary: unknown
  let failed = false
  try {
    socket.connect(options.path)
    const inactive = await withDeadline(result.promise, {
      ms: 1_000, timers: options.timers,
      expired: () => { throw new Error("The stale daemon socket probe was ambiguous after1000ms.") },
    })
    if (!scope.accepting) throw new DaemonStartupInterrupted()
    return inactive
  } catch (error) { primary = error; failed = true; throw error }
  finally {
    try { await scope.close() }
    catch (cleanup) {
      if (failed) throw new AggregateError([primary, cleanup], "Daemon socket probe and cleanup failed.")
      throw cleanup
    }
  }
}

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

export const bootDaemonWithRollback = async <Value>(options: {
  readonly runtime: DaemonRuntime
  readonly start: () => Promise<Value>
  readonly removeLock: () => Promise<void>
  readonly removeSocket: () => Promise<void>
}): Promise<Value> => {
  try {
    return await options.runtime.boot(options.start)
  } catch (startupFailure) {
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

const OWNER_DRAIN_GRACE_MS = 5_000

const spokenList = (words: readonly string[]): string =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`

const describeUnsettled = (progress: DrainProgress): string => {
  const parts: string[] = []
  if (progress.draining.length === 1) parts.push(`the ${progress.draining[0]} phase never settled`)
  if (progress.draining.length > 1) parts.push(`the ${spokenList(progress.draining)} phases never settled`)
  if (progress.waiting.length > 0) parts.push(`${spokenList(progress.waiting)} never began draining`)
  if (parts.length === 0) return "admitted work never settled"
  return parts.join("; ")
}

export type DaemonShutdown = (
  fatal?: { readonly reason: unknown; readonly origin: string },
) => Promise<void>

export const createDaemonShutdown = (options: {
  readonly timers: Timers
  readonly stopOwners: () => Promise<void>
  readonly drainProgress: () => DrainProgress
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
      const owners = await withDeadline<StopOutcome>(observe(options.stopOwners), {
        ms: grace,
        timers: options.timers,
        expired: () => {
          return {
            status: "rejected",
            reason: new Error(
              `Shutdown abandoned the owner drain after ${grace}ms; ${describeUnsettled(options.drainProgress())}.`,
            ),
          }
        },
      })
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

export const installFatalHandlers = (options: {
  readonly process: Pick<NodeJS.Process, "on">
  readonly log: (message: string, detail?: unknown) => void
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
