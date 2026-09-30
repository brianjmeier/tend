import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "../../../../packages/tend/src/index"
import type { GrantCall } from "./grant-journal"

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
