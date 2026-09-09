/**
 * The board stream, decoded (§7): hello, status, then snapshots.
 *
 * Decoding is strict on the envelope — every named key accepted, everything
 * else refused — and exactly the opaque values are exempt: a context's
 * `draw` and both card slots travel untouched, because Tend carries them
 * and never reads them. Refusal is loud: a failing line surfaces a labeled
 * decode error naming the path, never a silent skip.
 *
 * Two failures wear different faces on purpose. A malformed line is
 * corruption — worth reconnecting for. A well-formed `hello` carrying a
 * different build id is skew — reconnecting cannot fix it, and the one
 * thing that can (replace the daemon) is the shell's move, not ours.
 */

import { createLineFramer, WIRE_LINE_BOUND } from "../../../protocol/src/wire-lines"
import { decodeBoards } from "../../../boards/src/board-geometry"
import { decodeBoardViewers } from "../../../boards/src/board-hands"
import {
  CONVERSATION_SUMMARY_OPTIONAL_KEYS,
  CONVERSATION_SUMMARY_REQUIRED_KEYS,
  decodeArtifactGeneration,
  isBuildIdentity,
  isConversationStatus,
  isFrameKind,
  isRecord,
  TEND_BUILD_ID,
  isInboxKind,
} from "../../../protocol/src/wire-vocabulary"
import type {
  TendBoardContext,
  TendBoardConversation,
  TendBoardMachinePin,
  TendBoardSession,
  TendBoardSnapshot,
  TendInbox,
  TendInboxItem,
  TendInboxTarget,
  TendContextAction,
} from "../../../protocol/src/client"

const PROTOCOL_VERSION = 1

export interface BoardStreamHandlers {
  readonly onSnapshot: (snapshot: TendBoardSnapshot) => void
  /** A line this decoder refuses. Truncation identifies a transport ending
   *  mid-record, so clients can recover without accepting invalid data. */
  readonly onProtocolFailure: (detail: string, kind?: "invalid-data" | "truncated") => void
  /** A healthy daemon of a different Tend. Retrying cannot change it. */
  readonly onBuildSkew: (buildId: string) => void
  readonly onClosed: () => void
}

export interface BoardStreamConsumer {
  readonly receive: (event: unknown) => void
  readonly closed: () => void
}

class Refusal extends Error {}

/* refuse and the expect* helpers below also live in src/state-document.ts,
   deliberately unshared: the loops are trivial, and what differs is the
   point — here a refusal throws a catchable `Refusal` routed to
   onProtocolFailure, there a boot-stopping Error. wire-vocabulary.ts cannot
   host them without breaking its own no-behavior rule: throwing is a
   decision about what happens next. The explicit annotation is what lets a
   `refuse(...)` branch end control flow for the checker — without it, every
   guard would need a cast behind it. */
const refuse: (detail: string) => never = (detail) => {
  throw new Refusal(detail)
}

const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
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

const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
): void => expectKeys(value, keys, [], where)

const expectString = (value: unknown, where: string): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

const expectBoolean = (value: unknown, where: string): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

const expectRevision = (value: unknown, where: string): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    refuse(`${where} must be a non-negative integer`)
  }
  return value
}

const decodeConversation = (
  value: unknown,
  where: string,
): TendBoardConversation => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["program", ...CONVERSATION_SUMMARY_REQUIRED_KEYS],
    [...CONVERSATION_SUMMARY_OPTIONAL_KEYS, "boards", "boardViewers"],
    where,
  )
  const status = expectString(record.status, `${where}.status`)
  if (!isConversationStatus(status)) {
    refuse(`${where}.status "${status}" is not a conversation status`)
  }
  const summary: {
    -readonly [Key in keyof TendBoardConversation]: TendBoardConversation[Key]
  } = {
    program: expectString(record.program, `${where}.program`),
    status,
    revision: expectRevision(record.revision, `${where}.revision`),
    epoch: expectRevision(record.epoch, `${where}.epoch`),
    pendingRequests: expectRevision(
      record.pendingRequests,
      `${where}.pendingRequests`,
    ),
  }
  if (Object.hasOwn(record, "model")) {
    summary.model = expectString(record.model, `${where}.model`)
  }
  if (Object.hasOwn(record, "thinkingLevel")) {
    summary.thinkingLevel = expectString(
      record.thinkingLevel,
      `${where}.thinkingLevel`,
    )
  }
  if (Object.hasOwn(record, "contextPercent")) {
    const percent = expectRevision(
      record.contextPercent,
      `${where}.contextPercent`,
    )
    if (percent > 100) refuse(`${where}.contextPercent must be at most 100`)
    summary.contextPercent = percent
  }
  if (Object.hasOwn(record, "statusLine")) {
    const statusLine = expectString(record.statusLine, `${where}.statusLine`)
    if (statusLine.length > 140) {
      refuse(`${where}.statusLine must be at most 140 characters`)
    }
    summary.statusLine = statusLine
  }
  if (Object.hasOwn(record, "question")) {
    const question = expectString(record.question, `${where}.question`)
    if (question.length > 140) {
      refuse(`${where}.question must be at most 140 characters`)
    }
    summary.question = question
  }
  /* waiting ⇔ pending requests — one writer sets both in one stroke. */
  if ((summary.status === "waiting") !== (summary.pendingRequests > 0)) {
    refuse(
      `${where} says "${summary.status}" with ${summary.pendingRequests} pending requests`,
    )
  }
  if (Object.hasOwn(record, "boards")) {
    summary.boards = decodeBoards(record.boards, `${where}.boards`, refuse)
  }
  if (Object.hasOwn(record, "boardViewers")) {
    summary.boardViewers = decodeBoardViewers(
      record.boardViewers,
      `${where}.boardViewers`,
      refuse,
    )
  }
  return summary
}

const decodeSession = (value: unknown, where: string): TendBoardSession => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  /* `conversation` is the one optional session key: absent = terminal. */
  expectKeys(
    record,
    ["id", "displayName", "alive", "machine", "terminal", "mail", "card"],
    ["conversation", "createdAt", "lastActiveAt", "parentId"],
    where,
  )
  if (!isRecord(record.card)) refuse(`${where}.card must be an object`)
  const card = record.card
  expectExactKeys(card, ["context", "agent"], `${where}.card`)
  if (!isRecord(record.mail)) refuse(`${where}.mail must be an object`)
  const mail = record.mail
  expectExactKeys(mail, ["revision", "count"], `${where}.mail`)
  return {
    id: expectString(record.id, `${where}.id`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    mail: {
      revision: expectRevision(mail.revision, `${where}.mail.revision`),
      count: expectRevision(mail.count, `${where}.mail.count`),
    },
    card: { context: card.context, agent: card.agent },
    ...(Object.hasOwn(record, "conversation")
      ? {
          conversation: decodeConversation(
            record.conversation,
            `${where}.conversation`,
          ),
        }
      : {}),
    ...(Object.hasOwn(record, "createdAt") ? { createdAt: expectStamp(record.createdAt, `${where}.createdAt`) } : {}),
    ...(Object.hasOwn(record, "lastActiveAt") ? { lastActiveAt: expectStamp(record.lastActiveAt, `${where}.lastActiveAt`) } : {}),
    ...(Object.hasOwn(record, "parentId") ? { parentId: expectString(record.parentId, `${where}.parentId`) } : {}),
  }
}

const expectStamp = (value: unknown, where: string): string => {
  const stamp = expectString(value, where)
  if (Number.isNaN(Date.parse(stamp))) refuse(`${where} must be a date`)
  return stamp
}

const decodeContextActions = (value: unknown, where: string): readonly TendContextAction[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry: unknown, index: number): TendContextAction => {
    const at = `${where}[${index}]`
    if (!isRecord(entry)) refuse(`${at} must be an object`)
    expectKeys(entry, ["name", "title", "takesInput"], ["primary"], at)
    if (Object.hasOwn(entry, "primary") && entry.primary !== true) refuse(`${at}.primary must be true when present`)
    return {
      name: expectString(entry.name, `${at}.name`),
      title: expectString(entry.title, `${at}.title`),
      takesInput: expectBoolean(entry.takesInput, `${at}.takesInput`),
      ...(entry.primary === true ? { primary: true as const } : {}),
    }
  })
}

const decodeContext = (value: unknown, where: string): TendBoardContext => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    [
      "id",
      "title",
      "updatedRevision",
      "draw",
      "view",
      "pendingVersion",
      "sessions",
      "frame",
    ],
    ["defaults", "boards", "icon", "actions"],
    where,
  )
  let defaults: TendBoardContext["defaults"]
  if (Object.hasOwn(record, "defaults")) {
    if (!isRecord(record.defaults)) refuse(`${where}.defaults must be an object`)
    expectKeys(record.defaults, [], ["model"], `${where}.defaults`)
    defaults = {}
    if (Object.hasOwn(record.defaults, "model")) {
      const modelRecord = record.defaults.model
      if (!isRecord(modelRecord)) refuse(`${where}.defaults.model must be an object`)
      expectExactKeys(modelRecord, ["provider", "modelId"], `${where}.defaults.model`)
      defaults = {
        model: {
          provider: expectString(modelRecord.provider, `${where}.defaults.model.provider`),
          modelId: expectString(modelRecord.modelId, `${where}.defaults.model.modelId`),
        },
      }
    }
  }
  let view: TendBoardContext["view"] = null
  if (record.view !== null) {
    if (!isRecord(record.view)) refuse(`${where}.view must be null or an object`)
    const viewRecord = record.view
    expectExactKeys(viewRecord, ["href", "fingerprint"], `${where}.view`)
    view = {
      href: expectString(viewRecord.href, `${where}.view.href`),
      fingerprint: expectString(
        viewRecord.fingerprint,
        `${where}.view.fingerprint`,
      ),
    }
  }
  let pendingVersion: TendBoardContext["pendingVersion"] = null
  if (record.pendingVersion !== null) {
    if (!isRecord(record.pendingVersion)) {
      refuse(`${where}.pendingVersion must be null or an object`)
    }
    const pendingRecord = record.pendingVersion
    expectExactKeys(
      pendingRecord,
      ["fingerprint"],
      `${where}.pendingVersion`,
    )
    pendingVersion = {
      fingerprint: expectString(
        pendingRecord.fingerprint,
        `${where}.pendingVersion.fingerprint`,
      ),
    }
  }
  let frame: TendBoardContext["frame"] = null
  if (record.frame !== null) {
    if (!isRecord(record.frame)) {
      refuse(`${where}.frame must be null or an object`)
    }
    const frameRecord = record.frame
    expectExactKeys(frameRecord, ["kind", "detail"], `${where}.frame`)
    const kind = expectString(frameRecord.kind, `${where}.frame.kind`)
    if (!isFrameKind(kind)) {
      refuse(`${where}.frame.kind "${kind}" is not a frame kind`)
    }
    frame = {
      kind,
      detail: expectString(frameRecord.detail, `${where}.frame.detail`),
    }
  }
  if (!Array.isArray(record.sessions)) {
    refuse(`${where}.sessions must be an array`)
  }
  return {
    ...(defaults === undefined ? {} : { defaults }),
    ...(Object.hasOwn(record, "boards")
      ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse) }
      : {}),
    id: expectString(record.id, `${where}.id`),
    title: expectString(record.title, `${where}.title`),
    updatedRevision: expectRevision(
      record.updatedRevision,
      `${where}.updatedRevision`,
    ),
    draw: record.draw,
    view,
    pendingVersion,
    sessions: record.sessions.map((session: unknown, index: number) =>
      decodeSession(session, `${where}.sessions[${index}]`),
    ),
    frame,
    ...(Object.hasOwn(record, "icon") ? { icon: expectString(record.icon, `${where}.icon`) } : {}),
    ...(Object.hasOwn(record, "actions") ? { actions: decodeContextActions(record.actions, `${where}.actions`) } : {}),
  }
}

const decodeMachinePin = (
  value: unknown,
  where: string,
): TendBoardMachinePin => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectExactKeys(record, ["contextId", "pinned", "declared"], where)
  return {
    contextId: expectString(record.contextId, `${where}.contextId`),
    pinned: expectString(record.pinned, `${where}.pinned`),
    declared:
      record.declared === null
        ? null
        : expectString(record.declared, `${where}.declared`),
  }
}

const decodeInboxTarget = (value: unknown, where: string): TendInboxTarget => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.kind === "session") {
    expectExactKeys(value, ["kind", "id"], where)
    return { kind: "session", id: expectString(value.id, `${where}.id`) }
  }
  if (value.kind === "desk") {
    expectExactKeys(value, ["kind", "contextId", "key"], where)
    return {
      kind: "desk",
      contextId: expectString(value.contextId, `${where}.contextId`),
      key: expectString(value.key, `${where}.key`),
    }
  }
  if (value.kind === "page") {
    expectExactKeys(value, ["kind", "contextId"], where)
    return { kind: "page", contextId: expectString(value.contextId, `${where}.contextId`) }
  }
  refuse(`${where}.kind must be "session", "desk", or "page"`)
}

const decodeInboxItem = (value: unknown, where: string): TendInboxItem => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  /* `unresolved` is tolerated absent: a daemon from before D-06 omits it,
     and for its rows attention was resolution — unresolved iff needsYou. */
  expectKeys(
    record,
    ["id", "kind", "title", "what", "source", "contextId", "at", "read", "needsYou", "target"],
    ["retry", "reply", "unresolved"],
    where,
  )
  const kind = expectString(record.kind, `${where}.kind`)
  if (!isInboxKind(kind)) refuse(`${where}.kind "${kind}" is not an inbox kind`)
  let retry: TendInboxItem["retry"]
  if (Object.hasOwn(record, "retry")) {
    if (!isRecord(record.retry)) refuse(`${where}.retry must be an object`)
    expectExactKeys(record.retry, ["action", "input"], `${where}.retry`)
    retry = { action: expectString(record.retry.action, `${where}.retry.action`), input: record.retry.input }
  }
  /* The reply as the authored row carried it: an action, its input opaque. */
  let reply: TendInboxItem["reply"]
  if (Object.hasOwn(record, "reply")) {
    if (!isRecord(record.reply)) refuse(`${where}.reply must be an object`)
    expectKeys(record.reply, ["action"], ["input"], `${where}.reply`)
    reply = {
      action: expectString(record.reply.action, `${where}.reply.action`),
      ...(Object.hasOwn(record.reply, "input") ? { input: record.reply.input } : {}),
    }
  }
  return {
    ...(retry === undefined ? {} : { retry }),
    ...(reply === undefined ? {} : { reply }),
    id: expectString(record.id, `${where}.id`),
    kind,
    title: expectString(record.title, `${where}.title`),
    what: expectString(record.what, `${where}.what`),
    source: expectString(record.source, `${where}.source`),
    contextId: expectString(record.contextId, `${where}.contextId`),
    at: expectString(record.at, `${where}.at`),
    read: expectBoolean(record.read, `${where}.read`),
    needsYou: expectBoolean(record.needsYou, `${where}.needsYou`),
    unresolved: Object.hasOwn(record, "unresolved")
      ? expectBoolean(record.unresolved, `${where}.unresolved`)
      : expectBoolean(record.needsYou, `${where}.needsYou`),
    target: decodeInboxTarget(record.target, `${where}.target`),
  }
}

/** The inbox feed (h6), exactly — shared with the verb that answers it. */
export const decodeInbox = (value: unknown, where = "inbox"): TendInbox => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["items", "unread"], where)
  if (!Array.isArray(value.items)) refuse(`${where}.items must be an array`)
  return {
    items: value.items.map((item: unknown, index: number) =>
      decodeInboxItem(item, `${where}.items[${index}]`),
    ),
    unread: expectRevision(value.unread, `${where}.unread`),
  }
}

const decodeBoardSnapshot = (value: unknown): TendBoardSnapshot => {
  if (!isRecord(value)) refuse("the snapshot must be an object")
  const record = value
  /* The pin list is the reading daemon's own fact, so it is optional on the
     envelope rather than on the board: a daemon that keeps no ledger sends
     no key, and the board it draws simply carries no pins. The inbox is
     optional the same way: a board built by hand carries none. */
  expectKeys(record, ["revision", "contexts"], ["machinePins", "inbox", "composer"], "the snapshot")
  if (
    typeof record.revision !== "number" ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 0
  ) {
    refuse("the snapshot revision must be a non-negative integer")
  }
  if (!Array.isArray(record.contexts)) {
    refuse("the snapshot contexts must be an array")
  }
  if (
    record.machinePins !== undefined &&
    !Array.isArray(record.machinePins)
  ) {
    refuse("the snapshot machinePins must be an array")
  }
  return {
    revision: record.revision,
    contexts: record.contexts.map((context: unknown, index: number) =>
      decodeContext(context, `contexts[${index}]`),
    ),
    machinePins: (record.machinePins ?? []).map(
      (pin: unknown, index: number) =>
        decodeMachinePin(pin, `machinePins[${index}]`),
    ),
    ...(record.inbox === undefined ? {} : { inbox: decodeInbox(record.inbox, "inbox") }),
    ...(record.composer === undefined ? {} : { composer: decodeComposer(record.composer, "composer") }),
  }
}

const decodeComposer = (value: unknown, where: string): NonNullable<TendBoardSnapshot["composer"]> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["recents"], where)
  if (!Array.isArray(value.recents)) refuse(`${where}.recents must be an array`)
  return {
    recents: value.recents.map((entry: unknown, index: number) => {
      const at = `${where}.recents[${index}]`
      if (!isRecord(entry)) refuse(`${at} must be an object`)
      expectExactKeys(entry, ["provider", "modelId"], at)
      return { provider: expectString(entry.provider, `${at}.provider`), modelId: expectString(entry.modelId, `${at}.modelId`) }
    }),
  }
}

export const createBoardStreamConsumer = (
  handlers: BoardStreamHandlers,
): BoardStreamConsumer => {
  let streamId: string | null = null
  let expectedSequence = 0
  let daemonInstanceId: string | null = null
  let opened = false
  let latestRevision = -1

  const receiveLine = (event: unknown): void => {
    if (!isRecord(event)) refuse("a stream line must be an object")
    const record = event
    if (record.protocolVersion !== PROTOCOL_VERSION) {
      refuse(
        `the stream speaks protocol ${String(record.protocolVersion)}, this renderer speaks ${PROTOCOL_VERSION}`,
      )
    }
    const lineStreamId = expectString(record.streamId, "streamId")
    const lineDaemon = expectString(record.daemonInstanceId, "daemonInstanceId")
    if (streamId === null) {
      streamId = lineStreamId
      daemonInstanceId = lineDaemon
    } else if (streamId !== lineStreamId || daemonInstanceId !== lineDaemon) {
      refuse("the stream changed identity mid-connection")
    }
    if (record.sequence !== expectedSequence) {
      refuse(
        `the stream skipped from ${expectedSequence} to ${String(record.sequence)}`,
      )
    }
    expectedSequence += 1

    const type = expectString(record.type, "type")
    if (type === "keepalive") {
      /* A quiet stream saying it is still there — the away link's edge
         would otherwise close it. Nothing to draw. */
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type"],
        "keepalive",
      )
      return
    }
    if (type === "hello") {
      expectKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "buildId"],
        ["artifactGeneration"],
        "hello",
      )
      const buildId = record.buildId
      if (!isBuildIdentity(buildId)) refuse("hello carries a malformed buildId")
      if (
        Object.hasOwn(record, "artifactGeneration") &&
        decodeArtifactGeneration(record.artifactGeneration) === undefined
      ) {
        refuse("hello carries a malformed artifactGeneration")
      }
      if (buildId !== TEND_BUILD_ID) {
        handlers.onBuildSkew(buildId)
      }
      return
    }
    if (type === "status") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "status"],
        "status",
      )
      if (record.status !== "ready") {
        refuse(`status "${String(record.status)}" is not in the v1 vocabulary`)
      }
      opened = true
      return
    }
    if (type === "snapshot") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "snapshot"],
        "snapshot",
      )
      if (!opened) refuse("a snapshot arrived before the stream opened")
      const snapshot = decodeBoardSnapshot(record.snapshot)
      if (snapshot.revision <= latestRevision) return
      latestRevision = snapshot.revision
      handlers.onSnapshot(snapshot)
      return
    }
    refuse(`the stream line type "${type}" is not in the v1 vocabulary`)
  }

  return {
    receive: (event) => {
      try {
        receiveLine(event)
      } catch (error) {
        if (error instanceof Refusal) {
          handlers.onProtocolFailure(error.message)
          return
        }
        throw error
      }
    },
    closed: () => {
      handlers.onClosed()
    },
  }
}

// ---------------------------------------------------------------------------
// The byte framing every transport shares: NDJSON off a byte stream — fatal
// UTF-8, a bounded pending line, a newline after every record — into the
// wire consumer above. The native shell's channel and the phone's `fetch`
// body both hand bytes here; neither frames on its own.
// ---------------------------------------------------------------------------

export const MAX_BOARD_STREAM_BUFFER_LENGTH = WIRE_LINE_BOUND

/** The framer's refusal, told apart from the decoder's UTF-8 throw. */
class FramingRefusal extends Error {}

export interface BoardStreamByteConsumer {
  readonly receive: (bytes: Uint8Array) => void
  /** The transport ended; a pending partial line is a refusal. */
  readonly closed: () => void
  /** The transport itself misbehaved (not its bytes): one refusal, then
   *  silence — the same terminal state a bad line reaches. */
  readonly refuse: (detail: string) => void
}

export const createBoardStreamByteConsumer = (
  handlers: BoardStreamHandlers,
  transport = "the board stream",
): BoardStreamByteConsumer => {
  /* The wire's one framer: UTF-8 that is not UTF-8 throws from the decoder,
     a line past the bound or a stream ending mid-line refuses. */
  const framer = createLineFramer({
    refuse: (why) => {
      throw new FramingRefusal(why)
    },
    bound: MAX_BOARD_STREAM_BUFFER_LENGTH,
  })
  let terminal = false

  const fail = (detail: string, kind: "invalid-data" | "truncated" = "invalid-data") => {
    if (terminal) return
    terminal = true
    handlers.onProtocolFailure(`${transport} ${detail}`, kind)
  }
  const wireConsumer = createBoardStreamConsumer({
    ...handlers,
    onProtocolFailure: (detail) => {
      if (terminal) return
      terminal = true
      handlers.onProtocolFailure(detail)
    },
    onBuildSkew: (buildId) => {
      if (terminal) return
      terminal = true
      handlers.onBuildSkew(buildId)
    },
  })

  const receiveLine = (line: string): boolean => {
    if (line.length === 0 || line.length > MAX_BOARD_STREAM_BUFFER_LENGTH) {
      fail("sent an invalid NDJSON line")
      return false
    }
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      fail("sent malformed NDJSON")
      return false
    }
    wireConsumer.receive(event)
    return !terminal
  }

  return {
    receive: (bytes) => {
      if (terminal) return
      let lines: string[]
      try {
        lines = framer.push(bytes)
      } catch (refusal) {
        fail(refusal instanceof FramingRefusal ? "exceeded its NDJSON buffer limit" : "sent invalid UTF-8")
        return
      }
      for (const line of lines) if (!receiveLine(line)) return
    },
    closed: () => {
      if (terminal) return
      try {
        framer.finish()
      } catch (refusal) {
        fail(refusal instanceof FramingRefusal ? "ended without an NDJSON newline" : "sent invalid UTF-8", "truncated")
        return
      }
      terminal = true
      wireConsumer.closed()
    },
    refuse: fail,
  }
}
