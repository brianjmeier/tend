/**
 * The conversation stream, decoded to the envelope: protocol version,
 * stream identity, sequence contiguity — the same discipline as the board
 * stream — and then the four line kinds handed on with their payloads
 * untouched. Payloads are pi-shaped and the chat controller reads them
 * tolerantly; the envelope is Tend's own wire and is checked exactly.
 *
 * Shared by both transports: the live harness feeds it fetch bytes, the
 * shell bridge feeds it channel chunks. `\n` is the only delimiter.
 */

import { createLineFramer } from "../../../protocol/src/wire-lines"
import {
  isBuildIdentity,
  isRecord,
  TEND_BUILD_ID,
} from "../../../protocol/src/wire-vocabulary"
import type { TendChatStreamLine } from "../../../protocol/src/client"

const PROTOCOL_VERSION = 1

const BASE_KEYS = [
  "protocolVersion",
  "daemonInstanceId",
  "streamId",
  "sequence",
  "type",
] as const

const KEYS_BY_TYPE: Record<string, readonly string[]> = {
  hello: [...BASE_KEYS, "buildId", "epoch"],
  snapshot: [...BASE_KEYS, "state"],
  progress: [...BASE_KEYS, "revision", "event"],
  end: [...BASE_KEYS],
  /* A quiet stream saying it is still there; nothing for the surface. */
  keepalive: [...BASE_KEYS],
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

export interface ChatStreamHandlers {
  readonly onLine: (line: TendChatStreamLine) => void
  /** A line the envelope refuses — reconnect-worthy corruption. */
  readonly onProtocolFailure: (detail: string) => void
  readonly onClosed: () => void
}

export interface ChatByteConsumer {
  readonly receive: (chunk: Uint8Array) => void
  readonly closed: () => void
}

export const createChatStreamConsumer = (
  handlers: ChatStreamHandlers,
): ChatByteConsumer => {
  /* The wire's one framer: text that is not UTF-8, a line past the bound,
     a stream ending mid-line — each a refusal, as on the board stream. */
  const framer = createLineFramer({
    refuse: (why) => {
      throw new Error(why)
    },
  })
  let streamId: string | null = null
  let daemonInstanceId: string | null = null
  let greeted = false
  let expectedSequence = 0
  let failed = false

  const refuse = (detail: string): void => {
    if (failed) return
    failed = true
    handlers.onProtocolFailure(detail)
  }

  const receiveLine = (text: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      refuse("a stream line is not JSON")
      return
    }
    if (!isRecord(parsed)) {
      refuse("a stream line must be an object")
      return
    }
    if (parsed.protocolVersion !== PROTOCOL_VERSION) {
      refuse(
        `the stream speaks protocol ${String(parsed.protocolVersion)}, this renderer speaks ${PROTOCOL_VERSION}`,
      )
      return
    }
    /* The envelope is Tend's own wire: every named key accepted, everything
       else refused — exactly the board stream's posture. Only the payloads
       (`state`, `event`) are tolerant. */
    const type = typeof parsed.type === "string" ? parsed.type : ""
    const allowed = KEYS_BY_TYPE[type]
    if (allowed === undefined) {
      refuse(`the stream line type "${String(parsed.type)}" is unknown`)
      return
    }
    for (const key of Object.keys(parsed)) {
      if (!allowed.includes(key)) {
        refuse(`a ${type} line carries an unknown key "${key}"`)
        return
      }
    }
    for (const key of allowed) {
      if (!Object.hasOwn(parsed, key)) {
        refuse(`a ${type} line is missing "${key}"`)
        return
      }
    }
    if (typeof parsed.streamId !== "string") {
      refuse("a stream line has no streamId")
      return
    }
    if (typeof parsed.daemonInstanceId !== "string") {
      refuse("a stream line has no daemonInstanceId")
      return
    }
    if (streamId === null) {
      streamId = parsed.streamId
      daemonInstanceId = parsed.daemonInstanceId
    } else if (
      streamId !== parsed.streamId ||
      daemonInstanceId !== parsed.daemonInstanceId
    ) {
      refuse("the stream changed identity mid-connection")
      return
    }
    if (parsed.sequence !== expectedSequence) {
      refuse(
        `the stream skipped from ${expectedSequence} to ${String(parsed.sequence)}`,
      )
      return
    }
    expectedSequence += 1
    if (type !== "hello" && !greeted) {
      refuse(`a ${type} line arrived before the greeting`)
      return
    }

    switch (type) {
      case "hello": {
        if (!isBuildIdentity(parsed.buildId)) {
          refuse("hello carries a malformed buildId")
          return
        }
        if (parsed.buildId !== TEND_BUILD_ID) {
          refuse(`the daemon was built from ${parsed.buildId}`)
          return
        }
        if (!isCount(parsed.epoch)) {
          refuse("hello carries no epoch")
          return
        }
        greeted = true
        handlers.onLine({ kind: "hello", epoch: parsed.epoch })
        return
      }
      case "snapshot":
        handlers.onLine({ kind: "snapshot", state: parsed.state })
        return
      case "progress": {
        if (!isCount(parsed.revision)) {
          refuse("progress carries no revision")
          return
        }
        handlers.onLine({
          kind: "progress",
          revision: parsed.revision,
          event: parsed.event,
        })
        return
      }
      case "end":
        handlers.onLine({ kind: "end" })
        return
      case "keepalive":
        return
      default:
        refuse(`the stream line type "${type}" is unknown`)
    }
  }

  return {
    receive: (chunk) => {
      if (failed) return
      let lines: string[]
      try {
        lines = framer.push(chunk)
      } catch (refusal) {
        refuse(refusal instanceof Error ? refusal.message : "the stream sent invalid UTF-8")
        return
      }
      for (const line of lines) {
        if (failed) return
        if (line.trim() !== "") receiveLine(line)
      }
    },
    closed: () => {
      if (!failed) {
        try {
          framer.finish()
        } catch (refusal) {
          refuse(refusal instanceof Error ? refusal.message : "the stream sent invalid UTF-8")
          return
        }
      }
      handlers.onClosed()
    },
  }
}
