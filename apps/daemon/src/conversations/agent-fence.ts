import type { AgentChoice } from "../../../../packages/tend/src/index"
import { routeCredentialKindOf, subscriptionOf } from "../../../../packages/tend/src/program-accounts"
import type { StationAgentsFence } from "../../../../packages/tend/src/station-config"

/** What a station may run on; a fence that names no programs allows them all. */
export type Fence = Partial<StationAgentsFence>

export const ALLOW_EVERYTHING: Fence = Object.freeze({})

const CREDENTIAL_WORDS = { home: "an account home", tag: "a key tag", own: "its own sign-in" } as const

/** Why a route is outside a fence, or nothing when the fence allows it. */
export const allowed = (fence: Fence, route: AgentChoice): string | undefined => {
  if (fence.programs !== undefined && !fence.programs.includes(route.program)) return `the agent "${route.program}" is outside its fence`
  const kinds = fence.credentials?.[route.program]
  const kind = routeCredentialKindOf(route.program, route.account)
  if (kinds !== undefined && (kind === undefined || !kinds.includes(kind))) {
    return `${route.program} on ${kind === undefined ? `the credential "${route.account}"` : CREDENTIAL_WORDS[kind]} is outside its fence`
  }
  const provider = route.model !== undefined && "provider" in route.model ? route.model.provider : undefined
  const subscription = subscriptionOf(route.program, route.account)
  if (subscription !== undefined && provider !== subscription.provider) {
    return `the account "${subscription.account}" is the ${subscription.label} and runs only ${subscription.provider} models`
  }
  if (provider !== undefined && fence.providers?.deny?.includes(provider) === true) return `the provider "${provider}" is outside its fence`
  return undefined
}

/** The route a refused turn moves to from `current`: an `onRefusal` that
 *  names no credential keeps the current one on the same program. */
export const refusalRouteOf = (onRefusal: AgentChoice, current: AgentChoice): AgentChoice =>
  onRefusal.account !== undefined || onRefusal.program !== current.program || current.account === undefined
    ? onRefusal
    : { ...onRefusal, account: current.account }

/** Why a ladder may not serve a station behind this fence: a rung, or the
 *  refusal route from any rung, the fence forbids. */
export const ladderCrossing = (fence: Fence, ladder: { readonly rungs: readonly AgentChoice[]; readonly onRefusal?: AgentChoice }): string | undefined => {
  for (const [index, rung] of ladder.rungs.entries()) {
    const refusal = allowed(fence, rung)
    if (refusal !== undefined) return `its rung ${index + 1} crosses it: ${refusal}`
  }
  const { onRefusal } = ladder
  if (onRefusal === undefined) return undefined
  const refusal = ladder.rungs.map((rung) => allowed(fence, refusalRouteOf(onRefusal, rung))).find((found) => found !== undefined)
  return refusal === undefined ? undefined : `its refusal route crosses it: ${refusal}`
}
