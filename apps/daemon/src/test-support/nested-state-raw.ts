import { STATE_DOCUMENT_SCHEMA_VERSION } from "../state/state-document-version"

type RawTendy = { readonly stationId: string; readonly session: unknown }

const NESTED_SCHEMA_VERSION = STATE_DOCUMENT_SCHEMA_VERSION - 1

export const nestedFile = (text: string): string => {
  const raw = JSON.parse(text) as Record<string, unknown>
  const tendies = raw.tendies as readonly RawTendy[]
  const nestStation = (station: Record<string, unknown>) => ({
    ...station,
    sessions: tendies.filter((tendy) => tendy.stationId === station.id).map((tendy) => tendy.session),
  })
  const nested = Object.fromEntries(Object.entries(raw).flatMap(([key, value]): [string, unknown][] => {
    if (key === "tendies") return []
    if (key === "stations") return [[key, (value as Record<string, unknown>[]).map(nestStation)]]
    if (key === "schemaVersion") return [[key, Math.min(value as number, NESTED_SCHEMA_VERSION)]]
    return [[key, value]]
  }))
  return JSON.stringify(nested)
}
