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

export const buildProcedures = (options: {
  sessions: SessionHost
}): Record<string, Procedure> => {
  const user = options.sessions.userVerbs()
  return {
    "sessions.spawn": async (input) => {
      const body = expectRecord(input, "sessions.spawn")
      for (const key of Object.keys(body)) {
        if (!["contextId", "displayName", "launch"].includes(key)) {
          speakably(`sessions.spawn does not know the key "${key}".`)
        }
      }
      return user.spawnInto(expectString(body.contextId, "contextId"), {
        displayName: body.displayName as string,
        launch: body.launch as Launch,
      })
    },
    "sessions.kill": async (input) => {
      const body = expectRecord(input, "sessions.kill")
      for (const key of Object.keys(body)) {
        if (key !== "id") speakably(`sessions.kill does not know the key "${key}".`)
      }
      await user.kill(expectString(body.id, "id"))
    },
    "sessions.move": async (input) => {
      const body = expectRecord(input, "sessions.move")
      for (const key of Object.keys(body)) {
        if (key !== "id" && key !== "contextId") {
          speakably(`sessions.move does not know the key "${key}".`)
        }
      }
      await user.move(
        expectString(body.id, "id"),
        expectString(body.contextId, "contextId"),
      )
    },
    "sessions.archive": async (input) => {
      const body = expectRecord(input, "sessions.archive")
      for (const key of Object.keys(body)) {
        if (key !== "id") {
          speakably(`sessions.archive does not know the key "${key}".`)
        }
      }
      await user.archive(expectString(body.id, "id"))
    },
    "sessions.restore": async (input) => {
      const body = expectRecord(input, "sessions.restore")
      for (const key of Object.keys(body)) {
        if (key !== "id") {
          speakably(`sessions.restore does not know the key "${key}".`)
        }
      }
      await user.restore(expectString(body.id, "id"))
    },
    "sessions.rename": async (input) => {
      const body = expectRecord(input, "sessions.rename")
      for (const key of Object.keys(body)) {
        if (key !== "id" && key !== "displayName") {
          speakably(`sessions.rename does not know the key "${key}".`)
        }
      }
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
      const body = expectRecord(input, "sessions.attach")
      for (const key of Object.keys(body)) {
        if (key !== "id") {
          speakably(`sessions.attach does not know the key "${key}".`)
        }
      }
      return options.sessions.attachCommandFor(expectString(body.id, "id"))
    },
    "sessions.revive": async (input) => {
      const body = expectRecord(input, "sessions.revive")
      for (const key of Object.keys(body)) {
        if (key !== "id") {
          speakably(`sessions.revive does not know the key "${key}".`)
        }
      }
      await user.revive(expectString(body.id, "id"))
    },
  }
}
