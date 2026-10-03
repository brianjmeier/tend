
import type { StationActionListing } from "tend"

import { REPLACEMENT_VERBS, replacementOperationsOf } from "./lib/replacement-verbs"
import { boundedLine, isRecord, isStringArray } from "./lib/decode"
import { clip, oneLine } from "./lib/text"

export type ReachGrant = { sessionId: string; epoch: string; operations: string[]; isMinted: boolean }

export type Reach = { allowed: string[]; grant: ReachGrant | null; epochs: number }
export const NO_REACH: Reach = { allowed: [], grant: null, epochs: 0 }

export const reachEpochOf = (n: number): string => `assistant-reach-${n}`

const sorted = (values: readonly string[]): string[] => [...new Set(values)].sort()

export const reachOperationsOf = (allowed: readonly string[], workersId: string): string[] => sorted([...replacementOperationsOf(workersId), ...allowed])

const sameList = (left: readonly string[], right: readonly string[]): boolean => left.length === right.length && left.every((each, index) => each === right[index])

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

export const isWithinReach = (reach: Reach, workersId: string, call: { epoch: string; operation: string }): boolean =>
  reach.grant !== null && reach.grant.epoch === call.epoch &&
  (replacementOperationsOf(workersId).includes(call.operation) || reach.allowed.includes(call.operation))

export const isJudgedAct = (listings: readonly StationActionListing[], operation: string): boolean => {
  const listing = listings.find((each) => each.operation === operation)
  return listing === undefined ? !isReplacement(operation) : listing.effect !== undefined
}

const isReplacement = (operation: string): boolean => REPLACEMENT_VERBS.some((verb) => operation.endsWith(`.${verb}`))

export const allowedAfter = (allowed: readonly string[], operation: string, isAllowed: boolean): string[] =>
  sorted(isAllowed ? [...allowed, operation] : allowed.filter((each) => each !== operation))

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


export const CAN_DO: readonly string[] = [
  "Read your day, your Goals, Backlog and every worker's conversation",
  "Message a worker; each message is checked before it goes",
  "Propose changes to your day; you take or drop each one",
  "Stage a change to a station's code; it lands only when you allow it",
  "Propose any other action for you to take, or call it directly once you switch it on below",
]

export type DrawnReachAction = { readonly operation: string; readonly title: string; readonly station: string; readonly isAllowed: boolean; readonly held: string }
export type DrawnReachGroup = { readonly id: string; readonly title: string; readonly headline: string; readonly held: string; readonly on: number; readonly operations: readonly string[]; readonly actions: readonly DrawnReachAction[] }
export type DrawnReach = { readonly canDo: readonly string[]; readonly groups: readonly DrawnReachGroup[] }

const ALWAYS = "Always"

type Listed = { readonly listing: StationActionListing; readonly dayId: string; readonly replacements: readonly string[] }

const isReplacementListing = ({ listing, replacements }: Listed): boolean => replacements.includes(listing.operation)
const isOutside = (listed: Listed): boolean => listed.listing.effect !== undefined && !isReplacementListing(listed)
const isDays = (listed: Listed): boolean => listed.listing.station === listed.dayId && !isOutside(listed)
const isElsewhere = (listed: Listed): boolean => !isDays(listed) && !isOutside(listed) && !isReplacementListing(listed)

const GROUPS: readonly { readonly id: string; readonly title: string; readonly headline: string; readonly holds: (listed: Listed) => boolean }[] = [
  { id: "day", title: "Change your day", headline: "Cut, move and drop blocks, Later rows and Goals without asking", holds: isDays },
  { id: "stations", title: "Act in other stations", headline: "Press other stations' actions inside Tend without asking", holds: isElsewhere },
  { id: "outside", title: "Reach outside Tend or delete", headline: "Each call is checked first, then runs without asking", holds: isOutside },
  { id: "code", title: "Change a station's code", headline: "It lands only when you allow it", holds: isReplacementListing },
]

const titleOfListing = (listing: StationActionListing): string => listing.title ?? listing.action

const grantedByOf = (listing: StationActionListing): string => `Granted by ${listing.stationTitle}`

const heldOf = (listed: Listed): string => {
  if (isReplacementListing(listed)) return ALWAYS
  return listed.listing.grantResource === undefined ? "" : grantedByOf(listed.listing)
}

const drawnActionOf = (allowed: readonly string[]) => (listed: Listed): DrawnReachAction => {
  const held = heldOf(listed)
  const { listing } = listed
  return { operation: listing.operation, title: clip(oneLine(titleOfListing(listing)), 80), station: listing.stationTitle, isAllowed: held === ALWAYS || (held === "" && allowed.includes(listing.operation)), held }
}

const isSwitchable = (action: DrawnReachAction): boolean => action.held === ""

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

export const allowRefusalOf = (listings: readonly StationActionListing[], operation: string): string => {
  const listing = listings.find((each) => each.operation === operation)
  if (listing === undefined) return `No running station lists ${operation}.`
  return listing.grantResource === undefined ? "" : `${titleOfListing(listing)}: ${grantedByOf(listing).toLowerCase()}, not here.`
}

export const allowedAfterAll = (allowed: readonly string[], operations: readonly string[], isAllowed: boolean): string[] =>
  operations.reduce((current, operation) => allowedAfter(current, operation, isAllowed), [...allowed])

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
