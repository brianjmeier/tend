import { decodeWith, flag, isRecord, list, nullable, refined, struct, whole, words, type Decoded, type Decoder } from "./decode"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId } from "./ids"

export type RouteOf<C> = { readonly program: ProgramName; readonly credential: C; readonly model: ModelId | null; readonly effort: Effort | null }

export type Place = { readonly x: number; readonly y: number }

export type Card<C> = { readonly id: CardId; readonly route: RouteOf<C>; readonly at: Place }

export const FALLBACK_CONDITIONS = ["spent", "spend-limit", "rate-limited", "overloaded", "server-error", "signed-out", "content-refused", "any-refusal", "warned"] as const

export type FallbackCondition = (typeof FALLBACK_CONDITIONS)[number]

export const BACK_CONDITIONS = ["free-again", "next-message"] as const

export type BackCondition = (typeof BACK_CONDITIONS)[number]

export type MapCondition = FallbackCondition | BackCondition

export const CONDITIONS: readonly MapCondition[] = [...FALLBACK_CONDITIONS, ...BACK_CONDITIONS]

export const isBack = (on: MapCondition): on is BackCondition => (BACK_CONDITIONS as readonly MapCondition[]).includes(on)

export type Line = { readonly from: CardId; readonly on: MapCondition; readonly to: CardId }

export type FallbackMap<C> = {
  readonly name: LadderName
  readonly serves: readonly RoleId[]
  readonly start: CardId | null
  readonly cards: readonly Card<C>[]
  readonly lines: readonly Line[]
}

export const KEPT_BACKS = ["whenFree", "nextMessage", "stays"] as const

export type KeptBack = (typeof KEPT_BACKS)[number]

export type KeptBackLine = { readonly from: CardId; readonly on: FallbackCondition; readonly to: CardId; readonly back: KeptBack }

export type KeptBackMap<C> = Omit<FallbackMap<C>, "lines"> & { readonly lines: readonly KeptBackLine[] }

export type KeptRefusal<C> = { readonly program: ProgramName; readonly credential: C | null; readonly model: ModelId | null; readonly effort: Effort | null; readonly back: "nextMessage" | "stay" }

export type KeptLadder<C> = {
  readonly name: LadderName
  readonly rungs: readonly RouteOf<C>[]
  readonly onWarning: "stay" | "handOff"
  readonly returnOnReset: boolean
  readonly onRefusal: KeptRefusal<C> | null
  readonly serves: readonly RoleId[]
}

export type SameRoute<C> = (a: RouteOf<C>, b: RouteOf<C>) => boolean

export const CARD_STEP_X = 184
export const CARD_STEP_Y = 160

const accountOnly = <C>(route: RouteOf<C>): RouteOf<C> => ({ ...route, model: null, effort: null })

export const sameAccountBy =
  <C>(same: SameRoute<C>): SameRoute<C> =>
  (a, b) =>
    same(accountOnly(a), accountOnly(b))

type Joined = { readonly from: CardId; readonly on: MapCondition; readonly to: CardId }

type Joins = { readonly start: CardId | null; readonly lines: readonly Joined[] }

export const reachedFrom = <L extends { readonly from: CardId; readonly to: CardId }>(lines: readonly L[], from: CardId, takes: (line: L) => boolean): readonly CardId[] => {
  const seen = new Set<CardId>([from])
  const found: CardId[] = []
  const visit = (at: CardId): void => {
    for (const line of lines) {
      if (line.from === at && takes(line) && !seen.has(line.to)) {
        seen.add(line.to)
        found.push(line.to)
        visit(line.to)
      }
    }
  }
  visit(from)
  return found
}

export const isFallback = (line: Joined): boolean => !isBack(line.on)

export const ranks = (line: Joined): boolean => line.on !== "content-refused" && isFallback(line)

const walkedFrom = (map: Joins, takes: (line: Joined) => boolean): readonly CardId[] => (map.start === null ? [] : [map.start, ...reachedFrom(map.lines, map.start, takes)])

const passedBy = (map: Joins, to: CardId, takes: (line: Joined) => boolean): readonly CardId[] => {
  const start = map.start
  if (start === null || start === to) return []
  const around = map.lines.filter((line) => line.from !== to && line.to !== to)
  const before = [start, ...reachedFrom(around, start, takes)]
  return walkedFrom(map, takes).filter((one) => before.includes(one) && reachedFrom(map.lines, one, takes).includes(to))
}

export const onTheWayTo = (map: Joins, to: CardId): readonly CardId[] => passedBy(map, to, isFallback)

const rungId = (at: number): CardId => CardId.spelled(`rung-${at + 1}`)

const refusalId = (at: number): CardId => CardId.spelled(`refusal-${at + 1}`)

const placed = (column: number, row: number): Place => ({ x: column * CARD_STEP_X, y: row * CARD_STEP_Y })

const keptBackMapOfLadder = <C>(ladder: KeptLadder<C>, same: SameRoute<C>): KeptBackMap<C> => {
  const rungs: readonly Card<C>[] = ladder.rungs.map((route, at) => ({ id: rungId(at), route, at: placed(0, at) }))
  const back: KeptBack = ladder.returnOnReset ? "whenFree" : "stays"
  const chain: readonly KeptBackLine[] = rungs.slice(1).map((to, at) => ({ from: rungs[at]!.id, on: "any-refusal", to: to.id, back }))
  const warnings: readonly KeptBackLine[] =
    ladder.onWarning === "handOff" && rungs.length > 1 ? rungs.map((from, at) => ({ from: from.id, on: "warned", to: rungs[(at + 1) % rungs.length]!.id, back })) : []
  const refusal = ladder.onRefusal
  const refusals: Card<C>[] = []
  const refused: KeptBackLine[] = []
  const handBack: KeptBackLine[] = []
  if (refusal !== null) {
    const refusedBack: KeptBack = refusal.back === "nextMessage" ? "nextMessage" : "stays"
    for (const rung of rungs) {
      const route: RouteOf<C> = { program: refusal.program, credential: refusal.credential ?? rung.route.credential, model: refusal.model, effort: refusal.effort }
      const known = rungs.find((one) => same(one.route, route)) ?? refusals.find((one) => same(one.route, route)) ?? null
      const target = known ?? { id: refusalId(refusals.length), route, at: { x: CARD_STEP_X, y: rung.at.y } }
      if (known === null) refusals.push(target)
      if (known === null && ladder.onWarning === "handOff") handBack.push({ from: target.id, on: "warned", to: rung.id, back: "whenFree" })
      refused.push({ from: rung.id, on: "content-refused", to: target.id, back: refusedBack })
    }
  }
  return {
    name: ladder.name,
    serves: ladder.serves,
    start: rungs[0]?.id ?? null,
    cards: [...rungs, ...refusals],
    lines: [...chain, ...warnings, ...refused, ...handBack],
  }
}

export const mapOfKeptBack = <C>(kept: KeptBackMap<C>, same: SameRoute<C>): FallbackMap<C> => {
  const sameAccount = sameAccountBy(same)
  const start = kept.start
  const ranked = walkedFrom(kept, ranks)
  const reached = walkedFrom(kept, isFallback)
  const routeOf = (id: CardId): RouteOf<C> => kept.cards.find((card) => card.id === id)!.route
  const refusedInto = (id: CardId): KeptBackLine | null => kept.lines.find((line) => line.on === "content-refused" && line.to === id && ranked.includes(line.from)) ?? null
  const linesOf = (card: Card<C>): readonly Line[] => {
    const id = card.id
    const out = kept.lines.filter((line) => line.from === id)
    const has = (on: MapCondition, to: CardId): boolean => out.some((line) => line.on === on && line.to === to)
    const below = start !== null && id !== start && reached.includes(id)
    const wraps: readonly Line[] = [
      ...(below && !has("any-refusal", start) ? [{ from: id, on: "any-refusal" as const, to: start }] : []),
      ...(below && out.some((line) => line.on === "warned") && !has("warned", start) ? [{ from: id, on: "warned" as const, to: start }] : []),
    ]
    const before = ranked[ranked.indexOf(id) - 1] ?? null
    const into = kept.lines.filter((line) => line.to === id && ranks(line))
    const arrived = into.find((line) => line.from === before) ?? into[0] ?? null
    const above = passedBy(kept, id, ranks)
    const cut = above.findIndex((one) => sameAccount(routeOf(one), card.route))
    const climbs = ranked.includes(id) && arrived !== null && arrived.back === "whenFree"
    const freeAgain: readonly Line[] = climbs ? (cut < 0 ? above : above.slice(0, cut)).map((to) => ({ from: id, on: "free-again", to })) : []
    const refusedBy = ranked.includes(id) ? null : refusedInto(id)
    const nextMessage: readonly Line[] = refusedBy !== null && refusedBy.back === "nextMessage" && start !== null ? [{ from: id, on: "next-message", to: start }] : []
    const again: readonly Line[] = refusedBy !== null && !out.some((line) => line.on === "content-refused") ? [{ from: id, on: "content-refused", to: id }] : []
    return [...wraps, ...out.map((line) => ({ from: line.from, on: line.on, to: line.to })), ...freeAgain, ...nextMessage, ...again]
  }
  return { name: kept.name, serves: kept.serves, start, cards: kept.cards, lines: kept.cards.flatMap(linesOf) }
}

export const mapOfLadder = <C>(ladder: KeptLadder<C>, same: SameRoute<C>): FallbackMap<C> => mapOfKeptBack(keptBackMapOfLadder(ladder, same), same)

const lineWords = (line: Joined): string => `the line from ${line.from} on ${line.on} to ${line.to}`

const shapeRefusal = (map: Joins & { readonly cards: readonly { readonly id: CardId }[] }): string | null => {
  const ids = map.cards.map((card) => card.id)
  const twice = ids.find((id, at) => ids.indexOf(id) !== at) ?? null
  if (twice !== null) return `two cards are named ${twice}: give each its own name`
  if (map.start === null && ids.length > 0) return "a map with cards starts on one of them"
  if (map.start !== null && !ids.includes(map.start)) return `it starts on ${map.start}, a card this map does not have`
  for (const line of map.lines) {
    const missing = [line.from, line.to].find((id) => !ids.includes(id)) ?? null
    if (missing !== null) return `the line from ${line.from} on ${line.on} goes to ${missing}, a card this map does not have`
  }
  const lines = map.lines.map(lineWords)
  const repeated = lines.find((words, at) => lines.indexOf(words) !== at) ?? null
  return repeated === null ? null : `${repeated} is there twice`
}

export const backLineRefusal = <C>(map: FallbackMap<C>, line: Line, same: SameRoute<C>): string | null => {
  if (!isBack(line.on)) return null
  if (line.from === line.to) return `the line back from ${line.from} goes to ${line.from} itself: a line back goes up to a card the Tendy came by`
  if (!onTheWayTo(map, line.from).includes(line.to)) return `the line back from ${line.from} goes to ${line.to}, which a Tendy does not pass on its way to ${line.from}: a line back goes up to a card the Tendy came by`
  const route = (id: CardId): RouteOf<C> | null => map.cards.find((card) => card.id === id)?.route ?? null
  const from = route(line.from)
  const to = route(line.to)
  if (line.on === "free-again" && from !== null && to !== null && sameAccountBy(same)(from, to))
    return `the line back from ${line.from} to ${line.to} waits for ${line.to}'s account to be free again, but ${line.from} is on that account already`
  return null
}

export const mapRefusal = <C>(map: FallbackMap<C>, same: SameRoute<C>): string | null => {
  const shape = shapeRefusal(map)
  if (shape !== null) return shape
  return map.lines.map((line) => backLineRefusal(map, line, same)).find((why) => why !== null) ?? null
}

const routeCodec = <C>(credential: Decoder<C>): Decoder<RouteOf<C>> => struct<RouteOf<C>>({ program: ProgramName, credential, model: nullable(ModelId), effort: nullable(Effort) })

const cardCodec = <C>(credential: Decoder<C>): Decoder<Card<C>> => struct<Card<C>>({ id: CardId, route: routeCodec(credential), at: struct<Place>({ x: whole, y: whole }) })

export const fallbackMapCodec = <C>(credential: Decoder<C>, same: SameRoute<C>): Decoder<FallbackMap<C>> => {
  const line = struct<Line>({ from: CardId, on: words(CONDITIONS), to: CardId })
  return refined(struct<FallbackMap<C>>({ name: LadderName, serves: list(RoleId), start: nullable(CardId), cards: list(cardCodec(credential)), lines: list(line) }), (map) => mapRefusal(map, same))
}

export const keptBackMapCodec = <C>(credential: Decoder<C>): Decoder<KeptBackMap<C>> => {
  const line = struct<KeptBackLine>({ from: CardId, on: words(FALLBACK_CONDITIONS), to: CardId, back: words(KEPT_BACKS) })
  return refined(struct<KeptBackMap<C>>({ name: LadderName, serves: list(RoleId), start: nullable(CardId), cards: list(cardCodec(credential)), lines: list(line) }), shapeRefusal)
}

export const KEPT_WARNINGS = ["stay", "handOff"] as const

export const KEPT_REFUSAL_BACKS = ["nextMessage", "stay"] as const

export const keptLadderCodec = <C>(credential: Decoder<C>): Decoder<KeptLadder<C>> => {
  const refusal = struct<KeptRefusal<C>>({ program: ProgramName, credential: nullable(credential), model: nullable(ModelId), effort: nullable(Effort), back: words(KEPT_REFUSAL_BACKS) })
  return struct<KeptLadder<C>>({ name: LadderName, rungs: list(routeCodec(credential)), onWarning: words(KEPT_WARNINGS), returnOnReset: flag, onRefusal: nullable(refusal), serves: list(RoleId) })
}

export const isKeptLadder = (item: unknown): boolean => isRecord(item) && "rungs" in item

export const isKeptWithBack = (item: unknown): boolean => isRecord(item) && Array.isArray(item["lines"]) && item["lines"].some((line) => isRecord(line) && "back" in line)

export const keptMapOf =
  <C>(credential: Decoder<C>, same: SameRoute<C>) =>
  (item: unknown): Decoded<FallbackMap<C>> => {
    if (isKeptLadder(item)) {
      const read = decodeWith(keptLadderCodec(credential), item)
      return read.kind === "refused" ? read : { kind: "decoded", value: mapOfLadder(read.value, same) }
    }
    if (isKeptWithBack(item)) {
      const read = decodeWith(keptBackMapCodec(credential), item)
      return read.kind === "refused" ? read : { kind: "decoded", value: mapOfKeptBack(read.value, same) }
    }
    return decodeWith(fallbackMapCodec(credential, same), item)
  }

export const chainOf = <C>(name: LadderName, routes: readonly RouteOf<C>[], serves: readonly RoleId[], same: SameRoute<C>): FallbackMap<C> =>
  mapOfLadder({ name, rungs: routes, onWarning: "stay", returnOnReset: true, onRefusal: null, serves }, same)
