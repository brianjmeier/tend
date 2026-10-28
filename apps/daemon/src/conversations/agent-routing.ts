import type { AgentChoice, FallbackRules, UsageLimit } from "../../../../packages/tend/src/index"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { freeAt, markEndOf, RATE_LIMIT_HOLD_MS } from "./agent-availability"
import { isExhausted, isSameAccount, type ExhaustionLedger } from "./agent-policy"

/** What a conversation runs on: a program, its credential, model and effort. */
export type Route = AgentChoice

/** The ladder a conversation walks back up whenever a higher rung frees. */
export type Home = { readonly kind: "ladder" }

export type Standing = { readonly route: Route; readonly home: Home | undefined }

export type Ladder = { readonly rungs: readonly Route[]; readonly rules: FallbackRules }

/** What a station may run on; a fence that names no programs allows them all. */
export type Fence = { readonly programs?: readonly string[] }

export const ALLOW_EVERYTHING: Fence = Object.freeze({})

export type RoutingEvent =
  | { readonly kind: "limit"; readonly limit: UsageLimit }
  | { readonly kind: "wake" }
  | { readonly kind: "idle" }

export type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly why: { readonly kind: "left"; readonly limit: UsageLimit } | { readonly kind: "freed" } }
  | { readonly kind: "hold"; readonly until: number | null }

export type Mark = { readonly program: string; readonly account?: string; readonly window: string; readonly until: string | null }

const STAY: Decision = Object.freeze({ kind: "stay" })

export const allowed = (fence: Fence, route: Route): string | undefined =>
  fence.programs === undefined || fence.programs.includes(route.program) ? undefined : `The agent "${route.program}" is outside this station's fence.`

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
  return { program: route.program, ...(route.account === undefined ? {} : { account: route.account }), window: limit.window, until }
}

/** Where a conversation runs next. A reason leaves for the first free rung
 *  but its own, else holds; a wake or an idle moves up to the best free rung
 *  when it ranks above where the conversation stands. */
export const decide = (input: {
  readonly standing: Standing
  readonly event: RoutingEvent
  readonly ladder: Ladder
  readonly fence: Fence
  readonly ledger: ExhaustionLedger
}): Decision => {
  const { standing, event, ladder, fence, ledger } = input
  const current = standing.route
  const rungs = ladder.rungs.filter((rung) => allowed(fence, rung) === undefined)
  const isFree = (route: Route): boolean => !isExhausted(route, ledger)
  const rankOf = (route: Route): number => {
    const rank = rungs.findIndex((rung) => isSameAccount(rung, route))
    return rank === -1 ? rungs.length : rank
  }
  const hold: Decision = { kind: "hold", until: soonestFreeAt([...rungs, current], ledger) }
  if (event.kind === "limit") {
    const to = rungs.find((rung) => !isSameAccount(rung, current) && isFree(rung))
    if (to !== undefined) return { kind: "move", to, why: { kind: "left", limit: event.limit } }
    return event.limit.exhausted ? hold : STAY
  }
  const best = rungs.find(isFree)
  const isBetter = best !== undefined && rankOf(best) < rankOf(current)
  const movedUp: Decision = best === undefined ? hold : { kind: "move", to: best, why: { kind: "freed" } }
  if (event.kind === "wake") {
    if (!isFree(current)) return movedUp
    return isBetter ? movedUp : STAY
  }
  return standing.home !== undefined && ladder.rules.returnOnReset && isBetter ? movedUp : STAY
}
