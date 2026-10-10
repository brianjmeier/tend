import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { isRemoteMachineId } from "./machine-id"

export const REMOTE_OWNERSHIP_FILENAME = "remote-station-ownership-v1.json"
const MAXIMUM_OWNERSHIPS = 1_024
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

export type RemoteStationOwnership = {
  readonly stationId: string
  readonly machineId: string
  readonly host: string
  readonly sourceDirectory: string
  readonly sourceName: string
  readonly fingerprint: string
  readonly title: string
  readonly terminalId: string
  readonly confirmed: boolean
  readonly suspended?: true
}

export const invalidLedger = (): never => {
  throw new Error("The remote station ownership ledger is invalid.")
}

const decodeEntry = (value: unknown): RemoteStationOwnership => {
  if (!isRecord(value)) invalidLedger()
  const entry = value as Record<string, unknown>
  const keys = [
      "stationId",
      "machineId",
      "host",
      "sourceDirectory",
      "sourceName",
      "fingerprint",
      "title",
      "terminalId",
      "confirmed",
      ...(entry.suspended === undefined ? [] : ["suspended"]),
    ]
  if (
    !hasExactKeys(entry, keys) ||
    typeof entry.stationId !== "string" ||
    !NAME.test(entry.stationId) ||
    !isRemoteMachineId(entry.machineId) ||
    typeof entry.host !== "string" ||
    entry.host.length === 0 ||
    entry.host.length > 512 ||
    /[\0\r\n]/.test(entry.host) ||
    typeof entry.sourceDirectory !== "string" ||
    !entry.sourceDirectory.startsWith("/") ||
    entry.sourceDirectory.length > 4_096 ||
    /[\0\r\n]/.test(entry.sourceDirectory) ||
    typeof entry.sourceName !== "string" ||
    entry.sourceName.length === 0 ||
    entry.sourceName.length > 255 ||
    entry.sourceName === "." ||
    entry.sourceName === ".." ||
    /[\/\0\r\n]/.test(entry.sourceName) ||
    typeof entry.fingerprint !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(entry.fingerprint) ||
    typeof entry.title !== "string" ||
    entry.title.length === 0 ||
    entry.title.length > 80 ||
    entry.title !== entry.title.trim() ||
    /[\r\n]/.test(entry.title) ||
    typeof entry.terminalId !== "string" ||
    !NAME.test(entry.terminalId) ||
    typeof entry.confirmed !== "boolean" ||
    (entry.suspended !== undefined && entry.suspended !== true)
  ) {
    invalidLedger()
  }
  return entry as unknown as RemoteStationOwnership
}

export const decodeRemoteOwnershipLedger = (source: string): RemoteStationOwnership[] => {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    invalidLedger()
  }
  if (!isRecord(value)) invalidLedger()
  const document = value as Record<string, unknown>
  if (
    !hasExactKeys(document, ["version", "stations"]) ||
    document.version !== 1 ||
    !Array.isArray(document.stations) ||
    document.stations.length > MAXIMUM_OWNERSHIPS
  ) invalidLedger()
  const stations = (document.stations as unknown[]).map(decodeEntry)
  if (
    new Set(stations.map(({ stationId }) => stationId)).size !== stations.length ||
    new Set(stations.map(({ sourceName }) => sourceName)).size !== stations.length
  ) {
    invalidLedger()
  }
  return stations
}
