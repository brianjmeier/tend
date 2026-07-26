import type {
  TendCanvasContext,
  TendCanvasIssue,
  TendCanvasPresentation,
  TendCanvasSession,
  TendCanvasSnapshot,
  TendArtifactSummary,
} from "./client"
import { isSessionAgentStatus, isSessionDisplayName } from "./client"
import { decodeArtifactDocument } from "./artifact-wire"

const PROTOCOL_VERSION = 1
const MAX_BUFFERED_TEXT = 1024 * 1024
// 24 authored components + the compiler's root stack.
const MAXIMUM_PRESENTATION_DOCUMENT_COMPONENTS = 25
// 16 authored components + the compiler's root stack. An intake is one question
// at a door, and it rides the snapshot inline — the cap is what pays for that.
const MAXIMUM_INTAKE_DOCUMENT_COMPONENTS = 17

const CONTEXT_ISSUE_MESSAGES: Record<TendCanvasIssue["code"], string> = {
  "duplicate-context-id":
    "More than one context uses this identity. Give each context a unique identity, then retry.",
  "context-discovery-failed":
    "Tend could not read this context source. Check Settings or open its source, then retry.",
  "context-reload-failed":
    "The latest context update could not be loaded. The last working version is still active.",
  "context-runtime-failed":
    "This context could not start. Its known sessions remain visible.",
}

const CONTEXT_ISSUE_WIRE_MESSAGES: Record<TendCanvasIssue["code"], string> = {
  "duplicate-context-id": "Multiple contexts declare the same identity.",
  "context-discovery-failed": "The contexts directory could not be read.",
  "context-reload-failed": "The latest context version could not start.",
  "context-runtime-failed": "Context behavior stopped unexpectedly.",
}

type SessionIssueCode = NonNullable<TendCanvasSession["issue"]>["code"]

const SESSION_ISSUE_WIRE_MESSAGES: Record<SessionIssueCode, string> = {
  "zellij-unavailable": "Zellij state is unavailable.",
  "companion-unavailable": "A companion agent could not answer.",
}

const SESSION_ISSUE_MESSAGES: Record<SessionIssueCode, string> = {
  "zellij-unavailable":
    "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
  "companion-unavailable":
    "A companion agent for this session could not answer. The next consult will try again.",
}

const STATUS_ISSUE_WIRE_MESSAGES: Record<CanvasStreamIssue["code"], string> = {
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
  "contexts-unavailable": "The contexts directory is unavailable.",
}

export type CanvasStreamIssue = {
  readonly code:
    | "daemon-unavailable"
    | "registry-unavailable"
    | "contexts-unavailable"
  readonly message: string
}

export interface CanvasStreamHandlers {
  readonly onSnapshot: (snapshot: TendCanvasSnapshot) => void
  readonly onUnavailable: (issue: CanvasStreamIssue) => void
  readonly onProtocolFailure: () => void
  readonly onClosed: () => void
}

export interface CanvasStreamConsumer {
  readonly receive: (event: unknown) => void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

const isString = (value: unknown): value is string =>
  typeof value === "string"

const isProtocolIdentity = (value: unknown): value is string =>
  isString(value) && value.length > 0 && value.trim() === value

const isSessionActivity = (
  value: unknown,
): value is NonNullable<TendCanvasSession["activity"]> =>
  value === "running" || value === "idle" || value === "requires-attention"

const isBoundedTrimmedString = (
  value: unknown,
  maximumLength: number,
): value is string =>
  isProtocolIdentity(value) && value.length <= maximumLength && !value.includes("\0")

const isSafeIntegerAtLeast = (value: unknown, minimum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum

const keysWithOptionalContextFields = (
  value: Record<string, unknown>,
  base: readonly string[],
): readonly string[] => [
  ...base,
  ...(Object.hasOwn(value, "execution") ? ["execution"] : []),
  ...(Object.hasOwn(value, "presentation") ? ["presentation"] : []),
  ...(Object.hasOwn(value, "board") ? ["board"] : []),
  ...(Object.hasOwn(value, "intake") ? ["intake"] : []),
  ...(Object.hasOwn(value, "issue") ? ["issue"] : []),
]

const isContextIssueCode = (value: unknown): value is TendCanvasIssue["code"] =>
  value === "duplicate-context-id" ||
  value === "context-discovery-failed" ||
  value === "context-reload-failed" ||
  value === "context-runtime-failed"

const isStatusIssueCode = (value: unknown): value is CanvasStreamIssue["code"] =>
  value === "daemon-unavailable" ||
  value === "registry-unavailable" ||
  value === "contexts-unavailable"

const decodeContextIssue = (value: unknown): TendCanvasIssue => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["code", "message"]) ||
    !isContextIssueCode(value.code) ||
    value.message !== CONTEXT_ISSUE_WIRE_MESSAGES[value.code]
  ) {
    throw new Error("invalid context issue")
  }
  return {
    code: value.code,
    message: CONTEXT_ISSUE_MESSAGES[value.code],
  }
}

const decodeSessionIssue = (
  value: unknown,
): NonNullable<TendCanvasSession["issue"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["code", "message"]) ||
    typeof value.code !== "string" ||
    !Object.hasOwn(SESSION_ISSUE_WIRE_MESSAGES, value.code) ||
    value.message !==
      SESSION_ISSUE_WIRE_MESSAGES[value.code as SessionIssueCode]
  ) {
    throw new Error("invalid session issue")
  }
  const code = value.code as SessionIssueCode
  return { code, message: SESSION_ISSUE_MESSAGES[code] }
}

const decodeArtifactSummary = (value: unknown): TendArtifactSummary => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "artifactId",
      "title",
      "lifecycle",
      "revision",
      "updatedAt",
    ]) ||
    !isBoundedTrimmedString(value.artifactId, 128) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value.artifactId) ||
    !isBoundedTrimmedString(value.title, 120) ||
    /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value.title) ||
    (value.lifecycle !== "active" && value.lifecycle !== "archived") ||
    !isSafeIntegerAtLeast(value.revision, 1) ||
    !isString(value.updatedAt) ||
    Number.isNaN(Date.parse(value.updatedAt)) ||
    new Date(value.updatedAt).toISOString() !== value.updatedAt
  ) {
    throw new Error("invalid artifact summary")
  }
  return Object.freeze({
    artifactId: value.artifactId,
    title: value.title,
    lifecycle: value.lifecycle,
    revision: value.revision,
    updatedAt: value.updatedAt,
  })
}

const decodeSession = (value: unknown): TendCanvasSession => {
  if (!isRecord(value)) throw new Error("invalid session")
  const keys = ["id", "attachmentId"]
  if (Object.hasOwn(value, "displayName")) keys.push("displayName")
  if (Object.hasOwn(value, "agentStatus")) keys.push("agentStatus")
  if (Object.hasOwn(value, "lifecycle")) keys.push("lifecycle")
  if (Object.hasOwn(value, "activity")) keys.push("activity")
  if (Object.hasOwn(value, "issue")) keys.push("issue")
  if (Object.hasOwn(value, "artifacts")) keys.push("artifacts")
  if (
    !hasExactKeys(value, keys) ||
    !isString(value.id) ||
    (value.displayName !== undefined &&
      !isSessionDisplayName(value.displayName)) ||
    (value.agentStatus !== undefined &&
      !isSessionAgentStatus(value.agentStatus)) ||
    !isProtocolIdentity(value.attachmentId)
  ) {
    throw new Error("invalid session")
  }
  if (
    value.artifacts !== undefined &&
    (!Array.isArray(value.artifacts) || value.artifacts.length > 512)
  ) {
    throw new Error("invalid session artifacts")
  }
  const artifacts =
    value.artifacts === undefined
      ? undefined
      : value.artifacts.map(decodeArtifactSummary)
  if (
    artifacts !== undefined &&
    new Set(artifacts.map(({ artifactId }) => artifactId)).size !==
      artifacts.length
  ) {
    throw new Error("invalid session artifacts")
  }
  if (
    value.lifecycle !== undefined &&
    value.lifecycle !== "starting" &&
    value.lifecycle !== "alive" &&
    value.lifecycle !== "missing"
  ) {
    throw new Error("invalid session lifecycle")
  }
  if (value.activity !== undefined && !isSessionActivity(value.activity)) {
    throw new Error("invalid session activity")
  }
  return Object.freeze({
    id: value.id,
    ...(value.displayName === undefined
      ? {}
      : { displayName: value.displayName }),
    ...(value.agentStatus === undefined
      ? {}
      : { agentStatus: value.agentStatus }),
    attachmentId: value.attachmentId,
    ...(value.lifecycle === undefined ? {} : { lifecycle: value.lifecycle }),
    ...(value.activity === undefined ? {} : { activity: value.activity }),
    ...(value.issue === undefined
      ? {}
      : { issue: Object.freeze(decodeSessionIssue(value.issue)) }),
    ...(artifacts === undefined
      ? {}
      : { artifacts: Object.freeze(artifacts) }),
  })
}

const decodePresentationStatus = (
  value: unknown,
): NonNullable<TendCanvasPresentation["status"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["text", "tone"]) ||
    !isBoundedTrimmedString(value.text, 80) ||
    (value.tone !== "neutral" &&
      value.tone !== "positive" &&
      value.tone !== "warning" &&
      value.tone !== "critical")
  ) {
    throw new Error("invalid context presentation status")
  }
  return Object.freeze({ text: value.text, tone: value.tone })
}

const decodePresentationAction = (
  value: unknown,
): TendCanvasPresentation["actions"][number] => {
  const labelled = isRecord(value) && Object.hasOwn(value, "label")
  if (
    !isRecord(value) ||
    !hasExactKeys(value, labelled ? ["id", "label"] : ["id"]) ||
    !isBoundedTrimmedString(value.id, 64) ||
    (labelled && !isBoundedTrimmedString(value.label, 80))
  ) {
    throw new Error("invalid context presentation action")
  }
  return Object.freeze({
    id: value.id,
    ...(labelled ? { label: value.label as string } : {}),
  })
}

const decodeContextPresentation = (value: unknown): TendCanvasPresentation => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "revision",
      ...(Object.hasOwn(value, "status") ? ["status"] : []),
      "text",
      "actions",
      ...(Object.hasOwn(value, "document") ? ["document"] : []),
    ]) ||
    !isSafeIntegerAtLeast(value.revision, 1) ||
    !Array.isArray(value.text) ||
    value.text.length > 8 ||
    !value.text.every((block) => isBoundedTrimmedString(block, 480)) ||
    !Array.isArray(value.actions) ||
    value.actions.length > 8
  ) {
    throw new Error("invalid context presentation")
  }
  const actions = value.actions.map(decodePresentationAction)
  if (new Set(actions.map((action) => action.id)).size !== actions.length) {
    throw new Error("invalid context presentation")
  }
  return Object.freeze({
    revision: value.revision,
    ...(value.status === undefined
      ? {}
      : { status: decodePresentationStatus(value.status) }),
    text: Object.freeze([...value.text]),
    actions: Object.freeze(actions),
    // The inline region surface rides the snapshot, bounded by the same cap the
    // daemon compiles it under (24 authored components plus the root stack).
    ...(value.document === undefined
      ? {}
      : {
          document: decodeArtifactDocument(
            value.document,
            MAXIMUM_PRESENTATION_DOCUMENT_COMPONENTS,
          ),
        }),
  })
}

const decodeContextBoard = (
  value: unknown,
): NonNullable<TendCanvasContext["board"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["revision", "attention"]) ||
    !isSafeIntegerAtLeast(value.revision, 1) ||
    typeof value.attention !== "boolean"
  ) {
    throw new Error("invalid context board")
  }
  return Object.freeze({ revision: value.revision, attention: value.attention })
}

const decodeContextIntake = (
  value: unknown,
): NonNullable<TendCanvasContext["intake"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["revision", "document"]) ||
    !isSafeIntegerAtLeast(value.revision, 1)
  ) {
    throw new Error("invalid context intake")
  }
  return Object.freeze({
    revision: value.revision,
    // The daemon compiled and capped this before it reached the wire; anything
    // else here is a protocol violation, not a degraded intake, and is refused
    // as strictly as every other field.
    document: decodeArtifactDocument(
      value.document,
      MAXIMUM_INTAKE_DOCUMENT_COMPONENTS,
    ),
  })
}

const decodeContextExecution = (
  value: unknown,
): NonNullable<TendCanvasContext["execution"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["kind", "host"]) ||
    value.kind !== "ssh" ||
    !isBoundedTrimmedString(value.host, 256)
  ) {
    throw new Error("invalid context execution")
  }
  return Object.freeze({ kind: value.kind, host: value.host })
}

const decodeContext = (value: unknown): TendCanvasContext => {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      keysWithOptionalContextFields(value, [
        "id",
        "title",
        "availability",
        "sessions",
      ]),
    ) ||
    !isString(value.id) ||
    !isString(value.title) ||
    (value.availability !== "active" && value.availability !== "unavailable") ||
    !Array.isArray(value.sessions)
  ) {
    throw new Error("invalid context")
  }
  return Object.freeze({
    id: value.id,
    title: value.title,
    availability: value.availability,
    sessions: Object.freeze(value.sessions.map(decodeSession)),
    ...(value.execution === undefined
      ? {}
      : { execution: decodeContextExecution(value.execution) }),
    ...(value.presentation === undefined
      ? {}
      : { presentation: decodeContextPresentation(value.presentation) }),
    ...(value.board === undefined
      ? {}
      : { board: decodeContextBoard(value.board) }),
    ...(value.intake === undefined
      ? {}
      : { intake: decodeContextIntake(value.intake) }),
    ...(value.issue === undefined
      ? {}
      : { issue: Object.freeze(decodeContextIssue(value.issue)) }),
  })
}

const decodeSnapshot = (value: unknown): TendCanvasSnapshot => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["revision", "contexts"]) ||
    !isSafeIntegerAtLeast(value.revision, 0) ||
    !Array.isArray(value.contexts)
  ) {
    throw new Error("invalid snapshot")
  }
  return Object.freeze({
    revision: value.revision,
    contexts: Object.freeze(value.contexts.map(decodeContext)),
  })
}

const decodeStatusIssue = (value: unknown): CanvasStreamIssue => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["code", "message"]) ||
    !isStatusIssueCode(value.code) ||
    value.message !== STATUS_ISSUE_WIRE_MESSAGES[value.code]
  ) {
    throw new Error("invalid stream issue")
  }
  if (value.code === "daemon-unavailable") {
    return {
        code: "daemon-unavailable",
        message: "Tend’s local service could not be reached. Retry to reconnect.",
    }
  }
  return value.code === "registry-unavailable"
    ? {
        code: "registry-unavailable",
        message: "Tend could not read its saved session state. Retry to try again.",
      }
    : {
        code: "contexts-unavailable",
        message: "Tend could not read the contexts folder. Check Settings, then retry.",
      }
}

export const createCanvasStreamConsumer = (
  handlers: CanvasStreamHandlers,
): CanvasStreamConsumer => {
  const textDecoder = new TextDecoder("utf-8", { fatal: true })
  let buffer = ""
  let failed = false
  let daemonInstanceId: string | undefined
  let streamId: string | undefined
  let sequence = -1
  let status: "starting" | "ready" | "unavailable" | undefined
  let revision = -1

  const failProtocol = () => {
    if (failed) return
    failed = true
    handlers.onProtocolFailure()
  }

  const acceptWireEvent = (value: unknown) => {
    if (!isRecord(value) || value.protocolVersion !== PROTOCOL_VERSION) {
      throw new Error("invalid canvas event")
    }
    if (value.type === "hello") {
      if (
        daemonInstanceId !== undefined ||
        !hasExactKeys(value, [
          "protocolVersion",
          "type",
          "daemonInstanceId",
          "streamId",
          "sequence",
        ]) ||
        !isProtocolIdentity(value.daemonInstanceId) ||
        !isProtocolIdentity(value.streamId) ||
        value.sequence !== 0
      ) {
        throw new Error("invalid hello")
      }
      daemonInstanceId = value.daemonInstanceId
      streamId = value.streamId
      sequence = 0
      return
    }

    if (
      daemonInstanceId === undefined ||
      value.daemonInstanceId !== daemonInstanceId ||
      value.streamId !== streamId ||
      !isSafeIntegerAtLeast(value.sequence, 1) ||
      value.sequence !== sequence + 1
    ) {
      throw new Error("invalid stream order")
    }
    const nextSequence = value.sequence

    if (value.type === "status") {
      const isUnavailable = value.status === "unavailable"
      if (
        !hasExactKeys(
          value,
          isUnavailable
            ? [
                "protocolVersion",
                "type",
                "daemonInstanceId",
                "streamId",
                "sequence",
                "status",
                "issue",
              ]
            : [
                "protocolVersion",
                "type",
                "daemonInstanceId",
                "streamId",
                "sequence",
                "status",
              ],
        ) ||
        (value.status !== "starting" &&
          value.status !== "ready" &&
          value.status !== "unavailable")
      ) {
        throw new Error("invalid status")
      }
      sequence = nextSequence
      status = value.status
      if (value.status === "unavailable") {
        handlers.onUnavailable(decodeStatusIssue(value.issue))
      }
      return
    }

    if (
      value.type !== "snapshot" ||
      !hasExactKeys(value, [
        "protocolVersion",
        "type",
        "daemonInstanceId",
        "streamId",
        "sequence",
        "snapshot",
      ]) ||
      status !== "ready"
    ) {
      throw new Error("invalid snapshot event")
    }
    const snapshot = decodeSnapshot(value.snapshot)
    sequence = nextSequence
    if (snapshot.revision <= revision) return
    revision = snapshot.revision
    handlers.onSnapshot(snapshot)
  }

  const acceptChunk = (bytes: readonly number[]) => {
    let text: string
    try {
      text = textDecoder.decode(Uint8Array.from(bytes), { stream: true })
    } catch {
      failProtocol()
      return
    }
    buffer += text
    if (buffer.length > MAX_BUFFERED_TEXT) {
      failProtocol()
      return
    }
    while (!failed) {
      const lineEnd = buffer.indexOf("\n")
      if (lineEnd < 0) return
      const line = buffer.slice(0, lineEnd)
      buffer = buffer.slice(lineEnd + 1)
      if (line.length === 0) {
        failProtocol()
        return
      }
      try {
        acceptWireEvent(JSON.parse(line))
      } catch {
        failProtocol()
      }
    }
  }

  return {
    receive: (event) => {
      if (failed) return
      if (!isRecord(event) || !isString(event.kind)) {
        failProtocol()
        return
      }
      if (event.kind === "closed") {
        if (!hasExactKeys(event, ["kind"])) {
          failProtocol()
          return
        }
        try {
          buffer += textDecoder.decode()
        } catch {
          failProtocol()
          return
        }
        if (buffer.length !== 0) {
          failProtocol()
          return
        }
        failed = true
        handlers.onClosed()
        return
      }
      if (
        event.kind !== "chunk" ||
        !hasExactKeys(event, ["kind", "bytes"]) ||
        !Array.isArray(event.bytes) ||
        !event.bytes.every(
          (byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255,
        )
      ) {
        failProtocol()
        return
      }
      acceptChunk(event.bytes)
    },
  }
}
