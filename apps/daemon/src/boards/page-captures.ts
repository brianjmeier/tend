import { holderKey, type BoardHolder } from "../../../../packages/boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShotAt } from "../../../../packages/protocol/src/page-capture-wire"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createLivenessLedger } from "../runtime/liveness"
import type { OwnerClock } from "../runtime/timers"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export const PAGE_CAPTURE_LISTEN_MS = 20_000
export const PAGE_CAPTURE_ANSWER_MS = 4_000
export const PAGE_CAPTURE_GRACE_MS = 2_000

export type PageCaptures = {
  readonly listen: (holder: BoardHolder, board: string, signal: AbortSignal | undefined) => Promise<PageCaptureAsk | null>
  readonly answer: (holder: BoardHolder, ask: string, shots: Readonly<Record<string, PageCaptureShotAt>>) => void
  readonly capture: (holder: BoardHolder, board: string, revision: number, pages: readonly string[]) => Promise<ReadonlyMap<string, PageCaptureShotAt>>
  readonly stop: () => Promise<void>
}

type ListenEnd = { readonly kind: "asked"; readonly ask: PageCaptureAsk } | { readonly kind: "timed out" } | { readonly kind: "left" }

type Listener = { readonly key: string; readonly signal: AbortSignal | undefined; readonly end: (how: ListenEnd) => void }

type Asked = {
  readonly ask: PageCaptureAsk
  readonly key: string
  readonly holder: string
  readonly shots: Map<string, PageCaptureShotAt>
  awaiting: number
  answered: number
  readonly unwatch: Set<() => void>
  readonly settle: () => void
}

export const createPageCaptures = (options: {
  readonly scope: DaemonScope
  readonly clock: OwnerClock
  readonly mintId: () => string
  readonly listenMs: number
  readonly answerMs: number
  readonly graceMs: number
}): PageCaptures => {
  const { clock } = options
  const listeners = new Set<Listener>()
  const asked = new Map<string, Asked>()
  const heard = createLivenessLedger<string>({ ttlMs: options.graceMs, reaping: { kind: "caller" } })
  const scope = options.scope.child(() => {
    for (const listener of [...listeners]) listener.end({ kind: "left" })
    for (const entry of [...asked.values()]) entry.settle()
    heard.clear()
  })
  const keyOf = (holder: BoardHolder, board: string) => `${holderKey(holder)}\0${board}`
  const heardLately = (key: string): boolean => {
    heard.expire(clock.now())
    return heard.has(key)
  }
  const deliver = (entry: Asked, listener: Listener) => {
    entry.awaiting += 1
    watchDelivery(entry, listener.signal)
    listener.end({ kind: "asked", ask: entry.ask })
  }
  const watchDelivery = (entry: Asked, signal: AbortSignal | undefined) => {
    if (signal === undefined) return
    const answeredAtDelivery = entry.answered
    const unwatch = () => signal.removeEventListener("abort", takeBack)
    const takeBack = () => {
      entry.unwatch.delete(unwatch)
      if (!asked.has(entry.ask.ask) || entry.answered !== answeredAtDelivery) return
      entry.awaiting -= 1
      const waiting = [...listeners].find((listener) => listener.key === entry.key)
      if (waiting !== undefined) deliver(entry, waiting)
    }
    entry.unwatch.add(unwatch)
    signal.addEventListener("abort", takeBack, { once: true })
  }

  const listen: PageCaptures["listen"] = (holder, board, signal) => {
    const key = keyOf(holder, board)
    if (!scope.accepting) return Promise.resolve(null)
    const heardOf = Promise.withResolvers<PageCaptureAsk | null>()
    const onAbort = () => listener.end({ kind: "left" })
    const timer = clock.setTimeout(() => listener.end({ kind: "timed out" }), options.listenMs)
    const listener: Listener = {
      key,
      signal,
      end: (how) => {
        if (!listeners.delete(listener)) return
        clock.clearTimeout(timer)
        signal?.removeEventListener("abort", onAbort)
        if (how.kind !== "left") heard.heard(key, undefined, clock.now())
        heardOf.resolve(how.kind === "asked" ? how.ask : null)
      },
    }
    listeners.add(listener)
    signal?.addEventListener("abort", onAbort, { once: true })
    if (signal?.aborted === true) onAbort()
    const queued = [...asked.values()].find((entry) => entry.key === key && entry.awaiting === 0)
    if (queued !== undefined && listeners.has(listener)) deliver(queued, listener)
    return heardOf.promise
  }

  const capture: PageCaptures["capture"] = (holder, board, revision, pages) => {
    const key = keyOf(holder, board)
    const held = [...listeners].filter((listener) => listener.key === key)
    if (!scope.accepting || pages.length === 0 || (held.length === 0 && !heardLately(key))) return Promise.resolve(new Map())
    const answered = Promise.withResolvers<ReadonlyMap<string, PageCaptureShotAt>>()
    const id = options.mintId()
    const timer = clock.setTimeout(() => entry.settle(), options.answerMs)
    const entry: Asked = {
      ask: { ask: id, revision, pages },
      key,
      holder: holderKey(holder),
      shots: new Map(),
      awaiting: 0,
      answered: 0,
      unwatch: new Set(),
      settle: () => {
        if (!asked.delete(id)) return
        clock.clearTimeout(timer)
        for (const unwatch of entry.unwatch) unwatch()
        entry.unwatch.clear()
        answered.resolve(entry.shots)
      },
    }
    asked.set(id, entry)
    for (const listener of held) deliver(entry, listener)
    return answered.promise
  }

  const answer: PageCaptures["answer"] = (holder, ask, shots) => {
    const entry = asked.get(ask)
    if (entry === undefined || entry.holder !== holderKey(holder)) return
    for (const page of entry.ask.pages) {
      const shot = Object.hasOwn(shots, page) ? shots[page] : undefined
      if (shot !== undefined && shot.revision === entry.ask.revision && !entry.shots.has(page)) entry.shots.set(page, shot)
    }
    entry.awaiting -= 1
    entry.answered += 1
    if (entry.awaiting <= 0 || entry.shots.size === entry.ask.pages.length) entry.settle()
  }

  return { listen, answer, capture, stop: () => scope.close() }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const PAGE_CAPTURE_MAX_SIDE = 16_384

const sideOf = (value: unknown, what: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > PAGE_CAPTURE_MAX_SIDE) speakably(`A page capture's ${what} is a whole number of pixels from 1 to ${PAGE_CAPTURE_MAX_SIDE}.`)
  return value
}

const revisionOf = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) speakably("A page capture's revision is the board revision the app showed, a whole number from 0.")
  return value
}

export const decodePageShots = (value: unknown): Record<string, PageCaptureShotAt> => {
  if (!isRecord(value)) speakably("boards.capture.answer takes its pages as an object of page ids.")
  const shots: Record<string, PageCaptureShotAt> = {}
  for (const [page, shot] of Object.entries(value)) {
    if (!isRecord(shot) || typeof shot.png !== "string" || !BASE64.test(shot.png)) speakably(`The capture of page "${page}" is not a base64 PNG.`)
    shots[page] = { png: shot.png, width: sideOf(shot.width, "width"), height: sideOf(shot.height, "height"), revision: revisionOf(shot.revision) }
  }
  return shots
}
