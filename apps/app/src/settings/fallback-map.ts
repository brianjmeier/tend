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

export type ShownLine = LineOn<Condition>

export const CARD_WIDTH = 160
export const CARD_HEIGHT = 104
export const LANE = 48

export const readKept = keptFallbacksOf(pickedCredential, samePicked)

export const itemOf = (map: ShownItem): Json => map as unknown as Json

export const CONDITION_WORDS: Readonly<Record<Condition, string>> = {
  "five-hour": "5h limit reached",
  weekly: "Weekly limit reached",
  budget: "Budget reached",
  usage: "Usage limit reached",
  "rate-limited": "Too many requests (429)",
  overloaded: "Overloaded (529)",
  "server-error": "Server error",
  "signed-out": "Signed out",
  warned: "Nearly at a limit",
  "any-refusal": "Any refusal",
  "security-blocker": "Security blocker",
}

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

export const restoredWords = (map: ShownAccounts, id: CardId): readonly string[] => {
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

export const sameTarget = (a: ModelTarget, b: ModelTarget): boolean => a.kind === b.kind && (a.kind === "default" || (b.kind === "model" && a.model === b.model))

type Placed = { readonly id: CardId; readonly at: Place }

const placedOf = (map: ShownItem): readonly Placed[] => map.cards

const linesIn = (map: ShownItem): readonly ShownLine[] => map.lines

export const cardAt = (map: ShownItem, id: CardId): Placed | null => placedOf(map).find((one) => one.id === id) ?? null

const withCards = <M extends ShownItem>(map: M, cards: readonly Placed[]): M => ({ ...map, cards }) as M

const withLines = <M extends ShownItem>(map: M, lines: readonly ShownLine[]): M => ({ ...map, lines }) as M

const touched = (map: ShownItem, id: CardId): boolean => linesIn(map).some((line) => line.from === id || line.to === id)

const tops = (map: ShownItem): readonly CardId[] => {
  const ids = placedOf(map).map((one) => one.id)
  const start = map.start !== null && ids.includes(map.start) ? [map.start] : []
  const roots = ids.filter((id) => id !== map.start && touched(map, id) && !linesIn(map).some((line) => line.to === id))
  return [...start, ...roots]
}

const levelsOf = (map: ShownItem): readonly (readonly CardId[])[] => {
  const first = tops(map)
  if (first.length === 0) return []
  const seen = new Set<CardId>(first)
  const levels: CardId[][] = [[...first]]
  let level: readonly CardId[] = first
  while (level.length > 0) {
    const next = level.flatMap((from) => linesIn(map).filter((line) => line.from === from).map((line) => line.to))
    const fresh = next.filter((to, at) => !seen.has(to) && next.indexOf(to) === at && cardAt(map, to) !== null)
    for (const one of fresh) seen.add(one)
    if (fresh.length > 0) levels.push(fresh)
    level = fresh
  }
  return levels
}

export const idsInOrder = (map: ShownItem): readonly CardId[] => {
  const reached = levelsOf(map).flat()
  return [...reached, ...placedOf(map).map((one) => one.id).filter((id) => !reached.includes(id))]
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"]

export const rankOf = (map: ShownItem, at: number): string | null => {
  const line = linesIn(map)[at]!
  const same = linesIn(map).flatMap((one, index) => (one.from === line.from && one.on === line.on ? [index] : []))
  return same.length < 2 ? null : (ORDINALS[same.indexOf(at)] ?? `number ${same.indexOf(at) + 1}`)
}

export const lineAt = (map: ShownItem, at: number): ShownLine => linesIn(map)[at]!

export const linesFrom = (map: ShownItem, from: CardId): readonly number[] => linesIn(map).flatMap((line, at) => (line.from === from ? [at] : []))

export const freeSpot = (map: ShownItem): Place => ({ x: CARD_STEP_X, y: placedOf(map).length === 0 ? 0 : Math.max(...placedOf(map).map((one) => one.at.y)) + CARD_STEP_Y })

const freshId = (map: ShownItem, prefix: string): CardId => {
  for (let n = 1; ; n += 1) {
    const id = CardId.spelled(`${prefix}-${n}`)
    if (cardAt(map, id) === null) return id
  }
}

export const addAccount = (map: ShownAccounts, program: ShownAccount["program"], credential: PickedCredential, serves: readonly ModelTarget[]): ShownAccounts => {
  const id = freshId(map, "account")
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, program, credential, serves, restore: true, at: freeSpot(map) }] }
}

export const addModel = (map: ShownModels, target: ModelTarget, effort: ShownModel["effort"]): ShownModels => {
  const id = freshId(map, "model")
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, target, effort, at: freeSpot(map) }] }
}

export const changeAccount = (map: ShownAccounts, id: CardId, change: Partial<Omit<ShownAccount, "id" | "at">>): ShownAccounts => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...one, ...change } : one)) })

export const changeModel = (map: ShownModels, id: CardId, change: Pick<ShownModel, "target" | "effort">): ShownModels => ({ ...map, cards: map.cards.map((one) => (one.id === id ? { ...one, ...change } : one)) })

export const placeCard = <M extends ShownItem>(map: M, id: CardId, at: Place): M => withCards(map, placedOf(map).map((one) => (one.id === id ? { ...one, at } : one)))

export const removeCard = <M extends ShownItem>(map: M, id: CardId, nextStart: CardId | null): M =>
  withLines(
    withCards({ ...map, start: map.start === id ? nextStart : map.start }, placedOf(map).filter((one) => one.id !== id)),
    linesIn(map).filter((line) => line.from !== id && line.to !== id),
  )

export const addLine = <M extends ShownItem>(map: M, line: ShownLine): M => withLines(map, [...linesIn(map), line])

export const withLine = <M extends ShownItem>(map: M, at: number, line: ShownLine): M => withLines(map, linesIn(map).map((one, index) => (index === at ? line : one)))

export const removeLine = <M extends ShownItem>(map: M, at: number): M => withLines(map, linesIn(map).filter((_, index) => index !== at))

export const retimed = <M extends ShownItem>(map: M, at: number, step: -1 | 1): M => {
  const line = lineAt(map, at)
  const same = linesIn(map).flatMap((one, index) => (one.from === line.from && one.on === line.on ? [index] : []))
  const other = same[same.indexOf(at) + step]
  if (other === undefined) return map
  const swapped: Readonly<Record<number, ShownLine>> = { [at]: linesIn(map)[other]!, [other]: line }
  return withLines(map, linesIn(map).map((one, index) => swapped[index] ?? one))
}

const hasLine = (map: ShownItem, line: ShownLine): boolean => linesIn(map).some((one) => one.from === line.from && one.on === line.on && one.to === line.to)

export const offeredTargets = (map: ShownItem, from: CardId, on: Condition): readonly CardId[] => idsInOrder(map).filter((to) => to !== from && !hasLine(map, { from, on, to }))

export const conditionsBetween = (map: ShownItem, at: number, offered: readonly Condition[]): readonly Condition[] => {
  const line = lineAt(map, at)
  return offered.filter((on) => on === line.on || !hasLine(map, { ...line, on }))
}

const SNAP = 8

const down = (value: number): number => Math.floor(value / SNAP) * SNAP

const rowAcross = (row: readonly CardId[], gutterOf: (id: CardId) => number): readonly number[] =>
  row.reduce<number[]>((xs, id, at) => [...xs, at === 0 ? 0 : xs[at - 1]! + CARD_WIDTH + LANE + gutterOf(id)], [])

export const tidy = <M extends ShownItem>(map: M, gutterOf: (id: CardId) => number): M => {
  const reached = levelsOf(map)
  const left = idsInOrder(map).filter((id) => !reached.flat().includes(id))
  const rows = [...reached, ...(left.length === 0 ? [] : [left])]
  const across = rows.map((row) => rowAcross(row, gutterOf))
  const spans = across.map((xs) => xs.at(-1)! + CARD_WIDTH)
  const widest = Math.max(0, ...spans)
  const places = new Map(rows.flatMap((row, at) => row.map((id, column) => [id, { x: down((widest - spans[at]!) / 2) + across[at]![column]!, y: at * CARD_STEP_Y }] as const)))
  const shift = Math.ceil(Math.max(0, ...[...places.entries()].map(([id, at]) => gutterOf(id) - at.x)) / SNAP) * SNAP
  return withCards(map, placedOf(map).map((one) => ({ ...one, at: { x: places.get(one.id)!.x + shift, y: places.get(one.id)!.y } })))
}

export const keptPlace = (shown: Place): Place => ({ x: Math.max(0, Math.round(shown.x / SNAP) * SNAP), y: Math.max(0, Math.round(shown.y / SNAP) * SNAP) })
