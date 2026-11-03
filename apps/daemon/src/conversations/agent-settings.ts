
import {
  compactOnTarget,
  type AgentChoice,
  type AgentLadder,
  type AgentModelCatalog,
  type AgentProgram,
  type ConversationAgentInfoAnswer,
  type ConversationProgramsAnswer,
} from "../../../../packages/tend/src/index"
import { modelOfValue, type AgentModel } from "../../../../packages/tend/src/agent-model"
import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import type {
  AgentLaunchPreview,
  AgentPolicyEdit,
  AgentPolicyHost,
  AgentStationProgram,
  AgentStationRow,
} from "../../../../packages/protocol/src/agents-wire"
import { laddersEdited } from "../../../../packages/protocol/src/agents-wire"
import { proxiedServersEdited } from "../../../../packages/protocol/src/proxied-servers"
import type { ProxiedMcp } from "../proxied-mcp/proxied-mcp"
import { bothServeTheRest } from "../../../../packages/protocol/src/decode"
import { REST_OF_STATIONS, namedStationsOf } from "../../../../packages/tend/src/handoff"
import type { AgentPolicyRecord, StationRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { AccountRow, AgentAccounts } from "./agent-accounts"
import { createProbeChoices, type AgentProbes } from "./agent-probes"
import { withLadderCrossings, type SeatFence } from "./ladder-crossings"
import { NO_AGENT_OVERRIDE, pendingLaunchScope, resolveLaunchPreview, resolveStationChoice, type StationAgents } from "./agent-policy"
import { ALLOW_EVERYTHING, ladderCrossing } from "./agent-fence"
import { ladderNamesWithin } from "./agent-routing"

export type AgentAccountsPort = Pick<AgentAccounts, "list" | "add" | "remove" | "has" | "schedule" | "beginSignIn" | "completeSignIn" | "signInStatus">

export type AgentStationsPort = {
  stationAgents(input: { stationId: string; seat: string | null }): StationAgents
  seatsOf(stationId: string): readonly SeatFence[]
  stationPrograms(input: { stationId: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
  programForPreview(input: { stationId: string; program: string }): AgentProgram | undefined
}

export type AgentSettings = {
  readonly machine: string
  readonly accounts: AgentAccountsPort & { probe(program: string, name: string): Promise<AccountRow> }
  policy(): Promise<AgentPolicyHost>
  configure(change: AgentPolicyEdit): Promise<void>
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

const previewCatalogOf = (answer: unknown): Pick<AgentModelCatalog, "rows" | "nativeDefault" | "aliases"> | undefined => {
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
    const cost = recordOf(row.cost)
    const priced = typeof cost?.input === "number" && typeof cost.output === "number" ? { cost: { input: cost.input, output: cost.output } } : {}
    return value === undefined || name === undefined ? [] : [{ value, name, ...priced }]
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
  return { rows, ...(aliases === undefined ? {} : { aliases }), ...(nativeScope === undefined || selected === undefined && effort === undefined ? {} : { nativeDefault: {
    scope: nativeScope,
    ...(selected === undefined ? {} : { model: selected }),
    ...(effort === undefined ? {} : { effort }),
  } }) }
}

export type CatalogSource = {
  stationIds(): readonly string[]
  offers(stationId: string, program: string): boolean
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
}

const priceOf = (row: AgentModelCatalog["rows"][number]): number =>
  row.cost === undefined ? Number.POSITIVE_INFINITY : row.cost.input + row.cost.output

const defaultOrCheapestOf = (catalog: Pick<AgentModelCatalog, "rows" | "nativeDefault">): string | undefined => {
  const native = catalog.nativeDefault?.model?.value
  if (native !== undefined) return native
  return [...catalog.rows].sort((left, right) => priceOf(left) - priceOf(right))[0]?.value
}

export const catalogModels = (source: CatalogSource) => async (program: string): Promise<AgentModel | undefined> => {
  for (const stationId of source.stationIds().filter(id => source.offers(id, program))) {
    const catalog = previewCatalogOf(await source.models({ stationId, program }).catch(() => undefined))
    const value = catalog === undefined ? undefined : defaultOrCheapestOf(catalog)
    if (value !== undefined) return modelOfValue(value)
  }
  return undefined
}

const changedPolicy = (current: AgentPolicyRecord, change: AgentPolicyEdit): AgentPolicyRecord => {
  const next: AgentPolicyRecord = { ...current }
  if (change.default === null) delete next.default
  if (change.default !== undefined && change.default !== null) next.default = change.default
  if (change.ladders !== undefined) {
    const ladders = laddersEdited(current.ladders ?? {}, change.ladders)
    if (Object.keys(ladders).length === 0) delete next.ladders
    else next.ladders = { ...ladders }
  }
  if (change.handoff === null) delete next.handoff
  if (change.handoff !== undefined && change.handoff !== null) next.handoff = change.handoff
  if (change.release === null) delete next.release
  if (change.release !== undefined && change.release !== null) next.release = change.release
  if (change.permissions === null) delete next.permissions
  if (change.permissions !== undefined && change.permissions !== null) next.permissions = change.permissions
  if (change.proxied !== undefined) {
    const proxied = proxiedServersEdited(current.proxied ?? {}, change.proxied)
    if (Object.keys(proxied).length === 0) delete next.proxied
    else next.proxied = proxied
  }
  if (change.mcpServers === null) delete next.mcpServers
  if (change.mcpServers !== undefined && change.mcpServers !== null) next.mcpServers = change.mcpServers
  return next
}

/** A ladder whose refusal route runs another program than one of its rungs
 *  cannot inherit that rung's credential, so it names its own. */
const refusalCredentialRefusal = (name: string, ladder: AgentLadder): string | undefined => {
  const target = ladder.onRefusal
  if (target === undefined || target.account !== undefined || ladder.rungs.every(rung => rung.program === target.program)) return undefined
  return `The ladder "${name}" moves a refused turn to ${target.program} without naming its credential, and its rungs run other programs: name the credential ${target.program} runs on.`
}

const servedTwice = (ladders: Readonly<Record<string, AgentLadder>>): string | undefined => {
  const rest = Object.keys(ladders).filter(name => ladders[name]!.stations === REST_OF_STATIONS)
  if (rest.length > 1) return bothServeTheRest(rest[0]!, rest[1]!)
  const servedBy = new Map<string, string>()
  for (const [name, ladder] of Object.entries(ladders)) {
    for (const stationId of namedStationsOf(ladder)) {
      const other = servedBy.get(stationId)
      if (other !== undefined) return `The station "${stationId}" is served by the ladders "${other}" and "${name}"; name it on one.`
      servedBy.set(stationId, name)
    }
  }
  return undefined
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
  readonly probes: Pick<AgentProbes, "probeNow" | "nextTryOf">
  readonly proxied: Pick<ProxiedMcp, "rows">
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
    const station = options.stations.stationAgents({ stationId: record.id, seat: null })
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
      pinnable: ladderNamesWithin(document.agents?.ladders ?? {}, station.fence),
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
      ladders: record.ladders ?? {},
      ...(record.ladders === undefined ? {} : {
        ladderPreviews: Object.fromEntries(Object.entries(record.ladders).map(([name, ladder]) => [name, ladder.rungs.map(rung => commonPreviewOf(rung) ?? null)])),
      }),
      handoff: record.handoff ?? compactOnTarget.id,
      ...(record.release === undefined ? {} : { release: record.release }),
      ...(record.permissions === undefined ? {} : { permissions: record.permissions }),
      ...(record.mcpServers === undefined ? {} : { mcpServers: record.mcpServers }),
      stations,
      accounts: await list(),
      proxied: await options.proxied.rows(),
    }
  }

  const crossingOf = (document: StateDocument, name: string, ladder: AgentLadder): string | undefined => {
    const own = ladderCrossing(ALLOW_EVERYTHING, ladder)
    if (own !== undefined) return `The ladder "${name}" cannot be written: ${own}.`
    for (const stationId of namedStationsOf(ladder)) {
      const crossing = ladderCrossing(options.stations.stationAgents({ stationId, seat: null }).fence, ladder)
      const title = document.stations.find(station => station.id === stationId)?.title ?? stationId
      if (crossing !== undefined) return `The ladder "${name}" serves the station "${title}", whose fence it crosses: ${crossing}.`
    }
    return undefined
  }

  const fenceOf = (stationId: string) => options.stations.stationAgents({ stationId, seat: null }).fence

  const configure = async (change: AgentPolicyEdit): Promise<void> => {
    await options.writer.write((document) => {
      const next = changedPolicy(document.agents ?? {}, change)
      for (const [name, ladder] of Object.entries(change.ladders ?? {})) {
        const refusal = ladder === null ? undefined : refusalCredentialRefusal(name, ladder) ?? crossingOf(document, name, ladder)
        if (refusal !== undefined) speakably(refusal)
      }
      const twice = servedTwice(next.ladders ?? {})
      if (twice !== undefined) speakably(twice)
      const both = Object.keys(next.mcpServers ?? {}).find(name => Object.hasOwn(next.proxied ?? {}, name))
      if (both !== undefined) speakably(`"${both}" is both an MCP server and a proxied server: give one of them another name.`)
      return withLadderCrossings(withPolicy(document, next), fenceOf, options.accounts.has, options.stations.seatsOf)
    })
  }

  const publishMissingAccounts = async (): Promise<void> => {
    if (withLadderCrossings(options.writer.current(), fenceOf, options.accounts.has, options.stations.seatsOf) === options.writer.current()) return
    await options.writer.write((document) => withLadderCrossings(document, fenceOf, options.accounts.has, options.stations.seatsOf))
  }

  const probeChoiceOf = createProbeChoices({
    ladders: () => Object.values(options.writer.current().agents?.ladders ?? {}),
    catalogModelOf: catalogModels({
      stationIds: () => options.writer.current().stations.map(station => station.id),
      offers: (stationId, program) => options.stations.programForPreview({ stationId, program }) !== undefined,
      models: options.stations.models,
    }),
  })

  const withNextTry = (row: AccountRow): AccountRow => {
    const nextTry = row.exhausted === undefined ? undefined : options.probes.nextTryOf(row.program, row.name)
    return nextTry === undefined ? row : { ...row, nextTry: new Date(nextTry).toISOString() }
  }

  const list = async (): Promise<readonly AccountRow[]> => (await options.accounts.list()).map(withNextTry)

  const probe = async (program: string, name: string): Promise<AccountRow> => {
    const choice = await probeChoiceOf({ program, account: name }) ??
      speakably(`No ladder names a model for ${program} ${name} and its program lists none, so Tend cannot try it now.`)
    const outcome = await options.probes.probeNow(choice)
    if (outcome === "refused") speakably(`${program} ${name} refused the probe, so it stays spent.`)
    const row = (await list()).find(candidate => candidate.program === program && candidate.name === name)
    return row ?? speakably(`${program} ${name} answered the probe but is no longer listed.`)
  }

  const accounts: AgentSettings["accounts"] = {
    ...options.accounts,
    list,
    probe,
    add: async (program, name) => {
      const row = await options.accounts.add(program, name)
      await publishMissingAccounts()
      return row
    },
    remove: async (program, name) => {
      await options.accounts.remove(program, name)
      await publishMissingAccounts()
    },
  }

  return { machine: options.machine, accounts, policy, configure }
}
