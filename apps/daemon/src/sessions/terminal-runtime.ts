import type { Launch, RetirableTerminalSpawn, Terminal } from "../../../../packages/tend/src/index"
import type { Timers } from "../contexts/loop-host"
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
  timers: Timers
  orphanCleanupCapacity?: number
  orphanCleanupMaxAttempts?: number
}) => {
  const { timers } = options
  let closed = false
  let stopping: Promise<void> | undefined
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
    readonly terminal: Terminal
    readonly operation: RetirableTerminalSpawn
    readonly releaseCleanupCapacity: () => void
    readonly lifecycle: Promise<void>
    settleLifecycle(): void
    phase: "result" | "committing" | "retiring" | "retirement-failed" | "accepted"
    terminalSessionId?: string
    lastFailure?: unknown
    retirementAttempt?: Promise<void>
  }
  const ownedTerminalSpawns = new Set<OwnedTerminalSpawn>()

  const acceptTerminalSpawn = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase !== "committing") return
    owned.phase = "accepted"
    ownedTerminalSpawns.delete(owned)
    owned.releaseCleanupCapacity()
    owned.settleLifecycle()
  }

  const finishTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase === "accepted") return
    ownedTerminalSpawns.delete(owned)
    owned.releaseCleanupCapacity()
    owned.settleLifecycle()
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

  const retireTerminalSpawn = (owned: OwnedTerminalSpawn): Promise<void> => {
    if (owned.phase === "accepted") return Promise.resolve()
    if (owned.retirementAttempt !== undefined) return owned.retirementAttempt
    owned.phase = "retiring"
    owned.retirementAttempt = (async () => {
      try {
        /* The public law closes materialization admission in the retire()
           call itself. Invoke it before entering the asynchronous timeout
           race; the returned promise reports already-admitted cleanup. */
        const retirement = owned.operation.retire()
        await timedAdapterCall(() => retirement, {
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
          owned.settleLifecycle()
        }
      }
    })()
    return owned.retirementAttempt
  }

  const ownTerminalSpawn = (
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
    let settleLifecycle!: () => void
    let lifecycleSettled = false
    const lifecycle = new Promise<void>((resolve) => {
      settleLifecycle = () => {
        if (lifecycleSettled) return
        lifecycleSettled = true
        resolve()
      }
    })
    const owned: OwnedTerminalSpawn = {
      terminal,
      operation,
      releaseCleanupCapacity,
      lifecycle,
      settleLifecycle,
      phase: "result",
    }
    ownedTerminalSpawns.add(owned)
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
    try {
      if (closed) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
      return ownTerminalSpawn(
        terminal,
        terminal.spawn(launch),
        releaseCleanupCapacity,
      )
    } catch (error) {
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
  }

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
    closeAdmission: () => { closed = true },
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
    stop: (): Promise<void> => {
      closed = true
      return stopping ??= (async () => {
        const ownedAtStop = [...ownedTerminalSpawns]
        await Promise.all(
          ownedAtStop.map(async (owned) => {
            if (owned.phase !== "committing") {
              await retireTerminalSpawn(owned)
            }
            await owned.lifecycle
          }),
        )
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
        for (const owned of ownedTerminalSpawns) {
          console.error(
            "[tend] a retired adapter call could not be reconciled:",
            owned.terminal.id,
            messageOf(owned.lastFailure),
          )
        }
      })()
    },
  }
}
