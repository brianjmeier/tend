import { modelOfTarget, sameTarget, targetOf, type LadderName, type ModelStep, type ModelTarget, type NearlySpent } from "../../../../packages/protocol/src/index"
import type { Route } from "../../../../packages/programs/src/index"
import { accountOf, freeAt, isFree, sameAccount, type Account, type Free, type Ledger } from "./ledger"
import { fencedBy, type Decision, type Fence, type RoutingEvent, type Standing, type Wanted, type Why } from "./routing"

export type ListAccount = { readonly account: Account; readonly serves: readonly ModelTarget[]; readonly usable: boolean }

export type ListWalk = {
  readonly name: LadderName | null
  readonly accounts: readonly ListAccount[]
  readonly models: readonly ModelStep[]
  readonly comeBack: boolean
  readonly nearlySpent: NearlySpent
  readonly fence: Fence
}

type Want = { readonly at: number; readonly locked: boolean }

type Placed = { readonly at: number; readonly route: Route }

const STAY: Decision = { kind: "stay" }

const earliest = (ends: readonly Free[]): Free | null => ends.reduce<Free | null>((first, end) => (first === null || Date.parse(end.at) < Date.parse(first.at) ? end : first), null)

const routeOf = (one: ListAccount, target: ModelTarget, effort: ModelStep["effort"]): Route => ({ program: one.account.program, credential: one.account.credential, model: modelOfTarget(target), effort })

const wantOf = (walk: ListWalk, wanted: Wanted | null): Want | null => {
  const kept = wanted === null || wanted.map !== walk.name ? -1 : walk.models.findIndex((step) => sameTarget(step.target, wanted.target) && step.effort === wanted.effort)
  if (kept >= 0 && wanted !== null) return { at: kept, locked: wanted.locked }
  return walk.models.length === 0 ? null : { at: 0, locked: false }
}

const wantedOf = (walk: ListWalk, want: Want | null): Wanted | null => {
  const step = want === null ? undefined : walk.models[want.at]
  return step === undefined || want === null || walk.name === null ? null : { map: walk.name, target: step.target, effort: step.effort, locked: want.locked }
}

const tried = (walk: ListWalk, want: Want): readonly number[] => {
  const all = walk.models.map((_, at) => at)
  return want.locked ? all.slice(want.at) : [want.at, ...all.filter((at) => at !== want.at)]
}

const runsOn =
  (walk: ListWalk) =>
  (one: ListAccount, want: Want | null): Route | null => {
    if (!one.usable) return null
    const allowed = (route: Route): boolean => fencedBy(walk.fence, route) === null
    if (want === null) {
      const target = one.serves[0]
      const route = target === undefined ? null : routeOf(one, target, null)
      return route !== null && allowed(route) ? route : null
    }
    const routes = tried(walk, want).flatMap((at) => {
      const step = walk.models[at]!
      const route = routeOf(one, step.target, step.effort)
      return one.serves.some((target) => sameTarget(target, step.target)) && allowed(route) ? [route] : []
    })
    return routes[0] ?? null
  }

const runningAt = (walk: ListWalk, route: Route): number | null => {
  const target = targetOf(route.model)
  const exact = walk.models.findIndex((step) => sameTarget(step.target, target) && step.effort === route.effort)
  const near = walk.models.findIndex((step) => sameTarget(step.target, target))
  if (exact >= 0) return exact
  return near >= 0 ? near : null
}

export const runsOnLists = (walk: ListWalk, wanted: Wanted | null): ((one: ListAccount) => Route | null) => {
  const runs = runsOn(walk)
  const want = wantOf(walk, wanted)
  return (one) => runs(one, want)
}

export const orderOnLists = (walk: ListWalk, wanted: Wanted | null): readonly Route[] => {
  const runs = runsOnLists(walk, wanted)
  return walk.accounts.flatMap((one) => {
    const route = runs(one)
    return route === null ? [] : [route]
  })
}

export const decideOnLists = (standing: Standing, event: RoutingEvent, walk: ListWalk, ledger: Ledger): Decision => {
  const current = standing.route
  const here = accountOf(current)
  const want = wantOf(walk, standing.wanted)
  const runs = runsOn(walk)
  const freed = (route: Route): boolean => isFree(ledger, accountOf(route))
  const warnedOff = (route: Route): boolean => standing.warnedOff !== null && sameAccount(standing.warnedOff, accountOf(route))
  const isHere = (route: Route): boolean => sameAccount(accountOf(route), here)
  const placedFor = (wanting: Want | null): readonly Placed[] =>
    walk.accounts.flatMap((one, at) => {
      const route = runs(one, wanting)
      return route === null ? [] : [{ at, route }]
    })
  const placed = placedFor(want)
  const routes = placed.map((one) => one.route)
  const mine = placed.find((one) => isHere(one.route)) ?? null
  const others = routes.filter((route) => !isHere(route))
  const rankOf = (route: Route): number => {
    const rank = routes.findIndex((one) => sameAccount(accountOf(one), accountOf(route)))
    return rank < 0 ? routes.length : rank
  }
  const firstFree = (candidates: readonly Route[]): Route | null => candidates.find((route) => freed(route) && !warnedOff(route)) ?? null
  const spentEnds = [...routes, current].filter((route) => !freed(route)).map((route) => freeAt(ledger, accountOf(route))).filter((end) => end !== null)
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) }
  const move = (to: Route, why: Why, wanting: Want | null): Decision => ({ kind: "move", to, wanted: wantedOf(walk, wanting), why })
  if (event.kind === "refused") {
    const why: Why = { kind: "left", refusal: event.refusal }
    const from = event.refusal.kind === "content-refused" ? (runningAt(walk, current) ?? want?.at ?? null) : null
    if (from !== null && from + 1 < walk.models.length) {
      const below: Want = { at: from + 1, locked: true }
      const stays = mine !== null && freed(current) ? runs(walk.accounts[mine.at]!, below) : null
      if (stays !== null) return move(stays, why, below)
      const onward = placedFor(below).find((one) => freed(one.route)) ?? null
      if (onward !== null) return move(onward.route, why, below)
    }
    const other = others.find(freed) ?? null
    if (other !== null) return move(other, why, want)
    return freed(current) ? STAY : hold
  }
  if (event.kind === "warned") {
    const other = walk.nearlySpent === "move-on" && mine !== null ? (others.find(freed) ?? null) : null
    return other !== null && !warnedOff(other) ? move(other, { kind: "warned" }, want) : STAY
  }
  if (event.kind === "pinned") {
    const best = firstFree(routes)
    if (best === null) return hold
    return rankOf(best) < rankOf(current) ? move(best, { kind: "pinned" }, want) : STAY
  }
  if (event.kind === "wake" && !freed(current)) {
    const onward = firstFree(others)
    return onward === null ? hold : move(onward, { kind: "freed" }, want)
  }
  const best = firstFree(routes)
  if (mine === null) return best !== null && !standing.startedHere ? move(best, { kind: "freed" }, want) : STAY
  if (standing.startedHere || !walk.comeBack) return STAY
  const back = firstFree(placed.filter((one) => one.at < mine.at).map((one) => one.route))
  return back === null ? STAY : move(back, { kind: "freed" }, want)
}
