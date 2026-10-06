
import type { StationActionListing } from "../../../../packages/tend/src/handle"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import type { ActionTool } from "../stations/station-hosting"

export const STATION_ACTIONS_PROCEDURE = "stations.actions"

const REQUIRED = ["station", "stationTitle", "action", "operation", "description", "access", "delegable", "runsOn"] as const
const OPTIONAL = ["title", "grantResource", "confirm", "effect"] as const

const isLine = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 4096

const isListing = (value: unknown): value is StationActionListing => {
  if (!isRecord(value)) return false
  const keys = [...REQUIRED, ...OPTIONAL.filter((key) => value[key] !== undefined)]
  return hasExactKeys(value, keys) &&
    isLine(value.station) && isLine(value.stationTitle) && isLine(value.action) && isLine(value.description) &&
    value.operation === `actions.${value.station}.${value.action}` &&
    (value.access === "all" || value.access === "user" || value.access === "station") &&
    typeof value.delegable === "boolean" &&
    value.runsOn === "here" &&
    (value.title === undefined || isLine(value.title)) &&
    (value.grantResource === undefined || isLine(value.grantResource)) &&
    (value.confirm === undefined || isLine(value.confirm)) &&
    (value.effect === undefined || value.effect === "outside" || value.effect === "deletes")
}

export const decodeStationActions = (value: unknown): StationActionListing[] => {
  if (!isRecord(value) || !hasExactKeys(value, ["actions"]) || !Array.isArray(value.actions) || !value.actions.every(isListing)) {
    throw new Error("The remote stations.actions response was refused.")
  }
  return value.actions
}

export const listingsFromMachine = (
  listings: readonly StationActionListing[],
  owned: ReadonlyMap<string, string>,
): StationActionListing[] =>
  listings.flatMap((listing) => {
    const host = owned.get(listing.station)
    return host === undefined ? [] : [{ ...listing, runsOn: { host } }]
  })

export const remoteAgentActionTools = (
  value: unknown,
  listings: readonly StationActionListing[],
): ActionTool[] => {
  if (!isRecord(value) || !hasExactKeys(value, ["tools"]) || !Array.isArray(value.tools)) {
    throw new Error("The remote tools response was refused.")
  }
  const tools = new Map<string, Pick<ActionTool, "name" | "description" | "input">>()
  for (const tool of value.tools) {
    if (!isRecord(tool) || !hasExactKeys(tool, ["name", "description", "input"]) ||
      !isLine(tool.name) || typeof tool.description !== "string" || !isRecord(tool.input) || tool.input.type !== "object" || tools.has(tool.name)) {
      throw new Error("The remote tools response was refused.")
    }
    tools.set(tool.name, { name: tool.name, description: tool.description, input: tool.input })
  }
  const seen = new Set<string>()
  return listings.flatMap((listing) => {
    if (seen.has(listing.operation)) throw new Error("The remote action metadata was refused.")
    seen.add(listing.operation)
    if (listing.access !== "all" && !listing.delegable) return []
    const tool = tools.get(listing.operation)
    return tool === undefined ? [] : [{
      ...tool,
      grantFor: listing.access === "all" ? "session" : "user",
      ...(listing.grantResource === undefined ? {} : { grantResource: listing.grantResource }),
    }]
  })
}
