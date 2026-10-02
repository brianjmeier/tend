// assistant-reach.ts — what Day's assistant may do beyond its own verbs (DAY-05, ADR 2026-10-01 one action seam): every station's agent-callable action, as `tend.stations.actions()` lists it, switched by Brian in Day's settings a group at a time, or one by one from a group's full list (DAY-08). Ticked ones ride one reviewed grant Day mints the assistant, beside Workers' station-replacement verbs it always holds (a replacement lands only behind Brian's press); Day's review lets a call through by an `if` while its action is still ticked. An unticked one stays a proposal — `proposeAction` — whose Take presses the owning station's own action as Brian, its confirmation asked first. A ticked action that names a grant resource is not pickable yet: its reach is per resource. The model writes words and reasons; everything here is an `if`. No Tend value; nothing here reaches node.

import type { StationActionListing } from "tend"

import { REPLACEMENT_VERBS, replacementOperationsOf } from "./lib/replacement-verbs"
import { boundedLine, isRecord, isStringArray } from "./lib/decode"
import { clip, oneLine } from "./lib/text"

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

/** What the assistant does whatever is switched below, in Brian's words (DAY-08): its brief's standing reach, never a list of operations. */
export const CAN_DO: readonly string[] = [
  "Read your day, your Goals, Backlog and every worker's conversation",
  "Message a worker; each message is checked before it goes",
  "Propose changes to your day; you take or drop each one",
  "Stage a change to a station's code; it lands only when you allow it",
  "Propose any other action for you to take, or call it directly once you switch it on below",
]

/** One action in a group's full list: its switch, or — with `held` — the short word standing where the switch would, because it is not Brian's to switch here. */
export type DrawnReachAction = { readonly operation: string; readonly title: string; readonly station: string; readonly isAllowed: boolean; readonly held: string }
/** A group switched as one (DAY-08): what it lets the assistant do, how many of the actions in its list are on — the one count it says — the operations its switch flips, and every action in it. A group none of whose actions Brian may switch wears `held` in the switch's place. */
export type DrawnReachGroup = { readonly id: string; readonly title: string; readonly headline: string; readonly held: string; readonly on: number; readonly operations: readonly string[]; readonly actions: readonly DrawnReachAction[] }
export type DrawnReach = { readonly canDo: readonly string[]; readonly groups: readonly DrawnReachGroup[] }

const ALWAYS = "Always"

type Listed = { readonly listing: StationActionListing; readonly dayId: string; readonly replacements: readonly string[] }

const isReplacementListing = ({ listing, replacements }: Listed): boolean => replacements.includes(listing.operation)
const isOutside = (listed: Listed): boolean => listed.listing.effect !== undefined && !isReplacementListing(listed)
const isDays = (listed: Listed): boolean => listed.listing.station === listed.dayId && !isOutside(listed)
const isElsewhere = (listed: Listed): boolean => !isDays(listed) && !isOutside(listed) && !isReplacementListing(listed)

/* Brian, DAY-08: a few groups that mean something, in this order; every listed action falls in exactly one. */
const GROUPS: readonly { readonly id: string; readonly title: string; readonly headline: string; readonly holds: (listed: Listed) => boolean }[] = [
  { id: "day", title: "Change your day", headline: "Cut, move and drop blocks, Later rows and Goals without asking", holds: isDays },
  { id: "stations", title: "Act in other stations", headline: "Press other stations' actions inside Tend without asking", holds: isElsewhere },
  { id: "outside", title: "Reach outside Tend or delete", headline: "Each call is checked first, then runs without asking", holds: isOutside },
  { id: "code", title: "Change a station's code", headline: "It lands only when you allow it", holds: isReplacementListing },
]

const titleOfListing = (listing: StationActionListing): string => listing.title ?? listing.action

/* DAY-05 answer 2: an action granted per item is held by nobody until its station offers it; here it says only who grants it. */
const grantedByOf = (listing: StationActionListing): string => `Granted by ${listing.stationTitle}`

/* DAY-07: Day's grant does not reach another machine yet, so an action there is the assistant's proposal only. A listing without `runsOn` (an older daemon) runs here. */
const hostOf = (listing: StationActionListing): string | null => typeof listing.runsOn === "object" ? listing.runsOn.host : null
const elsewhereOf = (host: string): string => `Runs on ${host} — proposals only for now`

const heldOf = (listed: Listed): string => {
  const host = hostOf(listed.listing)
  if (host !== null) return elsewhereOf(host)
  if (isReplacementListing(listed)) return ALWAYS
  return listed.listing.grantResource === undefined ? "" : grantedByOf(listed.listing)
}

const drawnActionOf = (allowed: readonly string[]) => (listed: Listed): DrawnReachAction => {
  const held = heldOf(listed)
  const { listing } = listed
  return { operation: listing.operation, title: clip(oneLine(titleOfListing(listing)), 80), station: listing.stationTitle, isAllowed: held === ALWAYS || (held === "" && allowed.includes(listing.operation)), held }
}

const isSwitchable = (action: DrawnReachAction): boolean => action.held === ""

/** Every station's agent-callable actions in the groups Brian switches, each group's on count and full list; a group with nothing listed is left out. */
export const drawnReachOf = (listings: readonly StationActionListing[], allowed: readonly string[], ids: { readonly dayId: string; readonly workersId: string }): DrawnReach => {
  const replacements = replacementOperationsOf(ids.workersId)
  const listed = listings.map((listing): Listed => ({ listing, dayId: ids.dayId, replacements }))
  const groups = GROUPS.map((group) => ({ group, actions: listed.filter(group.holds).map(drawnActionOf(allowed)) })).filter(({ actions }) => actions.length > 0)
  return {
    canDo: CAN_DO,
    groups: groups.map(({ group, actions }) => {
      const switchable = actions.filter(isSwitchable)
      return {
        id: group.id, title: group.title, headline: group.headline,
        held: switchable.length === 0 ? actions[0]!.held : "",
        on: actions.filter((action) => action.isAllowed).length,
        operations: switchable.map((action) => action.operation),
        actions,
      }
    }),
  }
}

/** A switch refused by an `if`: an operation no station lists, one on another machine, or one its station grants per item. */
export const allowRefusalOf = (listings: readonly StationActionListing[], operation: string): string => {
  const listing = listings.find((each) => each.operation === operation)
  if (listing === undefined) return `No running station lists ${operation}.`
  const host = hostOf(listing)
  if (host !== null) return `${titleOfListing(listing)}: ${elsewhereOf(host).toLowerCase()}.`
  return listing.grantResource === undefined ? "" : `${titleOfListing(listing)}: ${grantedByOf(listing).toLowerCase()}, not here.`
}

/** Switching several at once, as a group's switch does. */
export const allowedAfterAll = (allowed: readonly string[], operations: readonly string[], isAllowed: boolean): string[] =>
  operations.reduce((current, operation) => allowedAfter(current, operation, isAllowed), [...allowed])

/** The assistant's own reading of what it may call and what it proposes, one line each. */
export const reachProseOf = (listings: readonly StationActionListing[], allowed: readonly string[], workersId: string): string => {
  const replacements = replacementOperationsOf(workersId)
  const isCallable = (listing: StationActionListing): boolean => hostOf(listing) === null && (allowed.includes(listing.operation) || replacements.includes(listing.operation))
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
