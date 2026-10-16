import type { StationHealth, StationHealthListing } from "../../tend/src/index"
import { isRecord } from "./wire-vocabulary"

const refused = (): never => { throw new Error("The station health listing was refused.") }
const text = (value: unknown): string => typeof value === "string" ? value : refused()
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused()
const textOrNull = (value: unknown): string | null => value === null ? null : text(value)

const decodeStationHealth = (value: unknown): StationHealth => {
  const station = record(value)
  return {
    stationId: text(station.stationId),
    title: text(station.title),
    destinationName: textOrNull(station.destinationName),
    activation: station.activation === null ? null : { fingerprint: text(record(station.activation).fingerprint) },
    conditions: list(station.conditions).map((entry) => {
      const condition = record(entry)
      return { kind: text(condition.kind), detail: text(condition.detail) }
    }),
    stack: list(station.stack).map(text),
  }
}

export const decodeStationHealthListing = (value: unknown): StationHealthListing => {
  const listing = record(value)
  return {
    hosts: list(listing.hosts).map((entry) => {
      const host = record(entry)
      if (typeof host.local !== "boolean") refused()
      return { machine: text(host.machine), local: host.local as boolean, stations: list(host.stations).map(decodeStationHealth) }
    }),
    unreachable: list(listing.unreachable).map((entry) => {
      const unreachable = record(entry)
      return { machineId: text(unreachable.machineId), detail: text(unreachable.detail) }
    }),
  }
}
