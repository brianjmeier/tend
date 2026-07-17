import { Schema } from "effect"
import { CanvasSnapshotSchema } from "./model"
import {
  SessionInventorySchema,
  SessionOperationErrorCodeSchema,
  SessionViewSchema,
} from "./session"

export const protocolVersion = 1 as const

const protocolIdentity = Schema.String.pipe(
  Schema.filter(
    (value) => value.length > 0 && value.trim() === value,
    { message: () => "must be a non-empty trimmed string" },
  ),
)

export const WireErrorSchema = Schema.Struct({
  code: SessionOperationErrorCodeSchema,
  message: Schema.String,
})

export type WireError = typeof WireErrorSchema.Type

export const DaemonStatusIssueSchema = Schema.Union(
  Schema.Struct({
    code: Schema.Literal("contexts-unavailable"),
    message: Schema.Literal("The contexts directory is unavailable."),
  }),
  Schema.Struct({
    code: Schema.Literal("daemon-unavailable"),
    message: Schema.Literal("The Tend daemon is unavailable."),
  }),
  Schema.Struct({
    code: Schema.Literal("registry-unavailable"),
    message: Schema.Literal("The session registry is unavailable."),
  }),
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
