import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallsAnswer, type GrantCallsInput, type GrantCallSummary } from "../../../../packages/tend/src/index"
import type { GrantCall } from "./grant-journal"
import type { SessionGrant } from "./grant-store"

const pageSize = (asked: number | undefined): number => {
  if (asked === undefined) return 32
  if (!Number.isSafeInteger(asked) || asked < 1 || asked > 100) throw new Error("A grant-call page needs a limit from 1 to 100.")
  return asked
}

const summaryOf = (call: GrantCall, grant: SessionGrant): GrantCallSummary => ({
  id: call.id, grantId: call.grantId, epoch: grant.epoch, sessionId: call.sessionId,
  operation: call.operation, resource: call.resource, at: call.at, outcome: call.outcome,
  inputHash: createHash("sha256").update(canonicalJson(call.input)).digest("hex"),
})

/** Join only grants actually issued by this context, in durable admission
 * order. A missing grant makes the private journal inconsistent and refuses. */
export const issuedGrantCalls = (
  grants: readonly SessionGrant[],
  calls: readonly GrantCall[],
  issuer: string,
  input: GrantCallsInput,
): GrantCallsAnswer => {
  const byId = new Map(grants.map((grant) => [grant.id, grant]))
  const own: GrantCallSummary[] = calls.flatMap((call) => {
    const grant = byId.get(call.grantId)
    if (grant === undefined) throw new Error(`The grant-call journal references a missing grant: ${call.grantId}.`)
    return grant.issuer === issuer ? [summaryOf(call, grant)] : []
  })
  const after = input.after === undefined ? -1 : own.findIndex((call) => call.id === input.after)
  if (input.after !== undefined && after < 0) throw new Error("The issuer has an unknown grant-call cursor.")
  const limit = pageSize(input.limit)
  const page = own.slice(after + 1, after + 1 + limit)
  const next = after + 1 + page.length < own.length ? page.at(-1)!.id : null
  return { calls: page, next }
}
