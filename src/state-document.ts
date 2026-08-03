/**
 * The state document: everything the daemon knows, as one value.
 *
 * Two shapes live here, deliberately not one. The *document* is what the
 * writer owns and persists — sessions with their recorded launches and
 * tokens, draws, active frame conditions, stored invocation answers. The
 * *snapshot* is the document's public face: the §7 wire shape, projected by
 * `projectSnapshot`, which strips every internal fact and derives `frame`
 * from the conditions still active. The wire never carries a launch or a
 * token; the document never forgets one.
 *
 * Draws are opaque paint. The document carries `draw` and both card slots
 * as `unknown`, and nothing in this module looks inside one — the decoder
 * checks every named key strictly and exempts exactly those values.
 *
 * Frame conditions are the raw material of §7's re-derivation rule: hosting
 * records which conditions are active, and the frame is the earliest kind in
 * the pinned `FRAME_KINDS` order among them — when one ends, the next stands;
 * none active, `null`. Storing the conditions rather than the derived frame
 * is what makes the rule honest: nothing has to remember to "put back" a
 * frame a louder one was hiding.
 */

import { FRAME_KINDS, isFrameKind, type FrameKind } from "./wire-vocabulary"

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

/** A session's recorded launch — enough to revive it, verbatim (§5). */
export type LaunchRecord = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

export type FrameCondition = { kind: FrameKind; detail: string }

/**
 * A session as the document knows it: the wire facts plus the recorded
 * launch, the terminal's own name for it, and the credential token — the
 * facts a revive or a replacement daemon needs and the wire must never see.
 */
export type SessionRecord = {
  id: string
  displayName: string
  alive: boolean
  /** The owning context's Machine.id at spawn — the session's fact for life. */
  machine: string
  /** The adapter's self-declared Terminal.id at spawn — same deal. */
  terminal: string
  /** What the terminal adapter calls this session; null until it says. */
  terminalSessionId: string | null
  /** The session-scoped credential, minted at spawn and re-minted at revive. */
  token: string
  launch: LaunchRecord
  card: { context: unknown; agent: unknown }
}

export type ContextRecord = {
  id: string
  title: string
  /** The context's region draw — opaque. */
  draw: unknown
  view: { href: string; fingerprint: string } | null
  /** The hosting conditions currently active; the frame derives from these. */
  conditions: FrameCondition[]
  sessions: SessionRecord[]
}

export type StoredInvocationAnswer =
  | { outcome: "result"; result: unknown }
  | { outcome: "error"; message: string }

export type StateDocument = {
  revision: number
  contexts: ContextRecord[]
  /** Stored command answers by invocation id — retries are safe everywhere (§6). */
  invocations: Record<string, StoredInvocationAnswer>
}

export const emptyStateDocument = (): StateDocument => ({
  revision: 0,
  contexts: [],
  invocations: {},
})

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

/**
 * §7's re-derivation rule: among the conditions still active, the earliest
 * kind in the pinned order stands; none active, null.
 */
export const frameOf = (
  conditions: readonly FrameCondition[],
): FrameCondition | null => {
  let standing: FrameCondition | null = null
  for (const condition of conditions) {
    if (
      standing === null ||
      FRAME_KINDS.indexOf(condition.kind) < FRAME_KINDS.indexOf(standing.kind)
    ) {
      standing = condition
    }
  }
  return standing === null ? null : { kind: standing.kind, detail: standing.detail }
}

// ---------------------------------------------------------------------------
// The snapshot projection
// ---------------------------------------------------------------------------

export type WireSession = {
  id: string
  displayName: string
  alive: boolean
  machine: string
  terminal: string
  card: { context: unknown; agent: unknown }
}

export type WireContext = {
  id: string
  title: string
  draw: unknown
  view: { href: string; fingerprint: string } | null
  sessions: WireSession[]
  frame: FrameCondition | null
}

export type WireSnapshot = {
  revision: number
  contexts: WireContext[]
}

/** The §7 document, exactly: facts and draws out, launches and tokens never. */
export const projectSnapshot = (document: StateDocument): WireSnapshot => ({
  revision: document.revision,
  contexts: document.contexts.map((context) => ({
    id: context.id,
    title: context.title,
    draw: context.draw,
    view: context.view === null ? null : { ...context.view },
    sessions: context.sessions.map((session) => ({
      id: session.id,
      displayName: session.displayName,
      alive: session.alive,
      machine: session.machine,
      terminal: session.terminal,
      card: { context: session.card.context, agent: session.card.agent },
    })),
    frame: frameOf(context.conditions),
  })),
})

// ---------------------------------------------------------------------------
// The decoder
//
// Hostile on every named key, exempting exactly the opaque values — the same
// posture the renderer takes on the wire (§7), applied to our own persisted
// file. A state document that fails here refuses loudly at boot; silently
// starting empty would throw away someone's sessions.
// ---------------------------------------------------------------------------

const refuse = (detail: string): never => {
  throw new Error(`The state document is invalid: ${detail}.`)
}

const isRecordValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
): void => {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) refuse(`${where} carries an unknown key "${key}"`)
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

const expectString = (value: unknown, where: string): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value as string
}

const expectBoolean = (value: unknown, where: string): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value as boolean
}

const decodeLaunch = (value: unknown, where: string): LaunchRecord => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  const known = ["executable", "args", "cwd", "env"]
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) refuse(`${where} carries an unknown key "${key}"`)
  }
  const launch: LaunchRecord = {
    executable: expectString(record.executable, `${where}.executable`),
  }
  if (Object.hasOwn(record, "args")) {
    if (
      !Array.isArray(record.args) ||
      record.args.some((argument) => typeof argument !== "string")
    ) {
      refuse(`${where}.args must be an array of strings`)
    }
    launch.args = [...(record.args as string[])]
  }
  if (Object.hasOwn(record, "cwd")) {
    launch.cwd = expectString(record.cwd, `${where}.cwd`)
  }
  if (Object.hasOwn(record, "env")) {
    if (!isRecordValue(record.env)) refuse(`${where}.env must be an object`)
    const env: Record<string, string> = {}
    for (const [name, entry] of Object.entries(
      record.env as Record<string, unknown>,
    )) {
      env[name] = expectString(entry, `${where}.env.${name}`)
    }
    launch.env = env
  }
  return launch
}

const decodeCard = (
  value: unknown,
  where: string,
): { context: unknown; agent: unknown } => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  expectExactKeys(value as Record<string, unknown>, ["context", "agent"], where)
  const record = value as Record<string, unknown>
  return { context: record.context, agent: record.agent }
}

const decodeSession = (value: unknown, where: string): SessionRecord => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  expectExactKeys(
    record,
    [
      "id",
      "displayName",
      "alive",
      "machine",
      "terminal",
      "terminalSessionId",
      "token",
      "launch",
      "card",
    ],
    where,
  )
  return {
    id: expectString(record.id, `${where}.id`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    terminalSessionId:
      record.terminalSessionId === null
        ? null
        : expectString(record.terminalSessionId, `${where}.terminalSessionId`),
    token: expectString(record.token, `${where}.token`),
    launch: decodeLaunch(record.launch, `${where}.launch`),
    card: decodeCard(record.card, `${where}.card`),
  }
}

const decodeCondition = (value: unknown, where: string): FrameCondition => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  expectExactKeys(value as Record<string, unknown>, ["kind", "detail"], where)
  const record = value as Record<string, unknown>
  const kind = expectString(record.kind, `${where}.kind`)
  if (!isFrameKind(kind)) refuse(`${where}.kind "${kind}" is not a frame kind`)
  return {
    kind: kind as FrameKind,
    detail: expectString(record.detail, `${where}.detail`),
  }
}

const decodeView = (
  value: unknown,
  where: string,
): { href: string; fingerprint: string } | null => {
  if (value === null) return null
  if (!isRecordValue(value)) refuse(`${where} must be null or an object`)
  expectExactKeys(
    value as Record<string, unknown>,
    ["href", "fingerprint"],
    where,
  )
  const record = value as Record<string, unknown>
  return {
    href: expectString(record.href, `${where}.href`),
    fingerprint: expectString(record.fingerprint, `${where}.fingerprint`),
  }
}

const decodeContext = (value: unknown, where: string): ContextRecord => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  expectExactKeys(
    record,
    ["id", "title", "draw", "view", "conditions", "sessions"],
    where,
  )
  if (!Array.isArray(record.conditions)) {
    refuse(`${where}.conditions must be an array`)
  }
  if (!Array.isArray(record.sessions)) {
    refuse(`${where}.sessions must be an array`)
  }
  return {
    id: expectString(record.id, `${where}.id`),
    title: expectString(record.title, `${where}.title`),
    draw: record.draw,
    view: decodeView(record.view, `${where}.view`),
    conditions: (record.conditions as unknown[]).map((condition, index) =>
      decodeCondition(condition, `${where}.conditions[${index}]`),
    ),
    sessions: (record.sessions as unknown[]).map((session, index) =>
      decodeSession(session, `${where}.sessions[${index}]`),
    ),
  }
}

const decodeInvocation = (
  value: unknown,
  where: string,
): StoredInvocationAnswer => {
  if (!isRecordValue(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  if (record.outcome === "result") {
    expectExactKeys(record, ["outcome", "result"], where)
    return { outcome: "result", result: record.result }
  }
  if (record.outcome === "error") {
    expectExactKeys(record, ["outcome", "message"], where)
    return {
      outcome: "error",
      message: expectString(record.message, `${where}.message`),
    }
  }
  return refuse(`${where}.outcome must be "result" or "error"`)
}

export const decodeStateDocument = (value: unknown): StateDocument => {
  if (!isRecordValue(value)) {
    refuse("the state document must be an object")
  }
  const record = value as Record<string, unknown>
  expectExactKeys(
    record,
    ["revision", "contexts", "invocations"],
    "the state document",
  )
  if (
    typeof record.revision !== "number" ||
    !Number.isInteger(record.revision) ||
    record.revision < 0
  ) {
    refuse("revision must be a non-negative integer")
  }
  if (!Array.isArray(record.contexts)) refuse("contexts must be an array")
  if (!isRecordValue(record.invocations)) {
    refuse("invocations must be an object")
  }
  const invocations: Record<string, StoredInvocationAnswer> = {}
  for (const [id, answer] of Object.entries(
    record.invocations as Record<string, unknown>,
  )) {
    invocations[id] = decodeInvocation(answer, `invocations["${id}"]`)
  }
  return {
    revision: record.revision as number,
    contexts: (record.contexts as unknown[]).map((context, index) =>
      decodeContext(context, `contexts[${index}]`),
    ),
    invocations,
  }
}
