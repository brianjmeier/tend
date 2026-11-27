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
  readonly width: number
  readonly height: number
}

type Point = { readonly x: number; readonly y: number }

const SPREAD = 36
const BEND = 40
const ARROW = 26
const ROOM = 4
const LABEL_MOST = 168
const CHAR = 6.4
const LABEL_LINE = 15
const LABEL_HEIGHT = LABEL_LINE + 6
const RESTORE_STEP = LABEL_HEIGHT + ROOM
const SEARCH = 8
const NEAR = 40
const STRETCHES = 8
const CLEAR_OF = 16
const CORNER = 10
const ON_CARD = 100
const ON_WORDS = 1

const centre = (at: Place): Point => ({ x: at.x + CARD_WIDTH / 2, y: at.y + CARD_HEIGHT / 2 })

const edgeOf = (from: Point, towards: Point): Point => {
  const dx = towards.x - from.x
  const dy = towards.y - from.y
  const scale = Math.min(dx === 0 ? Infinity : CARD_WIDTH / 2 / Math.abs(dx), dy === 0 ? Infinity : CARD_HEIGHT / 2 / Math.abs(dy))
  return { x: from.x + dx * Math.min(1, scale), y: from.y + dy * Math.min(1, scale) }
}

const inside = (point: Point, box: Spot): boolean => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height

const cardBox = (at: Place, room: number): Spot => ({ x: at.x - room, y: at.y - room, width: CARD_WIDTH + room * 2, height: CARD_HEIGHT + room * 2 })

const grown = (spot: Spot, room: number): Spot => ({ x: spot.x - room, y: spot.y - room, width: spot.width + room * 2, height: spot.height + room * 2 })

const onCurve = (start: Point, control: Point, end: Point, t: number): Point => ({
  x: (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x,
  y: (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y,
})

const SAMPLES = Array.from({ length: 31 }, (_, at) => (at + 1) / 32)

const BENDS = [0, 1, -1, 2, -2, 3, -3, 4, -4]

const sizeOf = (words: string): { readonly width: number; readonly height: number } => {
  const width = Math.min(LABEL_MOST, words.length * CHAR + 14)
  const rows = Math.max(1, Math.ceil((words.length * CHAR) / (width - 14)))
  return { width, height: 6 + LABEL_LINE * rows }
}

const restoreWidth = (words: string): number => Math.ceil(words.length * CHAR + 14)

export const restoreGutter = (words: readonly string[]): number => (words.length === 0 ? 0 : Math.ceil((Math.max(...words.map(restoreWidth)) + ARROW + ROOM * 2) / 8) * 8)

const restoreHalf = (count: number): number => Math.max(CARD_HEIGHT / 2, (count * RESTORE_STEP - ROOM) / 2)

type Obstacle = { readonly box: Spot; readonly weight: number }

const weightOf = (points: readonly Point[], obstacles: readonly Obstacle[]): number =>
  points.reduce((sum, point) => sum + (point.x < 0 || point.y < 0 ? ON_CARD : 0) + obstacles.reduce((hit, one) => hit + (inside(point, one.box) ? one.weight : 0), 0), 0)

const along = (points: readonly Point[]): readonly Point[] =>
  points.slice(1).flatMap((to, at) => {
    const from = points[at]!
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
    return Array.from({ length: steps }, (_, step) => ({ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps }))
  })

const lengthOf = (points: readonly Point[]): number => points.slice(1).reduce((sum, to, at) => sum + Math.hypot(to.x - points[at]!.x, to.y - points[at]!.y), 0)

const unit = (from: Point, to: Point): Point => {
  const length = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y))
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
}

const roundedPath = (points: readonly Point[]): string => {
  const corners = points.slice(1, -1).map((at, index) => {
    const before = points[index]!
    const after = points[index + 2]!
    const r = Math.min(CORNER, Math.hypot(at.x - before.x, at.y - before.y) / 2, Math.hypot(after.x - at.x, after.y - at.y) / 2)
    const into = unit(before, at)
    const out = unit(at, after)
    return `L ${at.x - into.x * r} ${at.y - into.y * r} Q ${at.x} ${at.y} ${at.x + out.x * r} ${at.y + out.y * r}`
  })
  const last = points.at(-1)!
  return [`M ${points[0]!.x} ${points[0]!.y}`, ...corners, `L ${last.x} ${last.y}`].join(" ")
}

const distinct = (points: readonly Point[]): readonly Point[] => points.filter((one, at) => at === 0 || one.x !== points[at - 1]!.x || one.y !== points[at - 1]!.y)

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

const lanesOf = (from: Place, to: Place, xs: readonly number[]): readonly (readonly Point[])[] => {
  const fx = (lane: number): number => clamp(lane, from.x + CLEAR_OF, from.x + CARD_WIDTH - CLEAR_OF)
  const tx = (lane: number): number => clamp(lane, to.x + CLEAR_OF, to.x + CARD_WIDTH - CLEAR_OF)
  if (to.y >= from.y + CARD_HEIGHT) {
    const gap = (to.y - from.y - CARD_HEIGHT) / 2
    const leave = from.y + CARD_HEIGHT + Math.min(CLEAR_OF, gap)
    const reach = to.y - Math.min(CLEAR_OF, gap)
    return xs.map((lane) => [
      { x: fx(lane), y: from.y + CARD_HEIGHT },
      { x: fx(lane), y: leave },
      { x: lane, y: leave },
      { x: lane, y: reach },
      { x: tx(lane), y: reach },
      { x: tx(lane), y: to.y },
    ])
  }
  if (from.y >= to.y + CARD_HEIGHT) {
    const gap = (from.y - to.y - CARD_HEIGHT) / 2
    const leave = from.y - Math.min(CLEAR_OF, gap)
    const reach = to.y + CARD_HEIGHT + Math.min(CLEAR_OF, gap)
    return xs.map((lane) => [
      { x: fx(lane), y: from.y },
      { x: fx(lane), y: leave },
      { x: lane, y: leave },
      { x: lane, y: reach },
      { x: tx(lane), y: reach },
      { x: tx(lane), y: to.y + CARD_HEIGHT },
    ])
  }
  const under = Math.max(from.y, to.y) + CARD_HEIGHT + CLEAR_OF
  return [0, 1, 2, 3].map((step) => [
    { x: centre(from).x, y: from.y + CARD_HEIGHT },
    { x: centre(from).x, y: under + step * CLEAR_OF },
    { x: centre(to).x, y: under + step * CLEAR_OF },
    { x: centre(to).x, y: to.y + CARD_HEIGHT },
  ])
}

type Drawn = { readonly path: string; readonly anchor: Point; readonly reach: number }

const drawnLine = (lines: readonly LaidLine[], at: number, places: ReadonlyMap<CardId, Place>, words: readonly Spot[]): Drawn | null => {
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
  const obstacles: readonly Obstacle[] = [...others.map((box) => ({ box, weight: ON_CARD })), ...words.map((box) => ({ box, weight: ON_WORDS }))]
  const curveOf = (bend: number) => {
    const control = { x: (a.x + b.x) / 2 + normal.x * bend * 2, y: (a.y + b.y) / 2 + normal.y * bend * 2 }
    return { start: edgeOf(a, control), control, end: edgeOf(b, control) }
  }
  const sign = offset < 0 ? -1 : 1
  const curves = BENDS.map((step) => {
    const { start, control, end } = curveOf(step * BEND * sign)
    return { drawn: { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`, anchor: onCurve(start, control, end, 0.5), reach: Math.max(start.x, control.x, end.x) }, weight: weightOf([start, ...SAMPLES.map((t) => onCurve(start, control, end, t))], obstacles) }
  })
  const clear = curves.find((one) => one.weight === 0)
  if (clear !== undefined) return clear.drawn
  const right = Math.max(...[...places.values()].map((place) => place.x + CARD_WIDTH))
  const xs = [centre(from).x, centre(to).x, ...others.flatMap((box) => [box.x - CLEAR_OF, box.x + box.width + CLEAR_OF]), right + CLEAR_OF + SEARCH].map((x) => x + offset / 2)
  const lanes = lanesOf(from, to, xs)
    .map(distinct)
    .map((points) => ({ points, weight: weightOf(along(points), obstacles), length: lengthOf(points) }))
    .sort((p, q) => p.weight - q.weight || p.length - q.length)
  const lane = lanes[0]
  if (lane === undefined || lane.weight >= Math.min(...curves.map((one) => one.weight))) return [...curves].sort((p, q) => p.weight - q.weight)[0]!.drawn
  const legs = lane.points.slice(1).map((end, index) => ({ start: lane.points[index]!, end }))
  const longest = [...legs].sort((p, q) => Math.hypot(q.end.x - q.start.x, q.end.y - q.start.y) - Math.hypot(p.end.x - p.start.x, p.end.y - p.start.y))[0]!
  return { path: roundedPath(lane.points), anchor: { x: (longest.start.x + longest.end.x) / 2, y: (longest.start.y + longest.end.y) / 2 }, reach: Math.max(...lane.points.map((point) => point.x)) }
}

type Wanted = { readonly anchor: Point; readonly width: number; readonly height: number }

const crosses = (a: Spot, b: Spot): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const spread = (wanted: readonly Wanted[], fixed: readonly Spot[], wide: number): readonly Spot[] => {
  const placed: Spot[] = []
  const blocks = (spot: Spot): boolean => fixed.some((box) => crosses(spot, box)) || placed.some((other) => crosses(spot, grown(other, ROOM)))
  const fits = (spot: Spot): boolean => spot.x >= 0 && spot.y >= 0 && spot.x + spot.width <= wide && !blocks(spot)
  for (const one of wanted) {
    const at = (x: number, y: number): Spot => ({ x: x - one.width / 2, y: y - one.height / 2, width: one.width, height: one.height })
    const near = (point: Point): number => Math.hypot(point.x - one.anchor.x, point.y - one.anchor.y)
    const steps = Array.from({ length: 17 }, (_, index) => (index - 8) * SEARCH)
    const close = steps.flatMap((dx) => steps.slice(2, 15).map((dy) => ({ x: one.anchor.x + dx, y: one.anchor.y + dy }))).sort((p, q) => near(p) - near(q))
    const bottom = Math.max(0, ...fixed.map((box) => box.y + box.height), ...placed.map((spot) => spot.y + spot.height))
    const across = Array.from({ length: Math.max(1, Math.floor((wide - one.width) / SEARCH) + 1) }, (_, index) => one.width / 2 + index * SEARCH)
    const down = Array.from({ length: Math.floor(bottom / SEARCH) + 1 }, (_, index) => one.height / 2 + index * SEARCH)
    const anywhere = (): readonly Point[] => down.flatMap((y) => across.map((x) => ({ x, y }))).sort((p, q) => near(p) - near(q))
    const under = { x: Math.min(Math.max(one.anchor.x, one.width / 2), wide - one.width / 2), y: bottom + ROOM + one.height / 2 }
    const found = close.find((point) => fits(at(point.x, point.y))) ?? anywhere().find((point) => fits(at(point.x, point.y))) ?? under
    placed.push(at(found.x, found.y))
  }
  return placed
}

type Reserved = { readonly id: CardId; readonly at: Place; readonly box: Spot }

const reservedAt = (id: CardId, at: Place, gutter: number, half: number): Reserved => ({ id, at, box: { x: at.x - gutter, y: at.y + CARD_HEIGHT / 2 - half, width: gutter + CARD_WIDTH, height: half * 2 } })

const resolved = (places: ReadonlyMap<CardId, Place>, held: Held, gutterOf: (id: CardId) => number, halfOf: (id: CardId) => number): ReadonlyMap<CardId, Place> => {
  const order = [...places.entries()].sort(([p, a], [q, b]) => Number(held !== null && q === held.id) - Number(held !== null && p === held.id) || a.x - b.x || a.y - b.y)
  const placed: Reserved[] = []
  for (const [id, at] of order) {
    const gutter = gutterOf(id)
    const pinned = held !== null && held.id === id
    let x = pinned ? at.x : Math.max(at.x, gutter)
    let blocking = pinned ? undefined : placed.find((other) => crosses(reservedAt(id, { x, y: at.y }, gutter, halfOf(id)).box, grown(other.box, ROOM)))
    while (blocking !== undefined) {
      x = blocking.box.x + blocking.box.width + ROOM * 2 + gutter
      const next = x
      blocking = placed.find((other) => crosses(reservedAt(id, { x: next, y: at.y }, gutter, halfOf(id)).box, grown(other.box, ROOM)))
    }
    placed.push(reservedAt(id, { x, y: at.y }, gutter, halfOf(id)))
  }
  const top = Math.min(0, ...placed.map((one) => one.box.y))
  return new Map(placed.map((one) => [one.id, { x: one.at.x, y: one.at.y - top }]))
}

const restoreArrows = (restore: LaidRestore, place: Place): readonly { readonly words: string; readonly path: string; readonly spot: Spot }[] => {
  const count = restore.words.length
  const straight = count * RESTORE_STEP <= CARD_HEIGHT - SEARCH
  const tail = place.x - ARROW
  return restore.words.map((words, at) => {
    const y = place.y + CARD_HEIGHT / 2 + (at - (count - 1) / 2) * RESTORE_STEP
    const edgeY = straight || count < 2 ? y : place.y + 12 + (at * (CARD_HEIGHT - 24)) / (count - 1)
    const width = restoreWidth(words)
    return { words, path: `M ${tail} ${y} L ${place.x} ${edgeY}`, spot: { x: tail - ROOM - width, y: y - LABEL_HEIGHT / 2, width, height: LABEL_HEIGHT } }
  })
}

type Pass = { readonly layout: Layout; readonly far: readonly Point[] }

const bandsOf = (cards: readonly LaidCard[]): readonly number[] => [...new Set(cards.map((card) => card.at.y))].sort((a, b) => a - b)

const offsetOf = (bands: readonly number[], extra: readonly number[]) => (y: number): number => bands.slice(1).reduce((sum, band, at) => (band <= y ? sum + (extra[at] ?? 0) : sum), 0)

const pass = (cards: readonly LaidCard[], lines: readonly LaidLine[], restores: readonly LaidRestore[], wide: number, held: Held, extra: readonly number[]): Pass => {
  const offset = offsetOf(bandsOf(cards), extra)
  const wordsOf = (id: CardId): readonly string[] => restores.find((one) => one.card === id)?.words ?? []
  const kept = new Map(cards.map((card) => [card.id, held !== null && held.id === card.id ? held.at : { x: card.at.x, y: card.at.y + offset(card.at.y) }]))
  const places = resolved(kept, held, (id) => restoreGutter(wordsOf(id)), (id) => restoreHalf(wordsOf(id).length))
  const boxes = [...places.values()].map((place) => cardBox(place, ROOM))
  const arrows = restores.flatMap((restore) => {
    const place = places.get(restore.card)
    return place === undefined ? [] : restoreArrows(restore, place).map((one) => ({ ...one, card: restore.card }))
  })
  const words = arrows.map((one) => one.spot)
  const drawn = lines.map((_, at) => drawnLine(lines, at, places, words))
  const reach = Math.max(0, ...[...places.values()].map((place) => place.x + CARD_WIDTH + ROOM * 2), ...drawn.map((one) => (one === null ? 0 : one.reach + SEARCH)))
  const width = Math.ceil(Math.max(wide, reach))
  const shownLines = drawn.flatMap((one, at) => (one === null ? [] : [{ at, one }]))
  const wanted = shownLines.map(({ at, one }) => ({ anchor: one.anchor, ...sizeOf(lines[at]!.words) }))
  const spots = spread(wanted, [...boxes, ...words.map((spot) => grown(spot, ROOM))], width)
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
      restores: arrows.map((one) => ({ card: one.card, words: one.words, path: one.path, spot: one.spot })),
      width,
      height: Math.max(cardsBottom, ...spots.map((spot) => spot.y + spot.height + ROOM), ...words.map((spot) => spot.y + spot.height + ROOM)),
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
