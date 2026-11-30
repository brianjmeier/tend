import {
  ACCOUNT_CONDITIONS,
  CARD_STEP_X,
  CARD_STEP_Y,
  CardId,
  keptFallbacksOf,
  LIMIT_KINDS,
  limitsReportedBy,
  pickedCredential,
  samePicked,
  sameLine,
  type AccountCard,
  type AccountCondition,
  type AccountsMap,
  type FallbackItem,
  type Json,
  type LineOn,
  type ModelCondition,
  type ModelsMap,
  type ModelTarget,
  type PickedCredential,
  type Place,
} from "../../../../packages/protocol/src/index"

export type ShownAccounts = AccountsMap<PickedCredential>

export type ShownModels = ModelsMap

export type ShownItem = FallbackItem<PickedCredential>

export type ShownAccount = AccountCard<PickedCredential>

export type ShownModel = ModelsMap["cards"][number]

export type Condition = AccountCondition | ModelCondition

type ShownLine = LineOn<Condition>

export const CARD_WIDTH = 216
export const CARD_HEIGHT = 104
const LANE = 48

export const readKept = keptFallbacksOf(pickedCredential, samePicked)

const RESTORED_WORDS: Readonly<Record<AccountCondition, string | null>> = {
  "five-hour": "5h limit restored",
  weekly: "Weekly limit restored",
  budget: "Budget reset",
  usage: "Usage limit restored",
  "rate-limited": "Requests allowed again",
  "signed-out": "Signed in again",
  overloaded: null,
  "server-error": null,
  warned: null,
  "any-refusal": null,
}

const FREE_AGAIN = "Free again"

const restoredWords = (map: ShownAccounts, id: CardId): readonly string[] => {
  const said = map.lines.flatMap((line) => {
    const words = line.from === id ? RESTORED_WORDS[line.on] : null
    return words === null ? [] : [words]
  })
  const words = said.filter((one, at) => said.indexOf(one) === at)
  return words.length === 0 ? [FREE_AGAIN] : words
}

export const restoreOf = (map: ShownItem, id: CardId): readonly string[] => (map.kind === "accounts" && map.cards.some((one) => one.id === id && one.restore) ? restoredWords(map, id) : [])

export const restoreSentence = (words: readonly string[]): string => (words.length === 1 && words[0] === FREE_AGAIN ? "Back here once free again" : `Back here on ${words.join(" or ")}`)

const isLimit = (on: AccountCondition): boolean => (LIMIT_KINDS as readonly string[]).includes(on)

export const accountConditions = (kind: string): readonly AccountCondition[] => ACCOUNT_CONDITIONS.filter((on) => !isLimit(on) || (limitsReportedBy(kind) as readonly string[]).includes(on))

type Placed = { readonly id: CardId; readonly at: Place }

const cardAt = (map: ShownItem, id: CardId): Placed | null => map.cards.find((one) => one.id === id) ?? null

const placedBy =
  (placeOf: (one: Placed) => Place | null) =>
  <T extends Placed>(cards: readonly T[]): readonly T[] =>
    cards.flatMap((one) => {
      const at = placeOf(one)
      return at === null ? [] : [{ ...one, at }]
    })

const withCards = (map: ShownItem, placeOf: (one: Placed) => Place | null): ShownItem => {
  if (map.kind === "accounts") return { ...map, cards: placedBy(placeOf)(map.cards) }
  return { ...map, cards: placedBy(placeOf)(map.cards) }
}

const withLines = (map: ShownItem, lines: readonly ShownLine[]): ShownItem => {
  if (map.kind === "models") return { ...map, lines: lines.flatMap((one) => (one.on === "security-blocker" ? [{ ...one, on: one.on }] : [])) }
  return { ...map, lines: lines.flatMap((one) => (one.on === "security-blocker" ? [] : [{ ...one, on: one.on }])) }
}

const touched = (map: ShownItem, id: CardId): boolean => map.lines.some((line) => line.from === id || line.to === id)

const tops = (map: ShownItem): readonly CardId[] => {
  const ids = map.cards.map((one) => one.id)
  const start = map.start !== null && ids.includes(map.start) ? [map.start] : []
  const roots = ids.filter((id) => id !== map.start && touched(map, id) && !map.lines.some((line) => line.to === id))
  return [...start, ...roots]
}

const levelsOf = (map: ShownItem): readonly (readonly CardId[])[] => {
  const first = tops(map)
  if (first.length === 0) return []
  const seen = new Set<CardId>(first)
  const levels: CardId[][] = [[...first]]
  let level: readonly CardId[] = first
  while (level.length > 0) {
    const next = level.flatMap((from) => map.lines.filter((line) => line.from === from).map((line) => line.to))
    const fresh = next.filter((to, at) => !seen.has(to) && next.indexOf(to) === at && cardAt(map, to) !== null)
    for (const one of fresh) seen.add(one)
    if (fresh.length > 0) levels.push(fresh)
    level = fresh
  }
  return levels
}

export const idsInOrder = (map: ShownItem): readonly CardId[] => {
  const reached = levelsOf(map).flat()
  return [...reached, ...map.cards.map((one) => one.id).filter((id) => !reached.includes(id))]
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"]

const sameTurn = (map: ShownItem, at: number): readonly number[] => {
  const line = map.lines[at]!
  return map.lines.flatMap((one, index) => (one.from === line.from && one.on === line.on ? [index] : []))
}

export const rankOf = (map: ShownItem, at: number): string | null => {
  const same = sameTurn(map, at)
  return same.length < 2 ? null : (ORDINALS[same.indexOf(at)] ?? `number ${same.indexOf(at) + 1}`)
}

export const lineAt = (map: ShownItem, at: number): ShownLine => map.lines[at]!

const freeSpot = (map: ShownItem): Place => ({ x: CARD_STEP_X, y: map.cards.length === 0 ? 0 : Math.max(...map.cards.map((one) => one.at.y)) + CARD_STEP_Y })

const freshId = (map: ShownItem, prefix: string): CardId => {
  for (let n = 1; ; n += 1) {
    const id = CardId.spelled(`${prefix}-${n}`)
    if (cardAt(map, id) === null) return id
  }
}

export const addAccount = (map: ShownAccounts, program: ShownAccount["program"], credential: PickedCredential, serves: readonly ModelTarget[], _there: (card: ShownAccount) => boolean): ShownAccounts => {
  const id = freshId(map, "account")
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, program, credential, serves, restore: true, at: freeSpot(map) }] }
}

export const addModel = (map: ShownModels, target: ModelTarget, effort: ShownModel["effort"]): ShownModels => {
  const id = freshId(map, "model")
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, target, effort, at: freeSpot(map) }] }
}

export const changeAccount = (map: ShownAccounts, id: CardId, change: (card: ShownAccount) => ShownAccount): ShownAccounts => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...change(one), id: one.id, at: one.at } : one)) })

export const changeModel = (map: ShownModels, id: CardId, change: Pick<ShownModel, "target" | "effort">): ShownModels => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...one, ...change } : one)) })

export const placeCard = (map: ShownItem, id: CardId, at: Place): ShownItem => withCards(map, (one) => (one.id === id ? at : one.at))

export const removeCard = (map: ShownItem, id: CardId, nextStart: CardId | null): ShownItem =>
  withLines(
    withCards({ ...map, start: map.start === id ? nextStart : map.start }, (one) => (one.id === id ? null : one.at)),
    map.lines.filter((line) => line.from !== id && line.to !== id),
  )

export const addLine = (map: ShownItem, line: ShownLine): ShownItem => withLines(map, [...map.lines, line])

export const withLine = (map: ShownItem, at: number, line: ShownLine): ShownItem => withLines(map, map.lines.map((one, index) => (index === at ? line : one)))

export const removeLine = (map: ShownItem, at: number): ShownItem => withLines(map, map.lines.filter((_, index) => index !== at))

export const retimed = (map: ShownItem, at: number, step: -1 | 1): ShownItem => {
  const line = lineAt(map, at)
  const same = sameTurn(map, at)
  const other = same[same.indexOf(at) + step]
  if (other === undefined) return map
  const swapped: Readonly<Record<number, ShownLine>> = { [at]: map.lines[other]!, [other]: line }
  return withLines(map, map.lines.map((one, index) => swapped[index] ?? one))
}

const hasLine = (map: ShownItem, line: ShownLine): boolean => map.lines.some((one) => sameLine<Condition>(one, line))

export const offeredTargets = (map: ShownItem, from: CardId, on: Condition): readonly CardId[] => idsInOrder(map).filter((to) => to !== from && !hasLine(map, { from, on, to }))

export const conditionsBetween = (map: ShownItem, at: number, offered: readonly Condition[]): readonly Condition[] => {
  const line = lineAt(map, at)
  return offered.filter((on) => on === line.on || !hasLine(map, { ...line, on }))
}

const SNAP = 8

const down = (value: number): number => Math.floor(value / SNAP) * SNAP

const rowAcross = (row: readonly CardId[], gutterOf: (id: CardId) => number): readonly number[] =>
  row.reduce<number[]>((xs, id, at) => [...xs, at === 0 ? 0 : xs[at - 1]! + CARD_WIDTH + LANE + gutterOf(id)], [])

export const tidy = (map: ShownItem, gutterOf: (id: CardId) => number): ShownItem => {
  const reached = levelsOf(map)
  const placed = new Set(reached.flat())
  const left = map.cards.map((one) => one.id).filter((id) => !placed.has(id))
  const rows = [...reached, ...(left.length === 0 ? [] : [left])]
  const across = rows.map((row) => rowAcross(row, gutterOf))
  const spans = across.map((xs) => xs.at(-1)! + CARD_WIDTH)
  const widest = Math.max(0, ...spans)
  const places = new Map(rows.flatMap((row, at) => row.map((id, column) => [id, { x: down((widest - spans[at]!) / 2) + across[at]![column]!, y: at * CARD_STEP_Y }] as const)))
  const shift = Math.ceil(Math.max(0, ...[...places.entries()].map(([id, at]) => gutterOf(id) - at.x)) / SNAP) * SNAP
  return withCards(map, (one) => ({ x: places.get(one.id)!.x + shift, y: places.get(one.id)!.y }))
}

export const keptPlace = (shown: Place): Place => ({ x: Math.max(0, Math.round(shown.x / SNAP) * SNAP), y: Math.max(0, Math.round(shown.y / SNAP) * SNAP) })

export type MachineOf = (card: { readonly program: ShownAccount["program"] }) => string | null

export const startHere = (map: ShownAccounts, _id: CardId, _there: (card: ShownAccount) => boolean): ShownAccounts => map

export const withinMachines = (map: ShownItem, _machineOf: MachineOf): ShownItem => map

export const ticksOf = (_map: ShownItem, _from: CardId, _to: CardId, _offered: readonly Condition[]): readonly Condition[] => []

export const withTicks = (map: ShownItem, _from: CardId, _to: CardId, _ticks: readonly Condition[], _offered: readonly Condition[]): ShownItem => map

export const whenWords = (_ticks: readonly Condition[], _offered: readonly Condition[]): string => ""

export const pairMoved = (map: ShownItem, _from: CardId, _to: CardId, _step: -1 | 1): ShownItem => map
