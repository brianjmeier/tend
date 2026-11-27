import { sameRoute, type Route } from "../../../../../packages/programs/src/index"
import { accountOf, freeAt, isFree, sameAccount, type Account, type Ledger } from "../ledger"
import { fenceRefuses, refusalRoute, type Fence, type Ladder, type OnRefusal, type OnWarning, type RoutingEvent, type Standing as WalkStanding, type Why } from "../routing"

type Standing = Omit<WalkStanding, "wanted">

export type LadderDecision = { readonly kind: "stay" } | { readonly kind: "move"; readonly to: Route; readonly why: Why } | { readonly kind: "hold"; readonly until: At | null }

type Decision = LadderDecision
import { CardId, type At, type Card, type KeptBack, type KeptBackLine, type KeptBackMap } from "../../../../../packages/protocol/src/index"
import type { Credential } from "../../../../../packages/programs/src/index"

export type LadderWalk = {
  readonly rungs: readonly Route[]
  readonly onWarning: OnWarning
  readonly returnOnReset: boolean
  readonly onRefusal: OnRefusal | null
  readonly fence: Fence
}

export const ladderWalkOf = (ladder: Ladder, fence: Fence, has: (account: Account) => boolean): LadderWalk => {
  const reachable = (onRefusal: OnRefusal): boolean => onRefusal.credential === null || has({ program: onRefusal.program, credential: onRefusal.credential })
  return {
    rungs: ladder.rungs.filter((rung) => fenceRefuses(fence, rung) === null && has(accountOf(rung))),
    onWarning: ladder.onWarning,
    returnOnReset: ladder.returnOnReset,
    onRefusal: ladder.onRefusal !== null && reachable(ladder.onRefusal) ? ladder.onRefusal : null,
    fence,
  }
}

const STAY: Decision = { kind: "stay" }

const earliest = (ends: readonly At[]): At | null => ends.reduce<At | null>((first, end) => (first === null || Date.parse(end) < Date.parse(first) ? end : first), null)

const onRefusalRoute = (walk: LadderWalk, current: Route): boolean => {
  const onRefusal = walk.onRefusal
  if (onRefusal === null || walk.rungs.some((rung) => sameRoute(rung, current))) return false
  return walk.rungs.some((rung) => {
    const refused = refusalRoute(onRefusal, rung)
    return refused !== null && sameRoute(refused, current)
  })
}

export const decideOnLadder = (standing: Standing, event: RoutingEvent, walk: LadderWalk, ledger: Ledger): Decision => {
  const current = standing.route
  const here = accountOf(current)
  const free = (route: Route): boolean => isFree(ledger, accountOf(route))
  const warnedOff = (route: Route): boolean => standing.warnedOff !== null && sameAccount(standing.warnedOff, accountOf(route))
  const rankOf = (route: Route): number => {
    const rank = walk.rungs.findIndex((rung) => sameAccount(accountOf(rung), accountOf(route)))
    return rank < 0 ? walk.rungs.length : rank
  }
  const spentEnds = [...walk.rungs, current].filter((route) => !free(route)).map((route) => freeAt(ledger, accountOf(route))).filter((end) => end !== null)
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) }
  const best = walk.rungs.find((rung) => free(rung) && !warnedOff(rung)) ?? null
  const movedUp: Decision = best === null ? hold : { kind: "move", to: best, why: { kind: "freed" } }
  const better = best !== null && rankOf(best) < rankOf(current)
  const other = walk.rungs.find((rung) => !sameAccount(accountOf(rung), here) && free(rung)) ?? null
  if (event.kind === "refused") {
    const refused = event.refusal.kind === "content-refused" && walk.onRefusal !== null ? refusalRoute(walk.onRefusal, current) : null
    if (refused !== null && free(refused) && fenceRefuses(walk.fence, refused) === null) return { kind: "move", to: refused, why: { kind: "left", refusal: event.refusal } }
    if (other !== null) return { kind: "move", to: other, why: { kind: "left", refusal: event.refusal } }
    return free(current) ? STAY : hold
  }
  if (event.kind === "warned") return walk.onWarning === "handOff" && other !== null && !warnedOff(other) ? { kind: "move", to: other, why: { kind: "warned" } } : STAY
  if (event.kind === "pinned") {
    if (best === null) return hold
    return better ? { kind: "move", to: best, why: { kind: "pinned" } } : STAY
  }
  const refusedTo = onRefusalRoute(walk, current)
  if (refusedTo && walk.onRefusal?.back === "nextMessage" && event.kind === "idle") return best === null ? STAY : { kind: "move", to: best, why: { kind: "returned" } }
  const offLadder = rankOf(current) === walk.rungs.length
  const climbs = better && !standing.startedHere && !refusedTo && (walk.returnOnReset || offLadder)
  if (event.kind === "wake") return !free(current) || climbs ? movedUp : STAY
  return climbs ? movedUp : STAY
}

export const keptWithBackOf = (ladder: Ladder): KeptBackMap<Credential> => {
  const rungs: readonly Card<Credential>[] = ladder.rungs.map((route, at) => ({ id: CardId.spelled(`rung-${at + 1}`), route, at: { x: 0, y: at * 160 } }))
  const back: KeptBack = ladder.returnOnReset ? "whenFree" : "stays"
  const chain: readonly KeptBackLine[] = rungs.slice(1).map((to, at) => ({ from: rungs[at]!.id, on: "any-refusal", to: to.id, back }))
  const warnings: readonly KeptBackLine[] =
    ladder.onWarning === "handOff" && rungs.length > 1 ? rungs.map((from, at) => ({ from: from.id, on: "warned", to: rungs[(at + 1) % rungs.length]!.id, back })) : []
  const refusal = ladder.onRefusal
  const refusals: Card<Credential>[] = []
  const refused: KeptBackLine[] = []
  const handBack: KeptBackLine[] = []
  for (const rung of refusal === null ? [] : rungs) {
    const route: Route = { program: refusal!.program, credential: refusal!.credential ?? rung.route.credential, model: refusal!.model, effort: refusal!.effort }
    const known = rungs.find((one) => sameRoute(one.route, route)) ?? refusals.find((one) => sameRoute(one.route, route)) ?? null
    const target = known ?? { id: CardId.spelled(`refusal-${refusals.length + 1}`), route, at: { x: 184, y: rung.at.y } }
    if (known === null) refusals.push(target)
    if (known === null && ladder.onWarning === "handOff") handBack.push({ from: target.id, on: "warned", to: rung.id, back: "whenFree" })
    refused.push({ from: rung.id, on: "content-refused", to: target.id, back: refusal!.back === "nextMessage" ? "nextMessage" : "stays" })
  }
  return { name: ladder.name, serves: ladder.serves, start: rungs[0]?.id ?? null, cards: [...rungs, ...refusals], lines: [...chain, ...warnings, ...refused, ...handBack] }
}
