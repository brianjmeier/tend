/**
 * The canvas stream, decoded (§7): hello, status, then snapshots.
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

import {
  isBuildIdentity,
  isFrameKind,
  isRecord,
  TEND_BUILD_ID,
} from "../../src/wire-vocabulary"
import type {
  TendCanvasContext,
  TendCanvasSession,
  TendCanvasSnapshot,
} from "./client"

const PROTOCOL_VERSION = 1

export interface CanvasStreamHandlers {
  readonly onSnapshot: (snapshot: TendCanvasSnapshot) => void
  /** A line this decoder refuses — the label names what and where. */
  readonly onProtocolFailure: (detail: string) => void
  /** A healthy daemon of a different Tend. Retrying cannot change it. */
  readonly onBuildSkew: (buildId: string) => void
  readonly onClosed: () => void
}

export interface CanvasStreamConsumer {
  readonly receive: (event: unknown) => void
  readonly closed: () => void
}

class Refusal extends Error {}

const refuse = (detail: string): never => {
  throw new Refusal(detail)
}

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

const decodeSession = (value: unknown, where: string): TendCanvasSession => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  expectExactKeys(
    record,
    ["id", "displayName", "alive", "machine", "terminal", "card"],
    where,
  )
  if (!isRecord(record.card)) refuse(`${where}.card must be an object`)
  const card = record.card as Record<string, unknown>
  expectExactKeys(card, ["context", "agent"], `${where}.card`)
  return {
    id: expectString(record.id, `${where}.id`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    card: { context: card.context, agent: card.agent },
  }
}

const decodeContext = (value: unknown, where: string): TendCanvasContext => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value as Record<string, unknown>
  expectExactKeys(
    record,
    ["id", "title", "draw", "view", "sessions", "frame"],
    where,
  )
  let view: TendCanvasContext["view"] = null
  if (record.view !== null) {
    if (!isRecord(record.view)) refuse(`${where}.view must be null or an object`)
    const viewRecord = record.view as Record<string, unknown>
    expectExactKeys(viewRecord, ["href", "fingerprint"], `${where}.view`)
    view = {
      href: expectString(viewRecord.href, `${where}.view.href`),
      fingerprint: expectString(
        viewRecord.fingerprint,
        `${where}.view.fingerprint`,
      ),
    }
  }
  let frame: TendCanvasContext["frame"] = null
  if (record.frame !== null) {
    if (!isRecord(record.frame)) {
      refuse(`${where}.frame must be null or an object`)
    }
    const frameRecord = record.frame as Record<string, unknown>
    expectExactKeys(frameRecord, ["kind", "detail"], `${where}.frame`)
    const kind = expectString(frameRecord.kind, `${where}.frame.kind`)
    if (!isFrameKind(kind)) {
      refuse(`${where}.frame.kind "${kind}" is not a frame kind`)
      throw new Error("unreachable")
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
    id: expectString(record.id, `${where}.id`),
    title: expectString(record.title, `${where}.title`),
    draw: record.draw,
    view,
    sessions: (record.sessions as unknown[]).map((session, index) =>
      decodeSession(session, `${where}.sessions[${index}]`),
    ),
    frame,
  }
}

export const decodeCanvasSnapshot = (value: unknown): TendCanvasSnapshot => {
  if (!isRecord(value)) refuse("the snapshot must be an object")
  const record = value as Record<string, unknown>
  expectExactKeys(record, ["revision", "contexts"], "the snapshot")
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
  return {
    revision: record.revision as number,
    contexts: (record.contexts as unknown[]).map((context, index) =>
      decodeContext(context, `contexts[${index}]`),
    ),
  }
}

export const createCanvasStreamConsumer = (
  handlers: CanvasStreamHandlers,
): CanvasStreamConsumer => {
  let streamId: string | null = null
  let expectedSequence = 0
  let daemonInstanceId: string | null = null
  let opened = false
  let latestRevision = -1

  const receiveLine = (event: unknown): void => {
    if (!isRecord(event)) refuse("a stream line must be an object")
    const record = event as Record<string, unknown>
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
    if (type === "hello") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "buildId"],
        "hello",
      )
      const buildId = record.buildId
      if (!isBuildIdentity(buildId)) refuse("hello carries a malformed buildId")
      if (buildId !== TEND_BUILD_ID) {
        handlers.onBuildSkew(buildId as string)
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
      const snapshot = decodeCanvasSnapshot(record.snapshot)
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
