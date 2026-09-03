/**
 * The print line under the composer (h3): dot + state · ctx/cost, as the
 * chat model stands; and the one state word the header and the line share.
 * MCP n and LSP on/off are not on the wire (ledger); an extension's own
 * status lines go behind ⋯. Pure.
 */

import type { ChatModel } from "../chat/chat-session"
import { STATE_WORD, type LifeState } from "../kit"

export type SessionWord = { readonly state: LifeState; readonly word: string }

export const sessionWordOf = (model: ChatModel, alive: boolean, wire?: LifeState): SessionWord => {
  /* Until the first snapshot lands the model knows nothing yet (its opening
     status is the client's, not the daemon's): the header's wire state is
     the fact, never a placeholder like 'waking' (ledger 278). */
  if ((model.connection === "connecting" || !model.synced) && wire !== undefined) return { state: wire, word: STATE_WORD[wire] }
  if (!alive || model.status === "exited") return { state: "resting", word: "resting" }
  if (model.connection === "lost") return { state: "broken", word: "lost" }
  if (model.connection === "over") return { state: "gone", word: "gone" }
  if (model.pendingRequests.length > 0) return { state: "needs", word: "needs you" }
  if (model.status === "compacting") return { state: "working", word: "compacting" }
  if (model.status === "running") return { state: "working", word: "working" }
  if (model.status === "starting") return { state: "working", word: "waking" }
  if (model.queued.length > 0) return { state: "queued", word: "queued" }
  return { state: "settled", word: "settled" }
}

const tokens = (count: number): string => (count >= 1000 ? `${Math.round(count / 1000)}k` : String(count))
const cost = (amount: number): string => (amount >= 10 ? `$${amount.toFixed(0)}` : `$${amount.toFixed(2)}`)

/** '41k · $0.12' — the context and the cost as one fact, as drawn. The wire
 *  reports zeros after a compaction or an abort while the session lives on;
 *  the line keeps `previous` (the last facts it printed) through them
 *  (ledger 76) rather than print '0 · $0.00' under a session that cost. */
export const printFactsOf = (model: ChatModel, previous: readonly string[] = []): readonly string[] => {
  const stats = model.stats
  if (stats === null) return []
  const zeroed = (stats.contextTokens ?? 0) === 0 && (stats.cost ?? 0) === 0
  if (zeroed && previous.length > 0 && model.status !== "exited") return previous
  const parts = [
    stats.contextTokens === null ? undefined : tokens(stats.contextTokens),
    stats.cost === null ? undefined : cost(stats.cost),
  ].filter((part): part is string => part !== undefined)
  return parts.length === 0 ? [] : [parts.join(" · ")]
}

/** What the print line's ⋯ holds: the context's share of its window, the
 *  cache hit rate, and an extension's own status lines. */
export const moreFactsOf = (model: ChatModel): readonly string[] => {
  const stats = model.stats
  return [
    ...(stats?.contextPercent == null ? [] : [`context ${stats.contextPercent}%${stats.contextWindow === null ? "" : ` of ${tokens(stats.contextWindow)}`}`]),
    ...(stats?.cacheHitPercent == null ? [] : [`cache ${stats.cacheHitPercent}%`]),
    ...model.statusLines,
  ]
}
