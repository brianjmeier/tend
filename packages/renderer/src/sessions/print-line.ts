/**
 * The print line under the composer (h3): the program's own chips as the
 * chat model stands — a context reading, a cost, a cache rate, an
 * extension's status, whatever it chose to show — every one printed as
 * given, `label value`, none matched on. The model and the effort are not
 * chips: the composer wears them from the reserved settings. Lifecycle
 * state belongs to the session header; the agent's hand line goes behind
 * ⋯. Pure.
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

/** What the print line's ⋯ holds: the agent's own hand line. */
export const moreFactsOf = (model: ChatModel): readonly string[] =>
  model.statusLine === null || model.statusLine.trim() === "" ? [] : [model.statusLine]

/** One row of the ⋯ menu per program setting, wearing the program's own
 *  label as given — "Model (next turn)" where a program says a change
 *  applies from the next turn on (A21). A choice is a row whose submenu
 *  configures it; a text setting is printed as a fact; an action (compact,
 *  fork) has its own gesture and is no row here. */
export type SettingRow =
  | { readonly kind: "choice"; readonly id: string; readonly label: string; readonly value: string; readonly options: readonly { readonly value: string; readonly label: string }[] }
  | { readonly kind: "fact"; readonly id: string; readonly label: string; readonly value: string }

export const settingRowsOf = (program: ChatModel["program"]): readonly SettingRow[] =>
  program.settings.flatMap((setting): SettingRow[] => {
    if (setting.kind === "choice") {
      return [{ kind: "choice", id: setting.id, label: setting.label, value: setting.value ?? "", options: setting.options.map((option) => ({ value: option.value, label: option.label })) }]
    }
    if (setting.kind === "text") return [{ kind: "fact", id: setting.id, label: setting.label, value: setting.value ?? "" }]
    return []
  })
