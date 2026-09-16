/**
 * The print line under the composer (h3): context and cost as the chat
 * model stands. Lifecycle state belongs to the session header; an
 * extension's own status lines go behind ⋯. Pure.
 */

import type { ChatModel } from "../chat/chat-session"

const compact = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "")

const tokens = (count: number): string => {
  if (count >= 1_000_000) return `${compact(Math.round(count / 100_000) / 10)}m`
  if (count >= 1000) return `${compact(Math.round(count / 100) / 10)}k`
  return String(count)
}
const cost = (amount: number): string => (amount >= 10 ? `$${amount.toFixed(0)}` : `$${amount.toFixed(2)}`)

const context = (stats: NonNullable<ChatModel["stats"]>): string | undefined => {
  const used = stats.contextTokens === null ? undefined : tokens(stats.contextTokens)
  const window = stats.contextWindow === null ? undefined : tokens(stats.contextWindow)
  const percent = stats.contextPercent === null ? undefined : `${stats.contextPercent}%`
  if (used !== undefined) return `${used}${window === undefined ? "" : ` / ${window}`}${percent === undefined ? "" : ` (${percent})`}`
  if (window !== undefined) return `window ${window}${percent === undefined ? "" : ` (${percent})`}`
  return percent === undefined ? undefined : `context ${percent}`
}

const outputRate = (rate: number | null): string | undefined =>
  rate === null ? undefined : `${Math.round(rate)} tok/s`

/** '41.2k / 1m (4%) · $0.12 · 48 tok/s' — the used context, model window,
 *  share, cost and the provider's output pace on the last rated reply as one
 *  fact, as drawn. The wire
 *  reports zeros after a compaction or an abort while the session lives on;
 *  the line keeps `previous` (the last facts it printed) through them
 *  (ledger 76) rather than print '0 · $0.00' under a session that cost. */
export const printFactsOf = (model: ChatModel, previous: readonly string[] = []): readonly string[] => {
  const stats = model.stats
  if (stats === null) return []
  const zeroed = (stats.contextTokens ?? 0) === 0 && (stats.cost ?? 0) === 0
  if (zeroed && previous.length > 0 && model.status !== "exited") return previous
  const parts = [
    context(stats),
    stats.cost === null ? undefined : cost(stats.cost),
    outputRate(model.outputRate),
  ].filter((part): part is string => part !== undefined)
  return parts.length === 0 ? [] : [parts.join(" · ")]
}

/** What the print line's ⋯ holds: the cache hit rate and an extension's own
 *  status lines. The whole context fact stays visible on the line. */
export const moreFactsOf = (model: ChatModel): readonly string[] => {
  const stats = model.stats
  return [
    ...(stats?.cacheHitPercent == null ? [] : [`cache ${stats.cacheHitPercent}%`]),
    ...model.statusLines,
  ]
}
