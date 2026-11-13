import type { BoardAnchorReport, BoardMeasure } from "../../boards/src/board-anchors"
import type { BoardOverlap } from "../../boards/src/board-overlaps"

import type { AskAnswerSource, AskCounts, SessionAsk } from "../../protocol/src/session-ask"
import type { GardenBoard } from "../../protocol/src/garden-board"
import type { HomeTendy } from "../../protocol/src/garden-home"
import type { Skills } from "./skills"
import type { AgentModel } from "./agent-model"
import type { AgentFallback } from "./handoff"
import type { SavedCode, SavedCodeEntry, SavedCodeHeld, SavedCodeHeldInput, SavedCodeListing, SavedCodeNameInput, SavedCodeRunAnswer, SavedCodeRunInput, SavedCodeSaveInput } from "./saved-code"
import type { IsolateAnswer, IsolateRunInput } from "./isolate"
import type { PermissionAllowOnceInput, PermissionCheck, PermissionChecksAnswer, PermissionChecksInput, PermissionJudgeCommandInput, PermissionJudgment } from "./permissions"
import type { BoardShape, BoardSelector, BoardTarget } from "../../boards/src/board-geometry"
import type {
  BoardComment,
  BoardCommentAuthor,
  BoardCommentElement,
  BoardCommentReply,
  BoardCommentState,
  BoardCommentTarget,
} from "../../boards/src/board-comments"
import type {
  ConversationContentAnswer,
  ConversationPage,
  ConversationRead,
  ConversationTranscriptInput,
  SentTurn,
  Said,
} from "../../protocol/src/conversation-pages"
import type {
  AgentWait,
  MemoryHold,
  MovedFor,
  TurnEnd,
  ConversationAnswer,
  ConversationAsk,
  ConversationProgramState,
  ConversationStatus,
} from "../../protocol/src/wire-vocabulary"
import type {
  ConversationAskRequest,
  ConversationChip,
  ConversationItem,
  ProgramDescription,
} from "./machines"

/** What a spawned session runs — recorded on the session for life. */
export type Launch = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

/** One author-owned asynchronous operation hosted by a station activation. */
export type ManagedWork<T> = {
  readonly result: Promise<T>
  teardown(): void | Promise<void>
}

/** Who spoke (§5). Stamped from the caller's credential at the wire
 *  boundary, never read from a message body. */
export type MessageAuthor =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }
  | { kind: "agent"; sessionId: string; callsign: string }
  | { kind: "station"; stationId: string }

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
   *  addresses the person. The addressee remains durable message metadata. */
  to?: MessageAddressee
  /** The sender's `requestId`: the send's deterministic identity, retained
   *  so a sender recovering from an uncertain send finds its own message. */
  requestId?: string
  /** Durable send precondition, retained for exact requestId retries. */
  expectedInputRevision?: number
  /** Trusted station's human-answer delivery marker, retained for exact retries. */
  advanceInputRevision?: true
  /** The send's `when`: `running` mail waits for a turn to run rather
   *  than start one. */
  when: SendWhen
  /** Stamped by the daemon from the send's path and configuration, never
   *  from a sender's input. */
  meta: MessageMeta
}

/** What the daemon stamps beside a body: the delivery the sender named,
 *  the station whose configuration the send went through, and the tags that
 *  station declared. Core bounds, stores and prints tags; it never branches
 *  on one. */
export type MessageMeta = {
  delivery: SendDelivery
  /** Absent on a send that went through no station: the person's, or an
   *  agent's whose station declared no relation to the recipient. */
  via?: MessageVia
  /** At least one when present; printed prefixed by `via.stationId`. */
  tags?: MessageTag[]
}

/** The station a send went through, and, when an action ran it, the
 *  action and who pressed it — the person, or the agent that invoked it. */
export type MessageVia =
  | { stationId: string; action?: never; pressedBy?: never }
  | { stationId: string; action: string; pressedBy: MessageParty }

/** Somebody who presses actions and types words: the person or an agent.
 *  A station is neither; its own words are signed by the station. */
export type MessageParty = { kind: "user" } | { kind: "agent"; sessionId: string }

/** A station-declared label: `^[a-z][a-z0-9-]{0,31}$`, at most eight to a
 *  message. Opaque to core. */
export type MessageTag = string

/** How committed mail enters a recipient mid-turn: `queue` waits for the
 *  turn to end; `steer` speaks into it now through the program's steering
 *  mode. Use `steer` unless the words must wait for the turn to end. A
 *  settled or resting recipient takes either as its next turn, unless the
 *  send was `when: "running"`. */
export type MessageDelivery = "queue" | "steer"

/** How a sender's mail lands: `queue` folds it with everything pending into
 *  one turn; `one-by-one` lands it as its own turn, after the turn before it
 *  ends; `steer` speaks into a running turn now. Pending mail folds into one
 *  turn whenever any of it is `queue` or `steer`. */
export type SendDelivery = MessageDelivery | "one-by-one"

/** When a send may reach its recipient: `now` whatever the recipient is
 *  doing, so a recipient between turns takes it as its next turn; `running`
 *  only into a turn already running, so the send never starts one. */
export type SendWhen = "now" | "running"

export type SessionSendInput = {
  id: string
  body: string
  to?: "user"
  /** The send's idempotency key: a repeat under the same key is the same
   *  send, a no-op answering as the first did. Required. */
  requestId: string
  expectedInputRevision?: number
  advanceInputRevision?: true
  /** Named on every send; there is no default. */
  delivery: SendDelivery
  /** Named on every send; there is no default. `running` is refused with
   *  `TurnNotRunning`, and nothing is written, unless the recipient's turn
   *  is running when the message is committed; and with `RunningNeedsSteer`
   *  when it is queued or the recipient's program cannot be steered, since
   *  it would then wait for the turn to end. */
  when: SendWhen
  /** Station code only: tags a loop, arrival or lifecycle send names
   *  inline. An agent's and the person's sends carry none of their own. */
  tags?: MessageTag[]
}

/** Words a station passes on as somebody else's: `said` is whoever typed
 *  them — the person, or an agent named by its session id or callsign. */
export type SessionRelayInput = SessionSendInput & { said: RelayedSpeaker }

export type RelayedSpeaker = { kind: "user" } | { kind: "agent"; session: string }

/** The delivery the recipient's program offers: a steer asked of a program
 *  that declares no steering mode is queued instead, and says so here. */
export type SessionSendAnswer = { delivery: SendDelivery }

export type DeleteArchivedAnswer = {
  deleted: number
  alreadyDeleting: number
  refused: { id: string; title: string; reason: string }[]
}

export type MessageAddressee = { kind: "user" }

/** Where a request stands. While pending, the addressed station may set or
 *  clear one progress note. A request is answered once: settled with a result, or
 *  refused with one line saying why. `by` is who answered,
 *  stamped from the credential: the receiver's own code, a session the
 *  receiver holds, or the person. It is absent only on the refusal Tend
 *  itself writes when the receiver leaves the daemon. */
export type StationRequestOutcome =
  | { state: "pending"; progress?: string }
  | { state: "settled"; result: unknown; at: string; by?: MessageAuthor }
  | { state: "refused"; refusal: string; at: string; by?: MessageAuthor }

/** A durable request from one sender to one station on the same daemon
 *  (§5). The daemon stamps `from` from the caller's credential and never
 *  reads `kind` or `input`: the receiver decodes them. */
export type StationRequest = {
  id: string
  from: MessageAuthor
  /** The station the request is addressed to. */
  to: string
  /** A label the sender and the receiver agree on; Tend never reads it. */
  kind: string
  /** Opaque JSON the receiver decodes. */
  input: unknown
  openedAt: string
  outcome: StationRequestOutcome
}

export type RequestOpenInput = {
  /** A station on this daemon. */
  to: string
  /** `^[a-z][a-z0-9-]{0,63}$`: a label the receiver agrees on. */
  kind: string
  /** Opaque JSON, at most 16 KiB. */
  input: unknown
  /** The caller's own key. Opening the same id again, from the same sender
   *  to the same station with the same kind and input, answers the request
   *  that already stands; with any other input it is refused. Absent, the
   *  daemon mints one. */
  id?: string
}

/** Exactly one of the two: a result, or one line saying why not. */
export type RequestSettleInput = (
  | { id: string; result: unknown; refusal?: never }
  | { id: string; refusal: string; result?: never }
) & {
  /** The station the request was read among — addressed to it or opened by
   *  it. The call goes to the machine that holds that station, and a
   *  request that is neither is refused. */
  stationId?: string
}

export type RequestProgressInput = { id: string; note: string | null }

export type RequestForgetInput = { id: string }

export type RequestListInput = {
  /** Requests addressed to this station or opened by it. */
  stationId?: string
  /** One request. */
  id?: string
}

export type RequestListAnswer = { requests: StationRequest[] }

/** A generic authority boundary minted by trusted station code. Tend treats
 *  resources and operations as exact opaque labels; it does not interpret them. */
export type GrantMintInput = {
  /** The one session receiving this grant. The daemon verifies ownership. */
  sessionId: string
  /** User delegation or an ordinary session capability. */
  for: "user" | "session"
  /** Exact resource identifiers understood by the enforcing station. */
  resources: string[]
  /** Exact operation identifiers understood by the enforcing station. */
  operations: string[]
  /** Opaque authored window/epoch label; a new grant id fences each mint. */
  epoch: string
  /** `"issuer"`: every call admitted under this grant first passes the
   *  issuing station's `grantReview`. The grantee is never told a review
   *  exists; it hears only a refusal. A missing, throwing or slow reviewer
   *  refuses the call. */
  review?: "issuer"
}

export type GrantMintAnswer = { id: string }
export type GrantRevokeInput =
  | { id: string; sessionId?: never; epoch?: never }
  | { id?: never; sessionId: string; epoch: string }
export type GrantCallsInput = { after?: string; limit?: number }
/** One call made to the reading station's own actions, by the person or an
 *  agent (ADR 2026-10-01, one action seam): who called, which action, when,
 *  how it ended, and a digest of its input — never the input. */
export type StationCallSummary = {
  id: string
  action: string
  caller: { kind: "user" } | { kind: "agent"; sessionId: string }
  at: string
  outcome: "admitted" | "succeeded" | "refused" | "unknown"
  inputHash: string
  /** Present only for an agent's call under a reviewed grant. */
  review?: GrantCallReview
  /** Present only for a call a station made for a session it holds. */
  via?: CallVia
}
/** A safe issuer-only projection. Raw action inputs stay in the daemon's
 * private journal; the hash lets authored code compare JSON content. */
export type GrantCallSummary = {
  id: string
  grantId: string
  epoch: string
  sessionId: string
  operation: string
  resource: string
  at: string
  outcome: "admitted" | "succeeded" | "refused" | "unknown"
  inputHash: string
  /** Present only for a call under a reviewed grant. */
  review?: GrantCallReview
  /** Present only for a call a station made for a session it holds. */
  via?: CallVia
}
/** A call a station made as one of the sessions it holds
 *  (`tend.actions.invoke`): the session is the caller, the station the hand. */
export type CallVia = { kind: "on-behalf"; stationId: string }
/** `tend.actions.invoke`: run `operation` (`actions.<station>.<action>`) as
 *  if the session `as` had called it. */
export type ActionInvokeInput = { as: string; operation: string; input: Record<string, unknown> }
/** `tend.actions.check`: whether `tend.actions.invoke` with the same input
 *  would be admitted now, and if not, the refusal it would meet. */
export type ActionCheckAnswer = { ok: true } | { ok: false; refusal: string }
/** The issuer's review of one call, as the daemon recorded it. `failed`
 *  is the reviewer not answering (absent, thrown, timed out, malformed);
 *  the call was refused all the same. */
export type GrantCallReview =
  | { verdict: "allowed" }
  | { verdict: "refused" | "failed"; reason: string }
export type GrantCallsAnswer = { calls: GrantCallSummary[]; next: string | null }

/** What a coordination-message wait answers when it stops parking (§5). */
export type SessionAwaitAnswer =
  | { kind: "message"; revision: number }
  | { kind: "session"; state: SessionAwaitState }
  | { kind: "timeout" }

/** A session's lifecycle as a wait names it; `running` is a conversation
 *  whose turn runs. */
export type SessionAwaitState = "resting" | "alive" | "gone" | "running"

export type SessionMessagesInput = {
  id?: string
  afterRevision?: number
  limit?: number
}

/** A message as its mailbox holds it: `spoken` says the recipient's program
 *  has been handed it. */
export type SessionMailboxMessage = SessionMessage & { spoken: boolean }

export type SessionMessagesAnswer = {
  messages: SessionMailboxMessage[]
  nextRevision: number
}

/** A station's own message, named by the `requestId` it sent it under. */
export type SessionMailWithdrawInput = { id: string; requestId: string }

/** Whether an unspoken message was taken out; a message already spoken, or
 *  none under that `requestId`, leaves the mailbox as it was. */
export type SessionMailWithdrawAnswer = { withdrawn: boolean }

export type SessionAwaitInput = {
  message?: { afterRevision: number }
  session?: { id: string; until: SessionAwaitState }
  timeoutMs?: number
}

/** What a conversation spawn asks for — the launch is derived from the
 *  program the conversation starts on, so only the conversation's own facts
 *  ride here. `program` names that program by its catalog id, one the
 *  station's machine offers (AG-03); absent, the station's declared agent.
 *  `model` and `thinkingLevel` are worn before the first prompt, recorded,
 *  and re-worn at every revive: the one way a lane carries an explicit
 *  configuration. */
export type ConversationSpawnDetails = {
  program?: string
  prompt?: string
  cwd?: string
  env?: Record<string, string>
  /** Skills this one conversation carries beside its program's, on
   *  whichever program it runs: recorded with it, so a revive, a fork and a
   *  program switch keep them. */
  skills?: Skills
  model?: AgentModel
  thinkingLevel?: string
  /** Explicit account alias. `own` pins the program's sign-in even when
   * the policy beneath the spawn later names a managed account. */
  account?: string
  /** A seat this station declares: the session runs under that seat's fence
   *  and ladder from now on. Only a station's own code names one. */
  seat?: string
  /** `true` keeps the program running while it sits settled: the daemon's
   *  idle release (`agents.release.afterIdleMinutes`) never stops it.
   *  `sessions.keepAlive` changes it later. */
  keepAlive: boolean
}

/** A conversation recorded resting: its program is not started until it
 *  is revived, so it carries no prompt of its own. */
export type RestingConversationSpawnDetails = Omit<ConversationSpawnDetails, "prompt">

/** What a conversation runs on: a program by its catalog id, and — when
 *  named — the model, the effort and the account it wears there. */
export type AgentChoice = {
  program: string
  model?: AgentModel
  effort?: string
  account?: string
}

/** One rung the fallback ladder passed over on its way down: whose account,
 *  which model it wears there, and the window that kept it out
 *  (`signed_out` among them), spent until when or `null` when no time is known. */
export type SkippedRung = { program: string; account: string; model: AgentModel | null; window: string; until: string | null }

/** The agent a spawn was meant for, when its account was spent and the
 *  fallback ladder started it elsewhere: until when, in which window, every
 *  rung it skipped, in the order it walked them, and why the rung it landed
 *  on could not run the model it was asked for, when it could not. */
export type SpawnFallbackFrom = { program: string; window: string; resetsAt: string; skipped: SkippedRung[]; modelChanged?: string }

/** Where a conversation spawned with this choice would start. */
export type SessionLandingInput = { stationId: string; program: string; model?: AgentModel; thinkingLevel?: string; account?: string; seat?: string }

export type SessionLanding = { program: string; model?: AgentModel; thinkingLevel?: string; fallbackFrom?: SpawnFallbackFrom }

/** The ledger mark keeping a rung out right now: its window, until when
 *  (`null` when no time is known) and the provider's words for it. */
export type StationLadderSpent = { readonly window: string; readonly until: string | null; readonly reason: string | null }

export type StationLadderRung = { readonly program: string; readonly account: string; readonly model: AgentModel | null; readonly spent: StationLadderSpent | null }

/** The agent ladder serving a station, its rungs in walking order. */
export type StationLadder = { readonly name: string; readonly rungs: readonly StationLadderRung[] }

/** What a spawn answers: the session, and where it came from when it
 *  started on a fallback. */
export type SpawnAnswer = { id: string; fallbackFrom?: SpawnFallbackFrom }

/** One layer's words about an agent choice; a layer that names `program`
 *  discards the lower layers' model, effort and account. */
export type AgentOverride = Partial<AgentChoice>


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

/** A revive's guard. A conversation's revive is itself one admitted input:
 *  it advances inputRevision, so a caller holding a revision can revive only
 *  while nobody else has written to or revived the session since. */
export type SessionRevealInput =
  | { readonly file: string; readonly line?: number }
  | { readonly board: string; readonly shape?: string; readonly element?: string }

export type SessionAskRequest = {
  context: string
  questions: { question: string; options: { label: string; consequence: string }[] }[]
  waits: boolean
  assumption?: string
  reliesOn?: string[]
  about?: { board: string; shape: string; element?: string }
}

export type SessionAskAnswer = { ask: string; message: string }

export const STATION_ASK_ANSWERS = Object.freeze(["words", "secret"] as const)

export type StationAskAnswer =
  | { kind: "words"; options: { label: string; consequence: string }[] }
  | { kind: "secret"; open(): Promise<string> }

export type StationAskRequest = {
  context: string
  question: string
  answer: StationAskAnswer
  answered(value: string): Promise<string>
  closed(why: string): void
}

export type SessionDoubleAnswerInput = { ask: string; values: string[]; by: { kind: "session"; sessionId: string } }

export type SessionWithdrawAskInput = { ask: string; why: string; answeredElsewhere?: string }

export type SessionAnswerAskInput = { ask: string; values: string[]; source: AskAnswerSource }

/** What follows a revive. `continue` speaks "Continue the interrupted work."
 *  when the daemon had cut the conversation's turn short; `words` leaves the
 *  turn to the prompt the caller sends next — the person's words win. */
export type ReviveThen = "continue" | "words"

export type SessionReviveOptions = {
  then: ReviveThen
  /** Restart a live idle conversation while keeping its session and history.
   *  Requires expectedInputRevision so the user's view cannot refresh newer input. */
  refresh?: boolean
  /** Checked against the session's inputRevision in the same durable write
   *  that revives it; a moved revision refuses it, as sessions.prompt. An
   *  alive session with this revision is the usual successful no-op unless
   *  refresh is true. */
  expectedInputRevision?: number
}

export type ConversationPromptInput = {
  id: string
  message: string
  attachments?: UploadedFile[]
  /** How the words meet a running turn: `queue` lands them after it, `steer`
   *  in it. An idle conversation takes either as its next turn; whatever its
   *  program cannot take mid-turn, Tend holds until the turn ends. */
  delivery: MessageDelivery
  /** What this prompt leaves in the person's sent history (↑ / ↓): their
   *  words as they typed them, before anything Tend attached — or null,
   *  for a prompt nobody typed. */
  recall: string | null
  /** The same id with the same prompt again is a no-op, so an uncertain
   *  prompt can be retried without saying it twice; the same id with a
   *  different prompt is refused. A prompt the program refused frees its id. */
  requestId?: string
  /** Checked against the session's inputRevision in the same durable write
   *  that admits the prompt; a moved revision refuses it, as sessions.send. */
  expectedInputRevision?: number
}

/** What became of a prompt: `started` began a turn now; `queued` waits behind
 *  a running turn inside the program; `held` waits inside Tend for that turn to
 *  end; `handled` was taken by the program without starting a turn, so nothing
 *  runs from those words; `repeated` is a retry under a requestId whose words
 *  already went once. */
export type ConversationPromptTurn = "started" | "queued" | "held" | "handled" | "repeated" | "recalled"
export type ConversationPromptAnswer = { readonly turn: ConversationPromptTurn }

/** The unsent words in one conversation's composer. Kept deliberately
 * text-only: uploaded files retain their existing temporary lease until a
 * future persisted-composer owner is designed for them. */
export type ConversationDraftInput = {
  id: string
  draft: string
}

export type ConversationForkInput = {
  id: string
  entryId: string
}

export type ConversationForkAnswer = {
  cancelled: false
  /** The selected user message, restored into the caller's composer. */
  text: string
  readonly id: string
}

/** Which queued messages to take back: the one whose words are `message`
 *  as the queue shows them, or every one when `message` is null. */
export type ConversationWithdrawInput = {
  id: string
  message: string | null
}

/** One queued message taken back before it was delivered: its words as
 *  queued, the words the person typed for it (null when nobody typed it),
 *  and its files, ready to go back into a composer. */
export type ConversationWithdrawn = {
  readonly message: string
  readonly recall: string | null
  readonly attachments: readonly UploadedFile[]
}

export type ConversationWithdrawAnswer = {
  readonly withdrawn: readonly ConversationWithdrawn[]
}

/** A stop's answer, given once the interrupt is sent: whether a turn is
 *  being stopped, and the person's messages Tend still held. Words the
 *  program had and takes back afterwards return to his draft. */
export type ConversationRecallAnswer = {
  readonly stopping: boolean
  readonly withdrawn: readonly ConversationWithdrawn[]
}

/** Stop the person's latest turn and take back what he said that the
 *  program has not answered yet. */
export type ConversationRecallInput = {
  id: string
}

/** A garden's board: the Tendy's id whose garden it is, or Home's id
 *  (`"home"`). */
export type GardenBoardInput = { readonly garden: string }

/** One edit to a garden's board: `{ kind: "add", region }`,
 *  `{ kind: "move", region, area }` or `{ kind: "remove", region }`. */
export type GardenBoardProposeInput = { readonly garden: string; readonly edit: Readonly<Record<string, unknown>> }

export type GardenBoardDropInput = { readonly garden: string; readonly proposal: string }

/** A Tendy and the Tendy it now grows under, or Home's id (`"home"`). The
 *  Tendies it started come with it. */
export type SessionAdoptInput = { readonly id: string; readonly parent: string }

/** Which Tendy is Home's: `{ kind: "tendy", id }`, or `{ kind: "none" }`. */
export type GardenHomeSetInput = { readonly tendy: HomeTendy }

/** Which waiting message to speak into the running turn now: the one whose
 *  words are `message` as the queue shows them. */
export type ConversationSteerInput = {
  id: string
  message: string
}

/** The desk's closed answer to an ask, as the wire carries it: a choice
 *  naming one of the ask's own option values exactly, several `choices`
 *  where a select takes them, the person's own words, a whole `answers`
 *  group for a `questions` ask, or a cancel. Nothing resolves by label or
 *  position. */
export type ConversationRespondInput = {
  id: string
  requestId: string
  answer: ConversationAnswer
}

/** One gesture per call (decision D2). A program change may carry one model
 *  choice for that target: the hidden target admits both before the one
 *  durable swap, so a retry cannot half-apply the pair. Other calls still
 *  change one setting the program described — five ids are reserved
 *  (`ProgramDescription`) — with a choice/text string or null for an action. */
export type ConversationSettingChange = {
  setting: string
  value: string | null
  /** Only with `setting: "program"`: choose this exact model on the
   * hidden target child before the program and model commit together. */
  targetModel?: { value: string }
}

/** The wire carries the same closed shape plus its target. */
export type ConversationConfigureInput = { id: string } & ConversationSettingChange

/** The named ladder a conversation walks until it is unpinned. */
export type SessionPinInput = { id: string; ladder: string }

/** What a page left behind when it carried an item head-first: Tend's own
 *  count of what waits behind a content read, and the daemon's bounded
 *  witness for the whole text it was cut from (and for the words the hand
 *  submitted, when Tend appended an attachment manifest to them). */
export type ConversationPreview = {
  omitted?: { bytes: number; lines: number }
  fingerprint?: string
  submittedFingerprint?: string
}

/** One transcript row as the wire carries it: Tend's reading vocabulary,
 *  the program's cursor once the durable record named it, the page's
 *  preview facts when the row was shaped, and the parts of a turn the
 *  person sent through Tend. */
export type ConversationTranscriptRow = {
  item: ConversationItem
  cursor?: string
  preview?: ConversationPreview
  turn?: SentTurn
  said?: Said
}

/** The pull-read of a conversation. `held` says whether this daemon holds
 *  live conversation state; when false, `items` are read from the
 *  program's own transcript file through its transport. */
export type ConversationTranscriptAnswer = {
  epoch: number
  revision: number
  /** The durable input revision used to guard a later explicit idle refresh. */
  inputRevision: number
  draft: string
  status: ConversationStatus
  /** The program's own word for an operation that refuses new words. */
  busy: string | null
  held: boolean
  items: readonly ConversationTranscriptRow[]
  pendingRequests: readonly ConversationAskRequest[]
  statusLine: string | null
  chips: readonly ConversationChip[]
  queue: readonly { delivery: MessageDelivery; message: string; said?: Said }[]
  deliveries: readonly MessageDelivery[]
  program: ProgramDescription
  exit: { code: number | null; reason?: string } | null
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
  /** Present for a target-program catalog read. The unqualified read keeps
   * its original response shape. */
  sourceProgram?: string
  sourceSessionId?: string
  status?: "ok" | "unavailable"
  message?: string
}

/** Where a candidate program stands on the machine that would launch it
 *  (C8): `ready` — installed and its status command says signed in;
 *  `installed` — present, and either it declares no status command or the
 *  answer could not be read (then `reason` says so); `signed-out` — present
 *  but its status command says it is not signed in; `missing` — its
 *  executable is not on the launch PATH; `unavailable` — its launch could
 *  not be derived at all. */

/** One candidate program the session's owning station offers, and where it
 *  stands on that station's machine. `available` is whether a switch to it
 *  can be chosen — `ready` or `installed` — kept beside `state` so a reader
 *  written before the state existed keeps working. `reason` is the sentence
 *  a row shows when there is something to say. */
export type ConversationProgram = {
  id: string
  label: string
  /** An authored program's own mark (`AgentProgram.icon`); absent for a
   *  shipped program, whose mark a renderer finds by `id`. */
  icon?: string
  state: ConversationProgramState
  available: boolean
  reason?: string
  /** The efforts the program accepts (`AgentProgram.effort`); absent when
   *  it names none. */
  efforts?: readonly string[]
}

/** Every program the session's owning station offers, with the program
 *  the record currently runs. The current id comes from the durable record,
 *  so a record whose program is no longer in the catalog still names it. */
export type ConversationProgramsAnswer = {
  currentProgram: string
  programs: readonly ConversationProgram[]
}

export const SIGNED_OUT_WINDOW = "signed_out"

export const BUDGET_WINDOW = "budget"

export const RATE_LIMITED_WINDOW = "rate_limited"

export const MODEL_MISSING_WINDOW = "model_missing"

export const OUTAGE_WINDOW = "outage"

/** A usage limit the program reported in its own structured frames: the
 *  window it names, when that window resets (ISO 8601), how much of it is
 *  used (0 to 1), and whether the program refuses turns until then. */
export type UsageLimitMeanwhile = { readonly kind: "held"; readonly until: string | null } | { readonly kind: "moved"; readonly to: string }

export type UsageLimit = {
  readonly window: string
  readonly resetsAt?: string
  readonly utilization?: number
  readonly exhausted: boolean
  readonly detail: string
  readonly kind?: string
  readonly reason?: string
  readonly account?: string
  readonly meanwhile?: UsageLimitMeanwhile
}

/** A turn the model's provider refused to finish, as the program reported
 *  it in its own structured frames. */
export type ProviderRefusal = { readonly reason: "content_filter" }

export const CONTENT_FILTERED: ProviderRefusal = Object.freeze({ reason: "content_filter" })

export type StationLoadManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly byteLength: number; readonly sha256: string }[]
}

/** The files a carried replace proposes, relative to the subtree it names,
 *  each with its executable bit. Dot-names are allowed; the owner accepts
 *  only paths its `.tend-carry` lists. */
export type CarriedLoadManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly byteLength: number; readonly sha256: string; readonly executable: boolean }[]
}

/** Which carried tree a replace lands in: the station's `slot`, and the
 *  listed subtree under that slot's `from` it replaces. */
export type StationCarriedPath = { slot: string; path: string }

/** The commit message a replacement carries: a subject in the imperative
 *  (at most 72 characters) and a body saying what changed, why, and what
 *  was tested. Required for `operation.kind: "replace"`; the daemon refuses
 *  a replace without one. */
export type StationChangeMessage = { subject: string; body?: string }

/** Who changed a station, as the daemon knew the caller — never what the
 *  input claimed: a session whose action landed it, the user over the
 *  socket, or a station's own trusted code. */
export type StationChangeAuthor =
  | { kind: "session"; id: string; machine: string }
  | { kind: "user" }
  | { kind: "station"; id: string }

/** The files a change touched, derived from the two manifests. Each list is
 *  bounded; `omitted` counts the paths that did not fit. */
export type StationChangeFiles = {
  added: readonly string[]
  changed: readonly string[]
  removed: readonly string[]
  omitted: number
}

/** One entry of a station's git-styled change log: every in-place change —
 *  an agent's landed replacement, a Reload from the app, a `host.reload` —
 *  leaves one. `from` is null before the daemon had a reading of the tree;
 *  `to` is null when the tree it activated could not be read as a source. */
export type StationChange = {
  at: string
  requestId: string
  stationId: string
  from: string | null
  to: string | null
  files: StationChangeFiles
  author: StationChangeAuthor
  subject: string
  body: string
  /** Present on a change that landed in a carried tree rather than the
   *  station's own source: the slot, the subtree, and the resolved `from`
   *  on the owner. `from`/`to` are then the subtree's carry digests and
   *  `files` are paths under `from`. */
  carried?: StationChangeCarried
}

export type StationChangeCarried = { slot: string; path: string; from: string }

export type StationHistoryInput = { stationId: string;  limit?: number }

export type StationHistoryReceipt = { stationId: string; changes: readonly StationChange[] }
/** One action an agent of another station can be granted — `access: "all"`,
 *  or `delegable` beside `"user"` or `"station"` — as its station declares it. */
export type StationActionListing = {
  station: string
  stationTitle: string
  action: string
  /** The exact operation a grant names: `actions.<station>.<action>`. */
  operation: string
  title?: string
  description: string
  access: "all" | "user" | "station"
  delegable: boolean
  /** The input field matched against grant resources; absent = `@action`. */
  grantResource?: string
  /** The boolean input field every call — the person's included — must set to `true`; absent = none. */
  confirm?: string
  /** Whether it acts outside Tend or deletes something, as its station says; absent = neither. */
  effect?: "outside" | "deletes"
  /** Where its station runs: on this daemon, or on the machine its station
   *  declares — `host` as the declaration names it — read across the link. */
  runsOn: "here" | { host: string }
}

export type StationLoadInput = {
  /** Stable operation identity; reuse it to recover the original captured source. */
  requestId: string
  source: { machine: string; directory: string;  expectedManifest?: StationLoadManifest }
  destinationName: string
  /** Replacement requires the expected canonical source identity and digest. */
  operation: { kind: "create" } | { kind: "replace"; expectedStationId: string; expectedSourceDigest: string }
  /** The commit message; required for a replace, refused on a create. */
  change?: StationChangeMessage
}

/** A replace of one listed subtree of a station's carried tree on the
 *  owner, proposed from the machine the tree was carried to.
 *  `expectedSourceDigest` is that subtree's carry digest: sha256 of
 *  `JSON.stringify({ files: [[path, sha256, executable], …] })` over the
 *  subtree's files, paths relative to it, sorted by path. */
export type CarriedLoadInput = {
  requestId: string
  source: { machine: string; directory: string;  expectedManifest?: CarriedLoadManifest }
  destinationName: string
  operation: { kind: "replace"; expectedStationId: string; expectedSourceDigest: string; carried: StationCarriedPath }
  change: StationChangeMessage
}

/** What a carried replace wrote: the subtree under the resolved `from`,
 *  how many files the proposal held, and the symlinks it skipped. The
 *  station itself is not reactivated. */
export type CarriedLoadReceipt = {
  requestId: string
  stationId: string
  sourceDigest: string
  destinationName: string
  carried: StationChangeCarried & { files: number; skipped: readonly string[] }
  /** The change log entry the replace wrote. */
  change?: StationChange
}

export type StationLoadReceipt = {
  requestId: string
  stationId: string
  sourceDigest: string
  destinationName: string
  activation: { machine: string; fingerprint: string; revision: number }
  viewStatus: "absent" | "built" | "failed"
  /** The change log entry a replacement wrote. */
  change?: StationChange
}

export type StationSourceInput = { stationId: string;  files?: boolean }

/** A station hosted from a directory outside the stations root, for one
 *  of the caller's sessions. `owner.stationId` names the calling station;
 *  `expectedStationId` is the id the tree must declare. */
export type StationHostInput = {
  directory: string
  owner: { session: string; stationId: string }
  expectedStationId: string
}

export type StationHostReceipt = {
  stationId: string
  /** The whole directory fingerprint the host activated. */
  fingerprint: string
  /** The committed snapshot revision carrying the activation. */
  revision: number
}

/** A hosted station the caller lets go of, named by its id. */
export type StationReleaseInput = { stationId: string }

/** A running station's published source as the configuration owner holds it:
 *  the digest a replacement must name as `expectedSourceDigest`, and the
 *  manifest of the files it covers. */
export type StationSourceReceipt = {
  stationId: string
  destinationName: string
  sourceDigest: string
  manifest: StationLoadManifest
  /** Present when asked for: the manifest's files, contents base64. */
  files?: readonly { readonly path: string; readonly contents: string }[]
  /** What last changed this station's own source in place, when the daemon has a record; a carried replace into one of its slots is only in History. */
  latestChange?: StationChange
}

/**
 * The one handle, generic over YOUR draw shapes. Declare the region and
 * card types once in your station dir; both the station and the view
 * import them (type-only), and the compiler checks both halves of the
 * contract. Tend itself never reads a draw — the runtime's only demand is
 * JSON-serializable, enforced with a speakable error. The type parameters
 * default to `unknown` so untyped quick starts still work.
 */
export type UpdateStatusAnswer = { line: string }

/** Where the daemon installs station types, the tsconfig that points at
 *  them, and the build that runs. The directory's `.installed-by` names the
 *  build that installed them. */
export type StationTypesAnswer = { directory: string; tsconfig: string; build: string }

/** `build` names the one build id the caller means; omit it for whatever is ready. */
export type UpdateRequestInput = { build?: string }

/** The Tend app's update state after a request: its phase, the build it
 *  prepared, and what an install still waits for. */
export type UpdateSnapshotAnswer = {
  phase: string
  currentVersion: string
  version?: string
  staged?: { buildId: string; untested: boolean }
  waiting?: { conversations: number; remote: number; deploy: string | null }
  message?: string
}

/** What a reporter says about a problem with Tend. `evidence` carries the
 *  lines it saw — log lines, output — and is empty when there are none. */
export type ReportInput = {
  title: string
  tried: string
  happened: string
  expected: string
  evidence: readonly string[]
}

/** One call the daemon journaled for a reporter, with Tend's answer. */
export type ReportCall = {
  operation: string
  input: unknown
  outcome: "admitted" | "succeeded" | "refused" | "unknown"
  answer: string | null
  at: string
}

export type ReportSession = {
  id: string
  callsign: string
  displayName: string
  stationId: string
  stationVersion: string | null
  program: string | null
  model: string | null
}

export type ReportFiling =
  | ({ by: "agent"; at: string; session: ReportSession; calls: readonly ReportCall[] } & ReportInput)
  | ({ by: "station"; at: string; stationId: string; stationVersion: string | null } & ReportInput)

/** A problem with Tend, as one daemon holds it. Filings that met the same
 *  refusal or failure (the same operation and Tend's same answer) fold into
 *  one report; `count` is every filing, `filings` the first ones kept in
 *  full; `revision` grows with every filing the daemon writes. */
export type Report = {
  machine: string
  number: number
  revision: number
  title: string
  build: string
  fold: string | null
  count: number
  filings: readonly ReportFiling[]
}

/** One kind of trouble in a daemon's log: lines of the same shape (ids,
 *  counts and times aside) fold into one group with a count. `kind` names
 *  why the line was kept: an error, an action whose code threw, git exiting
 *  128, or an answer that stalled. */
export type LogSubject = { id: string; count: number; firstAt: string; lastAt: string }

export type LogGroup = {
  key: string
  kind: "error" | "threw" | "git" | "stall"
  message: string
  detail: readonly string[]
  count: number
  firstAt: string
  lastAt: string
  /** The sessions, reports, pull requests and machines its lines name,
   *  newest first, each with its own count; `moreSubjects` more were named. */
  subjects: readonly LogSubject[]
  moreSubjects: number
}

export type LogGroupListing = {
  hosts: readonly { machine: string; local: boolean; groups: readonly LogGroup[] }[]
  unreachable: readonly { machineId: string; detail: string }[]
}

/** A frame a station wears, as its host shows it: `kind` is the frame's
 *  kind (`loop-failing`, `settings-refused`, …; `frameTraitOf(kind)` says
 *  what it means), `detail` Tend's sentence. */
export type StationCondition = { kind: string; detail: string }

/** One station as the daemon that hosts it sees it: the directory its
 *  source lives in under the stations root (null when none holds it), the
 *  version it runs (null when it runs none), every frame it wears, and —
 *  while a frame its code threw stands — that throw's first frames, each
 *  naming the station's own file as `<destinationName>/<path>:<line>:<column>`
 *  (empty otherwise). */
export type StationHealth = {
  stationId: string
  title: string
  destinationName: string | null
  activation: { fingerprint: string } | null
  conditions: readonly StationCondition[]
  stack: readonly string[]
}

export type StationHealthListing = {
  hosts: readonly { machine: string; local: boolean; stations: readonly StationHealth[] }[]
  unreachable: readonly { machineId: string; detail: string }[]
}

export type ReportReceipt = { machine: string; number: number; title: string; joined: number }

export type GiveFileInput = { path: string; label?: string }
export type GiveFileReceipt = { id: string; name: string; bytes: number }

/** One machine's memory as its own daemon reads it. A start waits rather
 *  than leave less than `floorBytes` available; `floor` says whether the
 *  person set that floor on this machine or it is the derived quarter. */
export type MachineMemory = {
  totalBytes: number
  availableBytes: number
  floorBytes: number
  floor: "set" | "derived"
  /** Starts in line for memory on this machine right now. */
  waiting: number
  /** Memory held for admitted starts the machine does not show yet;
   *  `null` from a daemon too old to say. */
  reservedBytes: number | null
  /** The share of the last minute some task waited for a CPU, in percent;
   *  `null` where the machine does not say, or from an older daemon. */
  cpuPressurePercent: number | null
  /** Automatic starts wait while CPU pressure is over this percentage;
   *  `null` from a daemon too old to say. */
  cpuLimitPercent: number | null
}

export type MemoryListing = {
  hosts: readonly { machine: string; local: boolean; memory: MachineMemory }[]
  unreachable: readonly { machineId: string; detail: string }[]
}

/** A station's ask to start work it calls heavy, on the machine that hosts
 *  it: `key` names the start (the same key asks again), `bytes` is what it
 *  will hold once running. */
export type MemoryAskInput = { key: string; bytes: number }

/** `admitted`: start it now. `waiting`: not yet — `ahead` starts go first;
 *  ask again with the same key. */
/** `for`: what the start waits for, memory or, for an automatic start, a
 *  saturated CPU. */
export type MemoryAskAnswer = { state: "admitted" } | { state: "waiting"; ahead: number; for: "memory" | "cpu" }

/** `newest`: the machine's newest report revision, answered only to a
 *  listing asked with `since`; a host without it is an older daemon that
 *  listed every report. */
export type ReportListing = {
  hosts: readonly { machine: string; local: boolean; reports: readonly Report[]; newest?: number }[]
  unreachable: readonly { machineId: string; detail: string }[]
}

/** `since`: per machine, the newest revision already read; each machine
 *  answers only the reports changed after it. */
export type ReportListInput = { since?: Readonly<Record<string, number>> }

export interface Tend<Region = unknown, Card = unknown> {
  /** Host asynchronous work for exactly this station activation. This is
   *  lifecycle machinery, not a Tend verb. */
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  isolate: {
    /** Run a source string in a Tend-owned isolate: a child process with an
     *  empty environment whose realm holds only the language's intrinsics.
     *  The code reaches out only through `api`, the handlers given here,
     *  whose `signal` aborts when the run ends; the run is bounded by its
     *  timeout and its api calls, and stops when the activation retires.
     *  Trusted station code only; never an agent tool. */
    run(input: IsolateRunInput): Promise<IsolateAnswer>
  }
  /** Verb: draw to the station — the region's interior. */
  draw(view: Region): Promise<void>
  /** The admitted values of this station's declared settings, defaults
   *  filled, frozen; `settingsOf(schema, tend.settings, id)` types them. An
   *  undeclared station reads an empty record. */
  readonly settings: Readonly<Record<string, unknown>>

  /** Trusted station code only — no wire verb, no agent tool. The provider
   *  credentials this station declared, held by the daemon that hosts it:
   *  each host keeps its own and none crosses the machine link. */
  credentials: {
    /** Read: the entered value of a credential this station declares. An
     *  absent one refuses with where to enter it. */
    read(name: string): Promise<string>
    /** Verb: store a new value for a credential this station declares
     *  `writable: true` — a rotated refresh token. Any other is refused. */
    write(name: string, value: string): Promise<void>
  }

  stations: {
    load(input: CarriedLoadInput): Promise<CarriedLoadReceipt>
    load(input: StationLoadInput): Promise<StationLoadReceipt>
    /** Read: the digest and manifest of a running station's source, as the
     * configuration owner holds it — what a replacement names as
     * `expectedSourceDigest`. A source the owner cannot publish (a symlink
     * inside it, a dot-file) is refused with the reason. */
    source(input: StationSourceInput): Promise<StationSourceReceipt>
    /** Read one offered program's public cached model snapshot, even when
     * this station has no sessions. No agent process is started. */
    models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
    /** Read: the agent ladder serving this station, after its fence and
     * price gate, with the mark keeping each spent rung out right now.
     * `null` when no ladder serves it. A station reads only its own. */
    ladder(input: { stationId: string }): Promise<StationLadder | null>
    /** Read: a station's change log, newest first — one entry per in-place
     * change with its author, digests, file delta, subject and body. A
     * hosting daemon answers what the owner shipped it. */
    history(input: StationHistoryInput): Promise<StationHistoryReceipt>
    /** Read: every station this daemon and each machine it reaches host,
     * with the version each runs and the frames each wears. */
    health(): Promise<StationHealthListing>
    /** Read: where this daemon installs station types and the build that
     * runs. Only the daemon on the computer that runs the Tend app has them. */
    types(): Promise<StationTypesAnswer>
    /** Trusted station code only — no wire verb, no agent tool. Every
     *  running station's agent-callable actions, as declared: what a
     *  station offers the person to pick from when it grants its agents
     *  reach. It grants nothing; each call is still admitted against a
     *  current grant. A session-owned station is not listed. A reading
     *  daemon adds the stations each machine it reaches hosts, as that
     *  machine lists them, `runsOn` naming the host; a machine it cannot
     *  reach lists nothing this time. */
    actions(): Promise<StationActionListing[]>
    /** Trusted station code only — no wire verb, no agent tool. The daemon
     *  journal of calls made to this station's own actions — the person's
     *  and every agent's — in admission order, a bounded page at a time. It
     *  reads no other station's calls and never returns raw inputs. */
    calls(input?: GrantCallsInput): Promise<{ calls: StationCallSummary[]; next: string | null }>
    /** Trusted station code only — no wire verb, no agent tool. Host an
     * ordinary station tree from a directory outside the stations root,
     * owned by a session; it lives until released or its owner leaves the
     * document. No journal, no pin, no view. Same owner and id with the
     * same fingerprint answers the standing activation; a new fingerprint
     * re-activates in place. The owned station's own handle refuses
     * `stations.*` and `sessions.spawn`, and its tree declares no `loop`. */
    host(input: StationHostInput): Promise<StationHostReceipt>
    /** Trusted station code only — no wire verb, no agent tool. Release a
     * station this station hosts for one of its sessions: its code stops
     * and its record leaves; nothing is killed. Resting sessions in it go
     * home; running ones keep it under owner-gone until they rest. Released
     * again by the station that owned it, or after its owner left, it sends
     * every session home and goes. An id nothing holds answers quietly;
     * anyone else's is refused with the reason. */
    release(input: StationReleaseInput): Promise<void>
  }

  /** @deprecated alias of `stations`, dies in the alpha after this one ships */
  contexts: Tend<Region, Card>["stations"]

  requests: {
    /** Verb: open a durable request to a station on this daemon. The sender
     *  is stamped from the caller's credential. The request is durable once
     *  the call returns; the receiver finds it in `ctx.requests` on its next
     *  run, and the sender reads its outcome from `ctx.asked`. */
    open(input: RequestOpenInput): Promise<{ id: string }>
    /** Verb: update or clear the progress note on a pending request
     *  addressed to the station that holds this handle. The note is part of
     *  its pending outcome and both sides can read it with `requests.list`. */
    progress(input: RequestProgressInput): Promise<void>
    /** Verb: answer a pending request addressed to this station, once —
     *  with a result or with a refusal. The person may answer any. */
    settle(input: RequestSettleInput): Promise<void>
    /** Verb: drop a request this sender opened once it is no longer
     *  pending; the person may drop any request, pending or not.
     *  Forgetting an id that stands nowhere is fine. */
    forget(input: RequestForgetInput): Promise<void>
    /** Read: whole requests, input and outcome included, oldest first —
     *  those addressed to or opened by a station, or one by id. */
    list(input?: RequestListInput): Promise<RequestListAnswer>
  }

  actions: {
    /** Trusted station code only — no wire verb, no agent tool. Run an
     *  action as if the session `as` had called it. `as` is a session this
     *  station holds now: its own, or one standing in a station one of its
     *  own sessions owns. The call meets the grant admission that session's
     *  own call would meet, issued by the station it stands in; it is
     *  journaled as that session's call, marked `via` this station. An
     *  action the person keeps, one that asks for confirmation, and one on
     *  a station another daemon hosts are refused. */
    invoke(input: ActionInvokeInput): Promise<unknown>
    /** Trusted station code only. A dry run of `invoke`: the same held-session,
     *  access, confirmation, remote-station and grant admission, without
     *  running the action or journaling a call. A grant the issuer reviews
     *  answers `ok`: the review happens when the call is made. */
    check(input: ActionInvokeInput): Promise<ActionCheckAnswer>
  }

  grants: {
    /** Verb: mint an authority record for one session. `for: "session"`
     *  authorizes ordinary agent tools/actions; `for: "user"` delegates
     *  an opted-in user action.
     *  The issuer is derived from the authenticated station, never input.
     *  This is trusted station code only and is never an agent tool. */
    mint(input: GrantMintInput): Promise<GrantMintAnswer>
    /** Verb: revoke an issued grant by id, or close one session's epoch even
     *  if its mint result was lost. A closed epoch can never be re-minted. */
    revoke(input: GrantRevokeInput): Promise<void>
    /** Read: bounded daemon journal entries for grants this trusted station
     * issued, including revoked grants. No raw action input leaves core. */
    calls(input?: GrantCallsInput): Promise<GrantCallsAnswer>
  }

  permissions: {
    /** Read: the calls this daemon's gate judged, newest first — for one
     *  session or all. Trusted station code and the person; never an agent. */
    checks(input?: PermissionChecksInput): Promise<PermissionChecksAnswer>
    /** Verb: let one refused call run once more, exactly as it was made.
     *  The agent hears that it may try again. Never an agent. */
    allowOnce(input: PermissionAllowOnceInput): Promise<PermissionCheck>
    /** Verb: judge a command run on behalf of one of this station's sessions
     *  as that session's own shell call, at its program's door. The gate
     *  keeps the checker's own allow for that session, command and cwd until
     *  the session's gate policy changes or a refusal is recorded for it, so
     *  ask before every run. Trusted station code only; never an agent. */
    judgeCommand(input: PermissionJudgeCommandInput): Promise<PermissionJudgment>
  }

  updates: {
    /** Read: Tend's update state as the one line the Tend app shows on the
     *  board and in Settings — `alpha.86 ready`, `alpha.86 waits: 1
     *  conversation`, `alpha.85 is running`. The daemon holds the line the
     *  app last reported; before that it refuses, saying so. */
    status(): Promise<UpdateStatusAnswer>
    /** Verb: ask the Tend app to install the build that is ready, as its
     *  Install press does: it waits for idle conversations, then switches. */
    install(input?: UpdateRequestInput): Promise<UpdateSnapshotAnswer>
    /** Verb: ask the Tend app to switch to the build that waits now, as its
     *  Switch now press does. */
    switch(input?: UpdateRequestInput): Promise<UpdateSnapshotAnswer>
  }

  code: {
    /** Verb: keep a piece of code under a name in the calling session, to
     *  run again with new arguments through `code.run`. Saving a name again bumps its
     *  revision; its kind stays the one it was first saved with. It goes
     *  when the session is archived or deleted. A session's own call only. */
    save(input: SavedCodeSaveInput): Promise<SavedCodeEntry>
    /** Read: the calling session's saved code, without sources. */
    list(): Promise<SavedCodeListing>
    /** Read: one of the calling session's saved code, source included. */
    get(input: SavedCodeNameInput): Promise<SavedCode>
    /** Verb: forget one of the calling session's saved code. */
    remove(input: SavedCodeNameInput): Promise<void>
    /** Verb: run one of the calling session's saved programs in a Tend-owned
     *  isolate. Its one binding, `tools`, calls Tend's tools as the session,
     *  each judged by the session's gate under its grants. */
    run(input: SavedCodeRunInput): Promise<SavedCodeRunAnswer>
    /** Trusted station code only — no wire verb, no agent tool. Read: the
     *  saved code of a session this station holds, sources included, in
     *  name order. The station shows it; it never keeps or runs it. */
    held(input: SavedCodeHeldInput): Promise<SavedCodeHeld>
    /** Trusted station code only — no wire verb, no agent tool. Read: the
     *  same saved code as `held`, without sources, for drawing it. */
    heldList(input: SavedCodeHeldInput): Promise<SavedCodeListing>
  }

  reports: {
    /** Verb: report a problem with Tend itself — a refusal that looks wrong,
     *  a press that did nothing, an error Tend raised. The daemon attaches
     *  the facts (the session, its station and version, program, model,
     *  build, machine, and the reporter's latest calls with Tend's answers),
     *  and folds it into an open report of the same refusal or failure. */
    file(input: ReportInput): Promise<ReportReceipt>
    /** Read: every report this daemon and each machine it reaches hold,
     *  or with `since` only those changed after the revisions named. */
    list(input?: ReportListInput): Promise<ReportListing>
  }

  files: {
    /** Verb: a session gives the person a file it made; it downloads to the
     *  computer running the Tend app by itself. Station code gives none. */
    give(input: GiveFileInput): Promise<GiveFileReceipt>
  }

  memory: {
    /** Read: the memory of this machine and each machine it reaches —
     *  available, the floor a start may not cross, and how many starts
     *  wait for it. */
    machines(): Promise<MemoryListing>
    /** Trusted station code only — no wire verb, no agent tool. Ask this
     *  machine's memory line to start work the station calls heavy (a
     *  database). Never waits: answers `admitted` or `waiting`. A start
     *  admitted is counted against the machine until `settle` says it
     *  runs, or a minute at most; a waiting ask leaves the line with
     *  `withdraw` or when the station stops. */
    ask(input: MemoryAskInput): Promise<MemoryAskAnswer>
    /** Trusted station code only. This station's session starts work that
     *  blocks other agents (a Safety judgment): its start goes ahead of every
     *  other start waiting for memory, or its next start does when none
     *  waits yet. */
    ahead(input: { session: string }): Promise<void>
    /** Trusted station code only. The admitted start runs (or never
     *  will): the machine now shows what it holds, so the line stops
     *  counting it. A key not admitted answers quietly. */
    settle(input: { key: string }): Promise<void>
    /** Trusted station code only. Leave the memory line: the start is no
     *  longer wanted. A key not in line answers quietly. */
    withdraw(input: { key: string }): Promise<void>
  }

  logs: {
    /** Read: the trouble in this daemon's log and each reachable
     *  machine's, folded into groups. A daemon reads its log only when
     *  asked, from where its last read stopped. */
    groups(): Promise<LogGroupListing>
  }

  board: {
    /** Verb: draw on a conversation's whiteboard — geometry only, ops in
     *  order; `create: true` starts a new board, and an unknown id without
     *  it refuses, naming the live boards. Station code and the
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
    /** What the person says about a board: comments pinned to a shape or
     *  to an element inside an HTML shape. A comment is the person's DRAFT
     *  until the person sends a batch of them to one session as one
     *  message; from then on either hand replies under it and marks it
     *  resolved. A draft is never shown to anyone but the person — no read
     *  here answers one. */
    comments: {
      /** Read: the sent comments on a board (or on every board the caller
       *  may read), open ones by default, each with its thread. Scoped like
       *  `board.read`. Never a draft. */
      list(input?: BoardCommentsListInput): Promise<BoardCommentsListAnswer>
      /** Verb, the person's alone: start a draft on a shape (or an element
       *  of an HTML shape) — or, naming `comment`, rewrite a draft's words. */
      draft(input: BoardCommentDraftInput): Promise<BoardCommentDraftAnswer>
      /** Verb, the person's alone: send drafts — every draft on the board,
       *  or the ones named — to one session as ONE message, and mark them
       *  sent in the same commit. Refused whole, drafts kept, when the
       *  message cannot be delivered. */
      send(input: BoardCommentsSendInput): Promise<BoardCommentsSendAnswer>
      /** Verb: reply under a sent comment, in the caller's own hand. */
      reply(input: BoardCommentReplyInput): Promise<void>
      /** Verb: mark a sent comment resolved — or, with `resolved: false`,
       *  open again. */
      resolve(input: BoardCommentResolveInput): Promise<void>
      /** Verb: move every resolved comment on a board to its history. */
      clearResolved(input: BoardCommentsClearResolvedInput): Promise<void>
      /** Verb, the person's alone: delete a comment, draft or sent. */
      delete(input: BoardCommentDeleteInput): Promise<void>
    }
  }

  gardens: {
    board: {
      /** Read: a garden's board — its locked template and the proposals
       *  waiting on it, in the order they apply. */
      read(input: GardenBoardInput): Promise<GardenBoard>
      /** Verb: propose one change to the board of a Tendy this station
       *  holds. Locking it is the person's press. Answers its id. */
      propose(input: GardenBoardProposeInput): Promise<{ id: string }>
      /** Verb: drop a proposal this station made. */
      drop(input: GardenBoardDropInput): Promise<void>
    }
  }

  sessions: {
    /** Verb: spawn a session — a terminal launch, a conversation on the
     *  station's declared agent program, or a conversation recorded
     *  `resting`, whose program is never started until it is revived (§4
     *  law: a conversation is still a session, so there is no second spawn
     *  verb). Exactly one of the three — the `never` halves make carrying
     *  two a compile error, not just a runtime refusal. */
    spawn(
      input:
        | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; conversation?: never; resting?: never; link?: SpawnLink; parent?: string; unlisted?: true }
        | { displayName: string; subtitle?: string; refs?: SessionRef[]; resting: RestingConversationSpawnDetails; launch?: never; conversation?: never; link?: SpawnLink; parent?: string; unlisted?: true }
        | {
            displayName: string
            subtitle?: string
            /** What this session is on (§4): the subjects it refs. Set at
             *  spawn, replaced whole on rename. */
            refs?: SessionRef[]
            conversation: ConversationSpawnDetails
            launch?: never
            resting?: never
            link?: SpawnLink
            /** The Tendy that starts this one: it grows in that Tendy's
             *  garden, on whatever machine either runs. A Tendy of any role
             *  may start under a Tendy of any role. The wire carries it as
             *  `parentId`. Absent = it grows in Home. */
            parent?: string
            /** Kept out of every list the person reads — sidebar, palette,
             *  counts — until `sessions.show`; still openable by id and
             *  seen by its owning station. */
            unlisted?: true
          },
    ): Promise<SpawnAnswer>
    /** Read: where a conversation spawned on this program would start — the
     *  same program, or the fallback ladder's next rung while its account is
     *  spent. Nothing is started. */
    landing(input: SessionLandingInput): Promise<SessionLanding>
    /** Verb: revive a dead session — clears the terminal's remnant of it,
     *  re-runs the recorded launch: same id, same card. Reviving an
     *  alive session is a successful no-op. `then` says what follows: a
     *  bare revive passes `continue`; a revive that delivers words next
     *  passes `words`. `expectedInputRevision` is checked in the same
     *  durable write that revives it. */
    revive(id: string, options: SessionReviveOptions): Promise<void>
    /** Verb: move a session to another station — ownership only, and legal
     *  only between stations declaring the same machine and terminal. */
    move(id: string, stationId: string): Promise<void>
    /** Verb: give a Tendy this station holds a new parent — another Tendy,
     *  on any machine, or Home (`"home"`). The Tendies it started come with
     *  it, whatever their roles. Refused for a parent inside its own
     *  garden. */
    adopt(input: SessionAdoptInput): Promise<void>
    /** Verb: update a session's card UI — the caller's slot on that card. */
    draw(id: string, card: Card): Promise<void>
    /** Verb: put something in front of the person on a session's Desk —
     *  a file in its working folder (at a line, when given) or one of its
     *  own boards (framed on a shape, when given). A Desk on screen opens
     *  it at once; otherwise the next time the session is opened. */
    reveal(id: string, what: SessionRevealInput): Promise<void>
    /** Verb: ask the person questions without stopping work. The answer
     *  arrives later as a message from the person. */
    ask(id: string, input: SessionAskRequest): Promise<SessionAsk>
    /** Verb: ask the person one question whose answer goes to this station
     *  code, never mailed with its value. A `secret` answer is taken in a
     *  hidden field, its address from `open` when the person opens it, and
     *  kept nowhere. `answered` turns the value into the words the session
     *  hears in its place; throwing refuses it, the person sees why and the
     *  question stays open. `closed` hears it ended unanswered. */
    askForStation(id: string, input: StationAskRequest): Promise<SessionAsk>
    /** Verb: withdraw an open ask this station raised, saying why: it
     *  leaves the person's Questions, the why kept in its history. */
    withdrawAsk(id: string, input: SessionWithdrawAskInput): Promise<void>
    /** Verb, the person's: answer an ask with one value per question. A
     *  station answers only for the person's double, `by` a session it holds,
     *  and only an ask an agent raised. */
    answerAsk(id: string, input: SessionAnswerAskInput | SessionDoubleAnswerInput): Promise<void>
    /** Verb, the person's: the sign-in page a sign-in question stands for. */
    askOpen(id: string, ask: string): Promise<{ url: string }>
    /** Verb: archive a session — off the board into the document's
     *  archive, record kept whole; the terminal's session is killed. */
    archive(id: string): Promise<void>
    /** Verb, an agent's own: compact its conversation when the current
     *  turn ends, with `keep` as the compaction's instruction, then carry on
     *  with that note. Station code is refused. */
    compact(id: string, input: { keep: string }): Promise<void>
    /** Verb: restore an archived session — back onto its owning station's
     *  region, alive: false, revivable. A missing owner is a speakable
     *  error. */
    restore(id: string): Promise<void>
    /** Verb: permanently delete one session, live or archived — a running
     *  one stops first; its station's removal hook runs either way. */
    delete(id: string): Promise<void>
    /** Verb: permanently delete every archived session this caller owns.
     *  Each is attempted on its own: one already being deleted counts as
     *  on its way out, and each that could not be deleted is named with
     *  its reason. */
    deleteArchived(): Promise<DeleteArchivedAnswer>
    /** Verb: rename a session's authored identity. An omitted subtitle is
     *  preserved, `null` clears it, and a string replaces it. Omitted refs
     *  are preserved; a list replaces them whole; `null` or `[]` clears.
     *  `expectedIdentityRevision` is the revision read beside the identity
     *  being changed; once another rename has landed the rename is refused
     *  with `IdentityRevisionMoved`, carrying the identity that stands. */
    rename(id: string, rename: SessionRename): Promise<void>
    /** Read: one of this station's sessions' identity as it stands, with
     *  the identity revision a rename of it names. */
    identity(id: string): Promise<SessionIdentityAt>
    /** Verb: rest a conversation — its program stops; the session stays on
     *  its board, its words kept, revivable. Resting a resting one is a no-op. */
    rest(id: string): Promise<void>
    /** Verb: list a session spawned `unlisted` — it joins the sidebar
     *  and palette. Showing a listed session is a no-op. */
    show(id: string): Promise<void>
    /** Verb: `true` keeps a conversation's program running however long it
     *  sits settled; `false` lets the daemon's idle release stop it, its idle
     *  minutes counting from now. */
    keepAlive(id: string, keepAlive: boolean): Promise<void>
    /** Verb: pin a conversation to a named ladder inside its station's
     *  fence. It walks only that ladder, moving to its best free rung at
     *  the next idle, until it is unpinned. The person always may; an agent
     *  only through an action its station declares. */
    pin(input: SessionPinInput): Promise<void>
    /** Verb: give a pinned conversation back to its station's ladder; it
     *  moves to that ladder's best free rung at the next idle. Unpinning an
     *  unpinned conversation is a no-op. */
    unpin(id: string): Promise<void>
    /** Verb: send a coordination message to a session's mailbox. The author
     *  is stamped from the caller's credential, never from input. The send
     *  ends at a durable commit; the daemon then delivers the message to
     *  the recipient on its own — a running agent gets it at the end of its
     *  turn, a settled one takes it as its next turn, and a resting one is
     *  revived to hear it — so nothing has to poll a mailbox to be reached
     *  through it. Mail sent `when: "running"` is never the reason a turn
     *  starts or a session is revived: it is handed over only while a turn
     *  runs, and otherwise waits for the next turn that runs for another
     *  reason. Coordination messages grant no additional authority;
     *  an agent reaches any session on its daemon without a grant.
     *  Ordinary human conversation uses sessions.prompt. Reuse `requestId`
     *  to retry a send after uncertain delivery without saying it twice.
     *  A newly committed message to the session advances inputRevision;
     *  `to: "user"` mail does not. `expectedInputRevision` is checked in
     *  the same durable write as the append. `delivery` is required:
     *  `"queue"` waits for a running turn to end, `"steer"` asks the daemon
     *  to speak into it now; the answer is the delivery the recipient's
     *  program offers. The daemon stamps `meta` — the delivery, the station
     *  an action ran in and who pressed it, that station's declared tags —
     *  never the body. What station code sends is signed by the station,
     *  whoever pressed the action it ran in. */
    send(input: SessionSendInput): Promise<SessionSendAnswer>
    /** Verb: pass on words somebody else typed, signed as them — `said`
     *  names the person or the agent. Everything else is `send`'s. */
    relay(input: SessionRelayInput): Promise<SessionSendAnswer>
    /** Verb, trusted station code only: take back this station's own
     *  message, sent under `requestId`, from an archived session's mailbox
     *  while it is unspoken, so a restore never hears it. A standing
     *  session's mailbox is refused. */
    withdrawMail(input: SessionMailWithdrawInput): Promise<SessionMailWithdrawAnswer>
    /** Read: a page of coordination messages in revision order, each
     *  saying whether the recipient's program has been handed it
     *  (`spoken`). An agent reads only its own mailbox (its `id` is implied
     *  and another is refused); the user and station code may address any
     *  session. */
    messages(input?: SessionMessagesInput): Promise<SessionMessagesAnswer>
    /** Read: park until a coordination message arrives past a revision, a
     *  session's lifecycle reaches a state, or the bounded wait times out.
     *  Never polls, never holds the state writer. */
    await(input: SessionAwaitInput): Promise<SessionAwaitAnswer>
    /** Verb: speak into a conversation session — a prompt, a steer, or a
     *  queued follow-up. Refused for terminal sessions and resting ones.
     *  `requestId` makes a retry say nothing twice; `expectedInputRevision`
     *  is checked in the same durable write that admits the prompt.
     *  Answers what became of the words. */
    prompt(input: ConversationPromptInput): Promise<ConversationPromptAnswer>
    /** Verb: replace the conversation's durable unsent composer text.
     *  Empty text clears it. */
    draft(input: ConversationDraftInput): Promise<void>
    /** Verb: fork before a previous user message and restore its text. */
    fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
    /** Verb: start a conversation over — a fresh conversation with its
     *  own program, nothing carried into it, inside the same session: the
     *  same id, card, callsign, boards and their comments, working folder,
     *  station and grants. The earlier transcript stays readable above a
     *  "Started over" note. A running turn is stopped first; a resting
     *  conversation stands again. */
    restart(id: string): Promise<void>
    /** Verb: abort a conversation's streaming turn. */
    abort(id: string): Promise<void>
    /** Verb: take queued messages back before they are delivered — one,
     *  by its words, or all of them in the order they would have gone. */
    withdraw(input: ConversationWithdrawInput): Promise<ConversationWithdrawAnswer>
    /** Verb: stop the turn and take back the person's words the program
     *  has not answered: his queued messages, and the message that started
     *  the turn while no text or tool call has followed it, which leaves
     *  the conversation. After an answer has begun it is a plain stop. */
    recall(input: ConversationRecallInput): Promise<ConversationRecallAnswer>
    /** Verb: speak a message that waits for the turn to end into the
     *  running turn now, by its words. It keeps its author. Refused when no
     *  turn runs, the program cannot take a message mid-turn, or the message
     *  is no longer waiting. */
    steer(input: ConversationSteerInput): Promise<void>
    /** Verb: answer a conversation's pending extension-UI dialog. Tend
     *  relays the answer; it never answers for the user. */
    respond(input: ConversationRespondInput): Promise<void>
    /** Verb: one control change. `fork` returns this conversation to an
     * earlier user-message cursor for editing, without changing workspace files. */
    configure(input: ConversationConfigureInput): Promise<void>
    /** Read: recent/older/newer history page or an exact content segment.
     *  An agent reads a peer — a session `peers` lists for a ref it
     *  carries, archived ones included; station code reads its own sessions. */
    transcript: ConversationTranscriptReader
    /** Read: every session on this daemon carrying `ref` (equal kind and
     *  id), wherever it stands, archived ones included and unlisted ones
     *  left out. Station code asks for a ref one of its own sessions
     *  carries, or one some session carries pointing at this station
     *  (`target.station`); an agent asks for a ref it carries itself and
     *  is not its own peer. Tend compares refs; it never reads a kind.
     *  Any other ref is refused with `RefOutOfReach`. */
    peers(ref: SessionPeerRef): Promise<SessionPeersAnswer>
    /** Read: a page of the mail the sessions `peers` lists for `ref` sent
     *  one another — sender and recipient both listed and carrying it,
     *  archived ones included — as their mailboxes hold it. The newest
     *  `limit` messages before `before` (null: the newest), oldest first;
     *  `older` reads the page before. Reach is `peers`'s. */
    mailAmong(input: SessionMailAmongInput): Promise<SessionMailAmongAnswer>
    /** Read: the live agent's palette, or an authored model catalog while
     *  resting if the program declares one. `program` targets another offered
     *  program through its authored catalog or a same-program live session;
     *  it never starts a child just to populate a menu. */
    agentInfo(input: { id: string; program?: string }): Promise<ConversationAgentInfoAnswer>
    /** Read: every program the session's owning station offers, each
     *  with whether its executable is present, and the program the record
     *  currently runs. A read: nothing is spawned, archived, or written. */
    programs(input: { id: string }): Promise<ConversationProgramsAnswer>
  }
}

/** One stroke on a board (§board-geometry). `set` merges plain fields over
 *  a shape — never its id, kind, or link; those have their own ops. */
export type BoardOp =
  | { op: "edit"; id: string; element: string; before: string; after: string }
  | { op: "mark"; id: string; part: "shape" | "from" | "to"; quote: BoardCommentElement }
  | ({ op: "measure" } & BoardMeasure)
  | { op: "add"; shape: BoardShape; at?: number }
  | { op: "set"; id: string; fields: Record<string, unknown> }
  | { op: "replace"; shape: BoardShape }
  | { op: "remove"; id: string }
  | { op: "select"; ids: string[] }
  | { op: "link"; id: string; session: string }
  | { op: "link"; id: string; to: BoardTarget }
  | { op: "unlink"; id: string }
  | { op: "clear" }
  | { op: "rename"; name: string }
  | { op: "drop" }
  | { op: "restore" }

export type BoardPatchInput = {
  /** The conversation whose board this is. Implied for a session credential. */
  session?: string
  /** The station whose own board this is — a drawing that outlives any one
   *  conversation (a workspace may keep a notes board). Never together with `session`. */
  station?: string
  board: string
  /** Start this board: the id must not name a board the holder has. Without
   *  it the board must exist — an unknown id refuses, listing the live ones. */
  create?: boolean
  /** Apply only while this live board has exactly this revision. Zero means
   *  no live board yet and can guard `create: true`. Omit for an unguarded patch. */
  expectedRevision?: number
  ops: BoardOp[]
}

/** Who holds a board: a conversation, or a station. */
export type BoardOwnerRef = { session: string } | { station: string }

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
  /** The station whose own boards to read. Never together with `session`. */
  station?: string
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
  | { board: string; revision: number; width: number; height: number; mimeType: "image/png"; data: string; pages: Record<string, "captured" | "text" | "empty">; standIns?: string }

export type {
  BoardComment,
  BoardCommentAuthor,
  BoardCommentElement,
  BoardCommentReply,
  BoardCommentState,
  BoardCommentTarget,
}

/** Which board a comment call is about: a conversation's (implied for a
 *  session credential) or a station's own — never both — and its id. */
export type BoardCommentsAddress = {
  session?: string
  station?: string
  board: string
}

export type BoardCommentsListInput = {
  session?: string
  station?: string
  /** One board by id; absent reads every board the caller may read. */
  board?: string
  /** `open` (the default) is sent and not yet resolved. */
  state?: "open" | "resolved" | "all"
}

/** The sent comments per board, beside the drawing's current revision —
 *  so a comment made at an older revision reads as such. A named board is
 *  always answered; unnamed, only boards holding a matching comment are. */
export type BoardCommentsListAnswer = {
  owner: BoardOwnerRef
  boards: Record<string, { revision: number; comments: BoardComment[] }>
}

/** A new draft names its target; a rewrite names the draft instead. `at`
 *  is the board point the person pressed; `box` is the shape as the
 *  pressing hand painted it, so the daemon keeps the point's place on the
 *  shape even when the painted shape was ahead of the committed one. */
export type BoardCommentNewDraft = BoardCommentsAddress & { id: string; target: BoardCommentTarget; body: string }

export type BoardCommentRewrite = BoardCommentsAddress & { comment: string; body: string }

export type BoardCommentDraftInput = BoardCommentNewDraft | BoardCommentRewrite

export type BoardCommentDraftAnswer = { comment: string }

export type BoardCommentsSendInput = BoardCommentsAddress & {
  /** The session the comments go to: one that may draw on this board. */
  to: string
  /** The drafts to send; absent sends every draft on the board. */
  comments?: string[]
}

/** A recipient the send could not reach, with the drafts kept for it. */
export type BoardCommentsKept = { to: string; comments: string[]; detail: string }

/** The ids sent, in board order — every one of them is now `sent` — and
 *  the drafts kept for a recipient that failed. */
export type BoardCommentsSendAnswer = { sent: string[]; kept: BoardCommentsKept[] }

export type BoardCommentReplyInput = BoardCommentsAddress & { comment: string; body: string }

export type BoardCommentResolveInput = BoardCommentsAddress & {
  comment: string
  /** Absent or true resolves; false opens the comment again. */
  resolved?: boolean
}

export type BoardCommentsClearResolvedInput = BoardCommentsAddress & { board: string }

export type BoardCommentDeleteInput = BoardCommentsAddress & { comment: string }

/** What a file card names, and whether it can be opened from the
 *  conversation it was drawn on (DK-12).
 *
 *  Only the MACHINE is answered, and that is the whole of what Tend honestly
 *  knows here: reading a workspace file is the station's own action
 *  (`filesRead`), so whether the path is on disk is for the agent to check
 *  with the shell it already has. A card naming another machine, though,
 *  cannot be opened from this conversation whatever is on disk over there —
 *  a station may only read its own machine — and that is certain without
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
  anchors?: BoardAnchorReport[]
  /** One per file card this patch added or replaced. Absent where the patch
   *  carried none, and for a STATION board, which is not on one machine and
   *  so has nothing to say about this. */
  cards?: BoardCardReach[]
  /** One per page (html shape) this patch added, replaced or rewrote whose
   *  source holds parts the person will not see: scripts, links, remote
   *  images and the like, each named with what to do instead. Absent when
   *  every page is shown whole. */
  pages?: { id: string; removed: string[] }[]
  /** Each shape this patch added or changed that covers other shapes by their
   *  stored sizes, with each overlap's width and height. */
  overlaps?: BoardOverlap[]
}

/** What a session is on: a subject it refs by kind and id — a chip beside
 *  its name. `url` is where the subject lives outside Tend; `target` is the
 *  desk inside Tend that stands for it (another station's, usually), filled
 *  by the ref's author. Tend prints and opens refs; it never reads a kind. */
export type SessionRef = {
  kind: string
  id: string
  url?: string
  target?: { station: string; desk: string }
}

/** The ref peers share: only kind and id are compared. */
export type SessionPeerRef = Pick<SessionRef, "kind" | "id">

/** A session carrying the asked ref. `glance` is null for a terminal
 *  session; `station` is where it stands, or for an archived one, the
 *  station that owned it. */
export type SessionPeer = {
  id: string
  callsign: string
  displayName: string
  subtitle: string | null
  refs: SessionRef[]
  station: { id: string; name: string }
  archived: boolean
  glance: ConversationGlance | null
}

export type SessionPeersAnswer = { sessions: SessionPeer[] }

export type SessionMailAmongInput = {
  ref: SessionPeerRef
  before: string | null
  limit: number
}

/** One end of a message among peers. */
export type SessionMailEnd = { id: string; callsign: string }

/** A message one session sent another, both carrying the asked ref.
 *  `revision` is its number in the recipient's mailbox, the number the
 *  recipient's transcript row stamps on the letter it heard; `spoken` says
 *  the recipient's program has been handed it. */
export type SessionMailAmongMessage = {
  id: string
  revision: number
  at: string
  from: SessionMailEnd
  to: SessionMailEnd
  delivery: SendDelivery
  body: string
  tags: MessageTag[]
  via: MessageVia | null
  spoken: boolean
}

/** `older` reads the page before this one; null when this page holds the
 *  oldest message the mailboxes keep. */
export type SessionMailAmongAnswer = { messages: SessionMailAmongMessage[]; older: string | null }

/** Rename's identity object: what a session says about itself. */
export type SessionIdentity = {
  displayName: string
  subtitle?: string | null
  refs?: SessionRef[] | null
}

/** A session's identity as it stands, with the revision a rename names. */
export type SessionIdentityAt = {
  identityRevision: number
  displayName: string
  subtitle: string | null
  refs: SessionRef[]
}

/** A rename: the identity, and the identity revision it was read at. */
export type SessionRename = SessionIdentity & { expectedIdentityRevision: number }

/** A spawn's link (Q13): the shape on a board that will stand for the new
 *  session. The one accept writes the session and the link together, so
 *  the shape gains its session the instant the session exists. */
export type SpawnLink = {
  /** The conversation whose board holds the shape. Implied for a session
   *  credential; the user and station code name it. */
  session?: string
  board: string
  shape: string
}

/**
 * The board's glance at a conversation, as a station reads it on its own
 * sessions: facts written on coarse transitions (agent start/settled, a
 * dialog asked/answered, model change, child exit), never per delta. An
 * orchestrating station watches `revision` move to know a lane is alive —
 * no transcript pull, no session-file path. `statusLine` is the agent's own
 * `setStatus` hand, opt-in and agent-authored.
 */
export type ConversationGlance = {
  program: string
  status: ConversationStatus
  revision: number
  epoch: number
  pendingRequests: number
  /** How many questions to the person this session holds open, and how many of them it waits on. */
  asks: AskCounts
  model?: string
  thinkingLevel?: string
  contextPercent?: number
  /** How many of the program's own background tasks (subagents, background shells) are open; absent when none are, and from a daemon older than this field. */
  backgroundTasks?: number
  statusLine?: string
  /** What the agent is asking, in its own words, while it waits (ledger
   *  127) — and the shape an answer takes (R10): the request it names, its
   *  kind, a select's options. Both shed when the lane rests. */
  question?: string
  ask?: ConversationAsk
  /** Present while a usage limit holds the conversation and no agent on
   *  the fallback ladder is free: it waits for one to come back. `until` is
   *  when the earliest of them resets, or null when only a probe can tell. */
  waitingForAgent?: AgentWait
  /** Present while the program waits to start for its machine's memory. */
  waitingForMemory?: MemoryHold
  /** Present while a usage limit has moved the conversation off its program
   *  until that program's limit resets. */
  movedFor?: MovedFor
  /** How the last turn ended; absent while a turn runs and before the first ends. */
  turnEnd?: TurnEnd
}

/** Reads are props (§5): what a closure needs to know arrives as this. */
export type StationProps = {
  /** Canonical execution machine of this activation: local or resolved user@hostname, never the authored SSH alias. */
  machine: string
  id: string
  title: string
  /** This station's sessions, and those standing in a station one of them
   *  owns: a station reaches both alike. */
  sessions: Array<{
    id: string
    /** The session's word-pair name, the one people and agents call it by. */
    callsign: string
    inputRevision?: number
    /** Advanced by every rename that lands; a rename names the one it read. */
    identityRevision: number
    /** Immutable execution machine recorded at spawn, never a caller hint. */
    machine: string
    displayName: string
    subtitle?: string
    refs?: SessionRef[]
    alive: boolean
    /** The questions to the person this session holds on its board, open and
     *  recently answered, oldest first. */
    asks: readonly SessionAsk[]
    /** Present exactly when the session is a conversation. */
    conversation?: ConversationGlance
    /** When it was spawned / last moved (ISO); the wire's clocks. */
    createdAt?: string
    lastActiveAt?: string
    lastPromptAt?: string
    /** The session that delegated it, when it is a child. */
    parentId?: string
    /** Spawned unlisted and not shown yet. */
    unlisted?: true
    /** The hosted station it stands in, when it is not this station's own:
     *  a spawn may name only this station's own sessions as its parent. */
    hostedIn?: string
  }>
  /** Requests addressed to this station that are still pending, oldest
   *  first. Settle each with `tend.requests.settle`. */
  requests: StationRequest[]
  /** Requests this station opened, in any state, oldest first, until it
   *  forgets them. */
  asked: StationRequest[]
  /** The ladder of the agent policy on this station's daemon that serves
   *  this station — the one Settings › Agents edits — or null when no ladder
   *  names it. Its rules' `compactFromPercent` is the one compaction floor. */
  fallback: AgentFallback | null
  /** Moves each time an agent account is added to or removed from this
   *  station's daemon. Read it beside `fallback` to tell whether the agent
   *  configuration changed since a start was refused for it. */
  accountsRevision?: number
  /** Aborts when Tend stops this work: a loop pass when its loop stops,
   *  everything else when the activation retires (a reload, a removal, the
   *  daemon stopping). `tend.manage` work and `tend.sessions.await` already
   *  end with the activation; hand the signal to your own `fetch`, timers and
   *  subprocesses. Work that ignores it is let go after a short bound and
   *  reported as an unclean stop. */
  signal: AbortSignal
}

/** @deprecated alias, dies in the alpha after this one ships */
export type ContextProps = StationProps
