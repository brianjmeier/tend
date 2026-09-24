/**
 * The state document: everything the daemon knows, as one value.
 *
 * Two shapes live here, deliberately not one. The *document* is what the
 * writer owns and persists — sessions with their recorded launches and
 * tokens, draws, active frame conditions, stored invocation answers. The
 * *snapshot* is the document's public face: the §7 wire shape, projected by
 * `projectSnapshot`, which strips every internal fact and derives `frame`
 * from the conditions still active. The wire never carries a launch or a
 * token; the document never forgets one.
 *
 * Draws are opaque paint. The document carries `draw` and both card slots
 * as `unknown`, and nothing in this module looks inside one — the decoder
 * checks every named key strictly and exempts exactly those values.
 *
 * Frame conditions are the raw material of §7's re-derivation rule: hosting
 * records which conditions are active, and the frame is the earliest kind in
 * the pinned `FRAME_KINDS` order among them — when one ends, the next stands;
 * none active, `null`. Storing the conditions rather than the derived frame
 * is what makes the rule honest: nothing has to remember to "put back" a
 * frame a louder one was hiding.
 */

import {
  CONVERSATION_DRAFT_MAX_BYTES,
  CONVERSATION_SUMMARY_OPTIONAL_KEYS,
  CONVERSATION_SUMMARY_REQUIRED_KEYS,
  FRAME_KINDS,
  GLANCE_LINE_MAX,
  isConversationStatus,
  isFrameKind,
  isIconName,
  isIsoStamp,
  isRecord,
  type ConversationAsk,
  type ConversationStatus,
  type FrameKind,
  type WireRequestCounts,
  type WireSessionRef,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeConversationAsk, decodeSessionRefs, decoderWith } from "../../../../packages/protocol/src/decode"
import {
  REQUEST_ID_PATTERN,
  REQUEST_KIND_PATTERN,
  type ContextRequestOutcome,
  type MessageAuthor,
  type SessionMessage,
} from "../../../../packages/tend/src/index"
import { emptyRecord } from "./state-records"
export { emptyRecord } from "./state-records"
import {
  cloneBoards,
  decodeBoards,
  type BoardsRecord,
} from "../../../../packages/boards/src/board-geometry"
import {
  cloneBoardViewers,
  decodeBoardViewers,
  type BoardViewersRecord,
} from "../../../../packages/boards/src/board-hands"

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

/** A session's recorded launch — enough to revive it, verbatim (§5). */
export type LaunchRecord = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

export type FrameCondition = { kind: FrameKind; detail: string }

/**
 * A session's mailbox (§5): durable, ordered, author-stamped speech. The
 * document keeps the bodies; the wire carries only the summary. `bytes` is
 * the retained UTF-8 weight the bound is judged on, kept beside the messages
 * so a send never has to re-measure the whole mailbox.
 */
export type MailboxRecord = {
  /** Per-mailbox, monotonic from 1 — the revision of the newest message. */
  revision: number
  bytes: number
  messages: SessionMessage[]
}

/**
 * The board's whole glance at a conversation: facts, written through the
 * state writer on coarse transitions (agent start/settled, a dialog
 * asked/answered, model change, child exit) and never per delta. Transcript
 * bodies live with the ConversationHost and the pi session file. The one
 * sanctioned sentence is `statusLine` — the agent's own `setStatus` hand,
 * opt-in and agent-authored (D3); Tend itself never writes copy here.
 */
export type ConversationSummary = {
  status: ConversationStatus
  /** The host's monotonic transcript revision at the last coarse write. */
  revision: number
  /** Which child incarnation the revision belongs to. */
  epoch: number
  /** Extension-UI dialogs currently blocked on the user. */
  pendingRequests: number
  model?: string
  /** The effort the child is thinking at, as pi names it ("xhigh") — the
   *  card's second chip, beside the model (ledger 223). */
  thinkingLevel?: string
  /** Rounded 0–100, from pi's session stats. */
  contextPercent?: number
  /** The agent's own `setStatus` hand-line — the one sanctioned sentence
   *  on the glance (D3), agent-authored and opt-in. */
  statusLine?: string
  /** What a waiting child is asking, in its own words: the pending dialog's
   *  title, else its message's first line (ledger 127). Present only while
   *  it waits — and never a word Tend wrote. */
  question?: string
  /** The shape of that ask (R10): the request an answer names, its kind,
   *  a select's options. Present only while it waits. */
  ask?: ConversationAsk
}

/**
 * What a session runs (§5 of the chat-surface plan). Absent means terminal —
 * every document written before conversations existed restores unchanged.
 * The summary lives inside the conversation arm so a terminal session
 * cannot carry one: the invalid state is unrepresentable, not policed.
 */
/** The configuration a conversation was asked to wear: applied after the
 *  child stands, at spawn and at every revive — so a resumed lane can never
 *  silently fall back to the agent profile's defaults. `configure` keeps it
 *  current, alive or resting. */
export type ConversationConfigured = {
  model?: { provider: string; modelId: string }
  thinkingLevel?: string
}

export type RunRecord =
  | { kind: "terminal" }
  | {
      kind: "conversation"
      /** The AgentProgram's self-declared id at spawn, e.g. "pi". */
      program: string
      /** The pi session JSONL path — the durable transcript, revive reaches. */
      sessionFile: string
      /** Private immutable program source manifest: basename to SHA-256. */
      files?: Readonly<Record<string, string>>
      summary: ConversationSummary
      /** The user's unsent composer words. Private record state: it rides
       *  the conversation stream, never the board snapshot. Absent = empty. */
      draft?: string
      configured?: ConversationConfigured
      /** The conversation's whiteboards, by id — geometry both hands draw
       *  (`board.patch`), never read by Tend. Only a conversation carries
       *  them, so the key lives in this arm: a terminal session with a board
       *  is unrepresentable, not policed. Absent = none, and every document
       *  written before boards existed restores unchanged. */
      boards?: BoardsRecord
      /** Boards closed by the user: off the live canvas but retained whole
       *  for the Archive drawer to restore. Kept out of snapshots because
       *  the drawing can be large; `boards.archived` reads only its summary.
       *  Absent = none, so documents written before board history restore. */
      archivedBoards?: BoardsRecord
      /** Who is looking at which board right now — presence beside the
       *  drawing, kept by the daemon's heartbeat host (board-presence.ts)
       *  and written only when a hand joins or leaves. Absent = nobody. */
      boardViewers?: BoardViewersRecord
      /** Written by the daemon when IT rested this conversation — a boot
       *  reconciling a crashed daemon's children, or a graceful stop — never
       *  by a person's or a verb's rest. The next boot revives what carries
       *  it, so a worker that was connected when the daemon left is connected
       *  again before anyone looks. Cleared the moment a revive is attempted.
       *  Absent = not the daemon's doing; documents written before the key
       *  restore unchanged. */
      restedByDaemon?: true
    }

/**
 * A session as the document knows it: the wire facts plus the recorded
 * launch, the terminal's own name for it, and the credential token — the
 * facts a revive or a replacement daemon needs and the wire must never see.
 */
export type SessionRecord = {
  id: string
  displayName: string
  subtitle?: string
  /** What the session is on — set at spawn, replaced whole on rename. */
  refs?: WireSessionRef[]
  alive: boolean
  /** The owning context's Machine.id at spawn — the session's fact for life. */
  machine: string
  /** The adapter's self-declared Terminal.id at spawn — same deal. */
  terminal: string
  /** What the terminal adapter calls this session; null until it says. */
  terminalSessionId: string | null
  /** The session-scoped credential, minted at spawn and re-minted at revive. */
  token: string
  launch: LaunchRecord
  card: { context: unknown; agent: unknown }
  /** Absent is an empty mailbox: a session that has never been spoken to
   *  carries nothing, and every document written before mail existed
   *  restores unchanged. */
  mail?: MailboxRecord
  /** The context recorded at spawn when it declared a `sessionLifecycle`
   *  section (§6) — the durable dispatch address archive, kill and restore
   *  reach. Absent means no owner: those verbs behave as they always did.
   *  It never changes on move and rides the archived record. */
  lifecycleOwner?: SessionLifecycleOwner
  /** What this session runs. Absent = terminal (pre-conversation documents
   *  restore unchanged). */
  run?: RunRecord
  /** When the session was spawned (ISO). Stamped at spawn; a persisted
   *  record written before the clock existed was stamped with its first
   *  sighting once, on the migration ladder (ledger 18 a, version 0 → 1). */
  createdAt?: string
  /** The last coarse move of its conversation — a turn started or settled,
   *  a revive, a spawn. Absent = never moved since the clock existed. */
  lastActiveAt?: string
  /** The session that delegated this one (a background worker's parent), by
   *  id, in the same context — the tether every view shows (h1). Absent =
   *  a top-level session. */
  parentId?: string
  /** How this session's desk was left, as the desk itself wrote it down
   *  (DK-08). **Opaque to the daemon by construction**: a string, never a
   *  decoded object, carried and returned unchanged. Nothing here — or in
   *  the wire, or in the renderer — reads a field of it; the whole of
   *  core's knowledge is *bytes belonging to this session*, and only the
   *  desk that wrote them knows the shape. Absent = never arranged, so the
   *  desk opens on its own default and every document written before the
   *  key restores unchanged. */
  desk?: string
}

/** The cap on a session's remembered desk. A desk's arrangement is a
 *  handful of region keys, shares and one path — kilobytes, not megabytes —
 *  and the blob rides every board snapshot, so the size is bounded here
 *  rather than trusted. Refusing is honest: a desk that cannot be written
 *  down says so instead of quietly growing the wire. */
export const SESSION_DESK_MAX_BYTES = 4096

/** Narrow by design: the address of the code owning a session's external
 *  resources, and nothing else. */
export type SessionLifecycleOwner = { contextId: string }

/** What a context's new sessions wear unless told otherwise — the user's
 *  setting on the context, not the code's: it survives reloads and travels
 *  the wire so every renderer shows the same default. Absent means the
 *  agent profile decides, as it always did. */
export type ContextDefaults = {
  model?: { provider: string; modelId: string }
}

/** One declared action as the board lists it (ledger 177): its route name,
 *  the verb people see (the action's `title`), and whether it is the
 *  context's + — the one an intake answers. Only titled actions ride. */
export type ContextActionFacts = {
  name: string
  title: string
  primary?: true
  /** Whether the action's input schema names required fields — a verb
   *  ⌘K can run bare, or one that needs a form. */
  takesInput: boolean
}

export type ContextRecord = {
  id: string
  title: string
  /** The owning writer revision of the last user-visible context change. */
  updatedRevision: number
  defaults?: ContextDefaults
  /** The icon the definition declares (`icon: "users"`), a name from the
   *  kit's vocabulary; absent = the renderer's fallback. */
  icon?: string
  /** The definition's titled actions, for ⌘K and the +. */
  actions?: ContextActionFacts[]
  /** The context's region draw — opaque. */
  draw: unknown
  view: { href: string; fingerprint: string } | null
  /** A passing whole code/view version waiting for explicit reload. */
  pendingVersion: { fingerprint: string } | null
  /** The hosting conditions currently active; the frame derives from these. */
  conditions: FrameCondition[]
  sessions: SessionRecord[]
  /** The context's own whiteboards, by an id the context chooses (prs keys
   *  one per PR) — drawings that outlive any one conversation. The same
   *  record as a conversation's; no history: a dropped context board is
   *  gone. Absent = none, so older documents restore unchanged. */
  boards?: BoardsRecord
  /** The session this context was activated for and dies with (a
   *  session-owned context). Absent = an ordinary declared context. */
  ownerSessionId?: string
}

export type StoredInvocationAnswer =
  | { outcome: "result"; result: unknown }
  | {
      outcome: "error"
      message: string
      /** A structured refusal the page branches on (a station held on
       *  another machine). Absent on every plain refusal. */
      code?: string
    }

/** An archived session: off the board, record kept whole, owner named. */
export type ArchivedSessionRecord = {
  contextId: string
  session: SessionRecord
}

/** A durable request from one sender to one context on this daemon (§5):
 *  the SDK's `ContextRequest` plus the revision of the commit that opened
 *  it. The list is kept in that order, so each receiver reads one total
 *  order — two concurrent opens stand in the order they committed. */
export type RequestRecord = {
  id: string
  from: MessageAuthor
  to: string
  kind: string
  /** Opaque JSON the receiver decodes; carried, never read. */
  input: unknown
  openedAt: string
  openedRevision: number
  outcome: ContextRequestOutcome
}

export type StateDocument = {
  revision: number
  contexts: ContextRecord[]
  /** The archive (amendment 01): restorable records, never on the board. */
  archived: ArchivedSessionRecord[]
  /** Stored action answers by invocation id — retries are safe everywhere (§6). */
  invocations: Record<string, StoredInvocationAnswer>
  /** Answers held past the ordinary replay window until their owner acks. */
  retainedInvocations: string[]
  /** Requests between contexts on this daemon, in commit order
   *  (`contexts/context-requests.ts` is their one owner). */
  requests: RequestRecord[]
  /** The one user's composer state (ledger 59): the models chosen last,
   *  newest first, at most five — read by every renderer's model menu. */
  composer?: ComposerRecord
}

export type ComposerRecord = {
  recents: Array<{ provider: string; modelId: string }>
}

export const COMPOSER_RECENTS_MAX = 5

export const emptyStateDocument = (): StateDocument => ({
  revision: 0,
  contexts: [],
  archived: [],
  invocations: emptyRecord(),
  retainedInvocations: [],
  requests: [],
})

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

/**
 * §7's re-derivation rule: among the conditions still active, the earliest
 * kind in the pinned order stands; none active, null.
 */
export const frameOf = (
  conditions: readonly FrameCondition[],
): FrameCondition | null => {
  let standing: FrameCondition | null = null
  for (const condition of conditions) {
    if (
      standing === null ||
      FRAME_KINDS.indexOf(condition.kind) < FRAME_KINDS.indexOf(standing.kind)
    ) {
      standing = condition
    }
  }
  return standing === null ? null : { kind: standing.kind, detail: standing.detail }
}

// ---------------------------------------------------------------------------
// The snapshot projection
// ---------------------------------------------------------------------------

/** The conversation summary as the wire carries it: the document's summary
 *  plus the program id, so a card can say what agent it is glancing at.
 *  Absent from the wire session = a terminal session. */
export type WireConversationSummary = ConversationSummary & {
  program: string
  /** The boards ride the snapshot whole — they are the drawing itself,
   *  bounded like a mailbox, and every renderer paints the same one. */
  boards?: BoardsRecord
  /** The hands on each board, so every renderer can print who else is
   *  looking — the same fact on the phone as on the desk. */
  boardViewers?: BoardViewersRecord
}

export type WireSession = {
  id: string
  displayName: string
  subtitle?: string
  refs?: WireSessionRef[]
  alive: boolean
  machine: string
  terminal: string
  /** The whole mail summary (§7) — bodies never ride the snapshot. */
  mail: { revision: number; count: number }
  card: { context: unknown; agent: unknown }
  conversation?: WireConversationSummary
  createdAt?: string
  lastActiveAt?: string
  parentId?: string
  /** The session's remembered desk — opaque bytes, carried, never read. */
  desk?: string
}

export type WireContext = {
  id: string
  title: string
  updatedRevision: number
  defaults?: ContextDefaults
  icon?: string
  actions?: ContextActionFacts[]
  draw: unknown
  view: { href: string; fingerprint: string } | null
  pendingVersion: { fingerprint: string } | null
  sessions: WireSession[]
  frame: FrameCondition | null
  /** The context's boards ride the snapshot whole, like a conversation's. */
  boards?: BoardsRecord
  ownerSessionId?: string
  /** How many requests wait for it and how many it asked — counts only;
   *  bodies are read through `requests.list`. Absent when both are zero. */
  requests?: WireRequestCounts
}

/** Where a context is held, beside the machine its definition declares —
 *  the ownership ledger's pin and the source tree's word, side by side, so
 *  a disagreement is a fact on the board rather than a discovery. */
export type WireMachinePin = {
  contextId: string
  /** The machine holding it now: an authored ssh alias, or `"local"`. */
  pinned: string
  /** What the definition declares now; null when nothing declares it. */
  declared: string | null
}

export type WireSnapshot = {
  revision: number
  contexts: WireContext[]
  /** The reading daemon's own fact, filled by the merger. A machine daemon
   *  keeps no ledger, so its snapshot never carries one — and the hostile
   *  decoder between daemons refuses the key precisely for that reason. */
  machinePins?: WireMachinePin[]
  /** The reading daemon's own composer state (recents); a remote daemon's
   *  is dropped at the merge — the recents are the reader's. */
  composer?: ComposerRecord
}

/** One context's public face. Keeping this projection singular lets the
 *  writer detect visible changes without teaching it the document internals
 *  that must remain private. */
export const cloneContextDefaults = (
  defaults: ContextDefaults,
): ContextDefaults => ({
  ...(defaults.model === undefined ? {} : { model: { ...defaults.model } }),
})

/** A session's refs, copied so the wire never shares the document's own. */
export const cloneRefs = (refs: readonly WireSessionRef[]): WireSessionRef[] =>
  refs.map((ref) => ({ ...ref, ...(ref.target === undefined ? {} : { target: { ...ref.target } }) }))

export const projectContext = (context: ContextRecord): WireContext => ({
  id: context.id,
  title: context.title,
  updatedRevision: context.updatedRevision,
  ...(context.defaults === undefined
    ? {}
    : { defaults: cloneContextDefaults(context.defaults) }),
  ...(context.icon === undefined ? {} : { icon: context.icon }),
  ...(context.actions === undefined
    ? {}
    : { actions: context.actions.map((action) => ({ ...action })) }),
  draw: context.draw,
  view: context.view === null ? null : { ...context.view },
  pendingVersion:
    context.pendingVersion === null ? null : { ...context.pendingVersion },
  ...(context.boards === undefined ? {} : { boards: cloneBoards(context.boards) }),
  ...(context.ownerSessionId === undefined ? {} : { ownerSessionId: context.ownerSessionId }),
  sessions: context.sessions.map((session) => ({
    id: session.id,
    displayName: session.displayName,
    ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
    ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
    alive: session.alive,
    machine: session.machine,
    terminal: session.terminal,
    mail: {
      revision: session.mail?.revision ?? 0,
      count: session.mail?.messages.length ?? 0,
    },
    card: { context: session.card.context, agent: session.card.agent },
    ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
    ...(session.lastActiveAt === undefined
      ? {}
      : { lastActiveAt: session.lastActiveAt }),
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
    /* The desk the person left, straight through: the projection copies the
       string and reads nothing inside it (DK-08). */
    ...(session.desk === undefined ? {} : { desk: session.desk }),
    /* The sessionFile never rides the wire — like the launch and the token,
       it is a path on the owning machine, a revive fact and not a board fact. */
    ...(session.run?.kind === "conversation"
      ? {
          conversation: {
            program: session.run.program,
            ...session.run.summary,
            ...(session.run.boards === undefined
              ? {}
              : { boards: cloneBoards(session.run.boards) }),
            ...(session.run.boardViewers === undefined
              ? {}
              : { boardViewers: cloneBoardViewers(session.run.boardViewers) }),
          },
        }
      : {}),
  })),
  frame: frameOf(context.conditions),
})

const canonicalJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (!isRecord(value)) return value
  const sorted: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(value).sort()) {
    sorted[key] = canonicalJsonValue(value[key])
  }
  return sorted
}

const serializedVisibleContext = (context: WireContext): string => {
  const { updatedRevision: _, ...visible } = context
  /* The first serialization applies JSON's real boundary semantics (including
     toJSON, undefined, and non-finite numbers). The canonical pass then makes
     object insertion order and prototypes irrelevant without interpreting
     any opaque draw or card value. */
  const json = JSON.stringify(visible)
  return JSON.stringify(canonicalJsonValue(JSON.parse(json)))
}

/** Context recency follows serialized public behavior, never private state,
 *  source stamps, object prototypes, or object-key insertion order. */
export const sameVisibleContext = (
  left: WireContext,
  right: WireContext,
): boolean =>
  serializedVisibleContext(left) === serializedVisibleContext(right)

/** Each context's request counts, in one pass over the document's list. */
export const requestCountsOf = (document: Pick<StateDocument, "requests">): Map<string, { waiting: number; asked: number }> => {
  const counts = new Map<string, { waiting: number; asked: number }>()
  const of = (contextId: string) => {
    let entry = counts.get(contextId)
    if (entry === undefined) counts.set(contextId, (entry = { waiting: 0, asked: 0 }))
    return entry
  }
  for (const request of document.requests) {
    if (request.outcome.state === "pending") of(request.to).waiting += 1
    if (request.from.kind === "context") of(request.from.contextId).asked += 1
  }
  return counts
}

/** A context's public projection as the snapshot carries it: its record,
 *  and its request counts when it has any. The writer stamps recency from
 *  this same projection, so a request arriving moves a local station the
 *  way it moves a remote one. */
export const projectContextWithRequests = (
  context: ContextRecord,
  counts: ReadonlyMap<string, { waiting: number; asked: number }>,
): WireContext => {
  const projected = projectContext(context)
  const requests = counts.get(context.id)
  return requests === undefined ? projected : { ...projected, requests }
}

/** The §7 document, exactly: facts and draws out, launches and tokens never. */
export const projectSnapshot = (document: StateDocument): WireSnapshot => {
  const counts = requestCountsOf(document)
  return {
    revision: document.revision,
    contexts: document.contexts.map((context) => projectContextWithRequests(context, counts)),
  ...(document.composer === undefined
    ? {}
    : { composer: cloneComposer(document.composer) }),
  }
}

export const cloneComposer = (composer: ComposerRecord): ComposerRecord => ({
  recents: composer.recents.map((model) => ({ ...model })),
})

// ---------------------------------------------------------------------------
// The decoder
//
// Hostile on every named key, exempting exactly the opaque values — the same
// posture the renderer takes on the wire (§7), applied to our own persisted
// file. A state document that fails here refuses loudly at boot; silently
// starting empty would throw away someone's sessions.
//
// The expect* helpers are deliberately duplicated with packages/renderer/src/boards/board-stream.ts
// rather than shared through wire-vocabulary.ts: the loops are trivial, and
// what differs is the point — a boot-stopping Error here, a caught-and-routed
// `Refusal` there. Vocabulary holds no behavior, and throwing is behavior.
// ---------------------------------------------------------------------------

/* The explicit annotation is what lets a `refuse(...)` branch end control
   flow for the checker — without it, every guard would need a cast behind it. */
const refuse: (detail: string) => never = (detail) => {
  throw new Error(`The state document is invalid: ${detail}.`)
}

const { expectKeys, expectExactKeys, expectString, expectBoolean, expectNonNegativeInteger: expectRevision } = decoderWith(refuse)

const decodeLaunch = (value: unknown, where: string): LaunchRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  const known = ["executable", "args", "cwd", "env"]
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) refuse(`${where} carries an unknown key "${key}"`)
  }
  const launch: LaunchRecord = {
    executable: expectString(record.executable, `${where}.executable`),
  }
  if (Object.hasOwn(record, "args")) {
    if (
      !Array.isArray(record.args) ||
      record.args.some((argument) => typeof argument !== "string")
    ) {
      refuse(`${where}.args must be an array of strings`)
    }
    launch.args = [...record.args]
  }
  if (Object.hasOwn(record, "cwd")) {
    launch.cwd = expectString(record.cwd, `${where}.cwd`)
  }
  if (Object.hasOwn(record, "env")) {
    if (!isRecord(record.env)) refuse(`${where}.env must be an object`)
    const env = emptyRecord<string>()
    for (const [name, entry] of Object.entries(record.env)) {
      env[name] = expectString(entry, `${where}.env.${name}`)
    }
    launch.env = env
  }
  return launch
}

const decodeCard = (
  value: unknown,
  where: string,
): { context: unknown; agent: unknown } => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["context", "agent"], where)
  const record = value
  return { context: record.context, agent: record.agent }
}

const decodeAuthor = (value: unknown, where: string): MessageAuthor => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  if (record.kind === "user") {
    expectExactKeys(record, ["kind"], where)
    return { kind: "user" }
  }
  if (record.kind === "agent") {
    expectExactKeys(record, ["kind", "sessionId"], where)
    return {
      kind: "agent",
      sessionId: expectString(record.sessionId, `${where}.sessionId`),
    }
  }
  if (record.kind === "context") {
    expectExactKeys(record, ["kind", "contextId"], where)
    return {
      kind: "context",
      contextId: expectString(record.contextId, `${where}.contextId`),
    }
  }
  refuse(`${where}.kind must be "user", "agent", or "context"`)
}

const decodeMessage = (value: unknown, where: string): SessionMessage => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["id", "revision", "from", "body", "createdAt"],
    ["to"],
    where,
  )
  const revision = expectRevision(record.revision, `${where}.revision`)
  if (revision === 0) refuse(`${where}.revision must be a positive integer`)
  if (Object.hasOwn(record, "to")) {
    if (!isRecord(record.to)) refuse(`${where}.to must be an object`)
    expectExactKeys(record.to, ["kind"], `${where}.to`)
    if (record.to.kind !== "user") refuse(`${where}.to.kind must be "user"`)
  }
  return {
    id: expectString(record.id, `${where}.id`),
    revision,
    from: decodeAuthor(record.from, `${where}.from`),
    body: expectString(record.body, `${where}.body`),
    createdAt: expectString(record.createdAt, `${where}.createdAt`),
    ...(Object.hasOwn(record, "to") ? { to: { kind: "user" as const } } : {}),
  }
}

const decodeMailbox = (value: unknown, where: string): MailboxRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectExactKeys(record, ["revision", "bytes", "messages"], where)
  if (!Array.isArray(record.messages)) {
    refuse(`${where}.messages must be an array`)
  }
  const messages = record.messages.map((message: unknown, index: number) =>
    decodeMessage(message, `${where}.messages[${index}]`),
  )
  const revision = expectRevision(record.revision, `${where}.revision`)
  for (let index = 1; index < messages.length; index += 1) {
    if (messages[index]!.revision <= messages[index - 1]!.revision) {
      refuse(`${where}.messages are not in ascending revision order`)
    }
  }
  const newest = messages[messages.length - 1]
  if (newest !== undefined && newest.revision > revision) {
    refuse(`${where}.revision is older than its newest message`)
  }
  return {
    revision,
    bytes: expectRevision(record.bytes, `${where}.bytes`),
    messages,
  }
}

const decodeLifecycleOwner = (
  value: unknown,
  where: string,
): SessionLifecycleOwner => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["contextId"], where)
  return { contextId: expectString(value.contextId, `${where}.contextId`) }
}

const decodeConversationSummary = (
  value: unknown,
  where: string,
): ConversationSummary => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    CONVERSATION_SUMMARY_REQUIRED_KEYS,
    CONVERSATION_SUMMARY_OPTIONAL_KEYS,
    where,
  )
  const status = expectString(record.status, `${where}.status`)
  if (!isConversationStatus(status)) {
    refuse(`${where}.status "${status}" is not a conversation status`)
  }
  const summary: ConversationSummary = {
    status,
    revision: expectRevision(record.revision, `${where}.revision`),
    epoch: expectRevision(record.epoch, `${where}.epoch`),
    pendingRequests: expectRevision(
      record.pendingRequests,
      `${where}.pendingRequests`,
    ),
  }
  if (Object.hasOwn(record, "model")) {
    summary.model = expectString(record.model, `${where}.model`)
  }
  if (Object.hasOwn(record, "thinkingLevel")) {
    summary.thinkingLevel = expectString(
      record.thinkingLevel,
      `${where}.thinkingLevel`,
    )
  }
  if (Object.hasOwn(record, "contextPercent")) {
    const percent = expectRevision(record.contextPercent, `${where}.contextPercent`)
    if (percent > 100) refuse(`${where}.contextPercent must be at most 100`)
    summary.contextPercent = percent
  }
  if (Object.hasOwn(record, "statusLine")) {
    const statusLine = expectString(record.statusLine, `${where}.statusLine`)
    if (statusLine.length > GLANCE_LINE_MAX) {
      refuse(`${where}.statusLine must be at most ${GLANCE_LINE_MAX} characters`)
    }
    summary.statusLine = statusLine
  }
  if (Object.hasOwn(record, "question")) {
    const question = expectString(record.question, `${where}.question`)
    if (question.length > GLANCE_LINE_MAX) {
      refuse(`${where}.question must be at most ${GLANCE_LINE_MAX} characters`)
    }
    summary.question = question
  }
  if (Object.hasOwn(record, "ask")) {
    summary.ask = decodeConversationAsk(record.ask, `${where}.ask`, refuse)
  }
  /* The writer sets both in one stroke, so a split is corruption: waiting
     is what having pending requests is called. */
  if ((summary.status === "waiting") !== (summary.pendingRequests > 0)) {
    refuse(`${where} says "${summary.status}" with ${summary.pendingRequests} pending requests`)
  }
  return summary
}

const decodeConversationConfigured = (
  value: unknown,
  where: string,
): ConversationConfigured => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["model", "thinkingLevel"], where)
  const configured: ConversationConfigured = {}
  if (value.model !== undefined) {
    if (!isRecord(value.model)) refuse(`${where}.model must be an object`)
    expectExactKeys(value.model, ["provider", "modelId"], `${where}.model`)
    configured.model = {
      provider: expectString(value.model.provider, `${where}.model.provider`),
      modelId: expectString(value.model.modelId, `${where}.model.modelId`),
    }
  }
  if (value.thinkingLevel !== undefined) {
    configured.thinkingLevel = expectString(
      value.thinkingLevel,
      `${where}.thinkingLevel`,
    )
  }
  return configured
}

const decodeRun = (value: unknown, where: string): RunRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  if (record.kind === "terminal") {
    expectExactKeys(record, ["kind"], where)
    return { kind: "terminal" }
  }
  if (record.kind === "conversation") {
    expectKeys(
      record,
      ["kind", "program", "sessionFile", "summary"],
      [
        "draft",
        "configured",
        "files",
        "boards",
        "archivedBoards",
        "boardViewers",
        "restedByDaemon",
      ],
      where,
    )
    if (
      Object.hasOwn(record, "restedByDaemon") &&
      record.restedByDaemon !== true
    ) {
      refuse(`${where}.restedByDaemon must be true when present`)
    }
    const draft = Object.hasOwn(record, "draft")
      ? expectString(record.draft, `${where}.draft`)
      : undefined
    let files: Record<string, string> | undefined
    if (record.files !== undefined) {
      if (!isRecord(record.files)) refuse(`${where}.files must be an object`)
      const source = record.files as Record<string, unknown>
      files = {}
      if (Object.keys(source).length > 16) refuse(`${where}.files has too many program sources`)
      for (const [name, value] of Object.entries(source)) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(name) || typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) {
          refuse(`${where}.files needs simple filenames and SHA-256 digests`)
        }
        files[name] = value as string
      }
    }
    if (
      draft !== undefined &&
      new TextEncoder().encode(draft).byteLength > CONVERSATION_DRAFT_MAX_BYTES
    ) {
      refuse(`${where}.draft must be at most ${CONVERSATION_DRAFT_MAX_BYTES} UTF-8 bytes`)
    }
    return {
      kind: "conversation",
      program: expectString(record.program, `${where}.program`),
      sessionFile: expectString(record.sessionFile, `${where}.sessionFile`),
      ...(files === undefined ? {} : { files }),
      summary: decodeConversationSummary(record.summary, `${where}.summary`),
      ...(draft === undefined ? {} : { draft }),
      ...(record.restedByDaemon === true ? { restedByDaemon: true as const } : {}),
      ...(record.configured === undefined
        ? {}
        : {
            configured: decodeConversationConfigured(
              record.configured,
              `${where}.configured`,
            ),
          }),
      ...(Object.hasOwn(record, "boards")
        ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse) }
        : {}),
      ...(Object.hasOwn(record, "archivedBoards")
        ? {
            archivedBoards: decodeBoards(
              record.archivedBoards,
              `${where}.archivedBoards`,
              refuse,
            ),
          }
        : {}),
      ...(Object.hasOwn(record, "boardViewers")
        ? {
            boardViewers: decodeBoardViewers(
              record.boardViewers,
              `${where}.boardViewers`,
              refuse,
            ),
          }
        : {}),
    }
  }
  refuse(`${where}.kind must be "terminal" or "conversation"`)
}

const decodeSession = (value: unknown, where: string): SessionRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  /* `mail`, `lifecycleOwner`, and `run` are optional in the record itself:
     a terminal session has no run, a fresh one no mail. The clocks are
     optional in the type too, but a persisted record without them is a
     version-0 file, and the ladder stamps it before it reaches here. */
  expectKeys(
    record,
    [
      "id",
      "displayName",
      "alive",
      "machine",
      "terminal",
      "terminalSessionId",
      "token",
      "launch",
      "card",
    ],
    [
      "mail",
      "lifecycleOwner",
      "run",
      "createdAt",
      "lastActiveAt",
      "parentId",
      "desk",
      "subtitle",
      "refs",
    ],
    where,
  )
  return {
    id: expectString(record.id, `${where}.id`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    ...(record.subtitle === undefined ? {} : { subtitle: expectString(record.subtitle, `${where}.subtitle`) }),
    ...(record.refs === undefined ? {} : { refs: decodeSessionRefs(record.refs, `${where}.refs`, refuse) }),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    terminalSessionId:
      record.terminalSessionId === null
        ? null
        : expectString(record.terminalSessionId, `${where}.terminalSessionId`),
    token: expectString(record.token, `${where}.token`),
    launch: decodeLaunch(record.launch, `${where}.launch`),
    card: decodeCard(record.card, `${where}.card`),
    ...(Object.hasOwn(record, "mail")
      ? { mail: decodeMailbox(record.mail, `${where}.mail`) }
      : {}),
    ...(Object.hasOwn(record, "lifecycleOwner")
      ? {
          lifecycleOwner: decodeLifecycleOwner(
            record.lifecycleOwner,
            `${where}.lifecycleOwner`,
          ),
        }
      : {}),
    ...(Object.hasOwn(record, "run")
      ? { run: decodeRun(record.run, `${where}.run`) }
      : {}),
    ...(Object.hasOwn(record, "createdAt")
      ? { createdAt: expectStamp(record.createdAt, `${where}.createdAt`) }
      : {}),
    ...(Object.hasOwn(record, "lastActiveAt")
      ? { lastActiveAt: expectStamp(record.lastActiveAt, `${where}.lastActiveAt`) }
      : {}),
    ...(Object.hasOwn(record, "parentId")
      ? { parentId: expectString(record.parentId, `${where}.parentId`) }
      : {}),
    /* A string and a length — the only two things the daemon ever asks of
       a remembered desk. Its contents are the desk's business. */
    ...(Object.hasOwn(record, "desk")
      ? { desk: expectDesk(record.desk, `${where}.desk`) }
      : {}),
  }
}

/** The one check a remembered desk gets: it is a string, and it is not
 *  bigger than a desk. Never parsed — refusing on shape would be reading
 *  it, which is exactly what this field must not do. */
export const expectDesk = (value: unknown, where: string): string => {
  const desk = expectString(value, where)
  if (desk.length > SESSION_DESK_MAX_BYTES) {
    refuse(
      `${where} is ${desk.length} characters; a remembered desk keeps at most ${SESSION_DESK_MAX_BYTES}`,
    )
  }
  return desk
}

const expectStamp = (value: unknown, where: string): string => {
  const stamp = expectString(value, where)
  if (!isIsoStamp(stamp)) refuse(`${where} must be a date`)
  return stamp
}

/** A context's icon is drawn by name: a name the kit has no glyph for would
 *  print as nothing at all, so the decoder refuses it (ledger 177). */
const expectIconName = (value: unknown, where: string): string => {
  const name = expectString(value, where)
  if (!isIconName(name)) {
    refuse(`${where} must be one of the kit's icon names — got ${JSON.stringify(name)}`)
  }
  return name
}

export const decodeContextActions = (
  value: unknown,
  where: string,
): ContextActionFacts[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  /* The primary is the one action the head wears (ledger 177): a second one
     has nowhere to stand, so the decoder refuses rather than pick. */
  let primary: string | undefined
  return value.map((entry: unknown, index: number): ContextActionFacts => {
    const at = `${where}[${index}]`
    if (!isRecord(entry)) refuse(`${at} must be an object`)
    expectKeys(entry, ["name", "title", "takesInput"], ["primary"], at)
    if (typeof entry.takesInput !== "boolean") refuse(`${at}.takesInput must be a boolean`)
    if (Object.hasOwn(entry, "primary") && entry.primary !== true) {
      refuse(`${at}.primary must be true when present`)
    }
    const name = expectString(entry.name, `${at}.name`)
    if (entry.primary === true) {
      if (primary !== undefined) {
        refuse(
          `${where} takes one primary action; "${primary}" and "${name}" are both primary`,
        )
      }
      primary = name
    }
    return {
      name,
      title: expectString(entry.title, `${at}.title`),
      takesInput: entry.takesInput,
      ...(entry.primary === true ? { primary: true as const } : {}),
    }
  })
}

export const decodeComposer = (value: unknown, where: string): ComposerRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["recents"], [], where)
  if (!Array.isArray(value.recents)) refuse(`${where}.recents must be an array`)
  if (value.recents.length > COMPOSER_RECENTS_MAX) {
    refuse(`${where} keeps at most ${COMPOSER_RECENTS_MAX} recents`)
  }
  return {
    recents: value.recents.map((entry: unknown, index: number) => {
      const at = `${where}.recents[${index}]`
      if (!isRecord(entry)) refuse(`${at} must be an object`)
      expectKeys(entry, ["provider", "modelId"], [], at)
      return {
        provider: expectString(entry.provider, `${at}.provider`),
        modelId: expectString(entry.modelId, `${at}.modelId`),
      }
    }),
  }
}

const decodeCondition = (value: unknown, where: string): FrameCondition => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["kind", "detail"], where)
  const record = value
  const kind = expectString(record.kind, `${where}.kind`)
  if (!isFrameKind(kind)) refuse(`${where}.kind "${kind}" is not a frame kind`)
  return {
    kind,
    detail: expectString(record.detail, `${where}.detail`),
  }
}

const decodeView = (
  value: unknown,
  where: string,
): { href: string; fingerprint: string } | null => {
  if (value === null) return null
  if (!isRecord(value)) refuse(`${where} must be null or an object`)
  expectExactKeys(value, ["href", "fingerprint"], where)
  const record = value
  return {
    href: expectString(record.href, `${where}.href`),
    fingerprint: expectString(record.fingerprint, `${where}.fingerprint`),
  }
}

const decodePendingVersion = (
  value: unknown,
  where: string,
): { fingerprint: string } | null => {
  if (value === null) return null
  if (!isRecord(value)) refuse(`${where} must be null or an object`)
  expectExactKeys(value, ["fingerprint"], where)
  return {
    fingerprint: expectString(value.fingerprint, `${where}.fingerprint`),
  }
}

/** The user's defaults on a context: only the keys the record knows, each
 *  in its exact shape — a stray key here is a document nobody wrote. */
export const decodeContextDefaults = (
  value: unknown,
  where: string,
): ContextDefaults => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["model"], where)
  const defaults: ContextDefaults = {}
  if (Object.hasOwn(value, "model")) {
    if (!isRecord(value.model)) refuse(`${where}.model must be an object`)
    expectKeys(value.model, ["provider", "modelId"], [], `${where}.model`)
    defaults.model = {
      provider: expectString(value.model.provider, `${where}.model.provider`),
      modelId: expectString(value.model.modelId, `${where}.model.modelId`),
    }
  }
  return defaults
}

const decodeContext = (value: unknown, where: string): ContextRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    [
      "id",
      "title",
      "draw",
      "view",
      "pendingVersion",
      "conditions",
      "sessions",
    ],
    ["updatedRevision", "defaults", "boards", "icon", "actions", "ownerSessionId"],
    where,
  )
  if (!Array.isArray(record.conditions)) {
    refuse(`${where}.conditions must be an array`)
  }
  if (!Array.isArray(record.sessions)) {
    refuse(`${where}.sessions must be an array`)
  }
  return {
    id: expectString(record.id, `${where}.id`),
    title: expectString(record.title, `${where}.title`),
    updatedRevision: expectRevision(record.updatedRevision, `${where}.updatedRevision`),
    ...(Object.hasOwn(record, "defaults")
      ? { defaults: decodeContextDefaults(record.defaults, `${where}.defaults`) }
      : {}),
    ...(Object.hasOwn(record, "boards")
      ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse) }
      : {}),
    ...(Object.hasOwn(record, "icon")
      ? { icon: expectIconName(record.icon, `${where}.icon`) }
      : {}),
    ...(Object.hasOwn(record, "actions")
      ? { actions: decodeContextActions(record.actions, `${where}.actions`) }
      : {}),
    ...(Object.hasOwn(record, "ownerSessionId")
      ? { ownerSessionId: expectString(record.ownerSessionId, `${where}.ownerSessionId`) }
      : {}),
    draw: record.draw,
    view: decodeView(record.view, `${where}.view`),
    pendingVersion: decodePendingVersion(
      record.pendingVersion,
      `${where}.pendingVersion`,
    ),
    conditions: record.conditions.map((condition: unknown, index: number) =>
      decodeCondition(condition, `${where}.conditions[${index}]`),
    ),
    sessions: record.sessions.map((session: unknown, index: number) =>
      decodeSession(session, `${where}.sessions[${index}]`),
    ),
  }
}

/* A refusal is one line; a line break is a record nobody wrote. */
const LINE_BREAK = /[\r\n\u0085\u2028\u2029]/

const decodeRequestOutcome = (value: unknown, where: string): ContextRequestOutcome => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.state === "pending") {
    expectExactKeys(value, ["state"], where)
    return { state: "pending" }
  }
  /* `by` names who answered; only Tend's own receiver-gone refusal has none. */
  const by = Object.hasOwn(value, "by") ? { by: decodeAuthor(value.by, `${where}.by`) } : {}
  if (value.state === "settled") {
    expectExactKeys(value, Object.hasOwn(value, "by") ? ["state", "result", "at", "by"] : ["state", "result", "at"], where)
    return { state: "settled", result: value.result, at: expectStamp(value.at, `${where}.at`), ...by }
  }
  if (value.state === "refused") {
    expectExactKeys(value, Object.hasOwn(value, "by") ? ["state", "refusal", "at", "by"] : ["state", "refusal", "at"], where)
    const refusal = expectString(value.refusal, `${where}.refusal`)
    if (refusal.length === 0 || LINE_BREAK.test(refusal)) refuse(`${where}.refusal must be one line`)
    return { state: "refused", refusal, at: expectStamp(value.at, `${where}.at`), ...by }
  }
  refuse(`${where}.state must be "pending", "settled", or "refused"`)
}

const decodeRequest = (value: unknown, where: string, documentRevision: number): RequestRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["id", "from", "to", "kind", "input", "openedAt", "openedRevision", "outcome"], where)
  const id = expectString(value.id, `${where}.id`)
  if (!REQUEST_ID_PATTERN.test(id)) refuse(`${where}.id is not a request id`)
  const kind = expectString(value.kind, `${where}.kind`)
  if (!REQUEST_KIND_PATTERN.test(kind)) refuse(`${where}.kind is not a request kind`)
  const openedRevision = expectRevision(value.openedRevision, `${where}.openedRevision`)
  if (openedRevision === 0) refuse(`${where}.openedRevision must be a positive integer`)
  if (openedRevision > documentRevision) refuse(`${where}.openedRevision is newer than the document`)
  return {
    id,
    from: decodeAuthor(value.from, `${where}.from`),
    to: expectString(value.to, `${where}.to`),
    kind,
    input: value.input,
    openedAt: expectStamp(value.openedAt, `${where}.openedAt`),
    openedRevision,
    outcome: decodeRequestOutcome(value.outcome, `${where}.outcome`),
  }
}

const decodeRequests = (value: unknown, documentRevision: number): RequestRecord[] => {
  if (!Array.isArray(value)) refuse("requests must be an array")
  const requests = value.map((entry: unknown, index: number) =>
    decodeRequest(entry, `requests[${index}]`, documentRevision),
  )
  const seen = new Set<string>()
  for (const [index, request] of requests.entries()) {
    if (seen.has(request.id)) refuse(`the request "${request.id}" is recorded twice`)
    seen.add(request.id)
    if (index > 0 && request.openedRevision <= requests[index - 1]!.openedRevision) {
      refuse("requests are not in ascending openedRevision order")
    }
  }
  return requests
}

const decodeInvocation = (
  value: unknown,
  where: string,
): StoredInvocationAnswer => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  if (record.outcome === "result") {
    expectExactKeys(record, ["outcome", "result"], where)
    return { outcome: "result", result: record.result }
  }
  if (record.outcome === "error") {
    expectKeys(record, ["outcome", "message"], ["code"], where)
    return {
      outcome: "error",
      message: expectString(record.message, `${where}.message`),
      ...(Object.hasOwn(record, "code") ? { code: expectString(record.code, `${where}.code`) } : {}),
    }
  }
  refuse(`${where}.outcome must be "result" or "error"`)
}

export const decodeStateDocument = (value: unknown): StateDocument => {
  if (!isRecord(value)) {
    refuse("the state document must be an object")
  }
  const record = value
  /* A document written while the Inbox feed existed carries `inbox`; the
     ladder's 2 → 3 rung drops it before this decoder, which refuses it. */
  expectKeys(
    record,
    ["revision", "contexts", "archived", "invocations", "retainedInvocations", "requests"],
    ["composer"],
    "the state document",
  )
  if (
    typeof record.revision !== "number" ||
    !Number.isInteger(record.revision) ||
    record.revision < 0
  ) {
    refuse("revision must be a non-negative integer")
  }
  if (!Array.isArray(record.contexts)) refuse("contexts must be an array")
  if (!Array.isArray(record.archived)) refuse("archived must be an array")
  if (!isRecord(record.invocations)) {
    refuse("invocations must be an object")
  }
  const invocations = emptyRecord<StoredInvocationAnswer>()
  for (const [id, answer] of Object.entries(record.invocations)) {
    invocations[id] = decodeInvocation(answer, `invocations["${id}"]`)
  }
  if (
    !Array.isArray(record.retainedInvocations) ||
    record.retainedInvocations.some((id) => typeof id !== "string")
  ) {
    refuse("retainedInvocations must be an array of strings")
  }
  const retainedInvocations = [...record.retainedInvocations] as string[]
  const retained = new Set<string>()
  for (const id of retainedInvocations) {
    if (retained.has(id)) {
      refuse(`retainedInvocations repeats "${id}"`)
    }
    if (!Object.hasOwn(invocations, id)) {
      refuse(`retainedInvocations names missing answer "${id}"`)
    }
    retained.add(id)
  }
  const contexts = record.contexts.map((context: unknown, index: number) =>
    decodeContext(context, `contexts[${index}]`),
  )
  const archived = record.archived.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) refuse(`archived[${index}] must be an object`)
    expectExactKeys(entry, ["contextId", "session"], `archived[${index}]`)
    return {
      contextId: expectString(entry.contextId, `archived[${index}].contextId`),
      session: decodeSession(entry.session, `archived[${index}].session`),
    }
  })
  /* A session id names one record, board or archive (ledger 300): a
     duplicate would let one delete take the other's transcript, since the
     post-commit cleanup keys by id. */
  const seenSessionIds = new Set<string>()
  for (const session of [
    ...contexts.flatMap((context) => context.sessions),
    ...archived.map((entry) => entry.session),
  ]) {
    if (seenSessionIds.has(session.id)) {
      refuse(`the session "${session.id}" is recorded twice`)
    }
    seenSessionIds.add(session.id)
  }
  return {
    revision: record.revision,
    contexts,
    archived,
    invocations,
    retainedInvocations,
    requests: decodeRequests(record.requests, record.revision),
    ...(Object.hasOwn(record, "composer")
      ? { composer: decodeComposer(record.composer, "composer") }
      : {}),
  }
}
