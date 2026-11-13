import { messageOf } from "../../../../packages/protocol/src/errors"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"

export const GIB = 1024 ** 3
export const CONVERSATION_START_BYTES = GIB
export const ADMITTED_SETTLE_MS = 60_000
export const HEAD_PATIENCE_MS = 120_000
export const WAITING_RECHECK_MS = 5_000
export const DERIVED_FLOOR_SHARE = 0.25
export const DEFAULT_CPU_LIMIT_PERCENT = 60

export type MemoryReading = { readonly totalBytes: number; readonly availableBytes: number }
export type MemoryProbe = { read(): Promise<MemoryReading> }
/** The share of the last minute some task waited for a CPU, in percent, or
 *  `null` on a machine that does not say. */
export type CpuProbe = { read(): Promise<number | null> }
export type WaitReason = "memory" | "cpu"
export type StartedBy = "blocking" | "person" | "automatic"
export type FloorSource = "set" | "derived"

export type MemoryFacts = {
  readonly totalBytes: number
  readonly availableBytes: number
  readonly floorBytes: number
  readonly floor: FloorSource
  readonly waiting: number
  readonly reservedBytes: number
  readonly cpuPressurePercent: number | null
  readonly cpuLimitPercent: number
}

export type MemoryAsk = { readonly key: string; readonly owner: string; readonly bytes: number; readonly by: StartedBy }
export type MemoryAnswer = { readonly state: "admitted" } | { readonly state: "waiting"; readonly ahead: number; readonly for: WaitReason }

/** A start in the machine's line. `waitsForCpu` holds an automatic start
 *  while the CPU is saturated; a person's or a blocking start never waits
 *  for CPU. */
export type MemoryWait = {
  readonly key: string
  readonly bytes: number
  readonly by: StartedBy
  readonly waitsForCpu: boolean
  readonly signal?: AbortSignal
  readonly onWaiting: (reason: WaitReason) => void
}

/** An admitted start's hold on memory the machine does not show yet:
 *  `settled` once the work runs, and the machine counts it itself. */
export type MemoryHold = { settled(): void }

export type MemoryAdmission = {
  wait(start: MemoryWait): Promise<MemoryHold>
  ask(ask: MemoryAsk): Promise<MemoryAnswer>
  ahead(start: string): void
  settle(owner: string, key: string): void
  withdraw(owner: string, key: string): void
  retire(owner: string): void
  facts(): Promise<MemoryFacts>
}

type Waiter = {
  readonly id: string
  readonly start: string | null
  readonly bytes: number
  readonly by: StartedBy
  readonly waitsForCpu: boolean
  readonly admit: () => void
}

const RANK: Readonly<Record<StartedBy, number>> = { blocking: 0, person: 1, automatic: 2 }

type Reservation = { readonly id: string; readonly bytes: number; readonly until: number }

const STOPPING = "The daemon is stopping."

export const derivedFloorOf = (totalBytes: number): number => Math.floor(totalBytes * DERIVED_FLOOR_SHARE)

const requireBytes = (bytes: number, what: string): number => {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new Error(`${what} must be a whole number of bytes above zero.`)
  return bytes
}

const ticketId = (owner: string, key: string): string => JSON.stringify([owner, key])

export const createMemoryAdmission = (options: {
  readonly scope: DaemonScope
  readonly probe: MemoryProbe
  readonly cpu: CpuProbe
  readonly cpuLimitSetting: () => number
  readonly clock: OwnerClock
  readonly floorSetting: () => number | null
  readonly report: Report
}): MemoryAdmission => {
  const { scope, probe, clock } = options
  const line: Waiter[] = []
  const granted = new Set<string>()
  const ticketOwners = new Map<string, string>()
  const markedAhead = new Set<string>()
  let reservations: Reservation[] = []
  const reasons = new Map<string, WaitReason>()
  let headSkippedSince: { readonly id: string; readonly at: number } | undefined
  let recheck: unknown
  let pumping: Promise<void> | undefined
  let again = false
  let probeFailing = false
  let cpuFailing = false
  let stopped = false

  const floorOf = (totalBytes: number): { floorBytes: number; floor: FloorSource } => {
    const set = options.floorSetting()
    return set === null ? { floorBytes: derivedFloorOf(totalBytes), floor: "derived" } : { floorBytes: set, floor: "set" }
  }

  const read = async (): Promise<MemoryReading | null> => {
    try {
      const reading = await probe.read()
      if (probeFailing) options.report("[tend] the machine's memory reads again; starts wait for memory again.")
      probeFailing = false
      return reading
    } catch (error) {
      if (!probeFailing) options.report(`[tend] the machine's memory could not be read, so starts are not waiting for memory: ${messageOf(error)}`)
      probeFailing = true
      return null
    }
  }

  const readCpu = async (): Promise<number | null> => {
    try {
      const percent = await options.cpu.read()
      if (cpuFailing) options.report("[tend] the machine's CPU pressure reads again; starts wait for CPU again.")
      cpuFailing = false
      return percent
    } catch (error) {
      if (!cpuFailing) options.report(`[tend] the machine's CPU pressure could not be read, so starts are not waiting for CPU: ${messageOf(error)}`)
      cpuFailing = true
      return null
    }
  }

  const reservedNow = (): number => {
    const now = clock.now()
    reservations = reservations.filter((reservation) => reservation.until > now)
    return reservations.reduce((sum, reservation) => sum + reservation.bytes, 0)
  }

  const disarm = (): void => {
    if (recheck === undefined) return
    clock.clearTimeout(recheck)
    recheck = undefined
  }

  const arm = (): void => {
    disarm()
    if (stopped || line.length === 0) return
    recheck = clock.setTimeout(() => {
      recheck = undefined
      pump().catch((error: unknown) => { options.report("[tend] the memory line could not be checked:", error) })
    }, WAITING_RECHECK_MS)
  }

  const settleReservation = (id: string): void => {
    const before = reservations.length
    reservations = reservations.filter((reservation) => reservation.id !== id)
    if (reservations.length !== before) pump().catch((error: unknown) => { options.report("[tend] the memory line could not be checked:", error) })
  }

  const admitAt = (at: number): void => {
    const [waiter] = line.splice(at, 1)
    reasons.delete(waiter!.id)
    reservations.push({ id: waiter!.id, bytes: waiter!.bytes, until: clock.now() + ADMITTED_SETTLE_MS })
    waiter!.admit()
  }

  const headOutOfPatience = (head: Waiter): boolean => {
    if (headSkippedSince === undefined || headSkippedSince.id !== head.id) return false
    return clock.now() - headSkippedSince.at >= HEAD_PATIENCE_MS
  }

  const admitHeads = (reading: MemoryReading | null, cpu: number | null): void => {
    const cpuBusy = cpu !== null && cpu > options.cpuLimitSetting()
    const fits = (waiter: Waiter): boolean => {
      const memoryFits = reading === null || reading.availableBytes - reservedNow() - waiter.bytes >= floorOf(reading.totalBytes).floorBytes
      const cpuHolds = cpuBusy && waiter.waitsForCpu && waiter.by === "automatic"
      if (memoryFits && !cpuHolds) return true
      reasons.set(waiter.id, memoryFits ? "cpu" : "memory")
      return false
    }
    while (line.length > 0) {
      const head = line[0]!
      if (fits(head)) {
        if (headSkippedSince?.id === head.id) headSkippedSince = undefined
        admitAt(0)
        continue
      }
      if (headOutOfPatience(head)) return
      const later = line.findIndex((waiter, at) => at > 0 && fits(waiter))
      if (later === -1) return
      if (headSkippedSince?.id !== head.id) headSkippedSince = { id: head.id, at: clock.now() }
      admitAt(later)
    }
  }

  const pass = async (): Promise<void> => {
    do {
      again = false
      const [reading, cpu] = line.length === 0 ? [null, null] : await Promise.all([read(), readCpu()])
      if (stopped) return
      admitHeads(reading, cpu)
    } while (again)
    arm()
  }

  const pump = (): Promise<void> => {
    if (pumping !== undefined) {
      again = true
      return pumping
    }
    pumping = pass().finally(() => { pumping = undefined })
    return pumping
  }

  const enqueue = (waiter: Waiter): void => {
    const after = line.findIndex((other) => RANK[other.by] > RANK[waiter.by])
    if (after === -1) line.push(waiter)
    else line.splice(after, 0, waiter)
  }

  const leave = (id: string): boolean => {
    const at = line.findIndex((waiter) => waiter.id === id)
    if (at === -1) return false
    line.splice(at, 1)
    reasons.delete(id)
    return true
  }

  const assertOpen = (): void => {
    if (stopped || !scope.accepting) throw new Error(STOPPING)
  }

  const stops = new Set<(error: Error) => void>()
  scope.own(() => {
    stopped = true
    disarm()
    line.length = 0
    reasons.clear()
    granted.clear()
    ticketOwners.clear()
    markedAhead.clear()
    for (const stop of [...stops]) stop(new Error(STOPPING))
  })

  let waits = 0

  const wait = async (start: MemoryWait): Promise<MemoryHold> => {
    assertOpen()
    requireBytes(start.bytes, "A start's memory")
    const id = `wait:${String(++waits)}:${start.key}`
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const stop = (error: Error): void => { reject(error) }
    const aborted = (): void => {
      if (leave(id)) reject(start.signal?.reason ?? new Error(STOPPING))
    }
    stops.add(stop)
    start.signal?.addEventListener("abort", aborted, { once: true })
    const by = markedAhead.delete(start.key) ? "blocking" : start.by
    enqueue({ id, start: start.key, bytes: start.bytes, by, waitsForCpu: start.waitsForCpu, admit: resolve })
    try {
      await pump()
      if (line.some((waiter) => waiter.id === id)) start.onWaiting(reasons.get(id) ?? "memory")
      await promise
      return { settled: () => { settleReservation(id) } }
    } finally {
      stops.delete(stop)
      start.signal?.removeEventListener("abort", aborted)
      leave(id)
    }
  }

  const ask = async (ask: MemoryAsk): Promise<MemoryAnswer> => {
    assertOpen()
    requireBytes(ask.bytes, "A start's memory")
    const id = ticketId(ask.owner, ask.key)
    const queued = (): boolean => line.some((waiter) => waiter.id === id)
    if (!granted.has(id) && !queued()) {
      ticketOwners.set(id, ask.owner)
      enqueue({ id, start: null, bytes: ask.bytes, by: ask.by, waitsForCpu: true, admit: () => { granted.add(id) } })
    }
    await pump()
    if (granted.delete(id)) {
      ticketOwners.delete(id)
      return { state: "admitted" }
    }
    return { state: "waiting", ahead: line.findIndex((waiter) => waiter.id === id), for: reasons.get(id) ?? "memory" }
  }

  const forget = (id: string): void => {
    granted.delete(id)
    ticketOwners.delete(id)
    if (leave(id)) pump().catch((error: unknown) => { options.report("[tend] the memory line could not be checked:", error) })
  }

  const ahead = (start: string): void => {
    const at = line.findIndex((waiter) => waiter.start === start)
    if (at === -1) {
      markedAhead.add(start)
      return
    }
    const [waiter] = line.splice(at, 1)
    enqueue({ ...waiter!, by: "blocking" })
    pump().catch((error: unknown) => { options.report("[tend] the memory line could not be checked:", error) })
  }

  const withdraw = (owner: string, key: string): void => { forget(ticketId(owner, key)) }

  const settle = (owner: string, key: string): void => { settleReservation(ticketId(owner, key)) }

  const retire = (owner: string): void => {
    for (const [id, held] of [...ticketOwners]) if (held === owner) forget(id)
  }

  const facts = async (): Promise<MemoryFacts> => {
    const [reading, cpu] = await Promise.all([probe.read(), readCpu()])
    return {
      totalBytes: reading.totalBytes,
      availableBytes: reading.availableBytes,
      ...floorOf(reading.totalBytes),
      waiting: line.length,
      reservedBytes: reservedNow(),
      cpuPressurePercent: cpu,
      cpuLimitPercent: options.cpuLimitSetting(),
    }
  }

  return { wait, ask, ahead, settle, withdraw, retire, facts }
}
