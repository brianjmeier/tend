/**
 * The daemon's one adapter for foreign Promise and callback work — an
 * authored run, a timer, a fetch, a child process — inside an owned fiber.
 *
 * Three things hold at every such boundary (docs/daemon-runtime-ownership.md):
 *
 * - The work's own outcome is the fiber's outcome. A synchronous start throw
 *   and a rejection are both the typed failure; nothing is cancelled or joined
 *   after the work has spoken, and no cleanup problem ever replaces its error.
 * - Interruption cancels the real thing — the `AbortSignal` fires, or the
 *   registered cancel runs — before the fiber can be considered stopped.
 * - The interrupted fiber joins the cancelled work under a stated bound. The
 *   work's settlement (fulfilled or rejected) is the acknowledgement; a cancel
 *   that throws, or a join that outlives its bound, is a cleanup defect that
 *   the owning scope reports instead of claiming a clean stop.
 */

import { Cause, Effect, Exit } from "effect"

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

/** How an interrupted fiber joins the work it cancelled. `"settled"` retains
 * custody until the real thing settles — an owner chooses it only where an
 * ancestor already bounds the drain, as the daemon's unclean-exit budget
 * bounds an authored loop run. A bound releases the interruption after
 * `boundMs` and reports the still-unsettled work. */
export type ForeignJoin =
  | "settled"
  | { readonly boundMs: number; readonly timers?: Timers }

export class ForeignWorkUnjoinedError extends Error {
  constructor(boundMs: number) {
    super(`Cancelled foreign work did not settle within ${boundMs} ms.`)
    this.name = "ForeignWorkUnjoinedError"
  }
}

export type ForeignSettle<A> = {
  succeed(value: A): void
  fail(error: unknown): void
}

/** Wait for `acknowledged` within the join; never fails, dies past the bound. */
const joinWithin = (acknowledged: Promise<void>, join: ForeignJoin): Effect.Effect<void> =>
  join === "settled"
    ? Effect.promise(() => acknowledged)
    : Effect.async<void>((resume) => {
      const timers = join.timers ?? realTimers
      let done = false
      const timer = timers.setTimeout(() => {
        if (done) return
        done = true
        resume(Effect.die(new ForeignWorkUnjoinedError(join.boundMs)))
      }, join.boundMs)
      void acknowledged.then(() => {
        if (done) return
        done = true
        timers.clearTimeout(timer)
        resume(Effect.void)
      })
    })

/** Run `cancel`, join its acknowledgement, and raise every cleanup problem —
 * cancel failure first — as one defect. Neither step masks the other. */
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

/** Start a foreign Promise inside the fiber. `signal` aborts on interruption;
 * `start` wires it to the real abort, close or kill, or ignores it where the
 * work cannot be cancelled and the join alone retains custody. */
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

/** Register callback work inside the fiber. `register` settles at most once
 * and may return the cancel that interruption runs; a cancel returning a
 * Promise is joined under `join`. */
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
