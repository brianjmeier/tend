import { REQUEST_ID_PATTERN } from "../../../tend/src/catalogue"


export type NewStationAttempt = {
  readonly requestId: string
  readonly directory: string
  readonly at: string
}

export type NewStationRecord = {
  readonly pending: NewStationAttempt | null
  readonly earlier: readonly NewStationAttempt[]
}

export const NEW_STATION_STORE_KEY = "tend.new-station"
const PRE_RENAME_STORE_KEY = "tend.new-context"
export const NEW_STATION_CAPACITY = 8

export const EMPTY_NEW_STATION_RECORD: NewStationRecord = { pending: null, earlier: [] }

const storageOf = (): Storage | undefined => (typeof window === "undefined" ? undefined : window.localStorage)

const isAttempt = (value: unknown): value is NewStationAttempt =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { requestId?: unknown }).requestId === "string" &&
  REQUEST_ID_PATTERN.test((value as { requestId: string }).requestId) &&
  typeof (value as { directory?: unknown }).directory === "string" &&
  typeof (value as { at?: unknown }).at === "string"

export const readNewStationRecord = (storage: Storage | undefined = storageOf()): NewStationRecord => {
  try {
    const raw = storage?.getItem(NEW_STATION_STORE_KEY) ?? storage?.getItem(PRE_RENAME_STORE_KEY) ?? null
    if (raw === null) return EMPTY_NEW_STATION_RECORD
    const parsed = JSON.parse(raw) as { pending?: unknown; earlier?: unknown }
    const pending = isAttempt(parsed.pending) ? parsed.pending : null
    const earlier = Array.isArray(parsed.earlier) ? parsed.earlier.filter(isAttempt) : []
    return { pending, earlier }
  } catch {
    return EMPTY_NEW_STATION_RECORD
  }
}

export const writeNewStationRecord = (record: NewStationRecord, storage: Storage | undefined = storageOf()): boolean => {
  if (storage === undefined) return false
  try {
    if (record.pending === null && record.earlier.length === 0) storage.removeItem(NEW_STATION_STORE_KEY)
    else storage.setItem(NEW_STATION_STORE_KEY, JSON.stringify(record))
    storage.removeItem(PRE_RENAME_STORE_KEY)
    return true
  } catch {
    return false
  }
}

export const unresolvedNewStationAttempts = (record: NewStationRecord): readonly NewStationAttempt[] =>
  record.pending === null ? record.earlier : [...record.earlier, record.pending]

export const beginNewStation = (
  record: NewStationRecord,
  attempt: NewStationAttempt,
): { readonly kind: "admitted"; readonly record: NewStationRecord } | { readonly kind: "at-capacity"; readonly unresolved: number } => {
  const unresolved = unresolvedNewStationAttempts(record)
  if (unresolved.length >= NEW_STATION_CAPACITY) return { kind: "at-capacity", unresolved: unresolved.length }
  return { kind: "admitted", record: { pending: attempt, earlier: unresolved } }
}

export const settleNewStation = (): NewStationRecord => EMPTY_NEW_STATION_RECORD

export const newStationRequestId = (mint: () => string): string => `new-station-${mint()}`
