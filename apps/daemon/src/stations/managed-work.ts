import { Effect, Exit } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignCallback } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"
import type { ManagedWork } from "../../../../packages/tend/src/index"
import { report as defaultReport } from "../runtime/report"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"

export const MANAGED_WORK_TEARDOWN_TIMEOUT_MS = OWNER_STOP_BOUND_MS
export const MANAGED_WORK_START_ERROR =
  "tend.manage start must synchronously return managed work with a result Promise and teardown function."
export const MANAGED_WORK_TEARDOWN_ERROR =
  `Managed work teardown failed or did not finish within ${MANAGED_WORK_TEARDOWN_TIMEOUT_MS} ms.`
export const MANAGED_WORK_TEARDOWN_DIAGNOSTIC =
  "[tend] managed work teardown failed or exceeded its bound."

type Outcome<T> =
  | { readonly kind: "fulfilled"; readonly value: T }
  | { readonly kind: "rejected"; readonly error: unknown }

export type ManagedWorkScope = {
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  retire(error: Error): Promise<void>
}

const isObjectLike = (
  value: unknown,
): value is Record<PropertyKey, unknown> | ((...args: never[]) => unknown) =>
  (typeof value === "object" && value !== null) || typeof value === "function"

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

const observeInvalidPromise = (value: unknown): void => {
  try { Reflect.apply(Promise.prototype.then, value, [() => undefined, () => undefined]) }
  catch {  }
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
  const retired = () => retirementError ??= defaultRetirementError
  const scope = parent.child(retired)

  const reportTeardownFailure = (): void => {
    try {
      void Promise.resolve(diagnose(MANAGED_WORK_TEARDOWN_DIAGNOSTIC)).catch(() => {})
    } catch {
    }
  }
  const delay = timers === undefined ? Effect.sleep(timeoutMs) : foreignCallback<void>(settle => {
    const timer = timers.setTimeout(() => settle.succeed(undefined), timeoutMs)
    return () => timers.clearTimeout(timer)
  })
  const timedOut = delay.pipe(Effect.as(false), Effect.interruptible)

  const manage = <T>(start: () => ManagedWork<T>): Promise<T> => {
    if (!scope.accepting) return Promise.reject(retired())
    const managed = Promise.withResolvers<T>()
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
        try {
          const result = Reflect.getOwnPropertyDescriptor(candidate, "result")
          if (result && "value" in result) observeInvalidPromise(result.value)
        } catch {  }
      }
      ready.resolve({ kind: "invalid", error })
    }
    return managed.promise
  }

  return {
    manage,
    retire: error => {
      retirementError ??= error
      return scope.close()
    },
  }
}
