// withdraw.ts — how Backlog answers `withdraw-ticket`: only the one station whose undo it carries (Day) asks, and only for a ticket the filed record says Backlog filed for that station; the ticket is removed from the source once, the spec conversation on it closed, and the answer names it. Asked again, it answers the same and removes nothing twice. Imports filed, lib/published-items, lib/request-pass.

import type { ContextRequest } from "tend"

import type { FiledRecord } from "./filed"
import { decodeWithdrawTicket, type Withdrawn } from "./lib/published-items"
import type { Answer } from "./lib/request-pass"

export type WithdrawWorld = {
  /** The one context whose undo a withdraw carries. */
  asker: string
  filed: FiledRecord
  remove: (key: string) => Promise<void>
  closeConversation: (key: string) => Promise<void>
}

export const answerWithdraw = async (request: Pick<ContextRequest, "from" | "input">, world: WithdrawWorld): Promise<Answer<Withdrawn>> => {
  if (request.from.kind !== "context" || request.from.contextId !== world.asker) return { refusal: `Only ${world.asker} withdraws a ticket, on Brian's undo there.` }
  const asked = decodeWithdrawTicket(request.input)
  if (asked === null) return { refusal: "A withdraw-ticket request names one ticket by its key, { key }." }
  const filing = await world.filed.filingOf(asked.key)
  if (filing.asker !== world.asker) return { refusal: `Backlog withdraws only a ticket it filed for ${world.asker}, and it did not file ${asked.key} for ${world.asker}.` }
  if (!filing.isWithdrawn) {
    await world.remove(asked.key)
    await world.filed.withdraw(asked.key)
  }
  await world.closeConversation(asked.key)
  return { result: { withdrawn: asked.key } }
}
