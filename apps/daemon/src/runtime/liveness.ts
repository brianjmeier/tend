
import type { OwnerClock, Timers } from "./timers"

export type LivenessLedger<Key, Value = undefined> = {
  heard(key: Key, value: Value, at: number): void
  get(key: Key): Value | undefined
  heardAt(key: Key): number | undefined
  has(key: Key): boolean
  forget(key: Key): boolean
  readonly size: number
  keys(): IterableIterator<Key>
  entries(): IterableIterator<[Key, Value]>
  expire(at: number): Array<[Key, Value]>
  nextExpiry(): number | undefined
  clear(): void
}

export const createLivenessLedger = <Key, Value = undefined>(options: {
  readonly ttlMs: number
  readonly reaping:
    | { readonly kind: "caller" }
    | { readonly kind: "timer"; readonly clock: OwnerClock; readonly onExpired: (expired: ReadonlyArray<[Key, Value]>) => void }
}): LivenessLedger<Key, Value> => {
  const entries = new Map<Key, { value: Value; heardAt: number }>()
  let reaper: unknown
  let cleared = false

  const nextExpiry = (): number | undefined => {
    let next: number | undefined
    for (const entry of entries.values()) {
      const expiresAt = entry.heardAt + options.ttlMs
      if (next === undefined || expiresAt < next) next = expiresAt
    }
    return next
  }

  const expire = (at: number): Array<[Key, Value]> => {
    const expired: Array<[Key, Value]> = []
    for (const [key, entry] of entries) {
      if (entry.heardAt + options.ttlMs <= at) {
        entries.delete(key)
        expired.push([key, entry.value])
      }
    }
    return expired
  }

  const arm = (): void => {
    const reaping = options.reaping
    if (reaping.kind === "caller") return
    const { now } = reaping.clock
    const timers = reaping.clock
    if (reaper !== undefined) timers.clearTimeout(reaper)
    reaper = undefined
    if (cleared) return
    const next = nextExpiry()
    if (next === undefined) return
    reaper = timers.setTimeout(() => {
      reaper = undefined
      if (cleared) return
      const expired = expire(now())
      if (expired.length > 0) reaping.onExpired(expired)
      arm()
    }, Math.max(1, next - now()))
  }

  return {
    heard: (key, value, at) => { entries.set(key, { value, heardAt: at }); arm() },
    get: (key) => entries.get(key)?.value,
    heardAt: (key) => entries.get(key)?.heardAt,
    has: (key) => entries.has(key),
    forget: (key) => { const had = entries.delete(key); arm(); return had },
    get size() { return entries.size },
    keys: () => entries.keys(),
    *entries() { for (const [key, entry] of entries) yield [key, entry.value] as [Key, Value] },
    expire: (at) => { const expired = expire(at); arm(); return expired },
    nextExpiry,
    clear: () => {
      cleared = true
      entries.clear()
      if (reaper !== undefined && options.reaping.kind === "timer") options.reaping.clock.clearTimeout(reaper)
      reaper = undefined
    },
  }
}

export type PeriodicSweep = {
  arm(): void
  stop(): void
  readonly armed: boolean
}

export const createPeriodicSweep = (options: {
  readonly timers: Timers
  readonly everyMs: number
  readonly sweep: () => Promise<void>
  readonly report: (error: unknown) => void
  readonly again: () => boolean
}): PeriodicSweep => {
  let pending: unknown
  let stopped = false
  const arm = (): void => {
    if (stopped || pending !== undefined) return
    pending = options.timers.setTimeout(() => {
      pending = undefined
      if (stopped) return
      void options.sweep()
        .catch((error: unknown) => { options.report(error) })
        .finally(() => { if (options.again()) arm() })
    }, options.everyMs)
  }
  return {
    arm,
    stop: () => {
      stopped = true
      if (pending !== undefined) options.timers.clearTimeout(pending)
      pending = undefined
    },
    get armed() { return pending !== undefined },
  }
}
