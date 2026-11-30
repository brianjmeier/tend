import {
  ACCOUNT_CONDITIONS,
  CARD_STEP_X,
  CARD_STEP_Y,
  CardId,
  keptFallbacksOf,
  machineStartOf,
  LIMIT_KINDS,
  limitsReportedBy,
  pickedCredential,
  samePicked,
  sameLine,
  type AccountCard,
  type AccountCondition,
  type AccountLine,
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

const FREE_AGAIN = "Free again"

export const restoreOf = (map: ShownItem, id: CardId): readonly string[] => (map.kind === "accounts" && map.cards.some((one) => one.id === id && one.restore) ? [FREE_AGAIN] : [])

export const restoreSentence = (words: readonly string[]): string => (words.length === 1 && words[0] === FREE_AGAIN ? "Back here once free again" : `Back here on ${words.join(" or ")}`)

const isLimit = (on: AccountCondition): boolean => (LIMIT_KINDS as readonly string[]).includes(on)

export const accountConditions = (kind: string | null): readonly AccountCondition[] => ACCOUNT_CONDITIONS.filter((on) => on !== "any-refusal" && (!isLimit(on) || (limitsReportedBy(kind ?? "") as readonly string[]).includes(on)))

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

const freeSpot = (cards: readonly Placed[]): Place => ({ x: CARD_STEP_X, y: cards.length === 0 ? 0 : Math.max(...cards.map((one) => one.at.y)) + CARD_STEP_Y })

const freshId = (map: ShownItem, prefix: string): CardId => {
  for (let n = 1; ; n += 1) {
    const id = CardId.spelled(`${prefix}-${n}`)
    if (cardAt(map, id) === null) return id
  }
}

export type There = (card: ShownAccount) => boolean

export const chainOn = (map: ShownAccounts, there: There): ShownAccounts => {
  const cards = map.cards.filter(there)
  const on = (id: CardId): boolean => cards.some((one) => one.id === id)
  return { ...map, start: machineStartOf(map, there), cards, lines: map.lines.filter((line) => on(line.from) && on(line.to)) }
}

const lastOf = (chain: ShownAccounts): CardId | null => {
  const ends = chain.cards.filter((card) => !chain.lines.some((line) => line.from === card.id))
  return (ends.at(-1) ?? chain.cards.at(-1))?.id ?? null
}

export const addAccount = (map: ShownAccounts, program: ShownAccount["program"], credential: PickedCredential, serves: readonly ModelTarget[], there: There): ShownAccounts => {
  const id = freshId(map, "account")
  const chain = chainOn(map, there)
  const last = lastOf(chain)
  const joined: readonly AccountLine[] = last === null ? [] : [{ from: last, on: "any-refusal", to: id }]
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, program, credential, serves, restore: true, at: freeSpot(chain.cards) }], lines: [...map.lines, ...joined] }
}

export const startHere = (map: ShownAccounts, id: CardId, there: There): ShownAccounts => {
  const startThere = map.cards.some((one) => one.id === map.start && there(one))
  return { ...map, start: map.start === null || startThere ? id : map.start, cards: [...map.cards.filter((one) => one.id === id), ...map.cards.filter((one) => one.id !== id)] }
}

export type MachineOf = (card: { readonly program: ShownAccount["program"] }) => string | null

export const withinMachines = (map: ShownItem, machineOf: MachineOf): ShownItem => {
  if (map.kind === "models") return map
  const machine = (id: CardId): string | null => {
    const card = map.cards.find((one) => one.id === id)
    return card === undefined ? null : machineOf(card)
  }
  const apart = (line: ShownLine): boolean => {
    const from = machine(line.from)
    const to = machine(line.to)
    return from !== null && to !== null && from !== to
  }
  return { ...map, lines: map.lines.filter((line) => !apart(line)) }
}

export const addModel = (map: ShownModels, target: ModelTarget, effort: ShownModel["effort"]): ShownModels => {
  const id = freshId(map, "model")
  return { ...map, start: map.start ?? id, cards: [...map.cards, { id, target, effort, at: freeSpot(map.cards) }] }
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

export const targetsOf = (map: ShownItem, from: CardId): readonly CardId[] => {
  const all = map.lines.filter((line) => line.from === from).map((line) => line.to)
  return all.filter((to, at) => all.indexOf(to) === at)
}

export type Pair = { readonly from: CardId; readonly to: CardId }

export const pairsOf = (map: ShownItem): readonly Pair[] => {
  const all = map.lines.map((line) => ({ from: line.from, to: line.to }))
  return all.filter((pair, at) => all.findIndex((one) => one.from === pair.from && one.to === pair.to) === at)
}

const inPair = (line: ShownLine, from: CardId, to: CardId): boolean => line.from === from && line.to === to

export const wholeOf = (offered: readonly Condition[]): readonly Condition[] => offered.filter((on) => on !== "warned")

export const ticksOf = (map: ShownItem, from: CardId, to: CardId, offered: readonly Condition[]): readonly Condition[] => {
  const kept = map.lines.filter((line) => inPair(line, from, to)).map((line) => line.on)
  const ticked = kept.includes("any-refusal") ? [...kept, ...wholeOf(offered)] : kept
  return offered.filter((on) => ticked.includes(on))
}

const keptOf = (ticks: readonly Condition[], offered: readonly Condition[]): readonly Condition[] => {
  const whole = wholeOf(offered)
  const full = whole.length > 0 && whole.every((on) => ticks.includes(on))
  const inOrder = offered.filter((on) => ticks.includes(on))
  return full ? ["any-refusal", ...inOrder.filter((on) => !whole.includes(on))] : inOrder
}

export const withTicks = (map: ShownItem, from: CardId, to: CardId, ticks: readonly Condition[], offered: readonly Condition[]): ShownItem => {
  const fresh = keptOf(ticks, offered).map((on) => ({ from, on, to }))
  const first = map.lines.findIndex((line) => inPair(line, from, to))
  const at = first < 0 ? map.lines.length : first
  const others = map.lines.filter((line) => !inPair(line, from, to))
  const before = map.lines.slice(0, at).filter((line) => !inPair(line, from, to)).length
  return withLines(map, [...others.slice(0, before), ...fresh, ...others.slice(before)])
}

export const removePair = (map: ShownItem, from: CardId, to: CardId): ShownItem => withLines(map, map.lines.filter((line) => !inPair(line, from, to)))

const TICK_WORDS: Readonly<Record<Condition, string>> = {
  "five-hour": "5h limit",
  weekly: "weekly limit",
  budget: "budget",
  usage: "usage limit",
  "rate-limited": "too many requests",
  overloaded: "overloaded",
  "server-error": "server error",
  "signed-out": "signed out",
  warned: "nearly at a limit",
  "any-refusal": "any limit or error",
  "security-blocker": "security blocker",
}

const ANY_LIMIT = "any limit reached"

export const whenWords = (ticks: readonly Condition[], offered: readonly Condition[]): string => {
  const kept = keptOf(ticks, offered)
  const limits = wholeOf(offered).filter((on) => isLimit(on as AccountCondition))
  const allLimits = limits.length > 0 && limits.every((on) => kept.includes(on))
  const said = allLimits ? [ANY_LIMIT, ...kept.filter((on) => !limits.includes(on)).map((on) => TICK_WORDS[on])] : kept.map((on) => TICK_WORDS[on])
  const words = said.join(" or ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

export const pairMoved = (map: ShownItem, from: CardId, to: CardId, step: -1 | 1): ShownItem => {
  const targets = targetsOf(map, from)
  const at = targets.indexOf(to)
  const other = targets[at + step]
  if (other === undefined) return map
  const swapped = (one: CardId): CardId => {
    if (one === to) return other
    if (one === other) return to
    return one
  }
  const order = targets.map(swapped)
  const leaving = map.lines.filter((line) => line.from === from).sort((a, b) => order.indexOf(a.to) - order.indexOf(b.to))
  const slots = map.lines.flatMap((line, index) => (line.from === from ? [index] : []))
  return withLines(
    map,
    map.lines.map((line, index) => (line.from === from ? leaving[slots.indexOf(index)]! : line)),
  )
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


export const pairWords = (_map: ShownItem, _from: CardId, _to: CardId, _offered: readonly Condition[]): string => ""
