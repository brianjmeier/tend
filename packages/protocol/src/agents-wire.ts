
import { decodeEfforts } from "./conversation-wire"
import { decodeLaunchPreview } from "./decode"
import { decodeAgentChoice as decodeAgentChoiceOf, decodeAgentOverride as decodeAgentOverrideOf, decodeAgentFallback as decodeAgentFallbackOf, decodeAgentRelease, decodeAgentPermissions, decoderWith } from "./decode"
import { CONVERSATION_PROGRAM_STATES, type ConversationProgramState } from "./wire-vocabulary"
import type { AgentChoice, AgentFallback, AgentOverride, AgentPermissions, AgentRelease } from "../../tend/src/index"
import type { CredentialAvailability } from "../../tend/src/program-accounts"

export type AgentAccountState = "own" | "tag" | "signed-in" | "signed-out" | "unknown"

export type AgentExhaustion = { readonly window: string; readonly until: string | null }

export type AgentAccountRow = {
  readonly program: string
  readonly name: string
  readonly state: AgentAccountState
  readonly availability?: readonly CredentialAvailability[]
  readonly exhausted?: AgentExhaustion
}

export type AgentLaunchModel =
  | { readonly kind: "named"; readonly value: string; readonly name: string }
  | { readonly kind: "selected"; readonly value: string }
  | { readonly kind: "unknown" }

export type AgentLaunchEffort =
  | { readonly kind: "named"; readonly name: string }
  | { readonly kind: "unknown" }
  | { readonly kind: "not-offered" }

/** The choice a session started with no explicit selection will actually launch on,
 * resolved by the daemon that owns its station and the program it runs. */
export type AgentLaunchPreview = {
  readonly program: { readonly id: string; readonly label: string; readonly icon?: string }
  readonly model: AgentLaunchModel
  readonly effort: AgentLaunchEffort
}

export type AgentStationProgram = {
  readonly id: string
  readonly label: string
  readonly icon?: string
  readonly state: ConversationProgramState
  readonly available: boolean
  readonly reason?: string
  readonly efforts?: readonly string[]
  readonly catalog: unknown
}

export type AgentStationRow = {
  readonly stationId: string
  readonly title: string
  readonly declared: string
  readonly override?: AgentOverride
  readonly effective?: AgentChoice
  readonly launchPreview?: AgentLaunchPreview
  readonly refusal?: string
  readonly programs: readonly AgentStationProgram[]
}

type AgentHost = { readonly machine: string; readonly local: boolean }

export type AgentPolicyHost = AgentHost & {
  readonly default?: AgentChoice
  readonly defaultPreview?: AgentLaunchPreview
  readonly fallback: AgentFallback | null
  readonly rungPreviews?: readonly (AgentLaunchPreview | null)[]
  readonly handoff: string
  readonly release?: AgentRelease
  readonly permissions?: AgentPermissions
  readonly stations: readonly AgentStationRow[]
  readonly accounts: readonly AgentAccountRow[]
}

export type MachineUnreachable = { readonly machineId: string; readonly detail: string }

type FannedIn<Host> = {
  readonly hosts: readonly Host[]
  readonly unreachable: readonly MachineUnreachable[]
}

export type AgentPolicyListing = FannedIn<AgentPolicyHost>

export type AgentAccountHost = AgentHost & { readonly accounts: readonly AgentAccountRow[] }

export type AgentAccountListing = FannedIn<AgentAccountHost>

export type AgentPolicyEdit = {
  readonly default?: AgentChoice | null
  readonly fallback?: AgentFallback | null
  readonly handoff?: string | null
  readonly release?: AgentRelease | null
  readonly permissions?: AgentPermissions | null
}

/** One machine's policy change: each machine keeps its own default, ladder,
 *  handoff and release, since what a program offers differs by machine. */
export type AgentPolicyChange = AgentPolicyEdit & { readonly machine: string }

export type AgentPolicyConfigured = FannedIn<AgentHost>

export type AgentSignInStarted = { readonly key: string; readonly url: string; readonly userCode?: string }

export type AgentSignInStatus =
  | { readonly state: "pending" }
  | { readonly state: "signed-in" }
  | { readonly state: "failed"; readonly detail: string }

const ACCOUNT_STATES: readonly AgentAccountState[] = ["own", "tag", "signed-in", "signed-out", "unknown"]

const { refuse, expectRecord, expectString, expectNonEmptyString, expectNullableString, expectBoolean, expectOneOf } = decoderWith(() => {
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

const knownOf = (record: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]))

const agentWordsOf = (value: unknown): Record<string, unknown> => {
  const choice = knownOf(expectRecord(value, "agent"), ["program", "model", "effort", "account"])
  return Object.hasOwn(choice, "model") ? { ...choice, model: knownOf(expectRecord(choice.model, "model"), ["provider", "modelId"]) } : choice
}

const probeWordsOf = (value: unknown): Record<string, unknown> => {
  const probe = knownOf(expectRecord(value, "probe"), ["program", "account", "model", "effort", "everyMinutes"])
  return { ...probe, model: knownOf(expectRecord(probe.model, "model"), ["provider", "modelId"]) }
}

const decodeAgentOverride = (value: unknown): AgentOverride => decodeAgentOverrideOf(agentWordsOf(value), "agent", refuse)

const decodeAgentChoice = (value: unknown): AgentChoice => decodeAgentChoiceOf(agentWordsOf(value), "agent", refuse)

const fallbackOf = (value: unknown): AgentFallback => {
  const fallback = knownOf(expectRecord(value, "fallback"), ["rungs", "rules", "onRefusal"])
  const rungs = Array.isArray(fallback.rungs) ? fallback.rungs.map(agentWordsOf) : fallback.rungs
  const rules = knownOf(expectRecord(fallback.rules, "rules"), ["onWarning", "compactFromPercent", "returnOnReset", "probes", "returnAfterRefusal"])
  const probes = Array.isArray(rules.probes) ? rules.probes.map(probeWordsOf) : rules.probes
  const onRefusal = fallback.onRefusal === undefined ? {} : { onRefusal: agentWordsOf(fallback.onRefusal) }
  return decodeAgentFallbackOf({ rungs, rules: { ...rules, probes }, ...onRefusal }, "fallback", refuse)
}

const exhaustionOf = (value: unknown): AgentExhaustion => {
  const exhaustion = expectRecord(value, "exhausted")
  return { window: expectString(exhaustion.window, "window"), until: expectNullableString(exhaustion.until, "until") }
}

const availabilityOf = (value: unknown): readonly CredentialAvailability[] =>
  listOf(value, (entry) => {
    const rule = expectRecord(entry, "availability")
    return {
      kind: expectOneOf(rule.kind, ["scheduled"] as const, "kind"),
      window: expectNonEmptyString(rule.window, "window"),
      at: expectNonEmptyString(rule.at, "at"),
      zone: expectNonEmptyString(rule.zone, "zone"),
    }
  })

const accountOf = (value: unknown): AgentAccountRow => {
  const row = expectRecord(value, "account")
  return {
    program: expectNonEmptyString(row.program, "program"),
    name: expectNonEmptyString(row.name, "name"),
    state: expectOneOf(row.state, ACCOUNT_STATES, "state"),
    ...(row.availability === undefined ? {} : { availability: availabilityOf(row.availability) }),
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
    ...optional(station, "launchPreview", (value, where) => decodeLaunchPreview(value, where, refuse)),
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
    ...optional(host, "defaultPreview", (value, where) => decodeLaunchPreview(value, where, refuse)),
    fallback: host.fallback === null ? null : fallbackOf(host.fallback),
    ...optional(host, "rungPreviews", (value, where) => listOf(value, entry => entry === null ? null : decodeLaunchPreview(entry, where, refuse))),
    handoff: expectNonEmptyString(host.handoff, "handoff"),
    ...optional(host, "release", (value, where) => decodeAgentRelease(value, where, refuse)),
    ...optional(host, "permissions", (value, where) => decodeAgentPermissions(value, where, refuse)),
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
