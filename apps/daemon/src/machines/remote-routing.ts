/** User-call routing at the reading daemon; hosting daemons remain authoritative. */


import { forwardedPresence } from "../sessions/board-presence"
import { callerOf } from "../transport/caller"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import {
  ProcedureInfrastructureFailure,
  type Procedure,
  type ProcedureExecutionContext,
} from "../transport/daemon-server"
import {
  duplicateStationMessage,
  duplicateSessionMessage,
} from "../runtime/product-copy"
import { CONVERSATION_COMPACTION_TIMEOUT_MS, CONVERSATION_PROBE_TIMEOUT_MS, CONVERSATION_PROMPT_TIMEOUT_MS } from "../conversations/timeouts"
import { SESSION_LIFECYCLE_HOOK_TIMEOUT_MS } from "../sessions/session-host"
import {
  isMachineUnavailable,
  MachineUnavailable,
} from "./machine-failures"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import {
  MAIL_DEFAULT_TIMEOUT_MS,
  MAIL_MAX_TIMEOUT_MS,
} from "../sessions/session-mail"
import type { InstallationView } from "../bootstrap/installation-view"
import type { AdmitRemoteAgentAction } from "../stations/station-hosting"
import type { AttachCommand } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { decodeCredentialListing } from "../../../../packages/protocol/src/credentials-wire"
import {
  decodeAgentAccountListing,
  decodeAgentPolicyConfigured,
  decodeAgentPolicyListing,
  type MachineUnreachable,
} from "../../../../packages/protocol/src/agents-wire"

export type RemoteRoutingPort = {
  activate(
    stationId: string,
    expectedFingerprint: string,
    invocationId?: string,
  ): Promise<{ fingerprint: string; revision: number }>
  clientForStation(stationId: string): DaemonChannelClient | undefined
  clientForMachine(machineId: string): DaemonChannelClient | undefined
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

/** The internal machine seam: routing decides which machine owns a session;
 *  the selected adapter decides how a procedure reaches it. Keeping this
 *  seam inside the already-deep routing module avoids leaking transport into
 *  conversation custody or turning one conditional into a shallow module. */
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

/** `sessions.await` names its session one level in; a mail wait names none
 *  and belongs to whichever daemon holds the credential. */
const awaitedSessionIdOf = (input: unknown): string | undefined =>
  isRecord(input) ? sessionIdOf(input.session) : undefined

/** The forwarded wait must outlive this client's flat unary deadline, or
 *  the parked call dies at five seconds on the wrong side of the tunnel. */
const AWAIT_FORWARD_MARGIN_MS = 10_000

/** The verbs that may dispatch a session's lifecycle hook (§6) on the
 *  hosting daemon. The hook is bounded there, but the flat unary deadline
 *  here is five seconds — it would abandon a cleanup still in progress and
 *  report a failure the far side never had. */
const LIFECYCLE_VERBS = new Set([
  "sessions.archive",
  "sessions.restore",
  "sessions.delete",
])
const LIFECYCLE_FORWARD_DEADLINE_MS =
  SESSION_LIFECYCLE_HOOK_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
/* An action is authored code. It may revive a conversation and then await a
 * prompt whose extension compacts before pi acknowledges it. Those inner
 * operations have separate bounds; the outer machine hop must outlive both
 * (plus response travel), or it reports a healthy action as unreachable. */
const ACTION_FORWARD_DEADLINE_MS =
  CONVERSATION_PROBE_TIMEOUT_MS + CONVERSATION_PROMPT_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
/* Compaction is model work too. The request answers only after pi has
 * rewritten the station, so the five-second unary default would abandon a
 * healthy remote operation and misreport its machine as unreachable. */
const COMPACTION_FORWARD_DEADLINE_MS =
  CONVERSATION_COMPACTION_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const PROMPT_FORWARD_DEADLINE_MS =
  CONVERSATION_PROMPT_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
/* The probe's own bound plus the margin (CS-14). */
const CONVERSATION_START_FORWARD_DEADLINE_MS =
  CONVERSATION_PROBE_TIMEOUT_MS + AWAIT_FORWARD_MARGIN_MS
const CONVERSATION_START_VERBS = new Set(["sessions.spawn", "sessions.revive"])
/** The deadline a forwarded station or session verb carries over the
 *  tunnel when the far side's work outlives the flat unary default. */
const forwardDeadlineOf = (name: string, input: unknown): number | undefined => {
  if (LIFECYCLE_VERBS.has(name)) return LIFECYCLE_FORWARD_DEADLINE_MS
  if (CONVERSATION_START_VERBS.has(name)) return CONVERSATION_START_FORWARD_DEADLINE_MS
  if (name === "sessions.prompt") return PROMPT_FORWARD_DEADLINE_MS
  if (name === "sessions.configure" && isRecord(input) && input.compact === true) return COMPACTION_FORWARD_DEADLINE_MS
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

type ArchiveOwner = {
  readonly machineId: string
  readonly identity: string
}

const archiveOwnerIdentity = (
  machineId: string,
  session: Record<string, unknown>,
): string =>
  JSON.stringify([
    machineId,
    typeof session.stationId === "string" ? session.stationId : null,
    typeof session.sourceName === "string" ? session.sourceName : null,
  ])

const archiveRepresentativeIdentity = (
  machineId: string,
  session: Record<string, unknown>,
): string =>
  JSON.stringify([
    machineId === "local" ? 0 : 1,
    machineId,
    typeof session.stationId === "string" ? session.stationId : null,
    typeof session.sourceName === "string" ? session.sourceName : null,
    typeof session.displayName === "string" ? session.displayName : null,
    typeof session.subtitle === "string" ? session.subtitle : null,
  ])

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

/** A remote `sessions.archived` answer: `{ sessions }` from an older daemon,
 *  `{ sessions, unreachable }` from one of this build — its own outage
 *  list rides along and is merged, never refused. */
const decodeArchived = (
  value: unknown,
): { readonly sessions: unknown[]; readonly unreachable: { machineId: string; detail: string }[] } => {
  if (!isRecord(value) || !Array.isArray(value.sessions)) {
    throw new Error("The remote sessions response was refused.")
  }
  const extra = Object.keys(value).filter((key) => key !== "sessions" && key !== "unreachable")
  if (extra.length > 0) throw new Error("The remote sessions response was refused.")
  const unreachable = Array.isArray(value.unreachable)
    ? value.unreachable.flatMap((entry) =>
        isRecord(entry) && typeof entry.machineId === "string" && typeof entry.detail === "string"
          ? [{ machineId: entry.machineId, detail: entry.detail }]
          : [],
      )
    : []
  return { sessions: value.sessions, unreachable }
}

type DeleteArchivedAnswer = {
  deleted: number
  skipped: number
  unreachable: { machineId: string; detail: string }[]
}

const decodeDeleteArchived = (value: unknown): DeleteArchivedAnswer => {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.deleted) ||
    (value.deleted as number) < 0 ||
    !Number.isSafeInteger(value.skipped) ||
    (value.skipped as number) < 0 ||
    (value.unreachable !== undefined && !Array.isArray(value.unreachable)) ||
    Object.keys(value).some(
      (key) => !["deleted", "skipped", "unreachable"].includes(key),
    )
  ) {
    throw new Error("The remote archive deletion response was refused.")
  }
  const unreachable = (value.unreachable ?? []) as unknown[]
  if (
    unreachable.some(
      (entry) =>
        !isRecord(entry) ||
        !hasExactKeys(entry, ["machineId", "detail"]) ||
        typeof entry.machineId !== "string" ||
        typeof entry.detail !== "string",
    )
  ) {
    throw new Error("The remote archive deletion response was refused.")
  }
  return {
    deleted: value.deleted as number,
    skipped: value.skipped as number,
    unreachable: unreachable as DeleteArchivedAnswer["unreachable"],
  }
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

/** Start independent machine reads together, join every admitted read, then
 * preserve declaration order or report its first failure. */
/** What `sessions.archived` answers: every archived session the daemon
 *  could list, and the machines it could not reach — named, never hidden. */
type ArchiveListing = {
  sessions: unknown[]
  unreachable: { machineId: string; detail: string }[]
}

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
  /** An agent here calling a remote station's action is admitted here, where
   *  its grants live, before the call crosses (DAY-07). */
  readonly admitAgentAction: AdmitRemoteAgentAction
}): {
  procedures: Record<string, Procedure>
  resolveProcedure(name: string): Procedure | undefined
} => {
  const archivedOwners = new Map<string, readonly ArchiveOwner[]>()
  /* `tolerateUnavailable`: a routing lookup treats an unreachable machine's
     archived claims as unknown rather than as a veto — a session live here
     still routes here while a remote is down. The user-facing listing
     tolerates too, and NAMES every machine it could not reach beside the
     sessions it could list (`unreachable`): an archive that goes dark
     whole because one machine is down would hide the local rows (h8). */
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
  ): Promise<
    | { machineId: string; client: DaemonChannelClient | undefined }
    | undefined
  > => {
    const sessionId = sessionIdOf(input)
    if (sessionId === undefined) return undefined
    if (options.view.sessionOwner(sessionId).kind === "ambiguous") {
      throw ambiguousSession(sessionId)
    }
    if (collectArchived !== undefined) {
      await collectArchived({}, undefined, true)
    }
    const live = options.view.sessionOwner(sessionId)
    if (live.kind === "ambiguous") {
      throw ambiguousSession(sessionId)
    }
    const archivedClaims = archivedOwners.get(sessionId)
    const liveOwner = live.kind === "machine" ? live.machineId : undefined
    if (
      (liveOwner !== undefined && archivedClaims !== undefined) ||
      (archivedClaims !== undefined && archivedClaims.length > 1)
    ) {
      throw ambiguousSession(sessionId)
    }
    const machineId = liveOwner ?? archivedClaims?.[0]?.machineId
    if (machineId === undefined || machineId === "local") return undefined
    return { machineId, client: options.remote.clientForMachine(machineId) }
  }

  const requireClient = (target: {
    machineId: string
    client: DaemonChannelClient | undefined
  }): DaemonChannelClient => {
    if (target.client === undefined) {
      throw new MachineUnavailable({ machineId: target.machineId })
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
    const client = requireClient(target)
    try {
      return await client.rpc(name, remoteInput(input, execution), {
        ...(execution?.signal === undefined ? {} : { signal: execution.signal }),
        ...(execution?.caller?.kind === "agent" &&
        /^actions\.[^.]+\.[^.]+$/.test(name)
          ? {
              forwardedAgent: {
                sessionId: execution.caller.sessionId,
                stationId: execution.caller.stationId,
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
        throw new ProcedureInfrastructureFailure(messageOf(error))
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

  const forwardSession = (name: string, local: Procedure): Procedure =>
    async (input, execution) => {
      const target =
        execution?.caller?.kind === "agent"
          ? undefined
          : await clientForSession(input)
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
      /* An upload crawls over the tunnel at the link's pace: its deadline is
         sized to the body it carries, never the flat unary one. */
      const sizeBytes = name === "machines.upload" && isRecord(input) && Number.isSafeInteger(input.sizeBytes)
        ? (input.sizeBytes as number)
        : undefined
      return machineForTarget(target).invoke({
        name,
        local,
        input,
        execution,
        ...(sizeBytes === undefined ? {} : { deadlineMs: uploadDeadlineMs(sizeBytes) }),
      })
    }

  const procedures = { ...options.local }
  for (const name of [
    "machines.upload",
    "machines.discard",
    "accounts.add",
    "accounts.remove",
    "accounts.signIn.begin",
    "accounts.signIn.complete",
    "accounts.signIn.status",
  ] as const) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardMachine(name, local)
  }
  /* Station-addressed verbs go where the station is held: its draw,
     spawns, user defaults, picked program start, and picker read. So do the read of a station's
     requests and the person's Refuse on one of its rows (SDK-08): a remote
     station's counts ride that machine's snapshot, its rows are that
     machine's list, and a settle naming the station is answered there — a
     request itself never crosses the link. */
  for (const name of ["draw", "sessions.spawn", "stations.configureDefaults", "requests.list", "requests.settle", "stations.programs", "stations.start", "stations.models"] as const) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardStation(name, local)
  }
  /* A spawn's link names a shape on a board homed where its conversation
     is; the spawn lands where its station is. One accept can only write one
     document, so a link across machines refuses here (S0) rather than
     routing halfway. */
  const forwardedSpawn = procedures["sessions.spawn"]
  if (forwardedSpawn !== undefined) {
    procedures["sessions.spawn"] = async (input, execution) => {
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
  for (const name of [
    "sessions.revive",
    "sessions.draw",
    "sessions.archive",
    "sessions.rename",
    "sessions.show",
    "sessions.rest",
    /* The remembered desk lives in the session's own record, so it follows
       the session like every other session-addressed call (DK-08). */
    "sessions.desk",
    /* Mail lives in the recipient's document, so send and the mailbox read
       follow the session like every other session-addressed call. */
    "sessions.send",
    "sessions.messages",
    /* The conversation calls (chat-surface S10): the pi child is the
       hosting daemon's, so every one follows the session. */
    "sessions.prompt",
    "sessions.draft",
    "sessions.fork",
    "sessions.abort",
    "sessions.respond",
    "sessions.configure",
    "sessions.transcript",
    "sessions.agentInfo",
    "sessions.programs",
  ] as const) {
    const local = options.local[name]
    if (local !== undefined) procedures[name] = forwardSession(name, local)
  }

  /* A board is the conversation's, held where the conversation is — but
     the verb names its session as `session`, not `id`, and an agent's is
     implied (and local). */
  const boardSessionOf = (input: unknown): string | undefined =>
    isRecord(input) && typeof input.session === "string" ? input.session : undefined
  for (const name of [
    "board.patch",
    "board.read",
    "boards.archived",
    "boards.delete",
    /* A board's comments live on the board, so they follow it too. */
    "board.comments.list",
    "board.comments.draft",
    "board.comments.send",
    "board.comments.reply",
    "board.comments.resolve",
    "board.comments.delete",
  ] as const) {
    const local = options.local[name]
    if (local === undefined) continue
    procedures[name] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return local(input, execution)
      const sessionId = boardSessionOf(input)
      const target =
        sessionId === undefined
          ? undefined
          : await clientForSession({ id: sessionId })
      return target === undefined
        ? local(input, execution)
        : callRemote(target, name, input, execution)
    }
  }
  /* Presence is a heartbeat on a board somebody is looking at, and a board
     is only ever on a LIVE conversation — so the live owner alone decides
     where it goes; the archives (a remote round trip each) have nothing to
     say about it. */
  for (const name of ["boards.present", "boards.absent"] as const) {
    const local = options.local[name]
    if (local === undefined) continue
    procedures[name] = async (input, execution) => {
      if (execution?.caller?.kind === "agent") return local(input, execution)
      const sessionId = boardSessionOf(input)
      if (sessionId === undefined) return local(input, execution)
      const owner = options.view.sessionOwner(sessionId)
      if (owner.kind === "ambiguous") {
        throw ambiguousSession(sessionId)
      }
      if (owner.kind !== "machine" || owner.machineId === "local") {
        return local(input, execution)
      }
      /* The hosting daemon sees this daemon as the user; the hand's name
         is settled here, where the caller is known (board-presence.ts). */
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
          const representatives = new Map<string, unknown>()
          const unreachable: ArchiveListing["unreachable"] = []
          const representativeIdentities = new Map<string, string>()
          const unidentified: unknown[] = []
          const owners = new Map<string, Map<string, ArchiveOwner>>()
          const collect = (machineId: string, sessions: unknown[]): void => {
            for (const session of sessions) {
              if (!isRecord(session) || typeof session.id !== "string") {
                unidentified.push(session)
                continue
              }
              const representativeIdentity = archiveRepresentativeIdentity(
                machineId,
                session,
              )
              const existingRepresentative = representativeIdentities.get(
                session.id,
              )
              if (
                existingRepresentative === undefined ||
                representativeIdentity < existingRepresentative
              ) {
                representatives.set(session.id, session)
                representativeIdentities.set(
                  session.id,
                  representativeIdentity,
                )
              }
              const claims =
                owners.get(session.id) ?? new Map<string, ArchiveOwner>()
              const identity = archiveOwnerIdentity(machineId, session)
              claims.set(identity, { machineId, identity })
              owners.set(session.id, claims)
            }
          }

          collect(
            "local",
            decodeList(await localArchived(input, execution), "sessions"),
          )
          const machineIds = options.remote
            .machineIds()
            .sort((left, right) => left.localeCompare(right))
          const remoteArchives = await settleInOrder(
            machineIds.map(async (machineId): Promise<unknown[] | undefined> => {
              const client = options.remote.clientForMachine(machineId)
              try {
                if (client === undefined) {
                  throw new MachineUnavailable({ machineId })
                }
                const listing = decodeArchived(
                  await callRemote(
                    { machineId, client },
                    "sessions.archived",
                    input,
                    execution,
                  ),
                )
                unreachable.push(...listing.unreachable)
                return listing.sessions
              } catch (error) {
                /* Unknown claims, not a veto (see `collectArchived`). */
                if (tolerateUnavailable && isMachineUnavailable(error, machineId)) {
                  unreachable.push({ machineId, detail: (error as MachineUnavailable).message })
                  return undefined
                }
                throw error
              }
            }),
          )
          for (let index = 0; index < machineIds.length; index += 1) {
            const archives = remoteArchives[index]
            if (archives !== undefined) collect(machineIds[index]!, archives)
          }

          archivedOwners.clear()
          for (const [sessionId, claims] of owners) {
            archivedOwners.set(
              sessionId,
              [...claims.values()].sort((left, right) =>
                left.identity < right.identity
                  ? -1
                  : left.identity > right.identity
                    ? 1
                    : 0,
              ),
            )
          }
          return { sessions: [...representatives.values(), ...unidentified], unreachable }
        }
  if (localArchived !== undefined) {
    procedures["sessions.archived"] = async (input, execution) =>
      collectArchived!(input, execution, true)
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
      const liveOwner =
        sessionId === undefined
          ? undefined
          : (() => {
              const owner = options.view.sessionOwner(sessionId)
              return owner.kind === "machine" ? owner.machineId : undefined
            })()
      if (
        (sessionId !== undefined &&
          options.view.sessionOwner(sessionId).kind === "ambiguous") ||
        (liveOwner !== undefined && owners !== undefined) ||
        (owners !== undefined && owners.length > 1)
      ) {
        throw ambiguousSession(sessionId!)
      }
      const machineId = liveOwner ?? owners?.[0]?.machineId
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
          decodeDeleteArchived,
        ),
        ...machineIds.map(async (machineId): Promise<DeleteArchivedAnswer> => {
          const client = options.remote.clientForMachine(machineId)
          try {
            if (client === undefined) throw new MachineUnavailable({ machineId })
            return decodeDeleteArchived(
              await callRemote(
                { machineId, client },
                "sessions.deleteArchived",
                input,
                execution,
              ),
            )
          } catch (error) {
            if (!isMachineUnavailable(error, machineId)) throw error
            return {
              deleted: 0,
              skipped: 0,
              unreachable: [
                { machineId, detail: (error as MachineUnavailable).message },
              ],
            }
          }
        }),
      ])
      return answers.reduce<DeleteArchivedAnswer>(
        (total, answer) => ({
          deleted: total.deleted + answer.deleted,
          skipped: total.skipped + answer.skipped,
          unreachable: [...total.unreachable, ...answer.unreachable],
        }),
        { deleted: 0, skipped: 0, unreachable: [] },
      )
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
      if (execution?.caller?.kind === "agent") return localTools(input, execution)
      const tools = decodeList(await localTools(input, execution), "tools")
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

  /* Per-host settings (credentials, agent policy, accounts) are asked of
     every machine: each answers for itself, a remote host is never the
     reader's local one, and a machine that cannot answer is NAMED beside
     the hosts that could (h8). `agents.configure` rides the same fan: the
     policy lives in each hosting daemon's document. */
  const acrossMachines = <Host extends { readonly local: boolean }>(
    name: string,
    decode: (value: unknown) => { readonly hosts: readonly Host[]; readonly unreachable: readonly MachineUnreachable[] },
  ): void => {
    const local = options.local[name]
    if (local === undefined) return
    procedures[name] = async (input, execution) => {
      const here = decode(await local(input, execution))
      if (execution?.caller?.kind === "agent") return here
      const machineIds = options.remote.machineIds().sort((left, right) => left.localeCompare(right))
      const answers = await settleInOrder(
        machineIds.map(async (machineId) => {
          try {
            const answer = decode(
              await callRemote({ machineId, client: options.remote.clientForMachine(machineId) }, name, input, execution),
            )
            return { hosts: answer.hosts.map((host) => ({ ...host, local: false })), unreachable: answer.unreachable }
          } catch (error) {
            return { hosts: [], unreachable: [{ machineId, detail: messageOf(error) }] }
          }
        }),
      )
      return {
        hosts: [...here.hosts, ...answers.flatMap((answer) => answer.hosts)],
        unreachable: [...here.unreachable, ...answers.flatMap((answer) => answer.unreachable)],
      }
    }
  }
  acrossMachines("credentials.list", decodeCredentialListing)
  acrossMachines("agents.policy", decodeAgentPolicyListing)
  acrossMachines("agents.configure", decodeAgentPolicyConfigured)
  acrossMachines("accounts.list", decodeAgentAccountListing)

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
      if (
        stationId === undefined ||
        fingerprint === undefined ||
        machineId === undefined
      ) {
        return localReload(input, execution)
      }
      try {
        const invocationId = invocationIdOf(execution)
        return await options.remote.activate(
          stationId,
          fingerprint,
          invocationId,
        )
      } catch (error) {
        if (
          invocationIdOf(execution) !== undefined &&
          isMachineUnavailable(error, machineId)
        ) {
          throw new ProcedureInfrastructureFailure(messageOf(error))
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
      const client = options.remote.clientForStation(stationId)
      if (client === undefined) {
        return async () => {
          throw new MachineUnavailable({ machineId: owner.machineId })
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
