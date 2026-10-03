
import type { StationRequest } from "tend"

import type { FiledRecord } from "./filed"
import { decodeWithdrawTicket, type Withdrawn } from "./lib/published-items"
import type { Answer } from "./lib/request-pass"

export type WithdrawWorld = {
  asker: string
  filed: FiledRecord
  remove: (key: string) => Promise<void>
  closeConversation: (key: string) => Promise<void>
}

export const answerWithdraw = async (request: Pick<StationRequest, "from" | "input">, world: WithdrawWorld): Promise<Answer<Withdrawn>> => {
  if (request.from.kind !== "station" || request.from.stationId !== world.asker) return { refusal: `Only ${world.asker} withdraws a ticket, on Brian's undo there.` }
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
