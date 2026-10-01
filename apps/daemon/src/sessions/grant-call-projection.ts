import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "../../../../packages/tend/src/index"
import type { StationCallSummary } from "../../../../packages/tend/src/handle"
import { isPersonCall, stationOfOperation, type GrantCall, type JournalEntry } from "./grant-journal"

export const grantCallPageSize = (asked: number | undefined): number => {
  if (asked === undefined) return 32
  if (!Number.isSafeInteger(asked) || asked < 1 || asked > 100) throw new Error("A grant-call page needs a limit from 1 to 100.")
  return asked
}

const summaryOf = (call: GrantCall, epoch: string): GrantCallSummary => ({
  id: call.id, grantId: call.grantId, epoch, sessionId: call.sessionId,
  operation: call.operation, resource: call.resource, at: call.at, outcome: call.outcome,
  inputHash: createHash("sha256").update(canonicalJson(call.input)).digest("hex"),
  ...(call.review === undefined ? {} : { review: { ...call.review } }),
})

const actionOf = (operation: string): string => operation.slice(`actions.${stationOfOperation(operation)}.`.length)

/** A call made to a station's own action, as that station reads it: who, which action, how it ended, the input's digest. */
export const stationCallSummaryOf = (call: JournalEntry): StationCallSummary => isPersonCall(call)
  ? { id: call.id, action: actionOf(call.operation), caller: { kind: "user" }, at: call.at, outcome: call.outcome, inputHash: call.inputHash }
  : { id: call.id, action: actionOf(call.operation), caller: { kind: "agent", sessionId: call.sessionId }, at: call.at, outcome: call.outcome,
    inputHash: createHash("sha256").update(canonicalJson(call.input)).digest("hex"), ...(call.review === undefined ? {} : { review: { ...call.review } }) }

/** Project only the already isolated page. Grant identity is immutable after
 * revoke or move; raw inputs never leave this daemon-side function. */
export const projectGrantCallPage = (
  calls: readonly GrantCall[],
  issuer: string,
  identity: (grantId: string) => { issuer: string; epoch: string } | undefined,
): GrantCallSummary[] => calls.map((call) => {
  const grant = identity(call.grantId)
  if (grant === undefined) throw new Error(`The grant-call journal references a missing grant: ${call.grantId}.`)
  if (grant.issuer !== issuer) throw new Error("The grant-call issuer index is inconsistent.")
  return summaryOf(call, grant.epoch)
})
