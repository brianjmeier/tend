/**
 * Sessions (§5): spawn, kill, revive — the verbs, the credential, and the
 * poll that keeps `alive` honest.
 *
 * The host knows terminals only through the §10 interface, and it reaches
 * an instance through a registry hosting fills at activation: a context's
 * declared adapter is registered under its id, and remembered under its
 * `Terminal.id` too, so a session can outlive its context's code (§11 keeps
 * the record; the daemon-lifetime instance keeps the reach). A session
 * whose adapter is gone entirely — user-written, daemon restarted, context
 * removed — keeps its last-known facts and answers verbs with the one
 * honest sentence there is.
 *
 * The credential (§5): every spawn injects `TEND_SOCKET` and a fresh
 * `TEND_SESSION_TOKEN` into the terminal's environment. The token is
 * minted at spawn and re-minted at revive, lives in the state document,
 * and never appears in the *recorded* launch — the record is the author's
 * launch verbatim, so a revive re-runs exactly what was asked and injects
 * fresh credentials on top.
 *
 * Scope rides the verbs (§5): a context's verbs reach its own sessions; the
 * user's reach every session. Both are this one implementation behind two
 * facades — same writer, same rules, different walls.
 *
 * `adapter-failing` is this host's condition: a failing adapter call lands
 * it on the owning context's frame, and the next call that succeeds takes
 * it back off (§7's re-derivation: the condition ended).
 */

import { narrateCondition } from "./condition-narration"
import type { ContextDefaults, ContextRecord } from "./state-document"
import { hasExactKeys, isRecord } from "./wire-vocabulary"
import { createProgramAdapterPathPolicy } from "./program-adapters/source"
import { createSessionMail, type SessionMail } from "./session-mail"
import {
  createSessionBoards,
  linkShapeInDocument,
  validateSpawnLink,
  type SessionBoards,
} from "./session-boards"
import { createBoardPresence, type BoardPresence } from "./board-presence"
import type {
  RunRecord,
  SessionRecord,
  StateDocument,
} from "./state-document"
import type { StateWriter } from "./state-writer"
import { clampDetail, realTimers, type Timers } from "./loop-host"
import {
  toJsonPaint,
  type MutationLease,
  type SessionVerbs,
} from "./tend-handle"
import type {
  SpawnLink,
  AgentProgram,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationPromptInput,
  ConversationRespondInput,
  ConversationResponse,
  ConversationSpawnDetails,
  ConversationTranscriptAnswer,
  Launch,
  RetirableTerminalSpawn,
  UploadedFile,
  SessionRemovalReason,
  Terminal,
} from "./tend/index"
import { decodeTendToolInput } from "./tend/index"
import {
  summarizeConversation,
  type ConversationState,
} from "./conversation/conversation-state"
import type { ConversationTranscriptFacts } from "./conversation/conversation-host"

const LOCAL_MACHINE_ID = "local"

const ALIVE_POLL_MS = 2_000
const ALIVE_POLL_CONCURRENCY = 8
const ADAPTER_CALL_TIMEOUT_MS = 5_000
const ORPHAN_CLEANUP_CAPACITY = 64
const ORPHAN_CLEANUP_MAX_ATTEMPTS = 4
const ADAPTER_CALL_TIMEOUT_MESSAGE =
  "The terminal adapter did not answer within 5 seconds."
/** §6's bound on one lifecycle hook invocation. A hook that runs longer has
 *  stopped being an answer; the verb refuses and stays retryable. Exported
 *  because a forwarded archive, kill or restore must outlive it. */
export const SESSION_LIFECYCLE_HOOK_TIMEOUT_MS = 60_000
const LIFECYCLE_HOOK_TIMEOUT_MESSAGE =
  "the hook did not answer within 60 seconds"

/* The explicit annotation lets a `speakably(...)` branch end control flow
   for the checker — the guards after it narrow on their own. */
const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

/** The union the tool-schema subset cannot spell: exactly one of `keys`
 *  present, or the refusal. Answers which one. */
const exactlyOneOf = <Key extends string>(
  record: Record<string, unknown>,
  keys: readonly Key[],
  refusal: string,
): Key => {
  const present = keys.filter((key) => Object.hasOwn(record, key))
  if (present.length !== 1) speakably(refusal)
  return present[0]!
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const mapConcurrent = async <Item, Result>(
  items: readonly Item[],
  concurrency: number,
  visit: (item: Item) => Promise<Result>,
): Promise<Result[]> => {
  let cursor = 0
  const results = new Array<Result>(items.length)
  const worker = async (): Promise<void> => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await visit(items[index]!)
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, items.length) },
      () => worker(),
    ),
  )
  return results
}

/** The context-side SDK uses the same advertised contract as the wire. */
/** What a spawn asks for, discriminated: a terminal launch, or a
 *  conversation on the context's declared agent program. */
type SpawnInput = (
  | { kind: "terminal"; displayName: string; launch: Launch }
  | {
      kind: "conversation"
      displayName: string
      conversation: ConversationSpawnDetails
    }
) & { link?: SpawnLink; parent?: string }

const validateSpawnInput = (input: unknown): SpawnInput => {
  const decoded = decodeTendToolInput(
    "sessions.spawn",
    input as Record<string, unknown>,
    ["contextId"],
  )
  const kind = exactlyOneOf(
    decoded,
    ["launch", "conversation"],
    "sessions.spawn takes exactly one of launch or conversation.",
  )
  const displayName = decoded.displayName as string
  const link = decoded.link === undefined ? {} : { link: decoded.link as SpawnLink }
  const parent = decoded.parent === undefined ? {} : { parent: decoded.parent as string }
  return kind === "launch"
    ? { kind: "terminal", displayName, launch: decoded.launch as Launch, ...link, ...parent }
    : {
        kind: "conversation",
        displayName,
        conversation: decoded.conversation as ConversationSpawnDetails,
        ...link,
        ...parent,
      }
}

export type ContextDefaultsChange = {
  model: { provider: string; modelId: string } | null
}

export type UserSessionVerbs = {
  spawnInto(
    contextId: string,
    input:
      | { displayName: string; launch: Launch; link?: SpawnLink; parent?: string }
      | { displayName: string; conversation: ConversationSpawnDetails; link?: SpawnLink; parent?: string },
  ): Promise<{ id: string }>
  kill(id: string): Promise<void>
  revive(id: string): Promise<void>
  move(id: string, contextId: string): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<{ deleted: number; skipped: number }>
  rename(id: string, displayName: string): Promise<void>
  /** The user's card draw lands in the context slot (§5). */
  draw(id: string, card: unknown): Promise<void>
  /** The Session-history drawer's read: the archived records. */
  archived(): Array<{ contextId: string; id: string; displayName: string }>
  prompt(input: ConversationPromptInput): Promise<void>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  abort(id: string): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  /** The user's defaults on a context: what its new conversations wear
   *  when the spawn names nothing. `model: null` clears the default. */
  configureContext(
    contextId: string,
    change: ContextDefaultsChange,
  ): Promise<void>
  transcript(input: { id: string }): Promise<ConversationTranscriptAnswer>
  agentInfo(input: { id: string }): Promise<ConversationAgentInfoAnswer>
}

export type AgentIdentity = {
  sessionId: string
  contextId: string
}

/** Ephemeral process-start identity. Its barrier always resolves and only
 *  means startup either became durable or was conclusively abandoned. */
export type StartingAgentIdentity = AgentIdentity & {
  readonly publication: Promise<void>
}

export type AgentSessionVerbs = {
  archive(): Promise<void>
  draw(card: unknown): Promise<void>
}

/** What move, arrival and the session lifecycle hooks need from hosting —
 *  wired by the daemon entry. */
export type HostingPort = {
  /** The destination's declared facts, when it is running. `agent` is the
   *  declared agent program's id — conversation move legality's half. */
  declaredFacts(
    contextId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  /** The context's declared agent program object, for conversation spawns.
   *  Live from the activation — a conversation spawns only into a running
   *  context, and a revive re-runs the recorded launch without this. */
  agentProgram(contextId: string): AgentProgram | undefined
  /** Fire the destination's arrival (§6) — after the move commits. */
  runArrival(
    contextId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
  /** Whether this context's activation declares a `sessionLifecycle`
   *  section (§6). Spawn records the owner only when it does. */
  declaresSessionLifecycle(contextId: string): boolean
  /** The owner's `remove` hook: dispatched after terminal custody stops and
   *  before archive or kill commits. Resolves when the hook resolves. */
  runSessionRemoval(
    contextId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
  ): Promise<void>
  /** The owner's `restore` hook: dispatched before the archived record
   *  returns to the board. */
  runSessionRestore(
    contextId: string,
    session: { id: string; displayName: string },
  ): Promise<void>
}

/** What the conversation host owes the session verbs (chat-surface §5):
 *  custody by session id, walls stay here. Wired like HostingPort so the
 *  two hosts share the writer without importing each other's insides. */
export type ConversationCustody = {
  spawnInto(
    contextId: string,
    input: {
      displayName: string
      program: AgentProgram
      prompt?: string
      cwd?: string
      env?: Record<string, string>
      lifecycleOwner?: { contextId: string }
      /** Runs inside the record commit — the lease's recheck. */
      guard?: () => void
      /** The whiteboard shape the new session stands for (Q13), written in
       *  the record's own commit and taken back with it. */
      link?: SpawnLink
    },
  ): Promise<{ id: string }>
  kill(
    id: string,
    options?: {
      /** Runs inside the removal commit with the record as it stands. */
      guard?: (record: SessionRecord, ownerContextId: string) => void
    },
  ): Promise<void>
  revive(id: string): Promise<void>
  /** Archive's half: stop the child, keep the record, mark it resting. */
  rest(id: string): Promise<void>
  /** Permanent archive cleanup: transcript and per-session attachments. */
  deleteArchived(id: string, sessionFile: string): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      mode?: "steer" | "followUp"
    },
  ): Promise<void>
  draft(id: string, draft: string): Promise<void>
  fork(id: string, entryId: string): Promise<ConversationForkAnswer>
  abort(id: string): Promise<void>
  respond(
    id: string,
    requestId: string,
    response: ConversationResponse,
  ): Promise<void>
  configure(
    id: string,
    change:
      | { model: { provider: string; modelId: string } }
      | { thinkingLevel: string }
      | { compact: true },
  ): Promise<void>
  agentInfo(id: string): Promise<ConversationAgentInfoAnswer>
  transcript(id: string): ConversationState | undefined
  /** The durable transcript off the session file (D5), for resting reads. */
  readRestingTranscript(sessionFile: string): Promise<ConversationTranscriptFacts>
}

export type AdapterRegistryUpdate = {
  readonly removeContextIds: readonly string[]
  readonly replacements: readonly {
    readonly contextId: string
    readonly terminal: Terminal
  }[]
}

export type PreparedAdapterRegistry = {
  /** A precomputed Map swap. No validation, callbacks, or user code. */
  commit(): void
}

export type SessionHost = {
  /** Mail (§5): the one send and the two reads, for every caller alike —
   *  the wire scopes them by identity, never by a second implementation. */
  mail: SessionMail
  /** Boards: the one patch, for every caller alike — scoped by identity in
   *  the same place mail is. */
  boards: SessionBoards
  /** Presence: who is looking at which board — a person's heartbeat,
   *  written to the document only when the set of hands changes. */
  presence: BoardPresence
  /** Hosting's surface for move legality and arrivals. */
  wireHosting(port: HostingPort): void
  /** The conversation host's custody, wired at boot like hosting is. */
  wireConversations(custody: ConversationCustody): void
  /** §7's read procedure: the AttachCommand take-over runs, from the
   *  session's own recorded terminal. */
  attachCommandFor(id: string): { argv: string[]; env?: Record<string, string> }
  /** The context-scoped implementation the tend handle delegates to. */
  verbsFor(contextId: string, lease?: MutationLease): SessionVerbs
  /** The user's reach: every verb on every context (§5). */
  userVerbs(): UserSessionVerbs
  /** Resolve a credential from the durable current document. Archived and
   *  superseded tokens have no identity. */
  resolveAgent(token: string): AgentIdentity | undefined
  /** Resolve only a process-start credential that has not finished durable
   *  publication. This internal seam grants discovery, never mutation. */
  resolveStartingAgent(token: string): StartingAgentIdentity | undefined
  /** The direct reach routed from the daemon's final identity read. Each
   *  write rechecks the token against the current record. Current context is
   *  routing data for tools and actions, never self-write authority. */
  agentVerbs(sessionId: string, token: string): AgentSessionVerbs
  /** Hosting calls this at activation; the instance is remembered by
   *  Terminal.id too, so sessions outlive their context's code. */
  registerAdapter(contextId: string, terminal: Terminal): void
  unregisterAdapter(contextId: string): void
  /** Prepare every registry mutation before a state document is persisted. */
  prepareAdapterRegistry(
    update: AdapterRegistryUpdate,
    document?: StateDocument,
  ): PreparedAdapterRegistry
  /** One alive pass — the poll's tick, and boot reconciliation's whole. */
  pollOnce(): Promise<void>
  /** The poll on its own tick (seconds, not configurable). */
  startPolling(): void
  stop(): Promise<void>
}

export const createSessionHost = (options: {
  writer: StateWriter
  socketPath: string
  /** `local` on the user's computer; canonical user@hostname on a remotely
   *  provisioned daemon. The launcher derives and pins it. */
  machineId?: string
  timers?: Timers
  /** Internal lifecycle seams: production uses the finite defaults; tests
   *  lower them to exercise capacity and exhaustion without spawning dozens
   *  of fake processes. */
  orphanCleanupCapacity?: number
  orphanCleanupMaxAttempts?: number
  /** Private daemon-owned Pi shim placement. It changes only the launch
   *  environment handed to a terminal; the authored launch remains durable. */
  programAdapterBinDirectory?: string
  /** Test seam for the daemon process PATH inherited by a launch. */
  inheritedPath?: string
}): SessionHost => {
  const { writer, socketPath } = options
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const timers = options.timers ?? realTimers
  const mail = createSessionMail({
    writer,
    timers,
    /* The closure runs only after createSessionHost has finished installing
       its lifecycle implementation below. */
    wake: (id) => reviveSession(id),
  })
  const boards = createSessionBoards({ writer })
  const presence = createBoardPresence({ writer, timers })
  let byContext = new Map<string, Terminal>()
  let byTerminalId = new Map<string, Terminal>()
  let hostingPort: HostingPort | undefined
  let conversationCustody: ConversationCustody | undefined
  let pollTimer: unknown
  let stopped = false
  let inFlightPoll: Promise<void> | null = null
  let stopPromise: Promise<void> | null = null
  const startingAgents = new Map<
    string,
    {
      readonly identity: StartingAgentIdentity
      phase: "result" | "committing"
      settle(): void
    }
  >()
  const programAdapterPaths =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const inheritedPath = options.inheritedPath ?? process.env.PATH

  const assertProcessAdmissionOpen = (): void => {
    if (stopped) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
  }

  const beginStartingAgent = (
    token: string,
    identity: AgentIdentity,
  ): void => {
    let resolvePublication!: () => void
    const publication = new Promise<void>((resolve) => {
      resolvePublication = resolve
    })
    const starting = {
      identity: { ...identity, publication },
      phase: "result" as const,
      /* Idempotent without a flag: the identity-guarded delete runs once,
         and resolving a settled promise is already a no-op. */
      settle: () => {
        if (startingAgents.get(token) === starting) startingAgents.delete(token)
        resolvePublication()
      },
    }
    startingAgents.set(token, starting)
  }

  const settleStartingAgent = (token: string): void => {
    startingAgents.get(token)?.settle()
  }

  const beginStartingAgentCommit = (token: string): void => {
    const starting = startingAgents.get(token)
    if (starting === undefined || starting.phase !== "result") {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    starting.phase = "committing"
  }

  /** Registry reach lasts only while a running context or durable session
   *  record can still name the adapter. In-flight calls retain their own
   *  local reference until completion. */
  const referencedTerminalIds = (
    document: StateDocument,
    contextAdapters: ReadonlyMap<string, Terminal>,
  ): Set<string> => {
    const referenced = new Set(
      [...contextAdapters.values()].map((terminal) => terminal.id),
    )
    for (const context of document.contexts) {
      for (const session of context.sessions) referenced.add(session.terminal)
    }
    for (const entry of document.archived) {
      referenced.add(entry.session.terminal)
    }
    return referenced
  }

  const pruneAdapterRegistry = (): void => {
    const referenced = referencedTerminalIds(writer.current(), byContext)
    for (const terminalId of byTerminalId.keys()) {
      if (!referenced.has(terminalId)) byTerminalId.delete(terminalId)
    }
  }

  const prepareAdapterRegistry = (
    update: AdapterRegistryUpdate,
    document: StateDocument = writer.current(),
  ): PreparedAdapterRegistry => {
    const nextByContext = new Map(byContext)
    const nextByTerminalId = new Map(byTerminalId)
    for (const contextId of update.removeContextIds) {
      nextByContext.delete(contextId)
    }
    for (const replacement of update.replacements) {
      nextByContext.set(replacement.contextId, replacement.terminal)
      nextByTerminalId.set(replacement.terminal.id, replacement.terminal)
    }

    const referenced = referencedTerminalIds(document, nextByContext)
    for (const terminalId of nextByTerminalId.keys()) {
      if (!referenced.has(terminalId)) nextByTerminalId.delete(terminalId)
    }

    return {
      commit: () => {
        byContext = nextByContext
        byTerminalId = nextByTerminalId
      },
    }
  }

  /** The session and its owner, or the one refusal every verb answers alike. */
  const requireSession = (
    id: string,
  ): { contextId: string; session: SessionRecord } => {
    for (const context of writer.current().contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { contextId: context.id, session }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  /** §5's wall: a context reaches only its own sessions; the user (no
   *  withinContextId) reaches every one. The clause is the verb's own law. */
  const requireOwnership = (
    id: string,
    ownerContextId: string,
    withinContextId: string | undefined,
    clause: string,
  ): void => {
    if (withinContextId !== undefined && ownerContextId !== withinContextId) {
      speakably(`The session "${id}" belongs to "${ownerContextId}" — ${clause}.`)
    }
  }

  type SessionIncarnation = Pick<
    SessionRecord,
    "terminalSessionId" | "alive"
  >

  const incarnationOf = (session: SessionRecord): SessionIncarnation => ({
    terminalSessionId: session.terminalSessionId,
    alive: session.alive,
  })

  const isIncarnation = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean =>
    session.terminalSessionId === expected.terminalSessionId &&
    session.alive === expected.alive

  /** Kill and archive judge one notch wider: their own adapter.kill races
   *  the alive-poll, so a record still wearing the judged terminalSessionId
   *  but freshly dead is the verb's own fact converged — the terminal
   *  session is gone either way. A changed terminalSessionId still refuses:
   *  that is a revive this commit never judged. */
  const isIncarnationOrItsDeath = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean =>
    session.terminalSessionId === expected.terminalSessionId &&
    (session.alive === expected.alive || (expected.alive && !session.alive))

  /** §5's move wall, judged twice — at the precheck and again inside the
   *  commit, one implementation so the two can never disagree. A
   *  conversation's home is its machine and agent program; a terminal
   *  session's, its machine and terminal (chat-surface §5). */
  const requireLikeHomes = (
    id: string,
    session: SessionRecord,
    targetContextId: string,
    destination: { machine: string; terminal: string; agent?: string },
  ): void => {
    if (session.run?.kind === "conversation") {
      if (
        destination.machine !== session.machine ||
        destination.agent !== session.run.program
      ) {
        speakably(
          `The session "${id}" is a conversation on ${session.machine}/${session.run.program}; ` +
            `"${targetContextId}" declares ${destination.machine}/${destination.agent ?? "no agent"} — ` +
            `a conversation moves only between contexts declaring the same machine and agent program.`,
        )
      }
      return
    }
    if (
      destination.machine !== session.machine ||
      destination.terminal !== session.terminal
    ) {
      speakably(
        `The session "${id}" lives on ${session.machine}/${session.terminal}; ` +
          `"${targetContextId}" declares ${destination.machine}/${destination.terminal} — ` +
          `a move is legal only between contexts declaring the same machine and terminal.`,
      )
    }
  }

  /** Move's width: ownership never judges `alive` — §5 keeps a dead session
   *  owned and movable — but a revive mid-move re-spawns under a new
   *  terminalSessionId, a world the commit never judged. */
  const isSameTerminalIncarnation = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean => session.terminalSessionId === expected.terminalSessionId

  /** The record as it stands at commit, or the refusal when it left the
   *  board while the verb was queued. Rename and the card draw need no
   *  more: they touch neither the terminal nor `alive`, so identity — with
   *  the ownership wall re-checked beside this — is their whole width. */
  const requireSessionAtCommit = (
    document: StateDocument,
    id: string,
    refusal: string,
  ): { contextId: string; session: SessionRecord } => {
    for (const context of document.contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { contextId: context.id, session }
    }
    return speakably(refusal)
  }

  /** The session as it stands at commit — refused unless it still wears the
   *  incarnation the caller judged before awaiting external work. `matches`
   *  is the verb's CAS width over {terminalSessionId, alive}: revive demands
   *  both exactly; kill and archive tolerate the one convergent drift; move
   *  pins the terminalSessionId alone. */
  const requireCurrentIncarnation = (
    document: StateDocument,
    id: string,
    expected: SessionIncarnation,
    refusal: string,
    matches: (
      session: SessionRecord,
      expected: SessionIncarnation,
    ) => boolean = isIncarnation,
  ): { contextId: string; session: SessionRecord } => {
    const found = requireSessionAtCommit(document, id, refusal)
    if (!matches(found.session, expected)) speakably(refusal)
    return found
  }

  const adapterFor = (
    contextId: string,
    terminalId: string,
  ): Terminal | undefined => {
    /* The context's registered adapter answers only for sessions recorded
       in ITS universe: a context reloaded onto a different terminal must
       not answer its old sessions' verbs from the wrong one — the recorded
       Terminal.id is the arbiter, the instance registry just the reach. */
    const contextAdapter = byContext.get(contextId)
    if (contextAdapter?.id === terminalId) return contextAdapter
    return byTerminalId.get(terminalId)
  }

  const mintToken = (): string => crypto.randomUUID().replaceAll("-", "")

  // -------------------------------------------------------------------------
  // Conversations (chat-surface §5): the walls live here, the custody in the
  // conversation host. Every arm is the same three moves — find the session,
  // judge the wall, delegate by id.
  // -------------------------------------------------------------------------

  const conversationsOr = (): ConversationCustody => {
    if (conversationCustody === undefined) {
      speakably("Conversations are not available on this daemon.")
    }
    return conversationCustody
  }

  /** The wall every conversation verb shares: the session exists, the caller
   *  reaches it, and it is a conversation. */
  const requireOwnedConversation = (
    id: string,
    withinContextId: string | undefined,
    clause: string,
  ): {
    contextId: string
    session: SessionRecord
    run: Extract<RunRecord, { kind: "conversation" }>
  } => {
    const found = requireSession(id)
    requireOwnership(id, found.contextId, withinContextId, clause)
    if (found.session.run?.kind !== "conversation") {
      speakably(`The session "${id}" is not a conversation.`)
    }
    return { ...found, run: found.session.run }
  }

  const conversationPrompt = async (
    input: ConversationPromptInput,
    withinContextId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context prompts only its own sessions",
    )
    await conversationsOr().prompt(input.id, {
      message: input.message,
      ...(input.attachments === undefined
        ? {}
        : { attachments: input.attachments }),
      ...(input.mode === undefined ? {} : { mode: input.mode }),
    })
  }

  const conversationDraft = async (
    input: ConversationDraftInput,
    withinContextId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context edits only its own sessions' drafts",
    )
    await conversationsOr().draft(input.id, input.draft)
  }

  const conversationFork = async (
    input: ConversationForkInput,
    withinContextId?: string,
  ): Promise<ConversationForkAnswer> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context forks only its own sessions",
    )
    return conversationsOr().fork(input.id, input.entryId)
  }

  const conversationAbort = async (
    id: string,
    withinContextId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      id,
      withinContextId,
      "a context aborts only its own sessions",
    )
    await conversationsOr().abort(id)
  }

  const conversationRespond = async (
    input: ConversationRespondInput,
    withinContextId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context answers only its own sessions' dialogs",
    )
    const response = input.response as Record<string, unknown>
    const REFUSAL =
      "A dialog response is exactly one of: {value}, {confirmed: boolean}, or {cancelled: true}."
    const shape = exactlyOneOf(
      response,
      ["value", "confirmed", "cancelled"] as const,
      REFUSAL,
    )
    if (
      Object.keys(response).length !== 1 ||
      (shape === "confirmed" && typeof response.confirmed !== "boolean") ||
      (shape === "cancelled" && response.cancelled !== true)
    ) {
      speakably(REFUSAL)
    }
    await conversationsOr().respond(
      input.id,
      input.requestId,
      input.response,
    )
  }

  const conversationConfigure = async (
    input: ConversationConfigureInput,
    withinContextId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context configures only its own sessions",
    )
    /* Decision D2: exactly one change per call, so a stored invocation
       answer always corresponds to one gesture. */
    const change = exactlyOneOf(
      input as unknown as Record<string, unknown>,
      ["model", "thinkingLevel", "compact"] as const,
      "sessions.configure takes exactly one of model, thinkingLevel, or compact.",
    )
    if (change === "compact" && input.compact !== true) {
      speakably("compact must be true — omit it to change nothing.")
    }
    await conversationsOr().configure(
      input.id,
      change === "model"
        ? { model: input.model! }
        : change === "thinkingLevel"
          ? { thinkingLevel: input.thinkingLevel! }
          : { compact: true },
    )
  }

  const conversationTranscript = async (
    input: { id: string },
    withinContextId?: string,
  ): Promise<ConversationTranscriptAnswer> => {
    const { run } = requireOwnedConversation(
      input.id,
      withinContextId,
      "a context reads only its own sessions",
    )
    const state = conversationCustody?.transcript(input.id)
    if (state !== undefined) {
      const summary = summarizeConversation(state)
      return {
        epoch: state.epoch,
        revision: state.revision,
        status: summary.status,
        held: true,
        items: state.messages,
        messageEntryIds: state.messageEntryIds,
        forkMessages: state.forkMessages,
        pendingRequests: state.pendingRequests,
        statusLines: state.statusLines,
        model: state.model,
        thinkingLevel: state.thinkingLevel,
        stats: state.stats,
        draft: state.draft,
      }
    }
    /* After a daemon restart nothing lives in memory — but the session
       file is the durable transcript (decision D5): read it whole, no
       model call, no child. `held` stays false: this is the record's word,
       not a live child's. */
    const facts =
      conversationCustody === undefined
        ? { messages: [], messageEntryIds: [], forkMessages: [] }
        : await conversationCustody.readRestingTranscript(run.sessionFile)
    return {
      epoch: run.summary.epoch,
      revision: run.summary.revision,
      status: run.summary.status,
      held: false,
      items: facts.messages,
      messageEntryIds: facts.messageEntryIds,
      forkMessages: facts.forkMessages,
      pendingRequests: [],
      statusLines: {},
      model: run.summary.model ?? null,
      thinkingLevel: null,
      stats: null,
      draft: run.draft ?? "",
    }
  }

  const conversationAgentInfo = async (
    input: { id: string },
    withinContextId?: string,
  ): Promise<ConversationAgentInfoAnswer> => {
    requireOwnedConversation(
      input.id,
      withinContextId,
      "a context reads only its own sessions",
    )
    return conversationsOr().agentInfo(input.id)
  }

  /** The credential, laid over the recorded launch: minted at spawn,
   *  re-minted at revive, never part of the record itself. */
  const withCredential = (launch: Launch, token: string): Launch => ({
    ...launch,
    env: {
      ...launch.env,
      ...(programAdapterPaths === undefined
        ? {}
        : programAdapterPaths.environmentFor(launch.env?.PATH ?? inheritedPath)),
      TEND_SOCKET: socketPath,
      TEND_SESSION_TOKEN: token,
    },
  })

  /** This host's own kind on the shared condition list — nobody else's. */
  const narrateAdapter = (
    contextId: string,
    failure: string | null,
    lease?: MutationLease,
  ) =>
    narrateCondition(
      writer,
      contextId,
      "adapter-failing",
      failure,
      lease?.assertLive,
    )

  /** Bound every asynchronous Terminal seam. A call that answers after its
   *  caller timed out still gets reconciled when the verb supplied a
   *  compensation — especially spawn/revive, whose late process would
   *  otherwise be orphaned beyond the state document. */
  const timedAdapterCall = async <Result>(
    call: () => Promise<Result>,
    options: {
      compensateLate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    const pending = Promise.resolve().then(call)
    const timeout = new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    let timeoutHandle: unknown
    try {
      return await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = timers.setTimeout(
            () => reject(timeout),
            ADAPTER_CALL_TIMEOUT_MS,
          )
        }),
      ])
    } catch (error) {
      if (error === timeout) {
        void pending
          .then(
            (result) => options.compensateLate?.(result),
            (lateError) => {
              console.error(
                "[tend] a retired adapter call failed:",
                messageOf(lateError),
              )
            },
          )
          .catch((cleanupError) => {
            console.error(
              "[tend] a retired adapter call could not be reconciled:",
              messageOf(cleanupError),
            )
          })
      }
      throw error
    } finally {
      if (timeoutHandle !== undefined) timers.clearTimeout(timeoutHandle)
    }
  }

  type OrphanCleanup = {
    readonly terminal: Terminal
    readonly terminalSessionId: string
    attempts: number
    nextAttemptPoll: number
    exhausted: boolean
    lastFailure?: unknown
    inFlight?: Promise<void>
  }
  /** A terminal process born outside an accepted document remains a named
   *  reconciliation obligation until one bounded kill succeeds. Polling
   *  retries it; no individual cleanup can hold a verb or poll forever. */
  const orphanCleanupCapacity =
    Math.max(
      1,
      Math.trunc(
        options.orphanCleanupCapacity ?? ORPHAN_CLEANUP_CAPACITY,
      ),
    )
  const orphanCleanupMaxAttempts =
    Math.max(
      1,
      Math.trunc(
        options.orphanCleanupMaxAttempts ?? ORPHAN_CLEANUP_MAX_ATTEMPTS,
      ),
    )
  const orphanCleanups = new Map<Terminal, Map<string, OrphanCleanup>>()
  let orphanCleanupCount = 0
  let cleanupReservations = 0
  let cleanupPoll = 0

  const cleanupObligations = (): OrphanCleanup[] =>
    [...orphanCleanups.values()].flatMap((bySessionId) => [
      ...bySessionId.values(),
    ])

  const getOrphanCleanup = (
    terminal: Terminal,
    terminalSessionId: string,
  ): OrphanCleanup => {
    let bySessionId = orphanCleanups.get(terminal)
    if (bySessionId === undefined) {
      bySessionId = new Map()
      orphanCleanups.set(terminal, bySessionId)
    }
    let obligation = bySessionId.get(terminalSessionId)
    if (obligation === undefined) {
      obligation = {
        terminal,
        terminalSessionId,
        attempts: 0,
        nextAttemptPoll: cleanupPoll,
        exhausted: false,
      }
      bySessionId.set(terminalSessionId, obligation)
      orphanCleanupCount += 1
    }
    return obligation
  }

  const removeOrphanCleanup = (obligation: OrphanCleanup): void => {
    const bySessionId = orphanCleanups.get(obligation.terminal)
    if (bySessionId?.get(obligation.terminalSessionId) !== obligation) return
    bySessionId.delete(obligation.terminalSessionId)
    if (bySessionId.size === 0) orphanCleanups.delete(obligation.terminal)
    orphanCleanupCount -= 1
  }

  type CleanupAttempt =
    | { readonly ok: true }
    | { readonly ok: false; readonly error: unknown }

  const attemptOrphanCleanup = async (
    obligation: OrphanCleanup,
    mode: "initial" | "routine" | "capacity" | "shutdown",
  ): Promise<CleanupAttempt> => {
    if (obligation.inFlight !== undefined) {
      await obligation.inFlight
      return orphanCleanups
        .get(obligation.terminal)
        ?.get(obligation.terminalSessionId) === obligation
        ? { ok: false, error: obligation.lastFailure }
        : { ok: true }
    }
    if (
      mode === "routine" &&
      (obligation.exhausted || cleanupPoll < obligation.nextAttemptPoll)
    ) {
      return { ok: false, error: obligation.lastFailure }
    }

    let result: CleanupAttempt = { ok: true }
    const attempt = (async () => {
      if (mode === "initial" || mode === "routine") {
        obligation.attempts += 1
      }
      try {
        await timedAdapterCall(() =>
          obligation.terminal.kill(obligation.terminalSessionId),
        )
        removeOrphanCleanup(obligation)
      } catch (error) {
        obligation.lastFailure = error
        if (mode === "initial" || mode === "routine") {
          obligation.exhausted =
            obligation.attempts >= orphanCleanupMaxAttempts
          if (!obligation.exhausted) {
            obligation.nextAttemptPoll =
              cleanupPoll + 2 ** (obligation.attempts - 1)
          }
        }
        result = { ok: false, error }
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          obligation.terminal.id,
          obligation.terminalSessionId,
          messageOf(error),
        )
      }
    })()
    obligation.inFlight = attempt.finally(() => {
      obligation.inFlight = undefined
    })
    await obligation.inFlight
    return result
  }

  /** Reserve room for the one external process a spawn/revive may create.
   *  At capacity, one exact retained obligation gets a fresh bounded attempt;
   *  its own adapter error is the refusal if no slot opens. */
  const reserveCleanupCapacity = async (): Promise<() => void> => {
    if (orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
      const retained = cleanupObligations()[0]
      if (retained === undefined) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
      const result = await attemptOrphanCleanup(retained, "capacity")
      if (!result.ok && orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
        throw new Error(messageOf(result.error))
      }
    }
    if (orphanCleanupCount + cleanupReservations >= orphanCleanupCapacity) {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    cleanupReservations += 1
    let released = false
    return () => {
      if (released) return
      released = true
      cleanupReservations -= 1
    }
  }

  /** Run one adapter call under the frame contract: failure narrates and
   *  rethrows speakably; success clears the narration. */
  const throughAdapter = async <Result>(
    contextId: string,
    call: () => Promise<Result>,
    options: {
      lease?: MutationLease
      compensate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    let result: Result
    try {
      result = await timedAdapterCall(call, {
        compensateLate: options.compensate,
      })
    } catch (error) {
      try {
        options.lease?.assertLive()
      } catch (leaseError) {
        /* The frame belongs to the living activation, but the adapter's own
           complaint must still land somewhere before the lease error buries
           it — the console is that somewhere. */
        console.error("[tend] a retired adapter call failed:", messageOf(error))
        throw leaseError
      }
      await narrateAdapter(
        contextId,
        clampDetail(messageOf(error), "The adapter call failed."),
        options.lease,
      )
      throw new Error(messageOf(error))
    }
    try {
      options.lease?.assertLive()
      await narrateAdapter(contextId, null, options.lease)
      return result
    } catch (error) {
      await options.compensate?.(result).catch((cleanupError) => {
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          cleanupError,
        )
      })
      throw error
    }
  }

  type OwnedTerminalSpawn = {
    readonly terminal: Terminal
    readonly operation: RetirableTerminalSpawn
    readonly releaseCleanupCapacity: () => void
    readonly lifecycle: Promise<void>
    settleLifecycle(): void
    phase: "result" | "committing" | "retiring" | "retirement-failed" | "accepted"
    terminalSessionId?: string
    lastFailure?: unknown
    retirementAttempt?: Promise<void>
  }
  const ownedTerminalSpawns = new Set<OwnedTerminalSpawn>()

  const acceptTerminalSpawn = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase !== "committing") return
    owned.phase = "accepted"
    ownedTerminalSpawns.delete(owned)
    owned.releaseCleanupCapacity()
    owned.settleLifecycle()
  }

  const finishTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    if (owned.phase === "accepted") return
    ownedTerminalSpawns.delete(owned)
    owned.releaseCleanupCapacity()
    owned.settleLifecycle()
  }

  const concludeTerminalSpawnRetirement = (owned: OwnedTerminalSpawn): void => {
    const terminalSessionId = owned.terminalSessionId
    if (terminalSessionId !== undefined) {
      const obligation = orphanCleanups
        .get(owned.terminal)
        ?.get(terminalSessionId)
      if (obligation !== undefined) removeOrphanCleanup(obligation)
    }
    finishTerminalSpawnRetirement(owned)
  }

  const retainFailedTerminalSpawnRetirement = (
    owned: OwnedTerminalSpawn,
    error: unknown,
  ): void => {
    const terminalSessionId = owned.terminalSessionId
    if (terminalSessionId === undefined) return
    const obligation = getOrphanCleanup(owned.terminal, terminalSessionId)
    if (obligation.attempts === 0) obligation.attempts = 1
    obligation.lastFailure = error
    obligation.exhausted = obligation.attempts >= orphanCleanupMaxAttempts
    if (!obligation.exhausted) {
      obligation.nextAttemptPoll =
        cleanupPoll + 2 ** (obligation.attempts - 1)
    }
    finishTerminalSpawnRetirement(owned)
  }

  const retireTerminalSpawn = (owned: OwnedTerminalSpawn): Promise<void> => {
    if (owned.phase === "accepted") return Promise.resolve()
    if (owned.retirementAttempt !== undefined) return owned.retirementAttempt
    owned.phase = "retiring"
    owned.retirementAttempt = (async () => {
      try {
        /* The public law closes materialization admission in the retire()
           call itself. Invoke it before entering the asynchronous timeout
           race; the returned promise reports already-admitted cleanup. */
        const retirement = owned.operation.retire()
        await timedAdapterCall(() => retirement, {
          compensateLate: async () => {
            concludeTerminalSpawnRetirement(owned)
          },
        })
        concludeTerminalSpawnRetirement(owned)
      } catch (error) {
        owned.lastFailure = error
        owned.phase = "retirement-failed"
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          owned.terminal.id,
          messageOf(error),
        )
        /* A failed retirement is itself the initial cleanup attempt. When
           its result already revealed an identity, retain that exact orphan
           for the ordinary bounded retry schedule without issuing a second
           overlapping kill immediately. */
        if (owned.terminalSessionId !== undefined) {
          retainFailedTerminalSpawnRetirement(owned, error)
        } else {
          /* retire() has synchronously closed materialization admission by
             contract. Its rejected/timed-out completion is diagnosed and
             retained, but it cannot hold shutdown open without a process
             identity on which bounded orphan reconciliation can operate. */
          owned.settleLifecycle()
        }
      }
    })()
    return owned.retirementAttempt
  }

  const ownTerminalSpawn = (
    terminal: Terminal,
    operation: RetirableTerminalSpawn,
    releaseCleanupCapacity: () => void,
  ): OwnedTerminalSpawn => {
    if (
      typeof operation !== "object" ||
      operation === null ||
      !(operation.result instanceof Promise) ||
      typeof operation.retire !== "function"
    ) {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    let settleLifecycle!: () => void
    let lifecycleSettled = false
    const lifecycle = new Promise<void>((resolve) => {
      settleLifecycle = () => {
        if (lifecycleSettled) return
        lifecycleSettled = true
        resolve()
      }
    })
    const owned: OwnedTerminalSpawn = {
      terminal,
      operation,
      releaseCleanupCapacity,
      lifecycle,
      settleLifecycle,
      phase: "result",
    }
    ownedTerminalSpawns.add(owned)
    void operation.result.then(
      (terminalSessionId) => {
        owned.terminalSessionId = terminalSessionId
        if (owned.phase === "retirement-failed") {
          const obligation = getOrphanCleanup(terminal, terminalSessionId)
          finishTerminalSpawnRetirement(owned)
          void attemptOrphanCleanup(obligation, "initial")
        }
      },
      () => {},
    )
    return owned
  }

  const startOwnedTerminalSpawn = (
    terminal: Terminal,
    launch: Launch,
    releaseCleanupCapacity: () => void,
  ): OwnedTerminalSpawn => {
    try {
      assertProcessAdmissionOpen()
      return ownTerminalSpawn(
        terminal,
        terminal.spawn(launch),
        releaseCleanupCapacity,
      )
    } catch (error) {
      releaseCleanupCapacity()
      throw error
    }
  }

  const beginTerminalSpawnCommit = (
    owned: OwnedTerminalSpawn,
    terminalSessionId: string,
  ): void => {
    owned.terminalSessionId = terminalSessionId
    /* Stop retires result-phase operations. A conforming custom adapter may
       still reveal work admitted before retire() while that cleanup is in
       flight; such a result must never overwrite retirement with commit. */
    if (owned.phase !== "result") {
      throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
    }
    owned.phase = "committing"
  }

  const terminalSpawnResult = async (
    contextId: string,
    owned: OwnedTerminalSpawn,
    lease?: MutationLease,
  ): Promise<string> => {
    try {
      return await throughAdapter(contextId, () => owned.operation.result, {
        lease,
      })
    } catch (error) {
      /* The caller still receives the adapter result failure at its own
         bound. Retirement continues under a separate bound, and the host
         keeps owning the operation until that retirement is conclusive. */
      void retireTerminalSpawn(owned)
      throw error
    }
  }

  const startAgentTerminalSpawn = async (options: {
    token: string
    identity: AgentIdentity
    terminal: Terminal
    launch: Launch
    releaseCleanupCapacity: () => void
    lease?: MutationLease
  }): Promise<{ owned: OwnedTerminalSpawn; terminalSessionId: string }> => {
    beginStartingAgent(options.token, options.identity)
    try {
      const owned = startOwnedTerminalSpawn(
        options.terminal,
        options.launch,
        options.releaseCleanupCapacity,
      )
      const terminalSessionId = await terminalSpawnResult(
        options.identity.contextId,
        owned,
        options.lease,
      )
      return { owned, terminalSessionId }
    } catch (error) {
      settleStartingAgent(options.token)
      throw error
    }
  }

  /** An external kill cannot be undone. When the commit that would record
   *  it is refused — a revoked lease, a changed world — the record must
   *  still absorb the irreversible fact: that terminal session is gone, so
   *  the incarnation still wearing it flips to alive: false. */
  const markTerminalDead = async (
    id: string,
    terminalSessionId: string,
  ): Promise<void> => {
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) =>
          session.id === id &&
          session.terminalSessionId === terminalSessionId &&
          session.alive
            ? { ...session, alive: false }
            : session,
        ),
      })),
    }))
  }

  /** §6's dispatch, in flight. A `remove` hook may archive other sessions
   *  its context owns — those nested calls take the same one path — but the
   *  session already inside its own hook refuses rather than recurse. */
  const lifecycleInFlight = new Set<string>()

  /** One hook invocation, bounded. A hook that outruns the bound keeps
   *  running in userland; nothing may observe its late answer, and the verb
   *  it was holding refuses. */
  const throughLifecycleHook = async (
    run: () => Promise<void>,
  ): Promise<void> => {
    const pending = Promise.resolve().then(run)
    pending.catch(() => undefined)
    const timeout = new Error(LIFECYCLE_HOOK_TIMEOUT_MESSAGE)
    let timeoutHandle: unknown
    try {
      await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = timers.setTimeout(
            () => reject(timeout),
            SESSION_LIFECYCLE_HOOK_TIMEOUT_MS,
          )
        }),
      ])
    } finally {
      if (timeoutHandle !== undefined) timers.clearTimeout(timeoutHandle)
    }
  }

  /** §6: the owner's hook runs on its CURRENT activation, outside the writer
   *  lock, and every failure refuses the verb speakably. An owner that is
   *  not running refuses before anything is dispatched — that is the law's
   *  fail-closed edge, not an oversight. */
  const dispatchLifecycleHook = async (
    id: string,
    owner: string,
    action: "archive" | "kill" | "restore",
    invoke: (port: HostingPort) => Promise<void>,
  ): Promise<void> => {
    const port = hostingPort
    if (port === undefined || port.declaredFacts(owner) === undefined) {
      const done =
        action === "archive"
          ? "archived"
          : action === "kill"
            ? "killed"
            : "restored"
      speakably(
        `The session "${id}" is owned by "${owner}", which is not running; it can be ${done} once that context returns.`,
      )
    }
    lifecycleInFlight.add(id)
    try {
      await throughLifecycleHook(() => invoke(port))
    } catch (error) {
      const detail = clampDetail(messageOf(error), "the hook failed")
      speakably(
        action === "restore"
          ? `The context "${owner}" could not prepare "${id}" for its restore: ${detail}`
          : `The context "${owner}" could not release "${id}" before the ${action}: ${detail}`,
      )
    } finally {
      lifecycleInFlight.delete(id)
    }
  }

  const refuseNestedDispatch = (id: string, owner: string): void => {
    if (lifecycleInFlight.has(id)) {
      speakably(
        `The session "${id}" is already inside "${owner}"'s lifecycle hook; that hook must finish first.`,
      )
    }
  }

  /** §6's window is wider than the hook it dispatches: a `remove` hook may
   *  take the session's workspace with it, and the fail-closed commit that
   *  follows protects only the record. So an owned archive or kill holds the
   *  session from the custody stop through its own commit, and every verb
   *  that would compete for that custody refuses while the hold stands — a
   *  move that won mid-hook would leave a live session on the board whose
   *  resources the hook had already released. */
  const heldForRemoval = new Map<string, SessionRemovalReason>()

  const holdForRemoval = (
    id: string,
    reason: SessionRemovalReason,
  ): (() => void) => {
    heldForRemoval.set(id, reason)
    return () => {
      if (heldForRemoval.get(id) === reason) heldForRemoval.delete(id)
    }
  }

  /** `clause` names what the caller wanted, in the verb's own voice. */
  const refuseHeldForRemoval = (id: string, clause: string): void => {
    const reason = heldForRemoval.get(id)
    if (reason === undefined) return
    speakably(
      `The session "${id}" is being ${reason === "archive" ? "archived" : "killed"}; ${clause} once that finishes.`,
    )
  }

  const dispatchRemoval = (
    id: string,
    owner: string,
    reason: SessionRemovalReason,
    session: SessionRecord,
  ): Promise<void> =>
    dispatchLifecycleHook(id, owner, reason, (port) =>
      port.runSessionRemoval(owner, {
        reason,
        session: {
          id,
          displayName: session.displayName,
          alive: session.alive,
        },
      }),
    )

  const spawnInto = async (
    contextId: string,
    rawInput:
      | { displayName: string; launch: Launch }
      | { displayName: string; conversation: ConversationSpawnDetails },
    lease?: MutationLease,
  ): Promise<{ id: string }> => {
    assertProcessAdmissionOpen()
    const input = validateSpawnInput(rawInput)
    /* The link is judged before anything launches (Q13): a bad link never
       costs a process. No agent reaches spawn today, so the user and
       context code — full authority on every board — are the callers,
       and the board's session must be named. */
    const linkCaller = { kind: "user" } as const
    if (input.link !== undefined) {
      validateSpawnLink(writer.current(), input.link, linkCaller)
    }
    const link = input.link
    /* The tether (ledger 18 a / 57): a parent is a session of the same
       context, judged before anything launches like the link. */
    const parent = input.parent
    if (parent !== undefined) {
      const home = writer.current().contexts.find((candidate) => candidate.id === contextId)
      if (!(home?.sessions.some((session) => session.id === parent) ?? false)) {
        speakably(`The parent session "${parent}" is not in the context "${contextId}".`)
      }
    }
    if (input.kind === "conversation") {
      const program = hostingPort?.agentProgram(contextId)
      if (program === undefined) {
        speakably(
          `The context "${contextId}" declares no agent program — a conversation needs one: machine: local({ terminal, agent: pi() }).`,
        )
      }
      const owner =
        hostingPort?.declaresSessionLifecycle(contextId) === true
          ? { contextId }
          : undefined
      lease?.assertLive()
      /* A spawn that names no model wears the context's default, when the
         user set one; a spawn that names one keeps its word. */
      const model =
        input.conversation.model ??
        writer.current().contexts.find((candidate) => candidate.id === contextId)
          ?.defaults?.model
      return conversationsOr().spawnInto(contextId, {
        displayName: input.displayName,
        program,
        /* The retired-activation law, at the commit itself: a reload
           between this verb starting and the document accepting refuses. */
        ...(lease === undefined ? {} : { guard: () => lease.assertLive() }),
        ...(input.conversation.prompt === undefined
          ? {}
          : { prompt: input.conversation.prompt }),
        ...(input.conversation.cwd === undefined
          ? {}
          : { cwd: input.conversation.cwd }),
        ...(input.conversation.env === undefined
          ? {}
          : { env: input.conversation.env }),
        ...(model === undefined ? {} : { model }),
        ...(input.conversation.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: input.conversation.thinkingLevel }),
        ...(owner === undefined ? {} : { lifecycleOwner: owner }),
        ...(link === undefined ? {} : { link }),
        ...(parent === undefined ? {} : { parent }),
      })
    }
    const { displayName, launch } = input
    const context = writer
      .current()
      .contexts.find((candidate) => candidate.id === contextId)
    if (context === undefined) {
      speakably(`The context "${contextId}" is not on the board.`)
    }
    const terminal = byContext.get(contextId)
    if (terminal === undefined) {
      speakably(
        `The context "${contextId}" has no running adapter to spawn into.`,
      )
    }
    /* §6: the owner is recorded only when the spawning context declares the
       section — a narrow core fact, never authored metadata. */
    const lifecycleOwner =
      hostingPort?.declaresSessionLifecycle(contextId) === true
        ? { contextId }
        : undefined
    const id = `sess-${crypto.randomUUID().slice(0, 13)}`
    const token = mintToken()
    const runtimeLaunch = withCredential(launch, token)
    const releaseCleanupCapacity = await reserveCleanupCapacity()
    /* reserveCleanupCapacity is asynchronous even when room is available.
       startOwnedTerminalSpawn rechecks admission and synchronously takes
       ownership, so stop cannot enter between those two acts. */
    const { owned, terminalSessionId } = await startAgentTerminalSpawn({
      token,
      identity: { sessionId: id, contextId },
      terminal,
      launch: runtimeLaunch,
      releaseCleanupCapacity,
      ...(lease === undefined ? {} : { lease }),
    })
    /* A refused commit must not orphan the terminal session it already
       spawned — with credentials injected, nothing else would ever know
       to kill it. */
    try {
      beginTerminalSpawnCommit(owned, terminalSessionId)
      beginStartingAgentCommit(token)
      await writer.write(
        (document: StateDocument) => {
          lease?.assertLive()
          if (!document.contexts.some((candidate) => candidate.id === contextId)) {
            speakably(`The context "${contextId}" left the board mid-spawn.`)
          }
          /* The link lands in the same accept as the record — one commit,
             never two — and refuses the whole spawn if the shape moved on. */
          const linked =
            link === undefined
              ? document
              : linkShapeInDocument(document, link, linkCaller, id)
          const spawnedAt = new Date().toISOString()
          return {
            ...linked,
            contexts: linked.contexts.map((candidate) =>
              candidate.id === contextId
                ? {
                    ...candidate,
                    sessions: [
                      ...candidate.sessions,
                      {
                        id,
                        displayName,
                        alive: true,
                        machine: machineId,
                        terminal: terminal.id,
                        terminalSessionId,
                        token,
                        launch,
                        card: { context: null, agent: null },
                        ...(lifecycleOwner === undefined
                          ? {}
                          : { lifecycleOwner }),
                        createdAt: spawnedAt,
                        lastActiveAt: spawnedAt,
                        /* Judged again at the commit: a parent that left the
                           context while the seat was prepared tethers nothing. */
                        ...(parent !== undefined && candidate.sessions.some((session) => session.id === parent)
                          ? { parentId: parent }
                          : {}),
                      },
                    ],
                  }
                : candidate,
            ),
          }
        },
        () => {
          acceptTerminalSpawn(owned)
          settleStartingAgent(token)
        },
      )
    } catch (error) {
      settleStartingAgent(token)
      await retireTerminalSpawn(owned)
      throw error
    }
    return { id }
  }

  const killSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ) => {
    const found = requireSession(id)
    if (
      credentialToken !== undefined &&
      found.session.token !== credentialToken
    ) {
      speakably("The Tend session credential is invalid.")
    }
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context kills only its own sessions",
    )
    const lifecycleOwner = found.session.lifecycleOwner?.contextId
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    refuseHeldForRemoval(id, "it can be killed")
    /* A conversation's custody is the conversation host's — but the verb's
       shape is this one: custody stops first (rest), the owner's hook runs
       outside the writer lock, and the removal commit re-judges the walls
       through the guard. */
    if (found.session.run?.kind === "conversation") {
      const releaseConversationHold =
        lifecycleOwner === undefined ? () => {} : holdForRemoval(id, "kill")
      try {
        await conversationsOr().rest(id)
        if (lifecycleOwner !== undefined) {
          await dispatchRemoval(id, lifecycleOwner, "kill", found.session)
        }
        await conversationsOr().kill(id, {
          guard: (record, ownerContextId) => {
            lease?.assertLive()
            if (
              credentialToken !== undefined &&
              record.token !== credentialToken
            ) {
              speakably("The Tend session credential is invalid.")
            }
            requireOwnership(
              id,
              ownerContextId,
              withinContextId,
              "a context kills only its own sessions",
            )
          },
        })
      } finally {
        releaseConversationHold()
      }
      return
    }
    /* Only an owned kill dispatches a hook, so only an owned kill has side
       effects the commit cannot take back — an unowned one keeps its old,
       narrower span. */
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRemoval(id, "kill")
    try {
      const adapter = adapterFor(found.contextId, found.session.terminal)
      const terminalSessionId = found.session.terminalSessionId
      const expected = incarnationOf(found.session)
      let killedExternally = false
      /* §11: the user must be able to kill what a removed context left
         behind. A gone adapter means the terminal side is beyond reach —
         the record still leaves, loudly noted, like archive's stance. */
      if (adapter === undefined) {
        console.error(
          `[tend] the "${found.session.terminal}" adapter behind "${id}" is gone; removing the record — its terminal session, if any, is beyond reach.`,
        )
      } else if (terminalSessionId !== null) {
        await throughAdapter(
          found.contextId,
          () => adapter.kill(terminalSessionId),
          {
            lease,
            compensate: async () => markTerminalDead(id, terminalSessionId),
          },
        )
        killedExternally = true
      }
      try {
        /* §5's ordering: custody is stopped above, the owner's hook runs here —
           outside the writer lock — and only its success reaches the commit
           below. A refusal leaves the stopped session resting on the board. */
        if (lifecycleOwner !== undefined) {
          await dispatchRemoval(id, lifecycleOwner, "kill", found.session)
        }
        await writer.write((document: StateDocument) => {
          lease?.assertLive()
          const current = requireCurrentIncarnation(
            document,
            id,
            expected,
            `The session "${id}" left the board mid-kill.`,
            isIncarnationOrItsDeath,
          )
          if (
            credentialToken !== undefined &&
            current.session.token !== credentialToken
          ) {
            speakably("The Tend session credential is invalid.")
          }
          requireOwnership(
            id,
            current.contextId,
            withinContextId,
            "a context kills only its own sessions",
          )
          return {
            ...document,
            contexts: document.contexts.map((candidate) => ({
              ...candidate,
              sessions: candidate.sessions.filter(
                (session) => session.id !== id,
              ),
            })),
          }
        })
      } catch (error) {
        if (killedExternally && terminalSessionId !== null) {
          await markTerminalDead(id, terminalSessionId)
        }
        throw error
      }
      pruneAdapterRegistry()
    } finally {
      releaseHold()
    }
  }

  const reviveSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    assertProcessAdmissionOpen()
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context revives only its own sessions",
    )
    if (found.session.alive) return
    /* A revive during a removal would hand the owner's hook a session whose
       custody it just released — the same interleaving move is refused for. */
    refuseHeldForRemoval(id, "it can be revived")
    /* A conversation revives by resuming its session file, not through a
       terminal adapter. */
    if (found.session.run?.kind === "conversation") {
      await conversationsOr().revive(id)
      return
    }
    const expected = incarnationOf(found.session)
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to revive the session.`,
      )
    }
    const token = mintToken()
    const runtimeLaunch = withCredential(found.session.launch, token)
    /* Clear the terminal's remnant first (§5) — an attach against a corpse
       resurrects the suspended layout instead of running the launch. This is
       its own bounded adapter seam; only then may process creation begin. */
    if (found.session.terminalSessionId !== null) {
      await throughAdapter(
        found.contextId,
        () => adapter.kill(found.session.terminalSessionId!),
        { lease },
      )
    }
    const releaseCleanupCapacity = await reserveCleanupCapacity()
    /* The corpse kill and capacity reservation both yield. The final helper
       combines the admission recheck with the synchronous spawn handoff. */
    const { owned, terminalSessionId } = await startAgentTerminalSpawn({
      token,
      identity: { sessionId: id, contextId: found.contextId },
      terminal: adapter,
      launch: runtimeLaunch,
      releaseCleanupCapacity,
      ...(lease === undefined ? {} : { lease }),
    })
    try {
      beginTerminalSpawnCommit(owned, terminalSessionId)
      beginStartingAgentCommit(token)
      await writer.write(
        (document: StateDocument) => {
          lease?.assertLive()
          const current = requireCurrentIncarnation(
            document,
            id,
            expected,
            `The session "${id}" left the board mid-revive.`,
          )
          requireOwnership(
            id,
            current.contextId,
            withinContextId,
            "a context revives only its own sessions",
          )
          return {
            ...document,
            contexts: document.contexts.map((candidate) => ({
              ...candidate,
              sessions: candidate.sessions.map((session) =>
                session.id === id
                  ? { ...session, alive: true, terminalSessionId, token, lastActiveAt: new Date().toISOString() }
                  : session,
              ),
            })),
          }
        },
        () => {
          acceptTerminalSpawn(owned)
          settleStartingAgent(token)
        },
      )
    } catch (error) {
      settleStartingAgent(token)
      /* The revived process exists but nothing on the board names it —
         kill it before answering, or nothing ever could. */
      await retireTerminalSpawn(owned)
      throw error
    }
  }

  /** The record without its tether (a move breaks it). */
  const withoutParent = (session: SessionRecord): SessionRecord => {
    const { parentId: _parentId, ...rest } = session
    return rest
  }

  const moveSession = async (
    id: string,
    targetContextId: string,
    withinContextId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const found = requireSession(id)
    const expected = incarnationOf(found.session)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "move belongs to the current owner, and to the user",
    )
    refuseHeldForRemoval(id, "it can be moved")
    const destination = hostingPort?.declaredFacts(targetContextId)
    if (destination === undefined) {
      speakably(`The context "${targetContextId}" is not running.`)
    }
    requireLikeHomes(id, found.session, targetContextId, destination)
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      /* A removal that began after this move's precheck is already stopping
         the session's custody and may already have run its owner's hook. The
         hold is judged here too, so the queue cannot hand this move a win
         over resources that no longer exist. */
      refuseHeldForRemoval(id, "it can be moved")
      const current = requireCurrentIncarnation(
        document,
        id,
        expected,
        `The move of "${id}" could not commit.`,
        isSameTerminalIncarnation,
      )
      if (
        !document.contexts.some((context) => context.id === targetContextId)
      ) {
        speakably(`The move of "${id}" could not commit.`)
      }
      /* §5: move belongs to the CURRENT owner — checked again at commit,
         because another move may have won the queue since the precheck. */
      if (
        withinContextId !== undefined &&
        current.contextId !== withinContextId
      ) {
        speakably(
          `The session "${id}" changed owners mid-move; it now belongs to "${current.contextId}".`,
        )
      }
      const moving = current.session
      const currentDestination = hostingPort?.declaredFacts(targetContextId)
      if (currentDestination === undefined) {
        speakably(`The context "${targetContextId}" is not running.`)
      }
      requireLikeHomes(id, moving, targetContextId, currentDestination)
      return {
        ...document,
        contexts: document.contexts.map((context) =>
          context.id === targetContextId
            ? {
                ...context,
                sessions: [
                  ...context.sessions,
                  /* Ownership only: the new owner has not spoken, so the
                     context slot clears; the agent's slot rides along. The
                     tether is a fact of ONE context (193): a moved session
                     is nobody's child there. */
                  { ...withoutParent(moving), card: { ...moving.card, context: null } },
                ],
              }
            : {
                ...context,
                sessions: context.sessions.filter(
                  (session) => session.id !== id,
                ),
              },
        ),
      }
    })
    /* The move resolved on accept; the arrival runs after the commit and
       its failure lands on the frame (§6), never on this caller. */
    void hostingPort?.runArrival(targetContextId, {
      id,
      displayName: found.session.displayName,
      alive: found.session.alive,
    })
  }

  const attachCommandFor = (
    id: string,
  ): { argv: string[]; env?: Record<string, string> } => {
    const found = requireSession(id)
    if (!found.session.alive) {
      /* An attach against a dead session hands zellij a corpse, which
         resurrects the launch outside Tend's knowledge (the salvaged
         lesson above) — revive is the honest door. */
      speakably(`The session "${id}" is not running — revive it first.`)
    }
    if (found.session.terminalSessionId === null) {
      speakably(`The session "${id}" has no terminal to attach to.`)
    }
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to attach.`,
      )
    }
    const command = adapter.attach(found.session.terminalSessionId)
    if (
      !Array.isArray(command?.argv) ||
      command.argv.length === 0 ||
      command.argv.some((part) => typeof part !== "string" || part.length === 0)
    ) {
      speakably(
        `The "${found.session.terminal}" adapter answered a malformed attach command.`,
      )
    }
    return {
      argv: [...command.argv],
      ...(command.env === undefined ? {} : { env: { ...command.env } }),
    }
  }

  const archiveSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ) => {
    const found = requireSession(id)
    if (
      credentialToken !== undefined &&
      found.session.token !== credentialToken
    ) {
      speakably("The Tend session credential is invalid.")
    }
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context archives only its own sessions",
    )
    const lifecycleOwner = found.session.lifecycleOwner?.contextId
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    refuseHeldForRemoval(id, "it can be archived")
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRemoval(id, "archive")
    try {
      /* Archive's contract holds for conversations too: custody stops, the
         record survives whole. The child is rested through the conversation
         host (terminal custody below is naturally a no-op — the record's
         terminalSessionId is null), and the commit's CAS width already
         tolerates the alive→dead drift this causes. */
      if (found.session.run?.kind === "conversation" && found.session.alive) {
        await conversationsOr().rest(id)
      }
      /* The record survives; the terminal's session does not. A gone adapter
         still archives — the record is the point, and the terminal side is
         already beyond reach. */
      const adapter = adapterFor(found.contextId, found.session.terminal)
      const terminalSessionId = found.session.terminalSessionId
      const expected = incarnationOf(found.session)
      let killedExternally = false
      if (adapter !== undefined && terminalSessionId !== null) {
        await throughAdapter(
          found.contextId,
          () => adapter.kill(terminalSessionId),
          {
            lease,
            compensate: async () => markTerminalDead(id, terminalSessionId),
          },
        )
        killedExternally = true
      }
      try {
        /* §5's ordering, archive's half: custody stopped, then the owner's
           hook outside the writer lock, and only then the disposition. */
        if (lifecycleOwner !== undefined) {
          await dispatchRemoval(id, lifecycleOwner, "archive", found.session)
        }
        await writer.write((document: StateDocument) => {
          lease?.assertLive()
          /* The world may have moved while the adapter call was in flight — a
             kill, a move, a rename. The commit archives what stands NOW, or
             refuses when nothing does; the outer capture is only the wall's
             precheck. */
          const current = requireCurrentIncarnation(
            document,
            id,
            expected,
            `The session "${id}" left the board mid-archive.`,
            isIncarnationOrItsDeath,
          )
          if (
            credentialToken !== undefined &&
            current.session.token !== credentialToken
          ) {
            speakably("The Tend session credential is invalid.")
          }
          if (
            withinContextId !== undefined &&
            current.contextId !== withinContextId
          ) {
            speakably(
              `The session "${id}" changed owners mid-archive; it now belongs to "${current.contextId}".`,
            )
          }
          const fresh = current.session
          return {
            ...document,
            contexts: document.contexts.map((candidate) => ({
              ...candidate,
              sessions: candidate.sessions.filter(
                (session) => session.id !== id,
              ),
            })),
            archived: [
              ...document.archived,
              {
                contextId: current.contextId,
                session: { ...fresh, alive: false },
              },
            ],
          }
        })
      } catch (error) {
        if (killedExternally && terminalSessionId !== null) {
          await markTerminalDead(id, terminalSessionId)
        }
        throw error
      }
    } finally {
      releaseHold()
    }
  }

  /** Where a restored record would land: nowhere else may already hold the
   *  id, and the owning context must be on the board to receive it. */
  const requireRestorableBoard = (
    document: StateDocument,
    id: string,
    contextId: string,
  ): void => {
    if (
      document.contexts.some((candidate) =>
        candidate.sessions.some((session) => session.id === id),
      )
    ) {
      speakably(`The session "${id}" is already on the board.`)
    }
    if (!document.contexts.some((candidate) => candidate.id === contextId)) {
      speakably(
        `The context "${contextId}" is not on the board; restore after it returns.`,
      )
    }
  }

  const restoreSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    const entry = writer
      .current()
      .archived.find((candidate) => candidate.session.id === id)
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    const expected = incarnationOf(entry.session)
    requireOwnership(
      id,
      entry.contextId,
      withinContextId,
      "a context restores only its own sessions",
    )
    /* §6: the owner reprovisions what a later revive will need, before the
       record returns. A refusal leaves it archived, and retry is safe. */
    const lifecycleOwner = entry.session.lifecycleOwner?.contextId
    if (lifecycleOwner !== undefined) {
      refuseNestedDispatch(id, lifecycleOwner)
      /* Reprovisioning can cost a whole checkout, so the destination is
         judged against the document as it stands before the hook runs.
         Authority still lives at the commit below — this only spares the
         owner work for a restore that was already doomed. */
      requireRestorableBoard(writer.current(), id, entry.contextId)
      await dispatchLifecycleHook(
        id,
        lifecycleOwner,
        "restore",
        (port) =>
          port.runSessionRestore(lifecycleOwner, {
            id,
            displayName: entry.session.displayName,
          }),
      )
    }
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      /* Authority lives at commit: a concurrent restore already took the
         entry, or already put the id back on the board — both refuse
         rather than duplicate. */
      const committed = document.archived.find(
        (candidate) => candidate.session.id === id,
      )
      if (committed === undefined) {
        speakably(`The session "${id}" is not in the archive.`)
      }
      if (!isIncarnation(committed.session, expected)) {
        speakably(`The session "${id}" is not in the archive.`)
      }
      requireOwnership(
        id,
        committed.contextId,
        withinContextId,
        "a context restores only its own sessions",
      )
      requireRestorableBoard(document, id, committed.contextId)
      return {
        ...document,
        contexts: document.contexts.map((candidate) =>
          candidate.id === committed.contextId
            ? {
                ...candidate,
                sessions: [
                  ...candidate.sessions,
                  { ...committed.session, alive: false },
                ],
              }
            : candidate,
        ),
        archived: document.archived.filter(
          (candidate) => candidate.session.id !== id,
        ),
      }
    })
  }

  const liveSessionIn = (
    document: StateDocument,
    id: string,
  ): SessionRecord | undefined => {
    for (const context of document.contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return session
    }
    return undefined
  }

  const cleanupDeletedArchive = async (session: SessionRecord): Promise<void> => {
    if (session.run?.kind !== "conversation") return
    await conversationsOr()
      .deleteArchived(session.id, session.run.sessionFile)
      .catch((error: unknown) => {
        /* The archive deletion is already durable. A failed file cleanup is
           not retryable through this verb; report it without disguising the
           committed state change as a refusal. */
        console.error(
          `[tend] resource cleanup for deleted archive "${session.id}" failed:`,
          error,
        )
      })
  }

  const deleteSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const snapshot = writer.current()
    if (liveSessionIn(snapshot, id) !== undefined) {
      speakably(
        `The session "${id}" is not archived; archive it first, or kill it.`,
      )
    }
    const entry = snapshot.archived.find(
      (candidate) => candidate.session.id === id,
    )
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    requireOwnership(
      id,
      entry.contextId,
      withinContextId,
      "a context deletes only its own archived sessions",
    )
    if (entry.session.run?.kind === "conversation") conversationsOr()
    const expectedToken = entry.session.token

    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      if (liveSessionIn(document, id) !== undefined) {
        speakably(
          `The session "${id}" is not archived; archive it first, or kill it.`,
        )
      }
      const committed = document.archived.find(
        (candidate) =>
          candidate.session.id === id &&
          candidate.session.token === expectedToken,
      )
      if (committed === undefined) {
        speakably(`The session "${id}" is not in the archive.`)
      }
      requireOwnership(
        id,
        committed.contextId,
        withinContextId,
        "a context deletes only its own archived sessions",
      )
      return {
        ...document,
        archived: document.archived.filter(
          (candidate) => candidate !== committed,
        ),
      }
    })
    await cleanupDeletedArchive(entry.session)
    pruneAdapterRegistry()
  }

  const deleteArchivedSessions = async (
    withinContextId?: string,
    lease?: MutationLease,
  ): Promise<{ deleted: number; skipped: number }> => {
    const snapshot = writer.current()
    const liveIds = new Set(
      snapshot.contexts.flatMap((context) =>
        context.sessions.map((session) => session.id),
      ),
    )
    const deletable = snapshot.archived.filter(
      (entry) =>
        !liveIds.has(entry.session.id) &&
        (withinContextId === undefined || entry.contextId === withinContextId) &&
        (entry.session.run?.kind !== "conversation" ||
          conversationCustody !== undefined),
    )
    const selected = new Set(
      deletable.map(
        (entry) =>
          `${entry.contextId}\u0000${entry.session.id}\u0000${entry.session.token}`,
      ),
    )
    const committed = await writer.write((document: StateDocument) => {
      lease?.assertLive()
      const standingIds = new Set(
        document.contexts.flatMap((context) =>
          context.sessions.map((session) => session.id),
        ),
      )
      return {
        ...document,
        archived: document.archived.filter(
          (entry) =>
            standingIds.has(entry.session.id) ||
            !selected.has(
              `${entry.contextId}\u0000${entry.session.id}\u0000${entry.session.token}`,
            ),
        ),
      }
    })
    const committedArchive = new Set(
      committed.archived.map(
        (entry) =>
          `${entry.contextId}\u0000${entry.session.id}\u0000${entry.session.token}`,
      ),
    )
    const committedLiveIds = new Set(
      committed.contexts.flatMap((context) =>
        context.sessions.map((session) => session.id),
      ),
    )
    const deleted = deletable.filter(
      (entry) =>
        !committedLiveIds.has(entry.session.id) &&
        !committedArchive.has(
          `${entry.contextId}\u0000${entry.session.id}\u0000${entry.session.token}`,
        ),
    )
    await Promise.all(
      deleted.map((entry) => cleanupDeletedArchive(entry.session)),
    )
    pruneAdapterRegistry()
    return {
      deleted: deleted.length,
      skipped: snapshot.archived.length - deleted.length,
    }
  }

  const renameSession = async (
    id: string,
    displayName: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    decodeTendToolInput("sessions.rename", { id, displayName })
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context renames only its own sessions",
    )
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      const current = requireSessionAtCommit(
        document,
        id,
        `The session "${id}" left the board mid-rename.`,
      )
      requireOwnership(
        id,
        current.contextId,
        withinContextId,
        "a context renames only its own sessions",
      )
      return {
        ...document,
        contexts: document.contexts.map((candidate) => ({
          ...candidate,
          sessions: candidate.sessions.map((session) =>
            session.id === id ? { ...session, displayName } : session,
          ),
        })),
      }
    })
  }

  /** The user's defaults on a context, written whole into its record —
   *  strictly shaped, and refused for a context the board does not hold. */
  const configureContext = async (
    contextId: string,
    change: ContextDefaultsChange,
  ): Promise<void> => {
    if (typeof contextId !== "string" || contextId === "") {
      speakably("contexts.configure needs a contextId.")
    }
    if (!isRecord(change) || !hasExactKeys(change, ["model"])) {
      speakably("contexts.configure takes exactly one change: model.")
    }
    const model = change.model
    if (
      model !== null &&
      (!isRecord(model) ||
        !hasExactKeys(model, ["provider", "modelId"]) ||
        typeof model.provider !== "string" ||
        model.provider === "" ||
        typeof model.modelId !== "string" ||
        model.modelId === "")
    ) {
      speakably("model must be null or { provider, modelId }.")
    }
    await writer.write((document: StateDocument) => {
      const context = document.contexts.find(
        (candidate) => candidate.id === contextId,
      )
      if (context === undefined) {
        speakably(`The context "${contextId}" is not on the board.`)
      }
      const defaults: ContextDefaults = { ...(context.defaults ?? {}) }
      if (model === null) delete defaults.model
      else defaults.model = { provider: model.provider, modelId: model.modelId }
      const { defaults: _dropped, ...rest } = context
      const next: ContextRecord =
        Object.keys(defaults).length === 0 ? rest : { ...rest, defaults }
      return {
        ...document,
        contexts: document.contexts.map((candidate) =>
          candidate.id === contextId ? next : candidate,
        ),
      }
    })
  }

  /** §5: update a session's card UI — the CALLER's slot on that card.
   *  Contexts and the user speak into the context slot; agents get the
   *  agent slot when they hold the SDK. */
  const drawCard = async (
    id: string,
    card: unknown,
    slot: "context" | "agent",
    withinContextId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ): Promise<void> => {
    const found = requireSession(id)
    if (
      credentialToken !== undefined &&
      found.session.token !== credentialToken
    ) {
      speakably("The Tend session credential is invalid.")
    }
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context draws only on its own sessions' cards",
    )
    const carried =
      card === null ? null : toJsonPaint(card, "the card draw")
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      const current = requireSessionAtCommit(
        document,
        id,
        `The session "${id}" left the board mid-draw.`,
      )
      if (
        credentialToken !== undefined &&
        current.session.token !== credentialToken
      ) {
        speakably("The Tend session credential is invalid.")
      }
      requireOwnership(
        id,
        current.contextId,
        withinContextId,
        "a context draws only on its own sessions' cards",
      )
      return {
        ...document,
        contexts: document.contexts.map((candidate) => ({
          ...candidate,
          sessions: candidate.sessions.map((session) =>
            session.id === id
              ? { ...session, card: { ...session.card, [slot]: carried } }
              : session,
          ),
        })),
      }
    })
  }

  const pollOnce = async (): Promise<void> => {
    if (stopped) return
    cleanupPoll += 1
    await mapConcurrent(
      cleanupObligations(),
      ALIVE_POLL_CONCURRENCY,
      async (obligation) => {
        await attemptOrphanCleanup(obligation, "routine")
      },
    )
    const document = writer.current()
    /* One stable, document-ordered queue makes eight a daemon-wide ceiling,
       not eight per context. It also bounds a silent multi-context poll to
       ceil(total / eight) timeout waves. */
    const candidates: Array<{
      readonly contextId: string
      readonly session: SessionRecord
    }> = []
    for (const context of document.contexts) {
      for (const session of context.sessions) {
        if (session.alive && session.terminalSessionId !== null) {
          candidates.push({ contextId: context.id, session })
        }
      }
    }
    const observations = await mapConcurrent(
      candidates,
      ALIVE_POLL_CONCURRENCY,
      async ({ contextId, session }) => {
        const adapter = adapterFor(contextId, session.terminal)
        /* No adapter, no answer: the last-known fact stands, quietly — the
           record's owner already wears context-unavailable if its code left. */
        if (adapter === undefined) {
          return { contextId, session, sawAdapter: false } as const
        }
        try {
          const alive = await timedAdapterCall(() =>
            adapter.alive(session.terminalSessionId!),
          )
          return { contextId, session, sawAdapter: true, alive } as const
        } catch (error) {
          return {
            contextId,
            session,
            sawAdapter: true,
            failure: clampDetail(
              messageOf(error),
              "The adapter call failed.",
            ),
          } as const
        }
      },
    )
    const summaries = new Map<
      string,
      {
        firstFailure?: string
        sawAdapter: boolean
        deaths: Map<string, SessionIncarnation>
      }
    >()
    for (const context of document.contexts) {
      summaries.set(context.id, {
        sawAdapter: false,
        deaths: new Map(),
      })
    }
    for (const observation of observations) {
      if (!observation.sawAdapter) continue
      const summary = summaries.get(observation.contextId)!
      summary.sawAdapter = true
      if ("failure" in observation) {
        summary.firstFailure ??= observation.failure
      } else if (!observation.alive) {
        summary.deaths.set(
          observation.session.id,
          incarnationOf(observation.session),
        )
      }
    }
    if ([...summaries.values()].some((summary) => summary.deaths.size > 0)) {
      await writer.write((current: StateDocument) => ({
        ...current,
        contexts: current.contexts.map((context) => {
          const deaths = summaries.get(context.id)?.deaths
          if (deaths === undefined || deaths.size === 0) return context
          return {
            ...context,
            sessions: context.sessions.map((session) =>
              deaths.has(session.id) &&
              isIncarnation(session, deaths.get(session.id)!)
                ? { ...session, alive: false }
                : session,
            ),
          }
        }),
      }))
    }
    /* Narration remains context-ordered even when adapter answers settle in
       another order; the first failure is the first session in the snapshot. */
    for (const context of document.contexts) {
      const summary = summaries.get(context.id)!
      if (summary.firstFailure !== undefined) {
        await narrateAdapter(context.id, summary.firstFailure)
      } else if (summary.sawAdapter) {
        await narrateAdapter(context.id, null)
      }
    }
  }

  const schedulePoll = () => {
    if (stopped) return
    pollTimer = timers.setTimeout(() => {
      inFlightPoll = pollOnce().finally(() => {
        inFlightPoll = null
        schedulePoll()
      })
      /* A poll failure (persistence hiccup, writer closing mid-poll) must
         not surface as a process-killing unhandled rejection; stop() still
         observes the original promise. */
      inFlightPoll.catch((error) => {
        console.error("[tend] alive poll failed:", error)
      })
    }, ALIVE_POLL_MS)
  }

  const resolveAgent = (token: string): AgentIdentity | undefined => {
    for (const context of writer.current().contexts) {
      const session = context.sessions.find(
        (candidate) => candidate.token === token,
      )
      if (session !== undefined) {
        return { sessionId: session.id, contextId: context.id }
      }
    }
    return undefined
  }

  return {
    mail,
    boards,
    presence,
    verbsFor: (contextId, lease): SessionVerbs => ({
      /* A context speaks in its own voice (§5): the author is stamped here,
         at the boundary, exactly as the wire stamps an agent's. */
      send: (input) =>
        mail.send(input, { kind: "context", contextId }, lease),
      patchBoard: (input) =>
        boards.patch(input, { kind: "context", contextId }, lease),
      readBoard: (input) => boards.read(input, { kind: "context", contextId }),
      messages: (input) =>
        mail.messages(input ?? {}, { kind: "context", contextId }),
      await: (input, awaitOptions) =>
        mail.await(input, { kind: "context", contextId }, awaitOptions),
      spawn: (input) => spawnInto(contextId, input, lease),
      kill: (id) => killSession(id, contextId, lease),
      revive: (id) => reviveSession(id, contextId, lease),
      move: (id, targetContextId) =>
        moveSession(id, targetContextId, contextId, lease),
      archive: (id) => archiveSession(id, contextId, lease),
      restore: (id) => restoreSession(id, contextId, lease),
      delete: (id) => deleteSession(id, contextId, lease),
      deleteArchived: () => deleteArchivedSessions(contextId, lease),
      rename: (id, displayName) =>
        renameSession(id, displayName, contextId, lease),
      draw: (id, card) =>
        drawCard(id, card, "context", contextId, lease),
      prompt: (input) => conversationPrompt(input, contextId),
      draft: (input) => conversationDraft(input, contextId),
      fork: (input) => conversationFork(input, contextId),
      abort: (id) => conversationAbort(id, contextId),
      respond: (input) => conversationRespond(input, contextId),
      configure: (input) => conversationConfigure(input, contextId),
      transcript: (input) => conversationTranscript(input, contextId),
      agentInfo: (input) => conversationAgentInfo(input, contextId),
    }),
    userVerbs: (): UserSessionVerbs => ({
      spawnInto: (contextId, input) => spawnInto(contextId, input),
      kill: (id) => killSession(id),
      revive: (id) => reviveSession(id),
      move: (id, contextId) => moveSession(id, contextId),
      archive: (id) => archiveSession(id),
      restore: (id) => restoreSession(id),
      delete: (id) => deleteSession(id),
      deleteArchived: () => deleteArchivedSessions(),
      rename: (id, displayName) => renameSession(id, displayName),
      draw: (id, card) => drawCard(id, card, "context"),
      prompt: (input) => conversationPrompt(input),
      draft: (input) => conversationDraft(input),
      fork: (input) => conversationFork(input),
      abort: (id) => conversationAbort(id),
      respond: (input) => conversationRespond(input),
      configure: (input) => conversationConfigure(input),
      configureContext: (contextId, change) =>
        configureContext(contextId, change),
      transcript: (input) => conversationTranscript(input),
      agentInfo: (input) => conversationAgentInfo(input),
      archived: () =>
        writer.current().archived.map((entry) => ({
          contextId: entry.contextId,
          id: entry.session.id,
          displayName: entry.session.displayName,
        })),
    }),
    resolveAgent,
    resolveStartingAgent: (token) => startingAgents.get(token)?.identity,
    agentVerbs: (sessionId, token): AgentSessionVerbs => ({
      archive: () =>
        archiveSession(
          sessionId,
          undefined,
          undefined,
          token,
        ),
      draw: (card) =>
        drawCard(
          sessionId,
          card,
          "agent",
          undefined,
          undefined,
          token,
        ),
    }),
    wireHosting: (port) => {
      hostingPort = port
    },
    wireConversations: (custody) => {
      conversationCustody = custody
    },
    attachCommandFor,
    registerAdapter: (contextId, terminal) => {
      prepareAdapterRegistry({
        removeContextIds: [],
        replacements: [{ contextId, terminal }],
      }).commit()
    },
    unregisterAdapter: (contextId) => {
      prepareAdapterRegistry({
        removeContextIds: [contextId],
        replacements: [],
      }).commit()
    },
    prepareAdapterRegistry,
    pollOnce,
    startPolling: () => {
      schedulePoll()
    },
    stop: () => {
      if (stopPromise !== null) return stopPromise
      stopPromise = (async () => {
        stopped = true
        /* Parked waits end first and synchronously: a bounded wait must
           never be the reason retirement waits (§5). */
        mail.drain()
        for (const starting of [...startingAgents.values()]) {
          if (starting.phase === "result") starting.settle()
        }
        timers.clearTimeout(pollTimer)
        presence.stop()
        await (inFlightPoll ?? Promise.resolve())
        const ownedAtStop = [...ownedTerminalSpawns]
        await Promise.all(
          ownedAtStop.map(async (owned) => {
            if (owned.phase !== "committing") {
              await retireTerminalSpawn(owned)
            }
            await owned.lifecycle
          }),
        )
        await Promise.all(
          cleanupObligations().flatMap((obligation) =>
            obligation.inFlight === undefined ? [] : [obligation.inFlight],
          ),
        )
        await mapConcurrent(
          cleanupObligations(),
          ALIVE_POLL_CONCURRENCY,
          (obligation) => attemptOrphanCleanup(obligation, "shutdown"),
        )
        for (const obligation of cleanupObligations()) {
          console.error(
            "[tend] a retired adapter call could not be reconciled:",
            obligation.terminal.id,
            obligation.terminalSessionId,
            messageOf(obligation.lastFailure),
          )
        }
        for (const owned of ownedTerminalSpawns) {
          console.error(
            "[tend] a retired adapter call could not be reconciled:",
            owned.terminal.id,
            messageOf(owned.lastFailure),
          )
        }
      })()
      return stopPromise
    },
  }
}
