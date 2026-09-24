/**
 * The palette a context reads through `sessions.agentInfo`: the program's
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
