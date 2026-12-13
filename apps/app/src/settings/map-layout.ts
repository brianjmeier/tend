import { CARD_STEP_X, type CardId, type Place } from "../../../../packages/protocol/src/index"
import { clamp } from "../kit/measure"
import { CARD_HEIGHT, CARD_WIDTH } from "./fallback-map"

type LaidCard = { readonly id: CardId; readonly at: Place }

type LaidLine = { readonly from: CardId; readonly to: CardId }

type Spot = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

type Held = { readonly id: CardId; readonly at: Place } | null

export type Measured = { readonly tall: (id: CardId) => number }

type Layout = {
  readonly cards: ReadonlyMap<CardId, Place>
  readonly lines: readonly (string | null)[]
  readonly width: number
  readonly height: number
}

type Point = { readonly x: number; readonly y: number }

const SPREAD = 36
const BEND = 40
const ROOM = 4
const SEARCH = 8
const CLEAR_OF = 16
const CORNER = 10
const ON_CARD = 100

const GAP = 40

const ACROSS = (CARD_WIDTH + GAP) / CARD_STEP_X

export const drawnAcross = (x: number): number => x * ACROSS

export const keptAcross = (x: number): number => x / ACROSS

const centre = (box: Spot): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

const anchorOf = (box: Spot): Point => ({ x: box.x + box.width / 2, y: box.y + Math.min(box.height, CARD_HEIGHT) / 2 })

const scaleTo = (half: number, d: number): number => (d === 0 ? Infinity : half / Math.abs(d))

const edgeOf = (from: Point, box: Spot, towards: Point): Point => {
  const dx = towards.x - from.x
  const dy = towards.y - from.y
  const scale = Math.min(1, scaleTo(dx < 0 ? from.x - box.x : box.x + box.width - from.x, dx), scaleTo(dy < 0 ? from.y - box.y : box.y + box.height - from.y, dy))
  return { x: from.x + dx * scale, y: from.y + dy * scale }
}

const inside = (point: Point, box: Spot): boolean => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height

const grown = (spot: Spot, room: number): Spot => ({ x: spot.x - room, y: spot.y - room, width: spot.width + room * 2, height: spot.height + room * 2 })

const onCurve = (start: Point, control: Point, end: Point, t: number): Point => ({
  x: (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x,
  y: (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y,
})

const SAMPLES = Array.from({ length: 31 }, (_, at) => (at + 1) / 32)

const BENDS = [0, 1, -1, 2, -2, 3, -3, 4, -4]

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

const lanesOf = (from: Spot, to: Spot, xs: readonly number[]): readonly (readonly Point[])[] => {
  const fx = (lane: number): number => clamp(lane, from.x + CLEAR_OF, from.x + from.width - CLEAR_OF)
  const tx = (lane: number): number => clamp(lane, to.x + CLEAR_OF, to.x + to.width - CLEAR_OF)
  if (to.y >= from.y + from.height) {
    const gap = (to.y - from.y - from.height) / 2
    const leave = from.y + from.height + Math.min(CLEAR_OF, gap)
    const reach = to.y - Math.min(CLEAR_OF, gap)
    return xs.map((lane) => [
      { x: fx(lane), y: from.y + from.height },
      { x: fx(lane), y: leave },
      { x: lane, y: leave },
      { x: lane, y: reach },
      { x: tx(lane), y: reach },
      { x: tx(lane), y: to.y },
    ])
  }
  if (from.y >= to.y + to.height) {
    const gap = (from.y - to.y - to.height) / 2
    const leave = from.y - Math.min(CLEAR_OF, gap)
    const reach = to.y + to.height + Math.min(CLEAR_OF, gap)
    return xs.map((lane) => [
      { x: fx(lane), y: from.y },
      { x: fx(lane), y: leave },
      { x: lane, y: leave },
      { x: lane, y: reach },
      { x: tx(lane), y: reach },
      { x: tx(lane), y: to.y + to.height },
    ])
  }
  const under = Math.max(from.y + from.height, to.y + to.height) + CLEAR_OF
  return [0, 1, 2, 3].map((step) => [
    { x: centre(from).x, y: from.y + from.height },
    { x: centre(from).x, y: under + step * CLEAR_OF },
    { x: centre(to).x, y: under + step * CLEAR_OF },
    { x: centre(to).x, y: to.y + to.height },
  ])
}

type Drawn = { readonly path: string; readonly reach: number; readonly bottom: number }

const drawnLine = (lines: readonly LaidLine[], at: number, places: ReadonlyMap<CardId, Spot>): Drawn | null => {
  const line = lines[at]!
  const from = places.get(line.from)
  const to = places.get(line.to)
  if (from === undefined || to === undefined) return null
  const pair = lines.flatMap((one, index) => ((one.from === line.from && one.to === line.to) || (one.from === line.to && one.to === line.from) ? [index] : []))
  const forward = line.from < line.to
  const [u, v] = forward ? [anchorOf(from), anchorOf(to)] : [anchorOf(to), anchorOf(from)]
  const length = Math.max(1, Math.hypot(v.x - u.x, v.y - u.y))
  const normal = { x: (u.y - v.y) / length, y: (v.x - u.x) / length }
  const offset = (pair.indexOf(at) - (pair.length - 1) / 2) * SPREAD
  const a = { x: anchorOf(from).x + normal.x * offset, y: anchorOf(from).y + normal.y * offset }
  const b = { x: anchorOf(to).x + normal.x * offset, y: anchorOf(to).y + normal.y * offset }
  const others = [...places.entries()].filter(([id]) => id !== line.from && id !== line.to).map(([, place]) => grown(place, SEARCH))
  const obstacles: readonly Obstacle[] = others.map((box) => ({ box, weight: ON_CARD }))
  const curveOf = (bend: number) => {
    const control = { x: (a.x + b.x) / 2 + normal.x * bend * 2, y: (a.y + b.y) / 2 + normal.y * bend * 2 }
    return { start: edgeOf(a, from, control), control, end: edgeOf(b, to, control) }
  }
  const sign = offset < 0 ? -1 : 1
  const curves = BENDS.map((step) => {
    const { start, control, end } = curveOf(step * BEND * sign)
    return { drawn: { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`, reach: Math.max(start.x, control.x, end.x), bottom: Math.max(start.y, control.y, end.y) }, weight: weightOf([start, ...SAMPLES.map((t) => onCurve(start, control, end, t))], obstacles) }
  })
  const clear = curves.find((one) => one.weight === 0)
  if (clear !== undefined) return clear.drawn
  const right = Math.max(...[...places.values()].map((place) => place.x + place.width))
  const xs = [centre(from).x, centre(to).x, ...others.flatMap((box) => [box.x - CLEAR_OF, box.x + box.width + CLEAR_OF]), right + CLEAR_OF + SEARCH].map((x) => x + offset / 2)
  const lanes = lanesOf(from, to, xs)
    .map(distinct)
    .map((points) => ({ points, weight: weightOf(along(points), obstacles), length: lengthOf(points) }))
    .sort((p, q) => p.weight - q.weight || p.length - q.length)
  const lane = lanes[0]
  if (lane === undefined || lane.weight >= Math.min(...curves.map((one) => one.weight))) return [...curves].sort((p, q) => p.weight - q.weight)[0]!.drawn
  return { path: roundedPath(lane.points), reach: Math.max(...lane.points.map((point) => point.x)), bottom: Math.max(...lane.points.map((point) => point.y)) }
}

const crosses = (a: Spot, b: Spot): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

type Reserved = { readonly id: CardId; readonly at: Place; readonly box: Spot }

const reservedAt = (id: CardId, at: Place, height: number): Reserved => ({ id, at, box: { x: at.x, y: at.y, width: CARD_WIDTH, height } })

const resolved = (places: ReadonlyMap<CardId, Place>, held: Held, tall: (id: CardId) => number): ReadonlyMap<CardId, Place> => {
  const order = [...places.entries()].sort(([p, a], [q, b]) => Number(held !== null && q === held.id) - Number(held !== null && p === held.id) || a.x - b.x || a.y - b.y)
  const placed: Reserved[] = []
  for (const [id, at] of order) {
    const pinned = held !== null && held.id === id
    let x = at.x
    let blocking = pinned ? undefined : placed.find((other) => crosses(reservedAt(id, { x, y: at.y }, tall(id)).box, grown(other.box, ROOM)))
    while (blocking !== undefined) {
      x = blocking.box.x + blocking.box.width + ROOM * 2
      const next = x
      blocking = placed.find((other) => crosses(reservedAt(id, { x: next, y: at.y }, tall(id)).box, grown(other.box, ROOM)))
    }
    placed.push(reservedAt(id, { x, y: at.y }, tall(id)))
  }
  const top = Math.min(0, ...placed.map((one) => one.box.y))
  return new Map(placed.map((one) => [one.id, { x: one.at.x, y: one.at.y - top }]))
}

type Bands = { readonly ys: readonly number[]; readonly tallest: readonly number[] }

const bandsOf = (cards: readonly LaidCard[], tall: Measured["tall"]): Bands => {
  const ys = [...new Set(cards.map((card) => card.at.y))].sort((a, b) => a - b)
  return { ys, tallest: ys.map((y) => Math.max(...cards.filter((card) => card.at.y === y).map((card) => tall(card.id)))) }
}

const offsetOf = (bands: Bands) => (y: number): number => bands.ys.slice(1).reduce((sum, band, at) => (band <= y ? sum + bands.tallest[at]! - CARD_HEIGHT : sum), 0)

export const layout = (cards: readonly LaidCard[], lines: readonly LaidLine[], wide: number, held: Held, measured: Measured): Layout => {
  const offset = offsetOf(bandsOf(cards, measured.tall))
  const kept = new Map(cards.map((card) => [card.id, held !== null && held.id === card.id ? held.at : { x: drawnAcross(card.at.x), y: card.at.y + offset(card.at.y) }]))
  const places = resolved(kept, held, measured.tall)
  const boxes = new Map([...places.entries()].map(([id, at]) => [id, { x: at.x, y: at.y, width: CARD_WIDTH, height: measured.tall(id) }]))
  const drawn = lines.map((_, at) => drawnLine(lines, at, boxes))
  const shown = drawn.flatMap((one) => (one === null ? [] : [one]))
  const reach = Math.max(0, ...[...boxes.values()].map((box) => box.x + box.width), ...shown.map((one) => one.reach + ROOM))
  const bottom = Math.max(0, ...[...boxes.values()].map((box) => box.y + box.height), ...shown.map((one) => one.bottom + ROOM))
  return { cards: places, lines: drawn.map((one) => one?.path ?? null), width: Math.ceil(Math.max(wide, reach)), height: Math.ceil(bottom) }
}
