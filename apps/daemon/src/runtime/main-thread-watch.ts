import { AsyncLocalStorage } from "node:async_hooks"

import type { HotFrame, MainThreadSampler } from "./cpu-sample"
import type { Clock, Timers } from "./timers"

const BEAT_MS = 250
const BLOCKED_MS = 1_000
const SAMPLED_BLOCK_MS = 200
export const HOLD_BUDGET_MS = 50
const SLICE_MS = 10
const MB = 1_000_000
const NAMED_HOLDERS = 5
const TALLY_WINDOW_MS = 60_000
const BUSY_SHARE = 0.5
const NAMED_CALLERS = 5
const NAMED_READS = 3
const UNREADABLE_WARN_MS = 3_600_000
const UNREADABLE_HEAP = "[tend] the heap size could not be read; blocked-beat lines leave out what garbage collection freed until it can be."
const UNREADABLE_CPU = "[tend] the main thread's CPU time could not be read; the busy-minute line is left out until it can be."

export type LoadKind = "sent-turn reads" | "skill-directory opens" | "carry walks" | "catalogue builds" | "capability declarations" | "remote catalogue reads"
  | "feed reads" | "bridge peeks" | `${string} listings`
  | "transcript index builds" | `transcript index restarts (${string})` | "transcript row measures" | "transcript row carries"

export type PageReader = "app" | "MCP" | "station" | "relay"

type Loads = Map<LoadKind, number>
type Tally = { calls: number; heldMs: number; readonly loads: Loads }

const operating = new AsyncLocalStorage<Loads>()
const outsideSinks: Loads[] = []

export const countLoad = (kind: LoadKind): void => {
  const loads = operating.getStore() ?? outsideSinks.at(-1)
  loads?.set(kind, (loads.get(kind) ?? 0) + 1)
}

const loadsLine = (loads: Loads): string =>
  [...loads].map(([kind, count]) => `${String(count)} ${kind}`).join(", ")

const percentOf = (share: number): string => `${String(Math.round(share * 100))}%`

const holderLine = (tallies: ReadonlyMap<string, Tally>, windowMs: number): string => {
  const [top] = [...tallies].sort((left, right) => right[1].heldMs - left[1].heldMs)
  if (top === undefined || Math.round(top[1].heldMs) < 1) return "; no named call held it"
  const named = [...tallies.values()].reduce((sum, tally) => sum + tally.heldMs, 0)
  return `; ${top[0]} held it ${percentOf(top[1].heldMs / windowMs)} of the minute, and named calls ${percentOf(named / windowMs)} in all`
}

type PageReads = Map<string, { sessionId: string; by: PageReader; reads: number }>

const pageReadsLine = (pageReads: PageReads): string => {
  if (pageReads.size === 0) return ""
  const readers = [...pageReads.values()].sort((left, right) => right.reads - left.reads)
  const total = readers.reduce((sum, reader) => sum + reader.reads, 0)
  const most = readers.slice(0, NAMED_READS).map(({ sessionId, by, reads }) => `${sessionId} ×${String(reads)} by ${by}`)
  return `; transcript page reads ×${String(total)} (${most.join(", ")})`
}

const slicesLine = (tallies: ReadonlyMap<string, Tally>): string => {
  const sliced = [...tallies]
    .filter(([, tally]) => tally.calls === 0 && Math.round(tally.heldMs) >= 1)
    .map(([operation, tally]) => {
      const held = `${operation} ${String(Math.round(tally.heldMs))} ms`
      return tally.loads.size === 0 ? held : `${held} (${loadsLine(tally.loads)})`
    })
  return sliced.length === 0 ? "" : `; held in slices: ${sliced.join(", ")}`
}

const tallyLine = (busy: number, windowMs: number, tallies: ReadonlyMap<string, Tally>, outside: Loads, pageReads: PageReads, frames: readonly HotFrame[]): string => {
  const callers = [...tallies]
    .filter(([, tally]) => tally.calls > 0)
    .sort((left, right) => right[1].calls - left[1].calls)
    .slice(0, NAMED_CALLERS)
    .map(([operation, tally]) => tally.loads.size === 0
      ? `${operation} ×${String(tally.calls)}`
      : `${operation} ×${String(tally.calls)} (${loadsLine(tally.loads)})`)
  const most = callers.length === 0 ? " No call ran" : ` Most called: ${callers.join(", ")}`
  const rest = outside.size === 0 ? "" : `; outside any call: ${loadsLine(outside)}`
  return `[tend] the main thread was busy ${percentOf(busy)} of the last ${String(TALLY_WINDOW_MS / 1_000)} s${holderLine(tallies, windowMs)}.${most}${pageReadsLine(pageReads)}${slicesLine(tallies)}${rest}${framesLine(frames)}.`
}

export type MainThreadWatch = {
  during<T>(operation: string, work: () => Promise<T>): Promise<T>
  holding<T>(operation: string, work: () => T): T
  slice<T>(operation: string, work: () => T): T
  pageRead(sessionId: string, by: PageReader): void
  phase<T>(name: string, work: () => Promise<T>): Promise<T>
  sliced(operation: string, step: () => boolean): Promise<void>
  timers(owner: string, timers: Timers): Timers
  overBudget(): ReadonlyMap<string, readonly number[]>
  stop(): void
}

export const UNWATCHED: MainThreadWatch = {
  during: (_operation, work) => work(),
  holding: (_operation, work) => work(),
  slice: (_operation, work) => work(),
  pageRead: () => {},
  phase: (_name, work) => work(),
  sliced: async (_operation, step) => { while (!step()) {} },
  timers: (_owner, timers) => timers,
  overBudget: () => new Map(),
  stop: () => {},
}

const overBudgetLine = (overBudget: ReadonlyMap<string, readonly number[]>): string => {
  const named = [...overBudget]
    .map(([operation, holds]) => `${operation} ×${String(holds.length)} (longest ${String(Math.round(Math.max(...holds)))} ms)`)
  return `[tend] holds over the ${String(HOLD_BUDGET_MS)} ms budget in the last ${String(TALLY_WINDOW_MS / 1_000)} s: ${named.join(", ")}.`
}

const holdersLine = (held: ReadonlyMap<string, number>): string => {
  const named = [...held]
    .map(([operation, ms]) => [operation, Math.round(ms)] as const)
    .filter(([, ms]) => ms >= 1)
    .sort((left, right) => right[1] - left[1])
    .slice(0, NAMED_HOLDERS)
  if (named.length === 0) return "no named operation"
  return named.map(([operation, ms]) => `${operation} (${ms} ms)`).join(", ")
}

type Phase = { readonly name: string; readonly startedAt: number; endedAt: number | null }

const phasesLine = (phases: ReadonlySet<Phase>, armedAt: number, now: number, blockedMs: number): string => {
  const named = [...phases]
    .map((phase) => [phase.name, Math.min(blockedMs, Math.round((phase.endedAt ?? now) - Math.max(armedAt, phase.startedAt)))] as const)
    .filter(([, ms]) => ms >= 1)
    .sort((left, right) => right[1] - left[1])
    .slice(0, NAMED_HOLDERS)
  if (named.length === 0) return ""
  return `, in ${named.map(([name, ms]) => `${name} (${ms} ms)`).join(", ")}`
}

const framesLine = (frames: readonly HotFrame[]): string => {
  if (frames.length === 0) return "; no frame was sampled"
  return `; the hottest frames were ${frames.map(({ frame, samples }) => `${frame} ×${String(samples)}`).join(", ")}`
}

export const watchMainThread = (options: {
  clock: Clock
  warn: (line: string) => void
  sampler: MainThreadSampler
  heapBytes: () => number | null
  nextTurn: () => Promise<void>
  cpuMs: () => number | null
}): MainThreadWatch => {
  const { clock, warn, sampler, heapBytes, nextTurn, cpuMs } = options
  let held = new Map<string, number>()
  const phases = new Set<Phase>()
  let tallies = new Map<string, Tally>()
  let pageReads: PageReads = new Map()
  let outside: Loads = new Map()
  let overBudget = new Map<string, number[]>()
  outsideSinks.push(outside)
  const warnedUnreadableAt = new Map<string, number>()
  const read = (reading: () => number | null, unreadable: string): number | null => {
    const value = reading()
    if (value !== null) return value
    const now = clock.now()
    const warnedAt = warnedUnreadableAt.get(unreadable)
    if (warnedAt === undefined || now - warnedAt >= UNREADABLE_WARN_MS) {
      warnedUnreadableAt.set(unreadable, now)
      warn(unreadable)
    }
    return null
  }
  let windowAt = clock.now()
  let windowCpu = read(cpuMs, UNREADABLE_CPU)
  const closeWindow = (now: number): void => {
    const cpu = read(cpuMs, UNREADABLE_CPU)
    const windowMs = now - windowAt
    const busy = cpu === null || windowCpu === null ? 0 : (cpu - windowCpu) / windowMs
    if (busy > BUSY_SHARE) warn(tallyLine(busy, windowMs, tallies, outside, pageReads, sampler.hottestFrames()))
    sampler.closedMinute(busy > BUSY_SHARE)
    if (overBudget.size > 0) warn(overBudgetLine(overBudget))
    overBudget = new Map()
    outsideSinks.splice(outsideSinks.indexOf(outside), 1)
    tallies = new Map()
    pageReads = new Map()
    outside = new Map()
    outsideSinks.push(outside)
    windowAt = now
    windowCpu = cpu
  }
  let handle: unknown
  let stopped = false
  let heapBefore = read(heapBytes, UNREADABLE_HEAP)
  const arm = (armedAt: number) => {
    handle = clock.setTimeout(() => {
      if (stopped) return
      const now = clock.now()
      const blockedMs = Math.round(now - armedAt - BEAT_MS)
      const reportOverMs = sampler.sampling() ? SAMPLED_BLOCK_MS : BLOCKED_MS
      const heap = read(heapBytes, UNREADABLE_HEAP)
      const freedMb = heap === null || heapBefore === null ? 0 : Math.round((heapBefore - heap) / MB)
      heapBefore = heap ?? heapBefore
      if (blockedMs > reportOverMs) {
        const freed = freedMb < 1 ? "" : `; garbage collection freed ${String(freedMb)} MB meanwhile`
        warn(`[tend] the main thread was blocked for ${blockedMs} ms while ${holdersLine(held)} ran${phasesLine(phases, armedAt, now, blockedMs)}${framesLine(sampler.hottestFrames())}${freed}.`)
      } else {
        sampler.beat()
      }
      if (blockedMs > BLOCKED_MS) sampler.blocked()
      held = new Map()
      for (const phase of phases) if (phase.endedAt !== null) phases.delete(phase)
      if (now - windowAt >= TALLY_WINDOW_MS) closeWindow(now)
      arm(now)
    }, BEAT_MS)
  }
  arm(clock.now())
  const tallied = <T>(operation: string, counted: number, work: () => T): T => {
    const started = clock.now()
    const tally = tallies.get(operation) ?? { calls: 0, heldMs: 0, loads: new Map() }
    tallies.set(operation, tally)
    tally.calls += counted
    try { return operating.run(tally.loads, work) }
    finally {
      const heldMs = clock.now() - started
      held.set(operation, (held.get(operation) ?? 0) + heldMs)
      tally.heldMs += heldMs
      if (heldMs > HOLD_BUDGET_MS) overBudget.set(operation, [...overBudget.get(operation) ?? [], heldMs])
    }
  }
  const holding = <T>(operation: string, work: () => T): T => tallied(operation, 1, work)
  const sliced = async (operation: string, step: () => boolean): Promise<void> => {
    const slice = (): boolean => {
      const until = clock.now() + SLICE_MS
      let done = step()
      while (!done && clock.now() < until) done = step()
      return done
    }
    while (!holding(operation, slice)) await nextTurn()
  }
  const phase = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const running: Phase = { name, startedAt: clock.now(), endedAt: null }
    phases.add(running)
    try { return await work() }
    finally { running.endedAt = clock.now() }
  }
  return {
    during: async (operation, work) => holding(operation, work),
    holding,
    slice: (operation, work) => tallied(operation, 0, work),
    pageRead: (sessionId, by) => {
      const key = `${by} ${sessionId}`
      const reader = pageReads.get(key) ?? { sessionId, by, reads: 0 }
      reader.reads += 1
      pageReads.set(key, reader)
    },
    phase,
    sliced,
    timers: (owner, timers) => ({
      setTimeout: (callback, delayMs) => timers.setTimeout(() => { holding(owner, callback) }, delayMs),
      clearTimeout: (handle) => { timers.clearTimeout(handle) },
    }),
    overBudget: () => overBudget,
    stop: () => {
      stopped = true
      outsideSinks.splice(outsideSinks.indexOf(outside), 1)
      clock.clearTimeout(handle)
    },
  }
}
