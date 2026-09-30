/**
 * The one place that decides what a conversation runs on
 * (docs/adr/2026-09-30-agent-policy.md): the precedence of the layers that
 * name an agent, and the fallback ladder walked when a choice is exhausted.
 * Pure: every fact arrives as an argument.
 */

import { speakably } from "../../../../packages/protocol/src/errors"
import type { AgentChoice, AgentOverride } from "../../../../packages/tend/src/index"
import type { StateDocument } from "../state/state-document"

export type AgentLayers = {
  /** The spawn's own words. */
  readonly explicit: AgentOverride
  /** The station's override (`ContextDefaults.agent`). */
  readonly station: AgentOverride
  /** The daemon's default (`AgentPolicyRecord.default`). */
  readonly global: AgentOverride
  /** The station's authored `machine.agent` id. */
  readonly declared: string
  /** The program ids the station's machine offers. */
  readonly offered: readonly string[]
  /** The station's title, for the refusal. */
  readonly stationTitle: string
}

/** A `(program, account)` whose usage is spent, until `until` when the
 *  program said when; without it, until the mark is cleared. */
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

const OWN_ACCOUNT = ""

const accountOf = (choice: { readonly account?: string }): string => choice.account ?? OWN_ACCOUNT

const isSameAccount = (left: ExhaustionMark, right: ExhaustionMark): boolean =>
  left.program === right.program && accountOf(left) === accountOf(right)

const definedFieldsOf = (layer: AgentOverride): AgentOverride =>
  Object.fromEntries(Object.entries(layer).filter(([, value]) => value !== undefined)) as AgentOverride

const overlay = (lower: AgentChoice, layer: AgentOverride): AgentChoice => {
  const named = definedFieldsOf(layer)
  const program = named.program ?? lower.program
  const isAnotherProgram = program !== lower.program
  return isAnotherProgram ? { ...named, program } : { ...lower, ...named, program }
}

/** explicit > station > global > declared. A layer naming another program
 *  discards the model, effort and account the lower layers gave. */
export const resolveAgentChoice = (layers: AgentLayers): AgentChoice => {
  const choice = [layers.global, layers.station, layers.explicit].reduce(overlay, { program: layers.declared })
  if (!layers.offered.includes(choice.program)) {
    speakably(`The station "${layers.stationTitle}" does not offer the agent "${choice.program}".`)
  }
  return choice
}

/** The station a spawn or a start resolves against, as its host sees it. */
export type StationAgents = {
  readonly contextId: string
  readonly declared: string | undefined
  readonly offered: readonly string[]
}

/** The document's layers for one station under the spawn's own words;
 *  undefined when no layer names a program and the station declares none.
 *  The daemon's default is a preference, not a demand: a station whose
 *  machine does not offer its program stands on its own layers. */
export const resolveStationChoice = (
  document: StateDocument,
  station: StationAgents,
  explicit: AgentOverride,
): AgentChoice | undefined => {
  const context = document.contexts.find((candidate) => candidate.id === station.contextId)
  const stationOverride = context?.defaults?.agent ?? NO_AGENT_OVERRIDE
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
    stationTitle: context?.title ?? station.contextId,
  })
}

const isExhausted = (choice: AgentChoice, ledger: ExhaustionLedger): boolean =>
  ledger.marks.some((mark) =>
    isSameAccount(mark, choice) && (mark.until === undefined || Date.parse(mark.until) > ledger.at))

/** The first rung of the ladder on another `(program, account)` whose usage
 *  is not spent at the ledger's instant; undefined when none is left. */
export const nextFallback = (
  ladder: readonly AgentChoice[],
  current: AgentChoice,
  ledger: ExhaustionLedger,
): AgentChoice | undefined =>
  ladder.find((rung) => !isSameAccount(rung, current) && !isExhausted(rung, ledger))
