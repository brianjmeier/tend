/**
 * Settings › Agents on the wire: `agents.policy` (per host, the Tend-wide
 * default, the fallback ladder, the handoff strategy, every agent station's
 * override and effective choice with the programs it offers, and the host's
 * accounts), `accounts.list`, and the answers of `agents.configure` and the
 * sign-in verbs. Decoding rebuilds every object from its known fields alone,
 * so nothing else a far daemon answers crosses a hop. A program's model
 * catalog rides as the `stations.models` answer it is, opaque here as it is
 * on that read.
 */

import { decodeEfforts } from "./conversation-wire"
import { decodeAgentChoice as decodeAgentChoiceOf, decodeAgentOverride as decodeAgentOverrideOf, decodeAgentFallback as decodeAgentFallbackOf, decoderWith } from "./decode"
import { CONVERSATION_PROGRAM_STATES, type ConversationProgramState } from "./wire-vocabulary"
import type { AgentChoice, AgentFallback, AgentOverride } from "../../tend/src/index"

export type AgentAccountState = "own" | "signed-in" | "signed-out" | "unknown"

export type AgentExhaustion = { readonly window: string; readonly until: string }

export type AgentAccountRow = {
  readonly program: string
  readonly name: string
  readonly state: AgentAccountState
  readonly exhausted?: AgentExhaustion
}

export type AgentStationProgram = {
  readonly id: string
  readonly label: string
  readonly icon?: string
  readonly state: ConversationProgramState
  readonly available: boolean
  readonly reason?: string
  /** The efforts the program accepts, offered before any conversation runs it. */
  readonly efforts?: readonly string[]
  /** The `stations.models` answer for this station and program. */
  readonly catalog: unknown
}

export type AgentStationRow = {
  readonly stationId: string
  readonly title: string
  /** The station's authored `machine.agent`. */
  readonly declared: string
  readonly override?: AgentOverride
  /** What a spawn naming nothing starts on; absent when resolution refuses. */
  readonly effective?: AgentChoice
  readonly refusal?: string
  readonly programs: readonly AgentStationProgram[]
}

type AgentHost = { readonly machine: string; readonly local: boolean }

export type AgentPolicyHost = AgentHost & {
  readonly default?: AgentChoice
  /** The ladder a spent agent walks and its rules; null is no fallback. */
  readonly fallback: AgentFallback | null
  /** The handoff strategy's id; the shipped `compact-on-target` when unset. */
  readonly handoff: string
  readonly stations: readonly AgentStationRow[]
  readonly accounts: readonly AgentAccountRow[]
}

export type MachineUnreachable = { readonly machineId: string; readonly detail: string }

/** A read or verb fanned in across machines: who answered, and who could not be reached. */
type FannedIn<Host> = {
  readonly hosts: readonly Host[]
  readonly unreachable: readonly MachineUnreachable[]
}

export type AgentPolicyListing = FannedIn<AgentPolicyHost>

export type AgentAccountHost = AgentHost & { readonly accounts: readonly AgentAccountRow[] }

export type AgentAccountListing = FannedIn<AgentAccountHost>

/** `agents.configure`: each key present replaces its field; `null` clears. */
export type AgentPolicyChange = {
  readonly default?: AgentChoice | null
  readonly fallback?: AgentFallback | null
  readonly handoff?: string | null
}

/** The hosts that took an `agents.configure`, and those it could not reach. */
export type AgentPolicyConfigured = FannedIn<AgentHost>

export type AgentSignInStarted = { readonly key: string; readonly url: string; readonly userCode?: string }

export type AgentSignInStatus =
  | { readonly state: "pending" }
  | { readonly state: "signed-in" }
  | { readonly state: "failed"; readonly detail: string }

const ACCOUNT_STATES: readonly AgentAccountState[] = ["own", "signed-in", "signed-out", "unknown"]

const { refuse, expectRecord, expectString, expectNonEmptyString, expectBoolean, expectOneOf } = decoderWith(() => {
  throw new Error("The agents answer was refused.")
})

const listOf = <Item>(value: unknown, item: (entry: unknown) => Item): Item[] =>
  Array.isArray(value) ? value.map(item) : refuse("list")

const optional = <Key extends string, Value>(
  record: Record<string, unknown>,
  key: Key,
  decode: (value: unknown, where: string) => Value,
): { [K in Key]?: Value } =>
  (record[key] === undefined ? {} : { [key]: decode(record[key], key) }) as { [K in Key]?: Value }

/** The keys of `record` the decoder reads: an answer may carry more. */
const knownOf = (record: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]))

const agentWordsOf = (value: unknown): Record<string, unknown> => {
  const choice = knownOf(expectRecord(value, "agent"), ["program", "model", "effort", "account"])
  return Object.hasOwn(choice, "model") ? { ...choice, model: knownOf(expectRecord(choice.model, "model"), ["provider", "modelId"]) } : choice
}

const decodeAgentOverride = (value: unknown): AgentOverride => decodeAgentOverrideOf(agentWordsOf(value), "agent", refuse)

const decodeAgentChoice = (value: unknown): AgentChoice => decodeAgentChoiceOf(agentWordsOf(value), "agent", refuse)

const fallbackOf = (value: unknown): AgentFallback => {
  const fallback = knownOf(expectRecord(value, "fallback"), ["rungs", "rules"])
  const rungs = Array.isArray(fallback.rungs) ? fallback.rungs.map(agentWordsOf) : fallback.rungs
  const rules = knownOf(expectRecord(fallback.rules, "rules"), ["onWarning", "compactFromPercent", "returnOnReset"])
  return decodeAgentFallbackOf({ rungs, rules }, "fallback", refuse)
}

const exhaustionOf = (value: unknown): AgentExhaustion => {
  const exhaustion = expectRecord(value, "exhausted")
  return { window: expectString(exhaustion.window, "window"), until: expectString(exhaustion.until, "until") }
}

const accountOf = (value: unknown): AgentAccountRow => {
  const row = expectRecord(value, "account")
  return {
    program: expectNonEmptyString(row.program, "program"),
    name: expectNonEmptyString(row.name, "name"),
    state: expectOneOf(row.state, ACCOUNT_STATES, "state"),
    ...optional(row, "exhausted", exhaustionOf),
  }
}

const programOf = (value: unknown): AgentStationProgram => {
  const program = expectRecord(value, "program")
  return {
    id: expectNonEmptyString(program.id, "id"),
    label: expectString(program.label, "label"),
    ...optional(program, "icon", expectString),
    state: expectOneOf(program.state, CONVERSATION_PROGRAM_STATES, "state"),
    available: expectBoolean(program.available, "available"),
    ...optional(program, "reason", expectString),
    ...optional(program, "efforts", (value, where) => decodeEfforts(value, where, refuse)),
    catalog: program.catalog,
  }
}

const stationOf = (value: unknown): AgentStationRow => {
  const station = expectRecord(value, "station")
  return {
    stationId: expectNonEmptyString(station.stationId, "stationId"),
    title: expectString(station.title, "title"),
    declared: expectNonEmptyString(station.declared, "declared"),
    ...optional(station, "override", decodeAgentOverride),
    ...optional(station, "effective", decodeAgentChoice),
    ...optional(station, "refusal", expectString),
    programs: listOf(station.programs, programOf),
  }
}

const unreachableOf = (value: unknown): MachineUnreachable => {
  const entry = expectRecord(value, "unreachable")
  return { machineId: expectString(entry.machineId, "machineId"), detail: expectString(entry.detail, "detail") }
}

const hostOf = (host: Record<string, unknown>): AgentHost => ({
  machine: expectNonEmptyString(host.machine, "machine"),
  local: expectBoolean(host.local, "local"),
})

const policyHostOf = (value: unknown): AgentPolicyHost => {
  const host = expectRecord(value, "host")
  return {
    ...hostOf(host),
    ...optional(host, "default", decodeAgentChoice),
    fallback: host.fallback === null ? null : fallbackOf(host.fallback),
    handoff: expectNonEmptyString(host.handoff, "handoff"),
    stations: listOf(host.stations, stationOf),
    accounts: listOf(host.accounts, accountOf),
  }
}

const accountHostOf = (value: unknown): AgentAccountHost => {
  const host = expectRecord(value, "host")
  return { ...hostOf(host), accounts: listOf(host.accounts, accountOf) }
}

const fannedIn = <Host>(where: string, hostOfEntry: (value: unknown) => Host) => (value: unknown): FannedIn<Host> => {
  const answer = expectRecord(value, where)
  return { hosts: listOf(answer.hosts, hostOfEntry), unreachable: listOf(answer.unreachable, unreachableOf) }
}

export const decodeAgentPolicyListing: (value: unknown) => AgentPolicyListing = fannedIn("listing", policyHostOf)

export const decodeAgentAccountListing: (value: unknown) => AgentAccountListing = fannedIn("listing", accountHostOf)

export const decodeAgentAccountRow = accountOf

export const decodeAgentPolicyConfigured: (value: unknown) => AgentPolicyConfigured =
  fannedIn("configured", (value) => hostOf(expectRecord(value, "host")))

export const decodeAgentSignInStarted = (value: unknown): AgentSignInStarted => {
  const started = expectRecord(value, "sign-in")
  return {
    key: expectNonEmptyString(started.key, "key"),
    url: expectNonEmptyString(started.url, "url"),
    ...optional(started, "userCode", expectNonEmptyString),
  }
}

export const decodeAgentSignInStatus = (value: unknown): AgentSignInStatus => {
  const status = expectRecord(value, "sign-in")
  const state = expectOneOf(status.state, ["pending", "signed-in", "failed"] as const, "state")
  if (state === "failed") return { state, detail: expectString(status.detail, "detail") }
  return { state }
}
