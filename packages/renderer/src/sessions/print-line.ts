/**
 * The print line under the composer (h3): the program's own chips as the
 * chat model stands — a context reading, a cost, a cache rate, an
 * extension's status, whatever it chose to show — every one printed as
 * given, `label value`, none matched on. The model and the effort are not
 * chips: the composer wears them from the reserved settings. Lifecycle
 * state belongs to the session header. Pure.
 */

import type { ChatModel } from "../chat/chat-session"

const factOf = (chip: { readonly label: string; readonly value: string }): string => `${chip.label} ${chip.value}`

const outputRate = (rate: number | null): string | undefined =>
  rate === null ? undefined : `${Math.round(rate)} tok/s`

/** 'context 41.2k / 1m (4%) · cost $0.12 · 48 tok/s' — the program's chips
 *  as one fact, as drawn, closed by the provider's output pace on the last
 *  rated reply when there is one. A program that reports nothing for a
 *  moment (after a compaction or an abort while the session lives on) keeps
 *  `previous` (the last facts the line printed) rather than print an empty
 *  line under a session that cost (ledger 76). The rate needs the chips'
 *  facts beside it: a bare pace with no context or cost is not a line. */
export const printFactsOf = (model: ChatModel, previous: readonly string[] = []): readonly string[] => {
  const chips = model.chips
  if (chips.length === 0) return previous.length > 0 && model.status !== "exited" && model.synced ? previous : []
  const rate = outputRate(model.outputRate)
  const facts = chips.map(factOf)
  if (rate !== undefined) facts.push(rate)
  return [facts.join(" · ")]
}
