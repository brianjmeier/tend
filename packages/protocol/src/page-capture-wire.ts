import type { BoardHolder } from "../../boards/src/board-holder"

export type PageCaptureShot = { readonly png: string; readonly width: number; readonly height: number }

export type PageCaptureAsk = { readonly ask: string; readonly pages: readonly string[] }

export interface TendBoardCapturesPort {
  readonly listen: (input: { readonly holder: BoardHolder; readonly board: string }, signal: AbortSignal) => Promise<PageCaptureAsk | null>
  readonly answer: (input: { readonly holder: BoardHolder; readonly ask: string; readonly pages: Readonly<Record<string, PageCaptureShot>> }) => Promise<void>
}

export const decodePageCaptureAsk = (answer: unknown): PageCaptureAsk | null => {
  const ask = typeof answer === "object" && answer !== null ? (answer as { ask?: unknown }).ask : undefined
  if (ask === null) return null
  if (typeof ask !== "object" || ask === null) throw new Error("The daemon answered boards.capture.listen with an unknown shape.")
  const { ask: id, pages } = ask as { ask?: unknown; pages?: unknown }
  if (typeof id !== "string" || !Array.isArray(pages) || !pages.every((page): page is string => typeof page === "string")) {
    throw new Error("The daemon answered boards.capture.listen with an unknown shape.")
  }
  return { ask: id, pages }
}
