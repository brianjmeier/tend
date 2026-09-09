/**
 * The `contexts.load` request behind New context… (CB-01), held where it
 * outlives the Settings page: local storage, the way the draft stash and
 * the pane tree are held. The daemon admits a request by its id and answers
 * a known id with the source it captured first — so an admitted request
 * whose answer never arrived (a dropped transport, a closed pane, a
 * restart) is recovered by sending the SAME id again, never by minting a
 * fresh create against the destination the first one already reserved.
 * A person who deliberately starts another copy keeps the earlier attempt
 * on record; nothing here classifies an error as a refusal.
 */

export type NewContextAttempt = {
  readonly requestId: string
  readonly directory: string
  readonly at: string
}

export type NewContextRecord = {
  /** The attempt the daemon has not confirmed; null when none is in hand. */
  readonly pending: NewContextAttempt | null
  /** Attempts a person set aside for a new one, newest last, bounded. */
  readonly earlier: readonly NewContextAttempt[]
}

export const NEW_CONTEXT_STORE_KEY = "tend.new-context"
const EARLIER_LIMIT = 8

export const EMPTY_NEW_CONTEXT_RECORD: NewContextRecord = { pending: null, earlier: [] }

const storageOf = (): Storage | undefined => (typeof window === "undefined" ? undefined : window.localStorage)

const isAttempt = (value: unknown): value is NewContextAttempt =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { requestId?: unknown }).requestId === "string" &&
  /^[A-Za-z0-9_-]{1,128}$/.test((value as { requestId: string }).requestId) &&
  typeof (value as { directory?: unknown }).directory === "string" &&
  typeof (value as { at?: unknown }).at === "string"

/** Shape-checked, the way the pane tree is read: take what matches, never crash. */
export const readNewContextRecord = (storage: Storage | undefined = storageOf()): NewContextRecord => {
  try {
    const raw = storage?.getItem(NEW_CONTEXT_STORE_KEY) ?? null
    if (raw === null) return EMPTY_NEW_CONTEXT_RECORD
    const parsed = JSON.parse(raw) as { pending?: unknown; earlier?: unknown }
    const pending = isAttempt(parsed.pending) ? parsed.pending : null
    const earlier = Array.isArray(parsed.earlier) ? parsed.earlier.filter(isAttempt).slice(-EARLIER_LIMIT) : []
    return { pending, earlier }
  } catch {
    return EMPTY_NEW_CONTEXT_RECORD
  }
}

export const writeNewContextRecord = (record: NewContextRecord, storage: Storage | undefined = storageOf()): void => {
  try {
    if (record.pending === null && record.earlier.length === 0) storage?.removeItem(NEW_CONTEXT_STORE_KEY)
    else storage?.setItem(NEW_CONTEXT_STORE_KEY, JSON.stringify(record))
  } catch {
    /* a full or absent storage only costs recovery across a restart */
  }
}

/** A new attempt: the pending one, if any, is set aside — kept, never lost. */
export const beginNewContext = (record: NewContextRecord, attempt: NewContextAttempt): NewContextRecord => ({
  pending: attempt,
  earlier: (record.pending === null ? record.earlier : [...record.earlier, record.pending]).slice(-EARLIER_LIMIT),
})

/** The daemon answered: the destination stands, so every attempt is over. */
export const settleNewContext = (): NewContextRecord => EMPTY_NEW_CONTEXT_RECORD

/** One `contexts.load` request id (the daemon's `^[A-Za-z0-9_-]+$`). */
export const newContextRequestId = (): string => `new-context-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
