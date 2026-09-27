import type { AfkWindow } from "../afk"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"

export type DoubleSignal = {
  /** Fresh authority generation, distinct even when AFK restarts in one ms. */
  readonly epoch: string
  readonly slot: string
  readonly sessionId: string
  readonly lifecycle: "resting" | "dialog-waiting"
  readonly signalAt: string
  /** Committed with the claim so a retry says identical words after a reload. */
  readonly mailBody: string
}

export type DoubleClaimBook = {
  readonly claims: readonly DoubleSignal[]
  readonly retiredSlots: readonly string[]
}

export const EMPTY_DOUBLE_CLAIMS: DoubleClaimBook = { claims: [], retiredSlots: [] }

const flattened = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  facts.flatMap((fact) => [fact, ...flattened(fact.children)])

const claimKey = (claim: DoubleSignal): string =>
  JSON.stringify([claim.epoch, claim.sessionId, claim.lifecycle, claim.signalAt])

const mailBodyFor = (signal: Pick<DoubleSignal, "sessionId" | "lifecycle" | "signalAt">): string =>
  `Worker ${signal.sessionId} became ${signal.lifecycle} at ${signal.signalAt}. Read what changed, decide under your mandate, and file one decision for this signal.`

/** Pure claim transition. Publication freshness, AFK epoch, and signal time
 * gate claims; durable state suppresses repeated ticks and survives restarts. */
export const claimSignals = (
  book: DoubleClaimBook,
  feed: DayWorkerFeed,
  openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined,
): { readonly book: DoubleClaimBook; readonly added: readonly DoubleSignal[] } => {
  if (feed.status !== "fresh" || openWindow === undefined) return { book, added: [] }
  const known = new Set(book.claims.map(claimKey))
  const retired = new Set(book.retiredSlots)
  const added: DoubleSignal[] = []
  const eligible = flattened(feed.workers)
  for (const worker of eligible) if (worker.lifecycle === "retired") retired.add(worker.slot)
  for (const worker of eligible) {
    const signal = signalOf(worker, openWindow, retired)
    if (signal === undefined || known.has(claimKey(signal))) continue
    known.add(claimKey(signal))
    added.push(signal)
  }
  if (added.length === 0 && retired.size === book.retiredSlots.length) return { book, added }
  return {
    book: { claims: [...book.claims, ...added], retiredSlots: [...retired] },
    added,
  }
}

const signalOf = (worker: DayWorkerLifecycleFact, window: Pick<AfkWindow, "epoch" | "from">, retired: ReadonlySet<string>): DoubleSignal | undefined => {
  if (retired.has(worker.slot) || worker.sessionId === null || worker.signalAt === undefined) return undefined
  if (worker.lifecycle !== "resting" && worker.lifecycle !== "dialog-waiting") return undefined
  const signalTime = Date.parse(worker.signalAt)
  if (!Number.isFinite(signalTime) || signalTime <= window.from) return undefined
  const signal = { epoch: window.epoch, slot: worker.slot, sessionId: worker.sessionId, lifecycle: worker.lifecycle, signalAt: worker.signalAt }
  return { ...signal, mailBody: mailBodyFor(signal) }
}

const claimEpochOf = (value: unknown): string => {
  if (typeof value === "string" && value.length > 0 && value.length <= 128) return value
  if (typeof value === "number" && Number.isFinite(value)) return `legacy-${value.toString(36)}`
  throw new Error("Day's double claims are malformed.")
}

export const decodeDoubleClaimBook = (value: unknown): DoubleClaimBook => {
  if (typeof value !== "object" || value === null || !("claims" in value) || !Array.isArray(value.claims) ||
      !("retiredSlots" in value) || !Array.isArray(value.retiredSlots)) throw new Error("Day's double claims are malformed.")
  const claims = value.claims.map((claim): DoubleSignal => {
    if (typeof claim !== "object" || claim === null || !("epoch" in claim) ||
        !("slot" in claim) || typeof claim.slot !== "string" || !("sessionId" in claim) || typeof claim.sessionId !== "string" ||
        !("lifecycle" in claim) || claim.lifecycle !== "resting" && claim.lifecycle !== "dialog-waiting" ||
        !("signalAt" in claim) || typeof claim.signalAt !== "string" ||
        ("mailBody" in claim && (typeof claim.mailBody !== "string" || claim.mailBody.length === 0 || claim.mailBody.length > 1024))) throw new Error("Day's double claims are malformed.")
    const signal = { epoch: claimEpochOf(claim.epoch), slot: claim.slot, sessionId: claim.sessionId, lifecycle: claim.lifecycle, signalAt: claim.signalAt }
    return { ...signal, mailBody: "mailBody" in claim ? claim.mailBody as string : mailBodyFor(signal) }
  })
  if (!value.retiredSlots.every((slot) => typeof slot === "string")) throw new Error("Day's double claims are malformed.")
  return { claims, retiredSlots: [...value.retiredSlots] }
}
