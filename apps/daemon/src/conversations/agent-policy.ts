
import { speakably } from "../../../../packages/protocol/src/errors"
import type { AgentChoice, AgentModel, AgentOverride, AgentModelCatalog, AgentProgram, FallbackProbe, ProgramEffort } from "../../../../packages/tend/src/index"
import { modelValueOf } from "../../../../packages/tend/src/agent-model"
import type { AgentLaunchPreview } from "../../../../packages/protocol/src/agents-wire"
import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import type { AgentPolicyRecord, StateDocument } from "../state/state-document"
import { catalogRowOf, choiceRefusal, isDeclaredDefaultUsable, type StationModelGate } from "./model-limits"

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
}

export type ExhaustionLedger = {
  readonly at: number
  readonly marks: readonly ExhaustionMark[]
}

export const NO_AGENT_OVERRIDE: AgentOverride = Object.freeze({})

type Account = { readonly program: string; readonly account?: string; readonly model?: AgentModel }

export const ledgerAccountOf = (choice: Account): string | undefined =>
  choice.account ?? (choice.model !== undefined && "provider" in choice.model ? choice.model.provider : undefined)

const accountOf = (choice: Account): string => ledgerAccountOf(choice) ?? OWN_ACCOUNT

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
): StationAgents => ({
  stationId,
  declared: declared?.id,
  offered: offeredProgramsOf(declared, catalog).map((program) => program.id),
  models,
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

export const resolveStationLaunch = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): StationLaunch | undefined => {
  const choice = resolveUncappedChoice(document, station, explicit)
  return station.models === undefined
    ? choice === undefined ? undefined : { choice }
    : launchWithin(station.models, choice, explicit)
}

const resolveUncappedChoice = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): AgentChoice | undefined => {
  const record = document.stations.find((candidate) => candidate.id === station.stationId)
  const stationOverride = record?.defaults?.agent ?? NO_AGENT_OVERRIDE
  const preferred = document.agents?.default
  const global = preferred !== undefined && station.offered.includes(preferred.program) && station.models === undefined ? preferred : NO_AGENT_OVERRIDE
  const isProgramNamed = [explicit, stationOverride, global].some((layer) => layer.program !== undefined)
  if (station.declared === undefined && !isProgramNamed) return undefined
  return resolveAgentChoice({
    explicit,
    station: stationOverride,
    global,
    declared: station.declared ?? "",
    offered: station.offered,
    stationTitle: record?.title ?? station.stationId,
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
export const fallbackLadderOf = (policy: AgentPolicyRecord | undefined): readonly AgentChoice[] =>
  policy?.fallback?.rungs ?? []

export const isExhausted = (choice: AgentChoice, ledger: ExhaustionLedger): boolean =>
  ledger.marks.some((mark) =>
    isSameAccount(mark, choice) && (mark.until === undefined || Date.parse(mark.until) > ledger.at))

export const nextFallback = (
  ladder: readonly AgentChoice[],
  current: AgentChoice,
  ledger: ExhaustionLedger,
): AgentChoice | undefined =>
  ladder.find((rung) => !isSameAccount(rung, current) && !isExhausted(rung, ledger))

const modelOf = (choice: AgentChoice): string | undefined => choice.model === undefined ? undefined : modelValueOf(choice.model)

export const isSameChoice = (left: AgentChoice, right: AgentChoice): boolean =>
  isSameAccount(left, right) && modelOf(left) === modelOf(right)

export const keptEffortOf = (offered: ProgramEffort, asked: string | undefined, rung: string | undefined): string | undefined =>
  asked !== undefined && offered.kind !== "none" && offered.levels.includes(asked) ? asked : rung

export const choiceWordsOf = (choice: AgentChoice): string =>
  [choice.program, ...(choice.model === undefined ? [] : [modelValueOf(choice.model)]), ...(choice.effort === undefined ? [] : [choice.effort])].join(" · ")

export const returnDueAt = (
  from: { readonly choice: AgentChoice; readonly resetsAt: string },
  ledger: ExhaustionLedger,
): number => {
  const held = ledger.marks
    .filter(mark => isSameAccount(mark, from.choice))
    .map(mark => mark.until === undefined ? Number.POSITIVE_INFINITY : Date.parse(mark.until))
  return Math.max(Date.parse(from.resetsAt), ...held)
}

export const UNMEASURED_HOLD_MS = 5 * 60 * 60 * 1000

const WINDOW_UNIT_MS = { minute: 60_000, hour: 3_600_000, day: 86_400_000 } as const
const WINDOW_COUNT_WORDS: Readonly<Record<string, number>> = { five: 5, seven: 7 }

export const windowLengthOf = (window: string): number | undefined => {
  const match = /^([a-z]+|\d+)_(minute|hour|day)(?:_|$)/.exec(window)
  if (match === null) return undefined
  const [, countWord = "", unit = "minute"] = match
  const count = WINDOW_COUNT_WORDS[countWord] ?? Number(countWord)
  const isMeasured = Number.isSafeInteger(count) && count > 0
  return isMeasured ? count * WINDOW_UNIT_MS[unit as keyof typeof WINDOW_UNIT_MS] : undefined
}

export const probeOf = (probes: readonly FallbackProbe[], choice: AgentChoice): FallbackProbe | undefined =>
  probes.find(probe => isSameAccount(probe, choice))

export const exhaustedUntilOf = (limit: { readonly window: string; readonly resetsAt?: string }, at: number, isProbed: boolean): string | null => {
  if (limit.window === SIGNED_OUT_WINDOW) return null
  if (limit.resetsAt !== undefined) return limit.resetsAt
  if (isProbed) return null
  return new Date(at + (windowLengthOf(limit.window) ?? UNMEASURED_HOLD_MS)).toISOString()
}
