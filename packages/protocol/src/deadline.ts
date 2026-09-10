/**
 * One deadline for a foreign wait: the work, raced against a timer that is
 * always cleared, whichever side speaks first. Shared by the daemon
 * (`apps/daemon/src/runtime/deadline.ts` re-exports it) and the relay, so
 * every wait on a peer — a header fetch, a stream read, a hello, a home's
 * answer — races the same wrapper rather than its own `Promise.race`.
 *
 * `expired` decides what the deadline says — return a value to answer with it
 * (a probe that reports "not there"), throw to refuse (an adapter call that
 * outran its budget). The thrown object is the caller's own, so a caller can
 * recognise its deadline by identity. Nothing here cancels the work: a caller
 * that can abort passes the abort through `expired` — and may return the
 * work itself from there, so the aborted work's own settlement is the answer
 * and no late rejection is left unobserved; a caller that cannot abort keeps
 * custody of the late answer itself. `apps/mobile/bootstrap/deadline.js`
 * is this module's plain-JS twin for the phone launcher; the twin test pins
 * them together. Imports only the clock seam.
 */

import { realTimers, type Timers } from "./timers"

export class DeadlineExceeded extends Error {
  constructor(readonly deadlineMs: number) {
    super(`The wait exceeded its ${deadlineMs} ms deadline.`)
    this.name = "DeadlineExceeded"
  }
}

export type DeadlineOptions<A> = {
  readonly ms: number
  readonly timers?: Timers
  /** What the deadline answers when it wins — a value, a thenable (the
   *  aborted work itself), or a throw. Default: throw `DeadlineExceeded`. */
  readonly expired?: () => A | PromiseLike<A>
}

export const withDeadline = async <A>(
  work: Promise<A> | (() => Promise<A>),
  options: DeadlineOptions<A>,
): Promise<A> => {
  const timers = options.timers ?? realTimers
  const pending = typeof work === "function" ? Promise.resolve().then(work) : work
  let handle: unknown
  const deadline = new Promise<A>((resolve, reject) => {
    handle = timers.setTimeout(() => {
      if (options.expired === undefined) { reject(new DeadlineExceeded(options.ms)); return }
      try { resolve(options.expired()) } catch (error) { reject(error) }
    }, options.ms)
  })
  try {
    return await Promise.race([pending, deadline])
  } finally {
    /* Always cleared, fired or not: an owner counting its handles sees every one released. */
    timers.clearTimeout(handle)
  }
}

export type ArmedDeadline = {
  /** Disarm; a deadline that already spoke is a no-op to release. */
  release(): void
  readonly armed: boolean
}

/** The same deadline for an event-driven owner — a socket waiting for its
 *  greeting, a ping waiting for its pong — where there is no promise to
 *  race and the release must be synchronous (the event that satisfies it
 *  arrives on the same tick a test's clock reads). `expired` speaks once,
 *  if nothing released the deadline first. */
export const armDeadline = (
  options: { readonly ms: number; readonly timers?: Timers },
  expired: () => void,
): ArmedDeadline => {
  const timers = options.timers ?? realTimers
  let handle: unknown = timers.setTimeout(() => { handle = undefined; expired() }, options.ms)
  return {
    release: () => {
      if (handle === undefined) return
      timers.clearTimeout(handle)
      handle = undefined
    },
    get armed() { return handle !== undefined },
  }
}
