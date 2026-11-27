import { decodeWith, flag, isRecord, list, nullable, refined, struct, whole, words, type Decoded, type Decoder } from "./decode"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId } from "./ids"

export type RouteOf<C> = { readonly program: ProgramName; readonly credential: C; readonly model: ModelId | null; readonly effort: Effort | null }

export type Place = { readonly x: number; readonly y: number }

export type Card<C> = { readonly id: CardId; readonly route: RouteOf<C>; readonly at: Place }

export const CONDITIONS = ["spent", "spend-limit", "rate-limited", "overloaded", "server-error", "signed-out", "content-refused", "any-refusal", "warned"] as const

export type FallbackCondition = (typeof CONDITIONS)[number]

export const BACKS = ["whenFree", "nextMessage", "stays"] as const

export type Back = (typeof BACKS)[number]

export type Line = { readonly from: CardId; readonly on: FallbackCondition; readonly to: CardId; readonly back: Back }

export type FallbackMap<C> = {
  readonly name: LadderName
  readonly serves: readonly RoleId[]
  readonly start: CardId | null
  readonly cards: readonly Card<C>[]
  readonly lines: readonly Line[]
}

export type KeptRefusal<C> = { readonly program: ProgramName; readonly credential: C | null; readonly model: ModelId | null; readonly effort: Effort | null; readonly back: "nextMessage" | "stay" }

export type KeptLadder<C> = {
  readonly name: LadderName
  readonly rungs: readonly RouteOf<C>[]
  readonly onWarning: "stay" | "handOff"
  readonly returnOnReset: boolean
  readonly onRefusal: KeptRefusal<C> | null
  readonly serves: readonly RoleId[]
}

export const CARD_STEP_X = 192
export const CARD_STEP_Y = 128

const rungId = (at: number): CardId => CardId.spelled(`rung-${at + 1}`)

const refusalId = (at: number): CardId => CardId.spelled(`refusal-${at + 1}`)

const placed = (column: number, row: number): Place => ({ x: column * CARD_STEP_X, y: row * CARD_STEP_Y })

export const mapOfLadder = <C>(ladder: KeptLadder<C>, same: (a: RouteOf<C>, b: RouteOf<C>) => boolean): FallbackMap<C> => {
  const rungs: readonly Card<C>[] = ladder.rungs.map((route, at) => ({ id: rungId(at), route, at: placed(0, at) }))
  const back: Back = ladder.returnOnReset ? "whenFree" : "stays"
  const chain: readonly Line[] = rungs.slice(1).map((to, at) => ({ from: rungs[at]!.id, on: "any-refusal", to: to.id, back }))
  const warnings: readonly Line[] =
    ladder.onWarning === "handOff" && rungs.length > 1 ? rungs.map((from, at) => ({ from: from.id, on: "warned", to: rungs[(at + 1) % rungs.length]!.id, back })) : []
  const refusal = ladder.onRefusal
  const refusals: Card<C>[] = []
  const refused: Line[] = []
  const handBack: Line[] = []
  if (refusal !== null) {
    const refusedBack: Back = refusal.back === "nextMessage" ? "nextMessage" : "stays"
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

const lineWords = (line: Line): string => `the line from ${line.from} on ${line.on} to ${line.to}`

export const mapRefusal = <C>(map: FallbackMap<C>): string | null => {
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

const routeCodec = <C>(credential: Decoder<C>): Decoder<RouteOf<C>> => struct<RouteOf<C>>({ program: ProgramName, credential, model: nullable(ModelId), effort: nullable(Effort) })

export const fallbackMapCodec = <C>(credential: Decoder<C>): Decoder<FallbackMap<C>> => {
  const route = routeCodec(credential)
  const card = struct<Card<C>>({ id: CardId, route, at: struct<Place>({ x: whole, y: whole }) })
  const line = struct<Line>({ from: CardId, on: words(CONDITIONS), to: CardId, back: words(BACKS) })
  return refined(struct<FallbackMap<C>>({ name: LadderName, serves: list(RoleId), start: nullable(CardId), cards: list(card), lines: list(line) }), mapRefusal)
}

export const KEPT_WARNINGS = ["stay", "handOff"] as const

export const KEPT_REFUSAL_BACKS = ["nextMessage", "stay"] as const

export const keptLadderCodec = <C>(credential: Decoder<C>): Decoder<KeptLadder<C>> => {
  const refusal = struct<KeptRefusal<C>>({ program: ProgramName, credential: nullable(credential), model: nullable(ModelId), effort: nullable(Effort), back: words(KEPT_REFUSAL_BACKS) })
  return struct<KeptLadder<C>>({ name: LadderName, rungs: list(routeCodec(credential)), onWarning: words(KEPT_WARNINGS), returnOnReset: flag, onRefusal: nullable(refusal), serves: list(RoleId) })
}

export const isKeptLadder = (item: unknown): boolean => isRecord(item) && "rungs" in item

export const keptMapOf =
  <C>(credential: Decoder<C>, same: (a: RouteOf<C>, b: RouteOf<C>) => boolean) =>
  (item: unknown): Decoded<FallbackMap<C>> => {
    if (!isKeptLadder(item)) return decodeWith(fallbackMapCodec(credential), item)
    const read = decodeWith(keptLadderCodec(credential), item)
    return read.kind === "refused" ? read : { kind: "decoded", value: mapOfLadder(read.value, same) }
  }

export const chainOf = <C>(name: LadderName, routes: readonly RouteOf<C>[], serves: readonly RoleId[]): FallbackMap<C> =>
  mapOfLadder({ name, rungs: routes, onWarning: "stay", returnOnReset: true, onRefusal: null, serves }, () => false)
