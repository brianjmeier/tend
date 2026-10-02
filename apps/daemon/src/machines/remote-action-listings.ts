/** `tend.stations.actions` across the link (DAY-07): what each machine this
 *  daemon reads hosts, as that machine lists it. The read crosses the link;
 *  the hosting daemon stays authoritative for its own declarations. */

import type { StationActionListing } from "../../../../packages/tend/src/handle"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

/** The daemon read a reading daemon asks each machine: that daemon's own stations' listings. */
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

/** A hosting daemon's answer, held to the listing shape: its own stations, each `runsOn: "here"` where it stands. */
export const decodeStationActions = (value: unknown): StationActionListing[] => {
  if (!isRecord(value) || !hasExactKeys(value, ["actions"]) || !Array.isArray(value.actions) || !value.actions.every(isListing)) {
    throw new Error("The remote stations.actions response was refused.")
  }
  return value.actions
}

/** One machine's listings as the reading daemon tells them: only the stations
 *  this daemon's ownership places on that machine, each naming the host its
 *  declaration names. */
export const listingsFromMachine = (
  listings: readonly StationActionListing[],
  owned: ReadonlyMap<string, string>,
): StationActionListing[] =>
  listings.flatMap((listing) => {
    const host = owned.get(listing.station)
    return host === undefined ? [] : [{ ...listing, runsOn: { host } }]
  })
