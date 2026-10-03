
export const PEEK_EDGE_PX = 6

export const PEEK_DWELL_MS = 200
export const PEEK_GRACE_MS = 120

export type PeekMove = "open" | "close" | "hold"

export const peekMoveAt = (
  x: number,
  {
    columnWidth,
    peeking,
  }: {
    readonly columnWidth: number
    readonly peeking: boolean
  },
): PeekMove => {
  if (peeking) return x >= 0 && x < columnWidth ? "hold" : "close"
  if (x >= 0 && x < PEEK_EDGE_PX) return "open"
  return "hold"
}

export type PeekHandle = unknown
export type PeekRests = {
  readonly open: PeekHandle | null
  readonly close: PeekHandle | null
}

export type PeekRest = "open" | "close" | "clear" | "keep"

export const peekRestFor = (move: PeekMove, standing: PeekRests): PeekRest => {
  if (move === "open") {
    if (standing.open !== null) return "keep"
    return "open"
  }
  if (move === "close") {
    if (standing.close !== null) return "keep"
    return "close"
  }
  if (standing.open !== null) return "clear"
  if (standing.close !== null) return "clear"
  return "keep"
}
