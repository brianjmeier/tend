/**
 * The one place that decides what a conversation runs on
 * (docs/adr/2026-09-30-agent-policy.md): the precedence of the layers that
 * name an agent, and the fallback ladder walked when a choice is exhausted.
 * Pure: every fact arrives as an argument.
 */

import { speakably } from "../../../../packages/protocol/src/errors"
import type { AgentChoice, AgentOverride } from "../../../../packages/tend/src/index"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import type { AgentPolicyRecord, StateDocument } from "../state/state-document"

export type AgentLayers = {
  /** The spawn's own words. */
  readonly explicit: AgentOverride
  /** The station's override (`StationDefaults.agent`). */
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

const accountOf = (choice: { readonly account?: string }): string => choice.account ?? OWN_ACCOUNT

/** Whether two choices spend the same `(program, account)`. */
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
  readonly stationId: string
  readonly declared: string | undefined
  readonly offered: readonly string[]
}

/** The machine's catalog, and the declared agent even where the catalog
 *  lacks it — a gravestone's repair program. */
export const offeredProgramsOf = <Program extends { readonly id: string }>(
  declared: Program | undefined,
  catalog: readonly Program[],
): readonly Program[] => {
  const isDeclaredListed = declared === undefined || catalog.some((program) => program.id === declared.id)
  return isDeclaredListed ? catalog : [...catalog, declared]
}

/** What every resolution of a station is judged by — spawn, a start at
 *  the action gate, the Settings row — so none can refuse what another
 *  allows. */
export const stationAgentsOf = (
  stationId: string,
  declared: { readonly id: string } | undefined,
  catalog: readonly { readonly id: string }[],
): StationAgents => ({
  stationId,
  declared: declared?.id,
  offered: offeredProgramsOf(declared, catalog).map((program) => program.id),
})

/** The document's layers for one station under the spawn's own words;
 *  undefined when no layer names a program and the station declares none.
 *  The daemon's default is a preference, not a demand: a station whose
 *  machine does not offer its program stands on its own layers. */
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

/** The ladder a policy that names none walks: the person's own Claude
 *  subscription on Opus 5.5 at Claude Code's lowest effort, then Pi on Kimi
 *  K3 at xhigh. A conversation goes back up once the rung it left resets. */
export const TENDS_FALLBACK_LADDER: readonly AgentChoice[] = Object.freeze([
  { program: "claude-code", model: { provider: "", modelId: "claude-opus-5-5" }, effort: "low" },
  { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, effort: "xhigh" },
])

/** The ladder the policy names — an empty one is no fallback — else Tend's. */
export const fallbackLadderOf = (policy: AgentPolicyRecord | undefined): readonly AgentChoice[] =>
  policy?.fallback ?? TENDS_FALLBACK_LADDER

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

/** When a conversation a fallback moved may go back to the choice it came
 *  from: that choice's recorded reset, or later while the ledger still marks
 *  it spent — never, for a mark that names no reset. */
export const returnDueAt = (
  from: { readonly choice: AgentChoice; readonly resetsAt: string },
  ledger: ExhaustionLedger,
): number => {
  const held = ledger.marks
    .filter(mark => isSameAccount(mark, from.choice))
    .map(mark => mark.until === undefined ? Number.POSITIVE_INFINITY : Date.parse(mark.until))
  return Math.max(Date.parse(from.resetsAt), ...held)
}

/** How long a spent limit holds its `(program, account)` when the program
 *  names no reset and no window Tend can measure. */
export const UNMEASURED_HOLD_MS = 5 * 60 * 60 * 1000

const WINDOW_UNIT_MS = { minute: 60_000, hour: 3_600_000, day: 86_400_000 } as const
const WINDOW_COUNT_WORDS: Readonly<Record<string, number>> = { five: 5, seven: 7 }

/** A limit window's length, from the name its program gives it: Codex's
 *  `10080`-minute window arrives as `7_day`, Claude's as `seven_day` or
 *  `five_hour`. Undefined for a name that says no length. */
export const windowLengthOf = (window: string): number | undefined => {
  const match = /^([a-z]+|\d+)_(minute|hour|day)(?:_|$)/.exec(window)
  if (match === null) return undefined
  const [, countWord = "", unit = "minute"] = match
  const count = WINDOW_COUNT_WORDS[countWord] ?? Number(countWord)
  const isMeasured = Number.isSafeInteger(count) && count > 0
  return isMeasured ? count * WINDOW_UNIT_MS[unit as keyof typeof WINDOW_UNIT_MS] : undefined
}

/** Until when a spent limit holds its `(program, account)`: the reset the
 *  program named, else one window's length from `at`, else five hours. */
export const exhaustedUntilOf = (limit: { readonly window: string; readonly resetsAt?: string }, at: number): string =>
  limit.resetsAt ?? new Date(at + (windowLengthOf(limit.window) ?? UNMEASURED_HOLD_MS)).toISOString()
