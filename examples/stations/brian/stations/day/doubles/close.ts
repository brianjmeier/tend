import type { SessionSummary } from "tend"

import { grantEpochOf, type DoubleClaimBook, type DoubleSignal } from "./claims"
import { doubleFor } from "./dispatch"

/** Answer 3 (Brian, 2026-10-01): a double still holding an undecided claim at Back keeps its grant this long after Back, then the question waits on Brian. */
export const HANDOVER_GRACE_MS = 10 * 60_000

type ClosePorts = {
  readonly sessions: readonly SessionSummary[]
  /** When the epoch's window ended — Back, Day, or Night's hour; none while it is open. */
  closedAt(epoch: string): Promise<number | undefined>
  now(): number
  isOpen(epoch: string): Promise<boolean>
  wasSent(doubleId: string, claim: DoubleSignal): Promise<boolean>
  revoke(doubleId: string, epoch: string): Promise<void>
  markClosed(workerId: string, epoch: string): Promise<void>
}

const isWithinGrace = async (ports: ClosePorts, epoch: string): Promise<boolean> => {
  const closedAt = await ports.closedAt(epoch)
  return closedAt !== undefined && ports.now() < closedAt + HANDOVER_GRACE_MS
}

const epochKey = (workerId: string, epoch: string): string => JSON.stringify([workerId, epoch])

const hasUnfinishedMail = async (
  ports: ClosePorts,
  doubleId: string | undefined,
  claims: readonly DoubleSignal[],
  decided: ReadonlySet<string>,
): Promise<boolean> => {
  if (doubleId === undefined) return false
  for (const claim of claims) {
    if (!decided.has(claim.id) && await ports.wasSent(doubleId, claim)) return true
  }
  return false
}

/** Back admits no new claim. A present double with delivered mail keeps its
 * grant until handover, and never past Back + 10 minutes. An archived or moved double cannot finish that handover,
 * so Back revokes its remembered grant before closing the epoch — the window's
 * grant and each ticket claim's own. A claim is handed over once the double
 * accounted for it or its answer reached the worker (`answered`). */
export const closeDoubleEpochs = async (ports: ClosePorts, book: DoubleClaimBook, answered: ReadonlySet<string> = new Set()): Promise<void> => {
  const decided = new Set([...book.decisions.map((decision) => decision.claimId), ...answered])
  const closed = new Set(book.closedEpochs.map((entry) => epochKey(entry.workerId, entry.epoch)))
  const visited = new Set<string>()
  for (const claim of book.claims) {
    const key = epochKey(claim.sessionId, claim.epoch)
    if (visited.has(key) || closed.has(key) || await ports.isOpen(claim.epoch)) continue
    visited.add(key)
    const assigned = book.doubleSessions?.find((entry) => entry.workerId === claim.sessionId && entry.epoch === claim.epoch)?.doubleId
    const siblings = book.claims.filter((entry) => entry.sessionId === claim.sessionId && entry.epoch === claim.epoch)
    const knownDoubleIds = new Set([
      ...siblings.flatMap((entry) => entry.doubleId === undefined ? [] : [entry.doubleId]),
      ...book.decisions.filter((entry) => siblings.some((sibling) => sibling.id === entry.claimId)).map((entry) => entry.doubleId),
      ...(assigned === undefined ? [] : [assigned]),
    ])
    if (knownDoubleIds.size > 1) {
      throw new Error("Day's Worker epoch has conflicting double identities.")
    }
    const knownId = [...knownDoubleIds][0]
    const double = knownId === undefined ? doubleFor(ports.sessions, claim.sessionId) : ports.sessions.find((session) => session.id === knownId)
    const doubleId = knownId ?? double?.id
    if (doubleId === undefined && book.doubleSessions === undefined) {
      throw new Error("Day cannot identify a legacy double while it is archived; restore it so its epoch can close.")
    }
    if (double !== undefined && await isWithinGrace(ports, claim.epoch) && await hasUnfinishedMail(ports, doubleId, siblings, decided)) continue
    if (doubleId !== undefined) {
      for (const grantEpoch of new Set(siblings.map(grantEpochOf))) await ports.revoke(doubleId, grantEpoch)
    }
    await ports.markClosed(claim.sessionId, claim.epoch)
  }
}
