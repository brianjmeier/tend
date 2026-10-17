import type { BoardHolder } from "../../boards/src/board-holder"
import { decoderWith } from "./decode"

export type PageCaptureShot = { readonly png: string; readonly width: number; readonly height: number }

export type PageCaptureShotAt = PageCaptureShot & { readonly revision: number }

export type PageCaptureAsk = { readonly ask: string; readonly revision: number; readonly pages: readonly string[] }

export interface TendBoardCapturesPort {
  readonly listen: (input: { readonly holder: BoardHolder; readonly board: string }, signal: AbortSignal) => Promise<PageCaptureAsk | null>
  readonly answer: (input: { readonly holder: BoardHolder; readonly ask: string; readonly pages: Readonly<Record<string, PageCaptureShotAt>> }) => Promise<void>
}

const decode = decoderWith((detail) => {
  throw new Error(`The daemon answered boards.capture.listen with an unknown shape: ${detail}.`)
})

export const decodePageCaptureAsk = (answer: unknown): PageCaptureAsk | null => {
  const { ask } = decode.expectExactRecord(answer, ["ask"], "answer")
  if (ask === null) return null
  const asked = decode.expectExactRecord(ask, ["ask", "revision", "pages"], "ask")
  const pages: readonly unknown[] = Array.isArray(asked.pages) ? asked.pages : decode.refuse("ask.pages must be an array")
  return {
    ask: decode.expectString(asked.ask, "ask.ask"),
    revision: decode.expectNonNegativeInteger(asked.revision, "ask.revision"),
    pages: pages.map((page, index) => decode.expectString(page, `ask.pages[${index}]`)),
  }
}
