import { Schema } from "effect"
import { CanvasSnapshotSchema } from "./model"
import {
  SessionInventorySchema,
  SessionOperationErrorCodeSchema,
  SessionViewSchema,
} from "./session"
import {
  DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
  type DaemonStatusIssueCode,
  isBuildIdentity,
} from "./wire-vocabulary"

export const protocolVersion = 1 as const

const protocolIdentity = Schema.String.pipe(
  Schema.filter(
    (value) => value.length > 0 && value.trim() === value,
    { message: () => "must be a non-empty trimmed string" },
  ),
)

/* Shape only, deliberately not `Schema.Literal(TEND_BUILD_ID)`. A reader that
   refuses to decode a foreign build's hello cannot then say which build it was,
   and naming the build is the whole reason to carry one. */
const buildIdentity = Schema.String.pipe(
  Schema.filter(isBuildIdentity, {
    message: () => "must be a Tend build identity",
  }),
)

export const WireErrorSchema = Schema.Struct({
  code: SessionOperationErrorCodeSchema,
  message: Schema.String,
})

export type WireError = typeof WireErrorSchema.Type

/**
 * Why the daemon cannot serve a canvas at all. Code and exact sentence both
 * come from the shared wire vocabulary.
 */
const daemonStatusIssueSchema = <Code extends DaemonStatusIssueCode>(
  code: Code,
) =>
  Schema.Struct({
    code: Schema.Literal(code),
    message: Schema.Literal(DAEMON_STATUS_ISSUE_WIRE_MESSAGES[code]),
  })

export const DaemonStatusIssueSchema = Schema.Union(
  daemonStatusIssueSchema("contexts-unavailable"),
  daemonStatusIssueSchema("daemon-unavailable"),
  daemonStatusIssueSchema("registry-unavailable"),
)

export type DaemonStatusIssue = typeof DaemonStatusIssueSchema.Type

const rpcFailureSchema = Schema.Struct({
  protocolVersion: Schema.Literal(protocolVersion),
  ok: Schema.Literal(false),
  error: WireErrorSchema,
})

const rpcSuccessSchema = <A, I, R>(result: Schema.Schema<A, I, R>) =>
  Schema.Struct({
    protocolVersion: Schema.Literal(protocolVersion),
    ok: Schema.Literal(true),
    result,
  })

export const SessionViewRpcResponseSchema = Schema.Union(
  rpcSuccessSchema(SessionViewSchema),
  rpcFailureSchema,
)

export const SessionInventoryRpcResponseSchema = Schema.Union(
  rpcSuccessSchema(SessionInventorySchema),
  rpcFailureSchema,
)

export const DeliveredRpcResponseSchema = Schema.Union(
  rpcSuccessSchema(Schema.Struct({ delivered: Schema.Literal(true) })),
  rpcFailureSchema,
)

export const CanvasHelloEventSchema = Schema.Struct({
  protocolVersion: Schema.Literal(protocolVersion),
  type: Schema.Literal("hello"),
  daemonInstanceId: protocolIdentity,
  streamId: protocolIdentity,
  buildId: buildIdentity,
  sequence: Schema.Literal(0),
})

export const CanvasSnapshotEventSchema = Schema.Struct({
  protocolVersion: Schema.Literal(protocolVersion),
  type: Schema.Literal("snapshot"),
  daemonInstanceId: protocolIdentity,
  streamId: protocolIdentity,
  sequence: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
  snapshot: CanvasSnapshotSchema,
})

const canvasStatusIdentity = {
  protocolVersion: Schema.Literal(protocolVersion),
  type: Schema.Literal("status"),
  daemonInstanceId: protocolIdentity,
  streamId: protocolIdentity,
  sequence: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
}

export const CanvasStatusEventSchema = Schema.Union(
  Schema.Struct({
    ...canvasStatusIdentity,
    status: Schema.Literal("starting", "ready"),
  }),
  Schema.Struct({
    ...canvasStatusIdentity,
    status: Schema.Literal("unavailable"),
    issue: DaemonStatusIssueSchema,
  }),
)

export const CanvasStreamEventSchema = Schema.Union(
  CanvasHelloEventSchema,
  CanvasStatusEventSchema,
  CanvasSnapshotEventSchema,
)

export type CanvasStreamEvent = typeof CanvasStreamEventSchema.Type

export const encodeNdjson = (value: unknown): Uint8Array =>
  new TextEncoder().encode(`${JSON.stringify(value)}\n`)
