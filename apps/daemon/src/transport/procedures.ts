
import { callerOf, type Caller } from "./caller"
import type { Procedure, ProcedureCaller, ProcedureExecutionContext } from "./daemon-server"
import { countLoad } from "../runtime/main-thread-watch"
import { ProcedureInfrastructureFailure, objectProcedure } from "./daemon-server"
import { StationLoadPendingError } from "../stations/station-load"
import { StationLoadPending } from "../../../../packages/protocol/src/station-refusals"
import { decodePageShots } from "../boards/page-captures"
import { boardHolderIn, type BoardHolder } from "../../../../packages/boards/src/board-holder"
import { decodeShippedStationHistory } from "../stations/station-change-log"
import { decodePublicationProvision } from "../machines/remote-source-publication-protocol"
import { STATION_ACTIONS_PROCEDURE } from "../machines/remote-action-listings"
import type { StationActionListing } from "../../../../packages/tend/src/handle"
import type { PhoneGateway } from "../phone/phone-gateway"
import type { MachineGrantOwner } from "../machines/machine-device-grants"
import type {
  ActionTool,
  ActionToolAudience,
  StationReloadReceipt,
  StationRow,
} from "../stations/station-hosting"
import type { CredentialRow } from "../stations/station-credentials"
import type { AgentSettings } from "../conversations/agent-settings"
import type { SessionHost } from "../sessions/session-host"
import { givenFileProcedures, type GiveInput, type GivenFiles } from "../sessions/given-files"
import type { Downloads } from "../machines/downloads"
import { DOWNLOADS_AGAIN_PROCEDURE, DOWNLOADS_LIST_PROCEDURE, DOWNLOADS_RETRY_PROCEDURE } from "../../../../packages/protocol/src/given-files"
import type { MachineFileStore } from "../machines/machine-files"
import type { SessionFiles } from "../sessions/session-files"
import type { SessionLandingInput, SessionRevealInput } from "../../../../packages/tend/src/handle"
import { decodeSessionFileStamp } from "../../../../packages/protocol/src/session-files"
import type {
  HostActivateInput,
  HostCarryActivateInput,
  HostCarrySyncInput,
  HostSyncInput,
  RemoteHostingController,
} from "../machines/remote-hosting"
import { isRecord, TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import type { MailSender } from "../sessions/session-mail"
import type { TraceCaptureView } from "../runtime/trace-capture"
import { spokenList } from "../runtime/daemon-runtime"
import {
  decodeTendToolInput,
  tendToolInputSchema,
  TEND_TOOL_DEFINITIONS,
  agentToolResource,
  agentToolResourcePaths,
  agentToolOwnTargetPaths,
  AGENT_TOOL_RESOURCE,
  AGENT_BASE_TOOLS,
  INSTALLATION_SESSIONS_RESOURCE,
  isAgentBaseCall,
  type ConversationConfigureInput,
  type SessionPinInput,
  type ConversationDraftInput,
  type ConversationForkInput,
  type ConversationSteerInput,
  type GardenBoardDropInput,
  type GardenBoardInput,
  type GardenBoardProposeInput,
  type GardenPlantInput,
  type GardenRolesSetInput,
  type GardenRemoveInput,
  type GardenRenameInput,
  type SessionTransplantInput,
  type ConversationWithdrawInput,
  type ConversationRecallInput,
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
  type SendWhen,
  type SessionRef,
  type SessionPeerRef,
  type SessionMailAmongInput,
  type SpawnLink,
  type TendReadName,
  type TendToolName,
  type TendVerbName,
  type UploadedFile,
} from "../../../../packages/tend/src/index"
import type { AgentModel, AgentOverride, ReviveThen } from "../../../../packages/tend/src/index"
import type { PermissionAllowOnceInput, PermissionChecksInput } from "../../../../packages/tend/src/permissions"
import { decodeAgentChoice, decodeAgentModel, decodeAgentOverride, decodeAgentLadder, decodeAgentRelease, decodeAgentPermissions, decodeAgentMcpServers } from "../../../../packages/protocol/src/decode"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { decodePageName, decodeStoredFilter } from "../../../../packages/protocol/src/page-filters"
import type { PageFilters } from "../state/page-filters"
import { decodePaletteQuery, decodePaletteRow } from "../../../../packages/protocol/src/palette-history"
import type { PaletteHistoryStore } from "../state/palette-history"
import { askAnswerSourceOf } from "../../../../packages/protocol/src/session-ask"
import { CREDENTIAL_CANNOT_REACH } from "../../../../packages/protocol/src/station-refusals"
import { decodeProxiedServersEdit } from "../../../../packages/protocol/src/proxied-servers"
import type { ProxiedProcedures } from "../proxied-mcp/proxied-procedures"
import { isRearmRequest, REARM_REQUESTS, type RearmRequest } from "../../../../packages/protocol/src/connection-state"
import type { UpdateLine } from "./update-status"
import type { Reports } from "../reports/reports"
import type { Report } from "../runtime/report"
import type { LogGroups } from "../diagnostics/log-groups"
import { OPEN_ASKS_PROCEDURE, type OpenAskSession } from "../../../../packages/protocol/src/open-asks-wire"
import { isCpuLimit, type MachineMemoryOwner } from "../machines/machine-memory"
import { DEFAULT_CPU_LIMIT_PERCENT } from "../machines/memory-admission"
import type { IsolateRunner } from "../isolate/isolate-runner"
import type { Clock } from "../../../../packages/protocol/src/clock"
import type { SavedCodeRunInput } from "../../../../packages/tend/src/saved-code"
import { createCodeRun } from "../sessions/code-run"
import type { ReportInput, ReportListInput, StationHealth, UpdateRequestInput } from "../../../../packages/tend/src/index"
import { isFullId } from "../state/session-reference"

type ReviewedReach =
  | { readonly kind: "none" }
  | { readonly kind: "covers"; readonly for: "user" | "session" }
  | { readonly kind: "withholds" }

const NO_REVIEWED_GRANT: ReviewedReach = { kind: "none" }
const WITHHELD: ReviewedReach = { kind: "withholds" }

const reviewedReachOf = (grants: readonly GrantScope[], target: string): ReviewedReach => {
  const covering = grants.filter((grant) => grant.review !== undefined && grant.resources.includes(target))
  const sending = covering.find((grant) => grant.operations.includes("sessions.send"))
  if (sending !== undefined) return { kind: "covers", for: sending.for }
  return covering.length === 0 ? NO_REVIEWED_GRANT : WITHHELD
}


const sessionReferencePaths = (name: TendToolName): readonly (readonly string[])[] =>
  name.startsWith("sessions.") ? agentToolResourcePaths(name)
    : name.startsWith("board.") ? [["session"]]
    : []

const replacedAt = (value: Record<string, unknown>, path: readonly string[], resolve: (reference: string) => string): Record<string, unknown> => {
  const [head, ...rest] = path as [string, ...string[]]
  const child = value[head]
  if (rest.length === 0) return typeof child === "string" ? { ...value, [head]: resolve(child) } : value
  return isRecord(child) ? { ...value, [head]: replacedAt(child, rest, resolve) } : value
}

/** Every session reference a call names becomes the session's id, so a
 *  callsign reaches grants, reviews and verbs exactly as its id would. */
const withSessionIds = (
  name: TendToolName,
  input: Record<string, unknown>,
  resolve: (reference: string) => string,
): Record<string, unknown> =>
  sessionReferencePaths(name).reduce((resolved, path) => replacedAt(resolved, path, resolve), input)

export const SEND_WITHHELD_BY_REVIEW =
  "That session is under a reviewed grant you hold, and the grant does not carry sessions.send. Reach it through the actions the grant names."

const sendWithheldUnresolved = (reference: string): string =>
  `A reviewed grant you hold governs mail to some sessions, and this machine cannot tell which session "${reference}" names. Name it by its full id.`

const UPDATE_LINE_UNAVAILABLE = "Update status is unavailable on this daemon."
const REPORTS_UNAVAILABLE = "Reports are unavailable on this daemon."

const localAgentToken = (
  caller: Extract<ProcedureCaller, { readonly kind: "agent" }>,
): string => {
  if (!("token" in caller)) {
    speakably(CREDENTIAL_CANNOT_REACH)
  }
  return caller.token
}

const requestCallerOf = (execution: Parameters<Procedure>[1]): Caller => {
  const caller = callerOf(execution)
  if (caller.kind === "agent" && "forwarded" in caller) {
    speakably(CREDENTIAL_CANNOT_REACH)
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

type AgentCatalogue = {
  readonly holder: string
  readonly declared: readonly string[]
  readonly discovered: readonly string[]
  readonly answer: { readonly tools: readonly unknown[] }
}

type GrantScope = {
  readonly for: "session" | "user"
  readonly resources: readonly string[]
  readonly operations: readonly string[]
  readonly review?: unknown
}

const unique = (values: readonly string[]): string[] => [...new Set(values)]

const schemaPathHasRequiredRoot = (schema: Record<string, unknown>, path: readonly string[]): boolean =>
  path.length > 0 && Array.isArray(schema.required) && schema.required.includes(path[0])

const schemaAtPath = (schema: Record<string, unknown>, path: readonly string[]): Record<string, unknown> | undefined => {
  let current: unknown = schema
  for (const field of path) {
    if (!isRecord(current) || !isRecord(current.properties)) return undefined
    current = current.properties[field]
  }
  return isRecord(current) ? current : undefined
}

const constrainSchemaPath = (
  schema: Record<string, unknown>,
  path: readonly string[],
  values: readonly string[],
): Record<string, unknown> | undefined => {
  if (path.length === 0) return schema
  const [head, ...tail] = path
  const properties = isRecord(schema.properties) ? schema.properties : {}
  const existing = properties[head!]
  if (!isRecord(existing)) return schema
  const validValues = unique(values).filter((value): boolean => {
    if (Array.isArray(existing.enum) && !existing.enum.includes(value)) return false
    if (typeof existing.minLength === "number" && value.length < existing.minLength) return false
    if (typeof existing.maxLength === "number" && value.length > existing.maxLength) return false
    if (typeof existing.pattern === "string" && !new RegExp(existing.pattern).test(value)) return false
    return true
  })
  if (tail.length === 0 && validValues.length === 0) {
    if (Array.isArray(schema.required) && schema.required.includes(head)) return undefined
    const nextProperties = { ...properties }
    delete nextProperties[head!]
    return { ...schema, properties: nextProperties }
  }
  const nextChild = tail.length === 0
    ? { ...existing, enum: validValues }
    : constrainSchemaPath(existing, tail, validValues)
  if (nextChild === undefined) {
    if (Array.isArray(schema.required) && schema.required.includes(head)) return undefined
    const nextProperties = { ...properties }
    delete nextProperties[head!]
    return { ...schema, properties: nextProperties }
  }
  return { ...schema, properties: { ...properties, [head!]: nextChild } }
}

const scopedInputOf = (
  input: Record<string, unknown>,
  paths: readonly (readonly string[])[],
  resources: readonly string[],
): Record<string, unknown> | undefined => {
  let projected: Record<string, unknown> | undefined = input
  for (const path of paths) {
    if (projected === undefined) break
    projected = constrainSchemaPath(projected, path, resources)
  }
  return projected
}

const reachesInstallation = (grants: readonly GrantScope[], operation: string): boolean =>
  grants.some((grant) => grant.for === "session" && grant.operations.includes(operation) && grant.resources.includes(INSTALLATION_SESSIONS_RESOURCE))

const INSTALLATION_REACH_WORDS = " Your grant reaches every session on every machine of this installation, by id or callsign."

const isTargetResource = (resource: string): boolean =>
  resource !== AGENT_TOOL_RESOURCE && resource !== "@action" && resource !== INSTALLATION_SESSIONS_RESOURCE

const grantedMailResource = (grants: readonly GrantScope[], target: string): string => {
  const named = grants.some((grant) => grant.for === "session" && grant.operations.includes("sessions.send") && grant.resources.includes(target))
  return !named && reachesInstallation(grants, "sessions.send") ? INSTALLATION_SESSIONS_RESOURCE : target
}

const reviewedMailTargets = (grants: readonly GrantScope[]): string[] =>
  unique(grants.flatMap((grant) => grant.review === undefined ? [] : grant.resources)).filter(isTargetResource)

const blockedReviewedMailTargets = (grants: readonly GrantScope[]): string[] => {
  const reviewed = reviewedMailTargets(grants)
  return reviewed.filter((resource) => !grants.some((grant) =>
    grant.review !== undefined && grant.resources.includes(resource) && grant.operations.includes("sessions.send")))
}

const grantedResourcesFor = (grants: readonly GrantScope[], operation: string, principal: "session" | "user"): string[] =>
  unique(grants.filter((grant) => grant.for === principal && grant.operations.includes(operation))
    .flatMap((grant) => grant.resources))

type AgentMailDelivery = (assertLive: () => void, onCommitted?: () => void) => Promise<unknown>

export type AdmitRemoteAgentMail = (
  call: { readonly sessionId: string; readonly stationId: string; readonly id: string; readonly resolved: boolean; readonly input: unknown; readonly signal: AbortSignal | undefined },
  forward: () => Promise<unknown>,
) => Promise<unknown>

const admitAgentMail = (sessions: Pick<SessionHost, "prepareAgentMail" | "agentGrants" | "admitGrantedCall">) =>
  async (caller: { readonly sessionId: string; readonly stationId: string }, input: unknown, deliver: AgentMailDelivery, signal: AbortSignal | undefined): Promise<unknown> => {
    const resource = agentToolResource("sessions.send", isRecord(input) ? input : {})
    let admission = await sessions.prepareAgentMail(caller.sessionId, caller.stationId, signal)
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = admission
      const run = () => deliver(current.assertIdentityLive)
      const use = { sessionId: caller.sessionId, issuer: caller.stationId, operation: "sessions.send", resource, input, policy: null }
      const grants = await sessions.agentGrants(caller.sessionId, caller.stationId)
      const reviewed = reviewedReachOf(grants, resource)
      if (reviewed.kind === "covers") return sessions.admitGrantedCall({ ...use, for: reviewed.for }, run)
      if (reviewed.kind === "withholds") speakably(SEND_WITHHELD_BY_REVIEW)
      if (current.policy !== "base") return sessions.admitGrantedCall({ ...use, resource: grantedMailResource(grants, resource), for: "session" }, run)
      let committed = false
      try {
        return await deliver(current.assertBaseLive, () => { committed = true })
      } catch (error) {
        if (committed || !current.isSnapshotStale(error) || attempt === 3) throw error
        admission = await current.refresh()
      }
    }
    return speakably("The session mail snapshot kept changing before admission. Retry the send.")
  }

export const remoteAgentMailAdmission = (sessions: Pick<SessionHost, "prepareAgentMail" | "agentGrants" | "admitGrantedCall">): AdmitRemoteAgentMail => {
  const admit = admitAgentMail(sessions)
  return async (call, forward) => {
    if (!call.resolved && !isFullId(call.id) && reviewedMailTargets(await sessions.agentGrants(call.sessionId, call.stationId)).length > 0) {
      speakably(sendWithheldUnresolved(call.id))
    }
    return admit(call, call.input, async (assertLive, onCommitted) => {
      assertLive()
      onCommitted?.()
      return forward()
    }, call.signal)
  }
}

export type AdmitInstallationRead = (
  call: { readonly sessionId: string; readonly stationId: string; readonly operation: TendToolName; readonly input: Record<string, unknown>; readonly signal: AbortSignal | undefined },
  forward: () => Promise<unknown>,
  local: () => Promise<unknown>,
) => Promise<unknown>

export const installationReadAdmission = (sessions: Pick<SessionHost, "agentReach" | "admitGrantedCall">): AdmitInstallationRead =>
  async (call, forward, local) => {
    const { grants } = await sessions.agentReach(call.sessionId, call.stationId, call.signal)
    if (!reachesInstallation(grants, call.operation)) return local()
    return sessions.admitGrantedCall({ sessionId: call.sessionId, issuer: call.stationId, for: "session", operation: call.operation,
      resource: INSTALLATION_SESSIONS_RESOURCE, input: call.input, policy: null }, forward)
  }

export const agentActionProjection = (sessions: Pick<SessionHost, "agentGrants">) =>
  async (tools: readonly ActionTool[], execution: ProcedureExecutionContext): Promise<ActionTool[]> => {
    const caller = execution.caller
    if (caller?.kind !== "agent" || "forwarded" in caller) {
      throw new Error("Remote action discovery requires a local session identity.")
    }
    return projectAgentActionTools(tools, await sessions.agentGrants(caller.sessionId, caller.stationId))
  }

export const projectAgentActionTools = (tools: readonly ActionTool[], grants: readonly GrantScope[]): ActionTool[] =>
  tools.flatMap((tool): ActionTool[] => {
    const resources = grantedResourcesFor(grants, tool.name, tool.grantFor ?? "session")
    if (tool.grantResource === undefined) {
      return resources.includes("@action") ? [{ name: tool.name, description: tool.description, input: tool.input }] : []
    }
    const input = constrainSchemaPath(tool.input as unknown as Record<string, unknown>, [tool.grantResource], resources)
    if (input === undefined) return []
    const properties = isRecord(input.properties) ? input.properties : {}
    const resourceSchema = properties[tool.grantResource]
    if (!isRecord(resourceSchema) || !Array.isArray(resourceSchema.enum) || resourceSchema.enum.length === 0) return []
    return [{ name: tool.name, description: tool.description, input: input as ActionTool["input"] }]
  })

const appendSchemaDescription = (schema: Record<string, unknown>, sentence: string): Record<string, unknown> => {
  const current = typeof schema.description === "string" ? schema.description.trim() : ""
  return { ...schema, description: current.length === 0 ? sentence : `${current} ${sentence}` }
}

const regexLiteral = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const expectBase64 = (value: unknown, what: string): Uint8Array => {
  const text = expectString(value, what)
  const bytes = Buffer.from(text, "base64")
  const padding = /=*$/.exec(text)![0].length
  if (text.length % 4 !== 0 || padding > 2 || bytes.byteLength !== (text.length / 4) * 3 - padding) {
    refuseProcedure(`${what} must be base64`)
  }
  return bytes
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

const ACTIONS_NAMESPACE = "actions"

const captureHolderOf = (body: Record<string, unknown>, procedure: string): BoardHolder => {
  const holder = boardHolderIn({ session: body.session, station: body.station })
  if (holder === undefined) speakably(`${procedure} names the board's holder by exactly one of "session" or "station".`)
  return holder
}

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
    agent?: string | { readonly sessionId: string; readonly stationId: string; readonly callsign: string },
    start?: undefined,
    from?: undefined,
    signal?: AbortSignal,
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
          // Trusted as final: the sending daemon ran admitAgentAction with the grants only it holds.
          : "forwarded" in execution.caller
            ? {
                sessionId: execution.caller.sessionId,
                stationId: execution.caller.stationId,
                callsign: execution.caller.callsign,
              }
            : execution.caller.token,
        undefined,
        undefined,
        execution?.signal,
      ).catch(pendingLoadAsInfrastructure)
  }
}

export const pendingLoadAsInfrastructure = (error: unknown): never => {
  if (error instanceof StationLoadPendingError) throw new ProcedureInfrastructureFailure(error.message, { cause: new StationLoadPending(error.message) })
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

export type MachineGrantRevocation = {
  readonly owner: Pick<MachineGrantOwner, "revoke">
  readonly gateway: Pick<PhoneGateway, "status">
}

const machineGrantProcedures = (
  machineGrants: MachineGrantRevocation,
  requireDesktop: (execution: Parameters<Procedure>[1]) => void,
): Record<string, Procedure> => ({
  "devices.revoke": async (input, execution) => {
    requireDesktop(execution)
    const body = expectOnly(input, "devices.revoke", ["id"])
    await machineGrants.owner.revoke(expectString(body.id, "id"))
    return machineGrants.gateway.status()
  },
})

export const buildProcedures = (options: {
  sessions: SessionHost
  loadStation?: (input: StationLoadInput) => Promise<StationLoadReceipt>
  readStationSource?: (input: unknown) => Promise<StationSourceReceipt>
  readStationHistory?: (input: unknown) => Promise<StationHistoryReceipt>
  machineFiles?: Pick<MachineFileStore, "begin" | "append" | "complete" | "discard">
  givenFiles?: Pick<GivenFiles, "give" | "awaitChange" | "read">
  downloads?: Downloads
  sessionFiles: SessionFiles
  drawStation(stationId: string, view: unknown): Promise<void>
  actionTools(audience: ActionToolAudience): ActionTool[]
  agentToolInputs(sessionId: string): string | undefined
  stationActions?: () => StationActionListing[]
  startAction?(stationId: string, action: string, input: unknown, start: AgentOverride & { readonly program: string }): Promise<unknown>
  pressAction?(stationId: string, action: string, input: unknown, page: string): Promise<unknown>
  reloadStation(
    stationId: string,
    expectedFingerprint: string | undefined,
    retainedInvocationId?: string,
  ): Promise<StationReloadReceipt>
  releaseMachinePin(stationId: string): Promise<void>
  restartStation(stationId: string): Promise<void>
  sendStationHome(stationId: string): Promise<void>
  stations?: {
    readonly directory: string
    list(): Promise<readonly StationRow[]>
    customize(name: string): Promise<void>
    configure(name: string, values: Readonly<Record<string, unknown>>): Promise<void>
  }
  credentials?: {
    readonly machine: string
    list(): Promise<readonly CredentialRow[]>
    enter(input: { readonly name: string; readonly value: unknown }): Promise<void>
  }
  agents?: AgentSettings
  proxied?: ProxiedProcedures
  remoteHosting?: RemoteHostingController
  connections?: { rearm(reason: RearmRequest): void }
  updates?: { commit(lease: string): void }
  updateLine?: UpdateLine
  stationTypes?: { readonly directory: string; readonly tsconfig: string; readonly build: string }
  reports?: Reports
  logGroups?: { machine: string; groups: LogGroups }
  stationHealth?: { machine: string; read(): readonly StationHealth[] }
  openAsks?: { machine: string; read(): readonly OpenAskSession[] }
  memory?: MachineMemoryOwner
  gateway?: PhoneGateway
  machineGrants?: MachineGrantRevocation
  composer?: { note(model: AgentModel): Promise<void> }
  pageFilters?: Pick<PageFilters, "read" | "write">
  paletteHistory?: Pick<PaletteHistoryStore, "read" | "record">
  savedPrograms?: { readonly isolate: IsolateRunner; readonly clock: Clock; readonly report: Report }
  diagnostics?: {
    readonly logPath: string | undefined
    traces(): TraceCaptureView
  }
}): Record<string, Procedure> => {
  const user = options.sessions.userVerbs()
  const runSavedProgram = options.savedPrograms === undefined ? undefined : createCodeRun(options.savedPrograms)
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
      speakably(CREDENTIAL_CANNOT_REACH)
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
  const requireMemory = (): MachineMemoryOwner => {
    if (options.memory === undefined) speakably("This daemon does not read its machine's memory.")
    return options.memory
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
  const mailSenderOf = (execution: Parameters<Procedure>[1]): MailSender => {
    const caller = execution?.caller
    if (caller?.kind !== "agent") return { kind: "user" }
    return "forwarded" in caller
      ? { kind: "forwarded", sessionId: caller.sessionId, stationId: caller.stationId, callsign: caller.callsign }
      : { kind: "agent", sessionId: caller.sessionId }
  }
  const admitMail = admitAgentMail(options.sessions)
  const admitInstallationRead = installationReadAdmission(options.sessions)
  const sendMail = (input: unknown, execution: Parameters<Procedure>[1], assertLive?: () => void, onCommitted?: () => void) => {
    const body = input as Record<string, unknown>
    return options.sessions.mail.send(
      {
        id: body.id as string,
        body: body.body as string,
        ...(body.to === undefined ? {} : { to: body.to as "user" }),
        requestId: body.requestId as string,
        ...(body.expectedInputRevision === undefined ? {} : { expectedInputRevision: body.expectedInputRevision as number }),
        ...(body.advanceInputRevision === undefined ? {} : { advanceInputRevision: body.advanceInputRevision as true }),
        delivery: body.delivery as MessageDelivery,
        when: body.when as SendWhen,
        ...(body.tags === undefined ? {} : { tags: body.tags as string[] }),
      },
      mailSenderOf(execution),
      assertLive === undefined ? undefined : { assertLive, ...(onCommitted === undefined ? {} : { onCommitted }) },
    )
  }

  const verbs = {
    "grants.mint": async () => speakably("Session grants are minted only by trusted station code."),
    "grants.revoke": async () => speakably("Session grants are revoked only by trusted station code."),
    "permissions.judgeCommand": async () => speakably("A session's command is judged for it only by trusted station code."),
    "stations.load": async (input, execution) => {
      requireUser(execution)
      if (!options.loadStation) throw new Error("Station loading is unavailable on this daemon.")
      return await options.loadStation(input as StationLoadInput).catch(pendingLoadAsInfrastructure)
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
      const body = input as { id: string; then: ReviveThen; expectedInputRevision?: number; refresh?: boolean }
      await user.revive(body.id, {
        then: body.then,
        ...(body.expectedInputRevision === undefined ? {} : { expectedInputRevision: body.expectedInputRevision }),
        ...(body.refresh === undefined ? {} : { refresh: body.refresh }),
      })
    },
    "sessions.move": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.move(body.id as string, body.stationId as string)
    },
    "sessions.transplant": async (input, execution) => {
      await options.sessions.gardens.transplant(input as SessionTransplantInput, callerOf(execution))
    },
    "gardens.plant": async (input, execution) =>
      options.sessions.gardens.plant(input as GardenPlantInput, callerOf(execution)),
    "gardens.rename": async (input, execution) => {
      await options.sessions.gardens.rename(input as GardenRenameInput, callerOf(execution))
    },
    "gardens.remove": async (input, execution) => {
      await options.sessions.gardens.remove(input as GardenRemoveInput, callerOf(execution))
    },
    "gardens.roles.set": async (input, execution) => {
      await options.sessions.gardens.setRoles(input as GardenRolesSetInput, callerOf(execution))
    },
    "gardens.board.propose": async (input, execution) =>
      options.sessions.gardens.boards.propose(input as GardenBoardProposeInput, callerOf(execution)),
    "gardens.board.drop": async (input, execution) => {
      await options.sessions.gardens.boards.drop(input as GardenBoardDropInput, callerOf(execution))
    },
    "gardens.board.discard": async (input, execution) => {
      await options.sessions.gardens.boards.discard(input as GardenBoardInput, callerOf(execution))
    },
    "gardens.board.lock": async (input, execution) => {
      await options.sessions.gardens.boards.lock(input as GardenBoardInput, callerOf(execution))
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
    "sessions.reveal": async (input, execution) => {
      const { id, ...what } = input as Record<string, unknown>
      if (execution?.caller?.kind === "agent") {
        await options.sessions
          .agentVerbs(execution.caller.sessionId, localAgentToken(execution.caller))
          .reveal(what as SessionRevealInput)
        return
      }
      await user.reveal(id as string, what as SessionRevealInput)
    },
    "sessions.ask": async (input, execution) => {
      const { id, ...asked } = input as Record<string, unknown>
      if (execution?.caller?.kind !== "agent") speakably("Only an agent asks the person through sessions.ask.")
      return options.sessions
        .agentVerbs(execution.caller.sessionId, localAgentToken(execution.caller))
        .ask(asked)
    },
    "sessions.withdrawAsk": async (input, execution) => {
      const { ask, why, answeredElsewhere } = input as { ask: string; why: string; answeredElsewhere?: string }
      if (execution?.caller?.kind !== "agent") speakably("Only an agent closes a question through sessions.withdrawAsk; the person dismisses it on Questions.")
      await options.sessions
        .agentVerbs(execution.caller.sessionId, localAgentToken(execution.caller))
        .withdrawAsk({ ask, why, ...(answeredElsewhere === undefined ? {} : { answeredElsewhere }) })
    },
    "sessions.compact": async (input, execution) => {
      const { id, keep } = input as { id?: string; keep: string }
      if (execution?.caller?.kind !== "agent") speakably("Only an agent compacts itself, through sessions.compact on its own conversation.")
      if (id !== undefined && id !== execution.caller.sessionId) speakably("An agent compacts only its own conversation; call sessions.compact without an id.")
      await options.sessions.agentVerbs(execution.caller.sessionId, localAgentToken(execution.caller)).compact(keep)
    },
    "sessions.answerAsk": async (input, execution) => {
      requireUser(execution)
      const body = input as { id: string; ask: string; values: string[]; source: unknown }
      await user.answerAsk(body.id, { ask: body.ask, values: body.values, source: askAnswerSourceOf(body.source, (detail) => speakably(`${detail}.`)) })
    },
    "sessions.askOpen": async (input, execution) => {
      requireUser(execution)
      const body = input as { id: string; ask: string; field?: string }
      return user.askOpen(body.id, body.ask, body.field ?? null)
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
          expectedIdentityRevision: body.expectedIdentityRevision as number,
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
    "sessions.keepAlive": async (input, execution) => {
      requireUser(execution)
      const body = input as Record<string, unknown>
      await user.keepAlive(body.id as string, body.keepAlive as boolean)
    },
    "sessions.pin": async (input, execution) => {
      requireUser(execution)
      await user.pin(input as SessionPinInput)
    },
    "sessions.unpin": async (input, execution) => {
      requireUser(execution)
      await user.unpin((input as Record<string, unknown>).id as string)
    },
    "sessions.prompt": async (input, execution) => {
      requireUser(execution)
      return user.prompt(input as ConversationPromptInput)
    },
    "sessions.draft": async (input, execution) => {
      requireUser(execution)
      await user.draft(input as ConversationDraftInput)
    },
    "sessions.fork": async (input, execution) => {
      requireUser(execution)
      return user.fork(input as ConversationForkInput)
    },
    "sessions.restart": async (input, execution) => {
      requireUser(execution)
      await user.restart((input as Record<string, unknown>).id as string)
    },
    "sessions.abort": async (input, execution) => {
      requireUser(execution)
      await user.abort((input as Record<string, unknown>).id as string)
    },
    "sessions.withdraw": async (input, execution) => {
      requireUser(execution)
      return user.withdraw(input as ConversationWithdrawInput)
    },
    "sessions.recall": async (input, execution) => {
      requireUser(execution)
      return user.recall(input as ConversationRecallInput)
    },
    "sessions.steer": async (input, execution) => {
      requireUser(execution)
      await user.steer(input as ConversationSteerInput)
    },
    "sessions.respond": async (input, execution) => {
      requireUser(execution)
      await user.respond(input as ConversationRespondInput)
    },
    "sessions.configure": async (input, execution) => {
      requireUser(execution)
      await user.configure(input as ConversationConfigureInput)
    },
    "sessions.send": sendMail,
    "board.patch": async (input, execution) =>
      options.sessions.boards.patch(input, callerOf(execution)),
    "requests.open": async (input, execution) =>
      options.sessions.requests.open(input, requestCallerOf(execution)),
    "requests.progress": async (input, execution) => {
      await options.sessions.requests.progress(input, requestCallerOf(execution))
    },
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
    "board.comments.clearResolved": async (input, execution) => {
      await options.sessions.boardComments.clearResolved(input, callerOf(execution))
    },
    "board.comments.delete": async (input, execution) => {
      await options.sessions.boardComments.delete(input, callerOf(execution))
    },
    "permissions.allowOnce": async (input, execution) => {
      requireUser(execution)
      return user.allowOnce(input as PermissionAllowOnceInput)
    },
    "updates.install": async (input, execution) => {
      if (execution?.caller?.kind === "device") speakably("Updates are the desktop's alone.")
      if (options.updateLine === undefined) speakably(UPDATE_LINE_UNAVAILABLE)
      return options.updateLine.install(input as UpdateRequestInput)
    },
    "updates.switch": async (input, execution) => {
      if (execution?.caller?.kind === "device") speakably("Updates are the desktop's alone.")
      if (options.updateLine === undefined) speakably(UPDATE_LINE_UNAVAILABLE)
      return options.updateLine.switch(input as UpdateRequestInput)
    },
    "files.give": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind !== "agent" || "forwarded" in caller) speakably("A session gives the person a file with its own files.give call.")
      if (options.givenFiles === undefined) speakably("This daemon gives no files.")
      return options.givenFiles.give(caller.sessionId, input as GiveInput)
    },
    "reports.file": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind !== "agent" || "forwarded" in caller) speakably("A person reports from Report a problem; station code files through tend.reports.file.")
      if (options.reports === undefined) speakably(REPORTS_UNAVAILABLE)
      return options.reports.fileByAgent(caller.sessionId, input as ReportInput)
    },
    "code.save": async (input, execution) => options.sessions.code.save(input, callerOf(execution)),
    "code.remove": async (input, execution) => options.sessions.code.remove(input, callerOf(execution)),
    "code.run": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind !== "agent" || "forwarded" in caller) return speakably("Saved code belongs to a session: only that session's own call runs it.")
      if (runSavedProgram === undefined) return speakably("This daemon runs no saved programs.")
      const blocked = new AbortController()
      const hungUp = () => blocked.abort()
      execution?.signal?.addEventListener("abort", hungUp, { once: true })
      if (execution?.signal?.aborted === true) blocked.abort()
      let block: string | undefined
      try {
        const answer = await runSavedProgram(input as SavedCodeRunInput, {
          session: caller.sessionId,
          record: (name) => options.sessions.code.get({ name }, caller),
          noteRun: (note) => options.sessions.code.noteRun(note, caller),
          call: async (tool, toolInput, signal) => {
            const judged = await options.sessions.judgeTendTool(caller.sessionId, tool, toolInput)
            if (judged.stopsTurn) {
              block = judged.text
              blocked.abort()
            }
            if (judged.verdict !== "allowed") speakably(judged.text)
            return procedures[tool]!(toolInput, { caller, signal })
          },
        }, blocked.signal)
        if (block !== undefined) speakably(block)
        return answer
      } catch (error) {
        if (block !== undefined) speakably(block)
        throw error
      } finally {
        execution?.signal?.removeEventListener("abort", hungUp)
      }
    },
  } satisfies Record<TendVerbName, Procedure>

  const reads = {
    "grants.calls": async () => speakably("Grant calls are read only by trusted station code."),
    "sessions.identity": async () => speakably("A session's identity is read only by trusted station code; a person reads it on the board."),
    "permissions.checks": async (input, execution) => {
      requireUser(execution)
      return user.permissionChecks(input as PermissionChecksInput)
    },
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
      const caller = execution?.caller
      if (caller?.kind === "agent") return options.sessions.peers.transcript(input as ConversationTranscriptInput, caller.sessionId, "MCP", execution?.signal)
      return user.transcript(input as ConversationTranscriptInput, execution?.signal, caller?.kind === "device" ? "relay" : "app")
    }),
    "sessions.peers": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind !== "agent") speakably("A session asks for the peers of a ref it carries; station code asks through tend.sessions.peers.")
      return {
        ...options.sessions.peers.list((input as { ref: SessionPeerRef }).ref, caller.sessionId),
        you: { sessionId: caller.sessionId, callsign: options.sessions.callsignOf(caller.sessionId) ?? null },
      }
    },
    "sessions.mailAmong": async (input, execution) => {
      const caller = execution?.caller
      if (caller?.kind !== "agent") speakably("A session reads the mail among the sessions of a ref it carries; station code reads it through tend.sessions.mailAmong.")
      return options.sessions.peers.mailAmong(input as SessionMailAmongInput, caller.sessionId)
    },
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
    "sessions.landing": async (input, execution) => {
      requireUser(execution)
      return user.landing(input as SessionLandingInput)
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
    "stations.ladder": async (input, execution) => {
      const caller = execution?.caller
      const stationId = (input as { stationId: string }).stationId
      if (caller?.kind === "agent" && ("forwarded" in caller || caller.stationId !== stationId)) {
        speakably("A station reads only its own station's ladder.")
      }
      return user.ladder({ stationId })
    },
    "stations.history": async (input, execution) => {
      requireUser(execution)
      if (!options.readStationHistory) throw new Error("Station history is unavailable on this daemon.")
      return options.readStationHistory(input)
    },
    "stations.health": async (_input, execution) => {
      requireUser(execution)
      if (options.stationHealth === undefined) speakably("Station health is not read on this daemon.")
      return { hosts: [{ machine: options.stationHealth.machine, local: true, stations: options.stationHealth.read() }], unreachable: [] }
    },
    "requests.list": async (input, execution) =>
      options.sessions.requests.list(input, requestCallerOf(execution)),
    "stations.types": async () => {
      if (options.stationTypes === undefined) speakably("Only the daemon on the computer that runs the Tend app installs station types.")
      return options.stationTypes
    },
    "updates.status": async () => {
      if (options.updateLine === undefined) speakably(UPDATE_LINE_UNAVAILABLE)
      return options.updateLine.status()
    },
    "logs.groups": async () => {
      if (options.logGroups === undefined) speakably("The log is not read on this daemon.")
      return { hosts: [{ machine: options.logGroups.machine, local: true, groups: await options.logGroups.groups.read() }], unreachable: [] }
    },
    "memory.machines": async (_input, execution) => {
      requireUser(execution)
      const memory = requireMemory()
      return { hosts: [{ machine: memory.machine, local: true, memory: await memory.admission.facts() }], unreachable: [] }
    },
    "reports.list": async (input) => {
      if (options.reports === undefined) speakably(REPORTS_UNAVAILABLE)
      const machine = options.reports.machine
      const reports = await options.reports.list()
      const { since } = input as ReportListInput
      if (since === undefined) return { hosts: [{ machine, local: true, reports }], unreachable: [] }
      const after = since[machine] ?? 0
      if (!Number.isSafeInteger(after) || after < 0) speakably(`since.${machine} must be a nonnegative whole revision.`)
      const newest = Math.max(0, ...reports.map((report) => report.revision))
      return { hosts: [{ machine, local: true, reports: reports.filter((report) => report.revision > after), newest }], unreachable: [] }
    },
    "code.list": async (_input, execution) => options.sessions.code.list(callerOf(execution)),
    "code.get": async (input, execution) => options.sessions.code.get(input, callerOf(execution)),
    "gardens.board.read": async (input) => options.sessions.gardens.boards.read(input as GardenBoardInput),
  } satisfies Record<TendReadName, Procedure>

  const calls: Record<TendToolName, Procedure> = { ...verbs, ...reads }

  const identityWordsFor = (name: TendToolName, sessionId: string): string => {
    const callsign = options.sessions.callsignOf(sessionId)
    if (callsign === undefined) return ""
    if (name === "sessions.send") return ` You are session ${callsign} (${sessionId}): name that callsign when you ask to be mailed back.`
    return ` You are session ${callsign} (${sessionId}).`
  }

  const callerWordsFor = (name: TendToolName, sessionId: string): string => {
    const identity = identityWordsFor(name, sessionId)
    if (name !== "sessions.peers" && name !== "sessions.mailAmong") return identity
    const refs = options.sessions.peers.refsOf(sessionId)
    const carried = refs.length === 0
      ? " You carry no refs, so no session is your peer."
      : ` You carry ${unique(refs.map(({ kind, id }) => JSON.stringify({ kind, id }))).join(", ")}: ask with one of them.`
    return `${identity}${carried}`
  }

  const procedures = Object.create(null) as Record<string, Procedure>
  const proceduresNamespaced = (name: string): boolean =>
    [ACTIONS_NAMESPACE, ...Object.keys(procedures)].some((procedure) => procedure.split(".")[0]!.toLowerCase() === name.toLowerCase())
  for (const definition of TEND_TOOL_DEFINITIONS) {
    const implementation = calls[definition.name]
    procedures[definition.name] = async (input, execution) => {
      const caller = execution?.caller
      const forwarded = caller?.kind === "agent" && "forwarded" in caller
      if (forwarded && definition.name !== "sessions.send") speakably(CREDENTIAL_CANNOT_REACH)
      const decoded = withSessionIds(definition.name, decodeTendToolInput(
          definition.name,
          input,
          caller?.kind === "agent" && "agent" in definition
            ? definition.agent.omit
            : [],
      ), options.sessions.sessionIdOf)
      if (caller?.kind !== "agent") return implementation(decoded, execution)
      // A forwarded caller reaches this daemon only over its owner-only socket, where the peer
      // daemon that sent it already ran remoteAgentMailAdmission. That peer holds the sender's
      // grants, mail policy and reviewed targets; this daemon has none of them, so it trusts
      // the peer's admission as final and keeps only its own refusals for the target.
      if (forwarded) return sendMail(decoded, execution)
      if (!("agent" in definition)) speakably(CREDENTIAL_CANNOT_REACH)
      if (definition.name === "sessions.send") {
        return admitMail(caller, decoded, (assertLive, onCommitted) => sendMail(decoded, execution, assertLive, onCommitted), execution?.signal)
      }
      if (definition.name === "sessions.transcript") {
        return admitInstallationRead({ sessionId: caller.sessionId, stationId: caller.stationId, operation: definition.name, input: decoded, signal: execution?.signal },
          () => user.transcript(decoded as ConversationTranscriptInput, execution?.signal, "MCP"),
          () => implementation(decoded, execution))
      }
      const resource = agentToolResource(definition.name, decoded)
      if (isAgentBaseCall(definition.name, decoded, caller.sessionId)) {
        await options.sessions.ensureAgentCapabilities(caller.sessionId, caller.stationId)
        return implementation(decoded, execution)
      }
      return options.sessions.admitGrantedCall({ sessionId: caller.sessionId, issuer: caller.stationId,
        for: "session", operation: definition.name, resource, input: decoded, policy: null }, () => implementation(decoded, execution))
    }
    if (implementation.encoding === "objects") objectProcedure(procedures[definition.name]!)
  }
  procedures["permissions.judge"] = async (input, execution) => {
    const caller = execution?.caller
    if (caller?.kind !== "agent" || "forwarded" in caller) speakably("Only a Tend session asks the gate about its own calls.")
    const body = expectOnly(input, "permissions.judge", ["door", "tool", "input", "cwd"])
    const cwd = body.cwd === null || body.cwd === undefined ? null : expectString(body.cwd, "cwd")
    return options.sessions.judgeProgramCall(caller.sessionId, { door: expectString(body.door, "door"), tool: expectString(body.tool, "tool"), input: body.input ?? {}, cwd }, execution?.signal ?? null)
  }
  const requireMachineFiles = (execution: Parameters<Procedure>[1]): NonNullable<typeof options.machineFiles> => {
    requireUser(execution)
    if (options.machineFiles === undefined) {
      speakably("Machine file uploads are unavailable on this daemon.")
    }
    return options.machineFiles
  }
  procedures["machines.upload.begin"] = async (input, execution) => {
    const files = requireMachineFiles(execution)
    const body = expectOnly(input, "machines.upload.begin", ["machine", "name", "mimeType", "sizeBytes", "note"])
    const upload = await files.begin({
      machine: expectString(body.machine, "machines.upload.begin machine"),
      name: expectString(body.name, "machines.upload.begin name"),
      mimeType: expectString(body.mimeType, "machines.upload.begin mimeType"),
      sizeBytes: expectSafeInteger(body.sizeBytes, "machines.upload.begin sizeBytes"),
      note: body.note === undefined || body.note === null ? null : expectString(body.note, "machines.upload.begin note"),
    })
    return { upload }
  }
  procedures["machines.upload.append"] = async (input, execution) => {
    const files = requireMachineFiles(execution)
    const body = expectOnly(input, "machines.upload.append", ["machine", "upload", "offset", "data"])
    await files.append({
      machine: expectString(body.machine, "machines.upload.append machine"),
      upload: expectString(body.upload, "machines.upload.append upload"),
      offset: expectSafeInteger(body.offset, "machines.upload.append offset"),
      bytes: expectBase64(body.data, "machines.upload.append data"),
    })
  }
  procedures["machines.upload.complete"] = async (input, execution) => {
    const files = requireMachineFiles(execution)
    const body = expectOnly(input, "machines.upload.complete", ["machine", "upload"])
    return files.complete({
      machine: expectString(body.machine, "machines.upload.complete machine"),
      upload: expectString(body.upload, "machines.upload.complete upload"),
    })
  }
  procedures["sessions.files.list"] = async (input, execution) => {
    requireUser(execution)
    const body = expectOnly(input, "sessions.files.list", ["id", "path"])
    return options.sessionFiles.list(expectString(body.id, "id"), expectString(body.path, "path"))
  }
  procedures["sessions.files.read"] = async (input, execution) => {
    requireUser(execution)
    const body = expectOnly(input, "sessions.files.read", ["id", "path", "known"])
    const known = body.known === null ? null : decodeSessionFileStamp(body.known, "sessions.files.read known", refuseProcedure)
    return options.sessionFiles.read(expectString(body.id, "id"), expectString(body.path, "path"), known)
  }
  if (options.givenFiles !== undefined) {
    for (const [name, read] of Object.entries(givenFileProcedures(options.givenFiles))) {
      procedures[name] = async (input, execution) => {
        requireUser(execution)
        return read(input, execution?.signal)
      }
    }
  }
  const requireDownloads = (): Downloads => {
    if (options.downloads === undefined) speakably("Downloads live on the computer running the Tend app.")
    return options.downloads
  }
  procedures[DOWNLOADS_LIST_PROCEDURE] = async (input, execution) => {
    requireUser(execution)
    expectOnly(input, DOWNLOADS_LIST_PROCEDURE, [])
    return { downloads: requireDownloads().list() }
  }
  procedures[DOWNLOADS_RETRY_PROCEDURE] = async (input, execution) => {
    requireDesktop(execution, "Downloads")
    const body = expectOnly(input, DOWNLOADS_RETRY_PROCEDURE, ["id"])
    return requireDownloads().retry(expectString(body.id, "id"))
  }
  procedures[DOWNLOADS_AGAIN_PROCEDURE] = async (input, execution) => {
    requireDesktop(execution, "Downloads")
    const body = expectOnly(input, DOWNLOADS_AGAIN_PROCEDURE, ["id"])
    return requireDownloads().again(expectString(body.id, "id"))
  }
  procedures["machines.discard"] = async (input, execution) => {
    await requireMachineFiles(execution).discard(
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
    if (!isRearmRequest(reason)) {
      speakably(`connections.rearm takes reason: ${spokenList(REARM_REQUESTS, "or")}.`)
    }
    options.connections?.rearm(reason)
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
  procedures["updates.report"] = async (input, execution) => {
    requireDesktop(execution, "Updates")
    const body = expectOnly(input, "updates.report", ["line"])
    const line = expectString(body.line, "updates.report line")
    if (options.updateLine === undefined) speakably(UPDATE_LINE_UNAVAILABLE)
    options.updateLine.report(line)
  }
  procedures.tools = async (input, execution) => {
    const body = expectOnly(input, "tools", ["peek"])
    if (body.peek !== undefined && body.peek !== true) speakably("tools takes only peek: true, for a read its program is not shown.")
    const isShown = body.peek !== true
    const caller = execution?.caller
    if (caller?.kind === "agent") {
      if ("forwarded" in caller) speakably(CREDENTIAL_CANNOT_REACH)
      const inputs = options.agentToolInputs(caller.sessionId)
      const key = inputs === undefined ? undefined : `${caller.stationId}\n${inputs}\n${options.proxied?.listingKey() ?? ""}`
      const held = agentCatalogues.get(caller.sessionId)
      const catalogue = key !== undefined && held?.key === key ? held : await (async () => {
        countLoad("catalogue builds")
        const built = { key, ...await agentCatalogueOf(caller, execution?.signal) }
        if (key === undefined || !reachesDeclared(built)) agentCatalogues.delete(caller.sessionId)
        else agentCatalogues.set(caller.sessionId, built)
        return built
      })()
      if (isShown) {
        options.sessions.noteToolsListed(caller.sessionId)
        options.sessions.noteActionsListed(caller.sessionId, catalogue.holder, catalogue.declared, catalogue.discovered)
      }
      return catalogue.answer
    }
    return {
      tools: [...userTools, ...options.actionTools({ kind: "user" }).map(({ grantFor: _grantFor, grantResource: _grantResource, ...tool }) => tool)],
    }
  }
  const agentCatalogues = new Map<string, AgentCatalogue & { readonly key: string | undefined }>()
  const reachesDeclared = (catalogue: AgentCatalogue): boolean =>
    catalogue.declared.length === 0 || catalogue.discovered.some((name) => catalogue.declared.includes(name))
  const agentCatalogueOf = async (caller: Extract<ProcedureCaller, { kind: "agent" }>, signal: AbortSignal | undefined): Promise<AgentCatalogue> => {
    const { stationId: holder, policy: mailPolicy, grants } = await options.sessions.agentReach(caller.sessionId, caller.stationId, signal)
    const mailOpen = mailPolicy === "base" || reachesInstallation(grants, "sessions.send")
    const discoveredAgentTools = agentTools.flatMap((tool) => {
      const name = tool.name as TendToolName
      const definition = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === name)!
      const resources = name === "sessions.send" && !mailOpen
        ? unique(grants.filter(grant => grant.operations.includes(name) && (grant.for === "session" || grant.review !== undefined))
          .flatMap(grant => grant.resources)).filter(resource => !blockedReviewedMailTargets(grants).includes(resource))
        : grantedResourcesFor(grants, name, "session")
      const targetResources = resources.filter(isTargetResource)
      const hasToolResource = resources.includes(AGENT_TOOL_RESOURCE)
      const paths = agentToolResourcePaths(name)
      const base = AGENT_BASE_TOOLS.includes(name) && (name !== "sessions.send" || mailOpen)
      const baseDefault = name === "sessions.draw" || name === "sessions.reveal" || name === "sessions.archive" || name === "sessions.messages" || name === "sessions.await"
      const ownPaths = agentToolOwnTargetPaths(name)
      const ownValues = name === "stations.models" || name === "stations.ladder" ? [caller.stationId]
        : name === "sessions.messages" || name === "sessions.await" ? [caller.sessionId]
        : []
      const scopedPaths = paths.map((path) => {
        const ownTarget = ownPaths.some((ownPath) => ownPath.length === path.length && ownPath.every((part, index) => part === path[index]))
        const values = name === "sessions.messages" ? ownValues
          : ownTarget ? unique([...targetResources, ...ownValues])
          : name === "requests.list" && path[0] === "stationId"
            ? (targetResources.includes(caller.stationId) ? [caller.stationId] : [])
            : targetResources
        return { path, values }
      })
      const defaultable = paths.some((path) => !schemaPathHasRequiredRoot(definition.input as unknown as Record<string, unknown>, path))
      const isUsable = base || (paths.length === 0
        ? hasToolResource
        : scopedPaths.some(({ values }) => values.length > 0) || (hasToolResource && defaultable))
      if (!isUsable) return []

      let projectedInput = tool.input as unknown as Record<string, unknown>
      if (paths.length > 0 && name !== "sessions.transcript" && (name !== "sessions.send" || !mailOpen)) {
        for (const { path, values } of scopedPaths) {
          const scoped = scopedInputOf(projectedInput, [path], values)
          if (scoped === undefined) return []
          projectedInput = scoped
        }
      }
      const ownOnlyPaths = ownPaths.filter((ownPath) => !paths.some((path) => path.length === ownPath.length && path.every((part, index) => part === ownPath[index])))
      if (ownOnlyPaths.length > 0) {
        const scoped = scopedInputOf(projectedInput, ownOnlyPaths, ownValues)
        if (scoped === undefined) return []
        projectedInput = scoped
      }
      const defaultAllowed = hasToolResource || baseDefault
      const usablePaths = scopedPaths.filter(({ path }) => {
        const projected = schemaAtPath(projectedInput, path)
        return projected !== undefined && Array.isArray(projected.enum) && projected.enum.length > 0
      })
      if (!base && !defaultAllowed && paths.length > 0 && usablePaths.length === 0) return []
      if (!defaultAllowed && usablePaths.length === 1 && !schemaPathHasRequiredRoot(projectedInput, usablePaths[0]!.path)) {
        const targetField = usablePaths[0]!.path[0]!
        const required = Array.isArray(projectedInput.required) ? projectedInput.required.filter((value): value is string => typeof value === "string") : []
        projectedInput = { ...projectedInput, required: unique([...required, targetField]) }
      } else if (!defaultAllowed && usablePaths.length > 1) {
        const fields = unique(usablePaths.map(({ path }) => path[0]!))
        projectedInput = appendSchemaDescription(
          projectedInput,
          `Supply at least one of ${fields.map((field) => `\`${field}\``).join(" or ")} to select the granted resource scope.`,
        )
      }
      if (name.startsWith("board.") && paths.length > 1) {
        const ownerFields = paths.map((path) => path[0]!).filter((field) => isRecord(projectedInput.properties) && Object.hasOwn(projectedInput.properties, field))
        if (ownerFields.length > 1) {
          projectedInput = appendSchemaDescription(
            projectedInput,
            defaultAllowed
              ? "When naming an owner, provide only one of session or station; omit both to use the default scope."
              : "Provide one of session or station as the owner; do not provide both.",
          )
        }
      }
      let description: string = tool.description
      if (name === "sessions.send" && !mailOpen) {
        const properties = isRecord(projectedInput.properties) ? projectedInput.properties : {}
        const id = isRecord(properties.id) ? properties.id : {}
        const ids = Array.isArray(id.enum) ? id.enum.filter((value): value is string => typeof value === "string") : []
        const named = ids.flatMap((sessionId) => {
          const callsign = options.sessions.callsignOf(sessionId)
          return callsign === undefined ? [] : [{ sessionId, callsign }]
        })
        projectedInput = {
          ...projectedInput,
          properties: { ...properties, id: { ...id, enum: unique([...ids, ...named.map(({ callsign }) => callsign)]) } },
        }
        description = description.replace(
          "any session on this daemon, named by its id or its callsign.",
          `a session named by its id or its callsign. You may mail only: ${named.map(({ sessionId, callsign }) => `${callsign} (${sessionId})`).join(", ")}; others through the station that holds them.`,
        )
      }
      if (name === "sessions.send") {
        const blocked = blockedReviewedMailTargets(grants)
        if (blocked.length > 0) {
          const properties = isRecord(projectedInput.properties) ? projectedInput.properties : {}
          const id = isRecord(properties.id) ? properties.id : {}
          const previousPattern = typeof id.pattern === "string" ? `(?=[\\s\\S]*(?:${id.pattern}))` : ""
          const pattern = `^(?!(?:${blocked.map(regexLiteral).join("|")})$)${previousPattern}[\\s\\S]*$`
          projectedInput = {
            ...projectedInput,
            properties: { ...properties, id: { ...id, pattern } },
          }
        }
      }
      const reach = (name === "sessions.send" || name === "sessions.transcript") && reachesInstallation(grants, name) ? INSTALLATION_REACH_WORDS : ""
      return [{ ...tool, description: `${description}${reach}${callerWordsFor(name, caller.sessionId)}`, input: projectedInput }]
    })
    const declaredActions = options.actionTools({ kind: "agent", stationId: holder })
    const discoveredActions = projectAgentActionTools(declaredActions, grants)
    const proxiedTools = await options.proxied?.catalogue(grants) ?? []
    return {
      holder,
      declared: declaredActions.map(({ name }) => name),
      discovered: discoveredActions.map(({ name }) => name),
      answer: Object.freeze({ tools: Object.freeze([...discoveredAgentTools, ...discoveredActions, ...proxiedTools]) }),
    }
  }
  Object.assign(procedures, {
    [OPEN_ASKS_PROCEDURE]: async (_input: unknown, execution?: ProcedureExecutionContext) => {
      requireUser(execution)
      if (options.openAsks === undefined) speakably("Open questions are not read on this daemon.")
      return { hosts: [{ machine: options.openAsks.machine, local: true, sessions: options.openAsks.read() }], unreachable: [] }
    },
    "sessions.archived": async (input) => {
      const body = expectRecord(input, "sessions.archived")
      for (const key of Object.keys(body)) {
        if (key !== "revision") speakably(`sessions.archived does not know the key "${key}".`)
      }
      if (body.revision !== undefined && typeof body.revision !== "string") {
        speakably("sessions.archived revision must be the revision an earlier answer gave.")
      }
      return user.archived(body.revision)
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
        Object.hasOwn(body, "expectedFingerprint") ? expectString(body.expectedFingerprint, "expectedFingerprint") : undefined,
        execution?.retainedInvocationId,
      )
    },
    ...(options.gateway === undefined
      ? {}
      : gatewayProcedures(options.gateway, requireDesktop)),
    ...(options.machineGrants === undefined
      ? {}
      : machineGrantProcedures(options.machineGrants, requireDesktop)),
    "boards.present": async (input, execution) =>
      options.sessions.presence.present(input, callerOf(execution)),
    "boards.absent": async (input, execution) => {
      await options.sessions.presence.absent(input, callerOf(execution))
    },
    "boards.capture.listen": async (input, execution) => {
      requireDesktop(execution, "Capturing a board's pages")
      const body = expectOnly(input, "boards.capture.listen", ["session", "station", "board"])
      return { ask: await options.sessions.captures.listen(captureHolderOf(body, "boards.capture.listen"), expectString(body.board, "board"), execution?.signal) }
    },
    "boards.capture.answer": async (input, execution) => {
      requireDesktop(execution, "Capturing a board's pages")
      const body = expectOnly(input, "boards.capture.answer", ["session", "station", "ask", "pages"])
      options.sessions.captures.answer(captureHolderOf(body, "boards.capture.answer"), expectString(body.ask, "ask"), decodePageShots(body.pages))
      return {}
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
    "filters.read": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "filters.read", ["page"])
      const page = decodePageName(body.page, speakably)
      if (options.pageFilters === undefined) speakably('The procedure "filters.read" does not exist.')
      return { stored: options.pageFilters.read(page) }
    },
    "filters.write": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "filters.write", ["page", "stored"])
      const page = decodePageName(body.page, speakably)
      const stored = decodeStoredFilter(body.stored, "stored", refuseProcedure)
      if (options.pageFilters === undefined) speakably('The procedure "filters.write" does not exist.')
      await options.pageFilters.write(page, stored)
      return {}
    },
    "palette.history": async (input, execution) => {
      requireUser(execution)
      expectOnly(input, "palette.history", [])
      if (options.paletteHistory === undefined) speakably('The procedure "palette.history" does not exist.')
      return { history: options.paletteHistory.read() }
    },
    "palette.record": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "palette.record", ["row", "query"])
      const row = decodePaletteRow(body.row, speakably)
      const query = decodePaletteQuery(body.query, speakably)
      if (options.paletteHistory === undefined) speakably('The procedure "palette.record" does not exist.')
      await options.paletteHistory.record(row, query)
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
      const body = expectOnly(input, "stations.start", ["stationId", "action", "input", "program", "model", "effort", "account"])
      const stationId = expectString(body.stationId, "stationId")
      const action = expectString(body.action, "action")
      const start = decodeAgentOverride({ program: body.program, ...(Object.hasOwn(body, "model") ? { model: body.model } : {}), ...(Object.hasOwn(body, "effort") ? { effort: body.effort } : {}), ...(Object.hasOwn(body, "account") ? { account: body.account } : {}) }, "stations.start", refuseProcedure)
      const program = expectString(start.program, "program")
      if (options.startAction === undefined) throw new Error("Station actions are unavailable on this daemon.")
      return options.startAction(stationId, action, body.input ?? {}, { ...start, program }).catch(pendingLoadAsInfrastructure)
    },
    "stations.press": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "stations.press", ["stationId", "action", "input", "page"])
      const stationId = expectString(body.stationId, "stationId")
      const action = expectString(body.action, "action")
      const page = expectString(body.page, "page")
      if (options.pressAction === undefined) throw new Error("Station actions are unavailable on this daemon.")
      return options.pressAction(stationId, action, body.input ?? {}, page).catch(pendingLoadAsInfrastructure)
    },
    "host.release": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.release", ["stationId"])
      await options.releaseMachinePin(expectString(body.stationId, "stationId"))
    },
    "host.restart": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.restart", ["stationId"])
      await options.restartStation(expectString(body.stationId, "stationId"))
    },
    "permissions.switch": async (input, execution) => {
      requireDesktop(execution, "The switch for a machine's checks")
      const body = expectOnly(input, "permissions.switch", ["stationId", "checks"])
      const checks = body.checks
      if (checks !== "on" && checks !== "off") speakably("permissions.switch takes checks: \"on\" or \"off\".")
      return user.switchChecks({ stationId: expectString(body.stationId, "stationId"), checks })
    },
    "host.sendHome": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "host.sendHome", ["stationId"])
      await options.sendStationHome(expectString(body.stationId, "stationId"))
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
      const body = expectOnly(input, "agents.configure", ["machine", "default", "ladders", "handoff", "release", "permissions", "proxied", "mcpServers"])
      const machine = expectString(body.machine, "agents.configure machine")
      if (Object.keys(body).length === 1) {
        speakably("agents.configure takes a default, ladders, a handoff, a release, permissions, MCP servers or proxied servers.")
      }
      const proxied = body.proxied === undefined ? undefined : decodeProxiedServersEdit(body.proxied, "proxied", refuseProcedure)
      for (const name of Object.keys(proxied ?? {})) {
        if (proceduresNamespaced(name)) speakably(`The proxied MCP server cannot be named "${name}": Tend's own tools use that name.`)
      }
      const agents = requireAgents()
      if (machine !== agents.machine) speakably(`This daemon keeps the agent policy of ${agents.machine}, not ${machine}.`)
      await agents.configure({
        ...(body.default === undefined ? {} : { default: nullOr(body.default, (choice) => decodeAgentChoice(choice, "default", refuseProcedure)) }),
        ...(body.ladders === undefined ? {} : { ladders: Object.fromEntries(Object.entries(expectRecord(body.ladders, "ladders")).map(([name, ladder]) =>
          [name, nullOr(ladder, (written) => decodeAgentLadder(written, `ladders.${name}`, refuseProcedure))])) }),
        ...(body.handoff === undefined ? {} : { handoff: nullOr(body.handoff, (handoff) => expectString(handoff, "handoff")) }),
        ...(body.release === undefined ? {} : { release: nullOr(body.release, (release) => decodeAgentRelease(release, "release", refuseProcedure)) }),
        ...(body.permissions === undefined ? {} : { permissions: nullOr(body.permissions, (permissions) => decodeAgentPermissions(permissions, "permissions", refuseProcedure)) }),
        ...(proxied === undefined ? {} : { proxied }),
        ...(body.mcpServers === undefined ? {} : { mcpServers: nullOr(body.mcpServers, (servers) => decodeAgentMcpServers(servers, "mcpServers", refuseProcedure)) }),
      })
      for (const [name, server] of Object.entries(proxied ?? {})) {
        if (server === null) await options.proxied?.forget(name)
      }
      return { hosts: [{ machine: agents.machine, local: true }], unreachable: [] }
    },
    "memory.configure": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "memory.configure", ["machine", "floorBytes", "cpuLimitPercent"])
      const machine = expectString(body.machine, "memory.configure machine")
      const memory = requireMemory()
      if (machine !== memory.machine) speakably(`This daemon keeps the memory floor of ${memory.machine}, not ${machine}.`)
      const { floorBytes, cpuLimitPercent } = body
      if (floorBytes === undefined && cpuLimitPercent === undefined) {
        speakably("memory.configure takes floorBytes, cpuLimitPercent, or both.")
      }
      if (floorBytes !== undefined && floorBytes !== null && (typeof floorBytes !== "number" || !Number.isSafeInteger(floorBytes) || floorBytes < 0)) {
        speakably("memory.configure takes floorBytes: a whole number of bytes, or null for a quarter of the machine.")
      }
      if (cpuLimitPercent !== undefined && cpuLimitPercent !== null && (typeof cpuLimitPercent !== "number" || !isCpuLimit(cpuLimitPercent))) {
        speakably(`memory.configure takes cpuLimitPercent: a whole percentage from 1 to 100, or null for ${String(DEFAULT_CPU_LIMIT_PERCENT)}%.`)
      }
      await memory.configure({
        ...(floorBytes === undefined ? {} : { floorBytes: floorBytes as number | null }),
        ...(cpuLimitPercent === undefined ? {} : { cpuLimitPercent: cpuLimitPercent as number | null }),
      })
      return { hosts: [{ machine: memory.machine, local: true }], unreachable: [] }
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
    "accounts.schedule": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.schedule", ["machine", "program", "name", "availability"])
      const accounts = accountsOn(body)
      const availability = Array.isArray(body.availability) ? body.availability as readonly CredentialAvailability[] : speakably("availability must be a list of declared resets.")
      return accounts.schedule(expectString(body.program, "program"), expectString(body.name, "name"), availability)
    },
    "accounts.probe": async (input, execution) => {
      requireUser(execution)
      const body = expectOnly(input, "accounts.probe", ["machine", "program", "name"])
      const accounts = accountsOn(body)
      return accounts.probe(expectString(body.program, "program"), expectString(body.name, "name"))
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
    "host.sync": async (input, execution) => {
      requireDesktop(execution, "Remote station deployment")
      if (isRecord(input) && Object.hasOwn(input, "carry")) {
        const body = expectOnly(input, "host.sync", ["machineId", "stationId", "carry"])
        if (options.remoteHosting === undefined) speakably('The procedure "host.sync" does not exist.')
        return options.remoteHosting.syncCarry(body as HostCarrySyncInput)
      }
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
      if (isRecord(input) && Object.hasOwn(input, "carry")) {
        const body = expectOnly(input, "host.activate", ["machineId", "stationId", "carry"])
        if (options.remoteHosting === undefined) speakably('The procedure "host.activate" does not exist.')
        return options.remoteHosting.activateCarry(body as HostCarryActivateInput)
      }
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
  Object.assign(procedures, options.proxied?.procedures ?? {})
  return procedures
}
