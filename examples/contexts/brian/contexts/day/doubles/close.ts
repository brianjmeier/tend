import type { SessionSummary } from "tend"

import type { DoubleClaimBook, DoubleSignal } from "./claims"
import { doubleFor } from "./dispatch"

type ClosePorts = {
  readonly sessions: readonly SessionSummary[]
  isOpen(epoch: string): Promise<boolean>
  wasSent(doubleId: string, claim: DoubleSignal): Promise<boolean>
  revoke(doubleId: string, epoch: string): Promise<void>
  markClosed(workerId: string, epoch: string): Promise<void>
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
 * grant until handover. An archived or moved double cannot finish that handover,
 * so Back revokes its remembered grant before closing the epoch. */
export const closeDoubleEpochs = async (ports: ClosePorts, book: DoubleClaimBook): Promise<void> => {
  const decided = new Set(book.decisions.map((decision) => decision.claimId))
  const closed = new Set(book.closedEpochs.map((entry) => epochKey(entry.workerId, entry.epoch)))
  const visited = new Set<string>()
  for (const claim of book.claims) {
    const key = epochKey(claim.sessionId, claim.epoch)
    if (visited.has(key) || closed.has(key) || await ports.isOpen(claim.epoch)) continue
    visited.add(key)
    const double = doubleFor(ports.sessions, claim.sessionId)
    const siblings = book.claims.filter((entry) => entry.sessionId === claim.sessionId && entry.epoch === claim.epoch)
    const knownDoubleIds = new Set([...siblings.flatMap((entry) => entry.doubleId === undefined ? [] : [entry.doubleId]),
      ...book.decisions.filter((entry) => siblings.some((sibling) => sibling.id === entry.claimId)).map((entry) => entry.doubleId)])
    if (knownDoubleIds.size > 1 || double !== undefined && knownDoubleIds.size > 0 && !knownDoubleIds.has(double.id)) {
      throw new Error("Day's Worker epoch has conflicting double identities.")
    }
    const doubleId = double?.id ?? [...knownDoubleIds][0]
    if (double !== undefined && await hasUnfinishedMail(ports, doubleId, siblings, decided)) continue
    if (doubleId !== undefined) await ports.revoke(doubleId, claim.epoch)
    await ports.markClosed(claim.sessionId, claim.epoch)
  }
}
