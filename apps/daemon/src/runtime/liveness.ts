/**
 * Liveness, written once: a ledger of who was heard when, expired past a
 * TTL, and the two timer shapes that reap it — a reaper armed at the
 * earliest expiry (device heartbeats) and a periodic sweep chain (board
 * presence, attachment leases). Five owners each carried a copy of these;
 * every copy was a place a TTL or a re-arm could quietly differ.
 *
 * An entry is expired once `heardAt + ttlMs <= at`. Timers are the injected
 * seam; a ledger built without them never arms anything and is swept by
 * its owner's own cadence.
 */

import type { Timers } from "./timers"

export type LivenessLedger<Key, Value = undefined> = {
  /** Record or refresh `key` as heard at `at` (default: now). */
  heard(key: Key, value: Value, at?: number): void
  get(key: Key): Value | undefined
  heardAt(key: Key): number | undefined
  has(key: Key): boolean
  forget(key: Key): boolean
  readonly size: number
  keys(): IterableIterator<Key>
  entries(): IterableIterator<[Key, Value]>
  /** Forget every entry past its TTL as of `at` (default: now); answer them. */
  expire(at?: number): Array<[Key, Value]>
  /** The earliest expiry among live entries, or `undefined` when empty. */
  nextExpiry(): number | undefined
  /** Forget everything and disarm the reaper for good: the owner's stop.
   *  A later `heard` is kept but never reaped. */
  clear(): void
}

export const createLivenessLedger = <Key, Value = undefined>(options: {
  readonly ttlMs: number
  readonly now?: () => number
  /** Given, the ledger arms a reaper at the earliest expiry and re-arms
   *  after every change while entries remain. */
  readonly timers?: Timers
  readonly onExpired?: (expired: ReadonlyArray<[Key, Value]>) => void
}): LivenessLedger<Key, Value> => {
  const now = options.now ?? Date.now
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

  const expire = (at = now()): Array<[Key, Value]> => {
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
    const timers = options.timers
    if (timers === undefined) return
    if (reaper !== undefined) timers.clearTimeout(reaper)
    reaper = undefined
    if (cleared) return
    const next = nextExpiry()
    if (next === undefined) return
    reaper = timers.setTimeout(() => {
      reaper = undefined
      if (cleared) return
      const expired = expire()
      if (expired.length > 0) options.onExpired?.(expired)
      arm()
    }, Math.max(1, next - now()))
  }

  return {
    heard: (key, value, at = now()) => { entries.set(key, { value, heardAt: at }); arm() },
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
      if (reaper !== undefined) options.timers?.clearTimeout(reaper)
      reaper = undefined
    },
  }
}

export type PeriodicSweep = {
  /** Arm the next pass unless one is already pending or the sweep stopped. */
  arm(): void
  /** Stop for good: the pending pass is cleared and no pass is armed again. */
  stop(): void
  readonly armed: boolean
}

/** A one-shot timer chain: each pass runs `sweep`, reports a failure to the
 *  owner, and re-arms only while `again()` says the ledger still needs one. */
export const createPeriodicSweep = (options: {
  readonly timers: Timers
  readonly everyMs: number
  readonly sweep: () => Promise<void>
  readonly report: (error: unknown) => void
  /** Whether the next pass is wanted after this one. Default: always. */
  readonly again?: () => boolean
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
        .finally(() => { if (options.again?.() ?? true) arm() })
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
