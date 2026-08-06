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
import type { CommandTool, ContextReloadReceipt } from "./context-hosting"
import type { SessionHost } from "./session-host"
import type {
  HostActivateInput,
  HostSyncInput,
  RemoteHostingController,
} from "./remote-hosting"
import { isRecord } from "./wire-vocabulary"
import {
  decodeTendToolInput,
  tendToolInputSchema,
  TEND_TOOL_DEFINITIONS,
  type Launch,
  type TendVerbName,
} from "./tend/index"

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

/** Resolve the live command namespace without teaching wire callers how
 * command authority is forwarded into hosting. Context and command names are
 * dot-free by the declaration grammar, so exactly three segments is the
 * complete route grammar. */
export const makeCommandProcedureResolver = (
  invokeCommand: (
    contextId: string,
    commandName: string,
    input: unknown,
    agentToken?: string,
  ) => Promise<unknown>,
): ((name: string) => Procedure | undefined) => {
  return (name) => {
    const segments = name.split(".")
    if (segments.length !== 3 || segments[0] !== "commands") return undefined
    return (input, execution) =>
      invokeCommand(
        segments[1]!,
        segments[2]!,
        input,
        execution?.caller?.kind === "agent"
          ? execution.caller.token
          : undefined,
      )
  }
}

export const buildProcedures = (options: {
  sessions: SessionHost
  drawContext(contextId: string, view: unknown): Promise<void>
  commandTools(contextId?: string): CommandTool[]
  reloadContext(
    contextId: string,
    expectedFingerprint: string,
    retainedInvocationId?: string,
  ): Promise<ContextReloadReceipt>
  remoteHosting?: RemoteHostingController
}): Record<string, Procedure> => {
  const user = options.sessions.userVerbs()
  const userTools = TEND_TOOL_DEFINITIONS.map(
    ({ name, description, input }) => ({ name, description, input }),
  )
  const agentTools = TEND_TOOL_DEFINITIONS.flatMap((definition) => {
    if (!("agent" in definition)) return []
    const { name, description, agent } = definition
    return [
      {
        name,
        description,
        input: tendToolInputSchema(name, agent.omit),
      },
    ]
  })
  const requireUser = (execution: Parameters<Procedure>[1]): void => {
    if (execution?.caller?.kind === "agent") {
      speakably("The Tend session credential cannot reach that procedure.")
    }
  }
  const verbs = {
    draw: async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await options.drawContext(body.contextId as string, body.view)
    },
    "sessions.spawn": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      return user.spawnInto(body.contextId as string, {
        displayName: body.displayName as string,
        launch: body.launch as Launch,
      })
    },
    "sessions.kill": async (input, execution) => {
      if (execution?.caller?.kind === "agent") {
        await options.sessions
          .agentVerbs(execution.caller.sessionId, execution.caller.token)
          .kill()
        return
      }
      await user.kill((input as Record<string, unknown>).id as string)
    },
    "sessions.revive": async (input, execution) => {
      requireUser(execution)
      await user.revive((input as Record<string, unknown>).id as string)
    },
    "sessions.move": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.move(body.id as string, body.contextId as string)
    },
    "sessions.draw": async (input, execution) => {
      const isAgent = execution?.caller?.kind === "agent"
      const body = input as Record<string, unknown>
      if (isAgent) {
        await options.sessions
          .agentVerbs(execution.caller.sessionId, execution.caller.token)
          .draw(body.card)
      } else {
        await user.draw(body.id as string, body.card)
      }
    },
    "sessions.archive": async (input, execution) => {
      requireUser(execution)
      await user.archive((input as Record<string, unknown>).id as string)
    },
    "sessions.restore": async (input, execution) => {
      requireUser(execution)
      await user.restore((input as Record<string, unknown>).id as string)
    },
    "sessions.rename": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.rename(
        body.id as string,
        body.displayName as string,
      )
    },
  } satisfies Record<TendVerbName, Procedure>

  const procedures = Object.create(null) as Record<string, Procedure>
  /* The verb namespace is read from the same public list as `tools`; the
     implementations are compile-time exhaustive over that list's interface-
     derived names. */
  for (const definition of TEND_TOOL_DEFINITIONS) {
    const implementation = verbs[definition.name]
    procedures[definition.name] = async (input, execution) =>
      implementation(
        decodeTendToolInput(
          definition.name,
          input,
          execution?.caller?.kind === "agent" && "agent" in definition
            ? definition.agent.omit
            : [],
        ),
        execution,
      )
  }
  procedures.tools = async (input, execution) => {
    const body = expectRecord(input, "tools")
    if (Object.keys(body).length > 0) speakably("tools takes no input.")
    const caller = execution?.caller
    if (caller?.kind === "agent") {
      return {
        tools: [...agentTools, ...options.commandTools(caller.contextId)],
      }
    }
    return {
      tools: [...userTools, ...options.commandTools()],
    }
  }
  Object.assign(procedures, {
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
      requireUser(execution)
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
    "host.sync": async (input, execution) => {
      requireUser(execution)
      const removal = isRecord(input) && input.removed === true
      const body = expectOnly(
        input,
        "host.sync",
        removal
          ? [
              "machineId",
              "contextId",
              "fingerprint",
              "transferDigest",
              "removed",
            ]
          : [
              "machineId",
              "contextId",
              "fingerprint",
              "transferDigest",
              "files",
            ],
      )
      const identity = {
        machineId: expectString(body.machineId, "machineId"),
        contextId: expectString(body.contextId, "contextId"),
        fingerprint: expectString(body.fingerprint, "fingerprint"),
        transferDigest: expectString(body.transferDigest, "transferDigest"),
      }
      if (removal) {
        if (options.remoteHosting === undefined) {
          speakably('The procedure "host.sync" does not exist.')
        }
        return options.remoteHosting.sync({ ...identity, removed: true })
      }
      if (!Array.isArray(body.files)) {
        speakably("host.sync files must be an array.")
      }
      const files = body.files.map((file, index) => {
        const entry = expectOnly(file, `host.sync files[${index}]`, [
          "path",
          "contents",
        ])
        return {
          path: expectString(entry.path, `host.sync files[${index}].path`),
          contents: expectString(
            entry.contents,
            `host.sync files[${index}].contents`,
          ),
        }
      })
      const decoded: HostSyncInput = {
        ...identity,
        files,
      }
      if (options.remoteHosting === undefined) {
        speakably('The procedure "host.sync" does not exist.')
      }
      return options.remoteHosting.sync(decoded)
    },
    "host.activate": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.activate", [
        "machineId",
        "contextId",
        "fingerprint",
        "transferDigest",
      ])
      const decoded: HostActivateInput = {
        machineId: expectString(body.machineId, "machineId"),
        contextId: expectString(body.contextId, "contextId"),
        fingerprint: expectString(body.fingerprint, "fingerprint"),
        transferDigest: expectString(body.transferDigest, "transferDigest"),
      }
      if (options.remoteHosting === undefined) {
        speakably('The procedure "host.activate" does not exist.')
      }
      return options.remoteHosting.activate(decoded)
    },
  } satisfies Record<string, Procedure>)
  return procedures
}
