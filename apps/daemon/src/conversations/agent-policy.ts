
import { speakably } from "../../../../packages/protocol/src/errors"
import type { AgentChoice, AgentOverride } from "../../../../packages/tend/src/index"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import type { AgentPolicyRecord, StateDocument } from "../state/state-document"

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

const accountOf = (choice: { readonly account?: string }): string => choice.account ?? OWN_ACCOUNT

export const isSameAccount = (left: ExhaustionMark, right: ExhaustionMark): boolean =>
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
): StationAgents => ({
  stationId,
  declared: declared?.id,
  offered: offeredProgramsOf(declared, catalog).map((program) => program.id),
})

export const resolveStationChoice = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): AgentChoice | undefined => {
  const record = document.stations.find((candidate) => candidate.id === station.stationId)
  const stationOverride = record?.defaults?.agent ?? NO_AGENT_OVERRIDE
  const preferred = document.agents?.default
  const global = preferred !== undefined && station.offered.includes(preferred.program) ? preferred : NO_AGENT_OVERRIDE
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

export const fallbackLadderOf = (policy: AgentPolicyRecord | undefined): readonly AgentChoice[] =>
  policy?.fallback?.rungs ?? []

const isExhausted = (choice: AgentChoice, ledger: ExhaustionLedger): boolean =>
  ledger.marks.some((mark) =>
    isSameAccount(mark, choice) && (mark.until === undefined || Date.parse(mark.until) > ledger.at))

export const nextFallback = (
  ladder: readonly AgentChoice[],
  current: AgentChoice,
  ledger: ExhaustionLedger,
): AgentChoice | undefined =>
  ladder.find((rung) => !isSameAccount(rung, current) && !isExhausted(rung, ledger))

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

export const exhaustedUntilOf = (limit: { readonly window: string; readonly resetsAt?: string }, at: number): string =>
  limit.resetsAt ?? new Date(at + (windowLengthOf(limit.window) ?? UNMEASURED_HOLD_MS)).toISOString()
