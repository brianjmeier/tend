// unblock.ts — how Backlog answers `unblock` and `reblock` (the refusal audit, 2026-09-30): only the one station whose Brian's word it carries (Day) asks; `unblock` takes away what makes one ticket block another, `reblock` — its undo — puts it back, each once, on the source; the answer names the ticket. Asked again, each answers the same. Imports lib/published-items, lib/request-pass.

import type { StationRequest } from "tend"

import { decodeBlocking, REBLOCK, type Reblocked, type Unblocked } from "./lib/published-items"
import type { Answer } from "./lib/request-pass"

export type UnblockWorld = {
  /** The one station whose word an unblock carries. */
  asker: string
  unblock: (key: string, blockedBy: string) => Promise<void>
  block: (key: string, blockedBy: string) => Promise<void>
}

export const answerBlocking = async (request: Pick<StationRequest, "from" | "kind" | "input">, world: UnblockWorld): Promise<Answer<Unblocked | Reblocked>> => {
  if (request.from.kind !== "station" || request.from.stationId !== world.asker) return { refusal: `Only ${world.asker} asks Backlog to ${request.kind} a ticket, on Brian's word there.` }
  const asked = decodeBlocking(request.input)
  if (asked === null) return { refusal: `A${request.kind === REBLOCK ? "" : "n"} ${request.kind} request names the ticket and the one blocking it, { key, blockedBy }.` }
  if (request.kind === REBLOCK) {
    await world.block(asked.key, asked.blockedBy)
    return { result: { reblocked: asked.key } }
  }
  await world.unblock(asked.key, asked.blockedBy)
  return { result: { unblocked: asked.key } }
}
