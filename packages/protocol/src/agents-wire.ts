
import { decodeEfforts } from "./conversation-wire"
import { decodeLaunchPreview } from "./decode"
import { decodeAgentChoice as decodeAgentChoiceOf, decodeAgentOverride as decodeAgentOverrideOf, decodeAgentLadder as decodeAgentLadderOf, decodeAgentRelease, decodeAgentPermissions, decodeAgentMcpServers, decoderWith } from "./decode"
import { CONVERSATION_PROGRAM_STATES, type ConversationProgramState } from "./wire-vocabulary"
import type { AgentChoice, AgentLadder, AgentOverride, AgentPermissions, AgentRelease, McpServers } from "../../tend/src/index"
import type { CredentialAvailability } from "../../tend/src/program-accounts"
import { decodeProxiedServerRow, type ProxiedServer, type ProxiedServerRow } from "./proxied-servers"

export type AgentAccountState = "own" | "tag" | "signed-in" | "signed-out" | "unknown"

export type AgentExhaustion = { readonly window: string; readonly until: string | null; readonly kind?: string; readonly reason?: string }

export type AgentAccountRow = {
  readonly program: string
  readonly name: string
  readonly state: AgentAccountState
  readonly availability?: readonly CredentialAvailability[]
  readonly exhausted?: AgentExhaustion
  readonly nextTry?: string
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
  /** The ladders this station's fence lets its conversations be pinned to. */
  readonly pinnable: readonly string[]
}

type AgentHost = { readonly machine: string; readonly local: boolean }

export type AgentPolicyHost = AgentHost & {
  readonly default?: AgentChoice
  readonly defaultPreview?: AgentLaunchPreview
  readonly ladders: Readonly<Record<string, AgentLadder>>
  readonly ladderPreviews?: Readonly<Record<string, readonly (AgentLaunchPreview | null)[]>>
  readonly handoff: string
  readonly release?: AgentRelease
  readonly permissions?: AgentPermissions
  readonly mcpServers?: McpServers
  readonly stations: readonly AgentStationRow[]
  readonly accounts: readonly AgentAccountRow[]
  readonly proxied: readonly ProxiedServerRow[]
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
  /** By ladder name: the ladder written whole, or null to remove it. */
  readonly ladders?: Readonly<Record<string, AgentLadder | null>>
  readonly handoff?: string | null
  readonly release?: AgentRelease | null
  readonly permissions?: AgentPermissions | null
  /** By server name: the proxied MCP server written whole, or null to remove it. */
  readonly proxied?: Readonly<Record<string, ProxiedServer | null>>
  /** The MCP servers every program on the machine is launched with, written
   *  whole, or null to declare none. */
  readonly mcpServers?: McpServers | null
}

/** The ladders after an edit: each one it names written whole, or removed. */
export const laddersEdited = (
  ladders: Readonly<Record<string, AgentLadder>>,
  edit: Readonly<Record<string, AgentLadder | null>> | undefined,
): Readonly<Record<string, AgentLadder>> => {
  const next = { ...ladders }
  for (const [name, ladder] of Object.entries(edit ?? {})) {
    if (ladder === null) delete next[name]
    else next[name] = ladder
  }
  return next
}

/** One machine's policy change: each machine keeps its own default, ladder,
 *  handoff and release, since what a program offers differs by machine. */
export type AgentPolicyChange = AgentPolicyEdit & { readonly machine: string }

export type AgentPolicyConfigured = FannedIn<AgentHost>

export type AgentSignInStarted = { readonly key: string; readonly url: string; readonly userCode?: string }

export type AgentSignInStatus =
  | { readonly state: "pending" }
  | { readonly state: "checking"; readonly startOver: boolean }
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

const ladderOf = (value: unknown, where: string): AgentLadder => {
  const ladder = knownOf(expectRecord(value, where), ["rungs", "rules", "onRefusal", "stations"])
  const rungs = Array.isArray(ladder.rungs) ? ladder.rungs.map(agentWordsOf) : ladder.rungs
  const rules = knownOf(expectRecord(ladder.rules, "rules"), ["onWarning", "compactFromPercent", "returnOnReset", "probes", "returnAfterRefusal"])
  const probes = Array.isArray(rules.probes) ? rules.probes.map(probeWordsOf) : rules.probes
  const onRefusal = ladder.onRefusal === undefined ? {} : { onRefusal: agentWordsOf(ladder.onRefusal) }
  return decodeAgentLadderOf({ rungs, rules: { ...rules, probes }, ...onRefusal, stations: ladder.stations }, where, refuse)
}

const laddersOf = (value: unknown): Record<string, AgentLadder> =>
  Object.fromEntries(Object.entries(expectRecord(value, "ladders")).map(([name, ladder]) => [name, ladderOf(ladder, `ladders.${name}`)]))

const exhaustionOf = (value: unknown): AgentExhaustion => {
  const exhaustion = expectRecord(value, "exhausted")
  return {
    window: expectString(exhaustion.window, "window"),
    until: expectNullableString(exhaustion.until, "until"),
    ...optional(exhaustion, "kind", (kind) => expectString(kind, "kind")),
    ...optional(exhaustion, "reason", (reason) => expectString(reason, "reason")),
  }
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
    ...optional(row, "nextTry", (value) => expectNonEmptyString(value, "nextTry")),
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
    pinnable: station.pinnable === undefined ? [] : listOf(station.pinnable, (entry) => expectNonEmptyString(entry, "pinnable")),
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

/** A host still on the one-fallback policy answers `fallback`: it reads as
 *  the ladder the state migration makes of it, named default and serving
 *  every station the host lists. */
const hostLaddersOf = (host: Record<string, unknown>, stations: readonly AgentStationRow[]): Record<string, AgentLadder> => {
  if ("ladders" in host || !("fallback" in host)) return laddersOf(host.ladders)
  if (host.fallback === null) return {}
  const fallback = expectRecord(host.fallback, "fallback")
  return { default: ladderOf({ ...fallback, stations: stations.map(station => station.stationId) }, "fallback") }
}

const policyHostOf = (value: unknown): AgentPolicyHost => {
  const host = expectRecord(value, "host")
  const stations = listOf(host.stations, stationOf)
  return {
    ...hostOf(host),
    ...optional(host, "default", decodeAgentChoice),
    ...optional(host, "defaultPreview", (value, where) => decodeLaunchPreview(value, where, refuse)),
    ladders: hostLaddersOf(host, stations),
    ...optional(host, "ladderPreviews", (value, where) => Object.fromEntries(Object.entries(expectRecord(value, where)).map(([name, previews]) =>
      [name, listOf(previews, entry => entry === null ? null : decodeLaunchPreview(entry, where, refuse))]))),
    handoff: expectNonEmptyString(host.handoff, "handoff"),
    ...optional(host, "release", (value, where) => decodeAgentRelease(value, where, refuse)),
    ...optional(host, "permissions", (value, where) => decodeAgentPermissions(value, where, refuse)),
    ...optional(host, "mcpServers", (value, where) => decodeAgentMcpServers(value, where, refuse)),
    stations,
    accounts: listOf(host.accounts, accountOf),
    proxied: host.proxied === undefined ? [] : listOf(host.proxied, (row) => decodeProxiedServerRow(row, "proxied", refuse)),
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
  const state = expectOneOf(status.state, ["pending", "checking", "signed-in", "failed"] as const, "state")
  if (state === "failed") return { state, detail: expectString(status.detail, "detail") }
  if (state === "checking") return { state, startOver: expectBoolean(status.startOver, "startOver") }
  return { state }
}
