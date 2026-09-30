import { Effect, Exit } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignCallback } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"
import type { ManagedWork } from "../../../../packages/tend/src/index"
import { report as defaultReport } from "../runtime/report"

export const MANAGED_WORK_TEARDOWN_TIMEOUT_MS = 5_000
export const MANAGED_WORK_START_ERROR =
  "tend.manage start must synchronously return managed work with a result Promise and teardown function."
export const MANAGED_WORK_TEARDOWN_ERROR =
  "Managed work teardown failed or did not finish within 5 seconds."
export const MANAGED_WORK_TEARDOWN_DIAGNOSTIC =
  "[tend] managed work teardown failed or exceeded its bound."

type Outcome<T> =
  | { readonly kind: "fulfilled"; readonly value: T }
  | { readonly kind: "rejected"; readonly error: unknown }

export type ManagedWorkScope = {
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  /** Closes admission synchronously, triggers every teardown, and returns
   *  the bounded drain of work already admitted. */
  retire(error: Error): Promise<void>
}

const isObjectLike = (
  value: unknown,
): value is Record<PropertyKey, unknown> | ((...args: never[]) => unknown) =>
  (typeof value === "object" && value !== null) || typeof value === "function"

/** Assimilate a real Promise across realms without relying on
 *  `instanceof Promise`. The synchronous return-shape check still rejects an
 *  async `start`, because that Promise does not itself carry `result` and
 *  `teardown`. */
const promised = <T>(value: unknown): Promise<T> => {
  if (!isObjectLike(value)) throw new Error(MANAGED_WORK_START_ERROR)
  let then: unknown
  try {
    then = Reflect.get(value, "then")
  } catch {
    throw new Error(MANAGED_WORK_START_ERROR)
  }
  if (typeof then !== "function") throw new Error(MANAGED_WORK_START_ERROR)
  return new Promise<T>((resolve, reject) => {
    try {
      Reflect.apply(then, value, [resolve, reject])
    } catch (error) {
      reject(error)
    }
  })
}

/** Invalid starts can still have created rejected native Promises. Observe
 * those handles across realms without calling arbitrary `then` properties. */
const observeInvalidPromise = (value: unknown): void => {
  try { Reflect.apply(Promise.prototype.then, value, [() => undefined, () => undefined]) }
  catch { /* Non-Promises have no native rejection to observe. */ }
}

export const createManagedWorkScope = ({
  scope: parent,
  retirementError: defaultRetirementError = new Error("This managed-work scope is retired."),
  timeoutMs = MANAGED_WORK_TEARDOWN_TIMEOUT_MS,
  timers,
  diagnose = defaultReport as (message: string) => void,
}: {
  scope: DaemonScope
  retirementError?: Error
  timeoutMs?: number
  timers?: Timers
  diagnose?: (message: string) => void
}): ManagedWorkScope => {
  let retirementError: Error | undefined
  /** The one retirement reason: whichever of retire() or admission closing
   *  arrives first fixes it. */
  const retired = () => retirementError ??= defaultRetirementError
  const scope = parent.child(retired)

  const reportTeardownFailure = (): void => {
    try {
      void Promise.resolve(diagnose(MANAGED_WORK_TEARDOWN_DIAGNOSTIC)).catch(() => {})
    } catch {
      // Diagnostics must never replace or delay the primary outcome.
    }
  }
  // The production clock is the fiber's own; injected timers are foreign work.
  const delay = timers === undefined ? Effect.sleep(timeoutMs) : foreignCallback<void>(settle => {
    const timer = timers.setTimeout(() => settle.succeed(undefined), timeoutMs)
    return () => timers.clearTimeout(timer)
  })
  const timedOut = delay.pipe(Effect.as(false), Effect.interruptible)

  const manage = <T>(start: () => ManagedWork<T>): Promise<T> => {
    if (!scope.accepting) return Promise.reject(retired())
    const managed = Promise.withResolvers<T>()
    // The drain owns rejection even if the author has not resumed to observe it.
    void managed.promise.catch(() => undefined)
    const ready = Promise.withResolvers<
      | { kind: "started"; outcome: Outcome<T>; cleanup: Promise<boolean> }
      | { kind: "invalid"; error: unknown }
    >()
    let work: { teardown(): void | Promise<void> } | undefined
    let winner: Outcome<T> | undefined
    let teardownStarted = false
    const beginTeardown = () => {
      if (!work || !winner || teardownStarted) return
      teardownStarted = true
      let cleanup: Promise<boolean>
      try {
        // Start synchronously at the winning callback, even during retirement.
        cleanup = Promise.resolve(work.teardown()).then(() => true, () => false)
      } catch { cleanup = Promise.resolve(false) }
      ready.resolve({ kind: "started", outcome: winner, cleanup })
    }
    const claim = (outcome: Outcome<T>) => {
      if (winner !== undefined) return
      winner = outcome
      beginTeardown()
    }
    const driver = Effect.gen(function*() {
      const slot = yield* Effect.promise(() => ready.promise)
      if (slot.kind === "invalid") { managed.reject(slot.error); return }
      // Parent cancellation joins this bounded driver. Only the two foreign
      // waits are interruptible, so the losing wait never holds the timeout up.
      const cleaned = yield* Effect.exit(Effect.raceFirst(
        Effect.interruptible(Effect.promise(() => slot.cleanup)),
        timedOut,
      ))
      const succeeded = Exit.isSuccess(cleaned) && cleaned.value
      if (!succeeded && slot.outcome.kind === "fulfilled") {
        managed.reject(new Error(MANAGED_WORK_TEARDOWN_ERROR))
      } else {
        if (!succeeded) reportTeardownFailure()
        if (slot.outcome.kind === "fulfilled") managed.resolve(slot.outcome.value)
        else managed.reject(slot.outcome.error)
      }
    }).pipe(Effect.uninterruptible)
    // runFork registers its child custody before entering the waiting driver;
    // both precede arbitrary synchronous start code.
    scope.runFork(driver, () => claim({ kind: "rejected", error: retired() }))
    let candidate: unknown
    let rawResult: unknown
    try {
      candidate = start()
      if (!isObjectLike(candidate)) throw new Error(MANAGED_WORK_START_ERROR)
      const teardown = Reflect.get(candidate, "teardown")
      if (typeof teardown !== "function") throw new Error(MANAGED_WORK_START_ERROR)
      rawResult = Reflect.get(candidate, "result")
      const result = promised<T>(rawResult)
      work = { teardown: () => Reflect.apply(teardown, candidate, []) }
      beginTeardown()
      void result.then(
        value => claim({ kind: "fulfilled", value }),
        error => claim({ kind: "rejected", error }),
      )
    } catch (error) {
      observeInvalidPromise(candidate)
      if (rawResult !== undefined) observeInvalidPromise(rawResult)
      else if (isObjectLike(candidate)) {
        // A bad teardown can precede reading result. Observe an already
        // returned data property, without invoking another authored getter.
        try {
          const result = Reflect.getOwnPropertyDescriptor(candidate, "result")
          if (result && "value" in result) observeInvalidPromise(result.value)
        } catch { /* Secondary inspection cannot replace the shape refusal. */ }
      }
      ready.resolve({ kind: "invalid", error })
    }
    return managed.promise
  }

  return {
    manage,
    // scope.close() is memoized before it runs any teardown, so a reentrant
    // retire() from inside one observes this same drain.
    retire: error => {
      retirementError ??= error
      return scope.close()
    },
  }
}
