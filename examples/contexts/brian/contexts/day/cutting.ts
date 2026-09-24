// cutting.ts — where a hand cuts and carries a block in my lane: the instant a pointer stands on, to the quarter hour; the empty time around it; the span a drag across it cuts; the hour `+` cuts from now; where a block, or one of its edges, lands when carried. Every edge is an instant; the rail's positions are elapsed time from its start. No Tend import; safe in a view bundle.

export type Span = { readonly start: number; readonly end: number }

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const QUARTER = 15 * MINUTE

/** The span with no time in it: what a cut is when there is nowhere to cut. */
export const NO_SPAN: Span = { start: 0, end: 0 }

export const hasLength = (span: Span): boolean => span.end > span.start

const within = (at: number, rail: Span): number => Math.min(rail.end, Math.max(rail.start, at))

const quarterOf = (at: number, rail: Span, round: (quarters: number) => number): number => rail.start + round((at - rail.start) / QUARTER) * QUARTER

const toQuarter = (at: number, rail: Span, round: (quarters: number) => number): number => within(quarterOf(at, rail, round), rail)

/** Whether an instant is one the rail shows, its two ends included. */
export const isOnRail = (at: number, rail: Span): boolean => at >= rail.start && at <= rail.end

/** The instant a distance down the lane stands on, exactly. */
export const underThePointer = (offsetPx: number, rail: Span, hourPx: number): number => rail.start + (offsetPx / hourPx) * HOUR

/** The instant a distance down the lane stands on, to the nearest quarter hour, held to the rail. */
export const onTheRail = (offsetPx: number, rail: Span, hourPx: number): number => toQuarter(underThePointer(offsetPx, rail, hourPx), rail, Math.round)

const isOn = (at: number) => (block: Span): boolean => block.start <= at && at < block.end

/** The empty span an instant stands in, from the block before it to the block after it; none on a block or off the rail. */
export const emptyTimeAt = (at: number, blocks: readonly Span[], rail: Span): Span => {
  if (at < rail.start || at >= rail.end || blocks.some(isOn(at))) return NO_SPAN
  const start = Math.max(rail.start, ...blocks.map((block) => block.end).filter((end) => end <= at))
  const end = Math.min(rail.end, ...blocks.map((block) => block.start).filter((start) => start > at))
  return { start, end }
}

/** A drag from one instant to another across empty time: the span between them, held to that empty time, never less than a quarter hour. */
export const cutByDrag = (from: number, to: number, empty: Span): Span => {
  const start = within(Math.min(from, to), empty)
  const end = within(Math.max(from, to), empty)
  if (end - start >= QUARTER) return { start, end }
  if (start + QUARTER <= empty.end) return { start, end: start + QUARTER }
  return { start: Math.max(empty.start, empty.end - QUARTER), end: empty.end }
}

const nextEmpty = (from: number, blocks: readonly Span[], rail: Span): Span => {
  if (from >= rail.end) return NO_SPAN
  const covering = blocks.find(isOn(from))
  if (covering !== undefined) return nextEmpty(covering.end, blocks, rail)
  const empty = emptyTimeAt(from, blocks, rail)
  return { start: from, end: empty.end }
}

/** `+`: an hour at the first empty time from now, starting on the quarter hour, stopping at the next block; none when the day has no empty time left. */
export const cutByPlus = (blocks: readonly Span[], rail: Span, now: number): Span => {
  const empty = nextEmpty(toQuarter(Math.max(now, rail.start), rail, Math.ceil), blocks, rail)
  if (!hasLength(empty)) return NO_SPAN
  return { start: empty.start, end: Math.min(empty.start + HOUR, empty.end) }
}

const isWithin = (span: Span, rail: Span): boolean => isOnRail(span.start, rail) && isOnRail(span.end, rail)

/** A block carried from one instant to another: start and end together, the start on the quarter hour, its length kept. A block wholly on the rail stays on it; one that runs past it moves by the same quarters, held to nothing. */
export const movedBy = (block: Span, from: number, to: number, rail: Span): Span => {
  const length = block.end - block.start
  const onQuarter = quarterOf(block.start + to - from, rail, Math.round)
  const start = isWithin(block, rail) ? within(onQuarter, { start: rail.start, end: rail.end - length }) : onQuarter
  return { start, end: start + length }
}

/** One edge of a block carried to an instant already on the rail; the other stays, and the block keeps a quarter hour. */
export const resizedTo = (block: Span, edge: "start" | "end", at: number): Span =>
  edge === "start" ? { start: Math.min(at, block.end - QUARTER), end: block.end } : { start: block.start, end: Math.max(at, block.start + QUARTER) }

/** One edge of a block carried by the pointer's travel from wherever it was picked up, to the quarter hour, held to the rail; the other stays, and the block keeps a quarter hour. */
export const resizedBy = (block: Span, edge: "start" | "end", from: number, to: number, rail: Span): Span => resizedTo(block, edge, toQuarter(block[edge] + to - from, rail, Math.round))
