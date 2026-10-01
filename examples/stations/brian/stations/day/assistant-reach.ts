// assistant-reach.ts — what Day's assistant may do beyond its own verbs (DAY-05, ADR 2026-10-01 one action seam): every station's agent-callable action, as `tend.stations.actions()` lists it, ticked by Brian per action in Day's settings. Ticked ones ride one reviewed grant Day mints the assistant, beside Workers' context-replacement verbs it always holds (a replacement lands only behind Brian's press); Day's review lets a call through by an `if` while its action is still ticked. An unticked one stays a proposal — `proposeAction` — whose Take presses the owning station's own action as Brian, its confirmation asked first. A ticked action that names a grant resource is not pickable yet: its reach is per resource. The model writes words and reasons; everything here is an `if`. No Tend value; nothing here reaches node.

import type { StationActionListing } from "tend"

import { boundedLine, isRecord, isStringArray } from "./lib/decode"
import { clip, oneLine } from "./lib/text"

/** Workers' replacement verbs: a draft of a station's source, staged behind the person's one press, landed after it. */
export const REPLACEMENT_VERBS = ["contextSource", "replaceContext", "landReplacement"] as const

export const replacementOperationsOf = (workersId: string): string[] => REPLACEMENT_VERBS.map((verb) => `actions.${workersId}.${verb}`)

/** The one grant carrying the assistant's reach, as last minted — or saved before minting, `isMinted` false until the daemon answered. */
export type ReachGrant = { sessionId: string; epoch: string; operations: string[]; isMinted: boolean }

/** Ticked operations, the grant that carries them and how many epochs it used; absent in a day.json written before DAY-05, which reads as nothing ticked and no grant. */
export type Reach = { allowed: string[]; grant: ReachGrant | null; epochs: number }
export const NO_REACH: Reach = { allowed: [], grant: null, epochs: 0 }

/** The reach grant's epochs count on their own, `assistant-reach-<n>`: still the assistant's by name, never one of its worker grants' numbers. A revoked epoch is never minted again. */
export const reachEpochOf = (n: number): string => `assistant-reach-${n}`

const sorted = (values: readonly string[]): string[] => [...new Set(values)].sort()

/** What the reach grant carries: Workers' replacement verbs, and every ticked operation. */
export const reachOperationsOf = (allowed: readonly string[], workersId: string): string[] => sorted([...replacementOperationsOf(workersId), ...allowed])

const sameList = (left: readonly string[], right: readonly string[]): boolean => left.length === right.length && left.every((each, index) => each === right[index])

/** What the tick owes the reach grant: the reach to save first, the grant to revoke, the one to mint. A changed set or assistant takes the next epoch and revokes the one it replaces; with no assistant, the grant is revoked. */
export type ReachPlan = { reach: Reach; revoke: ReachGrant | null; mint: ReachGrant | null }

export const reachPlanOf = (reach: Reach, sessionId: string | null, operations: readonly string[]): ReachPlan => {
  const standing = reach.grant
  if (sessionId === null) return { reach: standing === null ? reach : { ...reach, grant: null }, revoke: standing, mint: null }
  const isStanding = standing !== null && standing.sessionId === sessionId && sameList(standing.operations, operations)
  if (isStanding) return { reach, revoke: null, mint: standing.isMinted ? null : standing }
  const epochs = reach.epochs + 1
  const grant: ReachGrant = { sessionId, epoch: reachEpochOf(epochs), operations: [...operations], isMinted: false }
  return { reach: { ...reach, grant, epochs }, revoke: standing, mint: grant }
}

/** Day's review of a call under the reach grant: through while it is the grant standing and its action is still ticked — or is a replacement verb. */
export const isWithinReach = (reach: Reach, workersId: string, call: { epoch: string; operation: string }): boolean =>
  reach.grant !== null && reach.grant.epoch === call.epoch &&
  (replacementOperationsOf(workersId).includes(call.operation) || reach.allowed.includes(call.operation))

/** DAY-05 answer 3: a ticked act its station says reaches outside Tend or deletes is judged by the assistant's checker; one no station lists now is judged too. Every other ticked act passes by this `if`. */
export const isJudgedAct = (listings: readonly StationActionListing[], operation: string): boolean => {
  const listing = listings.find((each) => each.operation === operation)
  return listing === undefined ? !isReplacement(operation) : listing.effect !== undefined
}

const isReplacement = (operation: string): boolean => REPLACEMENT_VERBS.some((verb) => operation.endsWith(`.${verb}`))

/** Ticking or unticking one action. */
export const allowedAfter = (allowed: readonly string[], operation: string, isAllowed: boolean): string[] =>
  sorted(isAllowed ? [...allowed, operation] : allowed.filter((each) => each !== operation))

/** proposeAction's input as the assistant writes it: one JSON object, or none. */
export const parsedActionInput = (text: string | undefined): Record<string, unknown> => {
  if (text === undefined || text.trim() === "") return {}
  const parsed = ((): unknown => {
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  })()
  if (!isRecord(parsed)) throw new Error("An action's input is one JSON object, as its schema takes it.")
  return parsed
}

/* ---------- the picker ---------- */

/** One action in the picker: a switch — with `reason`, standing where it is —, or, with `unoffered`, a line saying why it is no one's to pick yet. */
export type DrawnReachAction = { readonly operation: string; readonly title: string; readonly description: string; readonly isAllowed: boolean; readonly reason?: string; readonly unoffered?: string }
export type DrawnReachStation = { readonly station: string; readonly title: string; readonly actions: readonly DrawnReachAction[] }
export type DrawnReach = { readonly stations: readonly DrawnReachStation[] }

/* Brian, DAY-05 answer 2: an action granted per resource is held by nobody by default; which of these each station offers its agents is decided later, station by station. */
const PER_RESOURCE = (field: string): string => `Granted per ${field}, to nobody yet: each station decides later which of these it offers its agents.`
const ALWAYS = "Always: the assistant may change a station's source; it lands only behind your press."

const titleOfListing = (listing: StationActionListing): string => listing.title ?? listing.action

const drawnActionOf = (allowed: readonly string[], replacements: readonly string[]) => (listing: StationActionListing): DrawnReachAction => {
  const drawn = { operation: listing.operation, title: clip(oneLine(titleOfListing(listing)), 80), description: clip(oneLine(listing.description), 300) }
  if (replacements.includes(listing.operation)) return { ...drawn, isAllowed: true, reason: ALWAYS }
  if (listing.grantResource !== undefined) return { ...drawn, isAllowed: false, unoffered: PER_RESOURCE(listing.grantResource) }
  return { ...drawn, isAllowed: allowed.includes(listing.operation) }
}

/** Every station's agent-callable actions, grouped by station in the order listed, each ticked or not. */
export const drawnReachOf = (listings: readonly StationActionListing[], allowed: readonly string[], workersId: string): DrawnReach => {
  const replacements = replacementOperationsOf(workersId)
  const stations = [...new Map(listings.map((listing) => [listing.station, listing.stationTitle] as const)).entries()]
  return {
    stations: stations.map(([station, title]) => ({
      station, title,
      actions: listings.filter((listing) => listing.station === station).map(drawnActionOf(allowed, replacements)),
    })),
  }
}

/** A tick refused by an `if`: an operation no station lists, or one that names a grant resource. */
export const allowRefusalOf = (listings: readonly StationActionListing[], operation: string): string => {
  const listing = listings.find((each) => each.operation === operation)
  if (listing === undefined) return `No running station lists ${operation}.`
  return listing.grantResource === undefined ? "" : PER_RESOURCE(listing.grantResource)
}

/** The assistant's own reading of what it may call and what it proposes, one line each. */
export const reachProseOf = (listings: readonly StationActionListing[], allowed: readonly string[], workersId: string): string => {
  const replacements = replacementOperationsOf(workersId)
  const isCallable = (listing: StationActionListing): boolean => allowed.includes(listing.operation) || replacements.includes(listing.operation)
  const line = (listing: StationActionListing): string => `  ${listing.station} · ${listing.action} · ${clip(oneLine(listing.description), 160)}${listing.confirm === undefined ? "" : ` · asks confirmation (${listing.confirm})`}`
  const callable = listings.filter(isCallable)
  const proposable = listings.filter((listing) => !isCallable(listing) && listing.grantResource === undefined)
  return [
    "You may call these directly (your tool list shows them):", ...(callable.length === 0 ? ["  none"] : callable.map(line)),
    "Propose any of these with proposeAction {station, action, input, reason}; Brian's Take runs it as his own press:", ...(proposable.length === 0 ? ["  none"] : proposable.map(line)),
  ].join("\n")
}

/* ---------- day.json ---------- */

const isReachGrant = (value: unknown): value is ReachGrant =>
  isRecord(value) && boundedLine(value.sessionId, 200) && boundedLine(value.epoch, 128) && isStringArray(value.operations) && typeof value.isMinted === "boolean"

export const encodeReach = (reach: Reach) => ({ allowed: [...reach.allowed], grant: reach.grant === null ? null : { ...reach.grant, operations: [...reach.grant.operations] }, epochs: reach.epochs })

export const decodeReach = (value: unknown): Reach => {
  if (value === undefined) return NO_REACH
  if (!isRecord(value) || !isStringArray(value.allowed) || !(value.grant === null || isReachGrant(value.grant)) || !Number.isSafeInteger(value.epochs) || (value.epochs as number) < 0) {
    throw new Error("Day's assistant reach in day.json is not one: the ticked operations, the grant that carries them and its epoch count.")
  }
  return { allowed: [...value.allowed], grant: value.grant === null ? null : { ...value.grant, operations: [...value.grant.operations] }, epochs: value.epochs as number }
}
