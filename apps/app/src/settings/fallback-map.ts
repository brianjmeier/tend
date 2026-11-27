import { CARD_STEP_X, CARD_STEP_Y, CardId, keptMapOf, pickedCredential, samePicked, type Back, type Card, type FallbackCondition, type FallbackMap, type Json, type Line, type Picked, type PickedCredential, type Place } from "../../../../packages/protocol/src/index"

export type ShownMap = FallbackMap<PickedCredential>

export type ShownCard = Card<PickedCredential>

export const CARD_WIDTH = 176
export const CARD_HEIGHT = 104
export const KEPT_WIDTH = 560
export const ACROSS = 3

export const mapOfItem = keptMapOf(pickedCredential, samePicked)

export const itemOf = (map: ShownMap): Json => map as unknown as Json

export const CONDITION_WORDS: Readonly<Record<FallbackCondition, string>> = {
  spent: "Out of usage",
  warned: "Nearly out of usage",
  "rate-limited": "Too many requests (429)",
  overloaded: "Overloaded (529)",
  "server-error": "Server error",
  "signed-out": "Signed out",
  "spend-limit": "Spend limit reached",
  "content-refused": "Refused the request",
  "any-refusal": "Any refusal",
}

export const CONDITIONS_OFFERED: readonly FallbackCondition[] = ["spent", "warned", "rate-limited", "overloaded", "server-error", "signed-out", "spend-limit", "content-refused", "any-refusal"]

export const BACK_CHOICES: Readonly<Record<Back, string>> = {
  whenFree: "Comes back when it frees",
  nextMessage: "Comes back on the next message",
  stays: "Stays there",
}

export const BACKS_OFFERED: readonly Back[] = ["whenFree", "nextMessage", "stays"]

const CAME: Readonly<Record<Back, string>> = { whenFree: "back when it frees", nextMessage: "back on the next message", stays: "stays there" }

export const cameWords = (back: Back): string => CAME[back]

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

const backSentence = (back: Back): string => (back === "stays" ? "stays there" : `comes ${CAME[back]}`)

export const linesOf = (map: ShownMap, from: CardId): readonly LineShown[] =>
  map.lines.flatMap((line, at) => {
    if (line.from !== from) return []
    const rank = rankOf(map, at)
    const condition = rank === null ? CONDITION_WORDS[line.on] : `${CONDITION_WORDS[line.on]}, tried ${rank},`
    const to = cardOf(map, line.to)
    return [{ line, at, rank, words: (named) => `${condition} goes to ${to === null ? line.to : named(to.route)}; ${backSentence(line.back)}` }]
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

export const offeredTargets = (map: ShownMap, from: CardId, on: FallbackCondition): readonly ShownCard[] =>
  cardsInOrder(map).filter((one) => one.id !== from && !map.lines.some((line) => line.from === from && line.on === on && line.to === one.id))

export const tidy = (map: ShownMap): ShownMap => {
  const rows: CardId[][] = []
  for (const level of reachedFrom(map, (line) => line.on !== "content-refused")) {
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
