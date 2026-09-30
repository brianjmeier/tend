/**
 * Settings › Agents, as this daemon holds it: the one view model the UI
 * renders whole (`agents.policy`) and the one writer of the Tend-wide
 * policy (`agents.configure`). The policy lives in this daemon's document
 * (docs/adr/2026-09-30-agent-policy.md); a station's override is
 * `contexts.configure`'s, read here only to show what a spawn resolves to.
 */

import {
  compactOnTarget,
  type AgentChoice,
  type ConversationAgentInfoAnswer,
  type ConversationProgramsAnswer,
} from "../../../../packages/tend/src/index"
import { messageOf } from "../../../../packages/protocol/src/errors"
import type {
  AgentPolicyChange,
  AgentPolicyHost,
  AgentStationProgram,
  AgentStationRow,
} from "../../../../packages/protocol/src/agents-wire"
import type { AgentPolicyRecord, ContextRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { AgentAccounts } from "./agent-accounts"
import { NO_AGENT_OVERRIDE, resolveAgentChoice } from "./agent-policy"

export type AgentAccountsPort = Pick<AgentAccounts, "list" | "add" | "remove" | "beginSignIn" | "completeSignIn" | "signInStatus">

export type AgentStationsPort = {
  contextPrograms(input: { contextId: string }): Promise<ConversationProgramsAnswer>
  models(input: { contextId: string; program: string }): Promise<ConversationAgentInfoAnswer>
}

export type AgentSettings = {
  readonly machine: string
  readonly accounts: AgentAccountsPort
  policy(): Promise<AgentPolicyHost>
  configure(change: AgentPolicyChange): Promise<void>
}

const NO_STATION: readonly AgentStationRow[] = Object.freeze([])

const catalogUnavailable = (error: unknown): ConversationAgentInfoAnswer => ({
  status: "unavailable",
  message: messageOf(error),
  commands: { commands: [] },
  models: { models: [] },
  thinkingLevels: { levels: [] },
  stats: null,
})

const changedPolicy = (current: AgentPolicyRecord, change: AgentPolicyChange): AgentPolicyRecord => {
  const next: AgentPolicyRecord = { ...current }
  if (change.default === null) delete next.default
  if (change.default !== undefined && change.default !== null) next.default = change.default
  if (change.fallback !== undefined) next.fallback = [...change.fallback]
  if (next.fallback?.length === 0) delete next.fallback
  if (change.handoff === null) delete next.handoff
  if (change.handoff !== undefined && change.handoff !== null) next.handoff = change.handoff
  return next
}

const withPolicy = (document: StateDocument, policy: AgentPolicyRecord): StateDocument => {
  const { agents: _replaced, ...rest } = document
  return Object.keys(policy).length === 0 ? rest : { ...rest, agents: policy }
}

export const createAgentSettings = (options: {
  readonly machine: string
  readonly writer: Pick<StateWriter, "current" | "write">
  readonly stations: AgentStationsPort
  readonly accounts: AgentAccountsPort
}): AgentSettings => {
  const programRowOf = async (
    contextId: string,
    program: ConversationProgramsAnswer["programs"][number],
  ): Promise<AgentStationProgram> => ({
    id: program.id,
    label: program.label,
    ...(program.icon === undefined ? {} : { icon: program.icon }),
    state: program.state,
    available: program.available,
    ...(program.reason === undefined ? {} : { reason: program.reason }),
    ...(program.efforts === undefined ? {} : { efforts: program.efforts }),
    catalog: await options.stations.models({ contextId, program: program.id }).catch(catalogUnavailable),
  })

  const resolutionOf = (
    context: ContextRecord,
    policy: AgentPolicyRecord,
    offered: ConversationProgramsAnswer,
  ): { effective: AgentChoice } | { refusal: string } => {
    try {
      return {
        effective: resolveAgentChoice({
          explicit: NO_AGENT_OVERRIDE,
          station: context.defaults?.agent ?? NO_AGENT_OVERRIDE,
          global: policy.default ?? NO_AGENT_OVERRIDE,
          declared: offered.currentProgram,
          offered: offered.programs.map((program) => program.id),
          stationTitle: context.title,
        }),
      }
    } catch (error) {
      return { refusal: messageOf(error) }
    }
  }

  /* A station that runs no agent — or is not running — offers no programs
     and has no row here. */
  const stationRowsOf = async (context: ContextRecord, policy: AgentPolicyRecord): Promise<readonly AgentStationRow[]> => {
    const offered = await options.stations.contextPrograms({ contextId: context.id }).then(
      (answer) => answer,
      () => undefined,
    )
    if (offered === undefined) return NO_STATION
    const override = context.defaults?.agent
    return [{
      contextId: context.id,
      title: context.title,
      declared: offered.currentProgram,
      ...(override === undefined ? {} : { override }),
      ...resolutionOf(context, policy, offered),
      programs: await Promise.all(offered.programs.map((program) => programRowOf(context.id, program))),
    }]
  }

  const policy = async (): Promise<AgentPolicyHost> => {
    const document = options.writer.current()
    const record = document.agents ?? {}
    const stations = await Promise.all(document.contexts.map((context) => stationRowsOf(context, record)))
    return {
      machine: options.machine,
      local: true,
      ...(record.default === undefined ? {} : { default: record.default }),
      fallback: record.fallback ?? [],
      handoff: record.handoff ?? compactOnTarget.id,
      stations: stations.flat(),
      accounts: await options.accounts.list(),
    }
  }

  const configure = async (change: AgentPolicyChange): Promise<void> => {
    await options.writer.write((document) => withPolicy(document, changedPolicy(document.agents ?? {}, change)))
  }

  return { machine: options.machine, accounts: options.accounts, policy, configure }
}
