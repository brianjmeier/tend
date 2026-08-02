import type {
  TendArtifactJsonValue,
  TendCanvasContext,
  TendCanvasIssue,
  TendCanvasPresentation,
  TendCanvasSession,
  TendCanvasSnapshot,
  TendArtifactSummary,
} from "./client"
import { decodeArtifactDocument } from "./artifact-wire"
import {
  CONTEXT_ISSUE_SAFE_MESSAGES,
  DAEMON_STATUS_ISSUE_SAFE_MESSAGES,
  SESSION_ISSUE_SAFE_MESSAGES,
} from "./issue-copy"
import {
  COMPILED_ROOT_COMPONENTS,
  CONTEXT_ISSUE_WIRE_MESSAGES,
  DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
  hasExactKeys,
  isBuildIdentity,
  isRecord,
  isContextIssueDetail,
  isSessionAgentStatus,
  isSessionDisplayName,
  MAXIMUM_INTAKE_COMPONENTS,
  MAXIMUM_PRESENTATION_COMPONENTS,
  SESSION_ISSUE_WIRE_MESSAGES,
  TEND_BUILD_ID,
  type ContextIssueCode,
  type DaemonStatusIssueCode,
  type SessionIssueCode,
} from "../../src/wire-vocabulary"

const PROTOCOL_VERSION = 1
const MAX_BUFFERED_TEXT = 1024 * 1024

// What the daemon caps is what a context authored; what arrives has the
// compiler's root stack around it. Both numbers come off the one cap so that
// raising it in the vocabulary raises it at both ends.
const MAXIMUM_PRESENTATION_DOCUMENT_COMPONENTS =
  MAXIMUM_PRESENTATION_COMPONENTS + COMPILED_ROOT_COMPONENTS
const MAXIMUM_INTAKE_DOCUMENT_COMPONENTS =
  MAXIMUM_INTAKE_COMPONENTS + COMPILED_ROOT_COMPONENTS

export type CanvasStreamIssue = {
  readonly code: DaemonStatusIssueCode
  readonly message: string
}

export interface CanvasStreamHandlers {
  readonly onSnapshot: (snapshot: TendCanvasSnapshot) => void
  readonly onUnavailable: (issue: CanvasStreamIssue) => void
  readonly onProtocolFailure: () => void
  /**
   * The daemon is healthy and speaking a Tend this renderer was not built
   * from. Separate from `onProtocolFailure` because the two want opposite
   * responses: corrupt data is worth retrying, and a different build is not —
   * it will say exactly the same thing on every attempt until somebody
   * replaces the daemon.
   */
  readonly onBuildSkew: (buildId: string) => void
  readonly onClosed: () => void
}

export interface CanvasStreamConsumer {
  readonly receive: (event: unknown) => void
}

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
  ...(Object.hasOwn(value, "view") ? ["view"] : []),
  ...(Object.hasOwn(value, "board") ? ["board"] : []),
  ...(Object.hasOwn(value, "intake") ? ["intake"] : []),
  ...(Object.hasOwn(value, "issue") ? ["issue"] : []),
]

// Exact-match against the shared table, not a hand-written disjunction of the
// same four names: a code the daemon gains is a code this decoder gains.
const isContextIssueCode = (value: unknown): value is ContextIssueCode =>
  typeof value === "string" &&
  Object.hasOwn(CONTEXT_ISSUE_WIRE_MESSAGES, value)

const isStatusIssueCode = (value: unknown): value is DaemonStatusIssueCode =>
  typeof value === "string" &&
  Object.hasOwn(DAEMON_STATUS_ISSUE_WIRE_MESSAGES, value)

const decodeContextIssue = (value: unknown): TendCanvasIssue => {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      Object.hasOwn(value, "detail")
        ? ["code", "message", "detail"]
        : ["code", "message"],
    ) ||
    !isContextIssueCode(value.code) ||
    value.message !== CONTEXT_ISSUE_WIRE_MESSAGES[value.code] ||
    // Present-but-unusable is a protocol violation, not a detail to drop: the
    // daemon bounds this before it is sent, so anything else is not our daemon.
    (value.detail !== undefined && !isContextIssueDetail(value.detail))
  ) {
    throw new Error("invalid context issue")
  }
  return {
    code: value.code,
    // Still the renderer's own copy, keyed by code. The detail is additive and
    // never becomes the sentence Tend speaks in.
    message: CONTEXT_ISSUE_SAFE_MESSAGES[value.code],
    ...(value.detail === undefined ? {} : { detail: value.detail }),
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
  return { code, message: SESSION_ISSUE_SAFE_MESSAGES[code] }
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
  if (Object.hasOwn(value, "revivable")) keys.push("revivable")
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
  // Only ever `true`. The daemon leaves the field off when a session cannot be
  // revived, so `false` is a shape it never writes — and accepting it would
  // give the renderer a second way to say no.
  if (value.revivable !== undefined && value.revivable !== true) {
    throw new Error("invalid session revivable")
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
    ...(value.revivable === undefined ? {} : { revivable: true as const }),
    ...(artifacts === undefined
      ? {}
      : { artifacts: Object.freeze(artifacts) }),
  })
}

const freezeJsonValue = (value: TendArtifactJsonValue): TendArtifactJsonValue => {
  if (typeof value === "object" && value !== null) {
    for (const entry of Object.values(value)) freezeJsonValue(entry)
    Object.freeze(value)
  }
  return value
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
      ...(Object.hasOwn(value, "data") ? ["data"] : []),
      "actions",
      ...(Object.hasOwn(value, "document") ? ["document"] : []),
    ]) ||
    !isSafeIntegerAtLeast(value.revision, 1) ||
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
    /* The one field on this wire with no shape and no bound. It arrived through
       `JSON.parse`, so it is a JSON value by construction, and there is nothing
       else about it Tend is entitled to have an opinion on — only the context's
       own view reads it. Frozen like everything else the decoder hands over. */
    ...(value.data === undefined
      ? {}
      : { data: freezeJsonValue(value.data as TendArtifactJsonValue) }),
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

const decodeContextView = (
  value: unknown,
): NonNullable<TendCanvasContext["view"]> => {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      Object.hasOwn(value, "issue")
        ? ["fingerprint", "issue"]
        : ["fingerprint"],
    ) ||
    !isBoundedTrimmedString(value.fingerprint, 128) ||
    // The build failure is bounded by the daemon before it is sent, on the same
    // terms as a context issue detail; anything else here is not our daemon.
    (value.issue !== undefined && !isContextIssueDetail(value.issue))
  ) {
    throw new Error("invalid context view")
  }
  return Object.freeze({
    fingerprint: value.fingerprint,
    ...(value.issue === undefined ? {} : { issue: value.issue }),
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
    ...(value.view === undefined
      ? {}
      : { view: decodeContextView(value.view) }),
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
    value.message !== DAEMON_STATUS_ISSUE_WIRE_MESSAGES[value.code]
  ) {
    throw new Error("invalid stream issue")
  }
  return {
    code: value.code,
    message: DAEMON_STATUS_ISSUE_SAFE_MESSAGES[value.code],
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

  /* Latches the same way a protocol failure does: nothing later in this stream
     can be trusted, and re-reporting it on every buffered line would be noise. */
  const buildSkew = (buildId: string) => {
    if (failed) return
    failed = true
    handlers.onBuildSkew(buildId)
  }

  const acceptWireEvent = (value: unknown) => {
    if (!isRecord(value) || value.protocolVersion !== PROTOCOL_VERSION) {
      throw new Error("invalid canvas event")
    }
    if (value.type === "hello") {
      /* A daemon built before the fingerprint existed sends no `buildId` at
         all, and that is the *common* skew rather than an exotic one: the
         daemon outlives the GUI and the shell joins any protocol-1 daemon, so
         upgrading Tend while yesterday's daemon still runs is the ordinary
         upgrade path. Both shapes are accepted here so that absence can be
         named as skew instead of reported as a broken stream. */
      const carriesBuildId = Object.hasOwn(value, "buildId")
      if (
        daemonInstanceId !== undefined ||
        !hasExactKeys(
          value,
          carriesBuildId
            ? [
                "protocolVersion",
                "type",
                "daemonInstanceId",
                "streamId",
                "buildId",
                "sequence",
              ]
            : [
                "protocolVersion",
                "type",
                "daemonInstanceId",
                "streamId",
                "sequence",
              ],
        ) ||
        !isProtocolIdentity(value.daemonInstanceId) ||
        !isProtocolIdentity(value.streamId) ||
        (carriesBuildId && !isBuildIdentity(value.buildId)) ||
        value.sequence !== 0
      ) {
        throw new Error("invalid hello")
      }
      /* Shape first, then whose build it is. A *malformed* identity is a daemon
         talking nonsense and belongs on the corruption path; an absent one, or
         a well-formed one that simply is not ours, is a different Tend — and
         saying so is the only way anybody learns which fix to apply.

         One comparison covers both: a daemon that named no build is not this
         build either. Naming absence separately read better and tested worse —
         deleting that branch left the suite green, because this line already
         did its job. */
      const reportedBuildId = carriesBuildId ? (value.buildId as string) : ""
      if (reportedBuildId !== TEND_BUILD_ID) {
        buildSkew(reportedBuildId)
        return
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
