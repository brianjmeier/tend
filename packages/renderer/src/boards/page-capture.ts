import { useEffect, useRef } from "react"

import { holderKey, type BoardHolder } from "../../../boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShot, PageCaptureShotAt, TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"
import { PAGE_CAPTURE_MAX_BYTES } from "../../../protocol/src/request-limits"
import type { Timers } from "../../../protocol/src/timers"

export type PageCaptureRect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface PageCapturePort {
  readonly capture: (rect: PageCaptureRect) => Promise<PageCaptureShot>
}

let installed: PageCapturePort | undefined

export const installPageCapturePort = (port: PageCapturePort | undefined): void => {
  installed = port
}

const PAGE_CAPTURE_RETRY_MS = 5_000
export const PAGE_CAPTURE_SERVE_MS = 3_000
const PAGE_CAPTURE_ANSWER_PNG_CHARS = Math.ceil(PAGE_CAPTURE_MAX_BYTES / 3) * 4

const LISTEN_FAILED = Symbol("listen failed")
const LATE = Symbol("late")

export function usePageCaptures({ captures, holder, board, revision, rectOf, timers }: {
  readonly captures: TendBoardCapturesPort
  readonly holder: BoardHolder
  readonly board: string | undefined
  readonly revision: number | undefined
  readonly rectOf: (page: string) => PageCaptureRect | undefined
  readonly timers: Timers
}): void {
  const rects = useRef(rectOf)
  rects.current = rectOf
  const revisions = useRef(revision)
  revisions.current = revision
  const key = holderKey(holder)
  useEffect(() => {
    const port = installed
    if (port === undefined || board === undefined) return
    const stop = new AbortController()
    const pause = () => new Promise<void>((resolve) => {
      const done = () => {
        timers.clearTimeout(handle)
        stop.signal.removeEventListener("abort", done)
        resolve()
      }
      const handle = timers.setTimeout(done, PAGE_CAPTURE_RETRY_MS)
      stop.signal.addEventListener("abort", done, { once: true })
    })
    const shots = async (ask: PageCaptureAsk): Promise<Record<string, PageCaptureShotAt>> => {
      const pages: Record<string, PageCaptureShotAt> = {}
      if (revisions.current !== ask.revision) return pages
      const late = Promise.withResolvers<typeof LATE>()
      const deadline = timers.setTimeout(() => late.resolve(LATE), PAGE_CAPTURE_SERVE_MS)
      let room = PAGE_CAPTURE_ANSWER_PNG_CHARS
      let timedOut = false
      for (const page of ask.pages) {
        const rect = timedOut ? undefined : rects.current(page)
        const shot = rect === undefined ? undefined : await Promise.race([port.capture(rect).catch(() => undefined), late.promise])
        if (shot === LATE) timedOut = true
        else if (shot !== undefined && shot.png.length <= room) {
          room -= shot.png.length
          pages[page] = { png: shot.png, width: shot.width, height: shot.height, revision: ask.revision }
        }
      }
      timers.clearTimeout(deadline)
      return revisions.current === ask.revision ? pages : {}
    }
    const serve = async (ask: PageCaptureAsk) => {
      await captures.answer({ holder, ask: ask.ask, pages: await shots(ask) })
    }
    const run = async () => {
      while (!stop.signal.aborted) {
        const ask = await captures.listen({ holder, board }, stop.signal).catch((): typeof LISTEN_FAILED => LISTEN_FAILED)
        if (stop.signal.aborted) return
        if (ask === LISTEN_FAILED) await pause()
        else if (ask !== null) await serve(ask).catch(pause)
      }
    }
    void run()
    return () => stop.abort()
  }, [captures, key, board])
}
