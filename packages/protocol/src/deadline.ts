
import type { Timers } from "./timers"

export class DeadlineExceeded extends Error {
  constructor(readonly deadlineMs: number) {
    super(`The wait exceeded its ${deadlineMs} ms deadline.`)
    this.name = "DeadlineExceeded"
  }
}

export type DeadlineOptions<A> = {
  readonly ms: number
  readonly timers: Timers
  readonly expired?: () => A | PromiseLike<A>
}

export const withDeadline = async <A>(
  work: Promise<A> | (() => Promise<A>),
  options: DeadlineOptions<A>,
): Promise<A> => {
  const timers = options.timers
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
    timers.clearTimeout(handle)
  }
}

export type ArmedDeadline = {
  release(): void
  readonly armed: boolean
}

export const armDeadline = (
  options: { readonly ms: number; readonly timers: Timers },
  expired: () => void,
): ArmedDeadline => {
  const timers = options.timers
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
