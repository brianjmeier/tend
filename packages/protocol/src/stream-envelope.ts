/**
 * The NDJSON stream envelope, written once for the writer and once for the
 * reader: every line is `{protocolVersion, daemonInstanceId, streamId,
 * sequence, type, …}`, the first line is `hello` with the daemon's identity,
 * the second `status`, and the sequence counts from 0 with no gaps. The
 * board stream and the conversation stream both ride it; the channel
 * client reads it. Imports only the vocabulary.
 */

import { decodeDaemonIdentity, type DaemonIdentity } from "./daemon-identity"
import { expectNonNegativeInteger, expectString, type Refuse } from "./decode"
import { hasExactKeys, isRecord, WIRE_PROTOCOL_VERSION, type ArtifactGeneration } from "./wire-vocabulary"

export const STREAM_ENVELOPE_KEYS = Object.freeze([
  "protocolVersion",
  "daemonInstanceId",
  "streamId",
  "sequence",
  "type",
] as const)

export type StreamEnvelopeWriter = {
  /** Wrap one event; the sequence is spent on the call, so wrap only what
   *  is actually written. `hello` carries the identity itself. */
  wrap(event: Record<string, unknown>): Record<string, unknown>
  hello(): Record<string, unknown>
  status(status: string): Record<string, unknown>
}

export const createStreamEnvelopeWriter = (identity: {
  readonly daemonInstanceId: string
  readonly streamId: string
  readonly buildId: string
  readonly artifactGeneration?: ArtifactGeneration
}): StreamEnvelopeWriter => {
  let sequence = 0
  const wrap = (event: Record<string, unknown>): Record<string, unknown> => ({
    protocolVersion: WIRE_PROTOCOL_VERSION,
    daemonInstanceId: identity.daemonInstanceId,
    streamId: identity.streamId,
    sequence: sequence++,
    ...event,
  })
  return {
    wrap,
    hello: () => wrap({
      type: "hello",
      buildId: identity.buildId,
      ...(identity.artifactGeneration === undefined ? {} : { artifactGeneration: identity.artifactGeneration }),
    }),
    status: (status) => wrap({ type: "status", status }),
  }
}

export type StreamEnvelopeLine = {
  readonly type: string
  readonly sequence: number
  /** The line, with its identity proven: `hasExactKeys(record, [...STREAM_ENVELOPE_KEYS, …])` is the caller's. */
  readonly record: Record<string, unknown>
}

export type StreamEnvelopeReader = {
  /** The next line: same daemon and stream as the first, sequence exactly
   *  one past the last. Refuses through `refuse`. */
  next(value: unknown): StreamEnvelopeLine
  /** The identity the first line established, once one has. */
  readonly identity: { readonly daemonInstanceId: string; readonly streamId: string } | undefined
  /** `hello` at sequence 0: the daemon's identity, refused when malformed or
   *  when `expectedBuildId` is given and differs. */
  hello(line: StreamEnvelopeLine, expectedBuildId?: string): DaemonIdentity
  /** `status` at sequence 1 with exactly `{status}`. */
  status(line: StreamEnvelopeLine): string
}

export const createStreamEnvelopeReader = (refuse: Refuse): StreamEnvelopeReader => {
  let sequence = 0
  let identity: { daemonInstanceId: string; streamId: string } | undefined
  return {
    get identity() { return identity },
    next: (value) => {
      if (!isRecord(value) || value.protocolVersion !== WIRE_PROTOCOL_VERSION) refuse("the line is not this protocol's")
      const daemonInstanceId = expectString(value.daemonInstanceId, "daemonInstanceId", refuse)
      const streamId = expectString(value.streamId, "streamId", refuse)
      if (identity === undefined) identity = { daemonInstanceId, streamId }
      else if (daemonInstanceId !== identity.daemonInstanceId || streamId !== identity.streamId) refuse("the line names another stream")
      const lineSequence = expectNonNegativeInteger(value.sequence, "sequence", refuse)
      if (lineSequence !== sequence) refuse(`sequence ${lineSequence} arrived where ${sequence} was due`)
      sequence += 1
      return { type: expectString(value.type, "type", refuse), sequence: lineSequence, record: value }
    },
    hello: (line, expectedBuildId) => {
      const helloKeys = line.record.artifactGeneration === undefined
        ? [...STREAM_ENVELOPE_KEYS, "buildId"]
        : [...STREAM_ENVELOPE_KEYS, "buildId", "artifactGeneration"]
      const decoded = decodeDaemonIdentity(line.record)
      if (line.sequence !== 0 || !hasExactKeys(line.record, helloKeys) || decoded === undefined) refuse("the hello is malformed")
      if (expectedBuildId !== undefined && decoded.buildId !== expectedBuildId) refuse("the hello names another build")
      return decoded
    },
    status: (line) => {
      if (line.sequence !== 1 || !hasExactKeys(line.record, [...STREAM_ENVELOPE_KEYS, "status"])) refuse("the status is malformed")
      return expectString(line.record.status, "status", refuse)
    },
  }
}
