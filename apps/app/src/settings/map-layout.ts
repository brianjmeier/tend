import type { CardId, Place } from "../../../../packages/protocol/src/index"
import { CARD_HEIGHT, CARD_WIDTH } from "./fallback-map"

export type LaidCard = { readonly id: CardId; readonly at: Place }

export type LaidLine = { readonly from: CardId; readonly to: CardId; readonly words: string }

export type LaidRestore = { readonly card: CardId; readonly words: readonly string[] }

export type Spot = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export type RestoreDrawn = { readonly card: CardId; readonly words: string; readonly path: string; readonly spot: Spot }

export type Held = { readonly id: CardId; readonly at: Place } | null

export type Layout = {
  readonly cards: ReadonlyMap<CardId, Place>
  readonly lines: readonly ({ readonly path: string; readonly spot: Spot } | null)[]
  readonly restores: readonly RestoreDrawn[]
  readonly height: number
}

type Point = { readonly x: number; readonly y: number }

const SPREAD = 36
const BEND = 40
const ARROW = 26
const RESTORE_GAP = 28
const ROOM = 4
const LABEL_MOST = 168
const CHAR = 6.4
const LABEL_LINE = 15
const SEARCH = 8
const NEAR = 40
const SIDE_ROOM = ARROW + 72
const STRETCHES = 8

const centre = (at: Place): Point => ({ x: at.x + CARD_WIDTH / 2, y: at.y + CARD_HEIGHT / 2 })

const edgeOf = (from: Point, towards: Point): Point => {
  const dx = towards.x - from.x
  const dy = towards.y - from.y
  const scale = Math.min(dx === 0 ? Infinity : CARD_WIDTH / 2 / Math.abs(dx), dy === 0 ? Infinity : CARD_HEIGHT / 2 / Math.abs(dy))
  return { x: from.x + dx * Math.min(1, scale), y: from.y + dy * Math.min(1, scale) }
}

const inside = (point: Point, box: Spot): boolean => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height

const cardBox = (at: Place, room: number): Spot => ({ x: at.x - room, y: at.y - room, width: CARD_WIDTH + room * 2, height: CARD_HEIGHT + room * 2 })

const onCurve = (start: Point, control: Point, end: Point, t: number): Point => ({
  x: (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x,
  y: (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y,
})

const SAMPLES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]

const BENDS = [0, 1, -1, 2, -2, 3, -3, 4, -4]

const sizeOf = (words: string): { readonly width: number; readonly height: number } => {
  const width = Math.min(LABEL_MOST, words.length * CHAR + 14)
  const rows = Math.max(1, Math.ceil((words.length * CHAR) / (width - 14)))
  return { width, height: 6 + LABEL_LINE * rows }
}

type Drawn = { readonly path: string; readonly anchor: Point }

const drawnLine = (lines: readonly LaidLine[], at: number, places: ReadonlyMap<CardId, Place>, wide: number): Drawn | null => {
  const line = lines[at]!
  const from = places.get(line.from)
  const to = places.get(line.to)
  if (from === undefined || to === undefined) return null
  const pair = lines.flatMap((one, index) => ((one.from === line.from && one.to === line.to) || (one.from === line.to && one.to === line.from) ? [index] : []))
  const forward = line.from < line.to
  const [u, v] = forward ? [centre(from), centre(to)] : [centre(to), centre(from)]
  const length = Math.max(1, Math.hypot(v.x - u.x, v.y - u.y))
  const normal = { x: (u.y - v.y) / length, y: (v.x - u.x) / length }
  const offset = (pair.indexOf(at) - (pair.length - 1) / 2) * SPREAD
  const a = { x: centre(from).x + normal.x * offset, y: centre(from).y + normal.y * offset }
  const b = { x: centre(to).x + normal.x * offset, y: centre(to).y + normal.y * offset }
  const others = [...places.entries()].filter(([id]) => id !== line.from && id !== line.to).map(([, place]) => cardBox(place, SEARCH))
  const curveOf = (bend: number) => {
    const control = { x: (a.x + b.x) / 2 + normal.x * bend * 2, y: (a.y + b.y) / 2 + normal.y * bend * 2 }
    return { start: edgeOf(a, control), control, end: edgeOf(b, control) }
  }
  const hits = (bend: number): number => {
    const { start, control, end } = curveOf(bend)
    return SAMPLES.filter((t) => {
      const point = onCurve(start, control, end, t)
      return point.x < 0 || point.x > wide || others.some((box) => inside(point, box))
    }).length
  }
  const sign = offset < 0 ? -1 : 1
  const tried = BENDS.map((step) => ({ bend: step * BEND * sign, hits: hits(step * BEND * sign) }))
  const bend = (tried.find((one) => one.hits === 0) ?? [...tried].sort((a, b) => a.hits - b.hits)[0]!).bend
  const { start, control, end } = curveOf(bend)
  return { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`, anchor: onCurve(start, control, end, 0.5) }
}

type Wanted = { readonly anchor: Point; readonly width: number; readonly height: number }

const crosses = (a: Spot, b: Spot): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const spread = (wanted: readonly Wanted[], cards: readonly Spot[], wide: number): readonly Spot[] => {
  const placed: Spot[] = []
  const blocks = (spot: Spot): boolean => cards.some((box) => crosses(spot, box)) || placed.some((other) => crosses(spot, { x: other.x - ROOM, y: other.y - ROOM, width: other.width + ROOM * 2, height: other.height + ROOM * 2 }))
  const fits = (spot: Spot): boolean => spot.x >= 0 && spot.y >= 0 && spot.x + spot.width <= wide && !blocks(spot)
  for (const one of wanted) {
    const at = (x: number, y: number): Spot => ({ x: x - one.width / 2, y: y - one.height / 2, width: one.width, height: one.height })
    const near = (point: Point): number => Math.hypot(point.x - one.anchor.x, point.y - one.anchor.y)
    const steps = Array.from({ length: 17 }, (_, index) => (index - 8) * SEARCH)
    const close = steps.flatMap((dx) => steps.slice(2, 15).map((dy) => ({ x: one.anchor.x + dx, y: one.anchor.y + dy }))).sort((p, q) => near(p) - near(q))
    const bottom = Math.max(0, ...cards.map((box) => box.y + box.height), ...placed.map((spot) => spot.y + spot.height))
    const across = Array.from({ length: Math.max(1, Math.floor((wide - one.width) / SEARCH) + 1) }, (_, index) => one.width / 2 + index * SEARCH)
    const down = Array.from({ length: Math.floor(bottom / SEARCH) + 1 }, (_, index) => one.height / 2 + index * SEARCH)
    const anywhere = (): readonly Point[] => down.flatMap((y) => across.map((x) => ({ x, y }))).sort((p, q) => near(p) - near(q))
    const under = { x: Math.min(Math.max(one.anchor.x, one.width / 2), wide - one.width / 2), y: bottom + ROOM + one.height / 2 }
    const found = close.find((point) => fits(at(point.x, point.y))) ?? anywhere().find((point) => fits(at(point.x, point.y))) ?? under
    placed.push(at(found.x, found.y))
  }
  return placed
}

type Arrow = { readonly words: string; readonly path: string; readonly anchor: Point; readonly width: number; readonly height: number }

const roomBeside = (place: Place, others: readonly Place[], wide: number): { readonly left: number; readonly right: number } => {
  const row = others.filter((other) => Math.abs(other.y - place.y) < CARD_HEIGHT)
  const left = Math.min(place.x, ...row.filter((other) => other.x < place.x).map((other) => place.x - (other.x + CARD_WIDTH)))
  const right = Math.min(wide - (place.x + CARD_WIDTH), ...row.filter((other) => other.x > place.x).map((other) => other.x - (place.x + CARD_WIDTH)))
  return { left, right }
}

const sideArrows = (restore: LaidRestore, place: Place, left: boolean): readonly Arrow[] => {
  const edge = left ? place.x : place.x + CARD_WIDTH
  const tail = left ? edge - ARROW : edge + ARROW
  const gap = restore.words.length < 2 ? 0 : Math.min(RESTORE_GAP, (CARD_HEIGHT - 16) / (restore.words.length - 1))
  return restore.words.map((words, at) => {
    const y = place.y + CARD_HEIGHT / 2 + (at - (restore.words.length - 1) / 2) * gap
    const size = sizeOf(words)
    const x = left ? tail - size.width / 2 - ROOM : tail + size.width / 2 + ROOM
    return { words, path: `M ${tail} ${y} L ${edge} ${y}`, anchor: { x, y }, ...size }
  })
}

const edgeArrows = (restore: LaidRestore, place: Place, above: boolean): readonly Arrow[] =>
  restore.words.map((words, at) => {
    const x = place.x + 14 + at * 12
    const size = sizeOf(words)
    const edge = above ? place.y : place.y + CARD_HEIGHT
    const tail = above ? edge - ARROW : edge + ARROW
    const step = ROOM + size.height / 2 + at * (size.height + ROOM)
    return { words, path: `M ${x} ${tail} L ${x} ${edge}`, anchor: { x: place.x + size.width / 2, y: above ? tail - step : tail + step }, ...size }
  })

const restoresOf = (restore: LaidRestore, place: Place, others: readonly Place[], wide: number): readonly Arrow[] => {
  const room = roomBeside(place, others, wide)
  if (Math.max(room.left, room.right) >= SIDE_ROOM) return sideArrows(restore, place, room.left >= room.right)
  return edgeArrows(restore, place, place.y >= ARROW + LABEL_LINE * 2)
}

type Pass = { readonly layout: Layout; readonly far: readonly Point[] }

const bandsOf = (cards: readonly LaidCard[]): readonly number[] => [...new Set(cards.map((card) => card.at.y))].sort((a, b) => a - b)

const offsetOf = (bands: readonly number[], extra: readonly number[]) => (y: number): number => bands.slice(1).reduce((sum, band, at) => (band <= y ? sum + (extra[at] ?? 0) : sum), 0)

const pass = (cards: readonly LaidCard[], lines: readonly LaidLine[], restores: readonly LaidRestore[], wide: number, held: Held, extra: readonly number[]): Pass => {
  const offset = offsetOf(bandsOf(cards), extra)
  const places = new Map(cards.map((card) => [card.id, held !== null && held.id === card.id ? held.at : { x: card.at.x, y: card.at.y + offset(card.at.y) }]))
  const boxes = [...places.values()].map((place) => cardBox(place, ROOM))
  const drawn = lines.map((_, at) => drawnLine(lines, at, places, wide))
  const arrows = restores.flatMap((restore) => {
    const place = places.get(restore.card)
    if (place === undefined) return []
    const others = [...places.entries()].filter(([id]) => id !== restore.card).map(([, other]) => other)
    return restoresOf(restore, place, others, wide).map((one) => ({ ...one, card: restore.card }))
  })
  const shownLines = drawn.flatMap((one, at) => (one === null ? [] : [{ at, one }]))
  const wanted = [...shownLines.map(({ at, one }) => ({ anchor: one.anchor, ...sizeOf(lines[at]!.words) })), ...arrows.map((one) => ({ anchor: one.anchor, width: one.width, height: one.height }))]
  const spots = spread(wanted, boxes, wide)
  const lineSpots = new Map(shownLines.map(({ at }, index) => [at, spots[index]!]))
  const cardsBottom = Math.max(0, ...[...places.values()].map((place) => place.y + CARD_HEIGHT + 24))
  const far = wanted.flatMap((one, at) => {
    const spot = spots[at]!
    return Math.hypot(spot.x + spot.width / 2 - one.anchor.x, spot.y + spot.height / 2 - one.anchor.y) > NEAR ? [one.anchor] : []
  })
  return {
    layout: {
      cards: places,
      lines: drawn.map((one, at) => (one === null ? null : { path: one.path, spot: lineSpots.get(at)! })),
      restores: arrows.map((one, at) => ({ card: one.card, words: one.words, path: one.path, spot: spots[shownLines.length + at]! })),
      height: Math.max(cardsBottom, ...spots.map((spot) => spot.y + spot.height + ROOM)),
    },
    far,
  }
}

const gapOf = (bands: readonly number[], extra: readonly number[], y: number): number => {
  const offset = offsetOf(bands, extra)
  return bands.findIndex((band, at) => at + 1 < bands.length && band + offset(band) + CARD_HEIGHT <= y && y < bands[at + 1]! + offset(bands[at + 1]!))
}

export const stretchOf = (cards: readonly LaidCard[], lines: readonly LaidLine[], restores: readonly LaidRestore[], wide: number): readonly number[] => {
  const bands = bandsOf(cards)
  let extra: readonly number[] = bands.slice(1).map(() => 0)
  for (let at = 0; at < STRETCHES; at += 1) {
    const { far } = pass(cards, lines, restores, wide, null, extra)
    const gaps = new Set(far.map((anchor) => gapOf(bands, extra, anchor.y)).filter((gap) => gap !== -1))
    if (gaps.size === 0) return extra
    extra = extra.map((one, gap) => (gaps.has(gap) ? one + LABEL_LINE + 6 + ROOM * 2 : one))
  }
  return extra
}

export const layout = (cards: readonly LaidCard[], lines: readonly LaidLine[], restores: readonly LaidRestore[], wide: number, held: Held, extra: readonly number[]): Layout => pass(cards, lines, restores, wide, held, extra).layout
