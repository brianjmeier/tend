import type { Launch, RetirableTerminalSpawn, Terminal } from "../../../../packages/tend/src/index"
import type { Timers } from "../runtime/timers"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import { withDeadline } from "../runtime/deadline"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { mapConcurrent } from "../runtime/map-concurrent"
import { reporterOf, type Report } from "../runtime/report"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import { messageOf } from "../../../../packages/protocol/src/errors"

export interface TerminalSpawn {
  readonly result: Promise<string>
  beginCommit(id: string): void
  accept(): void
  retire(): Promise<void>
}

const ALIVE_POLL_CONCURRENCY = 8
const ADAPTER_CALL_TIMEOUT_MS = 5_000
const ORPHAN_CLEANUP_CAPACITY = 64
const ORPHAN_CLEANUP_MAX_ATTEMPTS = 4
const ADAPTER_CALL_TIMEOUT_MESSAGE = "The terminal adapter did not answer within 5 seconds."
const SHUTDOWN_CUT_MS = OWNER_STOP_BOUND_MS
const SHUTDOWN_CUT_MESSAGE = `The terminal adapter did not answer within ${SHUTDOWN_CUT_MS} ms of the daemon's shutdown.`

export const createTerminalRuntime = (options: {
  scope: DaemonScope
  beforeDrain?: () => Promise<void>
  timers: Timers
  launchEnvironment: LaunchEnvironment
  orphanCleanupCapacity?: number
  orphanCleanupMaxAttempts?: number
  report?: Report
}) => {
  const { timers } = options
  const report = reporterOf(options.report)
  let shutdownCut = false
  let shutdownCutTimer: unknown
  const cutOffs = new Set<() => void>()
  let stopListening = (): void => {}
  const armShutdownCut = () => {
    shutdownCutTimer = timers.setTimeout(() => {
      shutdownCut = true
      for (const cutOff of cutOffs) cutOff()
    }, SHUTDOWN_CUT_MS)
  }
  const scope = options.scope.child((reason) => {
    if (reason === "shutdown") armShutdownCut()
    else stopListening = options.scope.onShutdown(armShutdownCut)
  }, options.beforeDrain)
  const operations = scope.child()
  const cutAtShutdown = (cutOff: Error): { readonly cut: Promise<never>; release(): void } => {
    const cut = Promise.withResolvers<never>()
    void cut.promise.catch(() => undefined)
    const fire = () => cut.reject(cutOff)
    if (shutdownCut) fire()
    else cutOffs.add(fire)
    return { cut: cut.promise, release: () => { cutOffs.delete(fire) } }
  }
  const timedAdapterCall = async <Result>(
    call: () => Promise<Result>,
    options: {
      compensateLate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    const pending = Promise.resolve().then(call)
    const timeout = new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    const cutOff = new Error(SHUTDOWN_CUT_MESSAGE)
    const shutdown = cutAtShutdown(cutOff)
    try {
      return await withDeadline(Promise.race([pending, shutdown.cut]), { ms: ADAPTER_CALL_TIMEOUT_MS, timers, expired: () => { throw timeout } })
    } catch (error) {
      if (error === timeout || error === cutOff) {
        void pending
          .then(
            (result) => options.compensateLate?.(result),
            (lateError) => {
              report(
                "[tend] a retired adapter call failed:",
                messageOf(lateError),
              )
            },
          )
          .catch((cleanupError) => {
            report(
              "[tend] a retired adapter call could not be reconciled:",
              messageOf(cleanupError),
            )
          })
      }
      throw error
    } finally { shutdown.release() }
  }

  type OrphanCleanup = {
    readonly terminal: Terminal
    readonly terminalSessionId: string
    attempts: number
    nextAttemptPoll: number
    exhausted: boolean
    lastFailure?: unknown
    inFlight?: Promise<void>
  }
  const orphanCleanupCapacity =
    Math.max(
      1,
      Math.trunc(
        options.orphanCleanupCapacity ?? ORPHAN_CLEANUP_CAPACITY,
      ),
    )
  const orphanCleanupMaxAttempts =
    Math.max(
      1,
      Math.trunc(
        options.orphanCleanupMaxAttempts ?? ORPHAN_CLEANUP_MAX_ATTEMPTS,
      ),
    )
  const orphanCleanups = new Map<Terminal, Map<string, OrphanCleanup>>()
  let orphanCleanupCount = 0
  let cleanupReservations = 0
  let cleanupPoll = 0

  const cleanupObligations = (): OrphanCleanup[] =>
    [...orphanCleanups.values()].flatMap((bySessionId) => [
      ...bySessionId.values(),
    ])

  const getOrphanCleanup = (
    terminal: Terminal,
    terminalSessionId: string,
  ): OrphanCleanup => {
    let bySessionId = orphanCleanups.get(terminal)
    if (bySessionId === undefined) {
      bySessionId = new Map()
      orphanCleanups.set(terminal, bySessionId)
    }
    let obligation = bySessionId.get(terminalSessionId)
    if (obligation === undefined) {
      obligation = {
        terminal,
        terminalSessionId,
        attempts: 0,
        nextAttemptPoll: cleanupPoll,
        exhausted: false,
      }
      bySessionId.set(terminalSessionId, obligation)
      orphanCleanupCount += 1
    }
    return obligation
  }

  const removeOrphanCleanup = (obligation: OrphanCleanup): void => {
    const bySessionId = orphanCleanups.get(obligation.terminal)
    if (bySessionId?.get(obligation.terminalSessionId) !== obligation) return
    bySessionId.delete(obligation.terminalSessionId)
    if (bySessionId.size === 0) orphanCleanups.delete(obligation.terminal)
    orphanCleanupCount -= 1
  }

  type CleanupAttempt =
    | { readonly ok: true }
    | { readonly ok: false; readonly error: unknown }

  const attemptOrphanCleanup = async (
    obligation: OrphanCleanup,
    mode: "initial" | "routine" | "capacity" | "shutdown",
  ): Promise<CleanupAttempt> => {
    if (obligation.inFlight !== undefined) {
      await obligation.inFlight
      return orphanCleanups
        .get(obligation.terminal)
        ?.get(obligation.terminalSessionId) === obligation
        ? { ok: false, error: obligation.lastFailure }
        : { ok: true }
    }
    if (
      mode === "routine" &&
      (obligation.exhausted || cleanupPoll < obligation.nextAttemptPoll)
    ) {
      return { ok: false, error: obligation.lastFailure }
    }

    let result: CleanupAttempt = { ok: true }
    const attempt = (async () => {
      if (mode === "initial" || mode === "routine") {
        obligation.attempts += 1
      }
      try {
        await timedAdapterCall(() =>
          obligation.terminal.kill(obligation.terminalSessionId, options.launchEnvironment.variables()),
        )
        removeOrphanCleanup(obligation)
      } catch (error) {
        obligation.lastFailure = error
        if (mode === "initial" || mode === "routine") {
          obligation.exhausted =
            obligation.attempts >= orphanCleanupMaxAttempts
          if (!obligation.exhausted) {
            obligation.nextAttemptPoll =
              cleanupPoll + 2 ** (obligation.attempts - 1)
          }
        }
        result = { ok: false, error }
        report(
          `[tend] a retired adapter call could not be reconciled (${obligation.terminal.id} ${obligation.terminalSessionId}):`,
          messageOf(error),
        )
      }
    })()
    obligation.inFlight = attempt.finally(() => {
      obligation.inFlight = undefined
    })
    await obligation.inFlight
    return result
  }

  const reserveCleanupCapacity = async (): Promise<() => void> => {
    if (orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
      const retained = cleanupObligations()[0]
      if (retained === undefined) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
      const result = await attemptOrphanCleanup(retained, "capacity")
      if (!result.ok && orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
        throw new Error(messageOf(result.error))
      }
    }
    if (orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    cleanupReservations += 1
    let released = false
    return () => {
      if (released) return
      released = true
      cleanupReservations -= 1
    }
  }

  type OwnedTerminalSpawn = {
    readonly scope: DaemonScope
    readonly terminal: Terminal
    readonly operation: RetirableTerminalSpawn
    readonly releaseCleanupCapacity: () => void
    phase: "result" | "committing" | "retiring" | "retirement-failed" | "accepted"
    terminalSessionId?: string
    lastFailure?: unknown
    retirement?: Promise<void>
    commitDecision?: ReturnType<typeof Promise.withResolvers<void>>
  }
  const unidentifiedRetirements = new Set<OwnedTerminalSpawn>()

  const acceptTerminalSpawn = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase !== "committing") return
    owned.phase = "accepted"
    owned.releaseCleanupCapacity()
    owned.commitDecision?.resolve()
    void owned.scope.close().catch((error: unknown) =>
      report(`[tend] an accepted terminal spawn's owner did not close cleanly (${owned.terminal.id}):`, messageOf(error)))
  }

  const finishTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase === "accepted") return
    unidentifiedRetirements.delete(owned)
    owned.releaseCleanupCapacity()
  }

  const concludeTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    const terminalSessionId = owned.terminalSessionId
    if (terminalSessionId !== undefined) {
      const obligation = orphanCleanups
        .get(owned.terminal)
        ?.get(terminalSessionId)
      if (obligation !== undefined) removeOrphanCleanup(obligation)
    }
    finishTerminalSpawnRetirement(owned)
  }

  const retainFailedTerminalSpawnRetirement = (
    owned: OwnedTerminalSpawn,
    error: unknown,
  ): void => {
    const terminalSessionId = owned.terminalSessionId
    if (terminalSessionId === undefined) return
    const obligation = getOrphanCleanup(owned.terminal, terminalSessionId)
    if (obligation.attempts === 0) obligation.attempts = 1
    obligation.lastFailure = error
    obligation.exhausted = obligation.attempts >= orphanCleanupMaxAttempts
    if (!obligation.exhausted) {
      obligation.nextAttemptPoll =
        cleanupPoll + 2 ** (obligation.attempts - 1)
    }
    finishTerminalSpawnRetirement(owned)
  }

  const beginTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase !== "result" && owned.phase !== "committing") return
    owned.phase = "retiring"
    try { owned.retirement = Promise.resolve(owned.operation.retire()) }
    catch (error) { owned.retirement = Promise.reject(error) }
    void owned.retirement.catch(() => undefined)
    owned.commitDecision?.resolve()
  }

  const drainTerminalSpawn = async (owned: OwnedTerminalSpawn): Promise<void> => {
    if (owned.phase === "committing") await owned.commitDecision!.promise
    if (owned.phase === "accepted") return
    beginTerminalSpawnRetirement(owned)
    try {
      await timedAdapterCall(() => owned.retirement!, {
        compensateLate: async () => {
          concludeTerminalSpawnRetirement(owned)
        },
      })
      concludeTerminalSpawnRetirement(owned)
    } catch (error) {
      owned.lastFailure = error
      owned.phase = "retirement-failed"
      report(
        `[tend] a retired adapter call could not be reconciled (${owned.terminal.id}):`,
        messageOf(error),
      )
      if (owned.terminalSessionId !== undefined) {
        retainFailedTerminalSpawnRetirement(owned, error)
      } else {
        unidentifiedRetirements.add(owned)
      }
    }
  }

  const retireTerminalSpawn = (owned: OwnedTerminalSpawn): Promise<void> => {
    if (owned.phase === "accepted") return Promise.resolve()
    beginTerminalSpawnRetirement(owned)
    return owned.scope.close()
  }

  const ownTerminalSpawn = (
    scope: DaemonScope,
    terminal: Terminal,
    operation: RetirableTerminalSpawn,
    releaseCleanupCapacity: () => void,
  ): OwnedTerminalSpawn => {
    if (
      typeof operation !== "object" ||
      operation === null ||
      !(operation.result instanceof Promise) ||
      typeof operation.retire !== "function"
    ) {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    const owned: OwnedTerminalSpawn = {
      scope,
      terminal,
      operation,
      releaseCleanupCapacity,
      phase: "result",
    }
    void operation.result.then(
      (terminalSessionId) => {
        owned.terminalSessionId = terminalSessionId
        if (owned.phase === "retirement-failed") {
          const obligation = getOrphanCleanup(terminal, terminalSessionId)
          finishTerminalSpawnRetirement(owned)
          void attemptOrphanCleanup(obligation, "initial")
        }
      },
      () => {},
    )
    return owned
  }

  const startOwnedTerminalSpawn = (
    terminal: Terminal,
    launch: Launch,
    releaseCleanupCapacity: () => void,
  ): OwnedTerminalSpawn => {
    let owned: OwnedTerminalSpawn | undefined
    let acquisition: ReturnType<typeof Promise.withResolvers<OwnedTerminalSpawn | undefined>> | undefined
    let operationScope: DaemonScope | undefined
    try {
      if (!scope.accepting) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
      acquisition = Promise.withResolvers<OwnedTerminalSpawn | undefined>()
      operationScope = operations.child(() => {
        if (owned?.phase === "result") beginTerminalSpawnRetirement(owned)
      })
      const acquired = acquisition.promise
      operationScope.own(async () => {
        const operation = await acquired
        if (operation !== undefined) await drainTerminalSpawn(operation)
      })
      owned = ownTerminalSpawn(
        operationScope,
        terminal,
        terminal.spawn(launch, options.launchEnvironment.variables()),
        releaseCleanupCapacity,
      )
      acquisition.resolve(owned)
      return owned
    } catch (error) {
      acquisition?.resolve(undefined)
      void operationScope?.close()
      releaseCleanupCapacity()
      throw error
    }
  }

  const beginTerminalSpawnCommit = (
    owned: OwnedTerminalSpawn,
    terminalSessionId: string,
  ): void => {
    owned.terminalSessionId = terminalSessionId
    if (owned.phase !== "result") {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    owned.phase = "committing"
    owned.commitDecision = Promise.withResolvers<void>()
  }

  scope.own(async () => {
    try { await operations.close() }
    finally {
      await Promise.all(
        cleanupObligations().flatMap((obligation) =>
          obligation.inFlight === undefined ? [] : [obligation.inFlight],
        ),
      )
      await mapConcurrent(
        cleanupObligations(),
        ALIVE_POLL_CONCURRENCY,
        (obligation) => attemptOrphanCleanup(obligation, "shutdown"),
      )
      for (const obligation of cleanupObligations()) {
        report(
          `[tend] a retired adapter call could not be reconciled (${obligation.terminal.id} ${obligation.terminalSessionId}):`,
          messageOf(obligation.lastFailure),
        )
      }
      for (const owned of unidentifiedRetirements) {
        report(
          `[tend] a retired adapter call could not be reconciled (${owned.terminal.id}):`,
          messageOf(owned.lastFailure),
        )
      }
      stopListening()
      if (shutdownCutTimer !== undefined) timers.clearTimeout(shutdownCutTimer)
    }
  })

  return {
    call: timedAdapterCall,
    reserve: reserveCleanupCapacity,
    start: (terminal: Terminal, launch: Launch, release: () => void): TerminalSpawn => {
      const owned = startOwnedTerminalSpawn(terminal, launch, release)
      return {
        result: owned.operation.result,
        beginCommit: (id) => beginTerminalSpawnCommit(owned, id),
        accept: () => acceptTerminalSpawn(owned),
        retire: () => retireTerminalSpawn(owned),
      }
    },
    poll: async () => {
      cleanupPoll += 1
      await mapConcurrent(
        cleanupObligations(),
        ALIVE_POLL_CONCURRENCY,
        async (obligation) => {
          await attemptOrphanCleanup(obligation, "routine")
        },
      )
    },
    stop: () => scope.close(),
  }
}
