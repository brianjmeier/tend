import { CardId, LadderName, mapOfLadder, REST, type At, type Card as KeptCard, type FallbackMap as KeptMap, type Line, type ModelId, type ProgramName, type RoleId } from "../../../../packages/protocol/src/index"
import { sameRoute, type Credential, type Effort, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { accountOf, freeAt, isFree, sameAccount, type Account, type Ledger } from "./ledger"

export { CardId, LadderName, REST }

export type CredentialKind = Credential["kind"]

export type FencedProgram = { readonly program: ProgramName; readonly kinds: readonly CredentialKind[] }

export type Fence = {
  readonly programs: readonly ProgramName[] | null
  readonly kinds: readonly FencedProgram[]
  readonly denyProviders: readonly string[]
}

export const ANYTHING: Fence = { programs: null, kinds: [], denyProviders: [] }

export type OnWarning = "stay" | "handOff"

export const ON_WARNING: readonly OnWarning[] = ["stay", "handOff"]

export type BackAfterRefusal = "nextMessage" | "stay"

export const BACK_AFTER_REFUSAL: readonly BackAfterRefusal[] = ["nextMessage", "stay"]

export type OnRefusal = {
  readonly program: ProgramName
  readonly credential: Credential | null
  readonly model: ModelId | null
  readonly effort: Effort | null
  readonly back: BackAfterRefusal
}

export type Ladder = {
  readonly name: LadderName
  readonly rungs: readonly Route[]
  readonly onWarning: OnWarning
  readonly returnOnReset: boolean
  readonly onRefusal: OnRefusal | null
  readonly serves: readonly RoleId[]
}

const KIND_WORDS: Readonly<Record<CredentialKind, string>> = { home: "an account home", tag: "a key tag", own: "its own sign-in" }

export const providerOf = (model: ModelId): string | null => {
  const slash = model.indexOf("/")
  return slash < 0 ? null : model.slice(0, slash)
}

export const fenceRefuses = (fence: Fence, route: Route): string | null => {
  if (fence.programs !== null && !fence.programs.includes(route.program)) return `the program ${route.program} is outside its fence`
  const kinds = fence.kinds.find((fenced) => fenced.program === route.program)?.kinds ?? null
  if (kinds !== null && !kinds.includes(route.credential.kind)) return `${route.program} on ${KIND_WORDS[route.credential.kind]} is outside its fence`
  const provider = route.model === null ? null : providerOf(route.model)
  if (provider !== null && fence.denyProviders.includes(provider)) return `the provider ${provider} is outside its fence`
  return null
}

export const refusalRoute = (onRefusal: OnRefusal, current: Route): Route | null => {
  if (onRefusal.credential === null && onRefusal.program !== current.program) return null
  return { program: onRefusal.program, credential: onRefusal.credential ?? current.credential, model: onRefusal.model, effort: onRefusal.effort }
}

export type FallbackMap = KeptMap<Credential>

export type Card = KeptCard<Credential>

export const mapOf = (ladder: Ladder): FallbackMap => mapOfLadder(ladder, sameRoute)

export const crossingOf = (map: FallbackMap, fence: Fence): string | null => {
  for (const card of map.cards) {
    const why = fenceRefuses(fence, card.route)
    if (why !== null) return `the card ${card.id} (${card.route.program}): ${why}`
  }
  return null
}

export const malformed = (ladder: Ladder): string | null => {
  const onRefusal = ladder.onRefusal
  if (onRefusal === null || onRefusal.credential !== null) return null
  if (ladder.rungs.every((rung) => rung.program === onRefusal.program)) return null
  return `the ladder ${ladder.name}'s refusal route names no credential on ${onRefusal.program}, another program than its rungs'`
}

export const servingOf = (maps: readonly FallbackMap[], role: RoleId, fence: Fence): FallbackMap | null =>
  maps.find((map) => map.serves.includes(role))
  ?? maps.find((map) => map.serves.includes(REST) && crossingOf(map, fence) === null)
  ?? null

export type WalkCard = { readonly id: CardId; readonly route: Route; readonly usable: boolean }

export type Walk = { readonly start: CardId | null; readonly cards: readonly WalkCard[]; readonly lines: readonly Line[]; readonly fence: Fence }

export const NOWHERE = (fence: Fence): Walk => ({ start: null, cards: [], lines: [], fence })

export const walkOf = (map: FallbackMap, fence: Fence, has: (account: Account) => boolean): Walk => ({
  start: map.start,
  cards: map.cards.map((card) => ({ id: card.id, route: card.route, usable: fenceRefuses(fence, card.route) === null && has(accountOf(card.route)) })),
  lines: map.lines,
  fence,
})

const cardIn = (walk: Walk, id: CardId): WalkCard | null => walk.cards.find((card) => card.id === id) ?? null

const reached = (walk: Walk, from: CardId, takes: (line: Line) => boolean, seen: Set<CardId>): readonly WalkCard[] => {
  const found: WalkCard[] = []
  const visit = (at: CardId): void => {
    for (const line of walk.lines) {
      const next = line.from === at && takes(line) && !seen.has(line.to) ? cardIn(walk, line.to) : null
      if (next !== null) {
        seen.add(next.id)
        found.push(next)
        visit(next.id)
      }
    }
  }
  visit(from)
  return found
}

const ranking = (line: Line): boolean => line.on !== "content-refused"

const rankedIn = (walk: Walk): readonly WalkCard[] => {
  const start = walk.start === null ? null : cardIn(walk, walk.start)
  if (start === null) return []
  return [start, ...reached(walk, start.id, ranking, new Set([start.id]))].filter((card) => card.usable)
}

export const orderOf = (walk: Walk): readonly Route[] => rankedIn(walk).map((card) => card.route)

export type Standing = { readonly route: Route; readonly startedHere: boolean; readonly warnedOff: Account | null; readonly came: readonly CardId[] | null }

export type RoutingEvent = { readonly kind: "refused"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "wake" } | { readonly kind: "idle" } | { readonly kind: "pinned" }

export type Why = { readonly kind: "left"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "returned" } | { readonly kind: "freed" } | { readonly kind: "pinned" }

export type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly why: Why }
  | { readonly kind: "hold"; readonly until: At | null }

const STAY: Decision = { kind: "stay" }

const earliest = (ends: readonly At[]): At | null => ends.reduce<At | null>((first, end) => (first === null || Date.parse(end) < Date.parse(first) ? end : first), null)

type Placing = { readonly ranked: readonly WalkCard[]; readonly isRanked: (card: WalkCard) => boolean; readonly refusedInto: (card: WalkCard) => Line | null; readonly cardOf: (route: Route) => WalkCard | null }

const placing = (walk: Walk): Placing => {
  const ranked = rankedIn(walk)
  const isRanked = (card: WalkCard): boolean => ranked.some((one) => one.id === card.id)
  const refusedInto = (card: WalkCard): Line | null => walk.lines.find((line) => line.on === "content-refused" && line.to === card.id && ranked.some((from) => from.id === line.from)) ?? null
  const refusalCards = walk.cards.filter((one) => one.usable && !isRanked(one) && refusedInto(one) !== null)
  const cardOf = (route: Route): WalkCard | null =>
    ranked.find((one) => sameRoute(one.route, route)) ?? refusalCards.find((one) => sameRoute(one.route, route)) ?? ranked.find((one) => sameAccount(accountOf(one.route), accountOf(route))) ?? null
  return { ranked, isRanked, refusedInto, cardOf }
}

const derivedCame = (walk: Walk, place: Placing, card: WalkCard | null): readonly WalkCard[] => {
  if (card === null) return []
  const ranked = place.ranked
  if (place.isRanked(card)) return ranked.slice(0, ranked.findIndex((one) => one.id === card.id))
  const into = place.refusedInto(card)
  const parent = into === null ? -1 : ranked.findIndex((one) => one.id === into.from)
  return parent < 0 ? [] : ranked.slice(0, parent + 1)
}

const pathBetween = (walk: Walk, from: CardId, to: CardId): readonly CardId[] | null => {
  const seen = new Set<CardId>([from])
  const search = (at: CardId): readonly CardId[] | null => {
    const lines = walk.lines.filter((line) => line.from === at && ranking(line))
    for (const line of lines) {
      if (line.to === to) return []
      if (!seen.has(line.to)) {
        seen.add(line.to)
        const rest = search(line.to)
        if (rest !== null) return [line.to, ...rest]
      }
    }
    return null
  }
  return search(from)
}

export const wayBackOf = (walk: Walk, route: Route): readonly CardId[] => {
  const place = placing(walk)
  return derivedCame(walk, place, place.cardOf(route)).map((one) => one.id)
}

export const cameAfter = (walk: Walk, came: readonly CardId[], from: Route, to: Route): readonly CardId[] => {
  const place = placing(walk)
  const toCard = place.cardOf(to)
  const fromCard = place.cardOf(from)
  if (toCard === null || toCard.id === fromCard?.id) return came
  const back = came.indexOf(toCard.id)
  if (back >= 0) return came.slice(0, back)
  const base = fromCard === null || !place.isRanked(fromCard) ? came : [...came, fromCard.id]
  if (!place.isRanked(toCard)) return base
  const anchor = base.at(-1) ?? walk.start
  if (anchor === null || anchor === toCard.id) return base
  const passed = pathBetween(walk, anchor, toCard.id) ?? []
  return base.length === 0 ? [anchor, ...passed] : [...base, ...passed]
}

export const decide = (standing: Standing, event: RoutingEvent, walk: Walk, ledger: Ledger): Decision => {
  const current = standing.route
  const here = accountOf(current)
  const free = (route: Route): boolean => isFree(ledger, accountOf(route))
  const warnedOff = (route: Route): boolean => standing.warnedOff !== null && sameAccount(standing.warnedOff, accountOf(route))
  const place = placing(walk)
  const ranked = place.ranked
  const routes = ranked.map((one) => one.route)
  const rankOf = (route: Route): number => {
    const rank = routes.findIndex((rung) => sameAccount(accountOf(rung), accountOf(route)))
    return rank < 0 ? routes.length : rank
  }
  const card = place.cardOf(current)
  const onRanked = card !== null && place.isRanked(card)
  const refusedLine = card === null || onRanked ? null : place.refusedInto(card)
  const came = standing.came === null ? derivedCame(walk, place, card) : standing.came.flatMap((id) => cardIn(walk, id) ?? [])
  const refusedTarget = (): WalkCard | null => {
    if (card === null) return null
    if (refusedLine !== null) return card
    const first = onRanked ? (walk.lines.find((line) => line.from === card.id && line.on === "content-refused") ?? null) : null
    return first === null ? null : cardIn(walk, first.to)
  }
  const along = (takes: (line: Line) => boolean): readonly Route[] => {
    if (card === null) return routes
    const seen = new Set([card.id, ...came.map((one) => one.id)])
    const after = [card, ...[...came].reverse()].flatMap((from) => reached(walk, from.id, takes, seen))
    return [...came, ...after].filter((one) => one.usable).map((one) => one.route)
  }
  const otherIn = (candidates: readonly Route[]): Route | null => candidates.find((route) => !sameAccount(accountOf(route), here) && free(route)) ?? null
  const freeIn = (candidates: readonly Route[]): Route | null => candidates.find((route) => free(route) && !warnedOff(route)) ?? null
  const spentEnds = [...routes, current].filter((route) => !free(route)).map((route) => freeAt(ledger, accountOf(route))).filter((end) => end !== null)
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) }
  const best = freeIn(routes)
  const anyRefusal = (line: Line): boolean => line.on === "any-refusal"
  if (event.kind === "refused") {
    const kind = event.refusal.kind
    const target = kind === "content-refused" ? refusedTarget() : null
    if (target !== null && target.usable && free(target.route)) return { kind: "move", to: target.route, why: { kind: "left", refusal: event.refusal } }
    const other = otherIn(along((line) => anyRefusal(line) || (line.on === kind && kind !== "content-refused")))
    if (other !== null) return { kind: "move", to: other, why: { kind: "left", refusal: event.refusal } }
    return free(current) ? STAY : hold
  }
  if (event.kind === "warned") {
    const handsOff = card !== null && walk.lines.some((line) => line.from === card.id && line.on === "warned")
    const other = handsOff ? otherIn(along((line) => line.on === "warned")) : null
    return other !== null && !warnedOff(other) ? { kind: "move", to: other, why: { kind: "warned" } } : STAY
  }
  if (event.kind === "pinned") {
    if (best === null) return hold
    return rankOf(best) < rankOf(current) ? { kind: "move", to: best, why: { kind: "pinned" } } : STAY
  }
  const refusedTo = refusedLine !== null
  const onward = freeIn(along(anyRefusal))
  if (refusedTo && refusedLine.back === "nextMessage" && event.kind === "idle") return onward === null ? STAY : { kind: "move", to: onward, why: { kind: "returned" } }
  const firstHere = came.findIndex((one) => sameAccount(accountOf(one.route), here))
  const above = (firstHere < 0 ? came : came.slice(0, firstHere)).filter((one) => one.usable).map((one) => one.route)
  const target = card === null ? best : freeIn(above)
  const lastCame = came.at(-1) ?? null
  const into = card === null ? [] : walk.lines.filter((line) => line.to === card.id && ranking(line))
  const arrived = into.find((line) => lastCame !== null && line.from === lastCame.id) ?? into[0] ?? null
  const goesBack = card === null || (arrived !== null && arrived.back === "whenFree")
  const climbs = target !== null && !standing.startedHere && !refusedTo && goesBack
  const climbed: Decision = target === null ? hold : { kind: "move", to: target, why: { kind: "freed" } }
  if (event.kind === "wake" && !free(current)) return onward === null ? hold : { kind: "move", to: onward, why: { kind: "freed" } }
  return climbs ? climbed : STAY
}
