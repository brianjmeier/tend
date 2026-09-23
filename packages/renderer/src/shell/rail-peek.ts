/**
 * A narrow strip at the window's left edge asks for the peek; anywhere
 * past the standing column's right edge
 * gives it back, and the band between the two is the column itself. Pure
 * geometry — the shell listens, this decides.
 */

/** The trigger stays clear of the collapsed rail's buttons. */
export const PEEK_EDGE_PX = 6

/** How long the pointer rests at the edge before the column comes out —
 *  long enough that crossing the rail on the way somewhere else is not a
 *  peek. */
export const PEEK_DWELL_MS = 200
/** The grace the column keeps after the pointer leaves it, so a wobble at
 *  its edge does not flap. */
export const PEEK_GRACE_MS = 120

export type PeekMove = "open" | "close" | "hold"

/**
 * What a pointer at `x` means for the peek: the leftmost six pixels ask
 * for it, anywhere past the standing column's right edge gives it back,
 * and the band between the two is the column itself — where the hand is
 * already reading, and nothing changes.
 */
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

/** The rests one pointer keeps as it crosses the rail: the dwell before
 *  the column comes out, and the grace after it goes back. A handle of
 *  `null` is a rest nobody is keeping. */
/** A timer's handle, whatever the timers hand back (kit clock.ts). */
export type PeekHandle = unknown
export type PeekRests = {
  readonly open: PeekHandle | null
  readonly close: PeekHandle | null
}

/** What a move does to the rests already standing. A deadline is set
 *  ONCE and then kept: a hand that goes on moving out over the stage is
 *  still the hand that left, and a hand resting on the rail with a
 *  tremor is still resting. `keep` changes nothing; `clear` drops every
 *  rest; `open` and `close` set that one. */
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
