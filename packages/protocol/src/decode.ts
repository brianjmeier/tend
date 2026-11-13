
import {
  ASK_KINDS,
  GLANCE_LINE_MAX,
  hasExactKeys,
  isProgramIcon,
  isProgramLabel,
  isRecord,
  isWebAddress,
  PROGRAM_LABEL_MAX,
  QUESTION_KINDS,
  SESSION_REF_OPTIONAL_KEYS,
  SESSION_REF_REQUIRED_KEYS,
  SESSION_REF_TARGET_KEYS,
  type AgentWait,
  type MemoryHold,
  type MovedFor,
  type TurnEnd,
  TURN_STOPPERS,
  type ConversationAsk,
  type WireChecker,
  type WireRequestCounts,
  type ConversationAskOption,
  type ConversationQuestion,
  type WireSessionRef,
  isStationId,
} from "./wire-vocabulary"
import type { AgentLaunchPreview } from "./agents-wire"
import type { AgentModel } from "../../tend/src/agent-model"
import { REFUSAL_RETURNS, RELEASE_MINUTES_MAX, REST_OF_STATIONS, WARNING_MOVES, namedStationsOf, type AgentFallback, type AgentLadder, type AgentRelease, type FallbackProbe, type FallbackRules } from "../../tend/src/handoff"
import { PERMISSION_LIMIT_MAX, type AgentPermissions } from "../../tend/src/permissions"
import { TEND_MCP_SERVER, type McpServer, type McpServers } from "../../tend/src/mcp-registration"

export type Refuse = (detail: string) => never

export const expectRecord = (value: unknown, where: string, refuse: Refuse): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  return value
}

export const expectList = <Value>(
  value: unknown,
  where: string,
  refuse: Refuse,
  decode: (entry: unknown, at: string, refuse: Refuse) => Value,
): Value[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => decode(entry, `${where}[${index}]`, refuse))
}

export const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
  refuse: Refuse,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) {
      refuse(`${where} carries an unknown key "${key}"`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

export const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): void => expectKeys(value, keys, [], where, refuse)

export const expectExactRecord = (
  value: unknown,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): Record<string, unknown> => {
  const record = expectRecord(value, where, refuse)
  if (!hasExactKeys(record, keys)) expectExactKeys(record, keys, where, refuse)
  return record
}

export const expectString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

export const expectNonEmptyString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) refuse(`${where} must be a non-empty string`)
  return value
}

export const expectNullableString = (value: unknown, where: string, refuse: Refuse): string | null =>
  value === null ? null : expectString(value, where, refuse)

export const expectBoolean = (value: unknown, where: string, refuse: Refuse): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

export const expectTrue = (value: unknown, where: string, refuse: Refuse): true =>
  value === true ? true : refuse(`${where} must be true when present`)

export const expectSafeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) refuse(`${where} must be an integer`)
  return value
}

export const expectNonNegativeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    refuse(`${where} must be a non-negative integer`)
  }
  return value
}

export const expectOneOf = <T extends string>(
  value: unknown,
  words: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (!(words as readonly unknown[]).includes(value)) refuse(`${where} is unknown`)
  return value as T
}

export const decoderWith = (refuse: Refuse) => ({
  refuse,
  expectRecord: (value: unknown, where: string) => expectRecord(value, where, refuse),
  expectKeys: (value: Record<string, unknown>, required: readonly string[], optional: readonly string[], where: string) =>
    expectKeys(value, required, optional, where, refuse),
  expectExactKeys: (value: Record<string, unknown>, keys: readonly string[], where: string) =>
    expectExactKeys(value, keys, where, refuse),
  expectExactRecord: (value: unknown, keys: readonly string[], where: string) =>
    expectExactRecord(value, keys, where, refuse),
  expectString: (value: unknown, where: string) => expectString(value, where, refuse),
  expectNonEmptyString: (value: unknown, where: string) => expectNonEmptyString(value, where, refuse),
  expectNullableString: (value: unknown, where: string) => expectNullableString(value, where, refuse),
  expectBoolean: (value: unknown, where: string) => expectBoolean(value, where, refuse),
  expectTrue: (value: unknown, where: string) => expectTrue(value, where, refuse),
  expectSafeInteger: (value: unknown, where: string) => expectSafeInteger(value, where, refuse),
  expectNonNegativeInteger: (value: unknown, where: string) => expectNonNegativeInteger(value, where, refuse),
  expectOneOf: <T extends string>(value: unknown, words: readonly T[], where: string) => expectOneOf(value, words, where, refuse),
})

export const decodeAgentModel = (
  value: unknown,
  where: string,
  refuse: Refuse,
): AgentModel => {
  const model = expectRecord(value, where, refuse)
  expectKeys(model, ["modelId"], ["provider"], where, refuse)
  const modelId = expectNonEmptyString(model.modelId, `${where}.modelId`, refuse)
  return Object.hasOwn(model, "provider")
    ? { provider: expectNonEmptyString(model.provider, `${where}.provider`, refuse), modelId }
    : { modelId }
}

export const decodeAgentWait = (value: unknown, where: string, refuse: Refuse): AgentWait => {
  const wait = expectExactRecord(value, Object.hasOwn(expectRecord(value, where, refuse), "waitsFor") ? ["until", "waitsFor"] : ["until"], where, refuse)
  const until = expectNullableString(wait.until, `${where}.until`, refuse)
  if (until !== null && Number.isNaN(Date.parse(until))) refuse(`${where}.until must be a time`)
  if (wait.waitsFor !== undefined && wait.waitsFor !== "sign-in") refuse(`${where}.waitsFor must be "sign-in"`)
  return wait.waitsFor === "sign-in" ? { until, waitsFor: "sign-in" } : { until }
}

const decodeInterrupted = (record: Record<string, unknown>, where: string, refuse: Refuse): TurnEnd => {
  if (!Object.hasOwn(record, "by")) {
    expectExactKeys(record, ["kind"], where, refuse)
    return { kind: "interrupted", by: "tend" }
  }
  expectExactKeys(record, ["kind", "by"], where, refuse)
  return { kind: "interrupted", by: expectOneOf(record.by, TURN_STOPPERS, `${where}.by`, refuse) }
}

export const decodeTurnEnd = (value: unknown, where: string, refuse: Refuse): TurnEnd => {
  const record = expectRecord(value, where, refuse)
  if (record.kind === "ended") {
    expectExactKeys(record, ["kind"], where, refuse)
    return { kind: "ended" }
  }
  if (record.kind === "interrupted") return decodeInterrupted(record, where, refuse)
  if (record.kind !== "exited") refuse(`${where}.kind is not a turn end`)
  expectExactKeys(record, ["kind", "code"], where, refuse)
  if (record.code !== null && !Number.isSafeInteger(record.code)) refuse(`${where}.code must be an integer or null`)
  return { kind: "exited", code: record.code as number | null }
}

export const decodeMovedFor = (value: unknown, where: string, refuse: Refuse): MovedFor => {
  const moved = expectExactRecord(value, ["from", "until"], where, refuse)
  const from = expectNonEmptyString(moved.from, `${where}.from`, refuse)
  const until = expectNonEmptyString(moved.until, `${where}.until`, refuse)
  if (Number.isNaN(Date.parse(until))) refuse(`${where}.until must be a time`)
  return { from, until }
}

export const decodeMemoryHold = (value: unknown, where: string, refuse: Refuse): MemoryHold => {
  const hold = expectRecord(value, where, refuse)
  expectKeys(hold, ["since"], ["for"], where, refuse)
  const since = expectNullableString(hold.since, `${where}.since`, refuse)
  if (since === null || Number.isNaN(Date.parse(since))) refuse(`${where}.since must be a time`)
  if (hold.for !== undefined && hold.for !== "memory" && hold.for !== "cpu") refuse(`${where}.for must be "memory" or "cpu"`)
  return { since: since as string, for: hold.for === "cpu" ? "cpu" : "memory" }
}

export const decodeFallbackProbe = (value: unknown, where: string, refuse: Refuse): FallbackProbe => {
  const probe = expectRecord(value, where, refuse)
  expectKeys(probe, ["program", "model", "effort", "everyMinutes"], ["account"], where, refuse)
  const everyMinutes = expectSafeInteger(probe.everyMinutes, `${where}.everyMinutes`, refuse)
  if (everyMinutes < 1) refuse(`${where}.everyMinutes must be at least 1`)
  return {
    program: expectNonEmptyString(probe.program, `${where}.program`, refuse),
    ...(Object.hasOwn(probe, "account") ? { account: expectNonEmptyString(probe.account, `${where}.account`, refuse) } : {}),
    model: decodeAgentModel(probe.model, `${where}.model`, refuse),
    effort: expectNonEmptyString(probe.effort, `${where}.effort`, refuse),
    everyMinutes,
  }
}

export const decodeFallbackRules = (value: unknown, where: string, refuse: Refuse): FallbackRules => {
  const rules = expectRecord(value, where, refuse)
  expectKeys(rules, ["onWarning", "compactFromPercent", "returnOnReset", "probes"], ["returnAfterRefusal"], where, refuse)
  const compactFromPercent = expectSafeInteger(rules.compactFromPercent, `${where}.compactFromPercent`, refuse)
  if (compactFromPercent < 0 || compactFromPercent > 100) refuse(`${where}.compactFromPercent must be a percent from 0 to 100`)
  if (!Array.isArray(rules.probes)) refuse(`${where}.probes must be an array of probes`)
  return {
    onWarning: expectOneOf(rules.onWarning, WARNING_MOVES, `${where}.onWarning`, refuse),
    compactFromPercent,
    returnOnReset: expectBoolean(rules.returnOnReset, `${where}.returnOnReset`, refuse),
    probes: (rules.probes as unknown[]).map((probe, index) => decodeFallbackProbe(probe, `${where}.probes[${index}]`, refuse)),
    ...(Object.hasOwn(rules, "returnAfterRefusal") ? { returnAfterRefusal: expectOneOf(rules.returnAfterRefusal, REFUSAL_RETURNS, `${where}.returnAfterRefusal`, refuse) } : {}),
  }
}

export const decodeAgentFallback = (value: unknown, where: string, refuse: Refuse): AgentFallback => {
  const fallback = expectRecord(value, where, refuse)
  expectKeys(fallback, ["rungs", "rules"], ["onRefusal"], where, refuse)
  if (!Array.isArray(fallback.rungs) || fallback.rungs.length === 0) refuse(`${where}.rungs must be a non-empty array of agent choices`)
  return {
    rungs: (fallback.rungs as unknown[]).map((rung, index) => decodeAgentChoice(rung, `${where}.rungs[${index}]`, refuse)),
    rules: decodeFallbackRules(fallback.rules, `${where}.rules`, refuse),
    ...(Object.hasOwn(fallback, "onRefusal") ? { onRefusal: decodeAgentChoice(fallback.onRefusal, `${where}.onRefusal`, refuse) } : {}),
  }
}

export const decodeAgentLadder = (value: unknown, where: string, refuse: Refuse): AgentLadder => {
  const ladder = expectRecord(value, where, refuse)
  expectKeys(ladder, ["rungs", "rules", "stations"], ["onRefusal"], where, refuse)
  const { stations, ...fallback } = ladder
  if (stations === REST_OF_STATIONS) return { ...decodeAgentFallback(fallback, where, refuse), stations }
  if (!Array.isArray(stations) || !stations.every(isStationId) || new Set(stations).size !== stations.length) {
    refuse(`${where}.stations must be "${REST_OF_STATIONS}" or an array of station ids, each named once`)
  }
  return { ...decodeAgentFallback(fallback, where, refuse), stations: [...stations] }
}

/** Why two ladders may not both serve the rest, as the person reads it. */
export const bothServeTheRest = (first: string, second: string): string =>
  `The ladders "${first}" and "${second}" both serve every other station; let one serve the rest.`

/** The named ladders, each station served by one at most, and one at most serving the rest. */
export const decodeAgentLadders = (value: unknown, where: string, refuse: Refuse): Record<string, AgentLadder> => {
  const record = expectRecord(value, where, refuse)
  const servedBy = new Map<string, string>()
  let restBy: string | undefined
  return Object.fromEntries(Object.entries(record).map(([name, entry]) => {
    if (name.trim() === "") refuse(`${where} names a ladder with no name`)
    const ladder = decodeAgentLadder(entry, `${where}.${name}`, refuse)
    if (ladder.stations === REST_OF_STATIONS && restBy !== undefined) refuse(`${where}: ${bothServeTheRest(restBy, name)}`)
    if (ladder.stations === REST_OF_STATIONS) restBy = name
    for (const stationId of namedStationsOf(ladder)) {
      const other = servedBy.get(stationId)
      if (other !== undefined) refuse(`${where}: the station "${stationId}" is served by the ladders "${other}" and "${name}"; name it on one`)
      servedBy.set(stationId, name)
    }
    return [name, ladder]
  }))
}

export const decodeAgentOverride = (
  value: unknown,
  where: string,
  refuse: Refuse,
): { program?: string; model?: AgentModel; effort?: string; account?: string } => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, [], ["program", "model", "effort", "account"], where, refuse)
  return {
    ...(Object.hasOwn(record, "program") ? { program: expectNonEmptyString(record.program, `${where}.program`, refuse) } : {}),
    ...(Object.hasOwn(record, "model") ? { model: decodeAgentModel(record.model, `${where}.model`, refuse) } : {}),
    ...(Object.hasOwn(record, "effort") ? { effort: expectString(record.effort, `${where}.effort`, refuse) } : {}),
    ...(Object.hasOwn(record, "account") ? { account: expectString(record.account, `${where}.account`, refuse) } : {}),
  }
}

export const decodeAgentChoice = (
  value: unknown,
  where: string,
  refuse: Refuse,
): { program: string; model?: AgentModel; effort?: string; account?: string } => {
  const override = decodeAgentOverride(value, where, refuse)
  return { ...override, program: expectNonEmptyString(override.program, `${where}.program`, refuse) }
}

export const decodeAgentRelease = (value: unknown, where: string, refuse: Refuse): AgentRelease => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  if (Object.keys(record).some(key => key !== "afterIdleMinutes")) return refuse(`${where} takes only afterIdleMinutes`)
  const minutes = record.afterIdleMinutes
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > RELEASE_MINUTES_MAX) {
    return refuse(`${where}.afterIdleMinutes must be a whole number of minutes from 1 to ${String(RELEASE_MINUTES_MAX)}`)
  }
  return { afterIdleMinutes: minutes }
}

const isWholeFrom = (value: unknown, least: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= PERMISSION_LIMIT_MAX

export const decodeAgentPermissions = (value: unknown, where: string, refuse: Refuse): AgentPermissions => {
  const record = expectExactRecord(value, ["checker", "gated", "warnAfter", "stopAfter"], where, refuse)
  const checker = expectNonEmptyString(record.checker, `${where}.checker`, refuse)
  if (!Array.isArray(record.gated) || record.gated.length === 0) return refuse(`${where}.gated must name at least one door`)
  const gated = (record.gated as unknown[]).map((door, index) => expectNonEmptyString(door, `${where}.gated[${index}]`, refuse))
  const twice = gated.find((door, index) => gated.indexOf(door) !== index)
  if (twice !== undefined) return refuse(`${where}.gated names "${twice}" twice`)
  if (!isWholeFrom(record.warnAfter, 1)) return refuse(`${where}.warnAfter must be a whole number from 1 to ${String(PERMISSION_LIMIT_MAX)}`)
  const warnAfter = record.warnAfter
  if (!isWholeFrom(record.stopAfter, warnAfter)) return refuse(`${where}.stopAfter must be a whole number from warnAfter (${String(warnAfter)}) to ${String(PERMISSION_LIMIT_MAX)}`)
  return { checker, gated, warnAfter, stopAfter: record.stopAfter }
}

const MCP_SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const decodeMcpServer = (value: unknown, where: string, refuse: Refuse): McpServer => {
  const record = expectRecord(value, where, refuse)
  if (!Object.hasOwn(record, "url") && !Object.hasOwn(record, "command")) return refuse(`${where} takes a url (a remote server) or a command (a stdio server)`)
  if (Object.hasOwn(record, "url")) {
    expectExactKeys(record, ["url"], where, refuse)
    const url = expectNonEmptyString(record.url, `${where}.url`, refuse)
    if (!/^https?:\/\/\S+$/.test(url)) return refuse(`${where}.url must be an http or https URL`)
    return { url }
  }
  expectKeys(record, ["command"], ["args"], where, refuse)
  const command = expectNonEmptyString(record.command, `${where}.command`, refuse)
  if (!Object.hasOwn(record, "args")) return { command }
  if (!Array.isArray(record.args)) return refuse(`${where}.args must be an array of strings`)
  return { command, args: (record.args as unknown[]).map((arg, index) => expectString(arg, `${where}.args[${index}]`, refuse)) }
}

/** The MCP servers a machine declares for every program it launches: by
 *  name, a remote `{ url }` or a stdio `{ command, args? }`. */
export const decodeAgentMcpServers = (value: unknown, where: string, refuse: Refuse): McpServers => {
  const record = expectRecord(value, where, refuse)
  return Object.fromEntries(Object.entries(record).map(([name, server]) => {
    if (!MCP_SERVER_NAME.test(name)) return refuse(`${where} names "${name}": a server name is letters, digits, "-" and "_"`)
    if (name === TEND_MCP_SERVER.name) return refuse(`${where} cannot declare "${name}": Tend registers its own server under that name`)
    return [name, decodeMcpServer(server, `${where}.${name}`, refuse)]
  }))
}

export const CONVERSATION_QUESTIONS_MAX = 32

const decodeQuestionOption = (
  value: unknown,
  where: string,
  refuse: Refuse,
  labelLimit: number | null,
): ConversationAskOption => {
  const entry = expectRecord(value, where, refuse)
  expectKeys(entry, ["value", "label"], ["description"], where, refuse)
  const optionValue = expectNonEmptyString(entry.value, `${where}.value`, refuse)
  const label = expectString(entry.label, `${where}.label`, refuse)
  if (labelLimit !== null && label.length > labelLimit) refuse(`${where}.label must be at most ${labelLimit} characters`)
  if (!Object.hasOwn(entry, "description")) return { value: optionValue, label }
  const description = expectString(entry.description, `${where}.description`, refuse)
  if (labelLimit !== null && description.length > labelLimit) refuse(`${where}.description must be at most ${labelLimit} characters`)
  return { value: optionValue, label, description }
}

const questionOptionalKeys = (kind: ConversationQuestion["kind"]): readonly string[] => {
  const base = ["title", "message", "placeholder"]
  if (kind === "select") return [...base, "options", "allowFreeform", "multiple"]
  if (kind === "secret") return [...base, "open"]
  return base
}

const decodeQuestion = (value: unknown, where: string, refuse: Refuse, labelLimit: number | null): ConversationQuestion => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, QUESTION_KINDS, `${where}.kind`, refuse)
  expectKeys(record, ["id", "kind"], questionOptionalKeys(kind), where, refuse)
  const id = expectNonEmptyString(record.id, `${where}.id`, refuse)
  const title = Object.hasOwn(record, "title") ? expectString(record.title, `${where}.title`, refuse) : undefined
  const message = Object.hasOwn(record, "message") ? expectString(record.message, `${where}.message`, refuse) : undefined
  const placeholder = Object.hasOwn(record, "placeholder") ? expectString(record.placeholder, `${where}.placeholder`, refuse) : undefined
  const spread = { ...(title === undefined ? {} : { title }), ...(message === undefined ? {} : { message }), ...(placeholder === undefined ? {} : { placeholder }) }
  if (kind === "secret") {
    if (!Object.hasOwn(record, "open")) return { id, kind, ...spread }
    const open = expectNonEmptyString(record.open, `${where}.open`, refuse)
    if (!isWebAddress(open)) refuse(`${where}.open must be a web address`)
    return { id, kind, ...spread, open }
  }
  if (kind === "text") return { id, kind, ...spread }
  const allowFreeform = Object.hasOwn(record, "allowFreeform") ? expectBoolean(record.allowFreeform, `${where}.allowFreeform`, refuse) : undefined
  const multiple = Object.hasOwn(record, "multiple") ? expectBoolean(record.multiple, `${where}.multiple`, refuse) : undefined
  if (Object.hasOwn(record, "options") && !Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const options = Array.isArray(record.options)
    ? record.options.map((option, index) => decodeQuestionOption(option, `${where}.options[${index}]`, refuse, labelLimit))
    : []
  return {
    id,
    kind,
    ...spread,
    options,
    ...(allowFreeform === undefined ? {} : { allowFreeform }),
    ...(multiple === undefined ? {} : { multiple }),
  }
}

export const decodeQuestions = (value: unknown, where: string, refuse: Refuse, labelLimit: number | null): ConversationQuestion[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  if (value.length === 0 || value.length > CONVERSATION_QUESTIONS_MAX) {
    refuse(`${where} must hold between 1 and ${CONVERSATION_QUESTIONS_MAX} questions`)
  }
  const questions = value.map((entry, index) => decodeQuestion(entry, `${where}[${index}]`, refuse, labelLimit))
  const ids = new Set(questions.map(question => question.id))
  if (ids.size !== questions.length) refuse(`${where} carries duplicate question ids`)
  return questions
}

export const optionalProgramIcon = (record: Record<string, unknown>, key: string, where: string, refuse: Refuse): string | undefined => {
  if (!Object.hasOwn(record, key)) return undefined
  if (!isProgramIcon(record[key])) refuse(`${where}.${key} must be SVG path data`)
  return record[key] as string
}

export const decodeProgramFace = (
  record: Record<string, unknown>,
  where: string,
  refuse: Refuse,
): { programLabel?: string; programIcon?: string } => {
  if (Object.hasOwn(record, "programLabel") && !isProgramLabel(record.programLabel)) {
    refuse(`${where}.programLabel must be one non-empty trimmed line of at most ${PROGRAM_LABEL_MAX} characters`)
  }
  const icon = optionalProgramIcon(record, "programIcon", where, refuse)
  return {
    ...(Object.hasOwn(record, "programLabel") ? { programLabel: record.programLabel as string } : {}),
    ...(icon === undefined ? {} : { programIcon: icon }),
  }
}

export const decodeDeclaredAgent = (
  record: Record<string, unknown>,
  where: string,
  refuse: Refuse,
): { agent?: string; agentLabel?: string; agentIcon?: string } => {
  const hasAgent = Object.hasOwn(record, "agent")
  const hasLabel = Object.hasOwn(record, "agentLabel")
  const hasIcon = Object.hasOwn(record, "agentIcon")
  if (hasAgent && (typeof record.agent !== "string" || record.agent === "")) {
    refuse(`${where}.agent must be a non-empty program id`)
  }
  if ((hasLabel || hasIcon) && !hasAgent) {
    refuse(`${where}.agentLabel and ${where}.agentIcon ride beside ${where}.agent`)
  }
  if (hasLabel && !isProgramLabel(record.agentLabel)) {
    refuse(`${where}.agentLabel must be one non-empty trimmed line of at most ${PROGRAM_LABEL_MAX} characters`)
  }
  const icon = optionalProgramIcon(record, "agentIcon", where, refuse)
  return {
    ...(hasAgent ? { agent: record.agent as string } : {}),
    ...(hasLabel ? { agentLabel: record.agentLabel as string } : {}),
    ...(icon === undefined ? {} : { agentIcon: icon }),
  }
}

export const decodeLaunchPreview = (value: unknown, where: string, refuse: Refuse): AgentLaunchPreview => {
  const preview = expectRecord(value, where, refuse)
  expectExactKeys(preview, ["program", "model", "effort"], where, refuse)
  const program = expectRecord(preview.program, `${where}.program`, refuse)
  expectKeys(program, ["id", "label"], ["icon"], `${where}.program`, refuse)
  if (typeof program.id !== "string" || program.id.length === 0 || program.id.length > 4096 || !isProgramLabel(program.label)) refuse(`${where}.program must name a program`)
  const icon = optionalProgramIcon(program, "icon", `${where}.program`, refuse)
  const model = expectRecord(preview.model, `${where}.model`, refuse)
  const text = (candidate: unknown, max: number): candidate is string => typeof candidate === "string" && candidate.length > 0 && candidate.length <= max && !/[\x00-\x1f\x7f]/.test(candidate)
  let resolvedModel: AgentLaunchPreview["model"]
  if (model.kind === "unknown") {
    expectExactKeys(model, ["kind"], `${where}.model`, refuse)
    resolvedModel = { kind: "unknown" }
  } else if (model.kind === "selected") {
    expectExactKeys(model, ["kind", "value"], `${where}.model`, refuse)
    if (!text(model.value, 4096)) refuse(`${where}.model.value must name a model`)
    resolvedModel = { kind: "selected", value: model.value }
  } else if (model.kind === "named") {
    expectExactKeys(model, ["kind", "value", "name"], `${where}.model`, refuse)
    if (!text(model.value, 4096) || !text(model.name, 200)) refuse(`${where}.model must name a model`)
    resolvedModel = { kind: "named", value: model.value, name: model.name }
  } else refuse(`${where}.model has no known state`)
  const effort = expectRecord(preview.effort, `${where}.effort`, refuse)
  let resolvedEffort: AgentLaunchPreview["effort"]
  if (effort.kind === "named") {
    expectExactKeys(effort, ["kind", "name"], `${where}.effort`, refuse)
    if (!text(effort.name, 80)) refuse(`${where}.effort.name must be one level`)
    resolvedEffort = { kind: "named", name: effort.name }
  } else if (effort.kind === "unknown" || effort.kind === "not-offered") {
    expectExactKeys(effort, ["kind"], `${where}.effort`, refuse)
    resolvedEffort = { kind: effort.kind }
  } else refuse(`${where}.effort has no known state`)
  return { program: { id: program.id, label: program.label as string, ...(icon === undefined ? {} : { icon }) }, model: resolvedModel, effort: resolvedEffort }
}
export const decodeConversationAsk = (value: unknown, where: string, refuse: Refuse): ConversationAsk => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["requestId", "kind"], ["options", "allowFreeform", "multiple", "open", "questions"], where, refuse)
  const requestId = expectNonEmptyString(record.requestId, `${where}.requestId`, refuse)
  const kind = expectOneOf(record.kind, ASK_KINDS, `${where}.kind`, refuse)
  if (kind === "questions") {
    if (Object.hasOwn(record, "options") || Object.hasOwn(record, "allowFreeform") || Object.hasOwn(record, "multiple") || Object.hasOwn(record, "open")) {
      refuse(`${where}.questions rides a questions ask alone`)
    }
    if (!Object.hasOwn(record, "questions")) refuse(`${where}.questions must hold at least one question`)
    return { requestId, kind, questions: decodeQuestions(record.questions, `${where}.questions`, refuse, GLANCE_LINE_MAX) }
  }
  if (Object.hasOwn(record, "questions")) refuse(`${where}.questions rides a questions ask alone`)
  if (Object.hasOwn(record, "open")) {
    if (kind !== "secret") refuse(`${where}.open rides a secret alone`)
    if (Object.hasOwn(record, "options") || Object.hasOwn(record, "allowFreeform") || Object.hasOwn(record, "multiple")) refuse(`${where}.options ride a select or a permission alone`)
    const open = expectNonEmptyString(record.open, `${where}.open`, refuse)
    if (!isWebAddress(open)) refuse(`${where}.open must be a web address`)
    return { requestId, kind, open }
  }
  if (Object.hasOwn(record, "allowFreeform") && kind !== "select") refuse(`${where}.allowFreeform rides a select alone`)
  if (Object.hasOwn(record, "multiple") && kind !== "select") refuse(`${where}.multiple rides a select alone`)
  const allowFreeform = Object.hasOwn(record, "allowFreeform") ? expectBoolean(record.allowFreeform, `${where}.allowFreeform`, refuse) : undefined
  const multiple = Object.hasOwn(record, "multiple") ? expectBoolean(record.multiple, `${where}.multiple`, refuse) : undefined
  const spread = { ...(allowFreeform === undefined ? {} : { allowFreeform }), ...(multiple === undefined ? {} : { multiple }) }
  if (!Object.hasOwn(record, "options")) return { requestId, kind, ...spread }
  if (kind !== "select" && kind !== "permission") refuse(`${where}.options ride a select or a permission alone`)
  if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const options = record.options.map((option, index) => {
    const at = `${where}.options[${index}]`
    const entry = expectExactRecord(option, ["value", "label"], at, refuse)
    const optionValue = expectNonEmptyString(entry.value, `${at}.value`, refuse)
    const label = expectString(entry.label, `${at}.label`, refuse)
    if (label.length > GLANCE_LINE_MAX) refuse(`${at}.label must be at most ${GLANCE_LINE_MAX} characters`)
    return { value: optionValue, label }
  })
  return { requestId, kind, options, ...spread }
}

export const decodeSessionRefs = (value: unknown, where: string, refuse: Refuse): WireSessionRef[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => {
    const at = `${where}[${index}]`
    const record = expectRecord(entry, at, refuse)
    expectKeys(record, SESSION_REF_REQUIRED_KEYS, SESSION_REF_OPTIONAL_KEYS, at, refuse)
    const kind = expectNonEmptyString(record.kind, `${at}.kind`, refuse)
    const id = expectNonEmptyString(record.id, `${at}.id`, refuse)
    const url = Object.hasOwn(record, "url") ? { url: expectString(record.url, `${at}.url`, refuse) } : {}
    if (!Object.hasOwn(record, "target")) return { kind, id, ...url }
    const target = expectExactRecord(record.target, SESSION_REF_TARGET_KEYS, `${at}.target`, refuse)
    return {
      kind,
      id,
      ...url,
      target: {
        station: expectNonEmptyString(target.station, `${at}.target.station`, refuse),
        desk: expectNonEmptyString(target.desk, `${at}.target.desk`, refuse),
      },
    }
  })
}

export const decodeChecker = (value: unknown, where: string, refuse: Refuse): WireChecker => {
  const record = expectExactRecord(value, ["offSince"], where, refuse)
  if (record.offSince === null) return { offSince: null }
  if (typeof record.offSince !== "string" || Number.isNaN(Date.parse(record.offSince))) refuse(`${where}.offSince must be a time or null`)
  return { offSince: record.offSince }
}

export const decodeRequestCounts = (value: unknown, where: string, refuse: Refuse): WireRequestCounts => {
  const record = expectExactRecord(value, ["waiting", "asked"], where, refuse)
  return {
    waiting: expectNonNegativeInteger(record.waiting, `${where}.waiting`, refuse),
    asked: expectNonNegativeInteger(record.asked, `${where}.asked`, refuse),
  }
}
