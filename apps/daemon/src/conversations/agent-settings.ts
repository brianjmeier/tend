
import {
  compactOnTarget,
  type AgentChoice,
  type AgentModelCatalog,
  type AgentProgram,
  type ConversationAgentInfoAnswer,
  type ConversationProgramsAnswer,
} from "../../../../packages/tend/src/index"
import { messageOf } from "../../../../packages/protocol/src/errors"
import type {
  AgentLaunchPreview,
  AgentPolicyChange,
  AgentPolicyHost,
  AgentStationProgram,
  AgentStationRow,
} from "../../../../packages/protocol/src/agents-wire"
import type { AgentPolicyRecord, StationRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { AgentAccounts } from "./agent-accounts"
import { NO_AGENT_OVERRIDE, pendingLaunchScope, resolveLaunchPreview, resolveStationChoice, type StationAgents } from "./agent-policy"

export type AgentAccountsPort = Pick<AgentAccounts, "list" | "add" | "remove" | "beginSignIn" | "completeSignIn" | "signInStatus">

export type AgentStationsPort = {
  stationAgents(input: { stationId: string }): StationAgents
  stationPrograms(input: { stationId: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
  programForPreview(input: { stationId: string; program: string }): AgentProgram | undefined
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

const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

const previewCatalogOf = (answer: unknown): Pick<AgentModelCatalog, "rows" | "nativeDefault" | "aliases"> & Partial<Pick<AgentModelCatalog, "selectable">> | undefined => {
  const info = recordOf(answer)
  const models = recordOf(info?.models)
  if (info?.status !== "ok" || !Array.isArray(models?.models)) return undefined
  const rows = models.models.flatMap(raw => {
    const row = recordOf(raw)
    if (row === undefined) return []
    let value: string | undefined
    if (typeof row.value === "string") value = row.value
    else if (typeof row.provider === "string" && typeof row.id === "string") value = `${row.provider}/${row.id}`
    let name: string | undefined
    if (typeof row.name === "string") name = row.name
    else if (typeof row.label === "string") name = row.label
    return value === undefined || name === undefined ? [] : [{ value, name }]
  })
  const catalog = recordOf(models.catalog)
  const native = recordOf(catalog?.nativeDefault)
  const model = recordOf(native?.model)
  const selected = typeof model?.value === "string" ? { value: model.value, ...(typeof model.name === "string" ? { name: model.name } : {}) } : undefined
  const effort = typeof native?.effort === "string" ? native.effort : undefined
  const scopeOf = (value: unknown): "environment" | "workspace" | undefined => value === "environment" || value === "workspace" ? value : undefined
  const nativeScope = scopeOf(native?.scope)
  const aliasBlock = recordOf(catalog?.aliases)
  const aliasScope = scopeOf(aliasBlock?.scope)
  const aliasRows = Array.isArray(aliasBlock?.rows) ? aliasBlock.rows.flatMap(raw => {
    const alias = recordOf(raw)
    return typeof alias?.value === "string" && typeof alias.name === "string" ? [{ value: alias.value, name: alias.name }] : []
  }) : undefined
  const aliases = aliasScope === undefined || aliasRows === undefined ? undefined : { scope: aliasScope, rows: aliasRows }
  return { rows, ...(aliases === undefined ? {} : { aliases }), ...(typeof catalog?.selectable === "boolean" ? { selectable: catalog.selectable } : {}), ...(nativeScope === undefined || selected === undefined && effort === undefined ? {} : { nativeDefault: {
    scope: nativeScope,
    ...(selected === undefined ? {} : { model: selected }),
    ...(effort === undefined ? {} : { effort }),
  } }) }
}

const changedPolicy = (current: AgentPolicyRecord, change: AgentPolicyChange): AgentPolicyRecord => {
  const next: AgentPolicyRecord = { ...current }
  if (change.default === null) delete next.default
  if (change.default !== undefined && change.default !== null) next.default = change.default
  if (change.fallback === null) delete next.fallback
  if (change.fallback !== undefined && change.fallback !== null) next.fallback = change.fallback
  if (change.handoff === null) delete next.handoff
  if (change.handoff !== undefined && change.handoff !== null) next.handoff = change.handoff
  if (change.release === null) delete next.release
  if (change.release !== undefined && change.release !== null) next.release = change.release
  if (change.permissions === null) delete next.permissions
  if (change.permissions !== undefined && change.permissions !== null) next.permissions = change.permissions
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

  const previewFor = (stationId: string, choice: AgentChoice, programs: readonly AgentStationProgram[]) => {
    const program = options.stations.programForPreview({ stationId, program: choice.program })
    if (program === undefined) return undefined
    const catalog = previewCatalogOf(programs.find(row => row.id === choice.program)?.catalog)
    return resolveLaunchPreview(choice, program, catalog, pendingLaunchScope(choice))
  }

  const resolutionOf = (
    document: StateDocument,
    station: StationAgents,
    programStationId: string,
    programs: readonly AgentStationProgram[],
  ): { effective?: AgentChoice; launchPreview?: ReturnType<typeof resolveLaunchPreview> } | { refusal: string } => {
    try {
      const effective = resolveStationChoice(document, station, NO_AGENT_OVERRIDE)
      if (effective === undefined) return {}
      const launchPreview = previewFor(programStationId, effective, programs)
      return { effective, ...(launchPreview === undefined ? {} : { launchPreview }) }
    } catch (error) {
      return { refusal: messageOf(error) }
    }
  }

  const stationRowsOf = async (document: StateDocument, record: StationRecord): Promise<readonly AgentStationRow[]> => {
    const station = options.stations.stationAgents({ stationId: record.id })
    const offered = await options.stations.stationPrograms({ stationId: record.id }).catch(() => undefined)
    if (offered === undefined || station.declared === undefined) return NO_STATION
    const override = record.defaults?.agent
    const programs = await Promise.all(offered.programs.map((program) => programRowOf(record.id, program)))
    return [{
      stationId: record.id,
      title: record.title,
      declared: station.declared,
      ...(override === undefined ? {} : { override }),
      ...resolutionOf(document, station, record.id, programs),
      programs,
    }]
  }

  const policy = async (): Promise<AgentPolicyHost> => {
    const document = options.writer.current()
    const record = document.agents ?? {}
    const stations = (await Promise.all(document.stations.map((station) => stationRowsOf(document, station)))).flat()
    const commonPreviewOf = (choice: AgentChoice): AgentLaunchPreview | undefined => {
      const relevant = stations.filter(station => station.programs.some(program => program.id === choice.program))
      const previews = relevant.map(station => previewFor(station.stationId, choice, station.programs))
      const first = previews[0]
      return first !== undefined && previews.every(preview => preview !== undefined && JSON.stringify(preview) === JSON.stringify(first)) ? first : undefined
    }
    const commonDefault = record.default === undefined ? undefined : commonPreviewOf(record.default)
    return {
      machine: options.machine,
      local: true,
      ...(record.default === undefined ? {} : { default: record.default }),
      ...(commonDefault === undefined ? {} : { defaultPreview: commonDefault }),
      fallback: record.fallback ?? null,
      ...(record.fallback === undefined ? {} : { rungPreviews: record.fallback.rungs.map(rung => commonPreviewOf(rung) ?? null) }),
      handoff: record.handoff ?? compactOnTarget.id,
      ...(record.release === undefined ? {} : { release: record.release }),
      ...(record.permissions === undefined ? {} : { permissions: record.permissions }),
      stations,
      accounts: await options.accounts.list(),
    }
  }

  const configure = async (change: AgentPolicyChange): Promise<void> => {
    await options.writer.write((document) => withPolicy(document, changedPolicy(document.agents ?? {}, change)))
  }

  return { machine: options.machine, accounts: options.accounts, policy, configure }
}
