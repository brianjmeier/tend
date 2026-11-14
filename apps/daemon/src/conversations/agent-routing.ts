import { MODEL_MISSING_WINDOW, type AgentChoice, type FallbackRules, type UsageLimit } from "../../../../packages/tend/src/index"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { allowed, ladderCrossing, type Fence } from "./agent-fence"
import { freeAt, markEndOf, RATE_LIMIT_HOLD_MS } from "./agent-availability"
import { isExhausted, isSameAccount, isSameChoice, type ExhaustionLedger } from "./agent-policy"
import { modelValueOf } from "../../../../packages/tend/src/agent-model"
import { OWN_ACCOUNT, SUBSCRIPTION_PROVIDERS, subscriptionOf } from "../../../../packages/tend/src/program-accounts"

/** What a conversation runs on: a program, its credential, model and effort. */
export type Route = AgentChoice

/** The named ladder a conversation walks back up whenever a higher rung
 *  frees: the one it is pinned to, else its station's. */
export type Home = { readonly kind: "ladder"; readonly ladder: string }

export type Standing = { readonly route: Route; readonly home: Home | undefined }

export type Ladder = { readonly rungs: readonly Route[]; readonly rules: FallbackRules }

type FencedLadder = { readonly rungs: readonly Route[]; readonly onRefusal?: Route }

/** The ladder a conversation walks: the one it is pinned to, else its
 *  station's; none when that name serves no ladder. */
export const homeLadderOf = <L>(input: {
  readonly pinned: string | undefined
  readonly station: string | undefined
  readonly ladders: Readonly<Record<string, L>>
}): { readonly name: string; readonly ladder: L } | undefined => {
  const name = input.pinned ?? input.station
  if (name === undefined || !Object.hasOwn(input.ladders, name)) return undefined
  return { name, ladder: input.ladders[name]! }
}

/** Why a station's conversation may not be pinned to this ladder. */
export const pinRefusalOf = (input: {
  readonly ladder: string
  readonly ladders: Readonly<Record<string, FencedLadder>>
  readonly station: string
  readonly fence: Fence
}): string | undefined => {
  if (!Object.hasOwn(input.ladders, input.ladder)) {
    const names = Object.keys(input.ladders).map((name) => `"${name}"`).join(", ")
    return `There is no ladder named "${input.ladder}"; ${names === "" ? "no ladders are set" : `the ladders are ${names}`}.`
  }
  const crossing = ladderCrossing(input.fence, input.ladders[input.ladder]!)
  return crossing === undefined ? undefined : `The ladder "${input.ladder}" crosses the fence of the station "${input.station}": ${crossing}.`
}

/** The ladders a station's fence lets its conversations be pinned to. */
export const ladderNamesWithin = (ladders: Readonly<Record<string, FencedLadder>>, fence: Fence): readonly string[] =>
  Object.entries(ladders).filter(([, ladder]) => ladderCrossing(fence, ladder) === undefined).map(([name]) => name)

export type RoutingEvent =
  | { readonly kind: "limit"; readonly limit: UsageLimit }
  | { readonly kind: "wake" }
  | { readonly kind: "idle" }

export type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly why: { readonly kind: "left"; readonly limit: UsageLimit } | { readonly kind: "freed" }; readonly modelChanged?: string }
  | { readonly kind: "hold"; readonly until: number | null }

export { ALLOW_EVERYTHING, allowed, ladderCrossing, refusalRouteOf, type Fence } from "./agent-fence"

export type Mark = { readonly program: string; readonly account?: string; readonly window: string; readonly until: string | null; readonly kind?: string; readonly reason?: string; readonly model?: string }

const STAY: Decision = Object.freeze({ kind: "stay" })

const modelWordsOf = (route: Route): string => route.model === undefined ? "its program's default model" : modelValueOf(route.model)

/** The rung a conversation moves onto. On the program it runs now, the rung
 *  keeps the model and thinking level the conversation wears when the route
 *  can run that model, and says why when it cannot; another program wears
 *  the rung as written. */
const wornOn = (
  rung: Route,
  current: Route,
  refusalOf: (route: Route) => string | undefined,
): { readonly to: Route; readonly modelChanged?: string } => {
  if (rung.program !== current.program) return { to: rung }
  const effort = current.effort === undefined ? {} : { effort: current.effort }
  if (current.model === undefined) return { to: { ...rung, ...effort } }
  const kept: Route = { ...rung, model: current.model, ...effort }
  const refusal = subscriptionRefusalOf(kept) ?? refusalOf(kept)
  if (refusal === undefined) return { to: kept }
  return { to: { ...rung, ...effort }, modelChanged: `${routeWordsOf(rung)} cannot run ${modelValueOf(current.model)} (${refusal.replace(/\.$/, "")}), so it runs its rung's ${modelWordsOf(rung)}` }
}

/** A subscription's models bill the subscription, not the credential they
 *  run beside: carried onto another credential, they would spend the one
 *  the conversation is leaving. */
const subscriptionRefusalOf = (route: Route): string | undefined => {
  const provider = route.model !== undefined && "provider" in route.model ? route.model.provider : undefined
  if (provider === undefined || !SUBSCRIPTION_PROVIDERS.includes(provider)) return undefined
  return subscriptionOf(route.program, route.account)?.provider === provider ? undefined : `${provider} models run only on their subscription`
}

const routeWordsOf = (route: Route): string => `${route.program} ${route.account ?? OWN_ACCOUNT}`

/** The first moment one of these spent routes is free, `null` when only a
 *  probe or a sign-in can tell. */
export const soonestFreeAt = (routes: readonly Route[], ledger: ExhaustionLedger): number | null => {
  const ends = routes.filter((route) => isExhausted(route, ledger)).map((route) => freeAt(route, ledger)).filter((end): end is number => end !== null)
  return ends.length === 0 ? null : Math.min(...ends)
}

/** The mark a reason to leave leaves on the route's credential; the caller
 *  commits it. A reported reset already past is not yet effective. */
export const markLeft = (
  route: Route,
  limit: UsageLimit,
  nowMs: number,
  availability: readonly CredentialAvailability[],
  isProbed: boolean,
): Mark => {
  const end = markEndOf(limit, nowMs, availability, isProbed)
  const until = end !== null && Date.parse(end) <= nowMs ? new Date(nowMs + RATE_LIMIT_HOLD_MS).toISOString() : end
  return {
    program: route.program,
    ...(route.account === undefined ? {} : { account: route.account }),
    ...(limit.window === MODEL_MISSING_WINDOW && route.model !== undefined ? { model: modelValueOf(route.model) } : {}),
    window: limit.window,
    until,
    ...(limit.kind === undefined ? {} : { kind: limit.kind }),
    ...(limit.reason === undefined ? {} : { reason: limit.reason }),
  }
}

/** Where a conversation runs next. A reason leaves for the first free rung
 *  but its own, else holds; a wake or an idle moves up to the best free rung
 *  when it ranks above where the conversation stands, and an idle off its
 *  home ladder moves onto it whatever the rules say about going back. */
export const decide = (input: {
  readonly standing: Standing
  readonly event: RoutingEvent
  readonly ladder: Ladder
  readonly fence: Fence
  readonly ledger: ExhaustionLedger
  /** Why the station refuses a route its fence lets through, such as a model
   *  over its price cap; nothing when it takes it. */
  readonly refusalOf?: (route: Route) => string | undefined
}): Decision => {
  const { standing, event, ladder, fence, ledger } = input
  const refusalOf = (route: Route): string | undefined => allowed(fence, route) ?? input.refusalOf?.(route)
  const isModelMissing = event.kind === "limit" && event.limit.window === MODEL_MISSING_WINDOW
  const moveTo = (rung: Route, why: Extract<Decision, { kind: "move" }>["why"]): Decision => {
    if (isModelMissing) return { kind: "move", to: rung, why }
    const worn = wornOn(rung, standing.route, refusalOf)
    return { kind: "move", to: worn.to, why, ...(worn.modelChanged === undefined ? {} : { modelChanged: worn.modelChanged }) }
  }
  const current = standing.route
  const rungs = ladder.rungs.filter((rung) => allowed(fence, rung) === undefined)
  const isFree = (route: Route): boolean => !isExhausted(route, ledger)
  const rankOf = (route: Route): number => {
    const rank = rungs.findIndex((rung) => isSameAccount(rung, route))
    return rank === -1 ? rungs.length : rank
  }
  const hold: Decision = { kind: "hold", until: soonestFreeAt([...rungs, current], ledger) }
  if (event.kind === "limit") {
    const isLeft = (rung: Route): boolean => (isModelMissing ? isSameChoice(rung, current) : isSameAccount(rung, current))
    const to = rungs.find((rung) => !isLeft(rung) && isFree(rung))
    if (to !== undefined) return moveTo(to, { kind: "left", limit: event.limit })
    return event.limit.exhausted ? hold : STAY
  }
  const best = rungs.find(isFree)
  const isBetter = best !== undefined && rankOf(best) < rankOf(current)
  const movedUp: Decision = best === undefined ? hold : moveTo(best, { kind: "freed" })
  if (event.kind === "wake") {
    if (!isFree(current)) return movedUp
    return isBetter ? movedUp : STAY
  }
  const isOffLadder = rankOf(current) === rungs.length
  return standing.home !== undefined && (ladder.rules.returnOnReset || isOffLadder) && isBetter ? movedUp : STAY
}
