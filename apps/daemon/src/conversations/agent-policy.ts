
import { speakably } from "../../../../packages/protocol/src/errors"
import type { AgentChoice, AgentLadder, AgentOverride, AgentModelCatalog, AgentProgram, FallbackProbe, ProgramEffort } from "../../../../packages/tend/src/index"
import { REST_OF_STATIONS, namedStationsOf } from "../../../../packages/tend/src/handoff"
import { modelValueOf } from "../../../../packages/tend/src/agent-model"
import type { AgentLaunchPreview } from "../../../../packages/protocol/src/agents-wire"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import type { AgentPolicyRecord, StateDocument } from "../state/state-document"
import { catalogRowOf, choiceRefusal, isDeclaredDefaultUsable, type StationModelGate } from "./model-limits"
import { allowed, ladderCrossing, refusalRouteOf, type Fence } from "./agent-fence"

export type AgentLayers = {
  readonly explicit: AgentOverride
  readonly station: AgentOverride
  readonly global: AgentOverride
  readonly declared: string
  readonly offered: readonly string[]
  readonly stationTitle: string
}

export type ExhaustionMark = {
  readonly program: string
  readonly account?: string
  readonly until?: string
  readonly model?: string
}

export type ExhaustionLedger = {
  readonly at: number
  readonly marks: readonly ExhaustionMark[]
}

export const NO_AGENT_OVERRIDE: AgentOverride = Object.freeze({})

type Account = { readonly program: string; readonly account?: string }

const accountOf = (choice: Account): string => choice.account ?? OWN_ACCOUNT

export const isSameAccount = (left: Account, right: Account): boolean =>
  left.program === right.program && accountOf(left) === accountOf(right)

const definedFieldsOf = (layer: AgentOverride): AgentOverride =>
  Object.fromEntries(Object.entries(layer).filter(([, value]) => value !== undefined)) as AgentOverride

const overlay = (lower: AgentChoice, layer: AgentOverride): AgentChoice => {
  const named = definedFieldsOf(layer)
  const program = named.program ?? lower.program
  const isAnotherProgram = program !== lower.program
  return isAnotherProgram ? { ...named, program } : { ...lower, ...named, program }
}

export const resolveAgentChoice = (layers: AgentLayers): AgentChoice => {
  const choice = [layers.global, layers.station, layers.explicit].reduce(overlay, { program: layers.declared })
  if (!layers.offered.includes(choice.program)) {
    speakably(`The station "${layers.stationTitle}" does not offer the agent "${choice.program}".`)
  }
  return choice
}

export type StationAgents = {
  readonly stationId: string
  readonly declared: string | undefined
  readonly offered: readonly string[]
  readonly models: StationModelGate | undefined
  readonly fence: Fence
  readonly seatLadder: string | null
}

export const offeredProgramsOf = <Program extends { readonly id: string }>(
  declared: Program | undefined,
  catalog: readonly Program[],
): readonly Program[] => {
  const isDeclaredListed = declared === undefined || catalog.some((program) => program.id === declared.id)
  return isDeclaredListed ? catalog : [...catalog, declared]
}

export const stationAgentsOf = (
  stationId: string,
  declared: { readonly id: string } | undefined,
  catalog: readonly { readonly id: string }[],
  models: StationModelGate | undefined,
  fence: Fence,
  seatLadder: string | null,
): StationAgents => ({
  seatLadder,
  stationId,
  declared: declared?.id,
  offered: offeredProgramsOf(declared, catalog).map((program) => program.id),
  models,
  fence,
})

export type StationLaunch = { readonly choice: AgentChoice; readonly replaced?: string }

const launchWithin = (gate: StationModelGate, choice: AgentChoice | undefined, explicit: AgentOverride): StationLaunch => {
  const refusal = choice === undefined ? undefined : choiceRefusal(gate, choice)
  if (choice !== undefined && refusal === undefined) return { choice }
  if (refusal !== undefined && explicit.model !== undefined) speakably(refusal)
  const fallback = gate.defaults.find(candidate =>
    (explicit.program === undefined || candidate.program === explicit.program) && isDeclaredDefaultUsable(gate, candidate))
  if (fallback === undefined) {
    speakably(refusal ?? `${gate.title} declares no default model within its price cap for the agent "${explicit.program}".`)
  }
  const launched = explicit.effort === undefined ? fallback : { ...fallback, effort: explicit.effort }
  const isSameModel = choice?.model !== undefined && modelValueOf(choice.model) === modelValueOf(launched.model!)
  return refusal === undefined || isSameModel ? { choice: launched } : { choice: launched, replaced: refusal }
}

export const resolveStationChoice = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): AgentChoice | undefined => resolveStationLaunch(document, station, explicit)?.choice

/** Where a spawn lands: the choice its layers resolve, on the credential
 *  of its station's ladder's first rung on that program when it names none,
 *  refused when the station's fence forbids it. */
export const resolveStationLaunch = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): StationLaunch | undefined => {
  if (station.seatLadder !== null && servingLadderOf(document.agents, station) === undefined) speakably(`The ladder "${station.seatLadder}" this session's seat walks is not in the agent policy. Apply one by that name in Settings › Agents.`)
  const choice = resolveUncappedChoice(document, station, explicit)
  const launch = station.models === undefined
    ? choice === undefined ? undefined : { choice }
    : launchWithin(station.models, choice, explicit)
  if (launch === undefined) return undefined
  const account = launch.choice.account ?? servingLadderOf(document.agents, station)?.rungs.find(rung => rung.program === launch.choice.program)?.account
  const resolved = account === undefined ? launch.choice : { ...launch.choice, account }
  const refusal = allowed(station.fence, resolved)
  if (refusal !== undefined) speakably(ladderRefusalOf(document, station, resolved) ?? `The station "${stationTitleOf(document, station)}" may not run ${choiceWordsOf(resolved)}: ${refusal}.`)
  return { ...launch, choice: resolved }
}

const credentialWordsOf = (route: AgentChoice): string => `${route.program} · ${route.account ?? OWN_ACCOUNT}`

/** Why the ladder serving a station cannot launch within its fence, as the
 *  sentence the person reads; nothing when it can or none serves it. */
export const servingCrossingOf = (document: StateDocument, stationId: string, fence: Fence): string | undefined => {
  const serving = stationLadderNamed(document.agents, stationId, fence)
  if (serving === undefined) return undefined
  const crossing = ladderCrossing(fence, serving.ladder)
  if (crossing === undefined) return undefined
  const title = document.stations.find((candidate) => candidate.id === stationId)?.title ?? stationId
  const rungs = serving.ladder.rungs.map(credentialWordsOf).join(", ")
  return `The station "${title}" is served by the ladder "${serving.name}" (${rungs}), which its fence refuses: ${crossing}. Apply a ladder for "${title}" whose rungs its fence admits in Settings › Agents.`
}

/** The accounts the ladder serving a station names that this machine lacks,
 *  as the sentence the person reads; nothing when every rung's account is here. */
export const servingMissingOf = (document: StateDocument, stationId: string, fence: Fence, hasAccount: (program: string, account: string | undefined) => boolean): string | undefined => {
  const serving = stationLadderNamed(document.agents, stationId, fence)
  if (serving === undefined) return undefined
  const missing = serving.ladder.rungs.flatMap((rung, index) => hasAccount(rung.program, rung.account) ? [] : [`${credentialWordsOf(rung)} (rung ${index + 1})`])
  if (missing.length === 0) return undefined
  const title = document.stations.find((candidate) => candidate.id === stationId)?.title ?? stationId
  const rungs = missing.length === 1 ? "that rung is" : "those rungs are"
  return `The ladder "${serving.name}" serving "${title}" names ${missing.join(", ")}, which ${missing.length === 1 ? "is" : "are"} not on this machine, so ${rungs} passed over. Add the account in Settings › Accounts, or take the rung off the ladder.`
}

const ladderRefusalOf = (document: StateDocument, station: StationAgents, route: AgentChoice): string | undefined => {
  const ladder = servingLadderOf(document.agents, station)
  if (ladder === undefined) return undefined
  const { onRefusal } = ladder
  const routes = onRefusal === undefined ? ladder.rungs : [...ladder.rungs, ...ladder.rungs.map((rung) => refusalRouteOf(onRefusal, rung))]
  return routes.some((candidate) => isSameAccount(candidate, route)) ? servingCrossingOf(document, station.stationId, station.fence) : undefined
}

const stationTitleOf = (document: StateDocument, station: StationAgents): string =>
  document.stations.find((candidate) => candidate.id === station.stationId)?.title ?? station.stationId

const resolveUncappedChoice = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): AgentChoice | undefined => {
  const record = document.stations.find((candidate) => candidate.id === station.stationId)
  const stationOverride = record?.defaults?.agent ?? NO_AGENT_OVERRIDE
  const preferred = servingLadderOf(document.agents, station)?.rungs[0] ?? document.agents?.default
  const global = preferred !== undefined && station.offered.includes(preferred.program) && station.models === undefined ? preferred : NO_AGENT_OVERRIDE
  const isProgramNamed = [explicit, stationOverride, global].some((layer) => layer.program !== undefined)
  if (station.declared === undefined && !isProgramNamed) return undefined
  return resolveAgentChoice({
    explicit,
    station: stationOverride,
    global,
    declared: station.declared ?? "",
    offered: station.offered,
    stationTitle: stationTitleOf(document, station),
  })
}

export type LaunchPreviewScope =
  | { readonly kind: "unknown"; readonly account: string }
  | { readonly kind: "known"; readonly account: string; readonly cwd: string }

export const pendingLaunchScope = (choice: AgentChoice): LaunchPreviewScope => ({ kind: "unknown", account: choice.account ?? OWN_ACCOUNT })
const observedHere = (
  scope: "workspace" | "environment",
  catalog: Partial<Pick<AgentModelCatalog, "observationCwd">>,
  launchScope: LaunchPreviewScope,
): boolean =>
  launchScope.account === OWN_ACCOUNT &&
  (scope === "environment" || launchScope.kind === "known" && launchScope.cwd === catalog.observationCwd)
export const resolveLaunchPreview = (
  choice: AgentChoice,
  program: Pick<AgentProgram, "id" | "label" | "icon" | "launchWear" | "effort" | "opaqueModelAliases">,
  catalog: Pick<AgentModelCatalog, "rows" | "nativeDefault" | "aliases"> & Partial<Pick<AgentModelCatalog, "observationCwd">> | undefined,
  launchScope: LaunchPreviewScope,
): AgentLaunchPreview => {
  const native = catalog?.nativeDefault
  const nativeHere = native !== undefined && observedHere(native.scope, catalog ?? {}, launchScope) ? native : undefined
  const nativeModel = nativeHere?.model
  const model = choice.model === undefined ? program.launchWear?.model ?? nativeModel?.value : modelValueOf(choice.model)
  const row = model === undefined ? undefined : catalogRowOf(catalog, model)
  const opaque = model !== undefined && program.opaqueModelAliases?.includes(model) === true
  const alias = catalog?.aliases
  const aliasHere = alias !== undefined && observedHere(alias.scope, catalog ?? {}, launchScope) ? alias.rows.find(candidate => candidate.value === model) : undefined
  const name = opaque ? aliasHere?.name : row?.name ?? (model !== undefined && model === nativeModel?.value ? nativeModel.name : undefined)
  let shownModel: AgentLaunchPreview["model"] = { kind: "unknown" }
  if (model !== undefined && name === undefined && !opaque) shownModel = { kind: "selected", value: model }
  if (model !== undefined && name !== undefined) shownModel = { kind: "named", value: model, name }
  const effort = choice.effort ?? program.launchWear?.effort ?? nativeHere?.effort
  let shownEffort: AgentLaunchPreview["effort"] = { kind: "unknown" }
  if (program.effort.kind === "none") shownEffort = { kind: "not-offered" }
  if (effort !== undefined) shownEffort = { kind: "named", name: effort }
  return {
    program: { id: program.id, label: program.label ?? program.id, ...(program.icon === undefined ? {} : { icon: program.icon }) },
    model: shownModel,
    effort: shownEffort,
  }
}
/** The ladder serving a station, by its name: the one naming it, else the
 *  one serving the rest when the station's fence admits its rungs; none
 *  otherwise. */
export const stationLadderNamed = (policy: AgentPolicyRecord | undefined, stationId: string, fence: Fence): { readonly name: string; readonly ladder: AgentLadder } | undefined => {
  const ladders = Object.entries(policy?.ladders ?? {})
  const named = ladders.find(([, ladder]) => namedStationsOf(ladder).includes(stationId))
  const found = named ?? ladders.find(([, ladder]) => ladder.stations === REST_OF_STATIONS && ladderCrossing(fence, ladder) === undefined)
  return found === undefined ? undefined : { name: found[0], ladder: found[1] }
}

/** The seat a station declares by this name; refused by name when it declares none. */
export const declaredSeatOf = <Seat>(seats: Readonly<Record<string, Seat>> | undefined, stationId: string, seat: string): Seat => {
  if (seats === undefined || !Object.hasOwn(seats, seat)) speakably(`The station "${stationId}" declares no seat "${seat}".`)
  return seats[seat]!
}

export const stationLadderOf = (policy: AgentPolicyRecord | undefined, stationId: string, fence: Fence): AgentLadder | undefined =>
  stationLadderNamed(policy, stationId, fence)?.ladder

/** The ladder a spawn walks, with its name: its seat's, by name, else its station's. */
export const walkOf = (policy: AgentPolicyRecord | undefined, stationId: string, stationFence: Fence, seatLadder: string | null): { readonly name: string; readonly ladder: AgentLadder } | undefined => {
  if (seatLadder === null) return stationLadderNamed(policy, stationId, stationFence)
  const ladder = policy?.ladders?.[seatLadder]
  return ladder === undefined ? undefined : { name: seatLadder, ladder }
}

const servingLadderOf = (policy: AgentPolicyRecord | undefined, station: StationAgents): AgentLadder | undefined =>
  walkOf(policy, station.stationId, station.fence, station.seatLadder)?.ladder

const modelOf = (choice: AgentChoice): string | undefined => choice.model === undefined ? undefined : modelValueOf(choice.model)

/** Whether a mark keeps this choice out: a mark naming a model keeps out only that model on its credential. */
export const isMarkOn = (mark: { readonly program: string; readonly account?: string; readonly model?: string }, choice: AgentChoice): boolean =>
  isSameAccount(mark, choice) && (mark.model === undefined || mark.model === modelOf(choice))

export const isExhausted = (choice: AgentChoice, ledger: ExhaustionLedger): boolean =>
  ledger.marks.some((mark) =>
    isMarkOn(mark, choice) && (mark.until === undefined || Date.parse(mark.until) > ledger.at))

export const isSameChoice = (left: AgentChoice, right: AgentChoice): boolean =>
  isSameAccount(left, right) && modelOf(left) === modelOf(right)

export const keptEffortOf = (offered: ProgramEffort, asked: string | undefined, rung: string | undefined): string | undefined =>
  asked !== undefined && offered.kind !== "none" && offered.levels.includes(asked) ? asked : rung

export const choiceWordsOf = (choice: AgentChoice): string =>
  [choice.program, ...(choice.model === undefined ? [] : [modelValueOf(choice.model)]), ...(choice.effort === undefined ? [] : [choice.effort])].join(" · ")

export const probeOf = (probes: readonly FallbackProbe[], choice: AgentChoice): FallbackProbe | undefined =>
  probes.find(probe => isSameAccount(probe, choice))
