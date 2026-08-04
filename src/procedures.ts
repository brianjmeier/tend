/**
 * The §7 procedure namespace, as data: one table the daemon server
 * dispatches and later callers' tool surfaces are derived from. A call's
 * body is the SDK signature's parameters by name, plus the target the
 * caller's identity doesn't imply — the app names the context it spawns
 * into; a session id names its session everywhere.
 *
 * A call without a token is the user (§5): these arms are the user's reach.
 * Agent-scoped dispatch (the token stamping authorship and walling the
 * direct reach) joins the same table when agents hold the SDK.
 */

import type { Procedure } from "./daemon-server"
import type { ContextReloadReceipt } from "./context-hosting"
import type { SessionHost } from "./session-host"
import { isRecord } from "./wire-vocabulary"
import type { Launch } from "./tend/index"

const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

const expectRecord = (
  value: unknown,
  what: string,
): Record<string, unknown> => {
  if (!isRecord(value)) speakably(`${what} must be a JSON object.`)
  return value
}

const expectString = (value: unknown, what: string): string => {
  if (typeof value !== "string" || value.length === 0) {
    speakably(`${what} must be a non-empty string.`)
  }
  return value
}

/** An arm's whole envelope: a JSON object carrying exactly these keys. */
const expectOnly = (
  input: unknown,
  procedure: string,
  keys: readonly string[],
): Record<string, unknown> => {
  const body = expectRecord(input, procedure)
  for (const key of Object.keys(body)) {
    if (!keys.includes(key)) {
      speakably(`${procedure} does not know the key "${key}".`)
    }
  }
  return body
}

export const buildProcedures = (options: {
  sessions: SessionHost
  reloadContext(
    contextId: string,
    expectedFingerprint: string,
    retainedInvocationId?: string,
  ): Promise<ContextReloadReceipt>
}): Record<string, Procedure> => {
  const user = options.sessions.userVerbs()
  return {
    "sessions.spawn": async (input) => {
      const body = expectOnly(input, "sessions.spawn", [
        "contextId",
        "displayName",
        "launch",
      ])
      return user.spawnInto(expectString(body.contextId, "contextId"), {
        displayName: body.displayName as string,
        launch: body.launch as Launch,
      })
    },
    "sessions.kill": async (input) => {
      const body = expectOnly(input, "sessions.kill", ["id"])
      await user.kill(expectString(body.id, "id"))
    },
    "sessions.revive": async (input) => {
      const body = expectOnly(input, "sessions.revive", ["id"])
      await user.revive(expectString(body.id, "id"))
    },
    "sessions.move": async (input) => {
      const body = expectOnly(input, "sessions.move", ["id", "contextId"])
      await user.move(
        expectString(body.id, "id"),
        expectString(body.contextId, "contextId"),
      )
    },
    "sessions.draw": async (input) => {
      const body = expectOnly(input, "sessions.draw", ["id", "card"])
      if (!Object.hasOwn(body, "card")) {
        speakably("sessions.draw needs its card (use null to clear it).")
      }
      await user.draw(expectString(body.id, "id"), body.card)
    },
    "sessions.archive": async (input) => {
      const body = expectOnly(input, "sessions.archive", ["id"])
      await user.archive(expectString(body.id, "id"))
    },
    "sessions.restore": async (input) => {
      const body = expectOnly(input, "sessions.restore", ["id"])
      await user.restore(expectString(body.id, "id"))
    },
    "sessions.rename": async (input) => {
      const body = expectOnly(input, "sessions.rename", ["id", "displayName"])
      await user.rename(
        expectString(body.id, "id"),
        expectString(body.displayName, "displayName"),
      )
    },
    "sessions.archived": async (input) => {
      const body = expectRecord(input, "sessions.archived")
      if (Object.keys(body).length > 0) {
        speakably("sessions.archived takes no input.")
      }
      return { sessions: user.archived() }
    },
    "sessions.attach": async (input) => {
      const body = expectOnly(input, "sessions.attach", ["id"])
      return options.sessions.attachCommandFor(expectString(body.id, "id"))
    },
    "host.reload": async (input, execution) => {
      const body = expectOnly(input, "host.reload", [
        "contextId",
        "expectedFingerprint",
      ])
      return options.reloadContext(
        expectString(body.contextId, "contextId"),
        expectString(body.expectedFingerprint, "expectedFingerprint"),
        execution?.retainedInvocationId,
      )
    },
  }
}
