import type { ManagedWork } from "../../../../packages/tend/src/index"

export const MANAGED_WORK_TEARDOWN_TIMEOUT_MS = 5_000
export const MANAGED_WORK_START_ERROR =
  "tend.manage start must synchronously return managed work with a result Promise and teardown function."
export const MANAGED_WORK_TEARDOWN_ERROR =
  "Managed work teardown failed or did not finish within 5 seconds."
export const MANAGED_WORK_TEARDOWN_DIAGNOSTIC =
  "[tend] managed work teardown failed or exceeded its bound."

type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

type Outcome<T> =
  | { readonly kind: "fulfilled"; readonly value: T }
  | { readonly kind: "rejected"; readonly error: unknown }
  | { readonly kind: "retired"; readonly error: Error }

type ActiveWork = {
  retire(error: Error): void
  readonly drained: Promise<void>
}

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

export const createManagedWorkScope = ({
  timeoutMs = MANAGED_WORK_TEARDOWN_TIMEOUT_MS,
  timers = realTimers,
  diagnose = (message: string) => console.error(message),
}: {
  timeoutMs?: number
  timers?: Timers
  diagnose?: (message: string) => void
} = {}): ManagedWorkScope => {
  const active = new Set<ActiveWork>()
  let closed = false
  let retirement: Promise<void> | undefined
  let retirementError: Error | undefined
  let starting = 0
  let finishStarting: (() => void) | undefined

  const reportTeardownFailure = (): void => {
    try {
      void Promise.resolve(diagnose(MANAGED_WORK_TEARDOWN_DIAGNOSTIC)).catch(
        () => {},
      )
    } catch {
      // Diagnostics are secondary and must never replace the primary outcome.
    }
  }

  const runTeardown = async (teardown: () => void | Promise<void>) => {
    let timer: unknown
    let cleanup: void | Promise<void>
    try {
      /* The call itself is synchronous: retirement triggers teardown before
         it yields, while the returned cleanup may take the bounded window. */
      cleanup = teardown()
    } catch {
      return false
    }
    try {
      const outcome = await Promise.race([
        Promise.resolve(cleanup).then(
          () => "complete" as const,
          () => "failed" as const,
        ),
        new Promise<"timed-out">((resolve) => {
          timer = timers.setTimeout(() => resolve("timed-out"), timeoutMs)
        }),
      ])
      return outcome === "complete"
    } catch {
      return false
    } finally {
      if (timer !== undefined) timers.clearTimeout(timer)
    }
  }

  const manage = <T>(start: () => ManagedWork<T>): Promise<T> => {
    if (closed) {
      return Promise.reject(
        retirementError ?? new Error("This managed-work scope is retired."),
      )
    }

    starting += 1
    let work: ManagedWork<T>
    let result: Promise<T>
    try {
      const candidate = start()
      if (!isObjectLike(candidate)) throw new Error(MANAGED_WORK_START_ERROR)
      const teardown = Reflect.get(candidate, "teardown")
      if (typeof teardown !== "function") {
        throw new Error(MANAGED_WORK_START_ERROR)
      }
      result = promised<T>(Reflect.get(candidate, "result"))
      work = {
        result,
        teardown: () => Reflect.apply(teardown, candidate, []),
      }
    } catch (error) {
      starting -= 1
      if (closed && starting === 0) finishStarting?.()
      return Promise.reject(error)
    }

    let resolveManaged!: (value: T) => void
    let rejectManaged!: (error: unknown) => void
    const managed = new Promise<T>((resolve, reject) => {
      resolveManaged = resolve
      rejectManaged = reject
    })
    let claimed = false
    const claim = (settled: Outcome<T>): void => {
      if (claimed) return
      claimed = true
      void (async () => {
        const teardownSucceeded = await runTeardown(work.teardown)
        if (!teardownSucceeded) {
          if (settled.kind === "fulfilled") {
            rejectManaged(new Error(MANAGED_WORK_TEARDOWN_ERROR))
            return
          }
          reportTeardownFailure()
        }
        if (settled.kind === "fulfilled") resolveManaged(settled.value)
        else rejectManaged(settled.error)
      })()
    }
    const entry: ActiveWork = {
      retire: (error) => claim({ kind: "retired", error }),
      drained: managed.then(
        () => undefined,
        () => undefined,
      ),
    }
    active.add(entry)
    starting -= 1
    if (closed) {
      entry.retire(retirementError!)
      if (starting === 0) finishStarting?.()
    }
    void result.then(
      (value) => claim({ kind: "fulfilled", value }),
      (error) => claim({ kind: "rejected", error }),
    )

    return managed.finally(() => active.delete(entry))
  }

  return {
    manage,
    retire: (error) => {
      if (retirement !== undefined) return retirement
      closed = true
      retirementError = error
      for (const entry of active) entry.retire(error)
      if (starting === 0) {
        retirement = Promise.all(
          [...active].map(({ drained }) => drained),
        ).then(() => undefined)
      } else {
        const startsDrained = new Promise<void>((resolve) => {
          finishStarting = resolve
        })
        retirement = startsDrained.then(() =>
          Promise.all([...active].map(({ drained }) => drained)).then(
            () => undefined,
          ),
        )
      }
      return retirement
    },
  }
}
