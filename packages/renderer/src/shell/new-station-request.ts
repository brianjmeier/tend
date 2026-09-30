/**
 * The `stations.load` request behind New station… (CB-01), held where it
 * outlives the Settings page: local storage, the way the draft stash and
 * the pane tree are held. The daemon admits a request by its id and answers
 * a known id with the source it captured first — so an admitted request
 * whose answer never arrived (a dropped transport, a closed pane, a
 * restart) is recovered by sending the SAME id again, never by minting a
 * fresh create against the destination the first one already reserved.
 *
 * Two rules follow. A request is written here BEFORE it is sent, and a
 * request that could not be written is not sent: an id that lives only in
 * a page's state is exactly the recovery a restart loses. And no unresolved
 * request is ever evicted to admit another: every attempt stays on record,
 * retryable under its own id and directory, until a receipt settles the
 * destination — at capacity a new attempt is refused, never an old one
 * dropped. Nothing here classifies an error as a refusal.
 */

export type NewStationAttempt = {
  readonly requestId: string
  readonly directory: string
  readonly at: string
}

export type NewStationRecord = {
  /** The attempt the daemon has not confirmed; null when none is in hand. */
  readonly pending: NewStationAttempt | null
  /** Attempts a person set aside for a new one — unresolved, kept whole, oldest first. */
  readonly earlier: readonly NewStationAttempt[]
}

export const NEW_STATION_STORE_KEY = "tend.new-station"
/** Where a build before the station rename kept the same record: read until
 *  the next write moves it, so no unresolved attempt is dropped. */
const PRE_RENAME_STORE_KEY = "tend.new-context"
/** How many unresolved attempts the record holds before a new one is refused. */
export const NEW_STATION_CAPACITY = 8

export const EMPTY_NEW_STATION_RECORD: NewStationRecord = { pending: null, earlier: [] }

const storageOf = (): Storage | undefined => (typeof window === "undefined" ? undefined : window.localStorage)

const isAttempt = (value: unknown): value is NewStationAttempt =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { requestId?: unknown }).requestId === "string" &&
  /^[A-Za-z0-9_-]{1,128}$/.test((value as { requestId: string }).requestId) &&
  typeof (value as { directory?: unknown }).directory === "string" &&
  typeof (value as { at?: unknown }).at === "string"

/** Shape-checked, the way the pane tree is read: take what matches, never
 *  crash — and never trim: an attempt on disk is an attempt on record. */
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

/** True when the record is on disk; false when the storage refused it (a
 *  full quota, no storage at all) — the caller must not send a request the
 *  record does not hold. */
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

/** Every unresolved attempt the record holds, oldest first, the pending one last. */
export const unresolvedNewStationAttempts = (record: NewStationRecord): readonly NewStationAttempt[] =>
  record.pending === null ? record.earlier : [...record.earlier, record.pending]

/** A new attempt: the pending one, if any, is set aside — kept, never lost.
 *  At capacity the new attempt is refused; no unresolved request is evicted. */
export const beginNewStation = (
  record: NewStationRecord,
  attempt: NewStationAttempt,
): { readonly kind: "admitted"; readonly record: NewStationRecord } | { readonly kind: "at-capacity"; readonly unresolved: number } => {
  const unresolved = unresolvedNewStationAttempts(record)
  if (unresolved.length >= NEW_STATION_CAPACITY) return { kind: "at-capacity", unresolved: unresolved.length }
  return { kind: "admitted", record: { pending: attempt, earlier: unresolved } }
}

/** The daemon answered: the destination stands, so every attempt is over. */
export const settleNewStation = (): NewStationRecord => EMPTY_NEW_STATION_RECORD

/** One `stations.load` request id (the daemon's `^[A-Za-z0-9_-]+$`). */
export const newStationRequestId = (): string => `new-station-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
