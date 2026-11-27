import { backLineRefusal, CARD_STEP_X, CARD_STEP_Y, CardId, isBack, keptMapOf, onTheWayTo, pickedCredential, samePicked, type Card, type FallbackMap, type Json, type Line, type MapCondition, type Picked, type PickedCredential, type Place } from "../../../../packages/protocol/src/index"

export type ShownMap = FallbackMap<PickedCredential>

export type ShownCard = Card<PickedCredential>

export const CARD_WIDTH = 160
export const CARD_HEIGHT = 104
export const KEPT_WIDTH = 528
export const ACROSS = 3

export const mapOfItem = keptMapOf(pickedCredential, samePicked)

export const itemOf = (map: ShownMap): Json => map as unknown as Json

export const CONDITION_WORDS: Readonly<Record<MapCondition, string>> = {
  spent: "Out of usage",
  warned: "Nearly out of usage",
  "rate-limited": "Too many requests (429)",
  overloaded: "Overloaded (529)",
  "server-error": "Server error",
  "signed-out": "Signed out",
  "spend-limit": "Spend limit reached",
  "content-refused": "Refused the request",
  "any-refusal": "Any refusal",
  "free-again": "Back when free again",
  "next-message": "Back after the next message",
}

export const CONDITIONS_OFFERED: readonly MapCondition[] = ["spent", "warned", "rate-limited", "overloaded", "server-error", "signed-out", "spend-limit", "content-refused", "any-refusal", "free-again", "next-message"]

const BACK_SENTENCES: Readonly<Record<"free-again" | "next-message", (to: string) => string>> = {
  "free-again": (to) => `Back to ${to} when it is free again`,
  "next-message": (to) => `Back to ${to} after the next message`,
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"]

const ordinal = (at: number): string => ORDINALS[at] ?? `number ${at + 1}`

export const cardOf = (map: ShownMap, id: CardId): ShownCard | null => map.cards.find((one) => one.id === id) ?? null

const reachedFrom = (map: ShownMap, follows: (line: Line) => boolean): readonly (readonly CardId[])[] => {
  if (map.start === null || cardOf(map, map.start) === null) return []
  const seen = new Set<CardId>([map.start])
  const levels: CardId[][] = [[map.start]]
  let level: readonly CardId[] = levels[0]!
  while (level.length > 0) {
    const next = level.flatMap((from) => map.lines.filter((line) => line.from === from && follows(line)).map((line) => line.to))
    const fresh = next.filter((to, at) => !seen.has(to) && next.indexOf(to) === at && cardOf(map, to) !== null)
    for (const one of fresh) seen.add(one)
    if (fresh.length > 0) levels.push(fresh)
    level = fresh
  }
  return levels
}

export const cardsInOrder = (map: ShownMap): readonly ShownCard[] => {
  const reached = reachedFrom(map, () => true).flat()
  const rest = map.cards.filter((one) => !reached.includes(one.id)).map((one) => one.id)
  return [...reached, ...rest].flatMap((id) => cardOf(map, id) ?? [])
}

export type LineShown = { readonly line: Line; readonly at: number; readonly rank: string | null; readonly words: (named: (route: Picked) => string) => string }

export const rankOf = (map: ShownMap, at: number): string | null => {
  const line = map.lines[at]!
  const same = map.lines.flatMap((one, index) => (one.from === line.from && one.on === line.on ? [index] : []))
  return same.length < 2 ? null : ordinal(same.indexOf(at))
}

export const linesOf = (map: ShownMap, from: CardId): readonly LineShown[] =>
  map.lines.flatMap((line, at) => {
    if (line.from !== from) return []
    const rank = rankOf(map, at)
    const to = cardOf(map, line.to)
    const target = (named: (route: Picked) => string): string => (to === null ? line.to : named(to.route))
    const tried = rank === null ? "" : `, tried ${rank}`
    const on = line.on
    const words = (named: (route: Picked) => string): string => (isBack(on) ? `${BACK_SENTENCES[on](target(named))}${tried}` : `${CONDITION_WORDS[on]}${tried}${rank === null ? "" : ","} goes to ${target(named)}`)
    return [{ line, at, rank, words }]
  })

export const lineAt = (map: ShownMap, at: number): Line => map.lines[at]!

const overlaps = (a: Place, b: Place): boolean => Math.abs(a.x - b.x) < CARD_WIDTH && Math.abs(a.y - b.y) < CARD_HEIGHT

const spot = (row: number, column: number): Place => ({ x: column * CARD_STEP_X, y: row * CARD_STEP_Y })

export const freeSpot = (map: ShownMap): Place => {
  for (let at = 0; ; at += 1) {
    const place = spot(Math.floor(at / ACROSS), at % ACROSS)
    if (!map.cards.some((one) => overlaps(one.at, place))) return place
  }
}

const freshId = (map: ShownMap): CardId => {
  for (let n = 1; ; n += 1) {
    const id = CardId.spelled(`card-${n}`)
    if (cardOf(map, id) === null) return id
  }
}

export const addCard = (map: ShownMap, route: Picked): ShownMap => {
  const id = freshId(map)
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, route, at: freeSpot(map) }] }
}

export const changeCard = (map: ShownMap, id: CardId, route: Picked): ShownMap => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...one, route } : one)) })

export const placeCard = (map: ShownMap, id: CardId, at: Place): ShownMap => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...one, at } : one)) })

export const removeCard = (map: ShownMap, id: CardId, nextStart: CardId | null): ShownMap => ({
  ...map,
  start: map.start === id ? nextStart : map.start,
  cards: map.cards.filter((one) => one.id !== id),
  lines: map.lines.filter((line) => line.from !== id && line.to !== id),
})

export const addLine = (map: ShownMap, line: Line): ShownMap => ({ ...map, lines: [...map.lines, line] })

export const withLine = (map: ShownMap, at: number, line: Line): ShownMap => ({ ...map, lines: map.lines.map((one, index) => (index === at ? line : one)) })

export const removeLine = (map: ShownMap, at: number): ShownMap => ({ ...map, lines: map.lines.filter((_, index) => index !== at) })

export const retimed = (map: ShownMap, at: number, step: -1 | 1): ShownMap => {
  const line = lineAt(map, at)
  const same = map.lines.flatMap((one, index) => (one.from === line.from && one.on === line.on ? [index] : []))
  const other = same[same.indexOf(at) + step]
  if (other === undefined) return map
  const swapped: Readonly<Record<number, Line>> = { [at]: map.lines[other]!, [other]: line }
  return { ...map, lines: map.lines.map((one, index) => swapped[index] ?? one) }
}

const fits = (map: ShownMap, line: Line): boolean => backLineRefusal(map, line, samePicked) === null

export const offeredTargets = (map: ShownMap, from: CardId, on: MapCondition): readonly ShownCard[] => {
  const above = onTheWayTo(map, from)
  return cardsInOrder(map).filter((one) => {
    const line = { from, on, to: one.id }
    const fresh = one.id !== from && !map.lines.some((other) => other.from === from && other.on === on && other.to === one.id)
    return fresh && (!isBack(on) || (above.includes(one.id) && fits(map, line)))
  })
}

export const conditionsBetween = (map: ShownMap, at: number): readonly MapCondition[] => {
  const line = lineAt(map, at)
  return CONDITIONS_OFFERED.filter((on) => on === line.on || (!map.lines.some((other) => other.from === line.from && other.on === on && other.to === line.to) && fits(map, { ...line, on })))
}

export type Pruned = { readonly map: ShownMap; readonly removed: readonly Line[] }

export const pruned = (map: ShownMap): Pruned => {
  const removed = map.lines.filter((line) => !fits(map, line))
  return { map: removed.length === 0 ? map : { ...map, lines: map.lines.filter((line) => fits(map, line)) }, removed }
}

export const tidy = (map: ShownMap): ShownMap => {
  const rows: CardId[][] = []
  for (const level of reachedFrom(map, (line) => line.on !== "content-refused" && !isBack(line.on))) {
    for (let at = 0; at < level.length; at += ACROSS) rows.push(level.slice(at, at + ACROSS))
  }
  const rowOf = (id: CardId): number => rows.findIndex((row) => row.includes(id))
  const besides = map.lines.filter((line) => line.on === "content-refused" && cardOf(map, line.to) !== null)
  for (const line of besides) {
    const row = rowOf(line.from)
    const beside = row !== -1 && rowOf(line.to) === -1
    if (beside && rows[row]!.length < ACROSS) rows[row]!.push(line.to)
    if (beside && rowOf(line.to) === -1) rows.push([line.to])
  }
  const left = map.cards.map((one) => one.id).filter((id) => rowOf(id) === -1)
  for (let at = 0; at < left.length; at += ACROSS) rows.push(left.slice(at, at + ACROSS))
  return { ...map, cards: map.cards.map((one) => ({ ...one, at: spot(rowOf(one.id), rows[rowOf(one.id)]!.indexOf(one.id)) })) }
}

export const shownPlace = (at: Place, width: number): Place => (width >= KEPT_WIDTH ? at : { x: Math.round((at.x * Math.max(0, width - CARD_WIDTH)) / (KEPT_WIDTH - CARD_WIDTH)), y: at.y })

export const keptPlace = (shown: Place, width: number): Place => {
  const snapped = (value: number): number => Math.max(0, Math.round(value / 8) * 8)
  const x = width >= KEPT_WIDTH ? shown.x : (shown.x * (KEPT_WIDTH - CARD_WIDTH)) / Math.max(1, width - CARD_WIDTH)
  return { x: snapped(x), y: snapped(shown.y) }
}

export const canvasHeight = (map: ShownMap): number => Math.max(0, ...map.cards.map((one) => one.at.y)) + CARD_STEP_Y + CARD_HEIGHT
