import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"

export type DoubleSignal = {
  readonly epoch: number
  readonly slot: string
  readonly sessionId: string
  readonly lifecycle: "resting" | "dialog-waiting"
  readonly signalAt: string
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

/** Pure claim transition. Publication freshness, AFK epoch, and signal time
 * gate claims; durable state suppresses repeated ticks and survives restarts. */
export const claimSignals = (
  book: DoubleClaimBook,
  feed: DayWorkerFeed,
  openEpoch: number | undefined,
): { readonly book: DoubleClaimBook; readonly added: readonly DoubleSignal[] } => {
  if (feed.status !== "fresh" || openEpoch === undefined) return { book, added: [] }
  const known = new Set(book.claims.map(claimKey))
  const retired = new Set(book.retiredSlots)
  const added: DoubleSignal[] = []
  const eligible = flattened(feed.workers)
  for (const worker of eligible) if (worker.lifecycle === "retired") retired.add(worker.slot)
  for (const worker of eligible) {
    const signal = signalOf(worker, openEpoch, retired)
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

const signalOf = (worker: DayWorkerLifecycleFact, epoch: number, retired: ReadonlySet<string>): DoubleSignal | undefined => {
  if (retired.has(worker.slot) || worker.sessionId === null || worker.signalAt === undefined) return undefined
  if (worker.lifecycle !== "resting" && worker.lifecycle !== "dialog-waiting") return undefined
  const signalTime = Date.parse(worker.signalAt)
  if (!Number.isFinite(signalTime) || signalTime <= epoch) return undefined
  return { epoch, slot: worker.slot, sessionId: worker.sessionId, lifecycle: worker.lifecycle, signalAt: worker.signalAt }
}

export const decodeDoubleClaimBook = (value: unknown): DoubleClaimBook => {
  if (typeof value !== "object" || value === null || !("claims" in value) || !Array.isArray(value.claims) ||
      !("retiredSlots" in value) || !Array.isArray(value.retiredSlots)) throw new Error("Day's double claims are malformed.")
  const claims = value.claims.map((claim): DoubleSignal => {
    if (typeof claim !== "object" || claim === null || !("epoch" in claim) || typeof claim.epoch !== "number" ||
        !("slot" in claim) || typeof claim.slot !== "string" || !("sessionId" in claim) || typeof claim.sessionId !== "string" ||
        !("lifecycle" in claim) || claim.lifecycle !== "resting" && claim.lifecycle !== "dialog-waiting" ||
        !("signalAt" in claim) || typeof claim.signalAt !== "string") throw new Error("Day's double claims are malformed.")
    return { epoch: claim.epoch, slot: claim.slot, sessionId: claim.sessionId, lifecycle: claim.lifecycle, signalAt: claim.signalAt }
  })
  if (!value.retiredSlots.every((slot) => typeof slot === "string")) throw new Error("Day's double claims are malformed.")
  return { claims, retiredSlots: [...value.retiredSlots] }
}
