
import { callerOf, type Caller } from "./caller"
import type { Procedure, ProcedureCaller } from "./daemon-server"
import { ProcedureInfrastructureFailure, objectProcedure } from "./daemon-server"
import { StationLoadPendingError } from "../stations/station-load"
import { decodeShippedStationHistory } from "../stations/station-change-log"
import { decodePublicationProvision } from "../machines/remote-source-publication-protocol"
import { STATION_ACTIONS_PROCEDURE } from "../machines/remote-action-listings"
import type { StationActionListing } from "../../../../packages/tend/src/handle"
import type { PhoneGateway } from "../phone/phone-gateway"
import type {
  ActionTool,
  ActionToolAudience,
  StationReloadReceipt,
  StationRow,
} from "../stations/station-hosting"
import type { CredentialRow } from "../stations/station-credentials"
import type { AgentSettings } from "../conversations/agent-settings"
import type { SessionHost } from "../sessions/session-host"
import type { MachineFileStore } from "../machines/machine-files"
import type {
  HostActivateInput,
  HostSyncInput,
  RemoteHostingController,
} from "../machines/remote-hosting"
import { isRecord, TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import type { TraceCaptureView } from "../runtime/trace-capture"
import {
  decodeTendToolInput,
  tendToolInputSchema,
  TEND_TOOL_DEFINITIONS,
  agentToolResource,
  AGENT_BASE_TOOLS,
  isAgentBaseCall,
  type ConversationConfigureInput,
  type ConversationDraftInput,
  type ConversationForkInput,
  type ConversationPromptInput,
  type ConversationRespondInput,
  type ConversationTranscriptInput,
  type ConversationSpawnDetails,
  type StationLoadInput,
  type StationHistoryReceipt,
  type StationLoadReceipt,
  type StationSourceReceipt,
  type Launch,
  type MessageDelivery,
  type SessionRef,
  type SpawnLink,
  type TendReadName,
  type TendToolName,
  type TendVerbName,
  type UploadedFile,
} from "../../../../packages/tend/src/index"
import type { AgentModel } from "../../../../packages/tend/src/index"
import { decodeAgentChoice, decodeAgentModel, decodeAgentOverride, decodeAgentFallback } from "../../../../packages/protocol/src/decode"
import { speakably } from "../../../../packages/protocol/src/errors"
import { REARM_REASONS, type RearmReason } from "../../../../packages/protocol/src/connection-state"

type ReviewedReach =
  | { readonly kind: "none" }
  | { readonly kind: "covers"; readonly for: "user" | "session" }
  | { readonly kind: "withholds" }

const NO_REVIEWED_GRANT: ReviewedReach = { kind: "none" }
const WITHHELD: ReviewedReach = { kind: "withholds" }

export const SEND_WITHHELD_BY_REVIEW =
  "That session is under a reviewed grant you hold, and the grant does not carry sessions.send. Reach it through the actions the grant names."

const localAgentToken = (
  caller: Extract<ProcedureCaller, { readonly kind: "agent" }>,
): string => {
  if (!("token" in caller)) {
    speakably("The Tend session credential cannot reach that procedure.")
  }
  return caller.token
}

const requestCallerOf = (execution: Parameters<Procedure>[1]): Caller => {
  const caller = callerOf(execution)
  if (caller.kind === "agent" && "forwarded" in caller) {
    speakably("The Tend session credential cannot reach that procedure.")
  }
  return caller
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

const expectSafeInteger = (value: unknown, what: string): number => {
  if (!Number.isSafeInteger(value)) {
    speakably(`${what} must be an integer.`)
  }
  return value as number
}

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

const refuseProcedure = (detail: string): never => speakably(`${detail}.`)

const nullOr = <T>(value: unknown, decode: (value: unknown) => T): T | null =>
  value === null ? null : decode(value)

const expectUploadedFile = (input: unknown, procedure: string): UploadedFile => {
  const body = expectOnly(input, procedure, [
    "type",
    "machine",
    "id",
    "name",
    "mimeType",
    "sizeBytes",
  ])
  if (body.type !== "file") {
    speakably(`${procedure} type must be "file".`)
  }
  return {
    type: "file",
    machine: expectString(body.machine, `${procedure} machine`),
    id: expectString(body.id, `${procedure} id`),
    name: expectString(body.name, `${procedure} name`),
    mimeType: expectString(body.mimeType, `${procedure} mimeType`),
    sizeBytes: expectSafeInteger(body.sizeBytes, `${procedure} sizeBytes`),
  }
}

export const makeActionProcedureResolver = (
  invokeAction: (
    stationId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly stationId: string },
  ) => Promise<unknown>,
): ((name: string) => Procedure | undefined) => {
  return (name) => {
    const segments = name.split(".")
    if (segments.length !== 3 || segments[0] !== "actions") return undefined
    return (input, execution) =>
      invokeAction(
        segments[1]!,
        segments[2]!,
        input,
        execution?.caller?.kind !== "agent"
          ? undefined
          : "forwarded" in execution.caller
            ? {
                sessionId: execution.caller.sessionId,
                stationId: execution.caller.stationId,
              }
            : execution.caller.token,
      ).catch(infrastructureIfPending)
  }
}

const infrastructureIfPending = (error: unknown): never => {
  if (error instanceof StationLoadPendingError) throw new ProcedureInfrastructureFailure(error.message)
  throw error
}

const gatewayProcedures = (
  gateway: PhoneGateway,
  requireDesktop: (execution: Parameters<Procedure>[1]) => void,
): Record<string, Procedure> => ({
  "gateway.status": async (input, execution) => {
    requireDesktop(execution)
    if (Object.keys(expectRecord(input, "gateway.status")).length > 0) {
      speakably("gateway.status takes no input.")
    }
    return gateway.status()
  },
  "gateway.configure": async (input, execution) => {
    requireDesktop(execution)
    const body = expectOnly(input, "gateway.configure", ["enabled"])
    if (typeof body.enabled !== "boolean") {
      speakably("gateway.configure takes enabled: true or false.")
    }
    return gateway.setEnabled(body.enabled)
  },
  "devices.pair": async (input, execution) => {
    requireDesktop(execution)
    if (Object.keys(expectRecord(input, "devices.pair")).length > 0) {
      speakably("devices.pair takes no input.")
    }
    return gateway.mintCode()
  },
  "devices.revoke": async (input, execution) => {
    requireDesktop(execution)
    const body = expectOnly(input, "devices.revoke", ["id"])
    return gateway.revoke(expectString(body.id, "id"))
  },
  "gateway.relay": async (input, execution) => {
    requireDesktop(execution)
    const body = expectOnly(input, "gateway.relay", ["url"])
    if (body.url !== null && typeof body.url !== "string") {
      speakably("gateway.relay takes url: a WebSocket URL, or null for the app's relay.")
    }
    return gateway.setRelayUrl(body.url as string | null)
  },
  "gateway.rekey": async (input, execution) => {
    requireDesktop(execution)
    if (Object.keys(expectRecord(input, "gateway.rekey")).length > 0) {
      speakably("gateway.rekey takes no input.")
    }
    return gateway.rekey()
  },
})

export const buildProcedures = (options: {
  sessions: SessionHost
  loadStation?: (input: StationLoadInput) => Promise<StationLoadReceipt>
  readStationSource?: (input: unknown) => Promise<StationSourceReceipt>
  readStationHistory?: (input: unknown) => Promise<StationHistoryReceipt>
  machineFiles?: Pick<MachineFileStore, "upload" | "discard">
  drawStation(stationId: string, view: unknown): Promise<void>
  actionTools(audience: ActionToolAudience): ActionTool[]
  stationActions?: () => StationActionListing[]
  startAction?(stationId: string, action: string, input: unknown, program: string): Promise<unknown>
  reloadStation(
    stationId: string,
    expectedFingerprint: string,
    retainedInvocationId?: string,
  ): Promise<StationReloadReceipt>
  releaseMachinePin(stationId: string): Promise<void>
  stations?: {
    readonly directory: string
    list(): Promise<readonly StationRow[]>
    customize(name: string): Promise<void>
    configure(name: string, values: Readonly<Record<string, unknown>>): Promise<void>
    repair(name: string): Promise<{ readonly sessionId: string }>
  }
  credentials?: {
    readonly machine: string
    list(): Promise<readonly CredentialRow[]>
    enter(input: { readonly name: string; readonly value: unknown }): Promise<void>
  }
  agents?: AgentSettings
  remoteHosting?: RemoteHostingController
  connections?: { rearm(reason: RearmReason): void }
  updates?: { commit(lease: string): void }
  gateway?: PhoneGateway
  composer?: { note(model: AgentModel): Promise<void> }
  diagnostics?: {
    readonly logPath: string | undefined
    traces(): TraceCaptureView
  }
}): Record<string, Procedure> => {
  const user = options.sessions.userVerbs()
  const userTools = TEND_TOOL_DEFINITIONS.flatMap((definition) =>
    "user" in definition && definition.user === false ? [] : [{ name: definition.name, description: definition.description, input: definition.input }],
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
  const requireDesktop = (
    execution: Parameters<Procedure>[1],
    subject = "The phone gateway",
  ): void => {
    requireUser(execution)
    if (execution?.caller?.kind === "device") {
      speakably(`${subject} is the desktop's alone.`)
    }
  }
  const requireAgents = (): AgentSettings => {
    if (!options.agents) throw new Error("Agent settings are unavailable on this daemon.")
    return options.agents
  }
  const accountsOn = (body: Record<string, unknown>): AgentSettings["accounts"] => {
    const machine = expectString(body.machine, "machine")
    const agents = requireAgents()
    if (machine !== agents.machine) {
      speakably(`This daemon holds the accounts of "${agents.machine}", not "${machine}".`)
    }
    return agents.accounts
  }
  const verbs = {
    "grants.mint": async () => speakably("Session grants are minted only by trusted station code."),
    "grants.revoke": async () => speakably("Session grants are revoked only by trusted station code."),
    "stations.load": async (input, execution) => {
      requireUser(execution)
      if (!options.loadStation) throw new Error("Station loading is unavailable on this daemon.")
      try { return await options.loadStation(input as StationLoadInput) }
      catch (error) {
        if (error instanceof StationLoadPendingError) throw new ProcedureInfrastructureFailure(error.message)
        throw error
      }
    },
    draw: async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await options.drawStation(body.stationId as string, body.view)
    },
    "sessions.spawn": async (input, execution) => {
      requireUser(execution)
      const { stationId, ...spawn } = input as { stationId: string } & (
        | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; link?: SpawnLink }
        | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails; link?: SpawnLink }
      )
      return user.spawnInto(stationId, spawn)
    },
    "sessions.revive": async (input, execution) => {
      requireUser(execution)
      const body = input as { id: string; expectedInputRevision?: number }
      await user.revive(body.id, body.expectedInputRevision === undefined ? {} : { expectedInputRevision: body.expectedInputRevision })
    },
    "sessions.move": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.move(body.id as string, body.stationId as string)
    },
    "sessions.draw": async (input, execution) => {
      const isAgent = execution?.caller?.kind === "agent"
      const body = input as Record<string, unknown>
      if (isAgent) {
        await options.sessions
          .agentVerbs(
            execution.caller.sessionId,
            localAgentToken(execution.caller),
          )
          .draw(body.card)
      } else {
        await user.draw(body.id as string, body.card)
      }
    },
    "sessions.archive": async (input, execution) => {
      if (execution?.caller?.kind === "agent") {
        await options.sessions
          .agentVerbs(
            execution.caller.sessionId,
            localAgentToken(execution.caller),
          )
          .archive()
        return
      }
      await user.archive((input as Record<string, unknown>).id as string)
    },
    "sessions.restore": async (input, execution) => {
      requireUser(execution)
      await user.restore((input as Record<string, unknown>).id as string)
    },
    "sessions.delete": async (input, execution) => {
      requireUser(execution)
      await user.delete((input as Record<string, unknown>).id as string)
    },
    "sessions.deleteArchived": async (_input, execution) => {
      requireUser(execution)
      return user.deleteArchived()
    },
    "sessions.rename": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.rename(
        body.id as string,
        {
          displayName: body.displayName as string,
          ...(Object.hasOwn(body, "subtitle") ? { subtitle: body.subtitle as string | null } : {}),
          ...(Object.hasOwn(body, "refs") ? { refs: body.refs as SessionRef[] | null } : {}),
        },
      )
    },
    "sessions.rest": async (input, execution) => {
      requireUser(execution)
      await user.rest((input as Record<string, unknown>).id as string)
    },
    "sessions.show": async (input, execution) => {
      requireUser(execution)
      await user.show((input as Record<string, unknown>).id as string)
    },
    "sessions.prompt": async (input, execution) => {
      requireUser(execution)
      await user.prompt(input as ConversationPromptInput)
    },
    "sessions.draft": async (input, execution) => {
      requireUser(execution)
      await user.draft(input as ConversationDraftInput)
    },
    "sessions.fork": async (input, execution) => {
      requireUser(execution)
      return user.fork(input as ConversationForkInput)
    },
    "sessions.abort": async (input, execution) => {
      requireUser(execution)
      await user.abort((input as Record<string, unknown>).id as string)
    },
    "sessions.respond": async (input, execution) => {
      requireUser(execution)
      await user.respond(input as ConversationRespondInput)
    },
    "sessions.configure": async (input, execution) => {
      requireUser(execution)
      await user.configure(input as ConversationConfigureInput)
    },
    "sessions.send": async (input, execution) => {
      const body = input as Record<string, unknown>
      return options.sessions.mail.send(
        {
          id: body.id as string,
          body: body.body as string,
          ...(body.to === undefined ? {} : { to: body.to as "user" }),
          ...(body.requestId === undefined ? {} : { requestId: body.requestId as string }),
          ...(body.expectedInputRevision === undefined ? {} : { expectedInputRevision: body.expectedInputRevision as number }),
          ...(body.advanceInputRevision === undefined ? {} : { advanceInputRevision: body.advanceInputRevision as true }),
          delivery: body.delivery as MessageDelivery,
          ...(body.tags === undefined ? {} : { tags: body.tags as string[] }),
        },
        execution?.caller?.kind === "agent"
          ? { kind: "agent", sessionId: execution.caller.sessionId }
          : { kind: "user" },
      )
    },
    "board.patch": async (input, execution) =>
      options.sessions.boards.patch(input, callerOf(execution)),
    "requests.open": async (input, execution) =>
      options.sessions.requests.open(input, requestCallerOf(execution)),
    "requests.settle": async (input, execution) => {
      await options.sessions.requests.settle(input, requestCallerOf(execution))
    },
    "requests.forget": async (input, execution) => {
      await options.sessions.requests.forget(input, requestCallerOf(execution))
    },
    "board.comments.draft": async (input, execution) =>
      options.sessions.boardComments.draft(input, callerOf(execution)),
    "board.comments.send": async (input, execution) =>
      options.sessions.boardComments.send(input, callerOf(execution)),
    "board.comments.reply": async (input, execution) => {
      await options.sessions.boardComments.reply(input, callerOf(execution))
    },
    "board.comments.resolve": async (input, execution) => {
      await options.sessions.boardComments.resolve(input, callerOf(execution))
    },
    "board.comments.delete": async (input, execution) => {
      await options.sessions.boardComments.delete(input, callerOf(execution))
    },
  } satisfies Record<TendVerbName, Procedure>

  const reads = {
    "grants.calls": async () => speakably("Grant calls are read only by trusted station code."),
    "sessions.messages": async (input, execution) =>
      options.sessions.mail.messages(input, callerOf(execution)),
    "board.read": async (input, execution) =>
      options.sessions.boards.read(input, callerOf(execution)),
    "board.comments.list": async (input, execution) =>
      options.sessions.boardComments.list(input, callerOf(execution)),
    "sessions.await": async (input, execution) =>
      options.sessions.mail.await(input, callerOf(execution), {
        ...(execution?.signal === undefined ? {} : { signal: execution.signal }),
      }),
    "sessions.transcript": objectProcedure(async (input, execution) => {
      requireUser(execution)
      return user.transcript(input as ConversationTranscriptInput)
    }),
    "sessions.agentInfo": async (input, execution) => {
      requireUser(execution)
      return user.agentInfo(input as { id: string; program?: string })
    },
    "sessions.programs": async (input, execution) => {
      requireUser(execution)
      return user.programs(input as { id: string })
    },
    "stations.source": async (input, execution) => {
      requireUser(execution)
      if (!options.readStationSource) throw new Error("Station source reading is unavailable on this daemon.")
      return options.readStationSource(input)
    },
    "stations.models": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind === "agent") {
        if ("forwarded" in caller || caller.stationId !== (input as { stationId?: unknown }).stationId) {
          speakably("A session reads only its own station's models.")
        }
      }
      return user.models(input as { stationId: string; program: string }, caller?.kind === "agent" ? caller.sessionId : undefined)
    },
    "stations.history": async (input, execution) => {
      requireUser(execution)
      if (!options.readStationHistory) throw new Error("Station history is unavailable on this daemon.")
      return options.readStationHistory(input)
    },
    "requests.list": async (input, execution) =>
      options.sessions.requests.list(input, requestCallerOf(execution)),
  } satisfies Record<TendReadName, Procedure>

  const calls: Record<TendToolName, Procedure> = { ...verbs, ...reads }

  const reviewedGrantOver = async (sessionId: string, issuer: string, target: string): Promise<ReviewedReach> => {
    const covering = (await options.sessions.agentGrants(sessionId, issuer))
      .filter((grant) => grant.review !== undefined && grant.resources.includes(target))
    const sending = covering.find((grant) => grant.operations.includes("sessions.send"))
    if (sending !== undefined) return { kind: "covers", for: sending.for }
    return covering.length === 0 ? NO_REVIEWED_GRANT : WITHHELD
  }

  const procedures = Object.create(null) as Record<string, Procedure>
  for (const definition of TEND_TOOL_DEFINITIONS) {
    const implementation = calls[definition.name]
    procedures[definition.name] = async (input, execution) => {
      const decoded = decodeTendToolInput(
          definition.name,
          input,
          execution?.caller?.kind === "agent" && "agent" in definition
            ? definition.agent.omit
            : [],
      )
      const caller = execution?.caller
      if (caller?.kind !== "agent") return implementation(decoded, execution)
      if ("forwarded" in caller) speakably("The Tend session credential cannot reach that procedure.")
      if (!("agent" in definition)) speakably("The Tend session credential cannot reach that procedure.")
      const resource = agentToolResource(definition.name, decoded)
      const reviewed = definition.name === "sessions.send"
        ? await reviewedGrantOver(caller.sessionId, caller.stationId, resource)
        : NO_REVIEWED_GRANT
      if (reviewed.kind === "covers") {
        return options.sessions.admitGrantedCall({ sessionId: caller.sessionId, issuer: caller.stationId,
          for: reviewed.for, operation: definition.name, resource, input: decoded },
        () => implementation(decoded, execution))
      }
      if (reviewed.kind === "withholds") speakably(SEND_WITHHELD_BY_REVIEW)
      if (isAgentBaseCall(definition.name, decoded, caller.sessionId)) {
        await options.sessions.ensureAgentCapabilities(caller.sessionId, caller.stationId)
        return implementation(decoded, execution)
      }
      return options.sessions.admitGrantedCall({ sessionId: caller.sessionId, issuer: caller.stationId,
        for: "session", operation: definition.name, resource, input: decoded },
      () => implementation(decoded, execution))
    }
    if (implementation.encoding === "objects") objectProcedure(procedures[definition.name]!)
  }
  procedures["machines.upload"] = async (input, execution) => {
    requireUser(execution)
    const body = expectOnly(input, "machines.upload", [
      "machine",
      "name",
      "mimeType",
      "sizeBytes",
      "data",
    ])
    if (options.machineFiles === undefined) {
      speakably("Machine file uploads are unavailable on this daemon.")
    }
    return options.machineFiles.upload({
      machine: expectString(body.machine, "machines.upload machine"),
      name: expectString(body.name, "machines.upload name"),
      mimeType: expectString(body.mimeType, "machines.upload mimeType"),
      sizeBytes: expectSafeInteger(body.sizeBytes, "machines.upload sizeBytes"),
      data: expectString(body.data, "machines.upload data"),
    })
  }
  procedures["machines.discard"] = async (input, execution) => {
    requireUser(execution)
    if (options.machineFiles === undefined) {
      speakably("Machine file uploads are unavailable on this daemon.")
    }
    await options.machineFiles.discard(
      expectUploadedFile(input, "machines.discard"),
    )
  }
  procedures["diagnostics.read"] = async (input, execution) => {
    requireDesktop(execution, "Diagnostics")
    if (Object.keys(expectRecord(input, "diagnostics.read")).length > 0) {
      speakably("diagnostics.read takes no input.")
    }
    if (options.diagnostics === undefined) {
      speakably("Diagnostics are unavailable on this daemon.")
    }
    return {
      buildId: TEND_BUILD_ID,
      pid: process.pid,
      logPath: options.diagnostics.logPath ?? null,
      traces: options.diagnostics.traces(),
    }
  }
  procedures["connections.rearm"] = async (input, execution) => {
    requireDesktop(execution, "Connections")
    const body = expectOnly(input, "connections.rearm", ["reason"])
    const reason = body.reason === undefined ? "manual" : body.reason
    if (!(REARM_REASONS as readonly unknown[]).includes(reason)) {
      speakably("connections.rearm takes reason: wake, network-path or manual.")
    }
    options.connections?.rearm(reason as RearmReason)
    return { reason }
  }
  procedures["updates.commit"] = async (input, execution) => {
    requireDesktop(execution, "Updates")
    const body = expectOnly(input, "updates.commit", ["lease"])
    const lease = expectString(body.lease, "updates.commit lease")
    if (!/^[0-9a-f-]{36}$/.test(lease)) speakably("The update lease is invalid.")
    if (options.updates === undefined) speakably("Updates are unavailable on this daemon.")
    options.updates.commit(lease)
    return { committed: true }
  }
  procedures.tools = async (input, execution) => {
    const body = expectRecord(input, "tools")
    if (Object.keys(body).length > 0) speakably("tools takes no input.")
    const caller = execution?.caller
    if (caller?.kind === "agent") {
      if ("forwarded" in caller) speakably("The Tend session credential cannot reach that procedure.")
      await options.sessions.ensureAgentCapabilities(caller.sessionId, caller.stationId)
      const grants = await options.sessions.agentGrants(caller.sessionId, caller.stationId)
      const hasSessionOperation = (operation: string): boolean => grants.some((grant) =>
        grant.for === "session" && grant.operations.includes(operation))
      return {
        tools: [
          ...agentTools.filter((tool) =>
            AGENT_BASE_TOOLS.includes(tool.name) ||
            hasSessionOperation(tool.name)),
          ...options.actionTools({
            kind: "agent",
            stationId: caller.stationId,
          }).filter((tool) => grants.some((grant) => grant.for === (tool.grantFor ?? "session") && grant.operations.includes(tool.name)))
            .map(({ grantFor: _grantFor, ...tool }) => tool),
        ],
      }
    }
    return {
      tools: [...userTools, ...options.actionTools({ kind: "user" }).map(({ grantFor: _grantFor, ...tool }) => tool)],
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
    "boards.archived": async (input, execution) =>
      options.sessions.boards.archived(input, callerOf(execution)),
    "boards.delete": async (input, execution) =>
      options.sessions.boards.deleteClosed(input, callerOf(execution)),
    "host.reload": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.reload", [
        "stationId",
        "expectedFingerprint",
      ])
      return options.reloadStation(
        expectString(body.stationId, "stationId"),
        expectString(body.expectedFingerprint, "expectedFingerprint"),
        execution?.retainedInvocationId,
      )
    },
    ...(options.gateway === undefined
      ? {}
      : gatewayProcedures(options.gateway, requireDesktop)),
    "boards.present": async (input, execution) =>
      options.sessions.presence.present(input, callerOf(execution)),
    "boards.absent": async (input, execution) => {
      await options.sessions.presence.absent(input, callerOf(execution))
    },
    "sessions.desk": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "sessions.desk", ["id", "desk"])
      if (!Object.hasOwn(body, "desk")) {
        speakably("sessions.desk takes a desk: null forgets it.")
      }
      await user.desk(
        expectString(body.id, "id"),
        body.desk === null ? null : expectString(body.desk, "desk"),
      )
      return {}
    },
    "composer.recent": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "composer.recent", ["model"])
      const model = decodeAgentModel(body.model, "composer.recent model", refuseProcedure)
      if (options.composer === undefined) {
        speakably('The procedure "composer.recent" does not exist.')
      }
      await options.composer.note(model)
      return {}
    },
    "stations.configureDefaults": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.configureDefaults", [
        "stationId",
        "model",
        "agent",
      ])
      const stationId = expectString(body.stationId, "stationId")
      if (Object.hasOwn(body, "model") === Object.hasOwn(body, "agent")) {
        speakably("stations.configureDefaults takes a model or an agent: null clears the default.")
      }
      if (Object.hasOwn(body, "agent")) {
        const agent = body.agent === null ? null : decodeAgentOverride(body.agent, "stations.configureDefaults agent", refuseProcedure)
        await user.configureStationDefaults(stationId, { agent })
        return
      }
      const model = body.model === null ? null : decodeAgentModel(body.model, "stations.configureDefaults model", refuseProcedure)
      await user.configureStationDefaults(stationId, { model })
    },
    "stations.programs": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.programs", ["stationId"])
      return user.stationPrograms({ stationId: expectString(body.stationId, "stationId") })
    },
    "stations.start": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.start", ["stationId", "action", "input", "program"])
      const stationId = expectString(body.stationId, "stationId")
      const action = expectString(body.action, "action")
      const program = expectString(body.program, "program")
      if (options.startAction === undefined) throw new Error("Station actions are unavailable on this daemon.")
      return options.startAction(stationId, action, body.input ?? {}, program).catch(infrastructureIfPending)
    },
    "host.release": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.release", ["stationId"])
      await options.releaseMachinePin(expectString(body.stationId, "stationId"))
    },
    [STATION_ACTIONS_PROCEDURE]: async (input, execution) => {
      requireDesktop(execution, "The station action listing")
      const body = expectRecord(input, STATION_ACTIONS_PROCEDURE)
      if (Object.keys(body).length > 0) speakably(`${STATION_ACTIONS_PROCEDURE} takes no input.`)
      if (!options.stationActions) throw new Error("Station action listing is unavailable on this daemon.")
      return { actions: options.stationActions() }
    },
    "stations.list": async (input, execution) => {
      requireUser(execution)
      const body = expectRecord(input, "stations.list")
      if (Object.keys(body).length > 0) {
        speakably("stations.list takes no input.")
      }
      if (!options.stations) throw new Error("Stations are unavailable on this daemon.")
      return { directory: options.stations.directory, stations: await options.stations.list() }
    },
    "stations.customize": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.customize", ["name"])
      const name = expectString(body.name, "name")
      if (!options.stations) throw new Error("Stations are unavailable on this daemon.")
      await options.stations.customize(name)
    },
    "stations.configure": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.configure", ["name", "values"])
      const name = expectString(body.name, "name")
      const values = expectRecord(body.values, "stations.configure values")
      if (!options.stations) throw new Error("Stations are unavailable on this daemon.")
      await options.stations.configure(name, values)
    },
    "credentials.list": async (input, execution) => {
      requireUser(execution)
      if (Object.keys(expectRecord(input, "credentials.list")).length > 0) {
        speakably("credentials.list takes no input.")
      }
      if (!options.credentials) throw new Error("Credentials are unavailable on this daemon.")
      return {
        hosts: [{ machine: options.credentials.machine, local: true, credentials: await options.credentials.list() }],
        unreachable: [],
      }
    },
    "credentials.enter": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "credentials.enter", ["name", "value"])
      const name = expectString(body.name, "name")
      if (!options.credentials) throw new Error("Credentials are unavailable on this daemon.")
      await options.credentials.enter({ name, value: body.value })
      return {}
    },
    "agents.policy": async (input, execution) => {
      requireUser(execution)
      if (Object.keys(expectRecord(input, "agents.policy")).length > 0) {
        speakably("agents.policy takes no input.")
      }
      const agents = requireAgents()
      return { hosts: [await agents.policy()], unreachable: [] }
    },
    "agents.configure": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "agents.configure", ["default", "fallback", "handoff"])
      if (Object.keys(body).length === 0) {
        speakably("agents.configure takes a default, a fallback or a handoff.")
      }
      const agents = requireAgents()
      await agents.configure({
        ...(body.default === undefined ? {} : { default: nullOr(body.default, (choice) => decodeAgentChoice(choice, "default", refuseProcedure)) }),
        ...(body.fallback === undefined ? {} : { fallback: nullOr(body.fallback, (fallback) => decodeAgentFallback(fallback, "fallback", refuseProcedure)) }),
        ...(body.handoff === undefined ? {} : { handoff: nullOr(body.handoff, (handoff) => expectString(handoff, "handoff")) }),
      })
      return { hosts: [{ machine: agents.machine, local: true }], unreachable: [] }
    },
    "accounts.list": async (input, execution) => {
      requireUser(execution)
      if (Object.keys(expectRecord(input, "accounts.list")).length > 0) {
        speakably("accounts.list takes no input.")
      }
      const agents = requireAgents()
      return { hosts: [{ machine: agents.machine, local: true, accounts: await agents.accounts.list() }], unreachable: [] }
    },
    "accounts.add": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.add", ["machine", "program", "name"])
      const accounts = accountsOn(body)
      return accounts.add(expectString(body.program, "program"), expectString(body.name, "name"))
    },
    "accounts.remove": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.remove", ["machine", "program", "name"])
      const accounts = accountsOn(body)
      await accounts.remove(expectString(body.program, "program"), expectString(body.name, "name"))
      return {}
    },
    "accounts.signIn.begin": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.signIn.begin", ["machine", "program", "name"])
      const accounts = accountsOn(body)
      return accounts.beginSignIn(expectString(body.program, "program"), expectString(body.name, "name"))
    },
    "accounts.signIn.complete": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.signIn.complete", ["machine", "key", "code"])
      const accounts = accountsOn(body)
      return accounts.completeSignIn(expectString(body.key, "key"), expectString(body.code, "code"))
    },
    "accounts.signIn.status": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.signIn.status", ["machine", "key"])
      const accounts = accountsOn(body)
      return accounts.signInStatus(expectString(body.key, "key"))
    },
    "stations.repair": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.repair", ["name"])
      const name = expectString(body.name, "name")
      if (!options.stations) throw new Error("Stations are unavailable on this daemon.")
      return options.stations.repair(name)
    },
    "host.sync": async (input, execution) => {
      requireDesktop(execution, "Remote station deployment")
      const removal = isRecord(input) && input.removed === true
      const body = expectOnly(
        input,
        "host.sync",
        removal
          ? [
              "machineId",
              "stationId",
              "fingerprint",
              "transferDigest",
              "removed",
            ]
          : [
              "machineId",
              "stationId",
              "fingerprint",
              "transferDigest",
              "files",
              "source",
              "history",
            ],
      )
      const identity = {
        machineId: expectString(body.machineId, "machineId"),
        stationId: expectString(body.stationId, "stationId"),
        fingerprint: expectString(body.fingerprint, "fingerprint"),
        transferDigest: expectString(body.transferDigest, "transferDigest"),
      }
      if (removal) {
        if (options.remoteHosting === undefined) {
          speakably('The procedure "host.sync" does not exist.')
        }
        return options.remoteHosting.sync({ ...identity, removed: true })
      }
      if (body.files !== undefined && !Array.isArray(body.files)) {
        speakably("host.sync files must be an array.")
      }
      const files = body.files?.map((file, index) => {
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
        ...(files === undefined ? {} : { files }),
        ...(body.source === undefined ? {} : { source: body.source as HostSyncInput["source"] }),
        ...(body.history === undefined ? {} : { history: decodeShippedStationHistory(body.history, identity.stationId) }),
      }
      if (options.remoteHosting === undefined) {
        speakably('The procedure "host.sync" does not exist.')
      }
      return options.remoteHosting.sync(decoded)
    },
    "host.activate": async (input, execution) => {
      requireDesktop(execution, "Remote station deployment")
      const body = expectOnly(input, "host.activate", [
        "machineId", "stationId", "fingerprint", "transferDigest", "publication", "publicationReceipt",
      ])
      if (body.publicationReceipt !== undefined && body.publicationReceipt !== true) speakably("The publication receipt selector is invalid.")
      const decoded: HostActivateInput = {
        ...(body.publication === undefined ? {} : { publication: decodePublicationProvision(body.publication) }),
        ...(body.publicationReceipt === true ? { publicationReceipt: true as const } : {}),
        machineId: expectString(body.machineId, "machineId"),
        stationId: expectString(body.stationId, "stationId"),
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
