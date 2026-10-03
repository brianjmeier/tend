
import type { ChatModel } from "../chat/chat-session"

const factOf = (chip: { readonly label: string; readonly value: string }): string => `${chip.label} ${chip.value}`

const outputRate = (rate: number | null): string | undefined =>
  rate === null ? undefined : `${Math.round(rate)} tok/s`

export const printFactsOf = (model: ChatModel, previous: readonly string[] = []): readonly string[] => {
  const chips = model.chips
  if (chips.length === 0) return previous.length > 0 && model.status !== "exited" && model.synced ? previous : []
  const rate = outputRate(model.outputRate)
  const facts = chips.map(factOf)
  if (rate !== undefined) facts.push(rate)
  return [facts.join(" · ")]
}
