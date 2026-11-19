import { LadderName, RoleId, type At, type ModelId, type ProgramName } from "../../../../packages/protocol/src/index"
import { sameRoute, type Credential, type Effort, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { accountOf, freeAt, isFree, sameAccount, type Account, type Ledger } from "./ledger"

export { LadderName }

export const REST: RoleId = RoleId.spelled("rest")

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

export const crossingOf = (ladder: Ladder, fence: Fence): string | null => {
  for (const [at, rung] of ladder.rungs.entries()) {
    const why = fenceRefuses(fence, rung)
    if (why !== null) return `rung ${at + 1} (${rung.program}): ${why}`
  }
  if (ladder.onRefusal === null) return null
  const onRefusal = ladder.onRefusal
  const routes = ladder.rungs.map((rung) => refusalRoute(onRefusal, rung)).filter((route) => route !== null)
  const why = routes.map((route) => fenceRefuses(fence, route)).find((found) => found !== null) ?? null
  return why === null ? null : `its refusal route: ${why}`
}

export const malformed = (ladder: Ladder): string | null => {
  const onRefusal = ladder.onRefusal
  if (onRefusal === null || onRefusal.credential !== null) return null
  if (ladder.rungs.every((rung) => rung.program === onRefusal.program)) return null
  return `the ladder ${ladder.name}'s refusal route names no credential on ${onRefusal.program}, another program than its rungs'`
}

export const servingOf = (ladders: readonly Ladder[], role: RoleId, fence: Fence): Ladder | null =>
  ladders.find((ladder) => ladder.serves.includes(role))
  ?? ladders.find((ladder) => ladder.serves.includes(REST) && crossingOf(ladder, fence) === null)
  ?? null

export type Walk = {
  readonly rungs: readonly Route[]
  readonly onWarning: OnWarning
  readonly returnOnReset: boolean
  readonly onRefusal: OnRefusal | null
  readonly fence: Fence
}

export const NOWHERE = (fence: Fence): Walk => ({ rungs: [], onWarning: "stay", returnOnReset: false, onRefusal: null, fence })

export const walkOf = (ladder: Ladder, fence: Fence, has: (account: Account) => boolean): Walk => {
  const reachable = (onRefusal: OnRefusal): boolean => onRefusal.credential === null || has({ program: onRefusal.program, credential: onRefusal.credential })
  return {
    rungs: ladder.rungs.filter((rung) => fenceRefuses(fence, rung) === null && has(accountOf(rung))),
    onWarning: ladder.onWarning,
    returnOnReset: ladder.returnOnReset,
    onRefusal: ladder.onRefusal !== null && reachable(ladder.onRefusal) ? ladder.onRefusal : null,
    fence,
  }
}

export type Standing = { readonly route: Route; readonly startedHere: boolean; readonly warnedOff: Account | null }

export type RoutingEvent = { readonly kind: "refused"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "wake" } | { readonly kind: "idle" } | { readonly kind: "pinned" }

export type Why = { readonly kind: "left"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "returned" } | { readonly kind: "freed" } | { readonly kind: "pinned" }

export type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly why: Why }
  | { readonly kind: "hold"; readonly until: At | null }

const STAY: Decision = { kind: "stay" }

const earliest = (ends: readonly At[]): At | null => ends.reduce<At | null>((first, end) => (first === null || Date.parse(end) < Date.parse(first) ? end : first), null)

const onRefusalRoute = (walk: Walk, current: Route): boolean => {
  const onRefusal = walk.onRefusal
  if (onRefusal === null || walk.rungs.some((rung) => sameRoute(rung, current))) return false
  return walk.rungs.some((rung) => {
    const refused = refusalRoute(onRefusal, rung)
    return refused !== null && sameRoute(refused, current)
  })
}

export const decide = (standing: Standing, event: RoutingEvent, walk: Walk, ledger: Ledger): Decision => {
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
  if (event.kind === "wake") return !free(current) || (better && !standing.startedHere && !refusedTo) ? movedUp : STAY
  const offLadder = rankOf(current) === walk.rungs.length
  return better && !standing.startedHere && !refusedTo && (walk.returnOnReset || offLadder) ? movedUp : STAY
}
