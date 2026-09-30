/**
 * The palette a station reads through `sessions.agentInfo`: the program's
 * commands, models and effort levels, built from its `ProgramDescription`
 * — or the program's own palette objects when it kept them in `detail`.
 * Nothing here matches on a program's word: the reserved setting ids are
 * Tend's, and a `model` value spelt `provider/id` splits at its first
 * slash (a bare value is an id with no provider).
 */

import type { ConversationAgentInfoAnswer, ProgramDescription } from "../../../../packages/tend/src/index"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { splitModelValue } from "../../../../packages/protocol/src/conversation-wire"
import { RESERVED_SETTINGS, settingOf } from "./conversation-state"

export { splitModelValue }

/** Public rows for a qualified model read. The setting's own options are the
 * authority: each `value` is exactly what this child accepts on configure.
 * Provider detail supplies only bounded display metadata, never new routes. */
export const publicModelChoices = (
  options: readonly { readonly value: string; readonly label: string }[],
  sourceModels: unknown,
) => {
  const raw = Array.isArray(sourceModels) ? sourceModels : isRecord(sourceModels) ? sourceModels.models : undefined
  const rows = Array.isArray(raw) && raw.length <= 512 ? raw : []
  const text = (value: unknown, max: number): value is string =>
    typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
  const rate = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000
  const tokens = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000
  const seen = new Set<string>()
  if (options.length > 512) return []
  return options.flatMap(option => {
    if (!text(option.value, 4096) || !text(option.label, 200) || seen.has(option.value)) return []
    seen.add(option.value)
    const detail = rows.find(row => isRecord(row) && (
      row.value === option.value ||
      (typeof row.provider === "string" && typeof row.id === "string" &&
        (row.provider === "" ? row.id === option.value : `${row.provider}/${row.id}` === option.value))
    ))
    const row = isRecord(detail) ? detail : {}
    const slash = option.value.indexOf("/")
    const routed = option.value.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/.test(option.value)
    const cost = isRecord(row.cost) && rate(row.cost.input) && rate(row.cost.output)
      ? { input: row.cost.input, output: row.cost.output }
      : undefined
    const input = Array.isArray(row.input) && row.input.length > 0 && row.input.length <= 2 &&
      row.input.includes("text") && row.input.every(kind => kind === "text" || kind === "image")
      ? [...new Set(row.input)] as ("text" | "image")[] : undefined
    return [{
      value: option.value, label: option.label, name: option.label,
      ...(routed ? { provider: option.value.slice(0, slash), id: option.value.slice(slash + 1) } : {}),
      ...(row.legacy === true ? { legacy: true } : {}),
      ...(cost === undefined ? {} : { cost }),
      ...(tokens(row.contextWindow) ? { contextWindow: row.contextWindow } : {}),
      ...(tokens(row.maxTokens) ? { maxTokens: row.maxTokens } : {}),
      ...(typeof row.reasoning === "boolean" ? { reasoning: row.reasoning } : {}),
      ...(input === undefined ? {} : { input, image: input.includes("image") }),
      ...(input === undefined && typeof row.image === "boolean" ? { image: row.image } : {}),
    }]
  })
}

export const agentInfoOf = (program: ProgramDescription): ConversationAgentInfoAnswer => {
  const detail = isRecord(program.detail) ? program.detail : {}
  const model = settingOf(program, RESERVED_SETTINGS.model)
  const effort = settingOf(program, RESERVED_SETTINGS.effort)
  return {
    commands: detail.commands ?? { commands: program.commands.map(command => ({ name: command.id, ...(command.description === undefined ? {} : { description: command.description }) })) },
    models: detail.models ?? { models: model?.kind === "choice" ? model.options.map(option => ({ ...splitModelValue(option.value), name: option.label })) : [] },
    thinkingLevels: detail.thinkingLevels ?? { levels: effort?.kind === "choice" ? effort.options.map(option => option.value) : [] },
    stats: detail.stats ?? null,
  }
}
