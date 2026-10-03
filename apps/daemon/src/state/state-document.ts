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

import { normalize } from "node:path"
import {
  STATION_AGENT_FACE_KEYS,
  CONVERSATION_DRAFT_MAX_BYTES,
  CONVERSATION_SENT_MAX,
  CONVERSATION_SUMMARY_OPTIONAL_KEYS,
  CONVERSATION_SUMMARY_REQUIRED_KEYS,
  FRAME_KINDS,
  GLANCE_LINE_MAX,
  isConversationStatus,
  isSummaryStatusConsistent,
  isFrameKind,
  isIconName,
  isIsoStamp,
  isProgramIcon,
  isProgramLabel,
  isRecord,
  PROGRAM_LABEL_MAX,
  type ConversationAsk,
  type ConversationInterruption,
  type ConversationStatus,
  type FrameKind,
  type WireRequestCounts,
  type WireSessionRef,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeAgentChoice, decodeAgentModel, decodeAgentOverride, decodeAgentFallback, decodeDeclaredAgent, decodeConversationAsk, decodeProgramFace, decodeSessionRefs, decoderWith } from "../../../../packages/protocol/src/decode"
import { MAIL_MAX_TAGS, MESSAGE_DELIVERIES, MESSAGE_TAG, REQUEST_ID_PATTERN, REQUEST_KIND_PATTERN, type MessageMeta, type StationRequestOutcome, type MessageAuthor, type SessionMessage, type AgentChoice, type AgentModel, type AgentOverride, type AgentFallback, type AgentProgram, type ConversationItem } from "../../../../packages/tend/src/index"
import { SHIPPED_AGENT_CATALOG } from "../../../../packages/tend/src/agents"
import { combinedSkillNames, validStoredSkills, type StoredSkills } from "../../../../packages/tend/src/skills"
import { emptyRecord } from "./state-records"
export { emptyRecord } from "./state-records"
import {
  cloneBoards,
  BOARDS_MAX_PER_STATION,
  BOARDS_MAX_PER_SESSION,
  decodeBoards,
  decodeClosedBoards,
  type BoardsRecord,
  type ClosedBoardsRecord,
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

/** A conversation's launch as a program id plus the author's explicit
 *  session overrides. The program's own executable, argv and derived
 *  environment are not durable: they are regenerated from the one captured
 *  environment snapshot at every spawn and revive, so a secret a program
 *  derives from inherited provider config never lands in the document. Only
 *  the author's `cwd` and authored `env` are kept. */
export type ConfiguredAgentLaunchRecord = {
  kind: "configured-agent"
  cwd?: string
  env?: Record<string, string>
  /** The conversation's pinned skill digests; older records carry names. */
  skills?: StoredSkills
}

/** What a session's `launch` may be: a raw, verbatim launch (terminals and
 *  every conversation record written before this shape), or the configured
 *  agent launch a new conversation records. */
export type SessionLaunch = LaunchRecord | ConfiguredAgentLaunchRecord

export const isConfiguredAgentLaunch = (
  launch: SessionLaunch,
): launch is ConfiguredAgentLaunchRecord => "kind" in launch && launch.kind === "configured-agent"

export type FrameCondition = { kind: FrameKind; detail: string }

/**
 * A session's mailbox (§5): durable, ordered, author-stamped speech. The
 * document keeps the bodies; the wire carries only the summary. `bytes` is
 * the retained UTF-8 weight the bound is judged on, kept beside the messages
 * so a send never has to re-measure the whole mailbox.
 */
/** One prompt admitted under a caller's request id: the key scopes the id
 *  to its caller, the digest is the prompt's own bytes. */
export type PromptRequestRecord = { key: string; digest: string }

/** The newest request ids a session remembers; an older one's retry is a new prompt. */
export const PROMPT_REQUESTS_KEPT = 64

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
/** What the lane wears across revives (SDK-03 §1.5 `worn`): the model and
 *  the effort in the record's first shape (design §9.27), and every other
 *  setting the program declared `worn` — its `permissionMode`, say — by id,
 *  as the value its `configure` was accepted with. Replayed in this order
 *  to every child spawned for the conversation. */
export type ConversationConfigured = {
  model?: AgentModel
  thinkingLevel?: string
  settings?: Readonly<Record<string, string>>
  account?: string
}

/** The most rows one transcript read admits — a resting read, a live
 *  reconcile, and the history a switch or a fork carries alike. */
export const TRANSCRIPT_MAX_ROWS = 50_000
/** The most bytes one transcript source may hold: a program's own file at
 *  rest, and the file a handoff's carried rows are kept in. */
export const TRANSCRIPT_MAX_BYTES = 64 * 1024 * 1024

export type ConversationHandoffLifecycle = "pending" | "sending" | "sent"

export type ConversationPrefixRow = {
  readonly item: ConversationItem
  readonly cursor?: string
}

/** Where a handoff's carried rows live: a Tend-owned file directly inside
 *  the conversation's state directory, pinned by its digest, its row count
 *  and its size. The rows never ride the state document itself, so a long
 *  history costs the document nothing and every write stays small. */
export type ConversationPrefixFileRecord = {
  readonly file: string
  readonly sha256: string
  readonly rows: number
  readonly bytes: number
}

export type ConversationHandoffRecord = {
  readonly lifecycle: ConversationHandoffLifecycle
  readonly from: string
  readonly nonce: string
  readonly prefix: ConversationPrefixFileRecord
}

/** A plain filename: no separator, no dot segment, no leading dot. */
export const PLAIN_FILENAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/

const CONVERSATION_HANDOFF_NONCE = /^[a-f0-9]{16,64}$/

export type TerminalRunRecord = { kind: "terminal" }

/** The most declared read roots one conversation may carry. */
export const TRANSCRIPT_ROOTS_MAX = 8
/** The bound on one declared root's or anchor's path, and on one stored
 *  relative descendant, in UTF-8 bytes. */
export const TRANSCRIPT_ROOT_MAX_BYTES = 4096
/** The bound on a device or inode decimal string, from a bigint stat. */
export const TRANSCRIPT_IDENTITY_MAX_DIGITS = 20

/** One captured read root, in the closed tagged union the grant persists.
 *  `owned` is a descendant of the daemon's own state directory, remembered
 *  as a relative path and rebuilt against the current stateDir. `external`
 *  pins the canonical anchor's device and inode and keeps the validated
 *  descendant beside them; later reads never resolve the declared alias. */
export type TranscriptRootDescriptor =
  | { readonly kind: "owned"; readonly relative: string }
  | {
      readonly kind: "external"
      readonly anchor: string
      readonly device: string
      readonly inode: string
      readonly relative: string
    }

/** What one successful trusted spawn or revive captured: the roots the
 *  program declared, bound to the incarnation epoch they were captured at.
 *  Absent means the existing stateDir-only behavior; external permission is
 *  never inferred. */
export type TranscriptAccessRecord = {
  readonly epoch: number
  readonly roots: readonly TranscriptRootDescriptor[]
}

/** Where a usage-limit fallback moved a conversation from, and when that
 *  choice's limit resets (docs/adr/2026-09-30-agent-policy.md): the
 *  conversation goes back to it at its first idle moment after the reset.
 *  Only the fallback writes it; it clears once the conversation runs on that
 *  choice's program and account again, whoever put it there. */
export type ConversationFallbackFrom = {
  choice: AgentChoice
  window: string
  resetsAt: string
}

export type ConversationRunRecord = {
  kind: "conversation"
  /** The AgentProgram's self-declared id at spawn, e.g. "pi" — its catalog
   *  id, which a renderer finds a shipped program's mark by. */
  program: string
  /** The name the program wore when it took this conversation — at spawn,
   *  at a switch, refreshed at a revive that had it at hand. The glance
   *  carries it beside the id, so a renderer can name the mark it shows
   *  before any menu is read. Absent on a record written before the name
   *  was kept: the glance then names a shipped program by its own label,
   *  and any other by its id. */
  programLabel?: string
  /** An authored program's own mark (`AgentProgram.icon`), kept beside its
   *  name the same way. Absent = the program supplied none. */
  programIcon?: string
  /** The private directory the daemon owns for this conversation's
   *  durable state (SDK-03): `<conversations>/<id>/`, made at spawn. The
   *  program keeps its transcript inside it; a resting read asks the
   *  program's transport where. Exactly one of `stateDir` and
   *  `sessionFile` is present. */
  stateDir?: string
  /** A record written before conversations owned a directory: the pi
   *  session JSONL the daemon chose, read from at rest and moved into a
   *  `stateDir` at the first revive that has the program at hand. */
  sessionFile?: string
  /** The program's own resume cursor, as it last emitted it (SDK-03
   *  `resume`): persisted whole, never read, handed back at launch.
   *  Bounded at `CONVERSATION_RESUME_MAX_BYTES` when encoded. */
  resume?: unknown
  /** Private immutable program source manifest: basename to SHA-256. */
  files?: Readonly<Record<string, string>>
  /** The program's pinned skill digests; older records carry names. */
  skills?: StoredSkills
  summary: ConversationSummary
  /** The user's unsent composer words. Private record state: it rides
   *  the conversation stream, never the board snapshot. Absent = empty. */
  draft?: string
  /** The person's sent words, oldest first, for the composer's ↑ / ↓.
   *  Private record state like the draft. Absent = none. */
  sent?: readonly string[]
  configured?: ConversationConfigured
  /** The choice a usage-limit fallback moved this conversation off, kept
   *  across later moves — the ladder's or the person's — until it runs on
   *  that choice's program and account again. Absent = no move to undo. */
  fallbackFrom?: ConversationFallbackFrom
  /** The Tend-owned places earlier programs of this conversation kept
   *  their state, retired by a program switch: each a directory (or an
   *  older record's session file) directly inside the conversation store.
   *  Removed with the conversation — at kill and at an archived delete —
   *  never while it stands, and never the current `stateDir`. Oldest first,
   *  at most `CONVERSATION_RETIRED_MAX`; a switch past it removes the
   *  oldest. Absent = never switched. */
  retired?: readonly string[]
  /** The portable context a program switch carried forward: its source program,
   *  the canonical source history prefix, and the one prompt's delivery
   *  lifecycle. Absent means no switch has happened. */
  handoff?: ConversationHandoffRecord
  /** The read roots a trusted spawn or revive captured for this incarnation,
   *  bound to its epoch. Absent = the state directory alone. */
  transcriptAccess?: TranscriptAccessRecord
  /** The conversation's whiteboards, by id — geometry both hands draw
   *  (`board.patch`), never read by Tend. Only a conversation carries
   *  them, so the key lives in this arm: a terminal session with a board
   *  is unrepresentable, not policed. Absent = none, and every document
   *  written before boards existed restores unchanged. */
  boards?: BoardsRecord
  /** Boards closed by the user, each with when it closed: off the live
   *  canvas but retained whole for the Archive drawer to restore. Kept out
   *  of snapshots because the drawing can be large; `boards.archived`
   *  reads only its summary. Absent = none. */
  archivedBoards?: ClosedBoardsRecord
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
  /** The previous incarnation had an active turn when its hosting daemon
   *  stopped, or still read active when a crashed daemon was reconciled.
   *  This is a durable observation, not permission to replay a prompt or a
   *  tool call: providers must prove safe continuation separately. */
  interruptedTurn?: ConversationInterruption
}

export type RunRecord = TerminalRunRecord | ConversationRunRecord

/** A configured agent conversation's run: the same arm, holding the state
 *  directory the daemon made for it at spawn. `ConfiguredAgentLaunchRecord`
 *  below cannot stand without this: the invalid "configured launch on a
 *  terminal" has no type. */
export type ConfiguredConversationRun = ConversationRunRecord & {
  stateDir: string
}

/** The facts every session carries, whatever it runs: the wire facts, the
 *  adapter's names for it, and the credential token — what a revive or a
 *  replacement daemon needs and the wire must never see. */
type SessionRecordCommon = {
  id: string
  displayName: string
  subtitle?: string
  /** What the session is on — set at spawn, replaced whole on rename. */
  refs?: WireSessionRef[]
  alive: boolean
  /** The owning station's Machine.id at spawn — the session's fact for life. */
  machine: string
  /** The adapter's self-declared Terminal.id at spawn — same deal. */
  terminal: string
  /** What the terminal adapter calls this session; null until it says. */
  terminalSessionId: string | null
  /** The session-scoped credential, minted at spawn and re-minted at revive. */
  token: string
  card: { station: unknown; agent: unknown }
  /** Absent is an empty mailbox: a session that has never been spoken to
   *  carries nothing, and every document written before mail existed
   *  restores unchanged. */
  mail?: MailboxRecord
  /** Conversation input and session-directed mail admitted here. Absent in older records = zero. */
  inputRevision?: number
  /** Prompts admitted under a request id, oldest first. Absent = none. */
  promptRequests?: PromptRequestRecord[]
  /** The station recorded at spawn when it declared a `sessionLifecycle`
   *  section (§6) — the durable dispatch address archive, kill and restore
   *  reach. Absent means no owner: those verbs behave as they always did.
   *  It never changes on move and rides the archived record. */
  lifecycleOwner?: SessionLifecycleOwner
  /** When the session was spawned (ISO). Stamped at spawn; a persisted
   *  record written before the clock existed was stamped with its first
   *  sighting once, on the migration ladder (ledger 18 a, version 0 → 1). */
  createdAt?: string
  /** The last coarse move of its conversation — a turn started or settled,
   *  a revive, a spawn. Absent = never moved since the clock existed. */
  lastActiveAt?: string
  /** The session that delegated this one (a background worker's parent), by
   *  id, in the same station — the tether every view shows (h1). Absent =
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
  /** Kept out of every list the person reads — sidebar, palette, counts —
   *  while it stays openable by key and visible to its owning station.
   *  Absent = listed; `sessions.show` clears it. */
  unlisted?: true
}

/** A raw, verbatim launch — a terminal's, or a conversation's written before
 *  the configured shape. What it runs is optional: none is a terminal, and a
 *  conversation here may still carry an older record's `sessionFile`. */
export type RawLaunchSessionRecord = SessionRecordCommon & {
  launch: LaunchRecord
  run?: RunRecord
}

/** A configured agent launch: the program id lives in `run.program`, and the
 *  state directory it owns is required — the shape cannot be a terminal and
 *  cannot be a conversation without its private home. */
export type ConfiguredLaunchSessionRecord = SessionRecordCommon & {
  launch: ConfiguredAgentLaunchRecord
  run: ConfiguredConversationRun
}

/**
 * A session as the document knows it. The union is the point: a configured
 * agent launch and a terminal run cannot be constructed together, and a
 * configured launch cannot omit its conversation run or state directory —
 * the decoder checks the same law the type already holds.
 */
export type SessionRecord =
  | RawLaunchSessionRecord
  | ConfiguredLaunchSessionRecord

/** Which arm a record wears, narrowed once so a caller can write the arm it
 *  actually holds instead of the union. */
export const isConfiguredAgentSession = (
  session: SessionRecord,
): session is ConfiguredLaunchSessionRecord =>
  isConfiguredAgentLaunch(session.launch)

/** Put a run back on a record, preserving its arm and the arm's identity. A
 *  configured record keeps the program id and the required state directory it
 *  was spawned with, whatever run the caller built; a raw record keeps its
 *  verbatim launch. A provider change is not this helper's to make. */
export const withConversationRun = (
  session: SessionRecord,
  run: ConversationRunRecord,
): SessionRecord => {
  if (isConfiguredAgentSession(session)) {
    return {
      ...session,
      run: {
        ...run,
        program: session.run.program,
        stateDir: session.run.stateDir,
      },
    }
  }
  return { ...session, run }
}

/** Apply a change to a conversation's run, preserving the record's arm and
 *  identity. The callback sees a top-level copy of the run, never the
 *  record's own object, so mutating what it was handed cannot reach the
 *  record; the identity fields are restored from the record afterwards. */
export const mapConversationRun = (
  session: SessionRecord,
  change: (run: Readonly<ConversationRunRecord>) => ConversationRunRecord,
): SessionRecord => {
  if (session.run?.kind !== "conversation") return session
  return withConversationRun(session, change({ ...session.run }))
}

/** The cap on a session's remembered desk. A desk's arrangement is a
 *  handful of region keys, shares and one path — kilobytes, not megabytes —
 *  and the blob rides every board snapshot, so the size is bounded here
 *  rather than trusted. Refusing is honest: a desk that cannot be written
 *  down says so instead of quietly growing the wire. */
export const SESSION_DESK_MAX_BYTES = 4096

/** Narrow by design: the address of the code owning a session's external
 *  resources, and nothing else. */
export type SessionLifecycleOwner = { stationId: string }

/** What a station's new sessions wear unless told otherwise — the user's
 *  setting on the station, not the code's: it survives reloads and travels
 *  the wire so every renderer shows the same default. Absent means the
 *  agent profile decides, as it always did. */
export type WireStationDefaults = {
  model?: AgentModel
}

/** The user's agent override for the station, the one stored default:
 *  the wire's model is its projection for the declared agent (the ★). */
export type StationDefaults = {
  agent?: AgentOverride
}

/** The daemon's agent policy: the Tend-wide default choice, the fallback —
 *  the ladder walked when a choice is spent and the rules it is walked by —
 *  and the handoff strategy a switch runs, by its id. */
export type AgentPolicyRecord = {
  default?: AgentChoice
  fallback?: AgentFallback
  handoff?: string
}

/** One declared action as the board lists it (ledger 177): its route name,
 *  the verb people see (the action's `title`), and whether it is the
 *  station's + — the one an intake answers. Only titled actions ride. */
export type StationActionFacts = {
  name: string
  title: string
  primary?: true
  /** Whether the action's input schema names required fields — a verb
   *  ⌘K can run bare, or one that needs a form. */
  takesInput: boolean
}

export type StationRecord = {
  id: string
  title: string
  /** The owning writer revision of the last user-visible station change. */
  updatedRevision: number
  defaults?: StationDefaults
  /** The icon the definition declares (`icon: "users"`), a name from the
   *  kit's vocabulary; absent = the renderer's fallback. */
  icon?: string
  /** The definition's titled actions, for ⌘K and the +. */
  actions?: StationActionFacts[]
  /** The declared agent program's catalog id (AG-03): what a new
   *  conversation starts on unless its start names another. Absent when
   *  the definition declares no agent. */
  agent?: string
  /** That program's face beside its id, as `programFaceOf` keeps a
   *  conversation's: its name one glance line, and an authored mark. */
  agentLabel?: string
  agentIcon?: string
  /** The station's region draw — opaque. */
  draw: unknown
  view: { href: string; fingerprint: string } | null
  /** A passing whole code/view version waiting for explicit reload. */
  pendingVersion: { fingerprint: string } | null
  /** The hosting conditions currently active; the frame derives from these. */
  conditions: FrameCondition[]
  sessions: SessionRecord[]
  /** The station's own whiteboards, by an id the station chooses (prs keys
   *  one per PR) — drawings that outlive any one conversation. The same
   *  record as a conversation's; no history: a dropped station board is
   *  gone. Absent = none, so older documents restore unchanged. */
  boards?: BoardsRecord
  /** The session this station was activated for and dies with (a
   *  session-owned station). Absent = an ordinary declared station. */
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
  stationId: string
  session: SessionRecord
}

/** A durable request from one sender to one station on this daemon (§5):
 *  the SDK's `StationRequest` plus the revision of the commit that opened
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
  outcome: StationRequestOutcome
}

export type StateDocument = {
  revision: number
  stations: StationRecord[]
  /** The archive (amendment 01): restorable records, never on the board. */
  archived: ArchivedSessionRecord[]
  /** Stored action answers by invocation id — retries are safe everywhere (§6). */
  invocations: Record<string, StoredInvocationAnswer>
  /** Answers held past the ordinary replay window until their owner acks. */
  retainedInvocations: string[]
  /** Requests between stations on this daemon, in commit order
   *  (`stations/station-requests.ts` is their one owner). */
  requests: RequestRecord[]
  /** The one user's composer state (ledger 59): the models chosen last,
   *  newest first, at most five — read by every renderer's model menu. */
  composer?: ComposerRecord
  agents?: AgentPolicyRecord
}

export type ComposerRecord = {
  recents: AgentModel[]
}

export const COMPOSER_RECENTS_MAX = 5

export const emptyStateDocument = (): StateDocument => ({
  revision: 0,
  stations: [],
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
  /** A stopped turn still needs a person's or provider's safe next step. */
  interruptedTurn?: ConversationInterruption
  /** The program's name, for the mark's tooltip and accessible name — on
   *  every conversation this daemon glances at (`programLabelOf`). */
  programLabel?: string
  /** An authored program's own mark, when it supplied one. */
  programIcon?: string
  /** The boards ride the snapshot whole — they are the drawing itself,
   *  bounded like a mailbox, and every renderer paints the same one. */
  boards?: BoardsRecord
  /** The hands on each board, so every renderer can print who else is
   *  looking — the same fact on the phone as on the desk. */
  boardViewers?: BoardViewersRecord
}

export type WireSession = {
  id: string
  inputRevision?: number
  displayName: string
  subtitle?: string
  refs?: WireSessionRef[]
  alive: boolean
  machine: string
  terminal: string
  /** The whole mail summary (§7) — bodies never ride the snapshot. */
  mail: { revision: number; count: number }
  card: { station: unknown; agent: unknown }
  conversation?: WireConversationSummary
  createdAt?: string
  lastActiveAt?: string
  parentId?: string
  /** The session's remembered desk — opaque bytes, carried, never read. */
  desk?: string
  unlisted?: true
}

export type WireStation = {
  id: string
  title: string
  updatedRevision: number
  defaults?: WireStationDefaults
  icon?: string
  actions?: StationActionFacts[]
  agent?: string
  agentLabel?: string
  agentIcon?: string
  draw: unknown
  view: { href: string; fingerprint: string } | null
  pendingVersion: { fingerprint: string } | null
  sessions: WireSession[]
  frame: FrameCondition | null
  /** The station's boards ride the snapshot whole, like a conversation's. */
  boards?: BoardsRecord
  ownerSessionId?: string
  /** How many requests wait for it and how many it asked — counts only;
   *  bodies are read through `requests.list`. Absent when both are zero. */
  requests?: WireRequestCounts
}

/** Where a station is held, beside the machine its definition declares —
 *  the ownership ledger's pin and the source tree's word, side by side, so
 *  a disagreement is a fact on the board rather than a discovery. */
export type WireMachinePin = {
  stationId: string
  /** The machine holding it now: an authored ssh alias, or `"local"`. */
  pinned: string
  /** What the definition declares now; null when nothing declares it. */
  declared: string | null
}

export type WireSnapshot = {
  revision: number
  stations: WireStation[]
  /** The reading daemon's own fact, filled by the merger. A machine daemon
   *  keeps no ledger, so its snapshot never carries one — and the hostile
   *  decoder between daemons refuses the key precisely for that reason. */
  machinePins?: WireMachinePin[]
  /** The reading daemon's own composer state (recents); a remote daemon's
   *  is dropped at the merge — the recents are the reader's. */
  composer?: ComposerRecord
}

/** One station's public face. Keeping this projection singular lets the
 *  writer detect visible changes without teaching it the document internals
 *  that must remain private. */
export const cloneStationDefaults = (
  defaults: WireStationDefaults,
): WireStationDefaults => ({
  ...(defaults.model === undefined ? {} : { model: { ...defaults.model } }),
})

/** A session's refs, copied so the wire never shares the document's own. */
export const cloneRefs = (refs: readonly WireSessionRef[]): WireSessionRef[] =>
  refs.map((ref) => ({ ...ref, ...(ref.target === undefined ? {} : { target: { ...ref.target } }) }))

/** Any text read as a program's name the glance can carry: its whitespace
 *  runs folded to single spaces (one line), clipped to `PROGRAM_LABEL_MAX`
 *  without splitting a surrogate pair, and trimmed. Undefined when nothing
 *  readable is left. */
const programLabelLine = (text: string): string | undefined => {
  const line = text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PROGRAM_LABEL_MAX)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim()
  return isProgramLabel(line) ? line : undefined
}

/** What an unnamed program whose id holds nothing readable is called. */
const UNNAMED_PROGRAM_LABEL = "Agent"

/** The name a person reads for a conversation's program: the one it wore
 *  when it took the conversation, else a shipped program's own label found
 *  by its catalog id, else the id itself made one readable line (an id is
 *  only a non-empty string; every reader of the glance and the switch note
 *  refuses a name that is not one bounded trimmed line). Never empty. */
export const programLabelOf = (
  run: Pick<ConversationRunRecord, "program" | "programLabel">,
): string =>
  run.programLabel ??
  SHIPPED_AGENT_CATALOG.find((program) => program.id === run.program)?.label ??
  programLabelLine(run.program) ??
  UNNAMED_PROGRAM_LABEL

/** What a record keeps of a program's face when the program takes (or
 *  retakes) a conversation: its name clipped to what the glance carries,
 *  and its mark when it supplied one. A program with no name keeps none,
 *  so the glance falls back as `programLabelOf` says. */
export const programFaceOf = (
  program: Pick<AgentProgram, "label" | "icon">,
): Pick<ConversationRunRecord, "programLabel" | "programIcon"> => {
  const label = program.label === undefined ? undefined : programLabelLine(program.label)
  return {
    ...(label === undefined ? {} : { programLabel: label }),
    ...(isProgramIcon(program.icon) ? { programIcon: program.icon } : {}),
  }
}

/** What a station's record keeps of its declared agent (AG-03): the id,
 *  and the same face a conversation on that program would wear — so the
 *  start picker's trigger and the conversation's control agree. */
export const declaredAgentOf = (
  program: Pick<AgentProgram, "id" | "label" | "icon">,
): Pick<StationRecord, "agent" | "agentLabel" | "agentIcon"> => {
  const face = programFaceOf(program)
  return {
    agent: program.id,
    ...(face.programLabel === undefined ? {} : { agentLabel: face.programLabel }),
    ...(face.programIcon === undefined ? {} : { agentIcon: face.programIcon }),
  }
}

/** The declared-agent fields a record or a hosted version holds, copied
 *  as present — nothing for a station that declares no agent. */
export const declaredAgentFieldsOf = (
  source: Pick<StationRecord, "agent" | "agentLabel" | "agentIcon"> | undefined,
): Pick<StationRecord, "agent" | "agentLabel" | "agentIcon"> => ({
  ...(source?.agent === undefined ? {} : { agent: source.agent }),
  ...(source?.agentLabel === undefined ? {} : { agentLabel: source.agentLabel }),
  ...(source?.agentIcon === undefined ? {} : { agentIcon: source.agentIcon }),
})

/** The ★'s model: the station override's, when it stands on the declared
 *  agent — naming no program, or naming that one. */
const wireDefaultsOf = (station: StationRecord): Pick<WireStation, "defaults"> => {
  const agent = station.defaults?.agent
  const isOnDeclared = agent?.program === undefined || agent.program === station.agent
  return agent?.model === undefined || !isOnDeclared ? {} : { defaults: { model: { ...agent.model } } }
}

export const projectStation = (station: StationRecord): WireStation => ({
  id: station.id,
  title: station.title,
  updatedRevision: station.updatedRevision,
  ...wireDefaultsOf(station),
  ...(station.icon === undefined ? {} : { icon: station.icon }),
  ...(station.actions === undefined
    ? {}
    : { actions: station.actions.map((action) => ({ ...action })) }),
  ...declaredAgentFieldsOf(station),
  draw: station.draw,
  view: station.view === null ? null : { ...station.view },
  pendingVersion:
    station.pendingVersion === null ? null : { ...station.pendingVersion },
  ...(station.boards === undefined ? {} : { boards: cloneBoards(station.boards) }),
  ...(station.ownerSessionId === undefined ? {} : { ownerSessionId: station.ownerSessionId }),
  sessions: station.sessions.map((session) => ({
    id: session.id,
    inputRevision: session.inputRevision ?? 0,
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
    card: { station: session.card.station, agent: session.card.agent },
    ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
    ...(session.lastActiveAt === undefined
      ? {}
      : { lastActiveAt: session.lastActiveAt }),
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
    /* The desk the person left, straight through: the projection copies the
       string and reads nothing inside it (DK-08). */
    ...(session.desk === undefined ? {} : { desk: session.desk }),
    ...(session.unlisted === true ? { unlisted: true as const } : {}),
    /* The state directory (or an older record's session file) never rides
       the wire — like the launch and the token, it is a path on the owning
       machine, a revive fact and not a board fact; nor does `resume`. */
    ...(session.run?.kind === "conversation"
      ? {
          conversation: {
            program: session.run.program,
            programLabel: programLabelOf(session.run),
            ...(session.run.programIcon === undefined ? {} : { programIcon: session.run.programIcon }),
            ...session.run.summary,
            ...(session.run.interruptedTurn === undefined ? {} : { interruptedTurn: { ...session.run.interruptedTurn } }),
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
  frame: frameOf(station.conditions),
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

const serializedVisibleStation = (station: WireStation): string => {
  const { updatedRevision: _, ...visible } = station
  /* The first serialization applies JSON's real boundary semantics (including
     toJSON, undefined, and non-finite numbers). The canonical pass then makes
     object insertion order and prototypes irrelevant without interpreting
     any opaque draw or card value. */
  const json = JSON.stringify(visible)
  return JSON.stringify(canonicalJsonValue(JSON.parse(json)))
}

/** Station recency follows serialized public behavior, never private state,
 *  source stamps, object prototypes, or object-key insertion order. */
export const sameVisibleStation = (
  left: WireStation,
  right: WireStation,
): boolean =>
  serializedVisibleStation(left) === serializedVisibleStation(right)

/** Each station's request counts, in one pass over the document's list. */
export const requestCountsOf = (document: Pick<StateDocument, "requests">): Map<string, WireRequestCounts> => {
  const counts = new Map<string, { waiting: number; asked: number }>()
  const of = (stationId: string) => {
    let entry = counts.get(stationId)
    if (entry === undefined) counts.set(stationId, (entry = { waiting: 0, asked: 0 }))
    return entry
  }
  for (const request of document.requests) {
    if (request.outcome.state === "pending") of(request.to).waiting += 1
    if (request.from.kind === "station") of(request.from.stationId).asked += 1
  }
  return counts
}

/** A station's public projection as the snapshot carries it: its record,
 *  and its request counts when it has any. The writer stamps recency from
 *  this same projection, so a request arriving moves a local station the
 *  way it moves a remote one. */
export const projectStationWithRequests = (
  station: StationRecord,
  counts: ReadonlyMap<string, WireRequestCounts>,
): WireStation => {
  const projected = projectStation(station)
  const requests = counts.get(station.id)
  return requests === undefined ? projected : { ...projected, requests }
}

/** The §7 document, exactly: facts and draws out, launches and tokens never. */
export const projectSnapshot = (document: StateDocument): WireSnapshot => {
  const counts = requestCountsOf(document)
  return {
    revision: document.revision,
    stations: document.stations.map((station) => projectStationWithRequests(station, counts)),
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
/** The bound on a program's persisted `resume` cursor, encoded — a session
 *  id, a thread id, a file path; never a transcript. */
export const CONVERSATION_RESUME_MAX_BYTES = 64 * 1024

const refuse: (detail: string) => never = (detail) => {
  throw new Error(`The state document is invalid: ${detail}.`)
}

const { expectKeys, expectExactKeys, expectString, expectBoolean, expectTrue, expectNonNegativeInteger: expectRevision } = decoderWith(refuse)

const decodeLaunchEnv = (
  value: unknown,
  where: string,
): Record<string, string> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const env = emptyRecord<string>()
  for (const [name, entry] of Object.entries(value)) {
    env[name] = expectString(entry, `${where}.${name}`)
  }
  return env
}

const decodeLaunchSkills = (value: unknown, where: string): StoredSkills => {
  try { return validStoredSkills(value) }
  catch (error) { return refuse(`${where}: ${(error as Error).message}`) }
}

const decodeLaunch = (value: unknown, where: string): SessionLaunch => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  if (record.kind === "configured-agent") {
    expectKeys(record, ["kind"], ["cwd", "env", "skills"], where)
    return {
      kind: "configured-agent",
      ...(Object.hasOwn(record, "cwd")
        ? { cwd: expectString(record.cwd, `${where}.cwd`) }
        : {}),
      ...(Object.hasOwn(record, "env")
        ? { env: decodeLaunchEnv(record.env, `${where}.env`) }
        : {}),
      ...(Object.hasOwn(record, "skills")
        ? { skills: decodeLaunchSkills(record.skills, `${where}.skills`) }
        : {}),
    }
  }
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
    launch.env = decodeLaunchEnv(record.env, `${where}.env`)
  }
  return launch
}

const decodeCard = (
  value: unknown,
  where: string,
): { station: unknown; agent: unknown } => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["station", "agent"], where)
  const record = value
  return { station: record.station, agent: record.agent }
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
  if (record.kind === "station") {
    expectExactKeys(record, ["kind", "stationId"], where)
    return {
      kind: "station",
      stationId: expectString(record.stationId, `${where}.stationId`),
    }
  }
  refuse(`${where}.kind must be "user", "agent", or "station"`)
}

const decodeMeta = (value: unknown, where: string): MessageMeta => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["delivery"], ["via", "tags"], where)
  const delivery = MESSAGE_DELIVERIES.find((candidate) => candidate === value.delivery)
  if (delivery === undefined) refuse(`${where}.delivery must be one of ${MESSAGE_DELIVERIES.join(", ")}`)
  let via: MessageMeta["via"]
  if (Object.hasOwn(value, "via")) {
    if (!isRecord(value.via)) refuse(`${where}.via must be an object`)
    expectKeys(value.via, ["stationId"], ["action"], `${where}.via`)
    via = {
      stationId: expectString(value.via.stationId, `${where}.via.stationId`),
      ...(Object.hasOwn(value.via, "action") ? { action: expectString(value.via.action, `${where}.via.action`) } : {}),
    }
  }
  let tags: string[] | undefined
  if (Object.hasOwn(value, "tags")) {
    if (!Array.isArray(value.tags) || value.tags.length === 0 || value.tags.length > MAIL_MAX_TAGS) {
      refuse(`${where}.tags must be an array of 1 to ${MAIL_MAX_TAGS} tags`)
    }
    tags = value.tags.map((tag: unknown, index: number) => {
      if (typeof tag !== "string" || !MESSAGE_TAG.test(tag)) refuse(`${where}.tags[${index}] is not a message tag`)
      return tag
    })
    if (new Set(tags).size !== tags.length) refuse(`${where}.tags repeat a tag`)
    if (via === undefined) refuse(`${where}.tags need the via that declared them`)
  }
  return {
    delivery,
    ...(via === undefined ? {} : { via }),
    ...(tags === undefined ? {} : { tags }),
  }
}

const decodeMessageRequestId = (value: unknown, where: string): string => {
  const requestId = expectString(value, where)
  if (!REQUEST_ID_PATTERN.test(requestId)) refuse(`${where} is not a request id`)
  return requestId
}

const decodeMessage = (value: unknown, where: string): SessionMessage => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["id", "revision", "from", "body", "createdAt", "meta"],
    ["to", "requestId", "expectedInputRevision", "advanceInputRevision"],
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
    ...(Object.hasOwn(record, "requestId") ? { requestId: decodeMessageRequestId(record.requestId, `${where}.requestId`) } : {}),
    ...(Object.hasOwn(record, "expectedInputRevision")
      ? { expectedInputRevision: expectRevision(record.expectedInputRevision, `${where}.expectedInputRevision`) }
      : {}),
    ...(Object.hasOwn(record, "advanceInputRevision")
      ? record.advanceInputRevision === true
        ? { advanceInputRevision: true as const }
        : refuse(`${where}.advanceInputRevision must be true`)
      : {}),
    meta: decodeMeta(record.meta, `${where}.meta`),
  }
}

const decodePromptRequests = (value: unknown, where: string): PromptRequestRecord[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  if (value.length > PROMPT_REQUESTS_KEPT) refuse(`${where} keeps at most ${PROMPT_REQUESTS_KEPT} entries`)
  return value.map((entry: unknown, index: number) => {
    const at = `${where}[${index}]`
    if (!isRecord(entry)) refuse(`${at} must be an object`)
    expectExactKeys(entry, ["key", "digest"], at)
    return { key: expectString(entry.key, `${at}.key`), digest: expectString(entry.digest, `${at}.digest`) }
  })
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
  expectExactKeys(value, ["stationId"], where)
  return { stationId: expectString(value.stationId, `${where}.stationId`) }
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
  if (!isSummaryStatusConsistent(summary.status, summary.pendingRequests)) {
    refuse(`${where} says "${summary.status}" with ${summary.pendingRequests} pending requests`)
  }
  return summary
}

const decodeConversationConfigured = (
  value: unknown,
  where: string,
): ConversationConfigured => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["model", "thinkingLevel", "settings", "account"], where)
  const configured: ConversationConfigured = {}
  if (value.account !== undefined) configured.account = expectString(value.account, `${where}.account`)
  if (value.settings !== undefined) {
    if (!isRecord(value.settings)) refuse(`${where}.settings must be an object`)
    configured.settings = Object.fromEntries(
      Object.entries(value.settings).map(([id, setting]) => [id, expectString(setting, `${where}.settings.${id}`)]),
    )
  }
  if (value.model !== undefined) configured.model = decodeAgentModel(value.model, `${where}.model`, refuse)
  if (value.thinkingLevel !== undefined) {
    configured.thinkingLevel = expectString(
      value.thinkingLevel,
      `${where}.thinkingLevel`,
    )
  }
  return configured
}

/** Whether a stored descendant is a bounded, well-formed relative path: no
 *  NUL, no leading or trailing separator, no `.` or `..` component. */
export const isTranscriptRelative = (value: string): boolean => {
  if (Buffer.byteLength(value) > TRANSCRIPT_ROOT_MAX_BYTES) return false
  if (value === "") return true
  if (value.startsWith("/") || value.endsWith("/") || value.includes("\u0000")) return false
  return value.split("/").every((segment) => /^(?!\.{1,2}$)[^/\u0000]+$/.test(segment))
}

/** Whether a stored anchor is a bounded, normalized absolute path. */
export const isTranscriptAnchor = (value: string): boolean => {
  if (!value.startsWith("/") || value.includes("\u0000")) return false
  if (Buffer.byteLength(value) > TRANSCRIPT_ROOT_MAX_BYTES) return false
  return normalize(value) === value
}

/** Whether a stored device or inode is a bounded decimal string from a
 *  bigint stat. */
export const isTranscriptIdentity = (value: string): boolean =>
  /^[0-9]{1,20}$/.test(value) && BigInt(value) >= 0n

const decodeTranscriptRoot = (value: unknown, where: string): TranscriptRootDescriptor => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.kind === "owned") {
    expectExactKeys(value, ["kind", "relative"], where)
    const relative = expectString(value.relative, `${where}.relative`)
    if (!isTranscriptRelative(relative)) refuse(`${where}.relative must be a bounded relative descendant`)
    return { kind: "owned", relative }
  }
  if (value.kind === "external") {
    expectExactKeys(value, ["kind", "anchor", "device", "inode", "relative"], where)
    const anchor = expectString(value.anchor, `${where}.anchor`)
    if (!isTranscriptAnchor(anchor)) refuse(`${where}.anchor must be a bounded normalized absolute path`)
    const device = expectString(value.device, `${where}.device`)
    if (!isTranscriptIdentity(device)) refuse(`${where}.device must be a bounded decimal identity`)
    const inode = expectString(value.inode, `${where}.inode`)
    if (!isTranscriptIdentity(inode)) refuse(`${where}.inode must be a bounded decimal identity`)
    const relative = expectString(value.relative, `${where}.relative`)
    if (!isTranscriptRelative(relative)) refuse(`${where}.relative must be a bounded relative descendant`)
    if (anchor === "/" && relative === "") refuse(`${where} reconstructs the filesystem root itself`)
    return { kind: "external", anchor, device, inode, relative }
  }
  refuse(`${where}.kind must be "owned" or "external"`)
}

const decodeTranscriptAccess = (value: unknown, where: string): TranscriptAccessRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["epoch", "roots"], where)
  const epoch = expectRevision(value.epoch, `${where}.epoch`)
  if (epoch < 1) refuse(`${where}.epoch must be at least 1`)
  if (!Array.isArray(value.roots)) refuse(`${where}.roots must be an array`)
  if (value.roots.length > TRANSCRIPT_ROOTS_MAX) {
    refuse(`${where}.roots keeps at most ${TRANSCRIPT_ROOTS_MAX} captured roots`)
  }
  const roots = value.roots.map((root, index) => decodeTranscriptRoot(root, `${where}.roots[${index}]`))
  const seen = new Set<string>()
  for (const root of roots) {
    const key =
      root.kind === "owned"
        ? `owned\u0000${root.relative}`
        : `external\u0000${root.anchor}\u0000${root.device}\u0000${root.inode}\u0000${root.relative}`
    if (seen.has(key)) refuse(`${where}.roots repeats a captured root`)
    seen.add(key)
  }
  return { epoch, roots }
}

const decodeHandoff = (value: unknown, where: string): ConversationHandoffRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["lifecycle", "from", "nonce", "prefix"], where)
  const lifecycle = expectString(value.lifecycle, `${where}.lifecycle`)
  if (lifecycle !== "pending" && lifecycle !== "sending" && lifecycle !== "sent") {
    refuse(`${where}.lifecycle must be "pending", "sending" or "sent"`)
  }
  const nonce = expectString(value.nonce, `${where}.nonce`)
  if (!CONVERSATION_HANDOFF_NONCE.test(nonce)) {
    refuse(`${where}.nonce must be a lowercase hexadecimal envelope token`)
  }
  /* The rows live in a file of the state directory; the record names it. An
     inline array is the shape of no released build and is refused. */
  const prefix = value.prefix
  if (!isRecord(prefix)) refuse(`${where}.prefix must name the file that holds the carried rows`)
  expectExactKeys(prefix, ["file", "sha256", "rows", "bytes"], `${where}.prefix`)
  const file = expectString(prefix.file, `${where}.prefix.file`)
  if (!PLAIN_FILENAME.test(file)) refuse(`${where}.prefix.file must be a plain filename inside the state directory`)
  const sha256 = expectString(prefix.sha256, `${where}.prefix.sha256`)
  if (!/^[a-f0-9]{64}$/.test(sha256)) refuse(`${where}.prefix.sha256 must be a SHA-256 digest`)
  const rows = expectRevision(prefix.rows, `${where}.prefix.rows`)
  if (rows > TRANSCRIPT_MAX_ROWS) refuse(`${where}.prefix.rows keeps at most ${TRANSCRIPT_MAX_ROWS} rows`)
  const bytes = expectRevision(prefix.bytes, `${where}.prefix.bytes`)
  if (bytes > TRANSCRIPT_MAX_BYTES) refuse(`${where}.prefix.bytes keeps at most ${TRANSCRIPT_MAX_BYTES} bytes`)
  return { lifecycle, from: expectString(value.from, `${where}.from`), nonce, prefix: { file, sha256, rows, bytes } }
}

/** How many retired places a conversation remembers; a switch past it
 *  removes the oldest. */
export const CONVERSATION_RETIRED_MAX = 16

const decodeRetired = (value: unknown, where: string): string[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > CONVERSATION_RETIRED_MAX) {
    refuse(`${where} must hold between 1 and ${CONVERSATION_RETIRED_MAX} paths`)
  }
  return (value as unknown[]).map((path, index) => {
    const named = expectString(path, `${where}[${index}]`)
    if (named === "") refuse(`${where}[${index}] must not be empty`)
    return named
  })
}

const decodeFallbackFrom = (value: unknown, where: string): ConversationFallbackFrom => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["choice", "window", "resetsAt"], where)
  const resetsAt = expectString(value.resetsAt, `${where}.resetsAt`)
  if (Number.isNaN(Date.parse(resetsAt))) refuse(`${where}.resetsAt must be a time`)
  return {
    choice: decodeAgentChoice(value.choice, `${where}.choice`, refuse),
    window: expectString(value.window, `${where}.window`),
    resetsAt,
  }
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
      ["kind", "program", "summary"],
      [
        "stateDir",
        "sessionFile",
        "resume",
        "draft",
        "sent",
        "configured",
        "files",
        "skills",
        "boards",
        "archivedBoards",
        "boardViewers",
        "restedByDaemon",
        "interruptedTurn",
        "transcriptAccess",
        "handoff",
        "retired",
        "programLabel",
        "programIcon",
        "fallbackFrom",
      ],
      where,
    )
    /* Exactly one home: a directory the daemon owns, or the file an older
       daemon chose. Both or neither is corruption, not a shape to police. */
    if (Object.hasOwn(record, "stateDir") === Object.hasOwn(record, "sessionFile")) {
      refuse(`${where} needs exactly one of stateDir and sessionFile`)
    }
    if (Object.hasOwn(record, "resume")) {
      const encoded = JSON.stringify(record.resume)
      if (encoded === undefined || Buffer.byteLength(encoded) > CONVERSATION_RESUME_MAX_BYTES) {
        refuse(`${where}.resume must be JSON of at most ${CONVERSATION_RESUME_MAX_BYTES} bytes`)
      }
    }
    if (
      Object.hasOwn(record, "restedByDaemon") &&
      record.restedByDaemon !== true
    ) {
      refuse(`${where}.restedByDaemon must be true when present`)
    }
    let interruptedTurn: ConversationRunRecord["interruptedTurn"]
    if (Object.hasOwn(record, "interruptedTurn")) {
      if (!isRecord(record.interruptedTurn)) refuse(`${where}.interruptedTurn must be an object`)
      const interruption = record.interruptedTurn
      expectExactKeys(interruption, ["kind", "epoch", "observedAt"], `${where}.interruptedTurn`)
      if (interruption.kind !== "shutdown" && interruption.kind !== "lost-host") {
        refuse(`${where}.interruptedTurn.kind is invalid`)
      }
      interruptedTurn = {
        kind: interruption.kind,
        epoch: expectRevision(interruption.epoch, `${where}.interruptedTurn.epoch`),
        observedAt: expectStamp(interruption.observedAt, `${where}.interruptedTurn.observedAt`),
      }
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
    let sent: string[] | undefined
    if (Object.hasOwn(record, "sent")) {
      if (!Array.isArray(record.sent) || record.sent.length > CONVERSATION_SENT_MAX) {
        refuse(`${where}.sent must be a list of at most ${CONVERSATION_SENT_MAX} entries`)
      }
      sent = (record.sent as unknown[]).map((entry, at) => expectString(entry, `${where}.sent[${at}]`))
    }
    return {
      kind: "conversation",
      program: expectString(record.program, `${where}.program`),
      ...decodeProgramFace(record, where, refuse),
      ...(Object.hasOwn(record, "stateDir")
        ? { stateDir: expectString(record.stateDir, `${where}.stateDir`) }
        : { sessionFile: expectString(record.sessionFile, `${where}.sessionFile`) }),
      ...(Object.hasOwn(record, "resume") ? { resume: structuredClone(record.resume) } : {}),
      ...(files === undefined ? {} : { files }),
      ...(Object.hasOwn(record, "skills") ? { skills: decodeLaunchSkills(record.skills, `${where}.skills`) } : {}),
      summary: decodeConversationSummary(record.summary, `${where}.summary`),
      ...(draft === undefined ? {} : { draft }),
      ...(sent === undefined ? {} : { sent }),
      ...(record.restedByDaemon === true ? { restedByDaemon: true as const } : {}),
      ...(interruptedTurn === undefined ? {} : { interruptedTurn }),
      ...(Object.hasOwn(record, "transcriptAccess")
        ? { transcriptAccess: decodeTranscriptAccess(record.transcriptAccess, `${where}.transcriptAccess`) }
        : {}),
      ...(Object.hasOwn(record, "handoff")
        ? { handoff: decodeHandoff(record.handoff, `${where}.handoff`) }
        : {}),
      ...(Object.hasOwn(record, "retired")
        ? { retired: decodeRetired(record.retired, `${where}.retired`) }
        : {}),
      ...(Object.hasOwn(record, "fallbackFrom")
        ? { fallbackFrom: decodeFallbackFrom(record.fallbackFrom, `${where}.fallbackFrom`) }
        : {}),
      ...(record.configured === undefined
        ? {}
        : {
            configured: decodeConversationConfigured(
              record.configured,
              `${where}.configured`,
            ),
          }),
      ...(Object.hasOwn(record, "boards")
        ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse, BOARDS_MAX_PER_SESSION) }
        : {}),
      ...(Object.hasOwn(record, "archivedBoards")
        ? {
            archivedBoards: decodeClosedBoards(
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
      "inputRevision",
      "promptRequests",
      "lifecycleOwner",
      "run",
      "createdAt",
      "lastActiveAt",
      "parentId",
      "desk",
      "subtitle",
      "refs",
      "unlisted",
    ],
    where,
  )
  const run = Object.hasOwn(record, "run")
    ? decodeRun(record.run, `${where}.run`)
    : undefined
  const launch = decodeLaunch(record.launch, `${where}.launch`)
  const common = {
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
    card: decodeCard(record.card, `${where}.card`),
    ...(Object.hasOwn(record, "mail")
      ? { mail: decodeMailbox(record.mail, `${where}.mail`) }
      : {}),
    ...(Object.hasOwn(record, "inputRevision")
      ? { inputRevision: expectRevision(record.inputRevision, `${where}.inputRevision`) }
      : {}),
    ...(Object.hasOwn(record, "promptRequests")
      ? { promptRequests: decodePromptRequests(record.promptRequests, `${where}.promptRequests`) }
      : {}),
    ...(Object.hasOwn(record, "lifecycleOwner")
      ? {
          lifecycleOwner: decodeLifecycleOwner(
            record.lifecycleOwner,
            `${where}.lifecycleOwner`,
          ),
        }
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
    ...(Object.hasOwn(record, "unlisted") ? { unlisted: expectTrue(record.unlisted, `${where}.unlisted`) } : {}),
  }
  if (isConfiguredAgentLaunch(launch)) {
    if (run?.kind !== "conversation") {
      refuse(`${where}.launch is a configured agent launch, which needs a conversation run`)
    }
    const stateDir = run.stateDir
    if (stateDir === undefined) {
      refuse(`${where}.launch is a configured agent launch, which needs a state directory`)
    }
    try { combinedSkillNames(run.skills ?? {}, launch.skills ?? {}) }
    catch (error) { refuse(`${where}.skills: ${(error as Error).message}`) }
    return { ...common, launch, run: { ...run, stateDir } }
  }
  return { ...common, launch, ...(run === undefined ? {} : { run }) }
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

/** A station's icon is drawn by name: a name the kit has no glyph for would
 *  print as nothing at all, so the decoder refuses it (ledger 177). */
const expectIconName = (value: unknown, where: string): string => {
  const name = expectString(value, where)
  if (!isIconName(name)) {
    refuse(`${where} must be one of the kit's icon names — got ${JSON.stringify(name)}`)
  }
  return name
}

export const decodeStationActions = (
  value: unknown,
  where: string,
): StationActionFacts[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  /* The primary is the one action the head wears (ledger 177): a second one
     has nowhere to stand, so the decoder refuses rather than pick. */
  let primary: string | undefined
  return value.map((entry: unknown, index: number): StationActionFacts => {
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
    recents: value.recents.map((entry: unknown, index: number) => decodeAgentModel(entry, `${where}.recents[${index}]`, refuse)),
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

export const decodeAgentPolicy = (value: unknown, where: string): AgentPolicyRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["default", "fallback", "handoff"], where)
  return {
    ...(Object.hasOwn(value, "default") ? { default: decodeAgentChoice(value.default, `${where}.default`, refuse) } : {}),
    ...(Object.hasOwn(value, "fallback") ? { fallback: decodeAgentFallback(value.fallback, `${where}.fallback`, refuse) } : {}),
    ...(Object.hasOwn(value, "handoff") ? { handoff: expectString(value.handoff, `${where}.handoff`) } : {}),
  }
}

/** The user's defaults on a station: only the keys the record knows, each
 *  in its exact shape — a stray key here is a document nobody wrote. */
export const decodeStationDefaults = (
  value: unknown,
  where: string,
): StationDefaults => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["agent"], where)
  return Object.hasOwn(value, "agent") ? { agent: decodeAgentOverride(value.agent, `${where}.agent`, refuse) } : {}
}

const decodeStation = (value: unknown, where: string): StationRecord => {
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
    ["updatedRevision", "defaults", "boards", "icon", "actions", "agent", ...STATION_AGENT_FACE_KEYS, "ownerSessionId"],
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
      ? { defaults: decodeStationDefaults(record.defaults, `${where}.defaults`) }
      : {}),
    ...(Object.hasOwn(record, "boards")
      ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse, BOARDS_MAX_PER_STATION) }
      : {}),
    ...(Object.hasOwn(record, "icon")
      ? { icon: expectIconName(record.icon, `${where}.icon`) }
      : {}),
    ...(Object.hasOwn(record, "actions")
      ? { actions: decodeStationActions(record.actions, `${where}.actions`) }
      : {}),
    ...decodeDeclaredAgent(record, where, refuse),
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

const decodeRequestOutcome = (value: unknown, where: string): StationRequestOutcome => {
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
    ["revision", "stations", "archived", "invocations", "retainedInvocations", "requests"],
    ["composer", "agents"],
    "the state document",
  )
  if (
    typeof record.revision !== "number" ||
    !Number.isInteger(record.revision) ||
    record.revision < 0
  ) {
    refuse("revision must be a non-negative integer")
  }
  if (!Array.isArray(record.stations)) refuse("stations must be an array")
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
  const stations = record.stations.map((station: unknown, index: number) =>
    decodeStation(station, `stations[${index}]`),
  )
  const archived = record.archived.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) refuse(`archived[${index}] must be an object`)
    expectExactKeys(entry, ["stationId", "session"], `archived[${index}]`)
    return {
      stationId: expectString(entry.stationId, `archived[${index}].stationId`),
      session: decodeSession(entry.session, `archived[${index}].session`),
    }
  })
  /* A session id names one record, board or archive (ledger 300): a
     duplicate would let one delete take the other's transcript, since the
     post-commit cleanup keys by id. */
  const seenSessionIds = new Set<string>()
  for (const session of [
    ...stations.flatMap((station) => station.sessions),
    ...archived.map((entry) => entry.session),
  ]) {
    if (seenSessionIds.has(session.id)) {
      refuse(`the session "${session.id}" is recorded twice`)
    }
    seenSessionIds.add(session.id)
  }
  return {
    revision: record.revision,
    stations,
    archived,
    invocations,
    retainedInvocations,
    requests: decodeRequests(record.requests, record.revision),
    ...(Object.hasOwn(record, "composer")
      ? { composer: decodeComposer(record.composer, "composer") }
      : {}),
    ...(Object.hasOwn(record, "agents")
      ? { agents: decodeAgentPolicy(record.agents, "agents") }
      : {}),
  }
}
