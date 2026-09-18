/**
 * `tend` — the authoring surface, whole (§4–§6).
 *
 * A context file imports this module (the daemon's build resolves the bare
 * specifier here — no install step) and default-exports one value built by
 * one call: `defineContext({...})`. The parameter type below is the entire
 * contract — there are no magic export names and no implicit anything.
 * Authors write plain `async`/`await`; nothing from the daemon's insides
 * leaks through this module.
 *
 * Everything is explicit. `id`, `title`, `machine` are required; `loop`,
 * `actions`, `arrival` are the optional sections, and absence means the
 * context does not have one — never a silent default choice. `machine` is
 * always written whole: `local({ terminal })` or `ssh({ host, terminal })`,
 * both parts named every time, because a default machine is a decision Tend
 * refuses to make for you.
 *
 * Validation here is the reload gate's front line: a config this module
 * refuses fails the file's activation, and the error — always a plain
 * `Error` with a speakable message naming the field — lands on the frame.
 */

import type { BoardShape, BoardSelector } from "../../boards/src/board-geometry"
import type {
  ConversationContentAnswer,
  ConversationPage,
  ConversationRead,
  ConversationTranscriptInput,
} from "../../protocol/src/conversation-pages"
export type {
  ConversationContentAnswer,
  ConversationPage,
  ConversationRead,
  ConversationTranscriptInput,
} from "../../protocol/src/conversation-pages"
import {
  CONVERSATION_DRAFT_MAX_BYTES,
  isIconName,
  type ConversationAsk,
  type ConversationStatus,
  type IconName,
  type InboxKind,
} from "../../protocol/src/wire-vocabulary"

export {
  CONVERSATION_DRAFT_MAX_BYTES,
  ICON_NAMES,
  isFreeformOption,
  secretAskOf,
  secretAskPlaceholder,
  type AskKind,
  type ConversationAsk,
  type IconName,
  type SecretAsk,
} from "../../protocol/src/wire-vocabulary"
import {
  decodeToolInput,
  validateInputSchema,
  type ActionInputSchema,
  type ToolJsonSchema,
} from "./action-schema"

export type {
  ActionInputSchema,
  InferActionInput,
  SchemaNode,
  ToolJsonSchema,
} from "./action-schema"

// ---------------------------------------------------------------------------
// The SDK handle (§5) — passed into every closure Tend calls.
// ---------------------------------------------------------------------------

/** What a spawned session runs — recorded on the session for life. */
export type Launch = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

/** One author-owned asynchronous operation hosted by a context activation. */
export type ManagedWork<T> = {
  readonly result: Promise<T>
  teardown(): void | Promise<void>
}

/** Who spoke (§5). Stamped from the caller's credential at the wire
 *  boundary, never read from a message body. */
export type MessageAuthor =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }
  | { kind: "context"; contextId: string }

/** One coordination message in a session's mailbox — durable, ordered,
 *  author-stamped. */
export type SessionMessage = {
  id: string
  /** Per-mailbox, monotonic from 1. */
  revision: number
  from: MessageAuthor
  body: string
  createdAt: string
  /** Who the message is for. Absent = the session itself; `{ kind: "user" }`
   *  addresses the person. The addressee remains durable message metadata;
   *  it does not imply a native Inbox presentation. */
  to?: MessageAddressee
}

export type MessageAddressee = { kind: "user" }

/** What a coordination-message wait answers when it stops parking (§5). */
export type SessionAwaitAnswer =
  | { kind: "message"; revision: number }
  | { kind: "session"; state: SessionAwaitState }
  | { kind: "timeout" }

/** The lifecycle states a wait may name. `gone` is off the board — killed
 *  or archived; either way the session is no longer there. */
export type SessionAwaitState = "resting" | "alive" | "gone"

export type SessionMessagesInput = {
  id?: string
  afterRevision?: number
  limit?: number
}

export type SessionMessagesAnswer = {
  messages: SessionMessage[]
  nextRevision: number
}

export type SessionAwaitInput = {
  message?: { afterRevision: number }
  session?: { id: string; until: SessionAwaitState }
  timeoutMs?: number
}

// ---------------------------------------------------------------------------
// Conversations (chat-surface plan §5) — the verbs and reads for a session
// whose program is an agent spoken to over RPC. The agent credential gets
// none of these; contexts reach their own sessions, the user reaches all.
// ---------------------------------------------------------------------------

/** A file already snapshotted into one machine's Tend-owned store. The id
 *  is opaque to callers; prompts may reference it only on that machine. */
export type UploadedFile = {
  type: "file"
  machine: string
  id: string
  name: string
  mimeType: string
  sizeBytes: number
}

export type MachineFileUploadInput = {
  machine: string
  name: string
  mimeType: string
  sizeBytes: number
  data: string
}

export type ConversationPromptInput = {
  id: string
  message: string
  attachments?: UploadedFile[]
  /** How to land while a turn is streaming: steer interrupts after the
   *  current tool call; followUp queues for when the run is done. Absent =
   *  an ordinary prompt (refused by pi mid-stream — surface its sentence). */
  mode?: "steer" | "followUp"
}

/** The unsent words in one conversation's composer. Kept deliberately
 * text-only: uploaded files retain their existing temporary lease until a
 * future persisted-composer owner is designed for them. */
export type ConversationDraftInput = {
  id: string
  draft: string
}

export type ConversationForkInput = {
  id: string
  /** pi's durable session-entry id for the user message being revised. */
  entryId: string
}

export type ConversationForkAnswer = {
  /** An extension may veto a fork through pi's session_before_fork hook. */
  cancelled: boolean
  /** The selected user message, restored into the caller's composer. */
  text: string
}

export type ConversationForkMessage = {
  entryId: string
  text: string
}

/** Exactly one of the three shapes, mirroring pi's dialog protocol. */
export type ConversationResponse =
  | { value: unknown }
  | { confirmed: boolean }
  | { cancelled: true }

export type ConversationRespondInput = {
  id: string
  requestId: string
  response: ConversationResponse
}

/** One control change per call (decision D2): a stored invocation answer
 *  then always corresponds to one gesture, so a retry can never half-apply
 *  a pair. */
export type ConversationControlChange =
  | { model: { provider: string; modelId: string } }
  | { thinkingLevel: string }
  | { compact: true }

/** The wire carries the same closed control vocabulary plus its target. */
export type ConversationConfigureInput = {
  id: string
  model?: { provider: string; modelId: string }
  thinkingLevel?: string
  compact?: true
}

/** The pull-read of a conversation. `held` says whether this daemon holds
 *  live conversation state; when false, `items` and fork metadata are read
 *  from pi's durable session file. */
export type ConversationTranscriptAnswer = {
  epoch: number
  revision: number
  draft: string
  status: ConversationStatus
  held: boolean
  /** pi's message shapes, carried whole and read tolerantly. */
  items: unknown[]
  /** Entry ids aligned with `items`; null marks synthesized or live paint. */
  messageEntryIds: Array<string | null>
  /** Every user message pi offers from `/fork`, in append order. */
  forkMessages: ConversationForkMessage[]
  pendingRequests: unknown[]
  statusLines: Record<string, string>
  model: unknown
  thinkingLevel: string | null
  stats: unknown
  /** Bounded history coverage. Absent only in older in-memory test doubles. */
  page?: ConversationPage
}

/** Every caller uses the same catalogued read. Omission selects the recent
 * page; it never requests all history. Content reads return exact JSON bytes. */
export type ConversationTranscriptReader = {
  (input: { id: string } & Exclude<ConversationRead, { read: "content" }>): Promise<ConversationTranscriptAnswer>
  (input: { id: string } & Extract<ConversationRead, { read: "content" }>): Promise<ConversationContentAnswer>
  (input: ConversationTranscriptInput): Promise<ConversationTranscriptAnswer | ConversationContentAnswer>
}

export type ConversationAgentInfoAnswer = {
  commands: unknown
  models: unknown
  thinkingLevels: unknown
  stats: unknown
}

export type ContextLoadManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly byteLength: number; readonly sha256: string }[]
}

/** The commit message a replacement carries: a subject in the imperative
 *  (at most 72 characters) and a body saying what changed, why, and what
 *  was tested. Required for `operation.kind: "replace"`; the daemon refuses
 *  a replace without one. */
export type ContextChangeMessage = { subject: string; body?: string }

/** Who changed a context, as the daemon knew the caller — never what the
 *  input claimed: a session whose action landed it, the user over the
 *  socket, or a context's own trusted code. */
export type ContextChangeAuthor =
  | { kind: "session"; id: string; machine: string }
  | { kind: "user" }
  | { kind: "context"; id: string }

/** The files a change touched, derived from the two manifests. Each list is
 *  bounded; `omitted` counts the paths that did not fit. */
export type ContextChangeFiles = {
  added: readonly string[]
  changed: readonly string[]
  removed: readonly string[]
  omitted: number
}

/** One entry of a context's git-styled change log: every in-place change —
 *  an agent's landed replacement, a Reload from the app, a `host.reload` —
 *  leaves one. `from` is null before the daemon had a reading of the tree;
 *  `to` is null when the tree it activated could not be read as a source. */
export type ContextChange = {
  at: string
  requestId: string
  contextId: string
  from: string | null
  to: string | null
  files: ContextChangeFiles
  author: ContextChangeAuthor
  subject: string
  body: string
}

export type ContextHistoryInput = { contextId: string; /** At most this many entries, newest first; the daemon's bound otherwise. */ limit?: number }

export type ContextHistoryReceipt = { contextId: string; changes: readonly ContextChange[] }

export type ContextLoadInput = {
  /** Stable operation identity; reuse it to recover the original captured source. */
  requestId: string
  source: { machine: string; directory: string; /** Required for remote source: describes the author's intended bytes. */ expectedManifest?: ContextLoadManifest }
  destinationName: string
  /** Replacement requires the expected canonical source identity and digest. */
  operation: { kind: "create" } | { kind: "replace"; expectedContextId: string; expectedSourceDigest: string }
  /** The commit message; required for a replace, refused on a create. */
  change?: ContextChangeMessage
}

export type ContextLoadReceipt = {
  requestId: string
  contextId: string
  sourceDigest: string
  destinationName: string
  activation: { machine: string; fingerprint: string; revision: number }
  viewStatus: "absent" | "built" | "failed"
  /** The change log entry a replacement wrote. */
  change?: ContextChange
}

export type ContextSourceInput = { contextId: string; /** Also return every file's bytes, base64. */ files?: boolean }

/** A context hosted from a directory outside the contexts root, for one
 *  of the caller's sessions. `owner.contextId` names the calling context;
 *  `expectedContextId` is the id the tree must declare. */
export type ContextHostInput = {
  directory: string
  owner: { session: string; contextId: string }
  expectedContextId: string
}

export type ContextHostReceipt = {
  contextId: string
  /** The whole directory fingerprint the host activated. */
  fingerprint: string
  /** The committed snapshot revision carrying the activation. */
  revision: number
}

/** A hosted context the caller lets go of, named by its id. */
export type ContextReleaseInput = { contextId: string }

/** A running context's published source as the configuration owner holds it:
 *  the digest a replacement must name as `expectedSourceDigest`, and the
 *  manifest of the files it covers. */
export type ContextSourceReceipt = {
  contextId: string
  destinationName: string
  sourceDigest: string
  manifest: ContextLoadManifest
  /** Present when asked for: the manifest's files, contents base64. */
  files?: readonly { readonly path: string; readonly contents: string }[]
  /** What last changed this context in place, when the daemon has a record. */
  latestChange?: ContextChange
}

/**
 * The one handle, generic over YOUR draw shapes. Declare the region and
 * card types once in your context dir; both the context and the view
 * import them (type-only), and the compiler checks both halves of the
 * contract. Tend itself never reads a draw — the runtime's only demand is
 * JSON-serializable, enforced with a speakable error. The type parameters
 * default to `unknown` so untyped quick starts still work.
 */
export interface Tend<Region = unknown, Card = unknown> {
  /** Host asynchronous work for exactly this context activation. This is
   *  lifecycle machinery, not a Tend verb. */
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  /** Verb: draw to the context — the region's interior. */
  draw(view: Region): Promise<void>

  contexts: {
    /** Verb: publish captured source and return its accepted activation. Local
     * creation is supported; replacement and remote loading currently refuse.
     * Trusted context code and the user hold this power; agents need an authored action. */
    load(input: ContextLoadInput): Promise<ContextLoadReceipt>
    /** Read: the digest and manifest of a running context's source, as the
     * configuration owner holds it — what a replacement names as
     * `expectedSourceDigest`. A source the owner cannot publish (a symlink
     * inside it, a dot-file) is refused with the reason. */
    source(input: ContextSourceInput): Promise<ContextSourceReceipt>
    /** Read: a context's change log, newest first — one entry per in-place
     * change with its author, digests, file delta, subject and body. A
     * hosting daemon answers what the owner shipped it. */
    history(input: ContextHistoryInput): Promise<ContextHistoryReceipt>
    /** Trusted context code only — no wire verb, no agent tool. Host an
     * ordinary context tree from a directory outside the contexts root,
     * owned by a session; it lives until released or its owner leaves the
     * document. No journal, no pin, no view. Same owner and id with the
     * same fingerprint answers the standing activation; a new fingerprint
     * re-activates in place. The owned context's own handle refuses
     * `contexts.*` and `sessions.spawn`, and its tree declares no `loop`. */
    host(input: ContextHostInput): Promise<ContextHostReceipt>
    /** Trusted context code only — no wire verb, no agent tool. Release a
     * context this context hosts for one of its sessions: its code stops
     * and its record leaves; sessions still standing in it stay under
     * context-unavailable, nothing is killed. An id already released
     * answers quietly; anyone else's is refused. */
    release(input: ContextReleaseInput): Promise<void>
  }

  board: {
    /** Verb: draw on a conversation's whiteboard — geometry only, ops in
     *  order; an unknown board id creates the board. Context code and the
     *  user name the session; an agent's own is implied.
     *
     *  Answers what it drew about the file cards in the patch (DK-12): a
     *  card naming a machine this conversation is not on is one the person
     *  cannot open, and the hand that drew it is told so at once rather
     *  than finding out when the press fails. */
    patch(input: BoardPatchInput): Promise<BoardPatchAnswer>
    /** Read: a conversation's boards as geometry — or one board as an
     *  image. `since` skips a board whose revision has not moved. The same
     *  scope as the patch: an agent reads its own boards and the boards it
     *  is linked on. */
    read(input?: BoardReadInput): Promise<BoardReadAnswer>
  }

  sessions: {
    /** Verb: spawn a session — a terminal launch, or a conversation on the
     *  context's declared agent program (§4 law: a conversation is still a
     *  session, so there is no second spawn verb). Exactly one of the two —
     *  the `never` halves make carrying both a compile error, not just a
     *  runtime refusal. */
    spawn(
      input:
        | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; conversation?: never; link?: SpawnLink; parent?: string }
        | {
            displayName: string
            subtitle?: string
            /** What this session is on (§4): the subjects it refs. Set at
             *  spawn, replaced whole on rename. */
            refs?: SessionRef[]
            conversation: ConversationSpawnDetails
            launch?: never
            link?: SpawnLink
            /** The session this one is delegated by — a background worker's
             *  parent, in the same context; the wire carries it as
             *  `parentId` (ledger 18 a, 57). */
            parent?: string
          },
    ): Promise<{ id: string }>
    /** Verb: kill a session — removes it from the board. */
    kill(id: string): Promise<void>
    /** Verb: revive a dead session — clears the terminal's remnant of it,
     *  re-runs the recorded launch: same id, same card. Reviving an
     *  alive session is a successful no-op. */
    revive(id: string): Promise<void>
    /** Verb: move a session to another context — ownership only, and legal
     *  only between contexts declaring the same machine and terminal. */
    move(id: string, contextId: string): Promise<void>
    /** Verb: update a session's card UI — the caller's slot on that card. */
    draw(id: string, card: Card): Promise<void>
    /** Verb: archive a session — off the board into the document's
     *  archive, record kept whole; the terminal's session is killed. */
    archive(id: string): Promise<void>
    /** Verb: restore an archived session — back onto its owning context's
     *  region, alive: false, revivable. A missing owner is a speakable
     *  error. */
    restore(id: string): Promise<void>
    /** Verb: permanently delete one archived session. */
    delete(id: string): Promise<void>
    /** Verb: permanently delete every archived session this caller owns. */
    deleteArchived(): Promise<{ deleted: number; skipped: number }>
    /** Verb: rename a session's authored identity. An omitted subtitle is
     *  preserved, `null` clears it, and a string replaces it. Omitted refs
     *  are preserved; a list replaces them whole; `null` or `[]` clears. */
    rename(id: string, identity: SessionIdentity): Promise<void>
    /** Verb: send a coordination message to a session's mailbox. The author
     *  is stamped from the caller's credential, never from input. The send
     *  ends at a durable commit; the daemon then delivers the message to
     *  the recipient on its own — a running agent gets it at the end of its
     *  turn, a settled one takes it as its next turn, and a resting one is
     *  revived to hear it — so nothing has to poll a mailbox to be reached
     *  through it. Coordination messages grant no additional authority;
     *  ordinary human conversation uses sessions.prompt. */
    send(input: { id: string; body: string; to?: "user" }): Promise<void>
    /** Read: a page of coordination messages in revision order. An agent
     *  reads only its own mailbox (its `id` is implied and another is
     *  refused); the user and context code may address any session. */
    messages(input?: SessionMessagesInput): Promise<SessionMessagesAnswer>
    /** Read: park until a coordination message arrives past a revision, a
     *  session's lifecycle reaches a state, or the bounded wait times out.
     *  Never polls, never holds the state writer. */
    await(input: SessionAwaitInput): Promise<SessionAwaitAnswer>
    /** Verb: speak into a conversation session — a prompt, a steer, or a
     *  queued follow-up. Refused for terminal sessions and resting ones. */
    prompt(input: ConversationPromptInput): Promise<void>
    /** Verb: replace the conversation's durable unsent composer text.
     *  Empty text clears it. */
    draft(input: ConversationDraftInput): Promise<void>
    /** Verb: fork before a previous user message and restore its text. */
    fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
    /** Verb: abort a conversation's streaming turn. */
    abort(id: string): Promise<void>
    /** Verb: answer a conversation's pending extension-UI dialog. Tend
     *  relays the answer; it never answers for the user. */
    respond(input: ConversationRespondInput): Promise<void>
    /** Verb: one control change — model, thinking level, or compaction. */
    configure(input: ConversationConfigureInput): Promise<void>
    /** Read: recent/older/newer history page or an exact content segment. */
    transcript: ConversationTranscriptReader
    /** Read: the agent's palette — commands, models, thinking levels,
     *  session stats. Needs a running child. */
    agentInfo(input: { id: string }): Promise<ConversationAgentInfoAnswer>
  }
}

/** One stroke on a board (§board-geometry). `set` merges plain fields over
 *  a shape — never its id, kind, or link; those have their own ops. */
export type BoardOp =
  /** `at` places the shape at an index (clamped) instead of on top — how
   *  an undone remove returns to its place in the z-order. */
  | { op: "add"; shape: BoardShape; at?: number }
  | { op: "set"; id: string; fields: Record<string, unknown> }
  /** The whole shape rewritten under its own id, in place; its link may
   *  only ride through unchanged (link/unlink are the paths). */
  | { op: "replace"; shape: BoardShape }
  | { op: "remove"; id: string }
  | { op: "select"; ids: string[] }
  | { op: "link"; id: string; session: string }
  | { op: "unlink"; id: string }
  | { op: "clear" }
  | { op: "rename"; name: string }
  /** Close into board history; the complete drawing remains restorable. */
  | { op: "drop" }
  /** Restore the named board from history. Must be the patch's only op. */
  | { op: "restore" }

export type BoardPatchInput = {
  /** The conversation whose board this is. Implied for a session credential. */
  session?: string
  /** The context whose own board this is — a drawing that outlives any one
   *  conversation (a workspace may keep a notes board). Never together with `session`. */
  context?: string
  board: string
  ops: BoardOp[]
}

/** Who holds a board: a conversation, or a context. */
export type BoardOwnerRef = { session: string } | { context: string }

/** One closed board as the Archive read answers it. Geometry stays in the
 *  durable document and is returned to the live snapshot only on restore. */
export type ArchivedBoardSummary = {
  sessionId: string
  boardId: string
  name?: string
}

export type ArchivedBoardsAnswer = {
  boards: ArchivedBoardSummary[]
}

export type BoardReadInput = {
  /** The conversation whose boards to read. Implied for a session credential. */
  session?: string
  /** The context whose own boards to read. Never together with `session`. */
  context?: string
  /** One board by id; absent reads them all. Required with `as: "image"`. */
  board?: string
  /** A board at or below this revision comes back `unchanged`, without shapes. */
  since?: number
  /** `"image"` answers one board as an SVG drawing instead of geometry. */
  as?: "image"
}

/** One board as the read answers it: the geometry whole, or — with `since`
 *  and nothing moved — just the revision. The daemon keeps no history, so
 *  "since" is whole-or-nothing per board. */
export type BoardReadBoard =
  | {
      name?: string
      revision: number
      selection?: string[]
      /** Whose hand made the selection: "user" or {session}. */
      selectedBy?: BoardSelector
      shapes: BoardShape[]
    }
  | { revision: number; unchanged: true }

export type BoardReadAnswer =
  | { boards: Record<string, BoardReadBoard>; owner: BoardOwnerRef }
  | { board: string; revision: number; width: number; height: number; mimeType: "image/png"; data: string }

/** What a file card names, and whether it can be opened from the
 *  conversation it was drawn on (DK-12).
 *
 *  Only the MACHINE is answered, and that is the whole of what Tend honestly
 *  knows here: reading a workspace file is the context's own action
 *  (`filesRead`), so whether the path is on disk is for the agent to check
 *  with the shell it already has. A card naming another machine, though,
 *  cannot be opened from this conversation whatever is on disk over there —
 *  a context may only read its own machine — and that is certain without
 *  asking anyone. */
export type BoardCardReach = {
  id: string
  /** The machine the card names, as it was written. */
  machine: string
  /** False when that is not this conversation's machine. */
  onThisMachine: boolean
}

/** `board.patch`'s answer. The patch has already applied — nothing here is a
 *  refusal. It reports, so the hand that drew a card learns at once that it
 *  is one the person will not be able to open. */
export type BoardPatchAnswer = {
  /** One per file card this patch added or replaced. Absent where the patch
   *  carried none, and for a CONTEXT board, which is not on one machine and
   *  so has nothing to say about this. */
  cards?: BoardCardReach[]
}

/** What a session is on: a subject it refs by kind and id — a chip beside
 *  its name. `url` is where the subject lives outside Tend; `target` is the
 *  desk inside Tend that stands for it (another context's, usually), filled
 *  by the ref's author. Tend prints and opens refs; it never reads a kind. */
export type SessionRef = {
  kind: string
  id: string
  url?: string
  target?: { context: string; desk: string }
}

/** Rename's identity object: what a session says about itself. */
export type SessionIdentity = {
  displayName: string
  subtitle?: string | null
  refs?: SessionRef[] | null
}

/** A spawn's link (Q13): the shape on a board that will stand for the new
 *  session. The one accept writes the session and the link together, so
 *  the shape gains its session the instant the session exists. */
export type SpawnLink = {
  /** The conversation whose board holds the shape. Implied for a session
   *  credential; the user and context code name it. */
  session?: string
  board: string
  shape: string
}

/** JSON Schema carried by the wire's derived tool descriptions. Draw values
 *  deliberately use `{}`: Tend transports them and never reads their shape. */
type MethodName<Value, Prefix extends string = ""> = {
  [Key in keyof Value & string]: Value[Key] extends (
    ...args: never[]
  ) => Promise<unknown>
    ? `${Prefix}${Key}`
    : Value[Key] extends object
      ? MethodName<Value[Key], `${Prefix}${Key}.`>
      : never
}[keyof Value & string]

/** Public lifecycle machinery is explicit and excluded from the call paths. */
type TendLifecycleOnlyKey = "manage"
/** Handle-only powers: reachable by trusted context code, never a wire verb. */
type TendHandleOnlyPath = "contexts.host" | "contexts.release"

/** Every catalogue entry's path — the verbs and the reads —
 *  derived from the whole interface rather than copied. */
export type TendToolName<Handle = Tend> = Exclude<
  MethodName<Omit<Handle, TendLifecycleOnlyKey>>,
  TendHandleOnlyPath
>

/** The reads (§4): they change nothing and are projected with the same
 *  one-list discipline as the verbs. */
export type TendReadName =
  | "sessions.messages"
  | "sessions.await"
  | "sessions.transcript"
  | "sessions.agentInfo"
  | "board.read"
  | "contexts.source"
  | "contexts.history"

/** The public verb paths: every call path that is not a read. */
export type TendVerbName<Handle = Tend> = Exclude<
  TendToolName<Handle>,
  TendReadName
>

export type TendToolDefinition = {
  readonly name: TendToolName
  /** Which half of the catalogue this entry is (§4): a write, or a read
   *  that changes nothing. One list, read twice. */
  readonly kind: "verb" | "read"
  readonly description: string
  readonly input: ToolJsonSchema & {
    readonly type: "object"
    readonly additionalProperties: false
  }
  /** A session credential implies its own id. Only entries carrying this
   *  projection are in an agent's direct reach. */
  readonly agent?: { readonly omit: readonly string[] }
}

const launchToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["executable"],
  properties: {
    executable: { type: "string", minLength: 1 },
    args: { type: "array", items: { type: "string" } },
    cwd: { type: "string" },
    env: {
      type: "object",
      additionalProperties: { type: "string" },
    },
  },
} as const satisfies ToolJsonSchema

const nonEmptyStringToolSchema = {
  type: "string",
  minLength: 1,
} as const satisfies ToolJsonSchema

const displayNameToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 80,
  pattern:
    "^(?![\\s\\S]*[\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029])\\S(?:[\\s\\S]*\\S)?$",
} as const satisfies ToolJsonSchema

const sessionRefToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "id"],
  properties: {
    kind: {
      type: "string",
      pattern: "^[a-z][a-z0-9-]{0,39}$",
      description: "One lowercase word of letters, digits and dashes, at most 40 characters.",
    },
    id: {
      type: "string",
      minLength: 1,
      maxLength: 200,
      pattern: "^[^\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]+$",
      description: "One line of at most 200 characters.",
    },
    url: {
      type: "string",
      maxLength: 2048,
      pattern: "^https?://\\S+$",
      description: "An http(s) address of at most 2048 characters.",
    },
    target: {
      type: "object",
      additionalProperties: false,
      required: ["context", "desk"],
      properties: {
        context: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$",
          description: "A context id.",
        },
        desk: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "A desk key of at most 200 characters.",
        },
      },
    },
  },
} as const satisfies ToolJsonSchema

const SESSION_REFS_AT_MOST = 8

const sessionRefsToolSchema = {
  type: "array",
  items: sessionRefToolSchema,
  maxItems: SESSION_REFS_AT_MOST,
} as const satisfies ToolJsonSchema

const messageBodyToolSchema = {
  type: "string",
  minLength: 1,
} as const satisfies ToolJsonSchema

const promptMessageToolSchema = {
  type: "string",
} as const satisfies ToolJsonSchema

const revisionToolSchema = {
  type: "number",
} as const satisfies ToolJsonSchema

/**
 * The SDK's schemas, written once beside its interface (§5) — the twenty
 * verbs and the five reads, each wearing its `kind`. The procedure table and the
 * `tools` read both consume this one list; agent scope only filters it and
 * removes targets already implied by the credential.
 */
export const TEND_TOOL_DEFINITIONS = [
  {
    name: "draw",
    kind: "verb",
    description: "Draw to a context's region.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["contextId", "view"],
      properties: { contextId: nonEmptyStringToolSchema, view: {} },
    },
  },
  {
    name: "sessions.spawn",
    kind: "verb",
    description:
      "Spawn a session in a context: a terminal launch, or a conversation on the context's agent program.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["contextId", "displayName"],
      properties: {
        contextId: nonEmptyStringToolSchema,
        displayName: displayNameToolSchema,
        subtitle: { type: "string" },
        refs: sessionRefsToolSchema,
        /* Exactly one of launch/conversation — a union the schema subset
           cannot spell; the implementation refuses the rest. */
        launch: launchToolSchema,
        conversation: {
          type: "object",
          additionalProperties: false,
          required: [],
          properties: {
            prompt: { type: "string" },
            cwd: { type: "string" },
            env: {
              type: "object",
              additionalProperties: { type: "string" },
            },
            model: {
              type: "object",
              additionalProperties: false,
              required: ["provider", "modelId"],
              properties: {
                provider: { type: "string" },
                modelId: { type: "string" },
              },
            },
            thinkingLevel: { type: "string" },
          },
        },
        /* A shape on a whiteboard that will stand for the new session —
           written in the same accept as the session record. */
        link: {
          type: "object",
          additionalProperties: false,
          required: ["board", "shape"],
          properties: {
            session: nonEmptyStringToolSchema,
            board: nonEmptyStringToolSchema,
            shape: nonEmptyStringToolSchema,
          },
        },
        /* The delegating session, in the same context: the child's tether. */
        parent: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.kill",
    kind: "verb",
    description: "Kill a session and remove it from the board.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.revive",
    kind: "verb",
    description: "Revive a dead session from its recorded launch.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.move",
    kind: "verb",
    description: "Move a session to another context.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "contextId"],
      properties: {
        id: nonEmptyStringToolSchema,
        contextId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.draw",
    kind: "verb",
    description: "Draw to a session's card.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "card"],
      properties: { id: nonEmptyStringToolSchema, card: {} },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.archive",
    kind: "verb",
    description:
      "Archive this session off the board while preserving its record and mail. Its own id is implied; call with {} only after reporting your result.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.restore",
    kind: "verb",
    description: "Restore an archived session to the board.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.delete",
    kind: "verb",
    description: "Permanently delete an archived session.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.deleteArchived",
    kind: "verb",
    description: "Permanently delete every archived session you may delete.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {},
    },
  },
  {
    name: "sessions.rename",
    kind: "verb",
    description: "Rename a session.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "displayName"],
      properties: {
        id: nonEmptyStringToolSchema,
        displayName: displayNameToolSchema,
        subtitle: { type: ["string", "null"] },
        refs: { ...sessionRefsToolSchema, type: ["array", "null"] },
      },
    },
  },
  {
    name: "sessions.send",
    kind: "verb",
    description:
      "Send a durable coordination message to a session's mailbox. The author is stamped from your credential. Once it is committed the daemon delivers it to the recipient itself: a running agent is handed it at the end of its turn, a settled one takes it as its next turn, and a resting recipient is revived to hear it. Ordinary human conversation uses sessions.prompt.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "body"],
      properties: {
        id: nonEmptyStringToolSchema,
        body: messageBodyToolSchema,
        /* Addressed to the person; retained as durable message metadata. */
        to: { type: "string", enum: ["user"] },
      },
    },
    /* The target stays explicit: an agent may speak to any session on its
       hosting daemon, so nothing here is implied by the credential. */
    agent: { omit: [] },
  },
  {
    name: "sessions.prompt",
    kind: "verb",
    description:
      "Speak into a conversation session: a prompt, a steer, or a queued follow-up.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "message"],
      properties: {
        id: nonEmptyStringToolSchema,
        message: promptMessageToolSchema,
        attachments: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["type", "machine", "id", "name", "mimeType", "sizeBytes"],
            properties: {
              type: { type: "string", enum: ["file"] },
              machine: nonEmptyStringToolSchema,
              id: nonEmptyStringToolSchema,
              name: nonEmptyStringToolSchema,
              mimeType: nonEmptyStringToolSchema,
              sizeBytes: { type: "number" },
            },
          },
        },
        mode: { type: "string", enum: ["steer", "followUp"] },
      },
    },
    /* No agent projection: the agent credential gets no conversation
       verbs — an agent prompting agents is a decision nobody made. */
  },
  {
    name: "sessions.draft",
    kind: "verb",
    description:
      "Replace a conversation's durable unsent composer text. Empty text clears it.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "draft"],
      properties: {
        id: nonEmptyStringToolSchema,
        draft: { type: "string", maxLength: CONVERSATION_DRAFT_MAX_BYTES },
      },
    },
  },
  {
    name: "sessions.fork",
    kind: "verb",
    description:
      "Fork a conversation before a previous user message and restore that message for editing.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "entryId"],
      properties: {
        id: nonEmptyStringToolSchema,
        entryId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.abort",
    kind: "verb",
    description: "Abort a conversation's streaming turn.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.respond",
    kind: "verb",
    description: "Answer a conversation's pending dialog.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "requestId", "response"],
      properties: {
        id: nonEmptyStringToolSchema,
        requestId: nonEmptyStringToolSchema,
        /* Exactly one of value/confirmed/cancelled — a union the schema
           subset cannot spell; the implementation refuses the rest. */
        response: { type: "object" },
      },
    },
  },
  {
    name: "sessions.configure",
    kind: "verb",
    description:
      "One control change on a conversation: model, thinking level, or compaction.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: nonEmptyStringToolSchema,
        model: {
          type: "object",
          additionalProperties: false,
          required: ["provider", "modelId"],
          properties: {
            provider: nonEmptyStringToolSchema,
            modelId: nonEmptyStringToolSchema,
          },
        },
        thinkingLevel: nonEmptyStringToolSchema,
        compact: { type: "boolean" },
      },
    },
  },
  {
    name: "board.patch",
    kind: "verb",
    description:
      "Draw on a conversation's board: shapes at positions, applied in order. Each shape carries kind: rect|ellipse|diamond|text|arrow|line|path|file (the key is `kind`, not `type`) and a unique `id`. Shapes: rect/ellipse/diamond {id, kind, x, y, w, h, text?}; text {id, kind, x, y, text, size?, bold?}; arrow {id, kind, from, to, points?, route?, text?}, where optional points are intermediate {x, y} route points for a smooth curved arrow; line {id, kind, from, to, text?}; from/to is a point {x, y} or another shape's id (a line is an arrow without a head); path {id, kind, points: [{x, y}, …]}; file {id, kind, x, y, w, h, source: {machine, root, path}, range?: {from, to}, revision?} names a file as a card — with a `range` (1-based inclusive lines) it points at those lines, without one at the whole file. `revision` is the sha256 the file read as when those lines were taken, so a reader can be told the file has moved on since; give it only beside a range. A card carries no text, no bytes and no link. Every shape may carry color: ink|accent|green|amber|brick|muted (a name, never a hex; absent is ink). Text size is s|m|l (12/16/24 px; absent is s) and bold is true|false. A box grows to fit its text, so write what you mean and let the box size itself. An arrow between two shapes with no points is routed around the other shapes for you and re-routed whenever they move — give `points` (or `route: \"hand\"`) to route it yourself, `route: \"auto\"` to hand it back. Ops: add {shape, at?} (at = index in the stack, default on top), set {id, fields} (color, size, bold included), replace {shape} (rewrite a shape whole under its id; its link must ride through unchanged), remove {id}, select {ids} (the board records whose hand selected — yours, when you send it), link {id, session}, unlink {id}, clear, rename {name}, drop (close into history), restore (bring the named board back; it must be the only op). An unknown board id creates it unless that id is in history. Example: {\"board\": \"plan\", \"ops\": [{\"op\": \"add\", \"shape\": {\"id\": \"parse\", \"kind\": \"rect\", \"x\": 40, \"y\": 40, \"w\": 160, \"h\": 56, \"text\": \"parse the feed\"}}]}. A board may belong to a context instead of a conversation: {\"context\": \"workspace\", \"board\": \"notes\"} draws the workspace context's own notes board — any session hosted in that context may draw there, and a context board keeps no history (drop deletes it; restore is refused). ANSWERS {cards?: [{id, machine, onThisMachine}]}: one entry per file card this patch added or replaced, saying whether it names the machine this conversation is on. A card that does not CANNOT be opened by the person reading the board, whatever is on disk over there — a context may only read its own machine. This reports; it never refuses, and a card naming somewhere else is allowed: a file on another branch or another box is often exactly what a conversation is about. Tend cannot tell you whether a PATH is on disk — that is your shell's to answer, so look before you point. A context board is not on one machine and answers nothing.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "ops"],
      properties: {
        session: nonEmptyStringToolSchema,
        context: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        ops: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["op"],
            properties: {
              op: {
                type: "string",
                enum: [
                  "add",
                  "set",
                  "replace",
                  "remove",
                  "select",
                  "link",
                  "unlink",
                  "clear",
                  "rename",
                  "drop",
                  "restore",
                ],
              },
              id: nonEmptyStringToolSchema,
              ids: { type: "array", items: nonEmptyStringToolSchema },
              at: { type: "number" },
              /* A shape and a set's fields are read whole by the board
                 module, exact for their kind; the catalogue only carries
                 them. */
              shape: {},
              fields: {},
              session: nonEmptyStringToolSchema,
              name: { type: "string", maxLength: 80 },
            },
          },
        },
      },
    },
    /* The session stays explicit: a worker draws on the board it is linked
       on, which is another conversation's — so nothing is implied away. */
    agent: { omit: [] },
  },
  {
    name: "board.read",
    kind: "read",
    description:
      "Read a conversation's boards as geometry: {boards: {<id>: {name?, revision, selection?, selectedBy?, shapes}}} — selectedBy is \"user\" or {session}, the hand that made the selection. `board` names one; `since` (a revision) answers a board that has not moved as {revision, unchanged: true} without shapes — the daemon keeps no history, so a moved board comes back whole. `as: \"image\"` with `board` answers {board, revision, width, height, mimeType: \"image/png\", data}: a base64 PNG of the drawing, including text, for when the geometry alone is not clear enough. A session credential reads its own boards and the boards it is linked on. `context` instead of `session` reads a context's own boards ({\"context\": \"workspace\", \"board\": \"notes\"}); a session hosted in that context reads them all. The answer names its owner: {session} or {context}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        session: nonEmptyStringToolSchema,
        context: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        since: revisionToolSchema,
        as: { type: "string", enum: ["image"] },
      },
    },
    /* `session` stays advertised for the same reason as the patch: a linked
       worker reads the board it was drawn on. */
    agent: { omit: [] },
  },
  {
    name: "sessions.transcript",
    kind: "read",
    description:
      "Read a bounded conversation page: epoch, revision, current state, items and page cursors. Omit read or use recent for the newest turns. Use older/newer with the page's corresponding cursor to continue history. A message with page.entries[].content is a preview; read content with its contentId and successive byte offsets for the exact original JSON. No read returns the entire conversation implicitly.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: nonEmptyStringToolSchema,
        read: { type: "string", enum: ["recent", "older", "newer", "content"] },
        cursor: { ...nonEmptyStringToolSchema, description: "Required only for older or newer; use the opaque page cursor unchanged." },
        contentId: { ...nonEmptyStringToolSchema, description: "Required only for content; use the reference from the page unchanged." },
        offset: { type: "number", description: "Nonnegative integer byte offset, only for content. Omit for the first segment." },
      },
    },
  },
  {
    name: "sessions.agentInfo",
    kind: "read",
    description:
      "Read a conversation agent's palette: commands, models, thinking levels, stats.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.messages",
    kind: "read",
    description:
      "Read a page of coordination messages in revision order. A session credential reads only its own mailbox.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        id: nonEmptyStringToolSchema,
        afterRevision: revisionToolSchema,
        limit: revisionToolSchema,
      },
    },
    /* `id` stays advertised so the refusal for another session's inbox is
       the daemon's own sentence rather than an unknown-key complaint. */
    agent: { omit: [] },
  },
  {
    name: "sessions.await",
    kind: "read",
    description:
      "Park until a coordination message arrives past a revision, a session reaches a lifecycle state, or the wait times out.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        message: {
          type: "object",
          additionalProperties: false,
          required: ["afterRevision"],
          properties: { afterRevision: revisionToolSchema },
        },
        session: {
          type: "object",
          additionalProperties: false,
          required: ["id", "until"],
          properties: {
            id: nonEmptyStringToolSchema,
            until: { type: "string", enum: ["resting", "alive", "gone"] },
          },
        },
        timeoutMs: revisionToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "contexts.source",
    kind: "read",
    description: "Read a running context's published source: the digest a replacement must name as expectedSourceDigest, the destination name, and the manifest of files it covers — with files: true, every file's bytes too. Refuses with the reason when the source is not publishable.",
    input: {
      type: "object", additionalProperties: false,
      required: ["contextId"],
      properties: {
        contextId: { type: "string", minLength: 1, maxLength: 80, pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" },
        files: { type: "boolean" },
      },
    },
  },
  {
    name: "contexts.history",
    kind: "read",
    description: "Read a context's change log, newest first: one entry per in-place change with when, who (the session, the user), the digests it moved between, the files added/changed/removed, and the commit message the change carried.",
    input: {
      type: "object", additionalProperties: false,
      required: ["contextId"],
      properties: {
        contextId: { type: "string", minLength: 1, maxLength: 80, pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "contexts.load",
    kind: "verb",
    description: "Publish a context source directory under an explicit destination name and activate its declared machine. Remote source requires source.expectedManifest describing the intended bytes. Replacement requires the expected canonical context ID and source digest, and a change message: a commit subject (imperative, at most 72 characters) and a body saying what changed, why, and what was tested. Reuse requestId for recovery.",
    input: {
      type: "object", additionalProperties: false,
      required: ["requestId", "source", "destinationName", "operation"],
      properties: {
        change: { type: "object", additionalProperties: false, required: ["subject"], properties: {
          subject: { type: "string", minLength: 1, maxLength: 72 },
          body: { type: "string", maxLength: 4096 },
        } },
        requestId: { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9_-]+$" },
        source: { type: "object", additionalProperties: false, required: ["machine", "directory"], properties: {
          machine: { type: "string", minLength: 1, maxLength: 512 }, directory: { type: "string", minLength: 1, maxLength: 4096 },
          expectedManifest: { type: "object", additionalProperties: false, required: ["version", "files"], properties: {
            version: { type: "number", enum: [1] },
            files: { type: "array", items: { type: "object", additionalProperties: false, required: ["path", "byteLength", "sha256"], properties: {
              path: { type: "string", minLength: 1, maxLength: 4096 }, byteLength: { type: "number" }, sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
            } } },
          } },
        } },
        destinationName: { type: "string", minLength: 1, maxLength: 255, pattern: "^[A-Za-z0-9_-][A-Za-z0-9_.-]*$" },
        operation: { type: "object", additionalProperties: false, required: ["kind"], properties: {
          kind: { type: "string", enum: ["create", "replace"] },
          expectedContextId: { type: "string", minLength: 1, maxLength: 80, pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" },
          expectedSourceDigest: { type: "string", pattern: "^[0-9a-f]{64}$" },
        } },
      },
    },
  },
] as const satisfies readonly TendToolDefinition[]

type DefinedTendEntry = (typeof TEND_TOOL_DEFINITIONS)[number]
type DefinedTendVerbName = Extract<DefinedTendEntry, { kind: "verb" }>["name"]
type DefinedTendReadName = Extract<DefinedTendEntry, { kind: "read" }>["name"]

/* The catalogue is pinned to the interface in both directions and on both
   kinds: a missing entry, a read filed as a verb, or a verb filed as a read
   all fail to compile here rather than at some caller's expense. */
const everyVerbIsCatalogued: Exclude<
  TendVerbName,
  DefinedTendVerbName
> extends never
  ? true
  : never = true
const everyCataloguedVerbIsAVerb: Exclude<
  DefinedTendVerbName,
  TendVerbName
> extends never
  ? true
  : never = true
const everyReadIsCatalogued: Exclude<
  TendReadName,
  DefinedTendReadName
> extends never
  ? true
  : never = true
const everyCataloguedReadIsARead: Exclude<
  DefinedTendReadName,
  TendReadName
> extends never
  ? true
  : never = true
void everyVerbIsCatalogued
void everyCataloguedVerbIsAVerb
void everyReadIsCatalogued
void everyCataloguedReadIsARead

/** Project targets implied by the caller without maintaining another shape. */
export const tendToolInputSchema = (
  name: TendToolName,
  omit: readonly string[] = [],
): TendToolDefinition["input"] => {
  const definition = TEND_TOOL_DEFINITIONS.find(
    (candidate) => candidate.name === name,
  )!
  if (omit.length === 0) return definition.input
  const omitted = new Set(omit)
  return {
    ...definition.input,
    required: (definition.input.required ?? []).filter(
      (key) => !omitted.has(key),
    ),
    properties: Object.fromEntries(
      Object.entries(definition.input.properties ?? {}).filter(
        ([key]) => !omitted.has(key),
      ),
    ),
  }
}

/** Decode any built-in call from the adjacent advertised contract. */
export const decodeTendToolInput = (
  name: TendToolName,
  input: unknown,
  omit: readonly string[] = [],
): Record<string, unknown> => {
  const decoded = decodeToolInput(tendToolInputSchema(name, omit), input, name)
  if (name === "contexts.load") {
    const source = decoded.source as Record<string, unknown>
    if (source.machine !== "local" && source.expectedManifest === undefined) throw new Error("Remote context source requires source.expectedManifest describing the intended bytes.")
    const operation = decoded.operation as Record<string, unknown>
    const change = decoded.change as Record<string, unknown> | undefined
    if (operation.kind === "replace" && (change === undefined || typeof change.subject !== "string" || change.subject.trim().length === 0)) {
      throw new Error("A context replacement carries a change message: a subject of 1–72 characters saying what the change does, and a body saying why and what was tested.")
    }
    if (change !== undefined && /[\r\n]/.test(String(change.subject))) throw new Error("A change subject is one line of at most 72 characters; the why goes in the body.")
    if (change !== undefined && typeof change.body === "string" && new TextEncoder().encode(change.body).byteLength > 4096) throw new Error("A change body is at most 4096 bytes.")
    if (operation.kind === "create" && change !== undefined) throw new Error("A context creation carries no change message.")
  }
  if (name === "contexts.history" && decoded.limit !== undefined && (!Number.isSafeInteger(decoded.limit) || (decoded.limit as number) < 1)) {
    throw new Error("A history limit is a positive integer.")
  }
  if (name === "sessions.transcript") {
    const mode = decoded.read ?? "recent"
    const allowed = mode === "content" ? ["id", "read", "contentId", "offset"]
      : mode === "older" || mode === "newer" ? ["id", "read", "cursor"] : ["id", "read"]
    if (Object.keys(decoded).some(key => !allowed.includes(key))) throw new Error("The transcript read combines incompatible page and content fields.")
    if ((mode === "older" || mode === "newer") && typeof decoded.cursor !== "string") throw new Error("An older/newer transcript read requires its page cursor.")
    if (mode === "content" && typeof decoded.contentId !== "string") throw new Error("A content read requires its contentId.")
    if (decoded.offset !== undefined && (!Number.isSafeInteger(decoded.offset) || (decoded.offset as number) < 0)) throw new Error("A content offset must be a nonnegative safe integer.")
    if (typeof decoded.cursor === "string" && decoded.cursor.length > 4096) throw new Error("The transcript cursor is too large.")
    if (typeof decoded.contentId === "string" && decoded.contentId.length > 4096) throw new Error("The transcript content reference is too large.")
  }
  return decoded
}

/**
 * The board's glance at a conversation, as a context reads it on its own
 * sessions: facts written on coarse transitions (agent start/settled, a
 * dialog asked/answered, model change, child exit), never per delta. An
 * orchestrating context watches `revision` move to know a lane is alive —
 * no transcript pull, no session-file path. `statusLine` is the agent's own
 * `setStatus` hand, opt-in and agent-authored.
 */
export type ConversationGlance = {
  program: string
  status: ConversationStatus
  revision: number
  epoch: number
  pendingRequests: number
  model?: string
  contextPercent?: number
  statusLine?: string
  /** What the agent is asking, in its own words, while it waits (ledger
   *  127) — and the shape an answer takes (R10): the request it names, its
   *  kind, a select's options. Both shed when the lane rests. */
  question?: string
  ask?: ConversationAsk
}

/** Reads are props (§5): what a closure needs to know arrives as this. */
export type ContextProps = {
  /** Canonical execution machine of this activation: local or resolved user@hostname, never the authored SSH alias. */
  machine: string
  id: string
  title: string
  sessions: Array<{
    id: string
    /** Immutable execution machine recorded at spawn, never a caller hint. */
    machine: string
    displayName: string
    subtitle?: string
    refs?: SessionRef[]
    alive: boolean
    /** Present exactly when the session is a conversation. */
    conversation?: ConversationGlance
    /** When it was spawned / last moved (ISO); the wire's clocks. */
    createdAt?: string
    lastActiveAt?: string
    /** The session that delegated it, when it is a child. */
    parentId?: string
  }>
}

// ---------------------------------------------------------------------------
// Terminals (§10) — the adapter interface, implementable by anyone.
// ---------------------------------------------------------------------------

/** The terminal's own string name for a session. */
export type TerminalSessionId = string

/**
 * One terminal process creation, returned synchronously so Tend owns it
 * before asynchronous adapter work begins.
 *
 * Calling `retire()` synchronously closes this operation's admission to
 * begin new process materialization. It is idempotent and safe before,
 * during, or after `result` settles; its promise reports retirement of work
 * already admitted. Once that promise fulfills, this operation can never
 * later create or reveal a live terminal process. Rejection or non-settlement
 * is an adapter contract failure and callers may bound and diagnose it. A
 * caller that durably accepts `result` detaches the operation and must not
 * retire it merely because the daemon is stopping; accepted sessions survive
 * daemon retirement.
 */
export interface RetirableTerminalSpawn {
  readonly result: Promise<TerminalSessionId>
  retire(): Promise<void>
}

/** What the app's PTY runs to attach — argv, verbatim. */
export interface AttachCommand {
  argv: string[]
  env?: Record<string, string>
}

/**
 * The adapter that runs and holds sessions on a machine. Tend defines only
 * this interface; implementations are user-side code. A `Terminal.id` names
 * a session universe — adapters that differ in where sessions live must
 * differ in id; the string is compared, never interpreted.
 */
export interface Terminal {
  readonly id: string
  /** Start detached as an immediately owned, linearly retirable operation. */
  spawn(launch: Launch): RetirableTerminalSpawn
  alive(id: TerminalSessionId): Promise<boolean>
  kill(id: TerminalSessionId): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}

/**
 * The agent program a context's conversations run (chat-surface §5) — the
 * conversation counterpart of `Terminal`, and like it, authoring-side code
 * against a public interface. The daemon owns the session file's path and
 * the child's custody; the program owns only what to run for one file.
 * `id` names a program universe — compared, never interpreted.
 */
export interface AgentProgram {
  readonly id: string
  /** Source data copied to private immutable files for this session's launch. */
  readonly files?: Readonly<Record<string, string>>
  command(input: { sessionFile: string; files?: Readonly<Record<string, string>> }): {
    executable: string
    args: string[]
    env?: Record<string, string>
  }
}

/** What a conversation spawn asks for — the launch is derived from the
 *  context's declared agent program, so only the conversation's own facts
 *  ride here. `model` and `thinkingLevel` are worn before the first prompt,
 *  recorded, and re-worn at every revive: the one way a lane carries an
 *  explicit configuration. */
export type ConversationSpawnDetails = {
  prompt?: string
  cwd?: string
  env?: Record<string, string>
  model?: { provider: string; modelId: string }
  thinkingLevel?: string
}

// ---------------------------------------------------------------------------
// Machines (§10) — where a context runs, written explicitly in every context.
// ---------------------------------------------------------------------------

/** One already-reached daemon: local socket or the private local end of an
 *  SSH tunnel. Wire callers do not need to know which. */
export interface DaemonChannel {
  readonly socketPath: string
}

/** The daemon-side realization of a context's machine declaration. Identity
 *  is derived (`local` or strict `ssh -G` user@hostname), never authored. */
export interface Machine {
  readonly id: string
  daemon(): Promise<DaemonChannel>
  attach(sessionId: string): AttachCommand
}

/**
 * The declared machine a context file carries: hosting configuration, both
 * parts always written. Hosting reads the declaration; the §10 `Machine`
 * behavior (reach the daemon, attach through it) lives daemon-side where
 * the connections are.
 */
export type MachineDeclaration =
  | {
      readonly transport: "local"
      readonly terminal: Terminal
      readonly agent?: AgentProgram
    }
  | {
      readonly transport: "ssh"
      readonly host: string
      readonly terminal: Terminal
      readonly agent?: AgentProgram
    }

const speakably = (message: string): never => {
  throw new Error(message)
}

const expectTerminal = (value: unknown, where: string): Terminal => {
  const terminal = value as Terminal | undefined
  if (
    typeof terminal !== "object" ||
    terminal === null ||
    typeof terminal.id !== "string" ||
    terminal.id.length === 0 ||
    typeof terminal.spawn !== "function" ||
    typeof terminal.alive !== "function" ||
    typeof terminal.kill !== "function" ||
    typeof terminal.attach !== "function"
  ) {
    speakably(
      `${where} needs a terminal implementing the Terminal interface — id, spawn, alive, kill, attach.`,
    )
  }
  return terminal as Terminal
}

const expectAgentProgram = (value: unknown, where: string): AgentProgram => {
  const agent = value as AgentProgram | undefined
  if (
    typeof agent !== "object" ||
    agent === null ||
    typeof agent.id !== "string" ||
    agent.id.length === 0 ||
    typeof agent.command !== "function"
  ) {
    speakably(
      `${where} needs an agent implementing the AgentProgram interface — id, command.`,
    )
  }
  return agent as AgentProgram
}

/** This machine: the user's computer. The terminal is still yours to name;
 *  the agent is optional — a context without one spawns no conversations. */
export const local = (options: {
  terminal: Terminal
  agent?: AgentProgram
}): MachineDeclaration => {
  if (typeof options !== "object" || options === null) {
    speakably("local(...) needs an options object naming its terminal.")
  }
  for (const key of Object.keys(options)) {
    if (key !== "terminal" && key !== "agent") {
      speakably(`local(...) does not know the key "${key}".`)
    }
  }
  return Object.freeze({
    transport: "local" as const,
    terminal: expectTerminal(options.terminal, "local(...)"),
    ...(options.agent === undefined
      ? {}
      : { agent: expectAgentProgram(options.agent, "local(...)") }),
  })
}

/** Another machine, reached over ssh. Auth is ~/.ssh/config's business. */
export const ssh = (options: {
  host: string
  terminal: Terminal
  agent?: AgentProgram
}): MachineDeclaration => {
  if (typeof options !== "object" || options === null) {
    speakably("ssh(...) needs an options object naming its host and terminal.")
  }
  for (const key of Object.keys(options)) {
    if (key !== "host" && key !== "terminal" && key !== "agent") {
      speakably(`ssh(...) does not know the key "${key}".`)
    }
  }
  if (typeof options.host !== "string" || options.host.trim().length === 0) {
    speakably("ssh(...) needs a host.")
  }
  return Object.freeze({
    transport: "ssh" as const,
    host: options.host,
    terminal: expectTerminal(options.terminal, "ssh(...)"),
    ...(options.agent === undefined
      ? {}
      : { agent: expectAgentProgram(options.agent, "ssh(...)") }),
  })
}

// ---------------------------------------------------------------------------
// The context file's one call (§6).
// ---------------------------------------------------------------------------

export type LoopSection<Region, Card> = {
  /** `"<n>s"` or `"<n>m"` — the cadence sits beside the code it schedules. */
  every: string
  run(tend: Tend<Region, Card>, ctx: ContextProps): Promise<void> | void
}

/** Who invoked this action, resolved from the verified wire credential and
 *  never from input (§6). Only the principals that authenticate an action
 *  route appear: the user through the app, and one agent session. */
export type ActionCaller =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }

/** Who may reach an action. `"context"` means the user and agents currently
 *  owned by this context; `"all"` deliberately publishes it to agents in
 *  other contexts on the same daemon. Absent preserves the narrow
 *  `"context"` reach. */
export type ActionAccess = "all" | "context" | "user"

/** An action's reads: the loop's props, plus the caller it is running for. */
export type ActionProps = ContextProps & { caller: ActionCaller }

export type ActionSection<Region, Card> = {
  /** Read by people and served verbatim as the derived tool's description. */
  description: string
  /** Declared schema — it is also the tool schema (§5). Annotate `run`'s
   *  input with `InferActionInput<typeof schema>` (or your own shape) —
   *  the runtime validates every invocation against this declaration
   *  before `run` is called either way. */
  input: ActionInputSchema
  /** `"user"` keeps this action out of every agent's served tools;
   *  `"context"` serves it only to this context's agents; `"all"` also
   *  serves it to agents in other contexts. Absent is `"context"`. */
  access?: ActionAccess
  /** The verb people see — 'New worker…', 'Refresh' — in ⌘K and on the
   *  page. An action without one is an agent's alone and never listed. */
  title?: string
  /** The context's + (one per context): the action an intake answers. */
  primary?: boolean
  run(
    tend: Tend<Region, Card>,
    input: never,
    ctx: ActionProps,
  ): Promise<unknown> | unknown
}

export type ArrivalSection<Region, Card> = {
  run(
    tend: Tend<Region, Card>,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean },
    ctx: ContextProps,
  ): Promise<void> | void
}

/** Why a session is being removed — the dispositions the one
 *  archive/kill/delete implementation commits (§6). */
export type SessionRemovalReason = "archive" | "kill" | "delete"

/**
 * A context whose sessions own external resources — a managed clone, a
 * checkout — declares this one section (§6). Declaring it records the
 * context as the session's lifecycle owner at spawn; the one archive/kill/delete
 * implementation then dispatches `remove` after terminal custody stops and
 * before the disposition commits, and `restore` before an archived record
 * returns. A hook that throws or exceeds its bound refuses the verb, so
 * hooks are written idempotent and are always safe to retry.
 */
export type SessionLifecycleSection<Region, Card> = {
  remove(
    tend: Tend<Region, Card>,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
    },
    ctx: ContextProps,
  ): Promise<void> | void

  restore?(
    tend: Tend<Region, Card>,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
    ctx: ContextProps,
  ): Promise<void> | void
}

/** One authored notification. Declare `unresolved` for attention; absent,
 * `needs` is the shipped default. `pr` remains accepted vocabulary without
 * implying attention. */
export type ContextInboxItem = {
  id: string
  kind: InboxKind
  title: string
  what: string
  at: string
  source?: string
  /** Whether the row still calls for the person (D-06): the Inbox's Needs
   *  you lists unresolved rows whether or not they were read. Absent, the
   *  only `needs` defaults to open; every other kind defaults to false. A row
   *  that has settled (answered, expired, withdrawn) says `false`; a row of
   *  any kind that wants an answer says `true`. */
  unresolved?: boolean
  /** The row's Reply: a user-only action of this context, with what to
   *  send it. The Inbox offers the verb only while the row is unresolved;
   *  the action decides what the reply means and validates the request
   *  and its version — a stale reply is the action's to refuse. Absent,
   *  the row's target is where the person answers. */
  reply?: { action: string; input?: unknown }
  target?:
    | { kind: "session"; id: string }
    | { kind: "page" }
    /** Another context's desk when `context` is named; this context's
     *  otherwise. */
    | { kind: "desk"; key: string; context?: string }
}

export type ContextConfig<Region = unknown, Card = unknown> = {
  /** Identity is declared, not located (§11). */
  id: string
  title: string
  /** The icon the sidebar, rail, tabs and ⌘K wear for this context: a name
   *  from `ICON_NAMES` (the kit's lucide glyphs). Absent = the renderer's
   *  fallback (ledger 177). */
  icon?: IconName
  machine: MachineDeclaration
  loop?: LoopSection<Region, Card>
  /** Explicit synchronous projection of normalized immutable draw data.
   * Rows commit with draw. Replacing context code clears its old rows until
   * the new activation draws; read items retain the usual seven-day history. */
  inbox?: (draw: Region) => readonly ContextInboxItem[]
  actions?: Record<string, ActionSection<Region, Card>>
  arrival?: ArrivalSection<Region, Card>
  sessionLifecycle?: SessionLifecycleSection<Region, Card>
}

/**
 * Names that ride the `actions.<contextId>.<action>` route namespace and
 * the board: one line, no dots (the route separator), no spaces. The rule
 * is mechanical, not aesthetic — a dotted id cannot be parsed back off the
 * wire.
 */
const wellFormedName = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

/** The titled actions as the board lists them (ledger 177): name · title ·
 *  primary · whether the schema names a required field. Untitled actions
 *  are an agent's alone and stay off the wire. Pure over the config. */
export const contextActionFacts = (
  config: Pick<ContextConfig, "actions">,
): Array<{ name: string; title: string; primary?: true; takesInput: boolean }> =>
  Object.entries(config.actions ?? {}).flatMap(([name, action]) =>
    action.title === undefined
      ? []
      : [
          {
            name,
            title: action.title,
            takesInput: Object.values(action.input).some(
              (field) => (field as { optional?: boolean }).optional !== true,
            ),
            ...(action.primary === true ? { primary: true as const } : {}),
          },
        ],
  )

const CONFIG_KEYS = [
  "id",
  "title",
  "icon",
  "machine",
  "loop",
  "inbox",
  "actions",
  "arrival",
  "sessionLifecycle",
]

export const parseEvery = (every: unknown): number => {
  if (typeof every === "string") {
    const match = every.match(/^([1-9][0-9]*)(s|m)$/)
    if (match !== null) {
      return Number(match[1]) * (match[2] === "s" ? 1_000 : 60_000)
    }
  }
  return speakably(
    `every must be "<n>s" or "<n>m" — got ${JSON.stringify(every)}.`,
  )
}

export const defineContext = <Region = unknown, Card = unknown>(
  config: ContextConfig<Region, Card>,
): ContextConfig<Region, Card> => {
  if (typeof config !== "object" || config === null) {
    speakably("defineContext needs a configuration object.")
  }
  for (const key of Object.keys(config)) {
    /* The rename is named where the author meets it: a pre-rename config
       hears what its section became, not the generic unknown-key refusal. */
    if (key === "commands") {
      speakably(
        'defineContext does not know the key "commands" anymore — context commands became actions; rename the section to "actions".',
      )
    }
    if (!CONFIG_KEYS.includes(key)) {
      speakably(`defineContext does not know the key "${key}".`)
    }
  }
  if (typeof config.id !== "string" || !wellFormedName.test(config.id)) {
    speakably(
      "A context id is required: letters, digits, hyphens or underscores — no dots, no spaces.",
    )
  }
  if (
    typeof config.title !== "string" ||
    config.title.trim().length === 0 ||
    config.title !== config.title.trim() ||
    config.title.length > 80 ||
    /[\r\n]/.test(config.title)
  ) {
    speakably("A context title is required: one trimmed line, at most 80 characters.")
  }
  if (config.icon !== undefined && !isIconName(config.icon)) {
    speakably(
      `icon must be one of the kit's icon names — got ${JSON.stringify(config.icon)}.`,
    )
  }
  if (config.inbox !== undefined && typeof config.inbox !== "function") {
    speakably("inbox must be a synchronous projection: (draw) => items.")
  }
  const machine = config.machine as MachineDeclaration | undefined
  if (
    typeof machine !== "object" ||
    machine === null ||
    (machine.transport !== "local" && machine.transport !== "ssh") ||
    !Object.isFrozen(machine)
  ) {
    speakably("machine must be written explicitly: local({...}) or ssh({...}).")
  }
  if (config.loop !== undefined) {
    if (typeof config.loop !== "object" || config.loop === null) {
      speakably("loop must be an object: { every, run }.")
    }
    for (const key of Object.keys(config.loop)) {
      if (key !== "every" && key !== "run") {
        speakably(`loop does not know the key "${key}".`)
      }
    }
    parseEvery(config.loop.every)
    if (typeof config.loop.run !== "function") {
      speakably("loop needs its run(tend, ctx) closure.")
    }
  }
  if (config.actions !== undefined) {
    if (typeof config.actions !== "object" || config.actions === null) {
      speakably("actions must be an object of named actions.")
    }
    for (const [name, action] of Object.entries(config.actions)) {
      if (!wellFormedName.test(name)) {
        speakably(
          `The action name "${name}" cannot ride the route namespace: letters, digits, hyphens or underscores — no dots, no spaces.`,
        )
      }
      if (typeof action !== "object" || action === null) {
        speakably(`The action "${name}" must be an object.`)
      }
      for (const key of Object.keys(action)) {
        if (
          key !== "description" &&
          key !== "input" &&
          key !== "access" &&
          key !== "title" &&
          key !== "primary" &&
          key !== "run"
        ) {
          speakably(`The action "${name}" does not know the key "${key}".`)
        }
      }
      if (
        action.title !== undefined &&
        (typeof action.title !== "string" ||
          action.title.trim().length === 0 ||
          action.title !== action.title.trim() ||
          action.title.length > 60 ||
          /[\r\n]/.test(action.title))
      ) {
        speakably(
          `The action "${name}" title must be one trimmed line, at most 60 characters.`,
        )
      }
      if (action.primary !== undefined && typeof action.primary !== "boolean") {
        speakably(`The action "${name}" primary must be a boolean.`)
      }
      if (action.primary === true && action.title === undefined) {
        speakably(`The action "${name}" is primary, so it needs a title — the verb the + speaks.`)
      }
      if (
        action.access !== undefined &&
        action.access !== "all" &&
        action.access !== "context" &&
        action.access !== "user"
      ) {
        speakably(
          `The action "${name}" access must be "all", "context", or "user".`,
        )
      }
      if (
        typeof action.description !== "string" ||
        action.description.trim().length === 0
      ) {
        speakably(
          `The action "${name}" needs a description — it is served verbatim as the tool's.`,
        )
      }
      if (typeof action.input !== "object" || action.input === null) {
        speakably(`The action "${name}" needs its declared input schema.`)
      }
      try {
        validateInputSchema(action.input)
      } catch (error) {
        speakably(
          `The action "${name}"'s ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      if (typeof action.run !== "function") {
        speakably(`The action "${name}" needs its run(tend, input, ctx) closure.`)
      }
    }
  }
  const primaries = Object.entries(config.actions ?? {}).filter(
    ([, action]) => (action as { primary?: boolean }).primary === true,
  )
  if (primaries.length > 1) {
    speakably(
      `Only one action can be primary — got ${primaries.map(([name]) => `"${name}"`).join(", ")}.`,
    )
  }
  if (config.arrival !== undefined) {
    if (
      typeof config.arrival !== "object" ||
      config.arrival === null ||
      typeof (config.arrival as { run?: unknown }).run !== "function"
    ) {
      speakably("arrival must be an object with a run(tend, session, ctx) closure.")
    }
    for (const key of Object.keys(config.arrival)) {
      if (key !== "run") {
        speakably(`arrival does not know the key "${key}".`)
      }
    }
  }
  if (config.sessionLifecycle !== undefined) {
    const section = config.sessionLifecycle as {
      remove?: unknown
      restore?: unknown
    }
    if (
      typeof section !== "object" ||
      section === null ||
      typeof section.remove !== "function"
    ) {
      speakably(
        "sessionLifecycle must be an object with a remove(tend, event, ctx) closure.",
      )
    }
    for (const key of Object.keys(section)) {
      if (key !== "remove" && key !== "restore") {
        speakably(`sessionLifecycle does not know the key "${key}".`)
      }
    }
    if (section.restore !== undefined && typeof section.restore !== "function") {
      speakably(
        "sessionLifecycle's restore must be a restore(tend, session, ctx) closure.",
      )
    }
  }
  return Object.freeze(config)
}
