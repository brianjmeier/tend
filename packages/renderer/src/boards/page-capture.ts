import { useEffect, useRef } from "react"

import { holderKey, type BoardHolder } from "../../../boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShot, TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"
import type { Timers } from "../../../protocol/src/timers"

export type PageCaptureRect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface PageCapturePort {
  readonly capture: (rect: PageCaptureRect) => Promise<PageCaptureShot>
}

let installed: PageCapturePort | undefined

export const installPageCapturePort = (port: PageCapturePort | undefined): void => {
  installed = port
}

export const PAGE_CAPTURE_RETRY_MS = 5_000

const LISTEN_FAILED = Symbol("listen failed")

export function usePageCaptures({ captures, holder, board, rectOf, timers }: {
  readonly captures: TendBoardCapturesPort
  readonly holder: BoardHolder
  readonly board: string | undefined
  readonly rectOf: (page: string) => PageCaptureRect | undefined
  readonly timers: Timers
}): void {
  const rects = useRef(rectOf)
  rects.current = rectOf
  const key = holderKey(holder)
  useEffect(() => {
    const port = installed
    if (port === undefined || board === undefined) return
    const stop = new AbortController()
    const pause = () => new Promise<void>((resolve) => {
      const handle = timers.setTimeout(resolve, PAGE_CAPTURE_RETRY_MS)
      stop.signal.addEventListener("abort", () => {
        timers.clearTimeout(handle)
        resolve()
      }, { once: true })
    })
    const serve = async (ask: PageCaptureAsk) => {
      const pages: Record<string, PageCaptureShot> = {}
      for (const page of ask.pages) {
        const rect = rects.current(page)
        const shot = rect === undefined ? undefined : await port.capture(rect).catch(() => undefined)
        if (shot !== undefined) pages[page] = shot
      }
      await captures.answer({ holder, ask: ask.ask, pages })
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
