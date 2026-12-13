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
  refusalTakes,
  samePicked,
  sameLine,
  type AccountCard,
  type AccountCondition,
  type AccountLine,
  type AccountsMap,
  type FallbackItem,
  type Json,
  type LineOn,
  type ProgramName,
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

export const CARD_WIDTH = 160
export const CARD_HEIGHT = 52

export type ReadKept = ReturnType<typeof readKeptAs>

export const readKeptAs = (shown: (program: ProgramName) => string) => keptFallbacksOf(pickedCredential, samePicked, shown)

const FREE_AGAIN = "Free again"

export const restoreOf = (chain: ShownItem, id: CardId): readonly string[] => (chain.kind === "accounts" && chain.cards.length > 1 && chain.cards.some((one) => one.id === id && one.restore) ? [FREE_AGAIN] : [])

export const restoreSentence = (words: readonly string[]): string => (words.length === 1 && words[0] === FREE_AGAIN ? "Back here once free again" : `Back here on ${words.join(" or ")}`)

const isLimit = (on: Condition): boolean => (LIMIT_KINDS as readonly string[]).includes(on)

const reportedBy = (kind: string | null): readonly string[] => (kind === null ? LIMIT_KINDS : limitsReportedBy(kind))

export const accountConditions = (kind: string | null): readonly AccountCondition[] => ACCOUNT_CONDITIONS.filter((on) => on !== "any-refusal" && (!isLimit(on) || reportedBy(kind).includes(on)))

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

const freeSpot = (cards: readonly Placed[]): Place => (cards.length === 0 ? { x: 0, y: 0 } : { x: Math.max(...cards.map((one) => one.at.x)) + CARD_STEP_X, y: Math.min(...cards.map((one) => one.at.y)) })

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

const targetsOn = (map: ShownItem, from: CardId, on: Condition): readonly CardId[] => {
  const takes = (line: ShownLine): boolean => {
    if (map.kind === "models" || on === "warned" || on === "security-blocker" || line.on === "security-blocker") return line.on === on
    return refusalTakes(map.lines, [on])({ ...line, on: line.on })
  }
  const all = map.lines.filter((line) => line.from === from && takes(line)).map((line) => line.to)
  return all.filter((to, at) => all.indexOf(to) === at)
}

const keptOn = (map: ShownItem, from: CardId, to: CardId): readonly Condition[] => map.lines.filter((line) => inPair(line, from, to)).map((line) => line.on)

export const ticksOf = (map: ShownItem, from: CardId, to: CardId, offered: readonly Condition[]): readonly Condition[] => {
  const kept = keptOn(map, from, to)
  const caught = kept.includes("any-refusal") ? wholeOf(offered).filter((on) => targetsOn(map, from, on).includes(to)) : []
  return offered.filter((on) => kept.includes(on) || caught.includes(on))
}

const refuses = (on: Condition): boolean => on !== "warned"

const keptOf = (ticks: readonly Condition[], offered: readonly Condition[], alone: boolean): readonly Condition[] => {
  const whole = wholeOf(offered)
  const full = alone && whole.length > 0 && whole.every((on) => ticks.includes(on))
  const inOrder = offered.filter((on) => ticks.includes(on))
  return full ? ["any-refusal", ...inOrder.filter((on) => !whole.includes(on))] : inOrder
}

export const withTicks = (map: ShownItem, from: CardId, to: CardId, ticks: readonly Condition[], offered: readonly Condition[]): ShownItem => {
  const beside = targetsOf(map, from).filter((other) => other !== to && keptOn(map, from, other).some(refuses))
  const unoffered = keptOn(map, from, to).filter((on) => on !== "any-refusal" && !offered.includes(on))
  const pairLines = (other: CardId, ons: readonly Condition[]): readonly ShownLine[] => ons.map((on) => ({ from, on, to: other }))
  const linesFor = (other: CardId): readonly ShownLine[] => {
    if (other === to) return pairLines(to, [...keptOf(ticks, offered, beside.length === 0), ...unoffered])
    return keptOn(map, from, other).includes("any-refusal") ? pairLines(other, ticksOf(map, from, other, offered)) : map.lines.filter((line) => inPair(line, from, other))
  }
  const placed = new Set<CardId>()
  const rewritten = map.lines.flatMap((line) => {
    if (line.from !== from) return [line]
    if (placed.has(line.to)) return []
    placed.add(line.to)
    return linesFor(line.to)
  })
  return withLines(map, placed.has(to) ? rewritten : [...rewritten, ...linesFor(to)])
}

export const removePair = (map: ShownItem, from: CardId, to: CardId): ShownItem => withLines(map, map.lines.filter((line) => !inPair(line, from, to)))

const TICK_WORDS: Readonly<Record<Condition, string>> = {
  "five-hour": "5h limit",
  weekly: "weekly limit",
  budget: "budget",
  usage: "any other limit",
  "rate-limited": "too many requests",
  overloaded: "overloaded",
  "server-error": "server error",
  "signed-out": "signed out",
  warned: "nearly at a limit",
  "any-refusal": "any limit or error",
  "security-blocker": "security blocker",
}

const ANY_LIMIT = "any limit reached"

const ANY = "any limit or error"

const casesWords = (cases: readonly Condition[], offered: readonly Condition[]): string => {
  const whole = wholeOf(offered)
  const refused = whole.filter((on) => cases.includes(on))
  const missing = whole.filter((on) => !cases.includes(on))
  if (cases.includes("security-blocker")) return TICK_WORDS["security-blocker"]
  const nearly = cases.includes("warned") ? [TICK_WORDS.warned] : []
  const limits = whole.filter(isLimit)
  const allLimits = limits.length > 0 && limits.every((on) => refused.includes(on))
  const said = (): readonly string[] => {
    if (refused.length > 0 && missing.length === 0) return [ANY]
    if (missing.length === 1 && refused.length > 1) return [`${ANY} but ${TICK_WORDS[missing[0]!]}`]
    if (allLimits) return [ANY_LIMIT, ...refused.filter((on) => !limits.includes(on)).map((on) => TICK_WORDS[on])]
    return refused.map((on) => TICK_WORDS[on])
  }
  return [...said(), ...nearly].join(" or ")
}

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

export const whenWords = (cases: readonly Condition[], offered: readonly Condition[]): string => capital(casesWords(cases, offered))

const ORDINALS = ["first", "second", "third", "fourth", "fifth"]

const ordinal = (rank: number): string => ORDINALS[rank] ?? `number ${rank + 1}`

const NEVER = "Never taken: the card's other lines take every case first"

export const pairWords = (map: ShownItem, from: CardId, to: CardId, offered: readonly Condition[]): string => {
  const ranked = offered.flatMap((on) => {
    const rank = targetsOn(map, from, on).indexOf(to)
    return rank < 0 ? [] : [{ on, rank }]
  })
  const ranks = ranked.map((one) => one.rank).filter((rank, at, all) => all.indexOf(rank) === at)
  const parts = ranks.map((rank) => {
    const words = casesWords(ranked.filter((one) => one.rank === rank).map((one) => one.on), offered)
    return rank === 0 ? words : `${words}, tried ${ordinal(rank)}`
  })
  return parts.length === 0 ? NEVER : capital(parts.join("; "))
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

const rowsOf = (map: ShownItem, levels: readonly (readonly CardId[])[]): ReadonlyMap<CardId, number> => {
  const rows = new Map<CardId, number>()
  levels.forEach((level, column) => {
    const taken = new Set<number>()
    level.forEach((id, at) => {
      const parent = column === 0 ? undefined : levels[column - 1]!.find((from) => map.lines.some((line) => line.from === from && line.to === id))
      let row = parent === undefined ? (column === 0 ? at : 0) : rows.get(parent)!
      while (taken.has(row)) row += 1
      taken.add(row)
      rows.set(id, row)
    })
  })
  return rows
}

export const tidy = (map: ShownItem): ShownItem => {
  const reached = levelsOf(map)
  const rows = rowsOf(map, reached)
  const columns = new Map(reached.flatMap((level, column) => level.map((id) => [id, column] as const)))
  const below = rows.size === 0 ? 0 : Math.max(...rows.values()) + 1
  const left = map.cards.map((one) => one.id).filter((id) => !rows.has(id))
  const places = new Map<CardId, Place>([
    ...[...rows.entries()].map(([id, row]) => [id, { x: columns.get(id)! * CARD_STEP_X, y: row * CARD_STEP_Y }] as const),
    ...left.map((id, column) => [id, { x: column * CARD_STEP_X, y: below * CARD_STEP_Y }] as const),
  ])
  return withCards(map, (one) => places.get(one.id)!)
}

export const keptPlace = (shown: Place): Place => ({ x: Math.max(0, Math.round(shown.x / SNAP) * SNAP), y: Math.max(0, Math.round(shown.y / SNAP) * SNAP) })

