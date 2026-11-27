import type { CardId, Place } from "../../../../packages/protocol/src/index"
import { CARD_HEIGHT, CARD_WIDTH } from "./fallback-map"

export type LaidCard = { readonly id: CardId; readonly at: Place }

export type LaidLine = { readonly from: CardId; readonly to: CardId; readonly words: string }

export type LaidRestore = { readonly card: CardId; readonly words: readonly string[] }

export type Spot = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export type RestoreDrawn = { readonly card: CardId; readonly words: string; readonly path: string; readonly spot: Spot }

export type Layout = {
  readonly lines: readonly ({ readonly path: string; readonly spot: Spot } | null)[]
  readonly restores: readonly RestoreDrawn[]
  readonly height: number
}

type Point = { readonly x: number; readonly y: number }

const SPREAD = 36
const BEND = 40
const ARROW = 26
const RESTORE_GAP = 24
const ROOM = 4
const LABEL_MOST = 140
const CHAR = 6.4
const LABEL_LINE = 15
const SEARCH = 8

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

const drawnLine = (lines: readonly LaidLine[], at: number, places: ReadonlyMap<CardId, Place>): Drawn | null => {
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
  const clear = (bend: number): boolean => {
    const { start, control, end } = curveOf(bend)
    return !SAMPLES.some((t) => others.some((box) => inside(onCurve(start, control, end, t), box)))
  }
  const sign = offset < 0 ? -1 : 1
  const bend = (BENDS.find((step) => clear(step * BEND * sign)) ?? 0) * BEND * sign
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

const restoresOf = (restore: LaidRestore, place: Place, wide: number): readonly { readonly words: string; readonly path: string; readonly anchor: Point; readonly width: number; readonly height: number }[] => {
  const left = place.x >= wide - (place.x + CARD_WIDTH)
  const edge = left ? place.x : place.x + CARD_WIDTH
  const tail = left ? edge - ARROW : edge + ARROW
  const gap = restore.words.length < 2 ? 0 : Math.min(RESTORE_GAP, (CARD_HEIGHT - 24) / (restore.words.length - 1))
  return restore.words.map((words, at) => {
    const y = place.y + CARD_HEIGHT / 2 + (at - (restore.words.length - 1) / 2) * gap
    const size = sizeOf(words)
    const x = left ? tail - size.width / 2 - ROOM : tail + size.width / 2 + ROOM
    return { words, path: `M ${tail} ${y} L ${edge} ${y}`, anchor: { x, y }, ...size }
  })
}

export const layout = (cards: readonly LaidCard[], lines: readonly LaidLine[], restores: readonly LaidRestore[], wide: number): Layout => {
  const places = new Map(cards.map((card) => [card.id, card.at]))
  const boxes = cards.map((card) => cardBox(card.at, ROOM))
  const drawn = lines.map((_, at) => drawnLine(lines, at, places))
  const arrows = restores.flatMap((restore) => {
    const place = places.get(restore.card)
    return place === undefined ? [] : restoresOf(restore, place, wide).map((one) => ({ ...one, card: restore.card }))
  })
  const shownLines = drawn.flatMap((one, at) => (one === null ? [] : [{ at, one }]))
  const spots = spread([...arrows.map((one) => ({ anchor: one.anchor, width: one.width, height: one.height })), ...shownLines.map(({ at, one }) => ({ anchor: one.anchor, ...sizeOf(lines[at]!.words) }))], boxes, wide)
  const lineSpots = new Map(shownLines.map(({ at }, index) => [at, spots[arrows.length + index]!]))
  const cardsBottom = Math.max(0, ...cards.map((card) => card.at.y + CARD_HEIGHT + 24))
  return {
    lines: drawn.map((one, at) => (one === null ? null : { path: one.path, spot: lineSpots.get(at)! })),
    restores: arrows.map((one, at) => ({ card: one.card, words: one.words, path: one.path, spot: spots[at]! })),
    height: Math.max(cardsBottom, ...spots.map((spot) => spot.y + spot.height + ROOM)),
  }
}
