/**
 * Settings › Agents, as this daemon holds it: the one view model the UI
 * renders whole (`agents.policy`) and the one writer of the Tend-wide
 * policy (`agents.configure`). The policy lives in this daemon's document
 * (docs/adr/2026-09-30-agent-policy.md); a station's override is
 * `stations.configureDefaults`'s, read here only to show what a spawn resolves to.
 */

import {
  compactOnTarget,
  UNWRITTEN_FALLBACK_RULES,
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
import type { AgentPolicyRecord, StationRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { AgentAccounts } from "./agent-accounts"
import { NO_AGENT_OVERRIDE, resolveStationChoice, type StationAgents } from "./agent-policy"

export type AgentAccountsPort = Pick<AgentAccounts, "list" | "add" | "remove" | "beginSignIn" | "completeSignIn" | "signInStatus">

export type AgentStationsPort = {
  /** What a spawn on the station resolves against: its authored agent and
   *  what its machine offers. */
  stationAgents(input: { stationId: string }): StationAgents
  stationPrograms(input: { stationId: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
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
  if (change.rules === null) delete next.rules
  if (change.rules !== undefined && change.rules !== null) next.rules = change.rules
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
    stationId: string,
    program: ConversationProgramsAnswer["programs"][number],
  ): Promise<AgentStationProgram> => ({
    id: program.id,
    label: program.label,
    ...(program.icon === undefined ? {} : { icon: program.icon }),
    state: program.state,
    available: program.available,
    ...(program.reason === undefined ? {} : { reason: program.reason }),
    ...(program.efforts === undefined ? {} : { efforts: program.efforts }),
    catalog: await options.stations.models({ stationId, program: program.id }).catch(catalogUnavailable),
  })

  const resolutionOf = (
    document: StateDocument,
    station: StationAgents,
  ): { effective?: AgentChoice } | { refusal: string } => {
    try {
      const effective = resolveStationChoice(document, station, NO_AGENT_OVERRIDE)
      return effective === undefined ? {} : { effective }
    } catch (error) {
      return { refusal: messageOf(error) }
    }
  }

  /* A station that runs no agent — or is not running — offers no programs
     and has no row here. */
  const stationRowsOf = async (document: StateDocument, record: StationRecord): Promise<readonly AgentStationRow[]> => {
    const station = options.stations.stationAgents({ stationId: record.id })
    const offered = await options.stations.stationPrograms({ stationId: record.id }).catch(() => undefined)
    if (offered === undefined || station.declared === undefined) return NO_STATION
    const override = record.defaults?.agent
    return [{
      stationId: record.id,
      title: record.title,
      declared: station.declared,
      ...(override === undefined ? {} : { override }),
      ...resolutionOf(document, station),
      programs: await Promise.all(offered.programs.map((program) => programRowOf(record.id, program))),
    }]
  }

  const policy = async (): Promise<AgentPolicyHost> => {
    const document = options.writer.current()
    const record = document.agents ?? {}
    const stations = await Promise.all(document.stations.map((station) => stationRowsOf(document, station)))
    return {
      machine: options.machine,
      local: true,
      ...(record.default === undefined ? {} : { default: record.default }),
      fallback: record.fallback ?? [],
      handoff: record.handoff ?? compactOnTarget.id,
      rules: record.rules ?? UNWRITTEN_FALLBACK_RULES,
      stations: stations.flat(),
      accounts: await options.accounts.list(),
    }
  }

  const configure = async (change: AgentPolicyChange): Promise<void> => {
    await options.writer.write((document) => withPolicy(document, changedPolicy(document.agents ?? {}, change)))
  }

  return { machine: options.machine, accounts: options.accounts, policy, configure }
}
