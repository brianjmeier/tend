import { adoptionRefusal, HOME_GARDEN_ID, HOME_MACHINE, parentInTree, parentScopeRefusal, roleRefusal } from "../../../../packages/protocol/src/garden-tree"
import { decodeReportListing } from "../../../../packages/protocol/src/reports-wire"
import { decodeDeleteArchivedReceipt, unreachableReceipt, type DeleteArchivedReceipt } from "../../../../packages/protocol/src/archive-delete-wire"
import { decodeLogGroupListing } from "../../../../packages/protocol/src/log-groups-wire"
import { decodeStationHealthListing } from "../../../../packages/protocol/src/station-health-wire"
import { decodeMemoryListing } from "../../../../packages/protocol/src/memory-wire"
import { decodeOpenAsksListing, OPEN_ASKS_PROCEDURE } from "../../../../packages/protocol/src/open-asks-wire"


import { forwardedPresence } from "../sessions/board-presence"
import { callerOf } from "../transport/caller"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import {
  ProcedureInfrastructureFailure,
  type Procedure,
  type ProcedureCaller,
  type ProcedureExecutionContext,
} from "../transport/daemon-server"
import {
  duplicateStationMessage,
  duplicateSessionMessage,
} from "../runtime/product-copy"
import { CONVERSATION_COMPACTION_TIMEOUT_MS, CONVERSATION_PROBE_TIMEOUT_MS, CONVERSATION_PROMPT_TIMEOUT_MS } from "../conversations/timeouts"
import { SESSION_LIFECYCLE_HOOK_TIMEOUT_MS } from "../sessions/session-host"
import { PAGE_CAPTURE_ANSWER_MS, PAGE_CAPTURE_LISTEN_MS } from "../boards/page-captures"
import {
  isMachineUnavailable,
  MachineUnavailable,
} from "./machine-failures"
import { MACHINE_UPLOAD_CHUNK_BYTES, uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import { machineUpdatingRefusal } from "../../../../packages/protocol/src/connection-state"
import type { MachineUpdate } from "./remote-station-types"
import {
  MAIL_DEFAULT_TIMEOUT_MS,
  MAIL_MAX_TIMEOUT_MS,
} from "../sessions/session-mail"
import { INSTALLATION_DESKTOP_ONLY, INSTALLATION_PROCEDURE_TARGETS, INSTALLATION_READS_WHILE_UPDATING, createInstallationArchiveCache, installationSessionOwner, mergeInstallationHostListings, mergeInstallationDeleteArchivedAnswers, type InstallationArchiveOwner, type InstallationView } from "../../../../packages/protocol/src/installation-view"
import type { ActionTool, AdmitRemoteAgentAction } from "../stations/station-hosting"
import type { AdmitInstallationRead, AdmitRemoteAgentMail } from "../transport/procedures"
import { isForwardedAgentProcedure } from "../transport/daemon-forwarded-agent"
import { ambiguousReferenceWords, resolveSessionReference } from "../state/session-reference"
import { reporterOf, reportOnChange, type Report, type StateReport } from "../runtime/report"
import { decodeStationActions, remoteAgentActionTools, STATION_ACTIONS_PROCEDURE } from "./remote-action-listings"
import { agentToolSourcesOf } from "../sessions/agent-tool-inputs"
import { countLoad } from "../runtime/main-thread-watch"
import type { AttachCommand } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import type { Clock } from "../../../../packages/protocol/src/clock"
import { decodeCredentialListing } from "../../../../packages/protocol/src/credentials-wire"
import {
  decodeAgentAccountListing,
  decodeAgentPolicyListing,
  type MachineUnreachable,
} from "../../../../packages/protocol/src/agents-wire"

export class MachineUpdating extends MachineUnavailable {
  readonly update: MachineUpdate
  constructor(props: { readonly machineId: string; readonly update: MachineUpdate }) {
    super({ machineId: props.machineId })
    this.update = props.update
  }
  override get message(): string {
    return machineUpdatingRefusal(this.update.label, this.update.to)
  }
}

export type RemoteRoutingPort = {
  activate(
    stationId: string,
    expectedFingerprint: string | null,
    invocationId?: string,
  ): Promise<{ fingerprint: string; revision: number }>
  clientForStation(stationId: string): DaemonChannelClient | undefined
  clientForMachine(machineId: string): DaemonChannelClient | undefined
  updatingTo(machineId: string): MachineUpdate | null
  unreachableCause(machineId: string): string | undefined
  terminalForStation(stationId: string): string | undefined
  machineIds(): string[]
  wrapAttach(machineId: string, command: AttachCommand): AttachCommand
}

type MachineProcedureInvocation = {
  readonly name: string
  readonly local: Procedure
  readonly input: unknown
  readonly execution?: ProcedureExecutionContext
  readonly deadlineMs?: number
}

type MachineProcedureStrategy = {
  invoke(invocation: MachineProcedureInvocation): Promise<unknown>
}

const localMachineProcedureStrategy = (): MachineProcedureStrategy => ({
  invoke: ({ local, input, execution }) => local(input, execution),
})

const remoteMachineProcedureStrategy = (options: {
  readonly invoke: (
    invocation: Omit<MachineProcedureInvocation, "local">,
  ) => Promise<unknown>
}): MachineProcedureStrategy => ({
  invoke: ({ name, input, execution, deadlineMs }) =>
    options.invoke({
      name,
      input,
      ...(execution === undefined ? {} : { execution }),
      ...(deadlineMs === undefined ? {} : { deadlineMs }),
    }),
})

const invocationIdOf = (
  execution?: ProcedureExecutionContext,
): string | undefined =>
  execution?.invocationId ?? execution?.retainedInvocationId

const remoteInput = (
  input: unknown,
  execution?: ProcedureExecutionContext,
): Record<string, unknown> => {
  const body = isRecord(input) ? input : Object.create(null)
  const invocationId = invocationIdOf(execution)
  return invocationId === undefined
    ? { ...body }
    : { ...body, invocationId }
}

const stationIdOf = (input: unknown): string | undefined =>
  isRecord(input) && typeof input.stationId === "string"
    ? input.stationId
    : undefined

const sessionIdOf = (input: unknown): string | undefined =>
  isRecord(input) && typeof input.id === "string" ? input.id : undefined

const awaitedSessionIdOf = (input: unknown): string | undefined =>
  isRecord(input) ? sessionIdOf(input.session) : undefined

const AWAIT_FORWARD_MARGIN_MS = 10_000

const LIFECYCLE_VERBS = new Set([
  "sessions.archive",
  "sessions.restore",
  "sessions.delete",
])
const LIFECYCLE_FORWARD_DEADLINE_MS =
  SESSION_LIFECYCLE_HOOK_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const ACTION_FORWARD_DEADLINE_MS =
  CONVERSATION_PROBE_TIMEOUT_MS + CONVERSATION_PROMPT_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const COMPACTION_FORWARD_DEADLINE_MS =
  CONVERSATION_COMPACTION_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const PROMPT_FORWARD_DEADLINE_MS =
  CONVERSATION_PROMPT_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const CONVERSATION_START_FORWARD_DEADLINE_MS =
  CONVERSATION_PROBE_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const PROGRAM_SWITCH_FORWARD_DEADLINE_MS =
  CONVERSATION_PROBE_TIMEOUT_MS + CONVERSATION_COMPACTION_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const STOP_FORWARD_DEADLINE_MS = 5_000 + AWAIT_FORWARD_MARGIN_MS
const CONVERSATION_START_VERBS = new Set(["sessions.spawn", "sessions.revive"])
const forwardDeadlineOf = (name: string, input: unknown): number | undefined => {
  if (LIFECYCLE_VERBS.has(name)) return LIFECYCLE_FORWARD_DEADLINE_MS
  if (CONVERSATION_START_VERBS.has(name)) return CONVERSATION_START_FORWARD_DEADLINE_MS
  if (name === "sessions.prompt") return PROMPT_FORWARD_DEADLINE_MS
  if (name === "sessions.recall") return STOP_FORWARD_DEADLINE_MS
  if (name === "machines.upload.append") return uploadDeadlineMs(MACHINE_UPLOAD_CHUNK_BYTES)
  if (name === "sessions.configure" && isRecord(input) && input.compact === true) return COMPACTION_FORWARD_DEADLINE_MS
  if (name === "sessions.configure" && isRecord(input) && input.setting === "program") return PROGRAM_SWITCH_FORWARD_DEADLINE_MS
  if (name === "sessions.restart") return PROGRAM_SWITCH_FORWARD_DEADLINE_MS
  if (name === "boards.capture.listen") return PAGE_CAPTURE_LISTEN_MS + AWAIT_FORWARD_MARGIN_MS
  if (name === "board.read" && isRecord(input) && input.as === "image") return PAGE_CAPTURE_ANSWER_MS + AWAIT_FORWARD_MARGIN_MS
  return undefined
}
const awaitDeadlineOf = (input: unknown): number => {
  const asked =
    isRecord(input) && typeof input.timeoutMs === "number"
      ? input.timeoutMs
      : MAIL_DEFAULT_TIMEOUT_MS
  const bounded =
    Number.isSafeInteger(asked) && asked > 0
      ? Math.min(asked, MAIL_MAX_TIMEOUT_MS)
      : MAIL_DEFAULT_TIMEOUT_MS
  return bounded + AWAIT_FORWARD_MARGIN_MS
}

const ambiguousStation = (stationId: string): Error =>
  new Error(duplicateStationMessage(stationId))

const ambiguousSession = (sessionId: string): Error =>
  new Error(duplicateSessionMessage(sessionId))

const unreadableArchiveForDelete = (
  sessionId: string,
  machineId: string,
): Error =>
  new Error(
    `Tend cannot delete "${sessionId}" while ${machineId} is out of reach; its archive could not be read.`,
  )

const decodeAttach = (value: unknown): AttachCommand => {
  if (!isRecord(value)) throw new Error("The remote attach command was refused.")
  const keys = value.env === undefined ? ["argv"] : ["argv", "env"]
  if (
    !hasExactKeys(value, keys) ||
    !Array.isArray(value.argv) ||
    value.argv.length === 0 ||
    value.argv.some(
      (word) =>
        typeof word !== "string" || word.length === 0 || word.includes("\0"),
    ) ||
    (value.env !== undefined &&
      (!isRecord(value.env) ||
        Object.entries(value.env).some(
          ([name, entry]) =>
            !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
            typeof entry !== "string" ||
            entry.includes("\0"),
        )))
  ) {
    throw new Error("The remote attach command was refused.")
  }
  return {
    argv: [...value.argv] as string[],
    ...(value.env === undefined
      ? {}
      : { env: { ...(value.env as Record<string, string>) } }),
  }
}

type ArchiveRead = {
  readonly sessions: unknown[]
  readonly unreachable: { machineId: string; detail: string }[]
  readonly revision?: string
}

const decodeArchived = (value: unknown, known?: ArchiveRead): ArchiveRead => {
  if (
    isRecord(value) && value.unchanged === true && known?.revision !== undefined && value.revision === known.revision
  ) return known
  if (!isRecord(value) || !Array.isArray(value.sessions)) {
    throw new Error("The remote sessions response was refused.")
  }
  const extra = Object.keys(value).filter((key) => key !== "sessions" && key !== "unreachable" && key !== "revision")
  if (extra.length > 0) throw new Error("The remote sessions response was refused.")
  if (value.revision !== undefined && typeof value.revision !== "string") throw new Error("The remote sessions response was refused.")
  const unreachable = Array.isArray(value.unreachable)
    ? value.unreachable.flatMap((entry) =>
        isRecord(entry) && typeof entry.machineId === "string" && typeof entry.detail === "string"
          ? [{ machineId: entry.machineId, detail: entry.detail }]
          : [],
      )
    : []
  return { sessions: value.sessions, unreachable, ...(value.revision === undefined ? {} : { revision: value.revision }) }
}

const archiveAsk = (known: ArchiveRead | undefined): Record<string, string> =>
  known?.revision === undefined ? {} : { revision: known.revision }

const archiveRevisionAsked = (input: unknown): string | undefined => {
  if (!isRecord(input)) throw new Error("sessions.archived input must be an object.")
  for (const key of Object.keys(input)) {
    if (key !== "revision") throw new Error(`sessions.archived does not know the key "${key}".`)
  }
  if (input.revision !== undefined && typeof input.revision !== "string") {
    throw new Error("sessions.archived revision must be the revision an earlier answer gave.")
  }
  return input.revision
}

const decodeList = (
  value: unknown,
  key: "sessions" | "tools",
): unknown[] => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [key]) ||
    !Array.isArray(value[key])
  ) {
    throw new Error(`The remote ${key} response was refused.`)
  }
  return value[key]
}

type ArchiveListing = {
  sessions: unknown[]
  unreachable: { machineId: string; detail: string }[]
  revision?: string
}

export const REMOTE_DISCOVERY_DEADLINE_MS = 3_000

const settleInOrder = async <Value>(
  operations: readonly Promise<Value>[],
): Promise<Value[]> => {
  const outcomes = await Promise.allSettled(operations)
  const values: Value[] = []
  for (const outcome of outcomes) {
    if (outcome.status === "rejected") throw outcome.reason
    values.push(outcome.value)
  }
  return values
}

export const createRemoteProcedureRouter = (options: {
  readonly local: Record<string, Procedure>
  readonly localAction: (name: string) => Procedure | undefined
  readonly view: InstallationView
  readonly remote: RemoteRoutingPort
  readonly localFacts: (
    stationId: string,
  ) => { machine: string; terminal: string } | undefined
  readonly admitAgentAction: AdmitRemoteAgentAction
  readonly admitAgentMail: AdmitRemoteAgentMail
  readonly admitInstallationRead: AdmitInstallationRead
  readonly agentDiscovery?: {
    readonly project: (tools: readonly ActionTool[], execution: ProcedureExecutionContext) => Promise<readonly ActionTool[]>
    readonly clock: Clock
  }
  readonly report?: Report
}): {
  procedures: Record<string, Procedure>
  resolveProcedure(name: string): Procedure | undefined
} => {
  const archivedOwners = new Map<string, readonly InstallationArchiveOwner[]>()
  const archives = createInstallationArchiveCache(() => { countLoad("archive listings") })
  const report = reporterOf(options.report)
  const discoveryStates = new Map<string, StateReport>()
  const discoveryState = (machineId: string): StateReport => {
    const known = discoveryStates.get(machineId)
    if (known !== undefined) return known
    const state = reportOnChange(report)
    discoveryStates.set(machineId, state)
    return state
  }
  const lastDiscovery = new Map<string, { readonly catalogue: unknown; readonly metadata: unknown; readonly sources: string | undefined }>()
  const discoverySourcesOf = (machineId: string): string => agentToolSourcesOf(options.view.current().stations.filter((station) => {
    const owner = options.view.stationOwner(station.id)
    return owner.kind === "machine" && owner.machineId === machineId
  }))
  const archiveReads = new Map<string, ArchiveRead>()
  let collectArchived:
    | ((
        input: unknown,
        execution?: ProcedureExecutionContext,
        tolerateUnavailable?: boolean,
      ) => Promise<ArchiveListing>)
    | undefined

  const remoteStation = (
    input: unknown,
  ):
    | { machineId: string; client: DaemonChannelClient | undefined }
    | undefined => {
    const stationId = stationIdOf(input)
    if (stationId === undefined) return undefined
    const owner = options.view.stationOwner(stationId)
    if (owner.kind === "ambiguous") {
      throw ambiguousStation(stationId)
    }
    return owner.kind !== "machine" || owner.machineId === "local"
      ? undefined
      : {
          machineId: owner.machineId,
          client: options.remote.clientForStation(stationId),
        }
  }

  const clientForSession = async (
    input: unknown,
    collects: "always" | "when-unknown" = "always",
  ): Promise<
    | { machineId: string; client: DaemonChannelClient | undefined }
    | undefined
  > => {
    const sessionId = sessionIdOf(input)
    if (sessionId === undefined) return undefined
    if (options.view.sessionOwner(sessionId).kind === "ambiguous") {
      throw ambiguousSession(sessionId)
    }
    const known = installationSessionOwner(options.view.sessionOwner(sessionId), archivedOwners.get(sessionId))
    if (collectArchived !== undefined && (collects === "always" || known.kind !== "machine")) {
      await collectArchived({}, undefined, true)
    }
    const live = options.view.sessionOwner(sessionId)
    if (live.kind === "ambiguous") {
      throw ambiguousSession(sessionId)
    }
    const owner = installationSessionOwner(live, archivedOwners.get(sessionId))
    if (owner.kind === "ambiguous") {
      throw ambiguousSession(sessionId)
    }
    const machineId = owner.kind === "machine" ? owner.machineId : undefined
    if (machineId === undefined || machineId === "local") return undefined
    return { machineId, client: options.remote.clientForMachine(machineId) }
  }

  const unreachableMachine = (machineId: string): MachineUnavailable => {
    const said = options.remote.unreachableCause(machineId)
    return new MachineUnavailable({ machineId, ...(said === undefined ? {} : { said }) })
  }

  const refuseWhileUpdating = (machineId: string): void => {
    const update = options.remote.updatingTo(machineId)
    if (update !== null) throw new MachineUpdating({ machineId, update })
  }

  const requireClient = (target: {
    machineId: string
    client: DaemonChannelClient | undefined
  }, name: string): DaemonChannelClient => {
    if (!INSTALLATION_READS_WHILE_UPDATING.has(name)) refuseWhileUpdating(target.machineId)
    if (target.client === undefined) {
      throw unreachableMachine(target.machineId)
    }
    return target.client
  }

  const callRemote = async (
    target: { machineId: string; client: DaemonChannelClient | undefined },
    name: string,
    input: unknown,
    execution?: ProcedureExecutionContext,
    callOptions?: { readonly deadlineMs?: number },
  ): Promise<unknown> => {
    const client = requireClient(target, name)
    try {
      return await client.rpc(name, remoteInput(input, execution), {
        ...(execution?.signal === undefined ? {} : { signal: execution.signal }),
        ...(execution?.caller?.kind === "agent" &&
        isForwardedAgentProcedure(name)
          ? {
              forwardedAgent: {
                sessionId: execution.caller.sessionId,
                stationId: execution.caller.stationId,
                callsign: execution.caller.callsign,
                ...(execution.caller.credentialEpoch === undefined
                  ? {}
                  : { credentialEpoch: execution.caller.credentialEpoch }),
              },
            }
          : {}),
        ...(callOptions?.deadlineMs === undefined
          ? {}
          : { deadlineMs: callOptions.deadlineMs }),
      })
    } catch (error) {
      if (
        invocationIdOf(execution) !== undefined &&
        isMachineUnavailable(error, target.machineId)
      ) {
        throw new ProcedureInfrastructureFailure(messageOf(error), { cause: error })
      }
      throw error
    }
  }

  const localMachine = localMachineProcedureStrategy()
  const machineForTarget = (
    target:
      | { machineId: string; client: DaemonChannelClient | undefined }
      | undefined,
  ): MachineProcedureStrategy =>
    target === undefined
      ? localMachine
      : remoteMachineProcedureStrategy({
          invoke: ({ name, input, execution, deadlineMs }) =>
            callRemote(
              target,
              name,
              input,
              execution,
              deadlineMs === undefined ? undefined : { deadlineMs },
            ),
        })

  const forwardStation = (name: string, local: Procedure): Procedure =>
    async (input, execution) => {
      const desktopOnly = INSTALLATION_DESKTOP_ONLY.get(name)
      if (desktopOnly !== undefined && execution?.caller?.kind === "device") speakably(desktopOnly)
      const target =
        execution?.caller?.kind === "agent" ? undefined : remoteStation(input)
      const deadlineMs = forwardDeadlineOf(name, input)
      return machineForTarget(target).invoke({
        name,
        local,
        input,
        execution,
        ...(deadlineMs === undefined ? {} : { deadlineMs }),
      })
    }

  const remoteSessionIdOf = (reference: string): string => {
    const resolved = resolveSessionReference(
      options.view.current().stations.flatMap((station) => station.sessions.map(({ id, callsign }) => ({ id, callsign, archived: false }))),
      reference,
    )
    if (resolved.kind === "ambiguous") speakably(ambiguousReferenceWords(reference, resolved.matches))
    return resolved.kind === "session" ? resolved.id : reference
  }

  const forwardAgentMail = async (
    local: Procedure,
    input: unknown,
    execution: ProcedureExecutionContext & { readonly caller: Extract<ProcedureCaller, { readonly kind: "agent" }> },
  ): Promise<unknown> => {
    const reference = sessionIdOf(input)
    if (reference === undefined || "forwarded" in execution.caller) return local(input, execution)
    const id = remoteSessionIdOf(reference)
    const target = await clientForSession({ id })
    if (target === undefined) return local(input, execution)
    const addressed = { ...(input as Record<string, unknown>), id }
    const { caller } = execution
    return options.admitAgentMail(
      { sessionId: caller.sessionId, stationId: caller.stationId, id, resolved: true, input: addressed, signal: execution.signal },
      () => callRemote(target, "sessions.send", addressed, execution),
    )
  }

  const forwardAgentTranscript = async (
    local: Procedure,
    input: unknown,
    execution: ProcedureExecutionContext & { readonly caller: Extract<ProcedureCaller, { readonly kind: "agent" }> },
  ): Promise<unknown> => {
    const reference = sessionIdOf(input)
    if (reference === undefined || "forwarded" in execution.caller) return local(input, execution)
    const id = remoteSessionIdOf(reference)
    const target = await clientForSession({ id })
    if (target === undefined) return local(input, execution)
    const addressed = { ...(input as Record<string, unknown>), id }
    const { caller } = execution
    return options.admitInstallationRead(
      { sessionId: caller.sessionId, stationId: caller.stationId, operation: "sessions.transcript", input: addressed, signal: execution.signal },
      () => callRemote(target, "sessions.transcript", addressed, execution),
      () => local(input, execution),
    )
  }

  const forwardSession = (name: string, local: Procedure): Procedure =>
    async (input, execution) => {
      if (execution?.caller?.kind === "agent" && name === "sessions.send") {
        return forwardAgentMail(local, input, { ...execution, caller: execution.caller })
      }
      if (execution?.caller?.kind === "agent" && name === "sessions.transcript") {
        return forwardAgentTranscript(local, input, { ...execution, caller: execution.caller })
      }
      const target =
        execution?.caller?.kind === "agent"
          ? undefined
          : await clientForSession(input, name === "sessions.recall" || name === "sessions.agentInfo" ? "when-unknown" : "always")
      const deadlineMs = forwardDeadlineOf(name, input)
      return machineForTarget(target).invoke({
        name,
        local,
        input,
        execution,
        ...(deadlineMs === undefined ? {} : { deadlineMs }),
      })
    }

  const forwardMachine = (name: string, local: Procedure): Procedure =>
    async (input, execution) => {
      const machineId =
        isRecord(input) && typeof input.machine === "string"
          ? input.machine
          : "local"
      const target =
        execution?.caller?.kind === "agent" || machineId === "local"
          ? undefined
          : {
              machineId,
              client: options.remote.clientForMachine(machineId),
            }
      const deadlineMs = forwardDeadlineOf(name, input)
      return machineForTarget(target).invoke({
        name,
        local,
        input,
        execution,
        ...(deadlineMs === undefined ? {} : { deadlineMs }),
      })
    }

  const procedures = { ...options.local }
  for (const name of INSTALLATION_PROCEDURE_TARGETS.machine) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardMachine(name, local)
  }
  for (const name of INSTALLATION_PROCEDURE_TARGETS.station) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardStation(name, local)
  }
  const roleOfViewed = (id: unknown): string | undefined =>
    options.view.current().stations.find((station) => station.sessions.some((session) => session.id === id))?.id
  const requireRoleOffered = (parent: unknown, role: unknown): void => {
    if (typeof parent !== "string" || typeof role !== "string") return
    const parentRole = roleOfViewed(parent)
    const garden = options.view.current().gardens.find((candidate) => candidate.id === parent)
    if (parentRole === undefined || garden === undefined) return
    const refusal = roleRefusal(parentRole, garden.roles, role)
    if (refusal !== undefined) speakably(refusal)
  }
  const forwardedSpawn = procedures["sessions.spawn"]
  if (forwardedSpawn !== undefined) {
    procedures["sessions.spawn"] = async (input, execution) => {
      if (isRecord(input)) requireRoleOffered(input.parent, input.stationId)
      const link = isRecord(input) && isRecord(input.link) ? input.link : undefined
      const stationId = stationIdOf(input)
      if (link !== undefined && typeof link.session === "string" && stationId !== undefined) {
        const boardOwner = options.view.sessionOwner(link.session)
        if (boardOwner.kind === "ambiguous") {
          throw ambiguousSession(link.session)
        }
        const stationOwner = options.view.stationOwner(stationId)
        if (stationOwner.kind === "ambiguous") {
          throw ambiguousStation(stationId)
        }
        const boardMachine =
          boardOwner.kind === "machine" ? boardOwner.machineId : "local"
        const stationMachine =
          stationOwner.kind === "machine" ? stationOwner.machineId : "local"
        if (boardMachine !== stationMachine) {
          throw new Error(
            `The board's session "${link.session}" is held on ${boardMachine} and the station "${stationId}" on ${stationMachine}; a spawn links only across one machine.`,
          )
        }
      }
      return forwardedSpawn(input, execution)
    }
  }
  for (const name of INSTALLATION_PROCEDURE_TARGETS.session) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardSession(name, local)
  }
  const forwardedAdopt = procedures["sessions.adopt"]
  if (forwardedAdopt !== undefined) {
    procedures["sessions.adopt"] = async (input, execution) => {
      if (isRecord(input) && typeof input.id === "string" && typeof input.parent === "string") {
        const parentOf = parentInTree(options.view.current().gardens)
        const caller = execution?.caller
        const scope = caller?.kind === "agent" ? parentScopeRefusal({ kind: "tendy", id: caller.sessionId }, { holderOf: roleOfViewed, parentOf }, { tendy: input.id, parent: input.parent }) : undefined
        if (scope !== undefined) speakably(scope)
        const refusal = adoptionRefusal(parentOf, input.id, input.parent)
        if (refusal !== undefined) speakably(refusal)
        requireRoleOffered(input.parent, roleOfViewed(input.id))
      }
      return forwardedAdopt(input, execution)
    }
  }
  const homeTarget = () =>
    HOME_MACHINE === "local" ? undefined : { machineId: HOME_MACHINE, client: options.remote.clientForMachine(HOME_MACHINE) }
  const gardenTarget = async (input: unknown) => {
    const garden = isRecord(input) && typeof input.garden === "string" ? input.garden : undefined
    if (garden === undefined) return undefined
    return garden === HOME_GARDEN_ID ? homeTarget() : clientForSession({ id: garden })
  }
  for (const name of ["gardens.board.read", "gardens.board.propose", "gardens.board.drop", "gardens.board.discard", "gardens.board.lock"]) {
    const local = options.local[name]
    if (local === undefined) continue
    procedures[name] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return local(input, execution)
      const target = await gardenTarget(input)
      return target === undefined ? local(input, execution) : callRemote(target, name, input, execution)
    }
  }
  const localHomeSet = options.local["gardens.home.set"]
  if (localHomeSet !== undefined) {
    procedures["gardens.home.set"] = async (input, execution) => {
      const tendy = isRecord(input) && isRecord(input.tendy) ? input.tendy : undefined
      if (tendy?.kind === "tendy" && roleOfViewed(tendy.id) === undefined) speakably(`There is no Tendy "${String(tendy.id)}".`)
      const target = homeTarget()
      return target === undefined ? localHomeSet(input, execution) : callRemote(target, "gardens.home.set", input, execution)
    }
  }

  const boardSessionOf = (input: unknown): string | undefined =>
    isRecord(input) && typeof input.session === "string" ? input.session : undefined
  const boardStationOf = (input: unknown) =>
    isRecord(input) && typeof input.station === "string" ? remoteStation({ stationId: input.station }) : undefined
  for (const name of INSTALLATION_PROCEDURE_TARGETS.board) {
    const local = options.local[name]
    if (local === undefined) continue
    procedures[name] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return local(input, execution)
      const sessionId = boardSessionOf(input)
      const target =
        sessionId === undefined
          ? boardStationOf(input)
          : await clientForSession({ id: sessionId })
      const deadlineMs = forwardDeadlineOf(name, input)
      return target === undefined
        ? local(input, execution)
        : callRemote(target, name, input, execution, deadlineMs === undefined ? {} : { deadlineMs })
    }
  }
  for (const name of INSTALLATION_PROCEDURE_TARGETS.presence) {
    const local = options.local[name]
    if (local === undefined) continue
    procedures[name] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return local(input, execution)
      const sessionId = boardSessionOf(input)
      if (sessionId === undefined) {
        const station = boardStationOf(input)
        return station === undefined
          ? local(input, execution)
          : callRemote(station, name, forwardedPresence(input, callerOf(execution)), execution)
      }
      const owner = options.view.sessionOwner(sessionId)
      if (owner.kind === "ambiguous") {
        throw ambiguousSession(sessionId)
      }
      if (owner.kind !== "machine" || owner.machineId === "local") {
        return local(input, execution)
      }
      return callRemote(
        {
          machineId: owner.machineId,
          client: options.remote.clientForMachine(owner.machineId),
        },
        name,
        forwardedPresence(input, callerOf(execution)),
        execution,
      )
    }
  }

  const localAwait = options.local["sessions.await"]
  if (localAwait !== undefined) {
    procedures["sessions.await"] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return localAwait(input, execution)
      const sessionId = awaitedSessionIdOf(input)
      if (sessionId === undefined) return localAwait(input, execution)
      const target = await clientForSession({ id: sessionId })
      return target === undefined
        ? localAwait(input, execution)
        : callRemote(target, "sessions.await", input, execution, {
            deadlineMs: awaitDeadlineOf(input),
          })
    }
  }

  const localMove = options.local["sessions.move"]
  if (localMove !== undefined) {
    procedures["sessions.move"] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return localMove(input, execution)
      const source = await clientForSession(input)
      const destinationId = stationIdOf(input)
      const destinationOwner =
        destinationId === undefined
          ? undefined
          : options.view.stationOwner(destinationId)
      if (destinationOwner?.kind === "ambiguous") {
        throw ambiguousStation(destinationId!)
      }
      const destinationMachine =
        destinationId === undefined
          ? undefined
          : destinationOwner?.kind === "machine"
            ? destinationOwner.machineId
            : options.localFacts(destinationId)?.machine
      if (source === undefined) {
        if (destinationMachine !== undefined && destinationMachine !== "local") {
          const sessionId = sessionIdOf(input) ?? ""
          const session = options.view
            .current()
            .stations.flatMap((station) => station.sessions)
            .find((candidate) => candidate.id === sessionId)
          const destinationTerminal =
            destinationId === undefined
              ? undefined
              : options.remote.terminalForStation(destinationId)
          if (session !== undefined && destinationTerminal !== undefined) {
            throw new Error(
              `The session "${sessionId}" lives on ${session.machine}/${session.terminal}; ` +
                `"${destinationId}" declares ${destinationMachine}/${destinationTerminal} — ` +
                "a move is legal only between stations declaring the same machine and terminal.",
            )
          }
        }
        return localMove(input, execution)
      }
      if (destinationMachine !== source.machineId) {
        const sessionId = sessionIdOf(input) ?? ""
        const session = options.view
          .current()
          .stations.flatMap((station) => station.sessions)
          .find((candidate) => candidate.id === sessionId)
        const destinationTerminal =
          destinationId === undefined
            ? undefined
            : options.localFacts(destinationId)?.terminal ??
              options.remote.terminalForStation(destinationId)
        throw new Error(
          `The session "${sessionId}" lives on ${source.machineId}/${session?.terminal ?? "unknown"}; ` +
            `"${destinationId ?? ""}" declares ${destinationMachine ?? "unknown"}/${destinationTerminal ?? "unknown"} — ` +
            "a move is legal only between stations declaring the same machine and terminal.",
        )
      }
      return callRemote(source, "sessions.move", input, execution)
    }
  }

  const localArchived = options.local["sessions.archived"]
  collectArchived =
    localArchived === undefined
      ? undefined
      : async (
          input: unknown,
          execution?: ProcedureExecutionContext,
          tolerateUnavailable = false,
        ): Promise<ArchiveListing> => {
          archiveRevisionAsked(input)
          const request = archives.beginRefresh()
          const unreachable: ArchiveListing["unreachable"] = []
          const read = async (machineId: string, ask: (input: Record<string, string>) => Promise<unknown>): Promise<ArchiveRead> => {
            const known = archiveReads.get(machineId)
            const answer = decodeArchived(await ask(archiveAsk(known)), known)
            archiveReads.set(machineId, answer)
            return answer
          }
          const localRead = await read("local", (asked) => localArchived(asked, execution))
          const revisions: (string | undefined)[] = [localRead.revision === undefined ? undefined : `local=${localRead.revision}`]
          const sources: { machineId: string; sessions?: unknown[] }[] = [{ machineId: "local", sessions: localRead.sessions }]
          const machineIds = options.remote
            .machineIds()
            .sort((left, right) => left.localeCompare(right))
          const remoteArchives = await settleInOrder(
            machineIds.map(async (machineId): Promise<unknown[] | undefined> => {
              const client = options.remote.clientForMachine(machineId)
              try {
                if (client === undefined) {
                  throw unreachableMachine(machineId)
                }
                const listing = await read(machineId, (asked) => callRemote(
                  { machineId, client },
                  "sessions.archived",
                  asked,
                  execution,
                ))
                unreachable.push(...listing.unreachable)
                revisions.push(listing.revision === undefined ? undefined : `${machineId}=${listing.revision}`)
                return listing.sessions
              } catch (error) {
                if (tolerateUnavailable && isMachineUnavailable(error, machineId)) {
                  unreachable.push({ machineId, detail: (error as MachineUnavailable).message })
                  revisions.push(undefined)
                  return undefined
                }
                throw error
              }
            }),
          )
          for (let index = 0; index < machineIds.length; index += 1) {
            const archives = remoteArchives[index]
            sources.push({ machineId: machineIds[index]!, ...(archives === undefined ? {} : { sessions: archives }) })
          }
          const claims = archives.refresh(sources, request)
          archivedOwners.clear()
          for (const [sessionId, owners] of claims.owners) archivedOwners.set(sessionId, owners)
          const revision = unreachable.length === 0 && revisions.every((part) => part !== undefined)
            ? revisions.sort().join(";")
            : undefined
          return { sessions: claims.sessions, unreachable, ...(revision === undefined ? {} : { revision }) }
        }
  if (localArchived !== undefined) {
    procedures["sessions.archived"] = async (input, execution) => {
      const listing = await collectArchived!(input, execution, true)
      return listing.revision !== undefined && archiveRevisionAsked(input) === listing.revision
        ? { unchanged: true, revision: listing.revision }
        : listing
    }
  }

  for (const name of ["sessions.restore", "sessions.delete"] as const) {
    const localArchiveVerb = options.local[name]
    if (localArchiveVerb === undefined) continue
    procedures[name] = async (input, execution) => {
      const sessionId = sessionIdOf(input)
      let listing: ArchiveListing | undefined
      if (sessionId !== undefined && collectArchived !== undefined) {
        listing = await collectArchived({}, undefined, true)
      }
      if (name === "sessions.delete" && listing?.unreachable[0] !== undefined) {
        throw unreadableArchiveForDelete(
          sessionId!,
          listing.unreachable[0].machineId,
        )
      }
      const owners =
        sessionId === undefined ? undefined : archivedOwners.get(sessionId)
      const owner = installationSessionOwner(
        sessionId === undefined ? { kind: "unknown" } : options.view.sessionOwner(sessionId),
        owners,
      )
      if (owner.kind === "ambiguous") {
        throw ambiguousSession(sessionId!)
      }
      const machineId = owner.kind === "machine" ? owner.machineId : undefined
      const client =
        machineId === undefined || machineId === "local"
          ? undefined
          : options.remote.clientForMachine(machineId)
      if (
        name === "sessions.delete" &&
        machineId !== undefined &&
        machineId !== "local" &&
        client === undefined
      ) {
        throw unreadableArchiveForDelete(sessionId!, machineId)
      }
      const target =
        machineId === undefined || machineId === "local"
          ? undefined
          : {
              machineId,
              client,
            }
      return target === undefined
        ? localArchiveVerb(input, execution)
        : callRemote(
            target,
            name,
            input,
            execution,
            { deadlineMs: LIFECYCLE_FORWARD_DEADLINE_MS },
          )
    }
  }

  const localDeleteArchived = options.local["sessions.deleteArchived"]
  if (localDeleteArchived !== undefined) {
    procedures["sessions.deleteArchived"] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") {
        return localDeleteArchived(input, execution)
      }
      const machineIds = options.remote
        .machineIds()
        .sort((left, right) => left.localeCompare(right))
      const answers = await settleInOrder([
        Promise.resolve(localDeleteArchived(input, execution)).then(
          decodeDeleteArchivedReceipt,
        ),
        ...machineIds.map(async (machineId): Promise<DeleteArchivedReceipt> => {
          const client = options.remote.clientForMachine(machineId)
          try {
            if (client === undefined) throw unreachableMachine(machineId)
            return decodeDeleteArchivedReceipt(
              await callRemote(
                { machineId, client },
                "sessions.deleteArchived",
                input,
                execution,
                { deadlineMs: LIFECYCLE_FORWARD_DEADLINE_MS },
              ),
            )
          } catch (error) {
            if (!isMachineUnavailable(error, machineId)) throw error
            return unreachableReceipt([
              { machineId, detail: (error as MachineUnavailable).message },
            ])
          }
        }),
      ])
      return mergeInstallationDeleteArchivedAnswers(answers)
    }
  }

  const localAttach = options.local["sessions.attach"]
  if (localAttach !== undefined) {
    procedures["sessions.attach"] = async (input, execution) => {
      const target = await clientForSession(input)
      if (target === undefined) return localAttach(input, execution)
      const command = decodeAttach(
        await callRemote(target, "sessions.attach", input, execution),
      )
      return options.remote.wrapAttach(target.machineId, command)
    }
  }

  const localTools = options.local.tools
  if (localTools !== undefined) {
    procedures.tools = async (input, execution) => {
      const tools = [...decodeList(await localTools(input, execution), "tools")]
      if (execution?.caller?.kind === "agent") {
        execution.signal?.throwIfAborted()
        const discovery = options.agentDiscovery
        if (discovery === undefined) return { tools }
        const machineIds = options.remote.machineIds()
        for (const machineId of lastDiscovery.keys()) {
          if (!machineIds.includes(machineId)) lastDiscovery.delete(machineId)
        }
        const candidatesOf = (machineId: string, catalogue: unknown, metadata: unknown) => {
          const listings = decodeStationActions(metadata).filter(listing => {
            const owner = options.view.stationOwner(listing.station)
            return owner.kind === "machine" && owner.machineId === machineId
          })
          const stationFor = new Map(listings.map(listing => [listing.operation, listing.station]))
          return remoteAgentActionTools(catalogue, listings).map(tool => ({ tool, machineId, stationId: stationFor.get(tool.name)! }))
        }
        const candidates = await Promise.all(machineIds.map(async machineId => {
          const client = options.remote.clientForMachine(machineId)
          const sources = discoverySourcesOf(machineId)
          const lastKnown = () => {
            const remembered = lastDiscovery.get(machineId)
            return remembered === undefined ? [] : candidatesOf(machineId, remembered.catalogue, remembered.metadata)
          }
          if (client === undefined) {
            discoveryState(machineId).note("[tend] remote action discovery kept an unavailable machine's last-known actions, marked stale.", { machineId })
            return lastKnown()
          }
          if (lastDiscovery.get(machineId)?.sources === sources) return lastKnown()
          countLoad("remote catalogue reads")
          const deadline = new AbortController()
          const timer = discovery.clock.setTimeout(() => deadline.abort(), REMOTE_DISCOVERY_DEADLINE_MS)
          try {
            const signal = execution.signal === undefined ? deadline.signal : AbortSignal.any([execution.signal, deadline.signal])
            const [catalogue, metadata] = await settleInOrder([
              client.rpc("tools", {}, { signal }),
              client.rpc(STATION_ACTIONS_PROCEDURE, {}, { signal }),
            ])
            const fresh = candidatesOf(machineId, catalogue, metadata)
            lastDiscovery.set(machineId, { catalogue, metadata, sources })
            discoveryState(machineId).settled()
            return fresh
          } catch {
            if (execution.signal?.aborted) return []
            const remembered = lastDiscovery.get(machineId)
            if (remembered !== undefined) lastDiscovery.set(machineId, { ...remembered, sources: undefined })
            discoveryState(machineId).note("[tend] remote action discovery could not read a machine's catalogue; its last-known actions stay listed, marked stale.", { machineId })
            return lastKnown()
          } finally {
            discovery.clock.clearTimeout(timer)
          }
        }))
        execution.signal?.throwIfAborted()
        const remote = candidates.flat().filter(candidate => {
          const owner = options.view.stationOwner(candidate.stationId)
          return owner.kind === "machine" && owner.machineId === candidate.machineId
        })
        if (remote.length === 0) return { tools }
        const projected = await discovery.project(remote.map(candidate => candidate.tool), execution)
        execution.signal?.throwIfAborted()
        const owners = new Map(remote.map(candidate => [candidate.tool.name, candidate]))
        const names = new Set(tools.flatMap(tool => isRecord(tool) && typeof tool.name === "string" ? [tool.name] : []))
        for (const tool of projected) {
          const candidate = owners.get(tool.name)
          if (candidate === undefined || names.has(tool.name)) continue
          const owner = options.view.stationOwner(candidate.stationId)
          if (owner.kind !== "machine" || owner.machineId !== candidate.machineId) continue
          tools.push(tool)
          names.add(tool.name)
        }
        return { tools }
      }
      const remoteTools = await settleInOrder(
        options.remote.machineIds().map(async (machineId) => {
          const client = options.remote.clientForMachine(machineId)
          return client === undefined
            ? []
            : decodeList(
                await callRemote(
                  { machineId, client },
                  "tools",
                  input,
                  execution,
                ),
                "tools",
              )
        }),
      )
      for (const discovered of remoteTools) {
        tools.push(...discovered)
      }
      return { tools }
    }
  }

  const acrossMachines = <Host extends { readonly local: boolean }>(
    name: string,
    decode: (value: unknown) => { readonly hosts: readonly Host[]; readonly unreachable: readonly MachineUnreachable[] },
    agents: "this-machine" | "every-machine" = "this-machine",
    olderInput: (input: unknown) => unknown = () => null,
  ): void => {
    const local = options.local[name]
    if (local === undefined) return
    procedures[name] = async (input, execution) => {
      const here = decode(await local(input, execution))
      if (execution?.caller?.kind === "agent" && agents === "this-machine") return here
      const machineIds = options.remote.machineIds().sort((left, right) => left.localeCompare(right))
      const answers = await settleInOrder(
        machineIds.map(async (machineId) => {
          const target = { machineId, client: options.remote.clientForMachine(machineId) }
          try {
            const older = olderInput(input)
            const answered = await callRemote(target, name, input, execution).catch((error: unknown) => {
              if (older === null || isMachineUnavailable(error, machineId)) throw error
              return callRemote(target, name, older, execution)
            })
            const answer = decode(answered)
            return { machineId, hosts: answer.hosts, unreachable: answer.unreachable }
          } catch (error) {
            return { machineId, hosts: [], unreachable: [{ machineId, detail: messageOf(error) }] }
          }
        }),
      )
      return mergeInstallationHostListings([{ machineId: "local", ...here }, ...answers])
    }
  }
  acrossMachines("credentials.list", decodeCredentialListing)
  acrossMachines("agents.policy", decodeAgentPolicyListing)
  acrossMachines("accounts.list", decodeAgentAccountListing)
  acrossMachines("reports.list", decodeReportListing, "every-machine", (input) => isRecord(input) && input.since !== undefined ? {} : null)
  acrossMachines("logs.groups", decodeLogGroupListing, "every-machine")
  acrossMachines("stations.health", decodeStationHealthListing)
  acrossMachines("memory.machines", decodeMemoryListing)
  acrossMachines(OPEN_ASKS_PROCEDURE, decodeOpenAsksListing)

  const localReload = options.local["host.reload"]
  if (localReload !== undefined) {
    procedures["host.reload"] = async (input, execution) => {
      const stationId = stationIdOf(input)
      const fingerprint =
        isRecord(input) && typeof input.expectedFingerprint === "string"
          ? input.expectedFingerprint
          : undefined
      const owner =
        stationId === undefined
          ? undefined
          : options.view.stationOwner(stationId)
      if (owner?.kind === "ambiguous") {
        throw ambiguousStation(stationId!)
      }
      const machineId =
        owner?.kind === "machine" && owner.machineId !== "local"
          ? owner.machineId
          : undefined
      if (stationId === undefined || machineId === undefined) {
        return localReload(input, execution)
      }
      try {
        const invocationId = invocationIdOf(execution)
        return await options.remote.activate(
          stationId,
          fingerprint ?? null,
          invocationId,
        )
      } catch (error) {
        if (
          invocationIdOf(execution) !== undefined &&
          isMachineUnavailable(error, machineId)
        ) {
          throw new ProcedureInfrastructureFailure(messageOf(error), { cause: error })
        }
        throw error
      }
    }
  }

  return {
    procedures,
    resolveProcedure: (name) => {
      const segments = name.split(".")
      if (segments.length !== 3 || segments[0] !== "actions") {
        return options.localAction(name)
      }
      const stationId = segments[1]!
      const owner = options.view.stationOwner(stationId)
      if (owner.kind === "ambiguous") {
        return async () => {
          throw ambiguousStation(stationId)
        }
      }
      if (owner.kind !== "machine" || owner.machineId === "local") {
        return options.localAction(name)
      }
      const update = options.remote.updatingTo(owner.machineId)
      if (update !== null) {
        return async () => {
          throw new MachineUpdating({ machineId: owner.machineId, update })
        }
      }
      const client = options.remote.clientForStation(stationId)
      if (client === undefined) {
        return async () => {
          throw unreachableMachine(owner.machineId)
        }
      }
      return (input, execution) => {
        const forward = () => callRemote({ machineId: owner.machineId, client }, name, input, execution, {
          deadlineMs: ACTION_FORWARD_DEADLINE_MS,
        })
        const caller = execution?.caller
        return caller?.kind === "agent" && !("forwarded" in caller)
          ? options.admitAgentAction({ sessionId: caller.sessionId, stationId: caller.stationId, station: stationId, action: segments[2]!, input }, forward)
          : forward()
      }
    },
  }
}
