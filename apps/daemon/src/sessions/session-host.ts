import { createHash } from "node:crypto"
import { Effect } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createTerminalRuntime, type TerminalSpawn } from "./terminal-runtime"
import { mapConcurrent } from "../runtime/map-concurrent"
/**
 * Sessions (§5): spawn, revive, archive — the verbs, the credential, and the
 * poll that keeps `alive` honest.
 *
 * The host knows terminals only through the §10 interface, and it reaches
 * an instance through a registry hosting fills at activation: a station's
 * declared adapter is registered under its id, and remembered under its
 * `Terminal.id` too, so a session can outlive its station's code (§11 keeps
 * the record; the daemon-lifetime instance keeps the reach). A session
 * whose adapter is gone entirely — user-written, daemon restarted, station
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
 * Scope rides the verbs (§5): a station's verbs reach its own sessions; the
 * user's reach every session. Both are this one implementation behind two
 * facades — same writer, same rules, different walls.
 *
 * `adapter-failing` is this host's condition: a failing adapter call lands
 * it on the owning station's frame, and the next call that succeeds takes
 * it back off (§7's re-derivation: the condition ended).
 */

import { narrateCondition } from "../stations/condition-narration"
import { PROMPT_REQUESTS_KEPT, SESSION_DESK_MAX_BYTES, cloneRefs, isConfiguredAgentLaunch, programLabelOf } from "../state/state-document"
import type { PromptRequestRecord, StationRecord } from "../state/state-document"
import { decodeAgentModel, decodeAgentOverride } from "../../../../packages/protocol/src/decode"
import { NO_AGENT_OVERRIDE, offeredProgramsOf, resolveStationChoice, stationAgentsOf, type StationAgents } from "../conversations/agent-policy"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { createProgramAdapterPathPolicy } from "../agents/source"
import { createSessionMail, type SessionMail } from "./session-mail"
import { requireExpectedRevision, requireRevisionShape } from "./input-revision"
import { createStationRequests, type StationRequests } from "../stations/station-requests"
import { createMailDelivery, type MailDelivery } from "./mail-delivery"
import {
  createSessionBoards,
  linkShapeInDocument,
  validateSpawnLink,
  type SessionBoards,
} from "./session-boards"
import { createBoardComments, type BoardComments } from "./board-comments"
import { createBoardPresence, type BoardPresence } from "./board-presence"
import type {
  RunRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { GrantUse, SessionGrant, SessionGrantStore } from "./grant-store"
import { MAX_REVIEW_REASON_LENGTH, type GrantCall, type GrantCallReview, type GrantJournal } from "./grant-journal"
import { grantCallPageSize, projectGrantCallPage, stationCallSummaryOf } from "./grant-call-projection"
import { clampDetail } from "../stations/loop-host"
import { missingTerminalProgram, shippedTerminalProgram } from "../stations/program-preflight"
import type { OwnerClock } from "../runtime/timers"
import { withDeadline } from "../runtime/deadline"
import {
  sameJsonPaint, toJsonPaint,
  type MutationLease,
  type SessionVerbs,
} from "./tend-handle"
import type {
  SpawnLink,
  MessageDelivery,
  AgentChoice,
  AgentOverride,
  AgentProgram,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationProgramsAnswer,
  ConversationPromptInput,
  ConversationRespondInput,
  ConversationAnswer,
  ConversationQuestionAnswer,
  ConversationSettingChange,
  ConversationSpawnDetails,
  ConversationTranscriptAnswer,
  ConversationTranscriptInput,
  ConversationTranscriptReader,
  ConversationContentAnswer,
  ConversationTransport,
  GrantMintInput,
  GrantReviewRequest,
  GrantCallsInput,
  StationCallSummary,
  Launch,
  UploadedFile,
  SessionIdentity,
  SessionRef,
  SessionRemovalReason,
  SessionReviveOptions,
  Terminal,
  Skills,
} from "../../../../packages/tend/src/index"
import { validSkills } from "../../../../packages/tend/src/skills"
import { decodeTendToolInput, modelValueOf, type AgentModel, REQUEST_ID_PATTERN } from "../../../../packages/tend/src/index"
import {
  summarizeConversation,
  baseStatusOf,
  initialConversationState,
  RESERVED_SETTINGS,
  settingOf,
  withItems,
  type ConversationRow,
  type ConversationState,
} from "../conversations/conversation-state"
import { createConversationPager } from "../conversations/conversation-pages"
import { CONVERSATION_MAX_QUEUED_READS, CONVERSATION_MAX_PARALLEL_READS, ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import type { ProgramAtHand, TranscriptSource } from "../conversations/conversation-host"
import { startRestingModelCatalogRead } from "../conversations/resting-model-catalog"
import { publicModelChoices } from "../conversations/program-palette"
import { reporterOf, type Report } from "../runtime/report"
import { speakably, messageOf } from "../../../../packages/protocol/src/errors"
import type { ConversationStatus } from "../../../../packages/protocol/src/wire-vocabulary"

const LOCAL_MACHINE_ID = "local"

const ALIVE_POLL_MS = 2_000
const ALIVE_POLL_CONCURRENCY = 8
/** How long a failed archive sweep waits before its one retry (ledger 300,
 *  4). The delete has already committed and is waiting on this, so the bound
 *  is short: a busy moment, not an outage. */
export const ARCHIVE_CLEANUP_RETRY_MS = 100
const ADAPTER_CALL_TIMEOUT_MESSAGE =
  "The terminal adapter did not answer within 5 seconds."
/** §6's bound on one lifecycle hook invocation. A hook that runs longer has
 *  stopped being an answer; the verb refuses and stays retryable. Exported
 *  because a forwarded archive or restore must outlive it. */
export const SESSION_LIFECYCLE_HOOK_TIMEOUT_MS = 60_000
const LIFECYCLE_HOOK_TIMEOUT_MESSAGE =
  "the hook did not answer within 60 seconds"
/** The bound on one issuer review of a call under a reviewed grant: room for
 *  a checker that reads two transcripts and makes one model call. A late
 *  answer is never observed. */
export const GRANT_REVIEW_TIMEOUT_MS = 120_000
const GRANT_REVIEW_TIMEOUT_MESSAGE = "The review did not answer within 2 minutes."
const MALFORMED_GRANT_REVIEW = "The review answered neither { allow: true } nor { allow: false, reason }."
const clampReviewReason = (reason: string): string =>
  reason.length <= MAX_REVIEW_REASON_LENGTH ? reason : `${reason.slice(0, MAX_REVIEW_REASON_LENGTH - 1)}…`
const verdictOf = (answer: unknown): GrantCallReview => {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) return { verdict: "failed", reason: MALFORMED_GRANT_REVIEW }
  const { allow, reason } = answer as { allow?: unknown; reason?: unknown }
  if (allow === true) return { verdict: "allowed" }
  if (allow === false && typeof reason === "string" && reason.trim().length > 0) return { verdict: "refused", reason: clampReviewReason(reason.trim()) }
  return { verdict: "failed", reason: MALFORMED_GRANT_REVIEW }
}
/* Mirrors how Brian's pi permission checker speaks to an agent: a marker
   line, the call, the reason, and what not to do next. */
const reviewRefusal = (operation: string, review: Exclude<GrantCallReview, { verdict: "allowed" }>): string =>
  review.verdict === "refused"
    ? `CALL_REFUSED\nOperation: ${operation}\nReason: ${review.reason}\n\nDo not retry this call or variants to route around the decision; other calls are still fine.`
    : `CALL_REVIEW_UNAVAILABLE\nOperation: ${operation}\nDiagnostics: ${review.reason}\n\nThis is not a decision about the call: its review could not answer, so the call was refused. Say so instead of retrying variants of this call.`

type PromptAdmission = { request?: PromptRequestRecord; expectedInputRevision?: number }

const sha256Of = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")

/** A request id is scoped to whoever prompts — the person, or one station —
 *  and remembers the whole prompt, so a retry that changed is refused. */
const promptAdmissionOf = (input: ConversationPromptInput, withinStationId: string | undefined): PromptAdmission => {
  const { requestId, expectedInputRevision } = input
  if (requestId !== undefined && (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId))) {
    speakably("A sessions.prompt requestId is letters, digits, dot, dash and underscore, at most 128 characters.")
  }
  requireRevisionShape(expectedInputRevision)
  return {
    ...(requestId === undefined
      ? {}
      : { request: {
          key: sha256Of([withinStationId ?? null, requestId]),
          digest: sha256Of([input.message, input.attachments ?? [], input.mode ?? null]),
        } }),
    ...(expectedInputRevision === undefined ? {} : { expectedInputRevision }),
  }
}

/* The explicit annotation lets a `speakably(...)` branch end control flow
   for the checker — the guards after it narrow on their own. */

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

/** The station-side SDK uses the same advertised contract as the wire. */
/** What a spawn asks for, discriminated: a terminal launch, or a
 *  conversation on the station's declared agent program. */
type SpawnInput = (
  | { kind: "terminal"; displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch }
  | {
      kind: "conversation"
      displayName: string
      subtitle?: string
      refs?: SessionRef[]
      conversation: ConversationSpawnDetails
    }
) & { link?: SpawnLink; parent?: string; unlisted?: true }

/** Rename's identity object as a patch on the record, one rule per way a
 *  line of identity can be given: absent keeps what stands, `null` (and an
 *  empty list) clears it, a value replaces it. The name is always given. */
type IdentityLine = "subtitle" | "refs"

const IDENTITY_LINES: readonly IdentityLine[] = ["subtitle", "refs"]

const isAbsent = (given: unknown): boolean => given === undefined

const clearsLine = (given: unknown): boolean =>
  given === null || (Array.isArray(given) && given.length === 0)

const IDENTITY_RULES: readonly {
  holds: (given: unknown) => boolean
  value: (given: unknown, standing: unknown) => unknown
}[] = [
  { holds: isAbsent, value: (_given, standing) => standing },
  { holds: clearsLine, value: () => undefined },
  { holds: () => true, value: (given) => given },
]

const identityLineValue = (given: unknown, standing: unknown): unknown =>
  IDENTITY_RULES.find((rule) => rule.holds(given))!.value(given, standing)

const identityPatchOf =
  (identity: SessionIdentity) =>
  (session: SessionRecord): SessionRecord => {
    const { subtitle: _subtitle, refs: _refs, ...bare } = session
    const lines = IDENTITY_LINES
      .map((line) => [line, identityLineValue(identity[line], session[line])] as const)
      .filter(([, value]) => value !== undefined)
    return {
      ...bare,
      displayName: identity.displayName,
      ...(Object.fromEntries(lines) as Pick<SessionRecord, IdentityLine>),
    }
  }

const conversationDetailsOf = (details: ConversationSpawnDetails): ConversationSpawnDetails =>
  details.skills === undefined ? details : { ...details, skills: validSkills(details.skills) }

const validateSpawnInput = (input: unknown): SpawnInput => {
  const decoded = decodeTendToolInput(
    "sessions.spawn",
    input as Record<string, unknown>,
    ["stationId"],
  )
  const kind = exactlyOneOf(
    decoded,
    ["launch", "conversation"],
    "sessions.spawn takes exactly one of launch or conversation.",
  )
  const displayName = decoded.displayName as string
  const subtitle = decoded.subtitle === undefined ? {} : { subtitle: decoded.subtitle as string }
  const refs = decoded.refs === undefined ? {} : { refs: decoded.refs as SessionRef[] }
  const link = decoded.link === undefined ? {} : { link: decoded.link as SpawnLink }
  const parent = decoded.parent === undefined ? {} : { parent: decoded.parent as string }
  const unlisted = decoded.unlisted === true ? { unlisted: true as const } : {}
  return kind === "launch"
    ? { kind: "terminal", displayName, ...subtitle, ...refs, launch: decoded.launch as Launch, ...link, ...parent, ...unlisted }
    : {
        kind: "conversation",
        displayName,
        ...subtitle,
        ...refs,
        conversation: conversationDetailsOf(decoded.conversation as ConversationSpawnDetails),
        ...link,
        ...parent,
        ...unlisted,
      }
}

/** One change to a station's agent override: the whole override (`null`
 *  clears it), or the ★'s model on the declared agent (`null` clears it). */
export type StationDefaultsChange =
  | { model: AgentModel | null }
  | { agent: AgentOverride | null }

const refuseConfigure = (detail: string): never => speakably(`stations.configureDefaults: ${detail}.`)

const expectDefaultModel = (model: unknown): AgentModel | null =>
  model === null ? null : decodeAgentModel(model, "model", refuseConfigure)

const expectAgentOverride = (agent: unknown): AgentOverride | null =>
  agent === null ? null : decodeAgentOverride(agent, "agent", refuseConfigure)

type OverrideChange = (station: StationRecord) => AgentOverride | undefined

const isEmptyOverride = (agent: AgentOverride): boolean => Object.keys(agent).length === 0

const agentOverrideOf = (agent: AgentOverride | null): OverrideChange => () =>
  agent === null || isEmptyOverride(agent) ? undefined : agent

/** The ★'s model sets the override's model on the declared agent: an
 *  override standing on another program gives way to it. */
const modelOverrideOf = (model: AgentModel | null): OverrideChange => (station) => {
  const standing = station.defaults?.agent ?? NO_AGENT_OVERRIDE
  const isOnDeclared = standing.program === undefined || standing.program === station.agent
  const declared: AgentOverride = station.agent === undefined ? {} : { program: station.agent }
  const kept: AgentOverride = isOnDeclared ? { ...declared, ...standing } : declared
  const { model: _replaced, ...rest } = kept
  const next = model === null ? rest : { ...rest, model }
  const isBareDeclaredPin = Object.keys(next).length === 1 && next.program !== undefined && next.program === station.agent
  return isEmptyOverride(next) || isBareDeclaredPin ? undefined : next
}

export type UserSessionVerbs = {
  spawnInto(
    stationId: string,
    input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; link?: SpawnLink; parent?: string }
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails; link?: SpawnLink; parent?: string },
  ): Promise<{ id: string }>
  revive(id: string, options?: SessionReviveOptions): Promise<void>
  move(id: string, stationId: string): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<{ deleted: number; skipped: number }>
  rename(id: string, identity: SessionIdentity): Promise<void>
  show(id: string): Promise<void>
  rest(id: string): Promise<void>
  /** How this session's desk was left (DK-08). The daemon keeps the string
   *  beside the session and hands it back on the next snapshot; it never
   *  looks inside. `null` forgets. */
  desk(id: string, desk: string | null): Promise<void>
  /** The user's card draw lands in the station slot (§5). */
  draw(id: string, card: unknown): Promise<void>
  /** The Session-history drawer's read: the archived records. */
  archived(): Array<{ stationId: string; id: string; displayName: string; subtitle?: string; refs?: SessionRef[] }>
  prompt(input: ConversationPromptInput): Promise<void>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  abort(id: string): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  /** The user's agent override on a station: what its new conversations
   *  wear under the spawn's own words. `null` clears what the change names. */
  configureStationDefaults(
    stationId: string,
    change: StationDefaultsChange,
  ): Promise<void>
  transcript: ConversationTranscriptReader
  agentInfo(input: { id: string; program?: string }): Promise<ConversationAgentInfoAnswer>
  programs(input: { id: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }, requesterSessionId?: string): Promise<ConversationAgentInfoAnswer>
  /** Every program a station's machine offers, for a session that does not
   *  exist yet (AG-03): the rows the start picker shows, with the station's
   *  declared agent as `currentProgram` — what a spawn that names no
   *  program starts on. */
  stationPrograms(input: { stationId: string }): Promise<ConversationProgramsAnswer>
  /** What a spawn on a station resolves against: its authored agent and
   *  what its machine offers. */
  stationAgents(input: { stationId: string }): StationAgents
}

export type AgentIdentity = {
  sessionId: string
  stationId: string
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
  /** The activation fence around each declaration evaluation. */
  sessionCapabilityGeneration?(stationId: string): string | undefined
  runSessionCapabilities?(stationId: string, session: {
    id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean
  }): Promise<readonly { resources: string[]; operations: string[] }[]>
  /** The issuer's authored answer on one call under its reviewed grant;
   *  throws when the issuer is not running or declares no review. */
  runGrantReview?(issuer: string, request: GrantReviewRequest): Promise<unknown>
  /** The destination's declared facts, when it is running. `agent` is the
   *  declared agent program's id: the default a new conversation starts on,
   *  never a wall a moving conversation must match. */
  declaredFacts(
    stationId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  /** The station's declared agent program object, for conversation spawns.
   *  Live from the activation — a conversation spawns only into a running
   *  station, and a revive re-runs the recorded launch without this. */
  agentProgram(stationId: string): AgentProgram | undefined
  /** Every program the station's machine offers — shipped, custom and the
   *  explicit `agent` alike — for the conversation provider read. Live from
   *  the activation; an empty list when the station is not running. */
  agentPrograms(stationId: string): readonly AgentProgram[]
  /** The station whose agent layers a station's sessions resolve by: a
   *  session-owned station's owner, whose programs it runs; any other
   *  station itself. Absent means itself. */
  resolvesAs?(stationId: string): string
  /** Opaque activation identity. A model read refuses without this seam;
   * older test ports may omit it, never the production station host. */
  catalogGeneration?(stationId: string): object | undefined
  /** A read created here is cancelled when its station activation retires. */
  catalogReadScope?(stationId: string, generation: object): DaemonScope | undefined
  /** Fire the destination's arrival (§6) — after the move commits. */
  runArrival(
    stationId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
  /** Whether this station's activation declares a `sessionLifecycle`
   *  section (§6). Spawn records the owner only when it does. */
  declaresSessionLifecycle(stationId: string): boolean
  /** The owner's `remove` hook: dispatched after terminal custody stops and
   *  before archive or delete commits. Resolves when the hook resolves. */
  runSessionRemoval(
    stationId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
  ): Promise<void>
  /** The owner's `restore` hook: dispatched before the archived record
   *  returns to the board. */
  runSessionRestore(
    stationId: string,
    session: { id: string; displayName: string },
  ): Promise<void>
  /** The station's declared `mail.relations` for one agent's send; a
   *  station that is not running or declares none answers no tags. */
  mailRelations(stationId: string, sender: string, recipient: string): readonly string[]
}

/** What the conversation host owes the session verbs (chat-surface §5):
 *  custody by session id, walls stay here. Wired like HostingPort so the
 *  two hosts share the writer without importing each other's insides. */
export type ConversationCustody = {
  spawnInto(
    stationId: string,
    input: {
      displayName: string
      program: AgentProgram
      prompt?: string
      cwd?: string
      env?: Record<string, string>
      skills?: Skills
      lifecycleOwner?: { stationId: string }
      /** Runs inside the record commit — the lease's recheck. */
      guard?: () => void
      /** The whiteboard shape the new session stands for (Q13), written in
       *  the record's own commit and taken back with it. */
      link?: SpawnLink
    },
  ): Promise<{ id: string }>
  /** Resume the conversation — with its program at hand when its station
   *  is running, so the launch is derived again with the program's resume. */
  revive(id: string, options?: ProgramAtHand & SessionReviveOptions): Promise<void>
  /** Archive's half: stop the child, keep the record, mark it resting. */
  rest(id: string): Promise<void>
  /** Permanent archive cleanup: transcript and per-session attachments. */
  deleteArchived(id: string, source: TranscriptSource): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      /** One of the program's declared modes. */
      mode?: string
      /** The words this prompt keeps in the sent history; null keeps none. */
      recall: string | null
    },
  ): Promise<void>
  /** Speak committed mail into a standing conversation: its own turn when
   *  the agent settled, its queued mode — or its steering mode, when asked —
   *  when one is running. */
  deliverMail(id: string, message: string, delivery: MessageDelivery): Promise<void>
  /** Whether the session's program declares a mode that steers a turn. */
  canSteer(id: string): boolean
  draft(id: string, draft: string): Promise<void>
  fork(id: string, cursor: string, options?: ProgramAtHand): Promise<ConversationForkAnswer>
  switchProgram(
    id: string,
    program: AgentProgram,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; source?: AgentProgram; targetModel?: { value: string } },
  ): Promise<void>
  abort(id: string): Promise<void>
  respond(
    id: string,
    requestId: string,
    answer: ConversationAnswer,
  ): Promise<void>
  configure(
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void },
  ): Promise<void>
  agentInfo(id: string): Promise<ConversationAgentInfoAnswer>
  /** Every program the session's owning station offers, judged by
   *  executable presence against the launch the record would run. */
  programs(id: string, programs: readonly AgentProgram[]): Promise<ConversationProgramsAnswer>
  /** The same judgement for a conversation not yet spawned (AG-03): each
   *  candidate against the launch a fresh session would run, with the
   *  station's declared agent as the current program. */
  stationPrograms(programs: readonly AgentProgram[], defaultProgram: string): Promise<ConversationProgramsAnswer>
  transcript(id: string): ConversationState | undefined
  /** The durable transcript off the program's own file, shaped by its
   *  transport (SDK-03 design §3), for resting reads. The transport is the
   *  program's when its station is running and declares the same program;
   *  without one — the station reloading, its file failing to load, its
   *  program changed, an archived record whose station is gone — the host
   *  answers through a transport it has seen for the record's program id,
   *  or reads empty. */
  readRestingTranscript(source: TranscriptSource, transport: ConversationTransport | undefined): Promise<ConversationRow[]>
}

export type AdapterRegistryUpdate = {
  readonly removeStationIds: readonly string[]
  readonly replacements: readonly {
    readonly stationId: string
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
  /** Requests (§5): the three verbs and the read between stations on this
   *  daemon, for every caller alike — scoped by identity, like mail. */
  requests: StationRequests
  /** Mail delivery: the daemon's own speaking of committed mail into its
   *  recipient. Exposed only so a caller can await what is in flight. */
  mailDelivery: MailDelivery
  /** Boards: the one patch, for every caller alike — scoped by identity in
   *  the same place mail is. */
  boards: SessionBoards
  /** Board comments: the person's drafts and sends, and every hand's
   *  replies and resolutions — scoped by identity beside the patch. */
  boardComments: BoardComments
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
  /** The station-scoped implementation the tend handle delegates to. */
  verbsFor(stationId: string, lease?: MutationLease): SessionVerbs
  /** The user's reach: every verb on every station (§5). */
  userVerbs(): UserSessionVerbs
  /** A gravestone's whole population comes home when its directory first
   *  evaluates: every session of `from` moves to `to` in one write. */
  moveAll(fromStationId: string, toStationId: string): Promise<void>
  /** Resolve a credential from the durable current document. Archived and
   *  superseded tokens have no identity. */
  resolveAgent(token: string): AgentIdentity | undefined
  /** An agent's current owner and liveness fence a matching durable grant. */
  resolveGrant(input: GrantUse): Promise<SessionGrant | undefined>
  agentGrants(sessionId: string, issuer: string): Promise<SessionGrant[]>
  ensureAgentCapabilities(sessionId: string, issuer: string): Promise<void>
  /** One exact admission and journal lifecycle for SDK calls and actions. */
  admitGrantedCall<T>(use: GrantUse & { input: unknown; for: "user" | "session" }, run: () => Promise<T>): Promise<T>
  /** One page of the calls made to a station's own actions, the person's and agents'. */
  readStationCalls(stationId: string, input?: GrantCallsInput): Promise<{ calls: StationCallSummary[]; next: string | null }>
  /** The person's own action call in the same journal lifecycle; without a journal it just runs. */
  recordPersonCall<T>(use: { operation: string; input: unknown }, run: () => Promise<T>): Promise<T>
  /** Resolve only a process-start credential that has not finished durable
   *  publication. This internal seam grants discovery, never mutation. */
  resolveStartingAgent(token: string): StartingAgentIdentity | undefined
  /** The direct reach routed from the daemon's final identity read. Each
   *  write rechecks the token against the current record. Current station is
   *  routing data for tools and actions, never self-write authority. */
  agentVerbs(sessionId: string, token: string): AgentSessionVerbs
  /** Hosting calls this at activation; the instance is remembered by
   *  Terminal.id too, so sessions outlive their station's code. */
  registerAdapter(stationId: string, terminal: Terminal): void
  unregisterAdapter(stationId: string): void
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
  scope: DaemonScope
  writer: StateWriter
  /** Daemon-owned authority for generic grants; absent in hosts that do not serve grants. */
  grantStore?: SessionGrantStore
  grantJournal?: GrantJournal
  socketPath: string
  /** `local` on the user's computer; canonical user@hostname on a remotely
   *  provisioned daemon. The launcher derives and pins it. */
  machineId?: string
  /** Stamps, the alive poll and archive-cleanup retries read and arm here. */
  clock: OwnerClock
  randomId: () => string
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
  /** The same pager used by the stream, so read cursors name that baseline. */
  conversationPager?: ReturnType<typeof createConversationPager>
  /** Where a failure with no caller left to reject into is spoken; the
   *  daemon log unless the owner hands in its own. */
  report?: Report
}): SessionHost => {
  const { writer, socketPath, randomId } = options
  if (options.grantStore !== undefined && options.grantJournal !== undefined) {
    options.grantJournal.indexIssuers(options.grantStore.identity)
  }
  const report = reporterOf(options.report)
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const timers = options.clock.timers
  const stamp = (): string => new Date(options.clock.now()).toISOString()
  let pollingStarted = false
  let drainMail = () => {}
  const startingAgents = new Map<
    string,
    {
      readonly identity: StartingAgentIdentity
      phase: "result" | "committing"
      settle(): void
    }
  >()
  const scope = options.scope.child(() => {
    // Parked waits end before any asynchronous retirement begins.
    drainMail()
    for (const starting of [...startingAgents.values()]) {
      if (starting.phase === "result") starting.settle()
    }
  })
  const catalogReads = new Map<string, { generation: object; read: ReturnType<typeof startRestingModelCatalogRead> }>()
  scope.own(() => {
    for (const active of catalogReads.values()) active.read.abort()
    catalogReads.clear()
  })
  const conversationPager = options.conversationPager ?? createConversationPager()
  const transcriptReads = new Set<Promise<unknown>>()
  let activeTranscriptReads = 0
  const waitingTranscriptReads: Array<() => void> = []
  let indexedSessionIds = new Set(writer.current().stations.flatMap(station => station.sessions.map(session => session.id)))
  const stopPruningPages = writer.subscribe(document => {
    const next = new Set(document.stations.flatMap(station => station.sessions.map(session => session.id)))
    for (const id of indexedSessionIds) if (!next.has(id)) conversationPager.forget(id)
    indexedSessionIds = next
  })
  scope.own(async () => {
    stopPruningPages()
    await Promise.allSettled([...transcriptReads])
    if (options.conversationPager === undefined) conversationPager.close()
  })
  const polling = scope.child()
  const terminalRuntime = createTerminalRuntime({
    scope,
    beforeDrain: () => polling.close(),
    timers,
    orphanCleanupCapacity: options.orphanCleanupCapacity,
    orphanCleanupMaxAttempts: options.orphanCleanupMaxAttempts,
    report,
  })
  const mail = createSessionMail({
    scope,
    writer,
    clock: options.clock,
    mintId: () => `msg-${randomId().slice(0, 13)}`,
    report,
    canSteer: (id) => conversationCustody !== undefined && conversationCustody.canSteer(id),
    relations: (stationId, sender, recipient) => hostingPort === undefined ? [] : hostingPort.mailRelations(stationId, sender, recipient),
  })
  const requests = createStationRequests({ scope, writer, clock: options.clock, mintId: () => `req_${randomId()}` })
  /* Getting a committed message to its recipient is the daemon's work, not
     the sender's (mail-delivery.ts). The closures run only after
     createSessionHost has finished installing the lifecycle below. */
  const mailDelivery = createMailDelivery({
    scope,
    writer,
    machineId,
    port: {
      revive: (id) => reviveSession(id),
      deliverMail: (id, message, delivery) => conversationsOr().deliverMail(id, message, delivery),
    },
  })
  drainMail = () => mail.drain()
  if (!scope.accepting) { mail.drain(); throw new Error("The daemon scope is closed.") }
  const boards = createSessionBoards({ writer, now: () => new Date(options.clock.now()) })
  const boardComments = createBoardComments({ writer, clock: options.clock,
    mintId: () => `bc-${randomId().replaceAll("-", "").slice(0, 12)}`,
    mintMessageId: () => `msg-${randomId().slice(0, 13)}`,
  })
  const presence = createBoardPresence({ scope, writer, clock: options.clock })
  let byStation = new Map<string, Terminal>()
  let byTerminalId = new Map<string, Terminal>()
  let hostingPort: HostingPort | undefined
  let conversationCustody: ConversationCustody | undefined
  const programAdapterPaths =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const inheritedPath = options.inheritedPath ?? process.env.PATH

  const assertProcessAdmissionOpen = (): void => {
    if (!scope.accepting) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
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

  /** Registry reach lasts only while a running station or durable session
   *  record can still name the adapter. In-flight calls retain their own
   *  local reference until completion. */
  const referencedTerminalIds = (
    document: StateDocument,
    stationAdapters: ReadonlyMap<string, Terminal>,
  ): Set<string> => {
    const referenced = new Set(
      [...stationAdapters.values()].map((terminal) => terminal.id),
    )
    for (const station of document.stations) {
      for (const session of station.sessions) referenced.add(session.terminal)
    }
    for (const entry of document.archived) {
      referenced.add(entry.session.terminal)
    }
    return referenced
  }

  const pruneAdapterRegistry = (): void => {
    const referenced = referencedTerminalIds(writer.current(), byStation)
    for (const terminalId of byTerminalId.keys()) {
      if (!referenced.has(terminalId)) byTerminalId.delete(terminalId)
    }
  }

  const prepareAdapterRegistry = (
    update: AdapterRegistryUpdate,
    document: StateDocument = writer.current(),
  ): PreparedAdapterRegistry => {
    const nextByStation = new Map(byStation)
    const nextByTerminalId = new Map(byTerminalId)
    for (const stationId of update.removeStationIds) {
      nextByStation.delete(stationId)
    }
    for (const replacement of update.replacements) {
      nextByStation.set(replacement.stationId, replacement.terminal)
      nextByTerminalId.set(replacement.terminal.id, replacement.terminal)
    }

    const referenced = referencedTerminalIds(document, nextByStation)
    for (const terminalId of nextByTerminalId.keys()) {
      if (!referenced.has(terminalId)) nextByTerminalId.delete(terminalId)
    }

    return {
      commit: () => {
        byStation = nextByStation
        byTerminalId = nextByTerminalId
      },
    }
  }

  /** The session and its owner, or the one refusal every verb answers alike. */
  const requireSession = (
    id: string,
  ): { stationId: string; session: SessionRecord } => {
    for (const station of writer.current().stations) {
      const session = station.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { stationId: station.id, session }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  /** §5's wall: a station reaches its own sessions and those standing in a
   *  station one of its own sessions owns; the user (no withinStationId)
   *  reaches every one. The clause is the verb's own law. */
  const requireOwnership = (
    id: string,
    ownerStationId: string,
    withinStationId: string | undefined,
    clause: string,
  ): void => {
    if (withinStationId !== undefined && ownerStationId !== withinStationId && !governsThroughOwner(writer.current(), ownerStationId, withinStationId)) {
      speakably(`The session "${id}" belongs to "${ownerStationId}" — ${clause}.`)
    }
  }

  const grantsOr = (): SessionGrantStore => options.grantStore ?? speakably("Session grants are unavailable on this daemon.")

  /** Mint, declaration, admission, revocation, and owner transitions share an order per session.
   * Slow authored providers for different sessions never block each other. */
  const grantTransitions = new Map<string, Promise<void>>()
  const withGrantTransition = <T>(sessionId: string, run: () => Promise<T>): Promise<T> => {
    const previous = grantTransitions.get(sessionId)
    let release!: () => void
    const current = new Promise<void>((resolve) => { release = resolve })
    grantTransitions.set(sessionId, current)
    const execute = async (): Promise<T> => {
      try { return await run() } finally {
        release()
        if (grantTransitions.get(sessionId) === current) grantTransitions.delete(sessionId)
      }
    }
    return previous === undefined ? execute() : previous.then(execute)
  }

  const withGrantTransitions = <T>(sessionIds: readonly string[], run: () => Promise<T>): Promise<T> =>
    [...new Set(sessionIds)].sort().reduceRight<() => Promise<T>>(
      (next, sessionId) => () => withGrantTransition(sessionId, next), run)()

  /** Bulk rehome is exceptional: pause only the departing station's new
   * mints/declarations while its whole, changing population is fenced. */
  const stationMoves = new Map<string, Promise<void>>()
  const afterStationMove = <T>(stationId: string, run: () => Promise<T>): Promise<T> => {
    const moving = stationMoves.get(stationId)
    return moving === undefined ? run() : moving.then(run)
  }
  const withStationMove = <T>(stationId: string, run: () => Promise<T>): Promise<T> => {
    const previous = stationMoves.get(stationId)
    let release!: () => void
    const current = new Promise<void>((resolve) => { release = resolve })
    stationMoves.set(stationId, current)
    const execute = async (): Promise<T> => {
      if (previous !== undefined) await previous
      try { return await run() } finally {
        release()
        if (stationMoves.get(stationId) === current) stationMoves.delete(stationId)
      }
    }
    return execute()
  }

  const exactScopeFingerprint = (scopes: readonly { resources: readonly string[]; operations: readonly string[] }[]): string =>
    JSON.stringify(scopes.map((scope) => ({
      resources: [...scope.resources].sort(), operations: [...scope.operations].sort(),
    })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))))

  const validScopeLabels = (labels: unknown): labels is string[] =>
    Array.isArray(labels) && labels.length > 0 && labels.length <= 128 &&
    labels.every((label) => typeof label === "string" && label.length > 0 && label.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(label)) &&
    new Set(labels).size === labels.length

  const ensureAgentCapabilities = (sessionId: string, issuer: string): Promise<void> => afterStationMove(issuer, () => withGrantTransition(sessionId, async () => {
    const port = hostingPort
    if (port?.sessionCapabilityGeneration === undefined || port.runSessionCapabilities === undefined) return
    const current = requireSession(sessionId)
    if (current.stationId !== issuer || !current.session.alive) speakably("The Tend session credential cannot reach that procedure.")
    const summary = {
      id: sessionId, displayName: current.session.displayName, alive: current.session.alive,
      ...(current.session.subtitle === undefined ? {} : { subtitle: current.session.subtitle }),
      ...(current.session.refs === undefined ? {} : { refs: cloneRefs(current.session.refs) }),
    }
    const generation = port.sessionCapabilityGeneration(issuer)
    if (generation === undefined) speakably(`The station "${issuer}" is not running for session capabilities.`)
    const scopes = await port.runSessionCapabilities(issuer, summary)
    if (!Array.isArray(scopes) || scopes.length > 128 || scopes.some((scope) =>
      scope === null || typeof scope !== "object" || Array.isArray(scope) ||
      Object.keys(scope).sort().join(",") !== "operations,resources" ||
      !validScopeLabels(scope.operations) || !validScopeLabels(scope.resources))) {
      speakably("The sessionCapabilities declaration is invalid.")
    }
    const fresh = requireSession(sessionId)
    const stillDeclared = port.sessionCapabilityGeneration(issuer)
    if (fresh.stationId !== issuer || fresh.session.token !== current.session.token || !fresh.session.alive ||
      stillDeclared !== generation) {
      speakably("The session capability owner changed during declaration.")
    }
    const store = options.grantStore
    if (store === undefined && scopes.length > 0) grantsOr()
    if (store !== undefined) {
      const managed = (await store.list()).filter((grant) =>
        grant.sessionId === sessionId && grant.issuer === issuer && grant.for === "session" &&
        grant.state === "active" && grant.epoch.startsWith("declared:"))
      if (exactScopeFingerprint(managed) !== exactScopeFingerprint(scopes)) {
        for (const grant of managed) {
          await store.revoke({ issuer, id: grant.id })
        }
        for (const scope of scopes) {
          await store.mint({ issuer, sessionId, for: "session", resources: [...scope.resources],
            operations: [...scope.operations], epoch: `declared:${randomId()}` })
        }
      }
    }
  }))

  const resolveCurrentGrant = async (use: GrantUse): Promise<SessionGrant | undefined> => {
    const owner = writer.current().stations.find((station) => station.sessions.some((session) =>
      session.id === use.sessionId && session.alive))
    if (owner?.id !== use.issuer) return undefined
    return options.grantStore?.resolve(use)
  }

  /** Runs outside the session's grant order: a reviewer may mint or
   *  revoke, and a slow one must not hold other admissions. */
  const reviewGrantCall = async (grant: SessionGrant, use: GrantUse & { input: unknown }): Promise<GrantCallReview> => {
    const port = hostingPort
    if (port?.runGrantReview === undefined) return { verdict: "failed", reason: `The station "${use.issuer}" cannot review calls on this daemon.` }
    const pending = Promise.resolve().then(() => port.runGrantReview!(use.issuer, {
      grant: { id: grant.id, epoch: grant.epoch, resources: [...grant.resources], operations: [...grant.operations] },
      call: { sessionId: use.sessionId, operation: use.operation, resource: use.resource, input: use.input },
    }))
    pending.catch(() => undefined)
    const timeout = new Error(GRANT_REVIEW_TIMEOUT_MESSAGE)
    try {
      return verdictOf(await withDeadline(pending, { ms: GRANT_REVIEW_TIMEOUT_MS, timers, expired: () => { throw timeout } }))
    } catch (error) {
      return { verdict: "failed", reason: clampReviewReason(error instanceof Error ? error.message : String(error)) }
    }
  }

  const admitGrantedCall = async <T>(
    use: GrantUse & { input: unknown; for: "user" | "session" },
    run: () => Promise<T>,
  ): Promise<T> => {
    await ensureAgentCapabilities(use.sessionId, use.issuer)
    const journalOr = (): GrantJournal => options.grantJournal ?? speakably("The grant invocation journal is unavailable on this daemon.")
    const admission = (grant: SessionGrant) => ({ grantId: grant.id, sessionId: use.sessionId,
      operation: use.operation, resource: use.resource, input: use.input, at: stamp() })
    const admitReviewed = async (reviewed: SessionGrant): Promise<GrantCall> => {
      const review = await reviewGrantCall(reviewed, use)
      const call = await withGrantTransition(use.sessionId, async () => {
        const grant = await resolveCurrentGrant(use)
        if (grant?.id !== reviewed.id) speakably("The Tend session credential has no current grant for that procedure.")
        return journalOr().admit({ ...admission(grant), review }, review.verdict === "allowed" ? "admitted" : "refused")
      })
      if (review.verdict !== "allowed") speakably(reviewRefusal(use.operation, review))
      return call
    }
    const resolved = await withGrantTransition(use.sessionId, async () => {
      const grant = await resolveCurrentGrant(use)
      if (grant === undefined) speakably("The Tend session credential has no current grant for that procedure.")
      if (grant.review !== undefined) return { reviewed: grant }
      return { call: await journalOr().admit(admission(grant)) }
    })
    const call = resolved.reviewed === undefined ? resolved.call : await admitReviewed(resolved.reviewed)
    return finishing(journalOr(), call.id, run)
  }

  const finishing = async <T>(journal: GrantJournal, id: string, run: () => Promise<T>): Promise<T> => {
    try {
      const result = await run()
      await journal.finish(id, "succeeded")
      return result
    } catch (error) {
      await journal.finish(id, "unknown")
      throw error
    }
  }

  const recordPersonCall = async <T>(use: { operation: string; input: unknown }, run: () => Promise<T>): Promise<T> => {
    const journal = options.grantJournal
    if (journal === undefined) return run()
    const call = await journal.admitPerson({ operation: use.operation, input: use.input, at: stamp() })
    return finishing(journal, call.id, run)
  }

  const mintGrant = async (stationId: string, input: GrantMintInput, lease?: MutationLease) => {
    const decoded = decodeTendToolInput("grants.mint", input)
    const mint: GrantMintInput = {
      sessionId: decoded.sessionId as string,
      for: decoded.for as "user" | "session",
      resources: [...(decoded.resources as string[])],
      operations: [...(decoded.operations as string[])],
      epoch: decoded.epoch as string,
      ...(decoded.review === "issuer" ? { review: "issuer" as const } : {}),
    }
    return afterStationMove(stationId, () => withGrantTransition(mint.sessionId, async () => {
      lease?.assertLive()
      const owner = requireSession(mint.sessionId)
      requireOwnership(mint.sessionId, owner.stationId, stationId, "grants are issued by the session's owning station")
      const store = grantsOr()
      const grant = await store.mint({ ...mint, issuer: stationId })
      try {
        lease?.assertLive()
        const current = requireSession(mint.sessionId)
        requireOwnership(mint.sessionId, current.stationId, stationId, "grants are issued by the session's owning station")
      } catch (error) {
        await store.revoke({ issuer: stationId, id: grant.id })
        throw error
      }
      return grant
    }))
  }

  const readGrantCalls = async (stationId: string, input: GrantCallsInput = {}, lease?: MutationLease) => {
    lease?.assertLive()
    const decoded = decodeTendToolInput("grants.calls", input)
    const journal = options.grantJournal ?? speakably("The grant invocation journal is unavailable on this daemon.")
    const limit = grantCallPageSize(decoded.limit as number | undefined)
    const page = await journal.issuerPage(stationId, decoded.after as string | undefined, limit)
    lease?.assertLive()
    return { calls: projectGrantCallPage(page.calls, stationId, grantsOr().identity), next: page.next }
  }

  const readStationCalls = async (stationId: string, input: GrantCallsInput = {}) => {
    const decoded = decodeTendToolInput("grants.calls", input)
    const journal = options.grantJournal ?? speakably("The grant invocation journal is unavailable on this daemon.")
    const page = await journal.stationPage(stationId, decoded.after as string | undefined, grantCallPageSize(decoded.limit as number | undefined))
    return { calls: page.calls.map(stationCallSummaryOf), next: page.next }
  }

  /** The one wider door: a station also reaches the sessions of a station
   *  one of its own sessions owns (`ownerSessionId`). Judged against the
   *  document handed in — the precheck's current one, then the exact
   *  document the commit accepts — so a stale owner cannot win. */
  const governsThroughOwner = (
    document: StateDocument,
    ownerStationId: string,
    withinStationId: string,
  ): boolean => {
    const owned = document.stations.find((station) => station.id === ownerStationId)
    const acting = document.stations.find((station) => station.id === withinStationId)
    return (
      owned?.ownerSessionId !== undefined &&
      acting !== undefined &&
      acting.sessions.some((session) => session.id === owned.ownerSessionId)
    )
  }

  const requireMoveAuthority = (
    document: StateDocument,
    id: string,
    ownerStationId: string,
    withinStationId: string | undefined,
    refusal: string,
  ): void => {
    if (
      withinStationId === undefined ||
      ownerStationId === withinStationId ||
      governsThroughOwner(document, ownerStationId, withinStationId)
    ) {
      return
    }
    speakably(refusal)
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

  /** Archive judges one notch wider: its own adapter.kill races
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
   *  commit, one implementation so the two can never disagree. A terminal
   *  session's home is its machine and terminal (chat-surface §5). A
   *  conversation's is its machine alone: it moves as it is, keeping the
   *  program it runs — the destination's declared agent is only the default
   *  for the conversations it starts (Brian, 2026-09-23). It is refused
   *  only where it could not run: a destination whose machine offers no
   *  program by its id. */
  const requireLikeHomes = (
    id: string,
    session: SessionRecord,
    targetStationId: string,
    destination: { machine: string; terminal: string; agent?: string },
  ): void => {
    if (session.run?.kind === "conversation") {
      const run = session.run
      if (destination.machine !== session.machine) {
        speakably(
          `The session "${id}" is a conversation on ${session.machine}; ` +
            `"${targetStationId}" declares ${destination.machine} — ` +
            `a conversation moves only between stations declaring the same machine.`,
        )
      }
      const offered = hostingPort?.agentPrograms(targetStationId) ?? []
      if (!offered.some((program) => program.id === run.program)) {
        speakably(
          `The session "${id}" is a conversation on ${programLabelOf(run)}; ` +
            `"${targetStationId}" offers no program "${run.program}", so it could not run there. ` +
            `Switch its program first, or move it to a station that offers it.`,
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
          `"${targetStationId}" declares ${destination.machine}/${destination.terminal} — ` +
          `a move is legal only between stations declaring the same machine and terminal.`,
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
  ): { stationId: string; session: SessionRecord } => {
    for (const station of document.stations) {
      const session = station.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { stationId: station.id, session }
    }
    return speakably(refusal)
  }

  /** The session as it stands at commit — refused unless it still wears the
   *  incarnation the caller judged before awaiting external work. `matches`
   *  is the verb's CAS width over {terminalSessionId, alive}: revive demands
   *  both exactly; archive tolerates the one convergent drift; move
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
  ): { stationId: string; session: SessionRecord } => {
    const found = requireSessionAtCommit(document, id, refusal)
    if (!matches(found.session, expected)) speakably(refusal)
    return found
  }

  const adapterFor = (
    stationId: string,
    terminalId: string,
  ): Terminal | undefined => {
    /* The station's registered adapter answers only for sessions recorded
       in ITS universe: a station reloaded onto a different terminal must
       not answer its old sessions' verbs from the wrong one — the recorded
       Terminal.id is the arbiter, the instance registry just the reach. */
    const stationAdapter = byStation.get(stationId)
    if (stationAdapter?.id === terminalId) return stationAdapter
    return byTerminalId.get(terminalId)
  }

  const mintToken = (): string => randomId().replaceAll("-", "")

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

  /** The program a record was spawned on, live from its station's
   *  activation when the station runs and still declares the same program
   *  — what a revive, a fork or a resting read hands the conversation host
   *  so the launch and the transcript follow the program's own word. */
  const programAtHand = (stationId: string, programId: string): ProgramAtHand => {
    const catalog = hostingPort?.agentPrograms?.(stationId)
    if (catalog !== undefined) {
      const matching = catalog.find((candidate) => candidate.id === programId)
      return matching === undefined ? {} : { program: matching }
    }
    const program = hostingPort?.agentProgram(stationId)
    return program !== undefined && program.id === programId ? { program } : {}
  }

  /** The refusal for a conversation in a station that declares no agent. */
  const noAgentProgram = (stationId: string): string =>
    `The station "${stationId}" declares no agent program — a conversation needs one: machine: local({ terminal, agent: pi() }).`

  /** The machine's catalog, and the declared agent even where the catalog
   *  lacks it — a gravestone's repair program. */
  const offeredPrograms = (stationId: string): readonly AgentProgram[] =>
    offeredProgramsOf(hostingPort?.agentProgram(stationId), hostingPort?.agentPrograms?.(stationId) ?? [])

  /** A session-owned station resolves as its owner: the owner's override
   *  is the layer, as the owner's machine is the catalog. */
  const stationAgents = (input: { stationId: string }): StationAgents =>
    stationAgentsOf(
      hostingPort?.resolvesAs?.(input.stationId) ?? input.stationId,
      hostingPort?.agentProgram(input.stationId),
      hostingPort?.agentPrograms?.(input.stationId) ?? [],
    )

  /** The one resolution a conversation that does not exist yet is judged
   *  by: the spawn's words over the station's layers. */
  const stationChoiceOf = (stationId: string, explicit: AgentOverride): AgentChoice =>
    resolveStationChoice(writer.current(), stationAgents({ stationId }), explicit) ?? speakably(noAgentProgram(stationId))

  const programNamed = (stationId: string, programId: string): AgentProgram | undefined => {
    const catalog = hostingPort?.agentPrograms?.(stationId)
    if (catalog !== undefined) {
      return catalog.find((candidate) => candidate.id === programId)
    }
    const program = hostingPort?.agentProgram(stationId)
    return program !== undefined && program.id === programId ? program : undefined
  }

  /** The wall every conversation verb shares: the session exists, the caller
   *  reaches it, and it is a conversation. */
  const requireOwnedConversation = (
    id: string,
    withinStationId: string | undefined,
    clause: string,
  ): {
    stationId: string
    session: SessionRecord
    run: Extract<RunRecord, { kind: "conversation" }>
  } => {
    const found = requireSession(id)
    requireOwnership(id, found.stationId, withinStationId, clause)
    if (found.session.run?.kind !== "conversation") {
      speakably(`The session "${id}" is not a conversation.`)
    }
    return { ...found, run: found.session.run }
  }

  const advanceInputRevision = async (
    id: string,
    withinStationId: string | undefined,
    clause: string,
    admission: PromptAdmission = {},
  ): Promise<boolean> => {
    let admitted = true
    await writer.writeIfChanged((document) => {
      admitted = true
      const station = document.stations.find(candidate =>
        candidate.sessions.some(session => session.id === id))
      if (station === undefined) speakably(`The session "${id}" does not exist.`)
      requireOwnership(id, station.id, withinStationId, clause)
      const session = station.sessions.find(candidate => candidate.id === id)!
      if (session.run?.kind !== "conversation") speakably(`The session "${id}" is not a conversation.`)
      const { request, expectedInputRevision } = admission
      const previous = request === undefined ? undefined : session.promptRequests?.find(entry => entry.key === request.key)
      if (previous !== undefined) {
        if (previous.digest !== request!.digest) speakably("The sessions.prompt request changed on retry.")
        admitted = false
        return undefined
      }
      requireExpectedRevision(session, expectedInputRevision)
      const current = session.inputRevision ?? 0
      if (current >= Number.MAX_SAFE_INTEGER) {
        speakably(`The session "${id}" input revision cannot advance further.`)
      }
      const remembered = request === undefined
        ? {}
        : { promptRequests: [...(session.promptRequests ?? []), request].slice(-PROMPT_REQUESTS_KEPT) }
      return {
        ...document,
        stations: document.stations.map(candidate => candidate.id === station.id
          ? { ...candidate, sessions: candidate.sessions.map(held => held.id === id
            ? { ...held, inputRevision: current + 1, ...remembered }
            : held) }
          : candidate),
      }
    })
    return admitted
  }

  /** A refused prompt was never said, so its request id is free again; the
   *  revision it advanced stays advanced (§5, input admission). */
  const forgetPromptRequest = async (id: string, key: string): Promise<void> => {
    await writer.writeIfChanged((document) => {
      const holds = document.stations.some(station => station.sessions.some(session =>
        session.id === id && session.promptRequests?.some(entry => entry.key === key) === true))
      if (!holds) return undefined
      return {
        ...document,
        stations: document.stations.map(station => ({
          ...station,
          sessions: station.sessions.map(session => session.id === id
            ? { ...session, promptRequests: (session.promptRequests ?? []).filter(entry => entry.key !== key) }
            : session),
        })),
      }
    })
  }

  const conversationPrompt = async (
    input: ConversationPromptInput,
    withinStationId?: string,
  ): Promise<void> => {
    const clause = "a station prompts only its own sessions"
    requireOwnedConversation(
      input.id,
      withinStationId,
      clause,
    )
    const admission = promptAdmissionOf(input, withinStationId)
    const admitted = await advanceInputRevision(input.id, withinStationId, clause, admission)
    if (!admitted) return
    try {
      await conversationsOr().prompt(input.id, {
        message: input.message,
        ...(input.attachments === undefined
          ? {}
          : { attachments: input.attachments }),
        ...(input.mode === undefined ? {} : { mode: input.mode }),
        recall: input.recall,
      })
    } catch (error) {
      if (admission.request !== undefined) await forgetPromptRequest(input.id, admission.request.key)
      throw error
    }
  }

  const conversationDraft = async (
    input: ConversationDraftInput,
    withinStationId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      input.id,
      withinStationId,
      "a station edits only its own sessions' drafts",
    )
    await conversationsOr().draft(input.id, input.draft)
  }

  const conversationFork = async (
    input: ConversationForkInput,
    withinStationId?: string,
  ): Promise<ConversationForkAnswer> => {
    requireOwnedConversation(
      input.id,
      withinStationId,
      "a station forks only its own sessions",
    )
    const found = requireOwnedConversation(input.id, withinStationId, "a station forks only its own sessions")
    return conversationsOr().fork(input.id, input.entryId, programAtHand(found.stationId, found.run.program))
  }

  const conversationAbort = async (
    id: string,
    withinStationId?: string,
  ): Promise<void> => {
    requireOwnedConversation(
      id,
      withinStationId,
      "a station aborts only its own sessions",
    )
    await conversationsOr().abort(id)
  }

/** The desk's closed answer, checked at the wire: exactly one of its
 *  shapes, with the fields that shape carries. A group names one leaf per
 *  question and never nests; a leaf is never a cancel — the whole group
 *  carries its own `cancelled`. */
const decodeLeafAnswer = (value: unknown): ConversationQuestionAnswer => {
  const REFUSAL = 'A question answer is exactly one of: {kind:"choice", value}, {kind:"choices", values}, or {kind:"text", text}.'
  if (typeof value !== "object" || value === null || Array.isArray(value)) speakably(REFUSAL)
  const answer = value as Record<string, unknown>
  if (answer.kind === "choice" && Object.keys(answer).sort().join(",") === "kind,value" && typeof answer.value === "string") {
    return { kind: "choice", value: answer.value }
  }
  if (answer.kind === "choices" && Object.keys(answer).sort().join(",") === "kind,values" && Array.isArray(answer.values) && answer.values.length > 0 && answer.values.every((entry) => typeof entry === "string" && entry !== "")) {
    return { kind: "choices", values: answer.values as string[] }
  }
  if (answer.kind === "text" && Object.keys(answer).sort().join(",") === "kind,text" && typeof answer.text === "string") {
    return { kind: "text", text: answer.text }
  }
  return speakably(REFUSAL)
}

const decodeAnswer = (value: unknown): ConversationAnswer => {
  const REFUSAL = 'A dialog answer is exactly one of: {kind:"choice", value}, {kind:"choices", values}, {kind:"text", text}, {kind:"cancelled"}, or {kind:"answers", answers}.'
  if (typeof value !== "object" || value === null || Array.isArray(value)) speakably(REFUSAL)
  const answer = value as Record<string, unknown>
  const keys = Object.keys(answer).sort().join(",")
  if (answer.kind === "choice" || answer.kind === "choices" || answer.kind === "text") return decodeLeafAnswer(value)
  if (answer.kind === "cancelled" && keys === "kind") return { kind: "cancelled" }
  /* The keys are compared sorted, as every shape above is. */
  if (answer.kind === "answers" && keys === "answers,kind" && Array.isArray(answer.answers)) {
    const answers = answer.answers.map((entry) => {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) speakably(REFUSAL)
      const record = entry as Record<string, unknown>
      if (Object.keys(record).sort().join(",") !== "answer,questionId") speakably(REFUSAL)
      if (typeof record.questionId !== "string" || record.questionId === "") speakably(REFUSAL)
      return { questionId: record.questionId, answer: decodeLeafAnswer(record.answer) }
    })
    return { kind: "answers", answers }
  }
  return speakably(REFUSAL)
}

  const conversationRespond = async (
    input: ConversationRespondInput,
    withinStationId?: string,
  ): Promise<void> => {
    const clause = "a station answers only its own sessions' dialogs"
    requireOwnedConversation(
      input.id,
      withinStationId,
      clause,
    )
    const answer = decodeAnswer(input.answer)
    await advanceInputRevision(input.id, withinStationId, clause)
    await conversationsOr().respond(
      input.id,
      input.requestId,
      answer,
    )
  }

  const conversationConfigure = async (
    input: ConversationConfigureInput,
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const found = requireOwnedConversation(
      input.id,
      withinStationId,
      "a station configures only its own sessions",
    )
    /* Decision D2: exactly one change per call, so a stored invocation
       answer always corresponds to one gesture — the shape says so. */
    if (typeof input.setting !== "string" || input.setting === "") {
      speakably("sessions.configure takes the id of one setting the program described.")
    }
    if (input.value !== undefined && input.value !== null && typeof input.value !== "string") {
      speakably("A setting's value is a string, or null for an action.")
    }
    if (input.targetModel !== undefined) {
      if (input.setting !== "program") speakably("A target model may accompany only a program switch.")
      const target = input.targetModel
      if (typeof target !== "object" || target === null || Array.isArray(target) ||
          Object.keys(target).some(key => key !== "value") ||
          typeof target.value !== "string" || target.value.length === 0 || target.value.length > 4096) {
        speakably("A target model needs one exact model value.")
      }
    }
    if (input.setting === "program") {
      const programId = input.value
      if (typeof programId !== "string" || programId === "") {
        speakably("A program switch names the id of one program the station offers.")
      }
      const program = programNamed(found.stationId, programId)
      if (program === undefined) {
        speakably(`The station does not offer a program "${programId}".`)
      }
      if (input.targetModel !== undefined && found.run.program === programId) {
        const standing = found.run.configured?.model
        if (standing !== undefined && modelValueOf(standing) === input.targetModel.value) return
        speakably("The conversation already runs that program; configure its model directly.")
      }
      await conversationsOr().switchProgram(input.id, program, {
        ...(input.targetModel === undefined ? {} : { targetModel: input.targetModel }),
        guard: (_record, ownerStationId) => {
          lease?.assertLive()
          requireOwnership(
            input.id,
            ownerStationId,
            withinStationId,
            "a station configures only its own sessions",
          )
        },
        /* The program the record runs now, from the same catalog: what
           reads a resting history, revives a source whose history lives
           inside it, and tells a legacy launch's authored environment from
           its program's. Absent, the switch still moves the conversation. */
        ...(() => {
          const source = programAtHand(found.stationId, found.run.program).program
          return source === undefined ? {} : { source }
        })(),
      })
      return
    }
    await conversationsOr().configure(
      input.id,
      { setting: input.setting, value: input.value ?? null },
      {
        guard: (_record, ownerStationId) => {
          lease?.assertLive()
          requireOwnership(
            input.id,
            ownerStationId,
            withinStationId,
            "a station configures only its own sessions",
          )
        },
      },
    )
  }

  const conversationTranscript = (
    input: ConversationTranscriptInput,
    withinStationId?: string,
  ): Promise<ConversationTranscriptAnswer | ConversationContentAnswer> => {
    if (!scope.accepting) return Promise.reject(new Error("The session host is closed."))
    if (waitingTranscriptReads.length >= CONVERSATION_MAX_QUEUED_READS) {
      return Promise.reject(new ConversationReadFailure("resource-busy", "Conversation reads are busy. Retry after the current reads finish."))
    }
    const admission = activeTranscriptReads < CONVERSATION_MAX_PARALLEL_READS
      ? (activeTranscriptReads++, undefined)
      : new Promise<void>(resolve => waitingTranscriptReads.push(resolve))
    const work = (async (): Promise<ConversationTranscriptAnswer | ConversationContentAnswer> => {
      if (admission) await admission
      try {
      if (!scope.accepting) throw new Error("The session host is closed.")
      decodeTendToolInput("sessions.transcript", input)
      const { run } = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
      const { stationId } = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
      let source = conversationCustody?.transcript(input.id)
      let held = source !== undefined
      let restingStatus: ConversationStatus | undefined
      let restingModel: string | undefined
      let restingEffort: string | undefined
      if (source === undefined) {
        // No child or model call: authoritative history is on the existing file,
        // shaped by the program's transport (SDK-03 design §3).
        const rows = conversationCustody === undefined
          ? []
          : await conversationCustody.readRestingTranscript(run, programAtHand(stationId, run.program).program?.transport)
        if (!scope.accepting) throw new Error("The session host is closed.")
        const current = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions").run
        // A revive can win while the disk read is in flight. Its live state is
        // authoritative; an unrelated file/epoch may never inherit old rows.
        source = conversationCustody?.transcript(input.id)
        held = source !== undefined
        if (source === undefined) {
          if (current.stateDir !== run.stateDir || current.sessionFile !== run.sessionFile || current.summary.epoch !== run.summary.epoch) {
            throw new ConversationReadFailure("stale-cursor", "The conversation changed while history was loading. Refresh this view.")
          }
          source = {
            ...withItems(initialConversationState(current.summary.epoch, current.draft ?? "", [], current.sent), rows),
            revision: current.summary.revision,
            status: baseStatusOf(current.summary.status),
          }
          restingStatus = current.summary.status
          restingModel = current.summary.model
          restingEffort = current.summary.thinkingLevel
        }
      }
      /* A resting record's glance facts stand in for the description a
         standing program would give: the model and the effort it wore, as
         the reserved settings, each a text setting holding the label the
         glance kept (the record knows no value or option list — a resting
         card wears its facts and offers no picker). Never as chips: a chip
         is the program's own words and is matched on by nothing. */
      const restingSettings = [
        ...(restingModel === undefined ? [] : [{ id: "model", label: "Model", kind: "text" as const, value: restingModel }]),
        ...(restingEffort === undefined ? [] : [{ id: "effort", label: "Effort", kind: "text" as const, value: restingEffort }]),
      ]
      const result = conversationPager.read(
        input.id,
        restingSettings.length === 0 ? source : { ...source, program: { ...source.program, settings: restingSettings } },
        input,
      )
      if ("kind" in result) return result
      const { progressInterrupted: _mark, ...state } = result
      return { ...state, status: restingStatus ?? summarizeConversation(source).status, held }
      } finally {
        const next = waitingTranscriptReads.shift()
        if (next) next()
        else activeTranscriptReads--
      }
    })()
    transcriptReads.add(work)
    void work.then(() => transcriptReads.delete(work), () => transcriptReads.delete(work))
    return work
  }

  const conversationAgentInfo = async (
    input: { id: string; program?: string },
    withinStationId?: string,
  ): Promise<ConversationAgentInfoAnswer> => {
    const found = requireOwnedConversation(
      input.id,
      withinStationId,
      "a station reads only its own sessions",
    )
    const run = found.session.run
    if (input.program !== undefined) {
      if (typeof input.program !== "string" || input.program.length === 0) speakably("A program catalog read needs a program id.")
      const program = programNamed(found.stationId, input.program)
      if (program === undefined) speakably(`The station does not offer a program "${input.program}".`)
      const generation = hostingPort?.catalogGeneration?.(found.stationId)
      const station = writer.current().stations.find(candidate => candidate.id === found.stationId)
      const live = station?.sessions.find(candidate => candidate.alive && candidate.run?.kind === "conversation" && candidate.run.program === program.id)
      if (live !== undefined) {
        let info: ConversationAgentInfoAnswer | undefined
        try {
          info = await conversationsOr().agentInfo(live.id)
        } catch { /* A failed live read cannot lend another program's routes. */ }
        if (info !== undefined) {
          const current = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
          const liveNow = writer.current().stations.find(candidate => candidate.id === found.stationId)?.sessions.find(candidate => candidate.id === live.id)
          if (!scope.accepting || current.stationId !== found.stationId || generation === undefined ||
            hostingPort?.catalogGeneration?.(found.stationId) !== generation ||
            (hostingPort?.catalogReadScope !== undefined && hostingPort.catalogReadScope(found.stationId, generation) === undefined) ||
            programNamed(found.stationId, program.id) === undefined ||
            !liveNow?.alive || liveNow.run?.kind !== "conversation" || liveNow.run.program !== program.id) {
            speakably("The model catalog changed while reading; retry shortly.")
          }
          const description = conversationsOr().transcript(live.id)?.program
          const model = description === undefined ? undefined : settingOf(description, RESERVED_SETTINGS.model)
          if (model?.kind === "choice") {
            const models = publicModelChoices(model.options, info.models)
            const rawLevels = isRecord(info.thinkingLevels) ? info.thinkingLevels.levels : undefined
            const levels = Array.isArray(rawLevels) ? rawLevels.filter(level => typeof level === "string" && level.length > 0 && level.length <= 80 && !/[\x00-\x1f\x7f]/.test(level)).slice(0, 64) : []
            if (models.length > 0) return {
              status: "ok", sourceProgram: program.id, sourceSessionId: live.id,
              commands: { commands: [] }, models: { models }, thinkingLevels: { levels }, stats: null,
            }
          }
        }
      }
      const answer = await authoredProgramModels(found.stationId, program, generation)
      const current = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
      if (!scope.accepting || current.stationId !== found.stationId || hostingPort?.catalogGeneration?.(found.stationId) !== generation ||
        (generation !== undefined && hostingPort?.catalogReadScope !== undefined && hostingPort.catalogReadScope(found.stationId, generation) === undefined) ||
        programNamed(found.stationId, program.id) === undefined) {
        speakably("The model catalog changed while reading; retry shortly.")
      }
      return answer
    }
    if (!found.session.alive && run?.kind === "conversation") {
      const program = hostingPort?.agentPrograms(found.stationId)?.find((candidate) => candidate.id === run.program)
      if (program?.modelCatalog !== undefined) {
        const generation = hostingPort?.catalogGeneration?.(found.stationId)
        if (generation === undefined) throw new Error("The model catalog is unavailable; retry shortly.")
        const answer = await readProgramCatalog(found.stationId, program, generation, false)
        const current = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
        if (!scope.accepting || current.stationId !== found.stationId || hostingPort?.catalogGeneration?.(found.stationId) !== generation ||
          (hostingPort?.catalogReadScope !== undefined && hostingPort.catalogReadScope(found.stationId, generation) === undefined) ||
          programNamed(found.stationId, program.id) === undefined) {
          speakably("The model catalog changed while reading; retry shortly.")
        }
        return answer
      }
    }
    return conversationsOr().agentInfo(input.id)
  }

  const readProgramCatalog = (
    stationId: string, program: AgentProgram, generation: object, includeMetadata: boolean,
  ): Promise<ConversationAgentInfoAnswer> => {
    if (!scope.accepting || program.modelCatalog === undefined) throw new Error("The model catalog is unavailable; retry shortly.")
    const key = `${stationId}\0${program.id}`
    let active = catalogReads.get(key)
    if (active !== undefined && active.generation !== generation) {
      active.read.abort()
      if (!active.read.released()) throw new Error("The model catalog is unavailable; retry shortly.")
      catalogReads.delete(key)
      active = undefined
    }
    if (active === undefined) {
      const owner = hostingPort?.catalogReadScope?.(stationId, generation)
      if (hostingPort?.catalogReadScope !== undefined && owner === undefined) throw new Error("The model catalog is unavailable; retry shortly.")
      active = { generation, read: startRestingModelCatalogRead(owner ?? scope, program.modelCatalog, timers, report) }
      catalogReads.set(key, active)
      const held = active
      void held.read.settled.then(
        () => { if (catalogReads.get(key) === held) catalogReads.delete(key) },
        error => report("[tend] model catalog read cleanup failed:", messageOf(error)),
      )
    }
    return active.read.read(includeMetadata)
  }

  const authoredProgramModels = async (stationId: string, program: AgentProgram, generation?: object): Promise<ConversationAgentInfoAnswer> => {
    const unavailable = (): ConversationAgentInfoAnswer => ({
      status: "unavailable", sourceProgram: program.id,
      message: `No model catalog is available for ${program.label ?? program.id} without starting a conversation.`,
      commands: { commands: [] }, models: { models: [] }, thinkingLevels: { levels: [] }, stats: null,
    })
    if (program.modelCatalog === undefined || generation === undefined) return unavailable()
    try {
      return { ...await readProgramCatalog(stationId, program, generation, true), status: "ok", sourceProgram: program.id }
    } catch { return unavailable() }
  }

  const stationModels = async (
    input: { stationId: string; program: string },
    withinStationId?: string,
    requesterSessionId?: string,
  ): Promise<ConversationAgentInfoAnswer> => {
    const stationId = input.stationId
    if (typeof stationId !== "string" || stationId.length === 0) speakably("A model catalog read needs a station id.")
    if (withinStationId !== undefined && withinStationId !== stationId) speakably("A station reads only its own station's models.")
    if (requesterSessionId !== undefined && !writer.current().stations.some(station => station.id === stationId && station.sessions.some(session => session.id === requesterSessionId))) {
      speakably("A session reads only its own station's models.")
    }
    if (!writer.current().stations.some(station => station.id === stationId)) speakably(`The station "${stationId}" is not on the board.`)
    if (typeof input.program !== "string" || input.program.length === 0) speakably("A model catalog read needs a program id.")
    const program = programNamed(stationId, input.program)
    if (program === undefined) speakably(`The station does not offer a program "${input.program}".`)
    const generation = hostingPort?.catalogGeneration?.(stationId)
    const answer = await authoredProgramModels(stationId, program, generation)
    if (requesterSessionId !== undefined && !writer.current().stations.some(station => station.id === stationId && station.sessions.some(session => session.id === requesterSessionId))) {
      speakably("A session reads only its own station's models.")
    }
    if (!scope.accepting || !writer.current().stations.some(station => station.id === stationId) || programNamed(stationId, input.program) === undefined ||
      hostingPort?.catalogGeneration?.(stationId) !== generation ||
      (generation !== undefined && hostingPort?.catalogReadScope !== undefined && hostingPort.catalogReadScope(stationId, generation) === undefined)) {
      speakably("The model catalog changed while reading; retry shortly.")
    }
    return answer
  }

  const conversationPrograms = async (
    input: { id: string },
    withinStationId?: string,
  ): Promise<ConversationProgramsAnswer> => {
    const found = requireOwnedConversation(
      input.id,
      withinStationId,
      "a station reads only its own sessions",
    )
    const programs = hostingPort?.agentPrograms(found.stationId)
    if (programs === undefined) {
      speakably("The daemon hosting this session's station does not offer its machine's agent programs.")
    }
    return conversationsOr().programs(input.id, programs)
  }

  const stationPrograms = async (
    input: { stationId: string },
  ): Promise<ConversationProgramsAnswer> => {
    const stationId = input.stationId
    if (typeof stationId !== "string" || stationId === "") {
      speakably("stations.programs needs a stationId.")
    }
    if (!writer.current().stations.some((candidate) => candidate.id === stationId)) {
      speakably(`The station "${stationId}" is not on the board.`)
    }
    const programs = hostingPort?.agentPrograms(stationId)
    if (programs === undefined) {
      speakably("The daemon hosting this station does not offer its machine's agent programs.")
    }
    return conversationsOr().stationPrograms(programs, stationChoiceOf(stationId, NO_AGENT_OVERRIDE).program)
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
    stationId: string,
    failure: string | null,
    lease?: MutationLease,
  ) =>
    narrateCondition(
      writer,
      stationId,
      "adapter-failing",
      failure,
      lease?.assertLive,
    )

  /** Run one adapter call under the frame contract: failure narrates and
   *  rethrows speakably; success clears the narration. */
  const throughAdapter = async <Result>(
    stationId: string,
    call: () => Promise<Result>,
    options: {
      lease?: MutationLease
      compensate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    let result: Result
    try {
      result = await terminalRuntime.call(call, {
        compensateLate: options.compensate,
      })
    } catch (error) {
      try {
        options.lease?.assertLive()
      } catch (leaseError) {
        /* The frame belongs to the living activation, but the adapter's own
           complaint must still land somewhere before the lease error buries
           it — the console is that somewhere. */
        report("[tend] a retired adapter call failed:", messageOf(error))
        throw leaseError
      }
      await narrateAdapter(
        stationId,
        clampDetail(messageOf(error), "The adapter call failed."),
        options.lease,
      )
      throw new Error(messageOf(error))
    }
    try {
      options.lease?.assertLive()
      await narrateAdapter(stationId, null, options.lease)
      return result
    } catch (error) {
      await options.compensate?.(result).catch((cleanupError) => {
        report(
          "[tend] a retired adapter call could not be reconciled:",
          cleanupError,
        )
      })
      throw error
    }
  }

  const terminalSpawnResult = async (
    stationId: string,
    owned: TerminalSpawn,
    lease?: MutationLease,
  ): Promise<string> => {
    try {
      return await throughAdapter(stationId, () => owned.result, {
        lease,
      })
    } catch (error) {
      /* The caller still receives the adapter result failure at its own
         bound. Retirement continues under a separate bound, and the host
         keeps owning the operation until that retirement is conclusive. */
      void owned.retire().catch((retirement: unknown) =>
        report("[tend] a terminal spawn could not be retired after its result failed:", messageOf(retirement)))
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
  }): Promise<{ owned: TerminalSpawn; terminalSessionId: string }> => {
    beginStartingAgent(options.token, options.identity)
    try {
      const owned = terminalRuntime.start(
        options.terminal,
        options.launch,
        options.releaseCleanupCapacity,
      )
      const terminalSessionId = await terminalSpawnResult(
        options.identity.stationId,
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
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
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
   *  its station owns — those nested calls take the same one path — but the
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
    await withDeadline(pending, { ms: SESSION_LIFECYCLE_HOOK_TIMEOUT_MS, timers, expired: () => { throw timeout } })
  }

  /** §6: the owner's hook runs on its CURRENT activation, outside the writer
   *  lock, and every failure refuses the verb speakably. An owner that is
   *  not running refuses before anything is dispatched — that is the law's
   *  fail-closed edge, not an oversight. */
  const dispatchLifecycleHook = async (
    id: string,
    owner: string,
    action: "archive" | "restore" | "delete",
    invoke: (port: HostingPort) => Promise<void>,
  ): Promise<void> => {
    const port = hostingPort
    if (port === undefined || port.declaredFacts(owner) === undefined) {
      const done = { archive: "archived", restore: "restored", delete: "deleted" }[action]
      speakably(
        `The session "${id}" is owned by "${owner}", which is not running; it can be ${done} once that station returns.`,
      )
    }
    lifecycleInFlight.add(id)
    try {
      await throughLifecycleHook(() => invoke(port))
    } catch (error) {
      const detail = clampDetail(messageOf(error), "the hook failed")
      speakably(
        action === "restore"
          ? `The station "${owner}" could not prepare "${id}" for its restore: ${detail}`
          : `The station "${owner}" could not release "${id}" before the ${action}: ${detail}`,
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
   *  follows protects only the record. So an owned archive holds the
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

  /** The mirror of the removal hold, for the way back (ledger 300, 6): a
   *  restore reprovisions outside the writer, and a delete that landed in
   *  that window would take the record the owner is preparing — and leave
   *  the restore refusing over an archive already swept. */
  /*  The hold is keyed by a token, not by the id alone: a second restore of
   *  the same session is refused, and its release must not lift the hold the
   *  first one is still standing on. */
  const heldForRestore = new Map<string, symbol>()

  const holdForRestore = (id: string): (() => void) => {
    const token = Symbol(id)
    heldForRestore.set(id, token)
    return () => {
      if (heldForRestore.get(id) === token) heldForRestore.delete(id)
    }
  }

  const refuseHeldForRestore = (id: string): void => {
    if (!heldForRestore.has(id)) return
    speakably(
      `The session "${id}" is being restored; it can be deleted once that finishes.`,
    )
  }

  /** `clause` names what the caller wanted, in the verb's own voice. */
  const refuseHeldForRemoval = (id: string, clause: string): void => {
    const reason = heldForRemoval.get(id)
    if (reason === undefined) return
    speakably(
      `The session "${id}" is being ${reason === "archive" ? "archived" : "deleted"}; ${clause} once that finishes.`,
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
          ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
          ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
          alive: session.alive,
        },
      }),
    )

  const spawnInto = async (
    stationId: string,
    rawInput:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch }
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails },
    lease?: MutationLease,
  ): Promise<{ id: string }> => {
    assertProcessAdmissionOpen()
    const input = validateSpawnInput(rawInput)
    /* The link is judged before anything launches (Q13): a bad link never
       costs a process. No agent reaches spawn today, so the user and
       station code — full authority on every board — are the callers,
       and the board's session must be named. */
    const linkCaller = { kind: "user" } as const
    if (input.link !== undefined) {
      validateSpawnLink(writer.current(), input.link, linkCaller)
    }
    const link = input.link
    /* The tether (ledger 18 a / 57): a parent is a session of the same
       station, judged before anything launches like the link. */
    const parent = input.parent
    if (parent !== undefined) {
      const home = writer.current().stations.find((candidate) => candidate.id === stationId)
      if (!(home?.sessions.some((session) => session.id === parent) ?? false)) {
        speakably(`The parent session "${parent}" is not in the station "${stationId}".`)
      }
    }
    if (input.kind === "conversation") {
      /* What the conversation runs on (docs/adr/2026-09-30-agent-policy.md):
         the spawn's own words over the station's override, the daemon's
         default and the declared agent — a program the station does not
         offer refuses before anything launches. */
      const offered = offeredPrograms(stationId)
      const choice = stationChoiceOf(stationId, {
        program: input.conversation.program,
        model: input.conversation.model,
        effort: input.conversation.thinkingLevel,
      })
      const program = offered.find((candidate) => candidate.id === choice.program)
      if (program === undefined) speakably(noAgentProgram(stationId))
      const owner =
        hostingPort?.declaresSessionLifecycle(stationId) === true
          ? { stationId }
          : undefined
      lease?.assertLive()
      return conversationsOr().spawnInto(stationId, {
        displayName: input.displayName,
        ...(input.subtitle === undefined ? {} : { subtitle: input.subtitle }),
        ...(input.refs === undefined ? {} : { refs: input.refs }),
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
        ...(input.conversation.skills === undefined
          ? {}
          : { skills: input.conversation.skills }),
        ...(choice.model === undefined ? {} : { model: choice.model }),
        ...(choice.effort === undefined ? {} : { thinkingLevel: choice.effort }),
        ...(choice.account === undefined ? {} : { account: choice.account }),
        ...(owner === undefined ? {} : { lifecycleOwner: owner }),
        ...(link === undefined ? {} : { link }),
        ...(parent === undefined ? {} : { parent }),
        ...(input.unlisted === undefined ? {} : { unlisted: input.unlisted }),
      })
    }
    const { displayName, subtitle, refs, launch } = input
    const station = writer
      .current()
      .stations.find((candidate) => candidate.id === stationId)
    if (station === undefined) {
      speakably(`The station "${stationId}" is not on the board.`)
    }
    const terminal = byStation.get(stationId)
    if (terminal === undefined) {
      speakably(
        `The station "${stationId}" has no running adapter to spawn into.`,
      )
    }
    /* §6: the owner is recorded only when the spawning station declares the
       section — a narrow core fact, never authored metadata. */
    const lifecycleOwner =
      hostingPort?.declaresSessionLifecycle(stationId) === true
        ? { stationId }
        : undefined
    /* C2: a terminal this machine does not have refuses this one session
       with its install sentence, before the adapter is called — no record,
       no frame narration. */
    const neededTerminal = shippedTerminalProgram(terminal)
    if (neededTerminal !== undefined) {
      const missingTerminal = await missingTerminalProgram(neededTerminal, inheritedPath)
      if (missingTerminal !== undefined) speakably(missingTerminal)
    }
    const id = `sess-${randomId().slice(0, 13)}`
    const token = mintToken()
    const runtimeLaunch = withCredential(launch, token)
    const releaseCleanupCapacity = await terminalRuntime.reserve()
    /* reserveCleanupCapacity is asynchronous even when room is available.
       startTerminalSpawn rechecks admission and synchronously takes
       ownership, so stop cannot enter between those two acts. */
    const { owned, terminalSessionId } = await startAgentTerminalSpawn({
      token,
      identity: { sessionId: id, stationId },
      terminal,
      launch: runtimeLaunch,
      releaseCleanupCapacity,
      ...(lease === undefined ? {} : { lease }),
    })
    /* A refused commit must not orphan the terminal session it already
       spawned — with credentials injected, nothing else would ever know
       to kill it. */
    try {
      owned.beginCommit(terminalSessionId)
      beginStartingAgentCommit(token)
      await writer.write(
        (document: StateDocument) => {
          lease?.assertLive()
          if (!document.stations.some((candidate) => candidate.id === stationId)) {
            speakably(`The station "${stationId}" left the board mid-spawn.`)
          }
          /* The link lands in the same accept as the record — one commit,
             never two — and refuses the whole spawn if the shape moved on. */
          const linked =
            link === undefined
              ? document
              : linkShapeInDocument(document, link, linkCaller, id)
          const spawnedAt = stamp()
          return {
            ...linked,
            stations: linked.stations.map((candidate) =>
              candidate.id === stationId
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
                        terminal: terminal.id,
                        terminalSessionId,
                        token,
                        launch,
                        card: { station: null, agent: null },
                        ...(lifecycleOwner === undefined
                          ? {}
                          : { lifecycleOwner }),
                        createdAt: spawnedAt,
                        lastActiveAt: spawnedAt,
                        /* Judged again at the commit: a parent that left the
                           station while the seat was prepared tethers nothing. */
                        ...(parent !== undefined && candidate.sessions.some((session) => session.id === parent)
                          ? { parentId: parent }
                          : {}),
                        ...(input.unlisted === undefined ? {} : { unlisted: input.unlisted }),
                      },
                    ],
                  }
                : candidate,
            ),
          }
        },
        () => {
          owned.accept()
          settleStartingAgent(token)
        },
      )
    } catch (error) {
      settleStartingAgent(token)
      await owned.retire()
      throw error
    }
    return { id }
  }

  const reviveSession = async (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
    options: SessionReviveOptions = {},
  ) => {
    const { expectedInputRevision } = options
    requireRevisionShape(expectedInputRevision)
    assertProcessAdmissionOpen()
    const found = requireSession(id)
    requireOwnership(
      id,
      found.stationId,
      withinStationId,
      "a station revives only its own sessions",
    )
    requireExpectedRevision(found.session, expectedInputRevision)
    if (found.session.alive) return
    /* A revive during a removal would hand the owner's hook a session whose
       custody it just released — the same interleaving move is refused for. */
    refuseHeldForRemoval(id, "it can be revived")
    /* A conversation revives by resuming its state directory, not through
       a terminal adapter — with its program at hand when its station runs. */
    if (found.session.run?.kind === "conversation") {
      await conversationsOr().revive(id, {
        ...programAtHand(found.stationId, found.session.run.program),
        ...(expectedInputRevision === undefined ? {} : { expectedInputRevision }),
      })
      return
    }
    const expected = incarnationOf(found.session)
    const adapter = adapterFor(found.stationId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its station to revive the session.`,
      )
    }
    const token = mintToken()
    const recorded = found.session.launch
    if (isConfiguredAgentLaunch(recorded)) {
      speakably(
        `The session "${id}" records a configured agent launch, not a terminal command; revive it as a conversation.`,
      )
    }
    const neededTerminal = shippedTerminalProgram(adapter)
    if (neededTerminal !== undefined) {
      const missingTerminal = await missingTerminalProgram(neededTerminal, inheritedPath)
      if (missingTerminal !== undefined) speakably(missingTerminal)
    }
    const runtimeLaunch = withCredential(recorded, token)
    /* Clear the terminal's remnant first (§5) — an attach against a corpse
       resurrects the suspended layout instead of running the launch. This is
       its own bounded adapter seam; only then may process creation begin. */
    if (found.session.terminalSessionId !== null) {
      await throughAdapter(
        found.stationId,
        () => adapter.kill(found.session.terminalSessionId!),
        { lease },
      )
    }
    const releaseCleanupCapacity = await terminalRuntime.reserve()
    /* The corpse kill and capacity reservation both yield. The final helper
       combines the admission recheck with the synchronous spawn handoff. */
    const { owned, terminalSessionId } = await startAgentTerminalSpawn({
      token,
      identity: { sessionId: id, stationId: found.stationId },
      terminal: adapter,
      launch: runtimeLaunch,
      releaseCleanupCapacity,
      ...(lease === undefined ? {} : { lease }),
    })
    try {
      owned.beginCommit(terminalSessionId)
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
            current.stationId,
            withinStationId,
            "a station revives only its own sessions",
          )
          requireExpectedRevision(current.session, expectedInputRevision)
          return {
            ...document,
            stations: document.stations.map((candidate) => ({
              ...candidate,
              sessions: candidate.sessions.map((session) =>
                session.id === id
                  ? { ...session, alive: true, terminalSessionId, token, lastActiveAt: stamp() }
                  : session,
              ),
            })),
          }
        },
        () => {
          owned.accept()
          settleStartingAgent(token)
        },
      )
    } catch (error) {
      settleStartingAgent(token)
      /* The revived process exists but nothing on the board names it —
         kill it before answering, or nothing ever could. */
      await owned.retire()
      throw error
    }
  }

  /** The station whose hooks release and return a session: the station it
   *  stands in when that station declares the section — a move hands the
   *  session over (ADR 2026-10-01, one owner per clone) — else the owner
   *  recorded when it was spawned or last handed over. */
  const lifecycleOwnerOf = (stationId: string, session: SessionRecord): string | undefined =>
    hostingPort?.declaresSessionLifecycle(stationId) === true ? stationId : session.lifecycleOwner?.stationId

  /** The record without its tether (a move breaks it). */
  const withoutParent = (session: SessionRecord): SessionRecord => {
    const { parentId: _parentId, ...rest } = session
    return rest
  }

  const moveSession = (
    id: string,
    targetStationId: string,
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<void> => withGrantTransition(id, async () => {
    const found = requireSession(id)
    const expected = incarnationOf(found.session)
    requireMoveAuthority(
      writer.current(),
      id,
      found.stationId,
      withinStationId,
      `The session "${id}" belongs to "${found.stationId}" — move belongs to the current owner, to the station owning it, and to the user.`,
    )
    refuseHeldForRemoval(id, "it can be moved")
    const destination = hostingPort?.declaredFacts(targetStationId)
    if (destination === undefined) {
      speakably(`The station "${targetStationId}" is not running.`)
    }
    requireLikeHomes(id, found.session, targetStationId, destination)
    if (found.stationId !== targetStationId && options.grantStore !== undefined) {
      await options.grantStore.revokeSession({ issuer: found.stationId, sessionId: id })
    }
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
        !document.stations.some((station) => station.id === targetStationId)
      ) {
        speakably(`The move of "${id}" could not commit.`)
      }
      /* §5: move belongs to the CURRENT owner — checked again at commit,
         because another move may have won the queue since the precheck. */
      requireMoveAuthority(
        document,
        id,
        current.stationId,
        withinStationId,
        `The session "${id}" changed owners mid-move; it now belongs to "${current.stationId}".`,
      )
      const moving = current.session
      const currentDestination = hostingPort?.declaredFacts(targetStationId)
      if (currentDestination === undefined) {
        speakably(`The station "${targetStationId}" is not running.`)
      }
      requireLikeHomes(id, moving, targetStationId, currentDestination)
      const arriving = hostingPort?.declaresSessionLifecycle(targetStationId) === true
        ? { ...withoutParent(moving), lifecycleOwner: { stationId: targetStationId } }
        : withoutParent(moving)
      return {
        ...document,
        stations: document.stations.map((station) =>
          station.id === targetStationId
            ? {
                ...station,
                sessions: [
                  ...station.sessions,
                  /* Ownership only: the new owner has not spoken, so the
                     station slot clears; the agent's slot rides along. The
                     tether is a fact of ONE station (193): a moved session
                     is nobody's child there. */
                  { ...arriving, card: { ...moving.card, station: null } },
                ],
              }
            : {
                ...station,
                sessions: station.sessions.filter(
                  (session) => session.id !== id,
                ),
              },
        ),
      }
    })
    /* The move resolved on accept; the arrival runs after the commit and
       its failure lands on the frame (§6), never on this caller. */
    void hostingPort?.runArrival(targetStationId, {
      id,
      displayName: found.session.displayName,
      ...(found.session.subtitle === undefined ? {} : { subtitle: found.session.subtitle }),
      ...(found.session.refs === undefined ? {} : { refs: cloneRefs(found.session.refs) }),
      alive: found.session.alive,
    }).catch((error: unknown) =>
      report(`[tend] the arrival of "${id}" in "${targetStationId}" could not run:`, messageOf(error)))
  })

  /** A gravestone's whole population moves home in one write: every session
   *  of `from` lands on `to`, the emptied record left for the reconciler's
   *  own removal sweep. No arrival, no home check — the destination is the
   *  id the directory just declared, not yet running. */
  const moveAllSessions = (
    fromStationId: string,
    toStationId: string,
  ): Promise<void> => withStationMove(fromStationId, () => withGrantTransitions(
    writer.current().stations.find((station) => station.id === fromStationId)?.sessions.map((session) => session.id) ?? [],
    async () => {
    if (fromStationId !== toStationId && options.grantStore !== undefined) {
      for (const session of writer.current().stations.find((station) => station.id === fromStationId)?.sessions ?? []) {
        await options.grantStore.revokeSession({ issuer: fromStationId, sessionId: session.id })
      }
    }
    await writer.writeIfChanged((document: StateDocument) => {
      const from = document.stations.find(
        (station) => station.id === fromStationId,
      )
      if (from === undefined || from.sessions.length === 0) return undefined
      const moved = from.sessions.map((session) => ({
        ...withoutParent(session),
        card: { ...session.card, station: null },
      }))
      const destinationExists = document.stations.some(
        (station) => station.id === toStationId,
      )
      const carried = (station: StationRecord): StationRecord => {
        if (station.id === fromStationId) return { ...station, sessions: [] }
        if (station.id !== toStationId) return station
        return { ...station, sessions: [...station.sessions, ...moved] }
      }
      const stations = document.stations.map(carried)
      return {
        ...document,
        stations: destinationExists
          ? stations
          : [
              ...stations,
              {
                id: toStationId,
                title: toStationId,
                updatedRevision: 0,
                draw: null,
                view: null,
                pendingVersion: null,
                conditions: [],
                sessions: moved,
              },
            ],
      }
    })
  }))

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
    const adapter = adapterFor(found.stationId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its station to attach.`,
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

  /** Archive and a live delete share one way off the board: custody stops,
   *  the owner's hook runs, and the commit keeps the record in the archive
   *  or keeps nothing. */
  const removeFromBoard = async (
    id: string,
    reason: SessionRemovalReason,
    withinStationId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ) => {
    const words = {
      archive: { clause: "a station archives only its own sessions", can: "it can be archived" },
      delete: { clause: "a station deletes only its own sessions", can: "it can be deleted" },
    }[reason]
    const found = requireSession(id)
    if (
      credentialToken !== undefined &&
      found.session.token !== credentialToken
    ) {
      speakably("The Tend session credential is invalid.")
    }
    requireOwnership(id, found.stationId, withinStationId, words.clause)
    const lifecycleOwner = lifecycleOwnerOf(found.stationId, found.session)
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    refuseHeldForRemoval(id, words.can)
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRemoval(id, reason)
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
      const adapter = adapterFor(found.stationId, found.session.terminal)
      const terminalSessionId = found.session.terminalSessionId
      const expected = incarnationOf(found.session)
      let killedExternally = false
      let removed = found.session
      if (adapter !== undefined && terminalSessionId !== null) {
        await throughAdapter(
          found.stationId,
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
          await dispatchRemoval(id, lifecycleOwner, reason, found.session)
        }
        await writer.write((document: StateDocument) => {
          lease?.assertLive()
          /* The world may have moved while the adapter call was in flight — a
             move, a rename. The commit archives what stands NOW, or
             refuses when nothing does; the outer capture is only the wall's
             precheck. */
          const current = requireCurrentIncarnation(
            document,
            id,
            expected,
            `The session "${id}" left the board mid-${reason}.`,
            isIncarnationOrItsDeath,
          )
          if (
            credentialToken !== undefined &&
            current.session.token !== credentialToken
          ) {
            speakably("The Tend session credential is invalid.")
          }
          if (
            withinStationId !== undefined &&
            current.stationId !== withinStationId &&
            !governsThroughOwner(document, current.stationId, withinStationId)
          ) {
            speakably(
              `The session "${id}" changed owners mid-${reason}; it now belongs to "${current.stationId}".`,
            )
          }
          removed = { ...current.session, alive: false }
          const stations = document.stations.map((candidate) => ({
            ...candidate,
            sessions: candidate.sessions.filter(
              (session) => session.id !== id,
            ),
          }))
          if (reason === "delete") return { ...document, stations }
          return {
            ...document,
            stations,
            archived: [
              ...document.archived,
              { stationId: current.stationId, session: removed },
            ],
          }
        })
      } catch (error) {
        if (killedExternally && terminalSessionId !== null) {
          await markTerminalDead(id, terminalSessionId)
        }
        throw error
      }
      if (reason === "delete") {
        await cleanupDeletedArchive(removed)
        pruneAdapterRegistry()
      }
    } finally {
      releaseHold()
    }
  }

  const archiveSession = (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ) => removeFromBoard(id, "archive", withinStationId, lease, credentialToken)

  /** Where a restored record would land: nowhere else may already hold the
   *  id, and the owning station must be on the board to receive it. */
  const requireRestorableBoard = (
    document: StateDocument,
    id: string,
    stationId: string,
  ): void => {
    if (
      document.stations.some((candidate) =>
        candidate.sessions.some((session) => session.id === id),
      )
    ) {
      speakably(`The session "${id}" is already on the board.`)
    }
    if (!document.stations.some((candidate) => candidate.id === stationId)) {
      speakably(
        `The station "${stationId}" is not on the board; restore after it returns.`,
      )
    }
  }

  const restoreSession = async (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
  ) => {
    refuseHeldForRemoval(id, "it can be restored")
    const entry = writer
      .current()
      .archived.find((candidate) => candidate.session.id === id)
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    const expected = incarnationOf(entry.session)
    requireOwnership(
      id,
      entry.stationId,
      withinStationId,
      "a station restores only its own sessions",
    )
    /* §6: the owner reprovisions what a later revive will need, before the
       record returns. A refusal leaves it archived, and retry is safe. */
    const lifecycleOwner = lifecycleOwnerOf(entry.stationId, entry.session)
    /* The nested refusal comes before the hold, as an owned removal's does:
       a second restore that took the hold only to refuse would release it on
       the way out, and the first restore would be left unheld mid-hook. */
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    /* Ledger 300 (6): the hold runs from before the owner's hook through
       this restore's own commit, exactly as an owned archive's does, so a
       delete that arrives mid-provision refuses instead of taking the record
       the owner is preparing. With no hook there is no window to hold. */
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRestore(id)
    try {
      if (lifecycleOwner !== undefined) {
        /* Reprovisioning can cost a whole checkout, so the destination is
           judged against the document as it stands before the hook runs.
           Authority still lives at the commit below — this only spares the
           owner work for a restore that was already doomed. */
        requireRestorableBoard(writer.current(), id, entry.stationId)
        await dispatchLifecycleHook(
          id,
          lifecycleOwner,
          "restore",
          (port) =>
            port.runSessionRestore(lifecycleOwner, {
              id,
              displayName: entry.session.displayName,
              ...(entry.session.subtitle === undefined ? {} : { subtitle: entry.session.subtitle }),
              ...(entry.session.refs === undefined ? {} : { refs: cloneRefs(entry.session.refs) }),
            }),
        )
      }
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        refuseHeldForRemoval(id, "it can be restored")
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
          committed.stationId,
          withinStationId,
          "a station restores only its own sessions",
        )
        requireRestorableBoard(document, id, committed.stationId)
        return {
          ...document,
          stations: document.stations.map((candidate) =>
            candidate.id === committed.stationId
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
    } finally {
      releaseHold()
    }
  }

  const liveSessionIn = (
    document: StateDocument,
    id: string,
  ): SessionRecord | undefined => {
    for (const station of document.stations) {
      const session = station.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return session
    }
    return undefined
  }

  const cleanupDeletedArchive = async (session: SessionRecord): Promise<void> => {
    if (session.run?.kind !== "conversation") return
    const { stateDir, sessionFile, resume, retired } = session.run
    const source: TranscriptSource = {
      ...(stateDir === undefined ? {} : { stateDir }),
      ...(sessionFile === undefined ? {} : { sessionFile }),
      ...(resume === undefined ? {} : { resume }),
      ...(retired === undefined ? {} : { retired }),
    }
    const sweep = () => conversationsOr().deleteArchived(session.id, source)
    try {
      await sweep()
      return
    } catch {
      /* The archive deletion is already durable and no verb will come back
         for these files, so a sweep gets one more turn after a bounded wait
         (ledger 300, 4) — long enough for a busy moment to pass, short
         enough that a delete answers in the same breath. */
      await new Promise<void>((settle) => {
        timers.setTimeout(() => settle(), ARCHIVE_CLEANUP_RETRY_MS)
      })
    }
    try {
      await sweep()
    } catch (error: unknown) {
      /* Twice is all there is: report it without disguising the committed
         state change as a refusal. */
      report(
        `[tend] resource cleanup for deleted archive "${session.id}" failed twice:`,
        error,
      )
    }
  }

  /** Both permanent-delete verbs share resource release, the archive commit,
   * and post-commit cleanup. Selection alone differs: one refuses a missing or
   * foreign record; clear-all skips records it cannot delete. */
  const deleteArchives = async (
    selection: { id?: string; withinStationId?: string },
    lease?: MutationLease,
  ): Promise<{ deleted: number; skipped: number }> => {
    const { id, withinStationId } = selection
    const select = (document: StateDocument) => {
      if (id !== undefined) {
        if (liveSessionIn(document, id) !== undefined) {
          speakably(`The session "${id}" returned to the board mid-delete; delete it again.`)
        }
        const entry = document.archived.find(candidate => candidate.session.id === id)
        if (entry === undefined) speakably(`The session "${id}" is not in the archive.`)
        refuseHeldForRestore(id)
        requireOwnership(id, entry.stationId, withinStationId,
          "a station deletes only its own archived sessions")
        if (entry.session.run?.kind === "conversation") conversationsOr()
        return [entry]
      }
      const standingIds = new Set(document.stations.flatMap(station =>
        station.sessions.map(session => session.id)))
      return document.archived.filter(entry =>
        !standingIds.has(entry.session.id) &&
        !heldForRestore.has(entry.session.id) &&
        (withinStationId === undefined || entry.stationId === withinStationId) &&
        (entry.session.run?.kind !== "conversation" || conversationCustody !== undefined))
    }

    const releases: Array<() => void> = []
    try {
      lease?.assertLive()
      const candidates = select(writer.current())
      // Reserve every candidate before the first hook yields. Hooks run outside
      // the writer lock; a refusal leaves the archive available for retry.
      for (const entry of candidates) {
        const sessionId = entry.session.id
        refuseHeldForRemoval(sessionId, "it can be deleted")
        const owner = lifecycleOwnerOf(entry.stationId, entry.session)
        if (owner !== undefined) refuseNestedDispatch(sessionId, owner)
        releases.push(holdForRemoval(sessionId, "delete"))
      }
      const approved = new Map<string, string>()
      for (const entry of candidates) {
        const owner = lifecycleOwnerOf(entry.stationId, entry.session)
        if (owner !== undefined) {
          lease?.assertLive()
          await dispatchRemoval(entry.session.id, owner, "delete", entry.session)
        }
        approved.set(entry.session.id, entry.session.token)
      }
      let deleted: StateDocument["archived"] = []
      let skipped = 0
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        deleted = select(document).filter(entry => {
          const sameRecord = approved.get(entry.session.id) === entry.session.token
          if (id !== undefined && !sameRecord) {
            speakably(`The session "${id}" is not in the archive.`)
          }
          // Clear-all includes late unowned archives; late owned archives need
          // their own successful resource-release hook before they may go.
          return sameRecord || lifecycleOwnerOf(entry.stationId, entry.session) === undefined
        })
        const removed = new Set(deleted)
        skipped = id === undefined ? document.archived.length - deleted.length : 0
        return {
          ...document,
          archived: document.archived.filter(entry => !removed.has(entry)),
        }
      })
      await Promise.all(deleted.map(entry => cleanupDeletedArchive(entry.session)))
      pruneAdapterRegistry()
      return { deleted: deleted.length, skipped }
    } finally {
      for (const release of releases) release()
    }
  }

  const deleteSession = async (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    if (liveSessionIn(writer.current(), id) !== undefined) {
      await removeFromBoard(id, "delete", withinStationId, lease)
      return
    }
    await deleteArchives({ id, withinStationId }, lease)
  }

  const deleteArchivedSessions = (
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<{ deleted: number; skipped: number }> =>
    deleteArchives({ withinStationId }, lease)

  /** One session's record rewritten in place: its owner judged before the
   *  write and again at the commit, and an unchanged record written not at all. */
  const patchOwnedSession = async (
    id: string,
    withinStationId: string | undefined,
    lease: MutationLease | undefined,
    words: { clause: string; departed: string },
    patch: (session: SessionRecord) => SessionRecord,
  ): Promise<void> => {
    const found = requireSession(id)
    requireOwnership(id, found.stationId, withinStationId, words.clause)
    await writer.writeIfChanged((document: StateDocument) => {
      lease?.assertLive()
      const current = requireSessionAtCommit(document, id, words.departed)
      requireOwnership(id, current.stationId, withinStationId, words.clause)
      const next = patch(current.session)
      if (next === current.session) return undefined
      return {
        ...document,
        stations: document.stations.map((candidate) => ({
          ...candidate,
          sessions: candidate.sessions.map((session) => (session.id === id ? next : session)),
        })),
      }
    })
  }

  const renameSession = async (
    id: string,
    identity: SessionIdentity,
    withinStationId?: string,
    lease?: MutationLease,
  ) => {
    const decoded = decodeTendToolInput("sessions.rename", { id, ...identity })
    const applyIdentity = identityPatchOf(decoded as SessionIdentity)
    await patchOwnedSession(id, withinStationId, lease, {
      clause: "a station renames only its own sessions",
      departed: `The session "${id}" left the board mid-rename.`,
    }, applyIdentity)
  }

  /** A conversation's program stops; its session stays on the board,
   *  resting, its record and words whole. */
  const restSession = async (id: string, withinStationId?: string, lease?: MutationLease): Promise<void> => {
    requireOwnedConversation(id, withinStationId, "a station rests only its own sessions")
    lease?.assertLive()
    await conversationsOr().rest(id)
  }

  /** Lists a session spawned unlisted; a listed one is left alone. */
  const showSession = (id: string, withinStationId?: string, lease?: MutationLease) =>
    patchOwnedSession(id, withinStationId, lease, {
      clause: "a station shows only its own sessions",
      departed: `The session "${id}" left the board before it was shown.`,
    }, (session) => {
      if (session.unlisted !== true) return session
      const { unlisted: _, ...listed } = session
      return listed
    })

  /**
   * The desk this session was left on (DK-08). Written whole, read never:
   * the only questions asked of the value are *is it a string* and *is it
   * small enough*, because the shape belongs to the desk that wrote it and
   * a daemon that validated its fields would be interpreting an authored
   * surface — the seam D-01 exists to protect. `null` forgets the desk.
   *
   * It is the user's verb alone. No agent writes a person's arrangement,
   * which is why it never reaches the SDK's tool catalogue.
   */
  const rememberDesk = async (
    id: string,
    desk: string | null,
    withinStationId?: string,
    lease?: MutationLease,
  ) => {
    if (typeof id !== "string" || id === "") {
      speakably("sessions.desk needs a session id.")
    }
    if (desk !== null && typeof desk !== "string") {
      speakably("sessions.desk takes a string, or null to forget the desk.")
    }
    if (desk !== null && desk.length > SESSION_DESK_MAX_BYTES) {
      speakably(
        `That desk is ${desk.length} characters; a remembered desk keeps at most ${SESSION_DESK_MAX_BYTES}.`,
      )
    }
    await patchOwnedSession(id, withinStationId, lease, {
      clause: "a station remembers only its own sessions' desks",
      departed: `The session "${id}" left the board mid-write.`,
    }, (session) => {
      const { desk: _forgotten, ...rest } = session
      return desk === null ? rest : { ...rest, desk }
    })
  }

  /** The user's defaults on a station, written whole into its record —
   *  strictly shaped, and refused for a station the board does not hold. */
  const configureStationDefaults = async (
    stationId: string,
    change: StationDefaultsChange,
  ): Promise<void> => {
    if (typeof stationId !== "string" || stationId === "") {
      speakably("stations.configureDefaults needs a stationId.")
    }
    const isModelChange = isRecord(change) && hasExactKeys(change, ["model"])
    const isAgentChange = isRecord(change) && hasExactKeys(change, ["agent"])
    if (!isModelChange && !isAgentChange) {
      speakably("stations.configureDefaults takes exactly one change: agent or model.")
    }
    const overrideOf = isModelChange
      ? modelOverrideOf(expectDefaultModel((change as { model: unknown }).model))
      : agentOverrideOf(expectAgentOverride((change as { agent: unknown }).agent))
    await writer.write((document: StateDocument) => {
      const station = document.stations.find(
        (candidate) => candidate.id === stationId,
      )
      if (station === undefined) {
        speakably(`The station "${stationId}" is not on the board.`)
      }
      const agent = overrideOf(station)
      const { defaults: _dropped, ...rest } = station
      const next: StationRecord = agent === undefined ? rest : { ...rest, defaults: { agent } }
      return {
        ...document,
        stations: document.stations.map((candidate) =>
          candidate.id === stationId ? next : candidate,
        ),
      }
    })
  }

  /** §5: update a session's card UI — the CALLER's slot on that card.
   *  Stations and the user speak into the station slot; agents get the
   *  agent slot when they hold the SDK. */
  const drawCard = async (
    id: string,
    card: unknown,
    slot: "station" | "agent",
    withinStationId?: string,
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
      found.stationId,
      withinStationId,
      "a station draws only on its own sessions' cards",
    )
    const carried =
      card === null ? null : toJsonPaint(card, "the card draw")
    await writer.writeIfChanged((document: StateDocument) => {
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
        current.stationId,
        withinStationId,
        "a station draws only on its own sessions' cards",
      )
      if (sameJsonPaint(current.session.card[slot], carried)) return undefined
      return {
        ...document,
        stations: document.stations.map((candidate) => ({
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
    if (!scope.accepting) return
    await terminalRuntime.poll()
    const document = writer.current()
    /* One stable, document-ordered queue makes eight a daemon-wide ceiling,
       not eight per station. It also bounds a silent multi-station poll to
       ceil(total / eight) timeout waves. */
    const candidates: Array<{
      readonly stationId: string
      readonly session: SessionRecord
    }> = []
    for (const station of document.stations) {
      for (const session of station.sessions) {
        if (session.alive && session.terminalSessionId !== null) {
          candidates.push({ stationId: station.id, session })
        }
      }
    }
    const observations = await mapConcurrent(
      candidates,
      ALIVE_POLL_CONCURRENCY,
      async ({ stationId, session }) => {
        const adapter = adapterFor(stationId, session.terminal)
        /* No adapter, no answer: the last-known fact stands, quietly — the
           record's owner already wears station-unavailable if its code left. */
        if (adapter === undefined) {
          return { stationId, session, sawAdapter: false } as const
        }
        try {
          const alive = await terminalRuntime.call(() =>
            adapter.alive(session.terminalSessionId!),
          )
          return { stationId, session, sawAdapter: true, alive } as const
        } catch (error) {
          return {
            stationId,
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
    for (const station of document.stations) {
      summaries.set(station.id, {
        sawAdapter: false,
        deaths: new Map(),
      })
    }
    for (const observation of observations) {
      if (!observation.sawAdapter) continue
      const summary = summaries.get(observation.stationId)!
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
        stations: current.stations.map((station) => {
          const deaths = summaries.get(station.id)?.deaths
          if (deaths === undefined || deaths.size === 0) return station
          return {
            ...station,
            sessions: station.sessions.map((session) =>
              deaths.has(session.id) &&
              isIncarnation(session, deaths.get(session.id)!)
                ? { ...session, alive: false }
                : session,
            ),
          }
        }),
      }))
    }
    /* Narration remains station-ordered even when adapter answers settle in
       another order; the first failure is the first session in the snapshot. */
    for (const station of document.stations) {
      const summary = summaries.get(station.id)!
      if (summary.firstFailure !== undefined) {
        await narrateAdapter(station.id, summary.firstFailure)
      } else if (summary.sawAdapter) {
        await narrateAdapter(station.id, null)
      }
    }
  }

  // The fiber owns cadence and cancellation; this adapter owns the foreign timer.
  const waitForPoll = Effect.async<void>(resume => {
    const timer = timers.setTimeout(() => resume(Effect.void), ALIVE_POLL_MS)
    return Effect.sync(() => timers.clearTimeout(timer))
  })
  const ownedPoll = Effect.async<void, unknown>(resume => {
    const running = pollOnce()
    void running.then(() => resume(Effect.void), error => resume(Effect.fail(error)))
    // Interrupting the fiber must still join the adapter results and their commit.
    return Effect.promise(() => running)
  })
  const pollLoop = Effect.gen(function*() {
    while (scope.accepting) {
      yield* waitForPoll
      if (!scope.accepting) return
      yield* Effect.catchAll(ownedPoll, error => Effect.sync(() => {
        report("[tend] alive poll failed:", error)
      }))
    }
  })

  const resolveAgent = (token: string): AgentIdentity | undefined => {
    for (const station of writer.current().stations) {
      const session = station.sessions.find(
        (candidate) => candidate.token === token,
      )
      if (session !== undefined) {
        return { sessionId: session.id, stationId: station.id }
      }
    }
    return undefined
  }

  return {
    mail,
    requests,
    mailDelivery,
    boards,
    boardComments,
    presence,
    verbsFor: (stationId, lease): SessionVerbs => ({
      /* A station closure speaks in its own voice (§5); an action speaks in
         its caller's, with the station named beside it. session-mail stamps
         both from what this boundary says ran, exactly as the wire stamps an
         agent's. */
      send: (input, running) =>
        mail.send(input, { kind: "station", stationId, running }, lease),
      patchBoard: (input) =>
        boards.patch(input, { kind: "station", stationId }, lease),
      readBoard: (input) => boards.read(input, { kind: "station", stationId }),
      boardComments: {
        list: (input) => boardComments.list(input ?? {}, { kind: "station", stationId }),
        draft: (input) => boardComments.draft(input, { kind: "station", stationId }, lease),
        send: (input) => boardComments.send(input, { kind: "station", stationId }, lease),
        reply: (input) => boardComments.reply(input, { kind: "station", stationId }, lease),
        resolve: (input) => boardComments.resolve(input, { kind: "station", stationId }, lease),
        delete: (input) => boardComments.delete(input, { kind: "station", stationId }, lease),
      },
      messages: (input) =>
        mail.messages(input ?? {}, { kind: "station", stationId }),
      await: (input, awaitOptions) =>
        mail.await(input, { kind: "station", stationId }, awaitOptions),
      /* A request is opened, settled and forgotten in the station's own
         name, stamped here like its mail. */
      openRequest: (input) => requests.open(input, { kind: "station", stationId }, lease),
      settleRequest: (input) => requests.settle(input, { kind: "station", stationId }, lease),
      forgetRequest: (input) => requests.forget(input, { kind: "station", stationId }, lease),
      listRequests: (input) => requests.list(input ?? {}, { kind: "station", stationId }),
      mintGrant: (input) => mintGrant(stationId, input, lease),
      revokeGrant: async (input) => {
        lease?.assertLive()
        const decoded = decodeTendToolInput("grants.revoke", input)
        if (decoded.id !== undefined) {
          const id = decoded.id as string
          const grant = (await grantsOr().list()).find((entry) => entry.id === id && entry.issuer === stationId)
          if (grant !== undefined) {
            await withGrantTransition(grant.sessionId, () => grantsOr().revoke({ issuer: stationId, id }))
          }
        } else {
          const sessionId = decoded.sessionId as string
          await withGrantTransition(sessionId, () => grantsOr().revokeEpoch({ issuer: stationId, sessionId, epoch: decoded.epoch as string }))
        }
      },
      grantCalls: (input) => readGrantCalls(stationId, input, lease),
      spawn: (input) => spawnInto(stationId, input, lease),
      revive: (id, options) => reviveSession(id, stationId, lease, options),
      move: (id, targetStationId) =>
        moveSession(id, targetStationId, stationId, lease),
      archive: (id) => archiveSession(id, stationId, lease),
      restore: (id) => restoreSession(id, stationId, lease),
      delete: (id) => deleteSession(id, stationId, lease),
      deleteArchived: () => deleteArchivedSessions(stationId, lease),
      rename: (id, identity) =>
        renameSession(id, identity, stationId, lease),
      show: (id) => showSession(id, stationId, lease),
      rest: (id) => restSession(id, stationId, lease),
      draw: (id, card) =>
        drawCard(id, card, "station", stationId, lease),
      prompt: (input) => conversationPrompt(input, stationId),
      draft: (input) => conversationDraft(input, stationId),
      fork: (input) => conversationFork(input, stationId),
      abort: (id) => conversationAbort(id, stationId),
      respond: (input) => conversationRespond(input, stationId),
      configure: (input) => conversationConfigure(input, stationId, lease),
      transcript: ((input: ConversationTranscriptInput) => conversationTranscript(input, stationId)) as ConversationTranscriptReader,
      agentInfo: (input) => conversationAgentInfo(input, stationId),
      programs: (input) => conversationPrograms(input, stationId),
      models: (input) => stationModels(input, stationId),
    }),
    userVerbs: (): UserSessionVerbs => ({
      spawnInto: (stationId, input) => spawnInto(stationId, input),
      revive: (id, options) => reviveSession(id, undefined, undefined, options),
      move: (id, stationId) => moveSession(id, stationId),
      archive: (id) => archiveSession(id),
      restore: (id) => restoreSession(id),
      delete: (id) => deleteSession(id),
      deleteArchived: () => deleteArchivedSessions(),
      rename: (id, identity) => renameSession(id, identity),
      show: (id) => showSession(id),
      rest: (id) => restSession(id),
      desk: (id, desk) => rememberDesk(id, desk),
      draw: (id, card) => drawCard(id, card, "station"),
      prompt: (input) => conversationPrompt(input),
      draft: (input) => conversationDraft(input),
      fork: (input) => conversationFork(input),
      abort: (id) => conversationAbort(id),
      respond: (input) => conversationRespond(input),
      configure: (input) => conversationConfigure(input),
      configureStationDefaults: (stationId, change) =>
        configureStationDefaults(stationId, change),
      transcript: conversationTranscript as ConversationTranscriptReader,
      agentInfo: (input) => conversationAgentInfo(input),
      programs: (input) => conversationPrograms(input),
      models: (input, requesterSessionId) => stationModels(input, undefined, requesterSessionId),
      stationPrograms: (input) => stationPrograms(input),
      stationAgents,
      archived: () =>
        writer.current().archived.map((entry) => ({
          stationId: entry.stationId,
          id: entry.session.id,
          displayName: entry.session.displayName,
          ...(entry.session.subtitle === undefined ? {} : { subtitle: entry.session.subtitle }),
          ...(entry.session.refs === undefined ? {} : { refs: cloneRefs(entry.session.refs) }),
        })),
    }),
    moveAll: moveAllSessions,
    resolveAgent,
    resolveGrant: resolveCurrentGrant,
    ensureAgentCapabilities,
    admitGrantedCall,
    recordPersonCall,
    readStationCalls,
    agentGrants: async (sessionId, issuer) => {
      const owner = writer.current().stations.find((station) => station.sessions.some((session) => session.id === sessionId && session.alive))
      if (owner?.id !== issuer) return []
      return (await options.grantStore?.list() ?? []).filter((grant) =>
        grant.state === "active" && grant.sessionId === sessionId && grant.issuer === issuer)
    },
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
    registerAdapter: (stationId, terminal) => {
      prepareAdapterRegistry({
        removeStationIds: [],
        replacements: [{ stationId, terminal }],
      }).commit()
    },
    unregisterAdapter: (stationId) => {
      prepareAdapterRegistry({
        removeStationIds: [stationId],
        replacements: [],
      }).commit()
    },
    prepareAdapterRegistry,
    pollOnce,
    startPolling: () => {
      if (pollingStarted || !scope.accepting) return
      pollingStarted = true
      polling.runFork(pollLoop)
    },
    stop: () => scope.close(),
  }
}
