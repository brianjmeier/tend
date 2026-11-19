import type { Client } from "../../../../packages/client/src/index"
import type { Grown, LiveChange, LiveLine, OpenItem, QueuedSay, Row, Since, TendyId } from "../../../../packages/protocol/src/index"
import type { Clock } from "../../../../packages/world/src/index"
import type { Transcript } from "./transcript"

export const REDIAL_MS: readonly number[] = [250, 500, 1_000, 2_000, 4_000, 8_000, 15_000]
export const LOST_AFTER_MS = 2 * 60_000
export const PAINT_BYTES = 512 * 1024
export const PAINT_TOOLS = 128

export type LiveView = {
  readonly transcript: Transcript
  readonly open: readonly OpenItem[]
  readonly queued: readonly QueuedSay[]
  readonly interrupted: boolean
  readonly lost: boolean
}

export type Live = {
  readonly view: () => LiveView
  readonly heard: (listener: () => void) => () => void
  readonly redial: () => void
  readonly stop: () => void
}

export type Timers = Pick<Clock, "setTimeout" | "clearTimeout">

const encoder = new TextEncoder()

const sizeOf = (open: OpenItem): number => encoder.encode(JSON.stringify(open)).length

const grownInto = (open: OpenItem, grown: Grown): OpenItem => {
  if (open.kind !== "tool" && grown.kind === "words") return { ...open, words: open.words + grown.text }
  if (open.kind !== "tool") return open
  if (grown.kind === "input") return { ...open, input: { kind: "said", input: grown.input } }
  if (grown.kind === "output") return { ...open, output: open.output + grown.text }
  if (grown.kind === "replaced") return { ...open, output: grown.text }
  return open
}

const redialAfter = (failures: number): number => REDIAL_MS[Math.min(failures - 1, REDIAL_MS.length - 1)]!

export const following = (client: Client, tendy: TendyId, timers: Timers): Live => {
  const listeners = new Set<() => void>()
  const open = new Map<string, OpenItem>()
  const sizes = new Map<string, number>()
  let rows: Map<number, Row> | null = null
  let why: string | null = null
  let at: Since | null = null
  let interrupted = false
  let queued: readonly QueuedSay[] = []
  let lost = false
  let failures = 0
  let away = 0
  let dialing: AbortController | null = null
  let waiting: unknown = null
  let stopped = false
  let shown: LiveView = { transcript: { kind: "reading" }, open: [], queued: [], interrupted: false, lost: false }

  const transcriptOf = (): Transcript => {
    if (rows !== null) return { kind: "read", rows: [...rows.values()].sort((one, other) => one.n - other.n) }
    return why === null ? { kind: "reading" } : { kind: "refused", why }
  }

  const publish = (): void => {
    shown = { transcript: transcriptOf(), open: [...open.values()], queued, interrupted, lost }
    for (const listener of listeners) listener()
  }

  const dropOpen = (): void => {
    open.clear()
    sizes.clear()
  }

  const interrupt = (): void => {
    dropOpen()
    interrupted = true
  }

  const spent = (): number => [...sizes.values()].reduce((total, size) => total + size, 0)

  const hold = (item: OpenItem): void => {
    const was = sizes.get(item.item) ?? 0
    const size = sizeOf(item)
    if (spent() - was + size > PAINT_BYTES) return interrupt()
    open.set(item.item, item)
    sizes.set(item.item, size)
  }

  const tools = (): number => [...open.values()].filter((item) => item.kind === "tool").length

  const changed = (change: LiveChange): void => {
    if (change.kind === "row") {
      rows?.set(change.row.n, change.row)
      if (change.row.row.kind === "agent") interrupted = false
    }
    if (change.kind === "closed") {
      open.delete(change.item)
      sizes.delete(change.item)
    }
    if (change.kind === "interrupted") interrupt()
    if (change.kind === "queued") queued = change.queued
    if (change.kind === "opened" && change.open.kind === "tool" && tools() >= PAINT_TOOLS) interrupt()
    if (change.kind === "opened" && !interrupted) hold(change.open)
    const was = change.kind === "grew" ? open.get(change.item) : undefined
    if (change.kind === "grew" && was !== undefined) hold(grownInto(was, change.grown))
  }

  const stood = (line: Extract<LiveLine, { readonly kind: "stand" }>): void => {
    const known = at !== null && at.epoch === line.epoch && rows !== null ? rows : new Map<number, Row>()
    for (const row of line.page.rows) known.set(row.n, row)
    rows = known
    why = null
    dropOpen()
    for (const item of line.open) hold(item)
    queued = line.queued
    interrupted = false
    lost = false
    failures = 0
    away = 0
    at = { epoch: line.epoch, n: line.n }
  }

  const dial = (since: Since | null): void => {
    dialing?.abort()
    const mine = new AbortController()
    dialing = mine
    const heard = (line: LiveLine): void => {
      if (dialing !== mine) return
      if (line.kind === "stand") {
        stood(line)
        return publish()
      }
      if (at === null || line.n !== at.n + 1) return dial(null)
      at = { epoch: at.epoch, n: line.n }
      changed(line.change)
      publish()
    }
    const ended = (error: unknown): void => {
      if (dialing !== mine || stopped) return
      dialing = null
      failures += 1
      if (away >= LOST_AFTER_MS) lost = true
      const delay = redialAfter(failures)
      away += delay
      if (rows === null) why = error instanceof Error ? error.message : "the line of changes ended"
      waiting = timers.setTimeout(() => {
        waiting = null
        dial(at)
      }, delay)
      publish()
    }
    client.live({ tendy, since }, mine.signal, heard).then(
      () => ended(null),
      (error: unknown) => ended(error),
    )
  }

  dial(null)

  return {
    view: () => shown,
    heard: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    redial: () => {
      if (stopped) return
      if (waiting !== null) timers.clearTimeout(waiting)
      waiting = null
      dial(at)
    },
    stop: () => {
      stopped = true
      if (waiting !== null) timers.clearTimeout(waiting)
      waiting = null
      dialing?.abort()
      dialing = null
    },
  }
}
