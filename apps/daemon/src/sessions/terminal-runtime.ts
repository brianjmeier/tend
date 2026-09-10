import type { Launch, RetirableTerminalSpawn, Terminal } from "../../../../packages/tend/src/index"
import type { Timers } from "../contexts/loop-host"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { mapConcurrent } from "../runtime/map-concurrent"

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
const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** Owns terminal deadlines, unaccepted spawns and bounded orphan reconciliation.
 * Session policy sees an adoption/retirement handle, never its internal phases. */
export const createTerminalRuntime = (options: {
  scope: DaemonScope
  beforeDrain?: () => Promise<void>
  timers: Timers
  orphanCleanupCapacity?: number
  orphanCleanupMaxAttempts?: number
}) => {
  const { timers } = options
  const scope = options.scope.child(undefined, options.beforeDrain)
  const operations = scope.child()
  /** Bound every asynchronous Terminal seam. A call that answers after its
   *  caller timed out still gets reconciled when the verb supplied a
   *  compensation — especially spawn/revive, whose late process would
   *  otherwise be orphaned beyond the state document. */
  const timedAdapterCall = async <Result>(
    call: () => Promise<Result>,
    options: {
      compensateLate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    const pending = Promise.resolve().then(call)
    const timeout = new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    let timeoutHandle: unknown
    try {
      return await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = timers.setTimeout(
            () => reject(timeout),
            ADAPTER_CALL_TIMEOUT_MS,
          )
        }),
      ])
    } catch (error) {
      if (error === timeout) {
        void pending
          .then(
            (result) => options.compensateLate?.(result),
            (lateError) => {
              console.error(
                "[tend] a retired adapter call failed:",
                messageOf(lateError),
              )
            },
          )
          .catch((cleanupError) => {
            console.error(
              "[tend] a retired adapter call could not be reconciled:",
              messageOf(cleanupError),
            )
          })
      }
      throw error
    } finally {
      if (timeoutHandle !== undefined) timers.clearTimeout(timeoutHandle)
    }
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
  /** A terminal process born outside an accepted document remains a named
   *  reconciliation obligation until one bounded kill succeeds. Polling
   *  retries it; no individual cleanup can hold a verb or poll forever. */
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
          obligation.terminal.kill(obligation.terminalSessionId),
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
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          obligation.terminal.id,
          obligation.terminalSessionId,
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

  /** Reserve room for the one external process a spawn/revive may create.
   *  At capacity, one exact retained obligation gets a fresh bounded attempt;
   *  its own adapter error is the refusal if no slot opens. */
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
  // Only inconclusive retirement without an identity remains here. This is
  // resource evidence for diagnostics and a late result, not a drain registry.
  const unidentifiedRetirements = new Set<OwnedTerminalSpawn>()

  const acceptTerminalSpawn = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase !== "committing") return
    owned.phase = "accepted"
    owned.releaseCleanupCapacity()
    owned.commitDecision?.resolve()
    void owned.scope.close().catch((error: unknown) =>
      console.error("[tend] an accepted terminal spawn's owner did not close cleanly:", owned.terminal.id, messageOf(error)))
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
    // Invoke the foreign admission closure in this call, before awaiting the
    // operation scope or racing its already-admitted cleanup against a bound.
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
      console.error(
        "[tend] a retired adapter call could not be reconciled:",
        owned.terminal.id,
        messageOf(error),
      )
      /* A failed retirement is itself the initial cleanup attempt. When
         its result already revealed an identity, retain that exact orphan
         for the ordinary bounded retry schedule without issuing a second
         overlapping kill immediately. */
      if (owned.terminalSessionId !== undefined) {
        retainFailedTerminalSpawnRetirement(owned, error)
      } else {
        /* retire() has synchronously closed materialization admission by
           contract. Its rejected/timed-out completion is diagnosed and
           retained, but it cannot hold shutdown open without a process
           identity on which bounded orphan reconciliation can operate. */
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
        terminal.spawn(launch),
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
    /* Stop retires result-phase operations. A conforming custom adapter may
       still reveal work admitted before retire() while that cleanup is in
       flight; such a result must never overwrite retirement with commit. */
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
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          obligation.terminal.id,
          obligation.terminalSessionId,
          messageOf(obligation.lastFailure),
        )
      }
      for (const owned of unidentifiedRetirements) {
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          owned.terminal.id,
          messageOf(owned.lastFailure),
        )
      }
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
