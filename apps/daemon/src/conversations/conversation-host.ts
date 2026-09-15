/**
 * The conversation host: pi children held as direct daemon children, beside
 * the terminal registry — same document, same writer, different custody.
 *
 * Custody rules (ruling 3 of the chat-surface plan):
 *   - pi is a child of the owning daemon. The owning daemon stopping stops
 *     its conversations; the session file is the durable transcript, so a
 *     revive resumes the conversation whole. Only an in-flight turn is lost.
 *   - Daemon restart marks conversation records resting (`bootReconcile`)
 *     and stamps them `restedByDaemon`; the sidecar's boot sweep
 *     (`boot-revive.ts`) revives exactly those, in the background:
 *     alive false, status exited, pending dialogs dropped — the asker died
 *     with the child, and a dialog nobody is waiting on is not pending.
 *   - Revive re-mints the credential token and bumps the epoch — the child
 *     incarnation counter every stream consumer keys its cache on.
 *
 * Ordering law: **the record commits before the child stands.** pi's
 * extension resolves its credential against the durable document at boot,
 * so a child spawned before its token is published would discover no Tend
 * tools — the credential-publication race, closed here by construction. A
 * child that then fails to stand takes its record back (spawn) or rests it
 * (revive).
 *
 * Verbs on one session are serialized through a per-id gate: a kill cannot
 * interleave a revive's publish-then-adopt, and stop() drains every gate
 * before it takes the children.
 *
 * Summary writes are COARSE-TRANSITION-ONLY: agent start/settled, a dialog
 * asked or answered, exit, revive. Never per delta — the board snapshot is
 * a glance, not a feed. Transcript bodies live here in memory and in pi's
 * session file; the state document never carries them.
 */

import { linkShapeInDocument, unlinkSessionInDocument } from "../sessions/session-boards"
import type {
  AgentProgram,
  ConversationControlChange,
  ConversationForkAnswer,
  ConversationForkMessage,
  SessionRef,
  SpawnLink,
  UploadedFile,
} from "../../../../packages/tend/src/index"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../../packages/protocol/src/wire-vocabulary"
import { lstat, mkdir, readFile, stat, unlink } from "node:fs/promises"
import { ATTACHMENT_MANIFEST_HEADER, ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { createReadStream } from "node:fs"
import { createInterface } from "node:readline"
import { dirname, join, resolve } from "node:path"
import type { MachineFileStore } from "../machines/machine-files"

import { createProgramAdapterPathPolicy } from "../agents/source"
import { prepareLaunchFiles, verifyLaunchFiles, removeLaunchFiles, reconcileLaunchFiles } from "./launch-files"
import { processGroupLedger, reapProcessGroups } from "./process-groups"
import type {
  ConversationConfigured,
  ConversationSummary,
  SessionLifecycleOwner,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { Effect } from "effect"
import type { StateWriter } from "../state/state-writer"
import { OwnerFileCommitUncertainError } from "../state/owner-file"
import {
  initialConversationState,
  reduceConversationEvent,
  summarizeConversation,
  withCompactionFinished,
  withCompactionStarted,
  withConversationDraft,
  withExit,
  withReconciled,
  withRequestAnswered,
  type ConversationState,
} from "./conversation-state"
import {
  PiRpcRefusal,
  spawnPiRpc,
  type PiCommand,
  type PiEvent,
  type PiImage,
  type PiRpcClient,
} from "./pi-rpc-client"
import { CONVERSATION_COMPACTION_TIMEOUT_MS } from "./timeouts"
import { report as defaultReport, type Report } from "../runtime/report"
import { speakably, messageOf } from "../../../../packages/protocol/src/errors"

const LOCAL_MACHINE_ID = "local"
const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_IMAGES_PER_PROMPT = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export { CONVERSATION_COMPACTION_TIMEOUT_MS } from "./timeouts"

/** pi's refusal, surfaced speakably — every command answer passes here. */
const requireAnswer = (answer: {
  command: string
  success: boolean
  error?: string
}): void => {
  if (!answer.success) {
    speakably(
      `pi refused the ${answer.command}: ${answer.error ?? "no answer"}.`,
    )
  }
}

/**
 * Whether a path pi named is a transcript this daemon owns (ledger 300, 2).
 *
 * A fork answers with the file the session's transcript becomes — the file
 * `sessions.delete` will one day unlink. Membership in the conversation store
 * by name is not enough: the name must stand on a regular file of the store's
 * own, so a symlink someone dropped there cannot make a delete reach out of
 * it. `lstat` reads the name, never what it points at.
 */
export const isStoredTranscript = async (
  path: string,
  directory: string,
): Promise<boolean> => {
  if (path === "" || resolve(dirname(path)) !== resolve(directory)) return false
  const standing = await lstat(path).catch(() => undefined)
  return standing !== undefined && standing.isFile()
}

const RESTING_TRANSCRIPT_MAX_BYTES = 64 * 1024 * 1024

export type ConversationTranscriptFacts = {
  messages: unknown[]
  messageEntryIds: Array<string | null>
  forkMessages: ConversationForkMessage[]
}

type PiSessionEntry = {
  id?: unknown
  parentId?: unknown
  type?: unknown
  message?: unknown
  summary?: unknown
  tokensBefore?: unknown
  timestamp?: unknown
  fromId?: unknown
  customType?: unknown
  content?: unknown
  display?: unknown
  details?: unknown
}

type TranscriptRow = { message: unknown; entryId: string | null }

const emptyTranscriptFacts = (): ConversationTranscriptFacts => ({
  messages: [],
  messageEntryIds: [],
  forkMessages: [],
})

const messageText = (content: unknown): string => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((block) => {
      if (typeof block !== "object" || block === null) return ""
      const record = block as Record<string, unknown>
      return record.type === "text" && typeof record.text === "string"
        ? record.text
        : ""
    })
    .join("")
}

const forkMessagesOf = (
  entries: PiSessionEntry[],
): ConversationForkMessage[] =>
  entries.flatMap((entry) => {
    if (
      entry.type !== "message" ||
      typeof entry.id !== "string" ||
      typeof entry.message !== "object" ||
      entry.message === null
    ) {
      return []
    }
    const message = entry.message as Record<string, unknown>
    if (message.role !== "user") return []
    const text = messageText(message.content)
    return text === "" ? [] : [{ entryId: entry.id, text }]
  })

const entryPathTo = (
  entries: PiSessionEntry[],
  leafId: unknown,
): PiSessionEntry[] => {
  if (typeof leafId !== "string") return []
  const byId = new Map<string, PiSessionEntry>()
  for (const entry of entries) {
    if (typeof entry.id === "string") byId.set(entry.id, entry)
  }
  const path: PiSessionEntry[] = []
  const visited = new Set<string>()
  let cursor = byId.get(leafId)
  while (cursor !== undefined) {
    if (typeof cursor.id !== "string" || visited.has(cursor.id)) break
    visited.add(cursor.id)
    path.push(cursor)
    cursor =
      typeof cursor.parentId === "string"
        ? byId.get(cursor.parentId)
        : undefined
  }
  return path.reverse()
}

/** Pi keeps compacted-away turns in its append-only path even though it
 *  replaces them in model context with a summary. Project that durable path
 *  into a display transcript so the summary is a visible boundary and the
 *  earlier turns remain available to the reader. */
const transcriptRowsOf = (entries: PiSessionEntry[]): TranscriptRow[] =>
  entries.flatMap((entry): TranscriptRow[] => {
    if (entry.type === "message" && entry.message !== undefined) {
      return [
        {
          message: entry.message,
          entryId: typeof entry.id === "string" ? entry.id : null,
        },
      ]
    }
    const timestamp =
      typeof entry.timestamp === "string"
        ? Date.parse(entry.timestamp)
        : typeof entry.timestamp === "number"
          ? entry.timestamp
          : 0
    if (entry.type === "compaction" && typeof entry.summary === "string") {
      return [
        {
          message: {
            role: "compactionSummary",
            summary: entry.summary,
            tokensBefore:
              typeof entry.tokensBefore === "number" ? entry.tokensBefore : 0,
            timestamp,
          },
          entryId: null,
        },
      ]
    }
    if (entry.type === "branch_summary" && typeof entry.summary === "string") {
      return [
        {
          message: {
            role: "branchSummary",
            summary: entry.summary,
            fromId: typeof entry.fromId === "string" ? entry.fromId : "",
            timestamp,
          },
          entryId: null,
        },
      ]
    }
    if (
      entry.type === "custom_message" &&
      typeof entry.customType === "string"
    ) {
      return [
        {
          message: {
            role: "custom",
            customType: entry.customType,
            content: entry.content ?? [],
            display: entry.display === true,
            details: entry.details,
            timestamp,
          },
          entryId: null,
        },
      ]
    }
    return []
  })

/**
 * Read a resting session's transcript straight from pi's session JSONL —
 * with local types, never pi's library (decision D5). The file is a header
 * line plus an id/parentId entry tree; the active path is the chain from
 * the last entry back to the root, and the messages on it are the
 * transcript. Read tolerantly: this is pi's file, and a line we do not
 * understand is skipped, not fatal.
 */
export const readRestingTranscript = async (
  sessionFile: string,
): Promise<ConversationTranscriptFacts> => {
  const entries: PiSessionEntry[] = []
  try {
    /* The bound is judged on the FILE's bytes, before anything loads. The
       lines stream: a 64 MiB transcript must not also exist twice as a
       string plus a split array just to be parsed. */
    const stats = await stat(sessionFile)
    if (!stats.isFile()) return emptyTranscriptFacts()
    if (stats.size > RESTING_TRANSCRIPT_MAX_BYTES) {
      throw new ConversationReadFailure("resource-limit", "Conversation history exceeds the 64 MiB source-file budget")
    }
    const lines = createInterface({
      input: createReadStream(sessionFile, { encoding: "utf8" }),
      crlfDelay: Infinity,
    })
    let consumedBytes = 0
    for await (const line of lines) {
      consumedBytes += Buffer.byteLength(line) + 1
      if (consumedBytes > RESTING_TRANSCRIPT_MAX_BYTES) {
        throw new ConversationReadFailure("resource-limit", "Conversation history grew beyond the 64 MiB source-file budget")
      }
      if (line.trim() === "") continue
      try {
        const parsed = JSON.parse(line) as PiSessionEntry
        if (typeof parsed === "object" && parsed !== null) entries.push(parsed)
      } catch {
        /* pi's file, pi's business */
      }
    }
  } catch (error) {
    if (error instanceof ConversationReadFailure) throw error
    return emptyTranscriptFacts()
  }
  /* Walk the active path from the leaf — the LAST id-bearing entry. */
  let leaf: PiSessionEntry | undefined
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (typeof entries[index]?.id !== "string") continue
    leaf = entries[index]
    break
  }
  const path = entryPathTo(entries, leaf?.id)
  /* A strange trailing line must not blank the transcript: when the walked
     path carries no messages but the file does, file order stands in. */
  const walked = transcriptRowsOf(path)
  const chosen = walked.length > 0 ? walked : transcriptRowsOf(entries)
  const tail = chosen
  return {
    messages: tail.map((row) => row.message),
    messageEntryIds: tail.map((row) => row.entryId),
    forkMessages: forkMessagesOf(entries),
  }
}

/** A summary at rest: the child is gone, and so is anything waiting on
 *  it — including the hand-line and the question it was asking; a dead
 *  agent narrates nothing and asks nothing. */
const restingSummary = (summary: ConversationSummary): ConversationSummary => {
  const { statusLine: _statusLine, question: _question, ask: _ask, ...rest } = summary
  return { ...rest, status: "exited", pendingRequests: 0 }
}

// ---------------------------------------------------------------------------
// The authoring-side spawn shape (S6's AgentProgram plugs in here verbatim)
// ---------------------------------------------------------------------------

export type AgentProgramSpawn = AgentProgram

export type ConversationSpawnInput = {
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  program: AgentProgramSpawn
  /** Sent as the first prompt once the child stands. */
  prompt?: string
  cwd?: string
  env?: Record<string, string>
  /** Worn before the first prompt, recorded, and re-worn at every revive —
   *  the one way a lane carries an explicit model. */
  model?: { provider: string; modelId: string }
  thinkingLevel?: string
  lifecycleOwner?: SessionLifecycleOwner
  /** Runs inside the record commit — the caller's lease/authority recheck
   *  at the exact moment the document accepts the session. */
  guard?: () => void
  /** The whiteboard shape this session stands for (Q13): linked in the
   *  record's own commit, unlinked if the child never stands. */
  link?: SpawnLink
  /** The delegating session (same context), recorded as `parentId`. */
  parent?: string
}

/** What a stream consumer hears. S5 wraps these in the wire envelope.
 *  Subscriptions outlive child incarnations: a revive re-greets every
 *  standing subscriber with the new epoch's hello + snapshot. */
export type ConversationStreamLine =
  | { type: "hello"; epoch: number }
  | { type: "snapshot"; state: ConversationState }
  | { type: "progress"; revision: number; event: PiEvent }
  /** The conversation left the board (kill): the stream is over, not idle. */
  | { type: "end" }

export type ConversationHost = {
  spawnInto(
    contextId: string,
    input: ConversationSpawnInput,
  ): Promise<{ id: string }>
  /** Ends the child and removes the record. The session file stays — a
   *  transcript is not the daemon's to destroy. `guard` runs inside the
   *  removal commit with the record as it stands then — the caller's
   *  ownership and lease recheck at the moment it matters. */
  kill(
    id: string,
    options?: { guard?: (record: SessionRecord, ownerContextId: string) => void },
  ): Promise<void>
  /** Resumes the session file under a fresh token and the next epoch.
   *  Reviving an alive conversation is a successful no-op (§5). */
  revive(id: string): Promise<void>
  /** Stops the child and rests the record in place — archive's half of
   *  custody, where kill removes the record and this keeps it whole. A
   *  resting conversation is a no-op. */
  rest(id: string): Promise<void>
  /** Permanently remove the durable resources retained by archive. */
  deleteArchived(id: string, sessionFile: string): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      mode?: "steer" | "followUp"
    },
  ): Promise<void>
  /** Speak committed mail into a standing lane: a turn of its own when the
   *  agent has settled, a queued follow-up when one is already running.
   *  Refuses when no child is standing — revive first. */
  deliverMail(id: string, message: string): Promise<void>
  /** Replace the durable unsent composer words. Works while resting too;
   *  the next revive seeds them into the conversation stream. */
  draft(id: string, draft: string): Promise<void>
  abort(id: string): Promise<void>
  /** Relays a dialog answer and clears it from the pending queue. */
  respond(
    id: string,
    requestId: string,
    response:
      | { value: unknown }
      | { confirmed: boolean }
      | { cancelled: true },
  ): Promise<void>
  configure(
    id: string,
    change: ConversationControlChange,
    options?: { guard?: (record: SessionRecord, ownerContextId: string) => void },
  ): Promise<void>
  /** pi's `/fork`: replace the active session file before one user entry
   *  and return that message for the composer to edit. */
  fork(id: string, entryId: string): Promise<ConversationForkAnswer>
  agentInfo(id: string): Promise<{
    commands: unknown
    models: unknown
    thinkingLevels: unknown
    stats: unknown
  }>
  /** The in-memory snapshot — defined only while a child is running; a
   *  resting session is served from its durable session file. */
  transcript(id: string): ConversationState | undefined
  /** The durable transcript off the session file (decision D5). */
  readRestingTranscript(sessionFile: string): Promise<ConversationTranscriptFacts>
  subscribe(
    id: string,
    listener: (line: ConversationStreamLine) => void,
  ): () => void
  /** Boot reconciliation: every conversation record claiming alive has no
   *  child in a fresh daemon — mark them resting. */
  bootReconcile(): Promise<void>
  stop(): Promise<void>
}

// ---------------------------------------------------------------------------

type Running = {
  readonly scope: DaemonScope
  readonly sessionId: string
  epoch: number
  client: PiRpcClient
  state: ConversationState
  reconcileGeneration: number
  /** When the summary last reached the writer — the heartbeat throttle's
   *  clock, so a long streaming turn still moves the durable revision. */
  summaryWrittenAt?: number
  /** Event-driven throttle only; no timer or second lifecycle owner. */
  diagnosticReportedAt?: number
}

const CONVERSATION_DIAGNOSTIC_INTERVAL_MS = 60_000

export const reportConversationDiagnostic = (
  entry: { diagnosticReportedAt?: number },
  diagnostic: string | undefined,
  report: Report,
  now = Date.now(),
): void => {
  if (diagnostic === undefined) return
  if (entry.diagnosticReportedAt !== undefined && now - entry.diagnosticReportedAt < CONVERSATION_DIAGNOSTIC_INTERVAL_MS) return
  entry.diagnosticReportedAt = now
  report(`[tend] ${diagnostic}`)
}

/** `lastActiveAt` moves on a coarse turn of the conversation — a run
 *  started or settled, an ask raised or answered — never on a draft or a
 *  heartbeat (ledger 18 a). */
const withActivityStamp = (
  before: SessionRecord,
  after: SessionRecord,
): SessionRecord => {
  if (after === before || before.run?.kind !== "conversation" || after.run?.kind !== "conversation") return after
  const moved =
    before.run.summary.status !== after.run.summary.status ||
    before.run.summary.pendingRequests !== after.run.summary.pendingRequests
  return moved ? { ...after, lastActiveAt: new Date().toISOString() } : after
}

const mapConversationRecord = (
  document: StateDocument,
  id: string,
  map: (session: SessionRecord) => SessionRecord,
): { document: StateDocument; changed: boolean } => {
  let changed = false
  const next = {
    ...document,
    contexts: document.contexts.map((context) => ({
      ...context,
      sessions: context.sessions.map((session) => {
        if (session.id !== id) return session
        const mapped = map(session)
        if (mapped !== session) changed = true
        return withActivityStamp(session, mapped)
      }),
    })),
  }
  return { document: next, changed }
}

export const createConversationHost = (options: {
  scope: DaemonScope
  writer: StateWriter
  socketPath: string
  conversationsDirectory: string
  files: Pick<MachineFileStore, "claim" | "releaseSession">
  machineId?: string
  programAdapterBinDirectory?: string
  inheritedPath?: string
  /** Foreign process boundary for lifecycle verification. */
  spawnProcess?: Parameters<typeof spawnPiRpc>[1]["spawn"]
}): ConversationHost => {
  const { writer, socketPath, conversationsDirectory } = options
  const machineFiles = options.files
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const pathPolicy =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const inheritedPath = options.inheritedPath ?? process.env.PATH

  const running = new Map<string, Running>()
  const scope = options.scope.child(() => { running.clear() })
  const operations = scope.child()
  const incarnations = scope.child()
  const subscriptions = scope.child()
  const assertOpen = () => { if (!scope.accepting) speakably("The daemon is stopping.") }

  const admit = <Value>(work: () => Promise<Value>): Promise<Value> => {
    const reply = Promise.withResolvers<Value>()
    const finished = Promise.withResolvers<void>()
    try {
      assertOpen()
      operations.runFork(Effect.promise(() => finished.promise).pipe(Effect.uninterruptible))
      // Register custody before entering the existing synchronous async boundary.
      Promise.resolve(work()).then(reply.resolve, reply.reject).finally(() => finished.resolve())
    } catch (error) { reply.reject(error); finished.resolve() }
    return reply.promise
  }
  const admitted = <Args extends unknown[], Value>(work: (...args: Args) => Promise<Value>) =>
    (...args: Args): Promise<Value> => admit(() => work(...args))
  const reportClose = (what: string) => (error: unknown) => {
    defaultReport(`[tend] ${what} did not close cleanly:`, messageOf(error))
  }
  const report = (owner: DaemonScope, work: () => Promise<void>, label: string) => {
    if (!owner.accepting) return
    const finished = Promise.withResolvers<void>()
    owner.runFork(Effect.promise(() => finished.promise).pipe(Effect.uninterruptible))
    const failed = (error: unknown) => { defaultReport(label, messageOf(error)) }
    try { Promise.resolve(work()).catch(failed).finally(() => finished.resolve()) }
    catch (error) { failed(error); finished.resolve() }
  }

  /** Subscribers by session — deliberately OUTSIDE Running, so a stream
   *  opened on a resting session hears the revive, and one opened on a
   *  running session survives its exit. */
  type Subscriber = { listen(line: ConversationStreamLine): void; scope: DaemonScope }
  const subscribers = new Map<string, Set<Subscriber>>()
  /** One verb at a time per session: spawn/kill/revive interleavings are
   *  unrepresentable rather than CAS-caught after the fact. */
  const gates = new Map<string, Promise<void>>()

  const withGate = async <Value>(
    id: string,
    work: () => Promise<Value>,
  ): Promise<Value> => {
    const previous = gates.get(id) ?? Promise.resolve()
    let release!: () => void
    const turn = new Promise<void>((resolve) => {
      release = resolve
    })
    const queued = previous.then(() => turn)
    gates.set(id, queued)
    await previous
    try {
      assertOpen()
      return await work()
    } finally {
      release()
      if (gates.get(id) === queued) gates.delete(id)
    }
  }

  const mintToken = (): string => crypto.randomUUID().replaceAll("-", "")

  /** The same credential sandwich terminal spawns get (§5): injected at
   *  spawn over the authored env, never part of the record. */
  const credentialedEnv = (
    authored: Record<string, string> | undefined,
    token: string,
  ): Record<string, string> => ({
    ...(process.env as Record<string, string>),
    ...authored,
    ...(pathPolicy === undefined
      ? {}
      : pathPolicy.environmentFor(authored?.PATH ?? inheritedPath)),
    TEND_SOCKET: socketPath,
    TEND_SESSION_TOKEN: token,
  })

  const requireConversation = (
    id: string,
    document = writer.current(),
  ): { contextId: string; session: SessionRecord } => {
    for (const context of document.contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) {
        if (session.run?.kind !== "conversation") {
          speakably(`The session "${id}" is not a conversation.`)
        }
        return { contextId: context.id, session }
      }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  const requireRunning = (id: string): Running => {
    requireConversation(id)
    const current = running.get(id)
    if (current === undefined) {
      speakably(`The session "${id}" is resting — revive it first.`)
    }
    return current
  }

  const broadcast = (id: string, line: ConversationStreamLine): void => {
    for (const listener of [...(subscribers.get(id) ?? [])]) {
      try {
        listener.listen(line)
      } catch {
        /* a subscriber's bug is its own */
      }
    }
  }

  const writeSummary = async (
    entry: Running,
    aliveOverride?: boolean,
  ): Promise<void> => {
    const summary: ConversationSummary = summarizeConversation(entry.state)
    await writer.writeIfChanged((document) => {
      const { document: next, changed } = mapConversationRecord(
        document,
        entry.sessionId,
        (session) => {
          if (session.run?.kind !== "conversation") return session
          /* A newer incarnation owns the record now — this write is stale. */
          if (session.run.summary.epoch > entry.epoch) return session
          return {
            ...session,
            ...(aliveOverride === undefined ? {} : { alive: aliveOverride }),
            run: { ...session.run, summary },
          }
        },
      )
      return changed ? next : undefined
    })
  }

  /** A summary write behind an event has no caller to answer — a failure is
   *  reported, never swallowed. */
  const SUMMARY_HEARTBEAT_MS = 60_000

  const writeSummaryReported = (entry: Running): void => {
    entry.summaryWrittenAt = Date.now()
    report(entry.scope, () => writeSummary(entry),
      `[tend] a conversation summary write failed for "${entry.sessionId}":`)

  }

  /** Match pi's active-context messages back to their durable session
   *  entries. Compaction can synthesize context messages, so unmatched
   *  rows honestly carry null while later real entries may still match. */
  const entryFacts = (
    messages: unknown[],
    data: unknown,
  ): {
    messages: unknown[]
    messageEntryIds: Array<string | null>
    forkMessages: ConversationForkMessage[]
  } => {
    if (typeof data !== "object" || data === null) {
      return {
        messages,
        messageEntryIds: messages.map(() => null),
        forkMessages: [],
      }
    }
    const record = data as Record<string, unknown>
    const entries = Array.isArray(record.entries)
      ? (record.entries as PiSessionEntry[])
      : []
    const active = entryPathTo(entries, record.leafId)
    if (active.some((entry) => entry.type === "compaction")) {
      const rows = transcriptRowsOf(active)
      return {
        messages: rows.map((row) => row.message),
        messageEntryIds: rows.map((row) => row.entryId),
        forkMessages: forkMessagesOf(entries),
      }
    }
    const messageEntries = active.filter(
      (entry) => entry.type === "message" && entry.message !== undefined,
    )
    let after = -1
    const messageEntryIds = messages.map((message) => {
      const source = JSON.stringify(message)
      const found = messageEntries.findIndex(
        (entry, index) => index > after && JSON.stringify(entry.message) === source,
      )
      if (found === -1) return null
      after = found
      const id = messageEntries[found]?.id
      return typeof id === "string" ? id : null
    })
    return { messages, messageEntryIds, forkMessages: forkMessagesOf(entries) }
  }

  /** pi's current facts, read tolerantly: the transcript plus model,
   *  thinking level, and stats. One reader for the spawn seed and the
   *  settle reconcile — they must never drift apart. */
  const readAgentFacts = async (
    client: PiRpcClient,
    options?: { stats?: boolean },
  ): Promise<{
    messages?: unknown[]
    messageEntryIds?: Array<string | null>
    forkMessages?: ConversationForkMessage[]
    model?: unknown
    thinkingLevel?: string
    stats?: unknown
    failure?: string
  }> => {
    const [messages, entries, state, stats] = await Promise.all([
      client.request({ type: "get_messages" }),
      client.request({ type: "get_entries" }),
      client.request({ type: "get_state" }),
      options?.stats === true
        ? client.request({ type: "get_session_stats" })
        : Promise.resolve(undefined),
    ])
    const messagesData = (messages.success ? messages.data : undefined) as
      | { messages?: unknown[] }
      | undefined
    const stateData = (state.success ? state.data : undefined) as
      | { model?: unknown; thinkingLevel?: string }
      | undefined
    const transcriptMessages = Array.isArray(messagesData?.messages)
      ? messagesData.messages
      : undefined
    const durable = entryFacts(
      transcriptMessages ?? [],
      entries.success ? entries.data : undefined,
    )
    return {
      ...(transcriptMessages !== undefined
        ? {
            messages: durable.messages,
            messageEntryIds: durable.messageEntryIds,
            forkMessages: durable.forkMessages,
          }
        : { failure: messages.error ?? "malformed answer" }),
      ...(stateData?.model === undefined ? {} : { model: stateData.model }),
      ...(typeof stateData?.thinkingLevel === "string"
        ? { thinkingLevel: stateData.thinkingLevel }
        : {}),
      ...(stats?.success === true && stats.data !== undefined
        ? { stats: stats.data }
        : {}),
    }
  }

  /** The settle reconcile: progress was paint; the transcript is re-read
   *  whole, with the model/thinking/stats facts beside it. A failed or
   *  superseded read is NOT authoritative — nothing is broadcast then. */
  const reconcile = async (
    entry: Running,
    finish: (state: ConversationState) => ConversationState = (state) => state,
  ): Promise<void> => {
    const generation = (entry.reconcileGeneration += 1)
    const facts = await readAgentFacts(entry.client, { stats: true })
    if (
      running.get(entry.sessionId) !== entry ||
      entry.reconcileGeneration !== generation
    ) {
      return
    }
    if (facts.messages === undefined) {
      defaultReport(
        `[tend] a settle reconcile could not re-read "${entry.sessionId}": ${facts.failure}`,
      )
      return
    }
    entry.state = finish(withReconciled(entry.state, facts))
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    await writeSummary(entry)
  }

  const handleEvent = (entry: Running, event: PiEvent): void => {
    if (running.get(entry.sessionId) !== entry) return
    // A compaction read can still be in flight when the held prompt starts.
    // Its older facts must not replace messages delivered by the next turn.
    if (event.type === "agent_start" || event.type === "message_end") entry.reconcileGeneration += 1
    const { state, coarse, diagnostic } = reduceConversationEvent(entry.state, event)
    entry.state = state
    reportConversationDiagnostic(entry, diagnostic, defaultReport)
    broadcast(entry.sessionId, {
      type: "progress",
      revision: state.revision,
      event,
    })
    if (coarse) {
      /* A coarse transition is snapshot truth (a dialog joined the pending
         queue, the agent started): subscribers hear it as the snapshot it
         is — the progress line alone would leave a consumer that missed it
         waiting on a settle that a blocked dialog forbids. */
      broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
      /* And it lands on the board NOW — a reconcile that cannot re-read
         the transcript must not leave the glance saying running forever. */
      writeSummaryReported(entry)
    } else if (
      Date.now() - (entry.summaryWrittenAt ?? 0) >= SUMMARY_HEARTBEAT_MS
    ) {
      /* The heartbeat: a healthy turn can stream and run tools for many
         minutes without one coarse transition, and a stall watcher reading
         the durable revision must see THIS liveness — so the summary lands
         on a throttle during progress, never per delta. */
      writeSummaryReported(entry)
    }
    if (event.type === "agent_settled" || event.type === "compaction_end") {
      report(entry.scope, () => reconcile(entry),
        `[tend] a settle reconcile failed for "${entry.sessionId}":`)

    }
  }

  const handleExit = async (
    entry: Running,
    exit: { code: number | null; stderrTail: string },
  ): Promise<void> => {
    /* A kill or revive that already replaced this incarnation owns the
       record; this exit is then history, not news. */
    if (running.get(entry.sessionId) !== entry) return
    running.delete(entry.sessionId)
    entry.state = withExit(entry.state, exit)
    /* The exit snapshot goes to the subscribers standing right now; the
       state itself is not retained. A later reader takes the durable path —
       the same one a daemon restart already serves (D5): the stream greets
       from the record's epoch and `sessions.transcript` reads the session
       file. A long-lived daemon no longer pins every exited conversation's
       transcript in memory. */
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    await writeSummary(entry, false)
  }

  /** Spawn the child and seed its facts. The record already exists (the
   *  ordering law above); adoption into the registry is the caller's next
   *  act, after which boot events replay to the handlers. */
  const standUpChild = async (input: {
    sessionId: string
    epoch: number
    token: string
    draft: string
    executable: string
    args: string[]
    cwd?: string
    env?: Record<string, string>
  }): Promise<Running> => {
    assertOpen()
    const childScope = incarnations.child()
    let client: PiRpcClient
    try {
      client = await spawnPiRpc({
        executable: input.executable,
        args: input.args,
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
        env: credentialedEnv(input.env, input.token),
      }, {
        scope: childScope,
        spawn: options.spawnProcess,
        /* The child's process group is noted beside its launch files, so a
           boot after a crash can end what this daemon no longer holds. */
        processGroup: { ledger: processGroupLedger(conversationsDirectory, input.sessionId) },
      })
    } catch (error) {
      try { await childScope.close() }
      catch (cleanup) { throw new AggregateError([error, cleanup], "Conversation startup and cleanup failed.") }
      if (error instanceof PiRpcRefusal) speakably(error.message)
      throw error
    }
    const entry: Running = {
      scope: childScope,
      sessionId: input.sessionId,
      epoch: input.epoch,
      client,
      state: {
        ...initialConversationState(input.epoch, input.draft),
        status: "idle",
      },
      reconcileGeneration: 0,
    }
    /* Seed the transcript and facts from the session file pi just opened —
       for a fresh session this is empty; for a revive it is the whole
       history, returned without a model call. */
    try {
      const facts = await readAgentFacts(client)
      assertOpen()
      entry.state = withReconciled(entry.state, facts)
      return entry
    } catch (error) {
      try { await childScope.close() }
      catch (cleanup) { throw new AggregateError([error, cleanup], "Conversation seeding and cleanup failed.") }
      throw error
    }
  }

  /** Registry first, handlers second: `events()` replays everything the
   *  child said before adoption, and the replay must find an adopted entry
   *  or boot-time dialogs would be dropped on the floor. */
  const adopt = (entry: Running): void => {
    running.set(entry.sessionId, entry)
    entry.scope.own(entry.client.events(event => handleEvent(entry, event)))
    report(entry.scope, async () => {
      try {
        const exit = await entry.client.exited
        await entry.client.closed
        await handleExit(entry, exit)
      } finally { void entry.scope.close().catch(reportClose(`the conversation "${entry.sessionId}"`)) }
    }, `[tend] a conversation exit could not be recorded for "${entry.sessionId}":`)
  }

  const takeChild = (entry: Running): Promise<void> => entry.scope.close()

  const spawnInto = async (
    contextId: string,
    input: ConversationSpawnInput,
  ): Promise<{ id: string }> => {
    if (!scope.accepting) speakably("The daemon is stopping.")
    if (typeof input.displayName !== "string" || input.displayName === "") {
      speakably("A conversation needs a display name.")
    }
    if (input.subtitle !== undefined && typeof input.subtitle !== "string") {
      speakably("A conversation subtitle must be a string.")
    }
    if (input.refs !== undefined && !Array.isArray(input.refs)) {
      speakably("A conversation's refs must be an array.")
    }
    const displayName = input.displayName
    const subtitle = input.subtitle
    const refs = input.refs
    const context = writer
      .current()
      .contexts.find((candidate) => candidate.id === contextId)
    if (context === undefined) {
      speakably(`The context "${contextId}" is not on the board.`)
    }
    await mkdir(conversationsDirectory, { recursive: true, mode: 0o700 })
    const id = `sess-${crypto.randomUUID().slice(0, 13)}`
    const token = mintToken()
    const sessionFile = join(conversationsDirectory, `${id}.jsonl`)
    return withGate(id, async () => {
      const prepared = await prepareLaunchFiles(conversationsDirectory, id, input.program.files)
      try {
      const launch = input.program.command({ sessionFile, files: prepared.files })
      const launchEnv = launch.env === undefined && input.env === undefined ? undefined : { ...launch.env, ...input.env }
      /* Record FIRST: pi resolves its credential against the durable
         document at boot, so the token must be published before the child
         exists. A child that fails to stand takes the record back below. */
      await writer.write((document: StateDocument) => {
        /* The caller's authority is judged when the document accepts the
           record, not when the verb began — a retired activation's spawn
           refuses here. */
        input.guard?.()
        if (!document.contexts.some((candidate) => candidate.id === contextId)) {
          speakably(`The context "${contextId}" is not on the board.`)
        }
        /* One accept: the record and its link enter together. */
        const linked =
          input.link === undefined
            ? document
            : linkShapeInDocument(document, input.link, { kind: "user" }, id)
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
                      ...(subtitle === undefined ? {} : { subtitle }),
                      ...(refs === undefined ? {} : { refs }),
                      alive: true,
                      machine: machineId,
                      terminal: input.program.id,
                      terminalSessionId: null,
                      token,
                      launch: {
                        executable: launch.executable,
                        args: launch.args,
                        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
                        ...(launchEnv === undefined ? {} : { env: launchEnv }),
                      },
                      card: { context: null, agent: null },
                      ...(input.lifecycleOwner === undefined
                        ? {}
                        : { lifecycleOwner: input.lifecycleOwner }),
                      createdAt: spawnedAt,
                      lastActiveAt: spawnedAt,
                      /* Judged again at the commit: a parent that left the
                         context meanwhile tethers nothing. */
                      ...(input.parent !== undefined && candidate.sessions.some((session) => session.id === input.parent)
                        ? { parentId: input.parent }
                        : {}),
                      run: {
                        kind: "conversation",
                        program: input.program.id,
                        sessionFile,
                        ...(Object.keys(prepared.manifest).length ? { files: prepared.manifest } : {}),
                        summary: summarizeConversation(
                          initialConversationState(1),
                        ),
                        ...(input.model === undefined &&
                        input.thinkingLevel === undefined
                          ? {}
                          : {
                              configured: {
                                ...(input.model === undefined
                                  ? {}
                                  : { model: input.model }),
                                ...(input.thinkingLevel === undefined
                                  ? {}
                                  : { thinkingLevel: input.thinkingLevel }),
                              },
                            }),
                      },
                    },
                  ],
                }
              : candidate,
          ),
        }
      })
      const removeRecord = async (): Promise<void> => {
        await writer
          .write((document: StateDocument) => {
            /* The link leaves with the record: no shape stands for a
               session that never was. */
            const unlinked = unlinkSessionInDocument(document, id)
            return {
              ...unlinked,
              contexts: unlinked.contexts.map((candidate) => ({
                ...candidate,
                sessions: candidate.sessions.filter(
                  (session) => session.id !== id,
                ),
              })),
            }
          })
          .catch((writeError) => {
            defaultReport(
              `[tend] a failed conversation spawn could not remove "${id}":`,
              messageOf(writeError),
            )
          })
      }
      let entry: Running
      try {
        entry = await standUpChild({
          sessionId: id,
          epoch: 1,
          token,
          draft: "",
          executable: launch.executable,
          args: launch.args,
          ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
          ...(launchEnv === undefined ? {} : { env: launchEnv }),
        })
        if (!scope.accepting) {
          await takeChild(entry)
          speakably("The daemon is stopping.")
        }
      } catch (error) {
        /* The child never stood: the record leaves with the refusal. */
        await removeRecord()
        throw error
      }
      adopt(entry)
      writeSummaryReported(entry)
      const unspawn = async (refusal: string): Promise<never> => {
        /* A spawn that cannot wear its configuration or speak its first
           word did not happen: the child and the record both leave, so a
           retry cannot pile up sessions the caller never learned the ids
           of. */
        running.delete(id)
        await takeChild(entry)
        await removeRecord()
        speakably(refusal)
      }
      const worn = await wearConfigured(entry, {
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: input.thinkingLevel }),
      })
      if (worn !== undefined) {
        await unspawn(`The conversation refused its configuration: ${worn}.`)
      }
      if (input.model !== undefined || input.thinkingLevel !== undefined) {
        /* The glance must not sit on the profile default a promptless
           spawn would otherwise show until its first coarse transition. */
        writeSummaryReported(entry)
      }
      if (input.prompt !== undefined && input.prompt !== "") {
        const answer = await entry.client.request({
          type: "prompt",
          message: input.prompt,
        })
        if (!answer.success) {
          await unspawn(
            `The conversation refused its first prompt: ${answer.error ?? "no answer"}.`,
          )
        }
      }
      return { id }
      } catch (error) {
        // A failed durable removal keeps its source files with the retained record.
        if (!(error instanceof OwnerFileCommitUncertainError) && !writer.current().contexts.some(context => context.sessions.some(session => session.id === id))) {
          try { await removeLaunchFiles(conversationsDirectory, id) }
          catch (cleanup) { throw new AggregateError([error, cleanup], "Program launch cleanup failed.") }
        }
        throw error
      }
    })
  }

  /** Puts the recorded configuration on a standing child — spawn's and
   *  revive's shared half. Answers the refusal instead of throwing so the
   *  callers own their distinct cleanups. */
  const wearConfigured = async (
    entry: Running,
    configured: ConversationConfigured,
  ): Promise<string | undefined> => {
    if (configured.model !== undefined) {
      const answer = await entry.client.request({
        type: "set_model",
        provider: configured.model.provider,
        modelId: configured.model.modelId,
      })
      if (!answer.success) return answer.error ?? "the model was refused"
    }
    if (configured.thinkingLevel !== undefined) {
      const answer = await entry.client.request({
        type: "set_thinking_level",
        level: configured.thinkingLevel,
      })
      if (!answer.success) {
        return answer.error ?? "the thinking level was refused"
      }
    }
    if (
      configured.model !== undefined ||
      configured.thinkingLevel !== undefined
    ) {
      /* The seeded facts predate the wearing — re-read them, so the first
         glance already tells the truth about the model. */
      entry.state = withReconciled(entry.state, await readAgentFacts(entry.client))
    }
    return undefined
  }

  const kill = async (
    id: string,
    options?: {
      guard?: (record: SessionRecord, ownerContextId: string) => void
    },
  ): Promise<void> =>
    withGate(id, async () => {
      const found = requireConversation(id)
      const epoch =
        found.session.run?.kind === "conversation"
          ? found.session.run.summary.epoch
          : 0
      const entry = running.get(id)
      if (entry !== undefined) {
        /* Leave the registry first: the exit handler must not write a
           resting summary over a record this verb is removing. */
        running.delete(id)
        await takeChild(entry)
      }
      /* An open stream on a killed conversation would otherwise wait
         forever on a socket with no idle timeout — say goodbye first. */
      broadcast(id, { type: "end" })
      for (const subscriber of subscribers.get(id) ?? []) void subscriber.scope.close().catch(reportClose(`a stream on the killed conversation "${id}"`))
      subscribers.delete(id)
      await writer.write((document: StateDocument) => {
        for (const context of document.contexts) {
          const current = context.sessions.find(
            (candidate) => candidate.id === id,
          )
          if (current === undefined) continue
          if (
            current.run?.kind === "conversation" &&
            current.run.summary.epoch > epoch
          ) {
            speakably(`The session "${id}" was revived mid-kill.`)
          }
          /* The caller's walls, re-judged against the record as it stands
             at commit — ownership after a concurrent move, a lease after a
             reload. */
          options?.guard?.(current, context.id)
        }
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
      await machineFiles.releaseSession(id).catch((error: unknown) => {
        /* The record is already gone. Report the cleanup failure without
           turning a successful kill into a retryable-looking refusal; the
           machine store's next reconciliation will release the stale claim. */
        defaultReport(
          `[tend] attachment cleanup for deleted session "${id}" failed:`,
          error,
        )
      })
      await removeLaunchFiles(conversationsDirectory, id).catch((error: unknown) => {
        defaultReport(`[tend] program source cleanup for deleted session "${id}" failed; the next reconciliation will retry:`, error)
      })
    })

  const rest = async (id: string): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      const entry = running.get(id)
      if (entry === undefined) return
      /* Same custody order as an exit: registry first, then the child, then
         the record — the exit handler stays out because the entry left. */
      running.delete(id)
      await takeChild(entry)
      entry.state = withExit(entry.state, { code: null, stderrTail: "" })
      /* Not retained — see handleExit: the durable record serves readers. */
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry, false)
    })

  const deleteArchived = async (
    id: string,
    sessionFile: string,
  ): Promise<void> =>
    withGate(id, async () => {
      broadcast(id, { type: "end" })
      for (const subscriber of subscribers.get(id) ?? []) void subscriber.scope.close().catch(reportClose(`a stream on the deleted conversation "${id}"`))
      subscribers.delete(id)
      const transcriptCleanup =
        resolve(dirname(sessionFile)) === resolve(conversationsDirectory)
          ? unlink(sessionFile).catch((error: NodeJS.ErrnoException) => {
              if (error.code !== "ENOENT") throw error
            })
          : Promise.reject(
              new Error(
                `The archived transcript for "${id}" is outside Tend's conversation store.`,
              ),
            )
      const cleanup = await Promise.allSettled([
        transcriptCleanup,
        machineFiles.releaseSession(id),
        removeLaunchFiles(conversationsDirectory, id),
      ])
      const failure = cleanup.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      )
      if (failure !== undefined) throw failure.reason
    })

  const revive = async (id: string): Promise<void> =>
    withGate(id, async () => {
      if (!scope.accepting) speakably("The daemon is stopping.")
      const found = requireConversation(id)
      /* §5: reviving an alive session is a successful no-op. */
      if (found.session.alive || running.has(id)) return
      const run = found.session.run
      if (run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const expectedEpoch = run.summary.epoch
      const epoch = expectedEpoch + 1
      const token = mintToken()
      /* Publish the incarnation first — the credential law again. The gate
         holds kill/revive callers out until this settles one way. */
      await writer.write((document: StateDocument) => {
        const { document: next, changed } = mapConversationRecord(
          document,
          id,
          (session) => {
            if (
              session.run?.kind !== "conversation" ||
              session.alive ||
              session.run.summary.epoch !== expectedEpoch
            ) {
              speakably(`The session "${id}" changed mid-revive.`)
            }
            /* The attempt itself clears the daemon's mark: a revive that
               fails rests the record the ordinary way, and the next boot
               does not try it again. */
            const { restedByDaemon: _rested, ...run } = session.run
            return {
              ...session,
              alive: true,
              token,
              run: {
                ...run,
                summary: {
                  ...summarizeConversation(initialConversationState(epoch)),
                  epoch,
                },
              },
            }
          },
        )
        if (!changed) speakably(`The session "${id}" left the board mid-revive.`)
        return next
      })
      const restRecord = async (): Promise<void> => {
        await writer
          .writeIfChanged((document) => {
            const { document: next, changed } = mapConversationRecord(
              document,
              id,
              (session) =>
                session.run?.kind === "conversation" &&
                session.run.summary.epoch === epoch
                  ? {
                      ...session,
                      alive: false,
                      run: {
                        ...session.run,
                        summary: restingSummary(session.run.summary),
                      },
                    }
                  : session,
            )
            return changed ? next : undefined
          })
          .catch((error) => {
            defaultReport(
              `[tend] a failed revive could not rest "${id}":`,
              messageOf(error),
            )
          })
      }
      let entry: Running
      try {
        /* The recorded launch is the author's word, re-run verbatim — the
           session file inside it is what makes the resume whole. */
        await verifyLaunchFiles(conversationsDirectory, id, run.files)
        entry = await standUpChild({
          sessionId: id,
          epoch,
          token,
          draft: run.draft ?? "",
          executable: found.session.launch.executable,
          args: found.session.launch.args ?? [],
          ...(found.session.launch.cwd === undefined
            ? {}
            : { cwd: found.session.launch.cwd }),
          ...(found.session.launch.env === undefined
            ? {}
            : { env: found.session.launch.env }),
        })
        if (!scope.accepting) {
          await takeChild(entry)
          await restRecord()
          speakably("The daemon is stopping.")
        }
      } catch (error) {
        await restRecord()
        throw error
      }
      adopt(entry)
      /* The lane wears what it was configured with — a revive that would
         silently fall back to the profile default did not happen. */
      const worn = await wearConfigured(entry, run.configured ?? {})
      if (worn !== undefined) {
        running.delete(id)
        await takeChild(entry)
        entry.state = withExit(entry.state, { code: null, stderrTail: "" })
        /* Not retained — see handleExit. */
        broadcast(id, { type: "snapshot", state: entry.state })
        await restRecord()
        speakably(`The revived conversation refused its configuration: ${worn}.`)
      }
      broadcast(id, { type: "hello", epoch })
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry)
    })

  const prompt = async (
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      mode?: "steer" | "followUp"
    },
  ): Promise<void> => {
    const entry = requireRunning(id)
    if (entry.state.status === "compacting") {
      speakably("Wait for compaction to finish before sending a message.")
    }
    if (input.message.trim() === "" && (input.attachments?.length ?? 0) === 0) {
      speakably("A prompt needs words or an attachment.")
    }
    if (
      input.mode !== undefined &&
      input.attachments !== undefined
    ) {
      /* pi's steer/follow_up carry text only — dropping the images and
         reporting success would be a lie. */
      speakably("Attachments ride only an ordinary prompt, not a steer or follow-up.")
    }
    const attachmentLines: string[] = []
    const images: PiImage[] = []
    if ((input.attachments?.length ?? 0) > MAX_ATTACHMENTS_PER_PROMPT) {
      speakably(`A prompt can carry at most ${MAX_ATTACHMENTS_PER_PROMPT} attachments.`)
    }
    for (const attachment of input.attachments ?? []) {
      const path = await machineFiles.claim(id, attachment)
      if (attachment.mimeType.startsWith("image/")) {
        if (
          images.length >= MAX_IMAGES_PER_PROMPT ||
          attachment.sizeBytes > MAX_IMAGE_BYTES
        ) {
          speakably("A prompt can carry at most four images of at most 8 MiB each.")
        }
        images.push({
          type: "image",
          data: (await readFile(path)).toString("base64"),
          mimeType: attachment.mimeType,
        })
        continue
      }
      attachmentLines.push(
        `[Attached file "${attachment.name}" (${attachment.mimeType}, ${attachment.sizeBytes} bytes) is saved at: ${path}]`,
      )
    }
    const promptWords =
      input.message === "" && images.length > 0
        ? "Please inspect the attached files."
        : input.message
    const message =
      attachmentLines.length === 0
        ? promptWords
        : [promptWords, `${ATTACHMENT_MANIFEST_HEADER}\n${attachmentLines.join("\n")}`]
            .filter((part) => part !== "")
            .join("\n\n")
    // Pi decides against its current turn atomically; a stale streaming view
    // must not enqueue into an already idle agent's queue-only command.
    const command: PiCommand = {
      type: "prompt", message,
      ...(input.mode === undefined ? {} : { streamingBehavior: input.mode }),
      ...(images.length === 0 ? {} : { images }),
    }
    requireAnswer(await entry.client.request(command))
  }

  /** Mail delivery (§5). Committed mail is spoken into the lane by the
   *  daemon itself, never by whoever sent it: a settled agent takes it as
   *  its next turn, and one mid-turn takes it as a follow-up, which runs
   *  the moment that turn ends. The glance can go stale between the look
   *  and the word — a turn that started meanwhile refuses a plain prompt —
   *  so a refusal retries as the follow-up it should have been.
   *
   *  It refuses rather than swallows: a child that is not standing, or one
   *  mid-compaction (pi takes no words then), leaves the message
   *  undelivered, and mail-delivery.ts keeps its watermark back and speaks
   *  it again on a later commit. */
  const deliverMail = async (id: string, message: string): Promise<void> => {
    const entry = requireRunning(id)
    const words = { type: "prompt" as const, message }
    if (entry.state.status !== "running") {
      const answer = await entry.client.request(words)
      if (answer.success) return
    }
    requireAnswer(
      await entry.client.request({ ...words, streamingBehavior: "followUp" }),
    )
  }

  const draft = async (id: string, nextDraft: string): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      if (
        new TextEncoder().encode(nextDraft).byteLength >
        CONVERSATION_DRAFT_MAX_BYTES
      ) {
        speakably(
          `A conversation draft may be at most ${CONVERSATION_DRAFT_MAX_BYTES} UTF-8 bytes.`,
        )
      }
      await writer.writeIfChanged(
        (document) => {
          const { document: next, changed } = mapConversationRecord(
            document,
            id,
            (session) => {
              if (session.run?.kind !== "conversation") return session
              if ((session.run.draft ?? "") === nextDraft) return session
              const { draft: _standing, ...run } = session.run
              return {
                ...session,
                run:
                  nextDraft === ""
                    ? run
                    : { ...run, draft: nextDraft },
              }
            },
          )
          return changed ? next : undefined
        },
        () => {
          const live = running.get(id)
          if (live === undefined) return
          live.state = withConversationDraft(live.state, nextDraft)
          broadcast(id, { type: "snapshot", state: live.state })
        },
      )
    })

  /** Rebind the recorded AgentProgram launch to pi's replacement session
   *  file. The public AgentProgram contract hands the file to `command`;
   *  Tend's shipped pi adapter carries it as one argv item. Refuse before
   *  forking when a custom program hid it in a shape that cannot be
   *  durably rewritten. */
  const reboundLaunch = (
    session: SessionRecord,
    previousFile: string,
    nextFile?: string,
  ): SessionRecord["launch"] => {
    const args = session.launch.args ?? []
    const matches = args.reduce(
      (count, argument) => count + (argument === previousFile ? 1 : 0),
      0,
    )
    if (matches !== 1) {
      speakably(
        "This conversation's agent program does not expose its session file as one argument, so Tend cannot preserve a fork across revive.",
      )
    }
    if (nextFile === undefined) return session.launch
    return {
      ...session.launch,
      args: args.map((argument) =>
        argument === previousFile ? nextFile : argument,
      ),
    }
  }

  const fork = async (
    id: string,
    entryId: string,
  ): Promise<ConversationForkAnswer> =>
    withGate(id, async () => {
      const entry = requireRunning(id)
      if (entry.state.status === "running") {
        speakably("Wait for the current run to settle before forking it.")
      }
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const run = found.session.run
      const previousFile = run.sessionFile
      const expectedEpoch = entry.epoch
      const restAfterForkFailure = async (): Promise<void> => {
        running.delete(id)
        await takeChild(entry)
        await writer
          .writeIfChanged((document) => {
            const { document: next, changed } = mapConversationRecord(
              document,
              id,
              (session) =>
                session.run?.kind === "conversation" &&
                session.run.summary.epoch === expectedEpoch
                  ? {
                      ...session,
                      alive: false,
                      run: {
                        ...session.run,
                        summary: restingSummary(session.run.summary),
                      },
                    }
                  : session,
            )
            return changed ? next : undefined
          })
          .catch((error) => {
            defaultReport(
              `[tend] a failed fork could not rest "${id}":`,
              messageOf(error),
            )
          })
      }
      const abandonFork = async (message: string): Promise<never> => {
        await restAfterForkFailure()
        speakably(message)
      }
      /* Preflight the durable rewrite before pi changes sessions. */
      reboundLaunch(found.session, previousFile)
      const selected = entry.state.forkMessages.find(
        (message) => message.entryId === entryId,
      )

      const answer = await entry.client.request({ type: "fork", entryId })
      requireAnswer(answer)
      const result =
        typeof answer.data === "object" && answer.data !== null
          ? (answer.data as Record<string, unknown>)
          : {}
      if (result.cancelled === true) {
        return { cancelled: true, text: selected?.text ?? "" }
      }

      const stateAnswer = await entry.client.request({ type: "get_state" })
      try {
        requireAnswer(stateAnswer)
      } catch (error) {
        await restAfterForkFailure()
        throw error
      }
      const stateData =
        typeof stateAnswer.data === "object" && stateAnswer.data !== null
          ? (stateAnswer.data as Record<string, unknown>)
          : {}
      const nextFile = stateData.sessionFile
      if (
        typeof nextFile !== "string" ||
        !(await isStoredTranscript(nextFile, conversationsDirectory))
      ) {
        return abandonFork(
          "pi forked to a path that is not a file in Tend's conversation store.",
        )
      }
      const launch = reboundLaunch(found.session, previousFile, nextFile)
      const nextEpoch = expectedEpoch + 1

      entry.epoch = nextEpoch
      entry.state = {
        ...initialConversationState(nextEpoch),
        status: "idle",
      }
      const worn = await wearConfigured(entry, run.configured ?? {})
      if (worn !== undefined) {
        await abandonFork(
          `The forked conversation refused its configuration: ${worn}.`,
        )
      }
      const facts = await readAgentFacts(entry.client, { stats: true })
      if (facts.messages === undefined) {
        await abandonFork(
          `The forked conversation could not be read: ${facts.failure ?? "malformed answer"}.`,
        )
      }
      entry.state = withReconciled(entry.state, facts)

      try {
        await writer.write((document) => {
          const { document: next, changed } = mapConversationRecord(
            document,
            id,
            (session) => {
              if (
                session.run?.kind !== "conversation" ||
                !session.alive ||
                session.run.sessionFile !== previousFile ||
                session.run.summary.epoch !== expectedEpoch
              ) {
                speakably(`The session "${id}" changed mid-fork.`)
              }
              return {
                ...session,
                launch,
                run: {
                  ...session.run,
                  sessionFile: nextFile,
                  summary: summarizeConversation(entry.state),
                },
              }
            },
          )
          if (!changed) speakably(`The session "${id}" left the board mid-fork.`)
          return next
        })
      } catch (error) {
        await restAfterForkFailure()
        throw error
      }

      entry.summaryWrittenAt = Date.now()
      broadcast(id, { type: "hello", epoch: nextEpoch })
      broadcast(id, { type: "snapshot", state: entry.state })
      return {
        cancelled: false,
        text: typeof result.text === "string" ? result.text : selected?.text ?? "",
      }
    })

  const abort = async (id: string): Promise<void> => {
    const entry = requireRunning(id)
    requireAnswer(await entry.client.request({ type: "abort" }))
  }

  const respond = async (
    id: string,
    requestId: string,
    response:
      | { value: unknown }
      | { confirmed: boolean }
      | { cancelled: true },
  ): Promise<void> => {
    const entry = requireRunning(id)
    if (
      !entry.state.pendingRequests.some((request) => request.id === requestId)
    ) {
      speakably(
        `The dialog "${requestId}" is not pending — pi may have resolved it already.`,
      )
    }
    entry.client.notify({
      type: "extension_ui_response",
      id: requestId,
      ...response,
    })
    entry.state = withRequestAnswered(entry.state, requestId)
    broadcast(id, { type: "snapshot", state: entry.state })
    await writeSummary(entry)
  }

  const configure = async (
    id: string,
    change: ConversationControlChange,
    options?: { guard?: (record: SessionRecord, ownerContextId: string) => void },
  ): Promise<void> =>
    /* Model and thinking level are part of what the lane WEARS (the
       recorded configuration a revive replays) — so a resting conversation
       takes them onto the record alone, and the next revive applies them.
       Compaction needs a live child. Gated: the record mutation must never
       interleave a revive's read-wear-write. */
    withGate(id, async () => {
    const guardCurrent = () => {
      const found = requireConversation(id)
      options?.guard?.(found.session, found.contextId)
    }
    guardCurrent()
    const entry = running.get(id)
    if (entry === undefined && !("compact" in change)) {
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      await recordConfigured(id, change, options?.guard)
      return
    }
    const live = requireRunning(id)
    const command: PiCommand =
      "model" in change
        ? {
            type: "set_model",
            provider: change.model.provider,
            modelId: change.model.modelId,
          }
        : "thinkingLevel" in change
          ? { type: "set_thinking_level", level: change.thinkingLevel }
          : { type: "compact" }
    if (!("compact" in change)) {
      requireAnswer(await live.client.request(command))
      // Persist the accepted command even if its caller retired while pi answered.
      await recordConfigured(id, change)
      /* Control commands change facts the summary glances at. */
      await reconcile(live)
      return
    }

    if (live.state.status !== "idle" || live.state.pendingRequests.length > 0) {
      speakably("Wait for the conversation to settle before compacting it.")
    }

    /* pi answers compact only after its context rewrite. Publish that whole
       interval as snapshot truth, and always clear it — including a refusal
       — so one failed control never strands the composer behind a loader. */
    live.state = withCompactionStarted(live.state)
    broadcast(id, { type: "snapshot", state: live.state })
    try {
      await writeSummary(live)
      guardCurrent()
      requireAnswer(
        await live.client.request(command, {
          timeoutMs: CONVERSATION_COMPACTION_TIMEOUT_MS,
        }),
      )
      await reconcile(live, withCompactionFinished)
    } finally {
      if (running.get(id) === live && live.state.status === "compacting") {
        live.state = withCompactionFinished(live.state)
        broadcast(id, { type: "snapshot", state: live.state })
        await writeSummary(live)
      }
    }
    })

  /** Folds one accepted control change into the recorded configuration —
   *  what the next revive will wear. */
  const recordConfigured = async (
    id: string,
    change: Exclude<ConversationControlChange, { compact: true }>,
    guard?: (record: SessionRecord, ownerContextId: string) => void,
  ): Promise<void> => {
    await writer.writeIfChanged((document) => {
      if (guard !== undefined) {
        const found = requireConversation(id, document)
        guard(found.session, found.contextId)
      }
      const { document: next, changed } = mapConversationRecord(
        document,
        id,
        (session) =>
          session.run?.kind !== "conversation"
            ? session
            : {
                ...session,
                run: {
                  ...session.run,
                  configured: { ...session.run.configured, ...change },
                },
              },
      )
      return changed ? next : undefined
    })
  }

  const agentInfo = async (
    id: string,
  ): Promise<{
    commands: unknown
    models: unknown
    thinkingLevels: unknown
    stats: unknown
  }> => {
    const entry = requireRunning(id)
    const answers = await Promise.all([
      entry.client.request({ type: "get_commands" }),
      entry.client.request({ type: "get_available_models" }),
      entry.client.request({ type: "get_available_thinking_levels" }),
      entry.client.request({ type: "get_session_stats" }),
    ])
    /* All four or none: a partial palette dressed as success would violate
       the answer's shape at the first caller. */
    for (const answer of answers) requireAnswer(answer)
    const [commands, models, thinkingLevels, stats] = answers
    return {
      commands: commands!.data,
      models: models!.data,
      thinkingLevels: thinkingLevels!.data,
      stats: stats!.data,
    }
  }

  const transcript = (id: string): ConversationState | undefined =>
    running.get(id)?.state

  const subscribe = (
    id: string,
    listener: (line: ConversationStreamLine) => void,
  ): (() => void) => {
    assertOpen()
    let listeners = subscribers.get(id)
    if (listeners === undefined) { listeners = new Set(); subscribers.set(id, listeners) }
    const subscription: Subscriber = { listen: listener, scope: subscriptions.child(() => {
      const standing = subscribers.get(id)
      standing?.delete(subscription)
      if (standing?.size === 0) subscribers.delete(id)
    }) }
    listeners.add(subscription)
    const unsubscribe = () => { void subscription.scope.close().catch(reportClose(`a stream on the conversation "${id}"`)) }
    const state = transcript(id)
    try {
      if (state !== undefined) {
        listener({ type: "hello", epoch: state.epoch })
        listener({ type: "snapshot", state })
      }
    } catch (error) { unsubscribe(); throw error }
    return unsubscribe
  }

  const bootReconcile = async (): Promise<void> => {
    await writer.writeIfChanged((document) => {
      let changed = false
      const next = {
        ...document,
        contexts: document.contexts.map((context) => ({
          ...context,
          sessions: context.sessions.map((session) => {
            if (session.run?.kind !== "conversation") return session
            if (!session.alive && session.run.summary.status === "exited") {
              return session
            }
            if (running.has(session.id)) return session
            changed = true
            /* The asker died with the child — pending requests go too. The
               record remembers that the DAEMON rested it, not a person: the
               next boot revives exactly these. */
            return {
              ...session,
              alive: false,
              run: {
                ...session.run,
                summary: restingSummary(session.run.summary),
                restedByDaemon: true as const,
              },
            }
          }),
        })),
      }
      return changed ? next : undefined
    })
    const document = writer.current()
    await reconcileLaunchFiles(conversationsDirectory, new Set([
      ...gates.keys(),
      ...document.contexts.flatMap(context => context.sessions.map(session => session.id)),
      ...document.archived.map(candidate => candidate.session.id),
    ])).catch((error: unknown) => {
      defaultReport("[tend] program source reconciliation failed; unreferenced sources retained for retry:", error)
    })
    /* The groups a dead daemon left behind (CS-08): every noted group whose
       child this daemon does not hold is ended, however its record stands —
       resting, archived or gone. A survivor keeps its note for the next boot.
       The sweep is a fiber of this host's scope, so a stop interrupts it; a
       host already closing owns no new work and leaves the notes to the
       next boot. */
    if (!scope.accepting) return
    await new Promise<void>(resolve => {
      scope.runFork(reapProcessGroups(conversationsDirectory, new Set(running.keys()), {
        budget: { termGraceMs: 2_000, killGraceMs: 3_000 },
        report: defaultReport,
      }).pipe(Effect.catchAll(error => Effect.sync(() => {
        defaultReport("[tend] process group reaping failed; the notes are retained for retry:", error)
      })))).addObserver(() => resolve())
    })
  }

  scope.own(async () => {
    const results = await Promise.allSettled([operations.close(), incarnations.close(), subscriptions.close()])
    const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    // Unproved process custody must not be published as a successful rest.
    if (failures.length) return // The failed child scopes retain and report these outcomes.
    await bootReconcile()
  })
  const stop = (): Promise<void> => scope.close()

  return {
    spawnInto: admitted(spawnInto),
    kill: admitted(kill),
    revive: admitted(revive),
    rest: admitted(rest),
    deleteArchived: admitted(deleteArchived),
    prompt: admitted(prompt),
    deliverMail: admitted(deliverMail),
    draft: admitted(draft),
    fork: admitted(fork),
    readRestingTranscript: admitted(readRestingTranscript),
    abort: admitted(abort),
    respond: admitted(respond),
    configure: admitted(configure),
    agentInfo: admitted(agentInfo),
    transcript,
    subscribe,
    bootReconcile: admitted(bootReconcile),
    stop,
  }
}
