
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type { Timers } from "./timers"

export type ForeignJoin =
  | "settled"
  | { readonly boundMs: number; readonly timers: Timers; readonly overrun: "fails" }
  | {
    readonly boundMs: number
    readonly timers: Timers
    readonly overrun: "released"
    readonly work: string
    readonly report: (unjoined: ForeignWorkUnjoinedError) => void
  }

export class ForeignWorkUnjoinedError extends Error {
  constructor(boundMs: number, work?: string) {
    super(work === undefined
      ? `Cancelled foreign work did not settle within ${boundMs} ms.`
      : `${work} did not end within ${boundMs} ms of its cancellation.`)
    this.name = "ForeignWorkUnjoinedError"
  }
}

export type ForeignSettle<A> = {
  succeed(value: A): void
  fail(error: unknown): void
}

const joinWithin = (acknowledged: Promise<void>, join: ForeignJoin): Effect.Effect<void> =>
  join === "settled"
    ? Effect.promise(() => acknowledged)
    : Effect.async<void>((resume) => {
      const { timers } = join
      let done = false
      const timer = timers.setTimeout(() => {
        if (done) return
        done = true
        if (join.overrun === "fails") { resume(Effect.die(new ForeignWorkUnjoinedError(join.boundMs))); return }
        join.report(new ForeignWorkUnjoinedError(join.boundMs, join.work))
        resume(Effect.void)
      }, join.boundMs)
      void acknowledged.then(() => {
        if (done) return
        done = true
        timers.clearTimeout(timer)
        resume(Effect.void)
      })
    })

const cancelAndJoin = (
  cancel: () => void | Promise<void>,
  join: ForeignJoin,
): Effect.Effect<void> => Effect.suspend(() => {
  const failures: unknown[] = []
  let acknowledged: Promise<void>
  try {
    acknowledged = Promise.resolve(cancel()).then(() => undefined, (error) => { failures.push(error) })
  } catch (error) {
    failures.push(error)
    acknowledged = Promise.resolve()
  }
  return joinWithin(acknowledged, join).pipe(
    Effect.exit,
    Effect.flatMap((joined) => {
      if (Exit.isFailure(joined)) failures.push(...Cause.defects(joined.cause))
      if (failures.length === 0) return Effect.void
      if (failures.length === 1) return Effect.die(failures[0])
      return Effect.die(new AggregateError(failures, "Foreign work cancellation did not finish cleanly."))
    }),
  )
})

export const foreignPromise = <A>(
  start: (signal: AbortSignal) => Promise<A>,
  join: ForeignJoin,
): Effect.Effect<A, unknown> => Effect.async<A, unknown>((resume) => {
  const controller = new AbortController()
  let running: Promise<A>
  try { running = Promise.resolve(start(controller.signal)) } catch (error) { resume(Effect.fail(error)); return }
  const settled = running.then(
    (value) => { resume(Effect.succeed(value)) },
    (error) => { resume(Effect.fail(error)) },
  )
  return cancelAndJoin(() => { controller.abort(); return settled }, join)
})

export const foreignCallback = <A>(
  register: (settle: ForeignSettle<A>) => void | (() => void | Promise<void>),
  join: ForeignJoin = "settled",
): Effect.Effect<A, unknown> => Effect.async<A, unknown>((resume) => {
  let cancel: void | (() => void | Promise<void>)
  try {
    cancel = register({
      succeed: (value) => resume(Effect.succeed(value)),
      fail: (error) => resume(Effect.fail(error)),
    })
  } catch (error) { resume(Effect.fail(error)); return }
  if (typeof cancel !== "function") return
  return cancelAndJoin(cancel, join)
})

export const sleepOn = (timers: Timers, delayMs: number): Effect.Effect<void, unknown> =>
  foreignCallback<void>(({ succeed }) => {
    const handle = timers.setTimeout(() => succeed(undefined), delayMs)
    return () => timers.clearTimeout(handle)
  })

export const awaitSignal = (signal: Promise<void>): Effect.Effect<void, unknown> =>
  foreignCallback<void>(({ succeed, fail }) => {
    let waiting = true
    signal.then(() => { if (waiting) succeed(undefined) }, (error: unknown) => { if (waiting) fail(error) })
    return () => { waiting = false }
  })
