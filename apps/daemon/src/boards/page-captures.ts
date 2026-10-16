import { holderKey, type BoardHolder } from "../../../../packages/boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShot } from "../../../../packages/protocol/src/page-capture-wire"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { OwnerClock } from "../runtime/timers"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export const PAGE_CAPTURE_LISTEN_MS = 20_000
export const PAGE_CAPTURE_ANSWER_MS = 4_000
export const PAGE_CAPTURE_GRACE_MS = 2_000

export type PageCapture = PageCaptureShot

export type PageCaptures = {
  readonly listen: (holder: BoardHolder, board: string, signal: AbortSignal | undefined) => Promise<PageCaptureAsk | null>
  readonly answer: (ask: string, shots: Readonly<Record<string, PageCapture>>) => void
  readonly capture: (holder: BoardHolder, board: string, pages: readonly string[]) => Promise<ReadonlyMap<string, PageCapture>>
  readonly stop: () => Promise<void>
}

type Listener = { readonly key: string; readonly settle: (ask: PageCaptureAsk | null) => void }

type Asked = { readonly ask: string; readonly key: string; readonly pages: readonly string[]; delivered: boolean; readonly settle: (shots: ReadonlyMap<string, PageCapture>) => void }

const NOTHING: ReadonlyMap<string, PageCapture> = new Map()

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
  const lastHeard = new Map<string, number>()
  const scope = options.scope.child(() => {
    for (const listener of [...listeners]) listener.settle(null)
    for (const entry of [...asked.values()]) entry.settle(NOTHING)
  })
  const keyOf = (holder: BoardHolder, board: string) => `${holderKey(holder)}\0${board}`
  const heardLately = (key: string): boolean => {
    const at = lastHeard.get(key)
    if (at === undefined) return false
    if (at + options.graceMs >= clock.now()) return true
    lastHeard.delete(key)
    return false
  }

  const listen: PageCaptures["listen"] = (holder, board, signal) => {
    const key = keyOf(holder, board)
    if (!scope.accepting) return Promise.resolve(null)
    const queued = [...asked.values()].find((entry) => entry.key === key && !entry.delivered)
    if (queued !== undefined) {
      queued.delivered = true
      lastHeard.set(key, clock.now())
      return Promise.resolve({ ask: queued.ask, pages: queued.pages })
    }
    const heard = Promise.withResolvers<PageCaptureAsk | null>()
    const onAbort = () => listener.settle(null)
    const timer = clock.setTimeout(() => listener.settle(null), options.listenMs)
    const listener: Listener = {
      key,
      settle: (ask) => {
        if (!listeners.delete(listener)) return
        clock.clearTimeout(timer)
        signal?.removeEventListener("abort", onAbort)
        lastHeard.set(key, clock.now())
        heard.resolve(ask)
      },
    }
    listeners.add(listener)
    signal?.addEventListener("abort", onAbort, { once: true })
    if (signal?.aborted === true) onAbort()
    return heard.promise
  }

  const capture: PageCaptures["capture"] = (holder, board, pages) => {
    const key = keyOf(holder, board)
    const listener = [...listeners].find((held) => held.key === key)
    if (!scope.accepting || pages.length === 0 || (listener === undefined && !heardLately(key))) return Promise.resolve(NOTHING)
    const answered = Promise.withResolvers<ReadonlyMap<string, PageCapture>>()
    const ask = options.mintId()
    const timer = clock.setTimeout(() => entry.settle(NOTHING), options.answerMs)
    const entry: Asked = {
      ask,
      key,
      pages,
      delivered: false,
      settle: (shots) => {
        if (!asked.delete(ask)) return
        clock.clearTimeout(timer)
        answered.resolve(shots)
      },
    }
    asked.set(ask, entry)
    if (listener !== undefined) {
      entry.delivered = true
      listener.settle({ ask, pages })
    }
    return answered.promise
  }

  const answer: PageCaptures["answer"] = (ask, shots) => {
    const entry = asked.get(ask)
    if (entry === undefined) return
    entry.settle(new Map(entry.pages.flatMap((page) => {
      const shot = Object.hasOwn(shots, page) ? shots[page] : undefined
      return shot === undefined ? [] : [[page, shot] as const]
    })))
  }

  return { listen, answer, capture, stop: () => scope.close() }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const PAGE_CAPTURE_MAX_SIDE = 16_384

const sideOf = (value: unknown, what: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > PAGE_CAPTURE_MAX_SIDE) speakably(`A page capture's ${what} is a whole number of pixels from 1 to ${PAGE_CAPTURE_MAX_SIDE}.`)
  return value
}

export const decodePageShots = (value: unknown): Record<string, PageCapture> => {
  if (!isRecord(value)) speakably("boards.capture.answer takes its pages as an object of page ids.")
  const shots: Record<string, PageCapture> = {}
  for (const [page, shot] of Object.entries(value)) {
    if (!isRecord(shot) || typeof shot.png !== "string" || !BASE64.test(shot.png)) speakably(`The capture of page "${page}" is not a base64 PNG.`)
    shots[page] = { png: shot.png, width: sideOf(shot.width, "width"), height: sideOf(shot.height, "height") }
  }
  return shots
}
