import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"
import { createHash } from "node:crypto"
import { isAbsolute } from "node:path"
import { Effect } from "effect"
import { callsignOf, sessionIdOfReference, takenCallsigns } from "../state/callsign"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { UNWATCHED, type MainThreadWatch, type PageReader } from "../runtime/main-thread-watch"
import { createTerminalRuntime, type TerminalSpawn } from "./terminal-runtime"
import { mapConcurrent } from "../runtime/map-concurrent"

import { narrateCondition } from "../stations/condition-narration"
import { archivedEntryOf, archiveIndexOf, type ArchiveIndexEntry } from "../state/archive-index"
import { PROMPT_REQUESTS_KEPT, SESSION_DESK_MAX_BYTES, cloneRefs, everySession, holdingStationOf, isConfiguredAgentLaunch, movedAway, programLabelOf } from "../state/state-document"
import type { ArchivedBy, ConversationPinnedBy, ConversationRunRecord, PromptRequestRecord, StationRecord } from "../state/state-document"
import { decodeAgentModel, decodeAgentOverride } from "../../../../packages/protocol/src/decode"
import { declaredSeatOf, NO_AGENT_OVERRIDE, offeredProgramsOf, resolveStationLaunch, stationAgentsOf, type StationAgents } from "../conversations/agent-policy"
import { ALLOW_EVERYTHING, allowed, type Fence } from "../conversations/agent-fence"
import { choiceRefusal, markRefusedModels, switchModelWithin, type StationModelGate } from "../conversations/model-limits"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { createProgramAdapterPathPolicy } from "../agents/source"
import { boardsKeepingAsks, createAsksWidget } from "./asks-widget"
import { ASKS_WIDGET_SHAPE, ASK_ARCHIVED_WHY, ASK_NO_PAGE, ASK_NO_TEXT, ASK_PERSON_ONLY, ASK_SIGNED_IN_WORDS, askInputOf, asksClosedOnArchive, type AskOpened, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { ASK_TEXTS_INLINE, askAnswerBody, withOpenAsksLine, askAnswerRequestId, createSessionAsks, type AskAnswerHandler, type AskAnswerHandlers, type AskTexts } from "./session-asks"
import { ASK_ANSWERED_PRIVATELY_WORDS, createStationAsks } from "./station-asks"
import { machineAskTexts } from "./ask-texts"
import type { MachineFileStore } from "../machines/machine-files"
import { createSignInAsks, type SignInAccounts } from "./sign-in-asks"
import { createStartFailedAsks, isStartFailed } from "./start-failed-asks"
import { createSessionMail, PreCommitSnapshotStaleError, STATION_CLOSURE, type SessionMail, type StationMailRun } from "./session-mail"
import { requireExpectedRevision, requireRevisionShape } from "./input-revision"
import { IdentityRevisionMoved } from "../../../../packages/tend/src/identity-revision"
import { createStationRequests, type StationRequests } from "../stations/station-requests"
import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-tree"
import { boardOfRole, createGardens, requireStartable, UNDECLARED_ROLE, withoutTendy, type GardenRole, type Gardens, type TendyParent } from "../gardens/gardens"
import { CORE_SOURCES } from "../../../../packages/protocol/src/garden-starter-boards"
import type { SourceCatalogue } from "../../../../packages/protocol/src/garden-template"
import { createMailDelivery, MAIL_READY, type HandedMail, type MailDelivery, type MailReadiness } from "./mail-delivery"
import {
  createSessionBoards,
  linkShapeInDocument,
  validateSpawnLink,
  type SessionBoards,
} from "./session-boards"
import { createSessionCode, withoutSavedCode, type SessionCode } from "./saved-code"
import { createBoardComments, type BoardComments } from "./board-comments"
import { createAskComments } from "./ask-comments"
import { createBoardPresence, type BoardPresence } from "./board-presence"
import { createPageCaptures, PAGE_CAPTURE_ANSWER_MS, PAGE_CAPTURE_GRACE_MS, PAGE_CAPTURE_LISTEN_MS, type PageCaptures } from "../boards/page-captures"
import { mailAmongOf, peersOf, requirePeer } from "./session-peers"
import type {
  RunRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { DECLARED_EPOCH, isDeclaredEpoch, type GrantUse, type SessionGrant, type SessionGrantStore } from "./grant-store"
import { createCallGate, type CallGate, type GateAnswer } from "../permissions/call-gate"
import type { ProgramJudgment } from "../permissions/gated-asks"
import { programCallOf, programCommandOf, tendToolCallOf, type ProgramCall } from "../../../../packages/tend/src/program-calls"

const NO_LONGER_GATED = "This session was started under Tend's gate, which no longer covers its program here. Revive it to run under its own permissions."
const UNGATED_PROGRAM = "No checker gates this session's program; Tend's grants still apply."

import type { SessionFiles } from "./session-files"
import { revealTargetOf } from "../../../../packages/protocol/src/session-reveal"
import { pageIds } from "../../../../packages/boards/src/board-anchors"
import type { DeleteArchivedAnswer, SessionAnswerAskInput, SessionAskAnswer, SessionWithdrawAskInput, SessionLanding, SessionLandingInput, SessionRevealInput, SpawnAnswer, StationLadder } from "../../../../packages/tend/src/handle"

export type ArchivedAnswer =
  | { readonly sessions: readonly ArchiveIndexEntry[]; readonly revision: string }
  | { readonly unchanged: true; readonly revision: string }

export type ProgramCallRequest = { readonly door: string; readonly tool: string; readonly input: unknown; readonly cwd: string | null }
export type ProgramCallAnswer = ProgramJudgment
import { TEND_DOOR, type CheckedCall, type ChecksSwitchAnswer, type ChecksSwitchInput, type GatedCall, type PermissionAllowOnceInput, type PermissionCheck, type PermissionChecksAnswer, type PermissionChecksInput, type PermissionJudgeCommandInput, type PermissionJudgment } from "../../../../packages/tend/src/permissions"
import type { ConversationRead, KeptTurn } from "../../../../packages/protocol/src/conversation-pages"
import { MAX_REVIEW_REASON_LENGTH, type CallVia, type GrantCall, type GrantCallReview, type GrantJournal } from "./grant-journal"
import { grantCallPageSize, projectGrantCallPage, stationCallSummaryOf } from "./grant-call-projection"
import { clampDetail } from "../stations/loop-host"
import { missingTerminalProgram, shippedTerminalProgram } from "../stations/program-preflight"
import type { OwnerClock } from "../runtime/timers"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import { withDeadline } from "../runtime/deadline"
import {
  sameJsonPaint, toJsonPaint,
  type MutationLease,
  type SessionVerbs,
} from "./tend-handle"
import type {
  SpawnLink,
  MessageDelivery,
  SendWhen,
  AgentChoice,
  AgentOverride,
  AgentProgram,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  SessionPinInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationSteerInput,
  ConversationRecallAnswer,
  ConversationWithdrawAnswer,
  ConversationWithdrawInput,
  ConversationRecallInput,
  ConversationProgramsAnswer,
  ConversationPromptInput,
  ConversationPromptAnswer,
  ConversationRespondInput,
  ConversationAnswer,
  ConversationQuestionAnswer,
  ConversationSettingChange,
  ConversationSpawnDetails,
  RestingConversationSpawnDetails,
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
  SessionRename,
  SessionIdentityAt,
  SessionRef,
  SessionPeerRef,
  SessionPeersAnswer,
  SessionMailAmongAnswer,
  SessionMailAmongInput,
  SessionRemovalReason,
  SessionReviveOptions,
  ReviveThen,
  Terminal,
  Skills,
} from "../../../../packages/tend/src/index"
import type { ActionPolicy, SessionMailPolicy } from "../../../../packages/tend/src/station-config"
import { validSkills } from "../../../../packages/tend/src/skills"
import { catalogUnavailable } from "../../../../packages/tend/src/transport-helpers"
import { decodeTendToolInput, modelValueOf, type AgentModel, type ProgramBusyReason, REQUEST_ID_PATTERN } from "../../../../packages/tend/src/index"
import { modelOfValue } from "../../../../packages/tend/src/agent-model"
import {
  summarizeConversation,
  baseStatusOf,
  initialConversationState,
  RESERVED_SETTINGS,
  settingOf,
  withItems,
  withSaidRows,
  saidReadingIn,
  stationTitlesOf,
  type ConversationRow,
  type ConversationState,
} from "../conversations/conversation-state"
import { createConversationPager } from "../conversations/conversation-pages"
import { CONVERSATION_MAX_QUEUED_READS, CONVERSATION_MAX_PARALLEL_READS, ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { PERSON, spokenByStation, type ChosenBy, type ConversationBegins, type ConversationChild, type ConversationStartingAgentLifecycle, type ProgramAtHand, type PromptVoice, type RestingConversationSpawnInput, type SignedOutNotice, type StartFailedNotice, type TranscriptSource } from "../conversations/conversation-host"
import { startRestingModelCatalogRead } from "../conversations/resting-model-catalog"
import { publicModelChoices } from "../conversations/program-palette"
import { caution, inform, reporterOf, reportOnChange, type Report, type StateReport } from "../runtime/report"
import { speakably, messageOf } from "../../../../packages/protocol/src/errors"
import { CapabilitiesUnsettled, CREDENTIAL_INVALID, isSessionInOtherStation, sessionInOtherStation, sessionNotRunning } from "../../../../packages/protocol/src/station-refusals"
import type { ConversationStatus, TurnStopper } from "../../../../packages/protocol/src/wire-vocabulary"
import type { StartedBy } from "../machines/memory-admission"
import { HEAVY_PATIENCE_MS, type HeavyCommands } from "../machines/heavy-commands"

const startedBy = (withinStationId: string | undefined): StartedBy => withinStationId === undefined ? "person" : "automatic"
const stopperOf = (withinStationId: string | undefined): TurnStopper => withinStationId === undefined ? "person" : "tend"

const LOCAL_MACHINE_ID = "local"

type SignalledTranscriptReader = ConversationTranscriptReader
  & ((input: ConversationTranscriptInput, signal?: AbortSignal, by?: PageReader) => Promise<ConversationTranscriptAnswer | ConversationContentAnswer>)

const untilAborted = <Value>(work: Promise<Value>, signal: AbortSignal | undefined): Promise<Value> => {
  if (signal === undefined) return work
  return new Promise<Value>((resolve, reject) => {
    const abandon = () => { reject(signal.reason) }
    signal.addEventListener("abort", abandon, { once: true })
    work.then(resolve, reject).finally(() => { signal.removeEventListener("abort", abandon) })
  })
}

const ALIVE_POLL_MS = 2_000
const ALIVE_POLL_CONCURRENCY = 8
export const ARCHIVE_CLEANUP_RETRY_MS = 100
const ADAPTER_CALL_TIMEOUT_MESSAGE =
  "The terminal adapter did not answer within 5 seconds."
export const SESSION_LIFECYCLE_HOOK_TIMEOUT_MS = 60_000
const LIFECYCLE_HOOK_TIMEOUT_MESSAGE =
  "the hook did not answer within 60 seconds"
export const GRANT_REVIEW_TIMEOUT_MS = 120_000
export const FIRST_TURN_TOOLS_MS = 20_000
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
const reviewRefusal = (operation: string, review: Exclude<GrantCallReview, { verdict: "allowed" }>): string =>
  review.verdict === "refused"
    ? `CALL_REFUSED\nOperation: ${operation}\nReason: ${review.reason}\n\nDo not retry this call or variants to route around the decision; other calls are still fine.`
    : `CALL_REVIEW_UNAVAILABLE\nOperation: ${operation}\nDiagnostics: ${review.reason}\n\nThis is not a decision about the call: its review could not answer, so the call was refused. Say so instead of retrying variants of this call.`

type PromptAdmission = { request?: PromptRequestRecord; expectedInputRevision?: number }

/** A person's send waiting on the revive it asked for. */
type Waking = { readonly input: ConversationPromptInput; isRecalled: boolean }

const sha256Of = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")

const requireReviveThen = (options: SessionReviveOptions | undefined): void => {
  if (options?.then !== "continue" && options?.then !== "words") {
    speakably("A revive says what follows it: then is \"continue\" (pick up an interrupted turn) or \"words\" (a prompt follows).")
  }
}

/** Who speaks a station's prompt: the person, only when the person's own
 *  action relays what they typed (its recall); anything else a station
 *  prompts, an agent's action and its own closures included, is the station's. */
const stationPromptVoiceOf = (input: ConversationPromptInput, stationId: string, running: StationMailRun): PromptVoice =>
  input.recall !== null && running.kind === "action" && running.caller.kind === "user" ? PERSON : spokenByStation(stationId)

const promptAdmissionOf = (input: ConversationPromptInput, withinStationId: string | undefined): PromptAdmission => {
  const { requestId, expectedInputRevision } = input
  if (requestId !== undefined && (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId))) {
    speakably("A sessions.prompt requestId is letters, digits, dot, dash and underscore, at most 128 characters.")
  }
  requireRevisionShape(expectedInputRevision, "expectedInputRevision")
  return {
    ...(requestId === undefined
      ? {}
      : { request: {
          key: sha256Of([withinStationId ?? null, requestId]),
          digest: sha256Of([input.message, input.attachments ?? [], input.delivery]),
        } }),
    ...(expectedInputRevision === undefined ? {} : { expectedInputRevision }),
  }
}


const exactlyOneOf = <Key extends string>(
  record: Record<string, unknown>,
  keys: readonly Key[],
  refusal: string,
): Key => {
  const present = keys.filter((key) => Object.hasOwn(record, key))
  if (present.length !== 1) speakably(refusal)
  return present[0]!
}

type SpawnInput = (
  | { kind: "terminal"; displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch }
  | {
      kind: "conversation"
      begins: ConversationBegins
      displayName: string
      subtitle?: string
      refs?: SessionRef[]
      conversation: ConversationSpawnDetails
    }
) & { link?: SpawnLink; parent?: string; unlisted?: true }

type RawSpawnInput =
  | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch }
  | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails }
  | { displayName: string; subtitle?: string; refs?: SessionRef[]; resting: RestingConversationSpawnDetails }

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

const identityAt = (session: SessionRecord): SessionIdentityAt => ({
  identityRevision: session.identityRevision,
  displayName: session.displayName,
  subtitle: session.subtitle ?? null,
  refs: cloneRefs(session.refs ?? []),
})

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

export const withoutSeat = <S extends { readonly run?: unknown }>(session: S): S => {
  const run = session.run as { readonly seat?: string } | undefined
  if (run?.seat === undefined) return session
  const { seat: _seat, ...kept } = run
  return { ...session, run: kept }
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
    ["launch", "conversation", "resting"],
    "sessions.spawn takes exactly one of launch, conversation or resting.",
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
        begins: kind === "resting" ? "resting" : "running",
        displayName,
        ...subtitle,
        ...refs,
        conversation: conversationDetailsOf((kind === "resting" ? decoded.resting : decoded.conversation) as ConversationSpawnDetails),
        ...link,
        ...parent,
        ...unlisted,
      }
}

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

export const checksOffReason = (document: Pick<StateDocument, "agents" | "checksOff" | "stations">): string | null => {
  if (document.checksOff === undefined) return null
  const checker = document.agents?.permissions?.checker
  const title = document.stations.find((station) => station.id === checker)?.title ?? checker ?? "The checker"
  return `${title} is off on this machine.`
}

export type UserSessionVerbs = {
  permissionChecks(input?: PermissionChecksInput): Promise<PermissionChecksAnswer>
  allowOnce(input: PermissionAllowOnceInput): Promise<PermissionCheck>
  switchChecks(input: ChecksSwitchInput): Promise<ChecksSwitchAnswer>
  spawnInto(
    stationId: string,
    input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; link?: SpawnLink; parent?: string }
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails; link?: SpawnLink; parent?: string },
  ): Promise<SpawnAnswer>
  landing(input: SessionLandingInput): Promise<SessionLanding>
  ladder(input: { stationId: string }): Promise<StationLadder | null>
  revive(id: string, options: SessionReviveOptions): Promise<void>
  /** A revive Tend makes on its own (the boot revive): it waits for memory
   *  behind the person's own starts. */
  reviveForTend(id: string, options: SessionReviveOptions): Promise<void>
  move(id: string, stationId: string): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<DeleteArchivedAnswer>
  rename(id: string, rename: SessionRename): Promise<void>
  show(id: string): Promise<void>
  keepAlive(id: string, keepAlive: boolean): Promise<void>
  pin(input: SessionPinInput): Promise<void>
  unpin(id: string): Promise<void>
  rest(id: string): Promise<void>
  desk(id: string, desk: string | null): Promise<void>
  draw(id: string, card: unknown): Promise<void>
  reveal(id: string, what: SessionRevealInput): Promise<void>
  answerAsk(id: string, input: SessionAnswerAskInput): Promise<void>
  askOpen(id: string, ask: string, field: string | null): Promise<AskOpened>
  archived(known?: string): ArchivedAnswer
  prompt(input: ConversationPromptInput): Promise<ConversationPromptAnswer>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  restart(id: string): Promise<void>
  abort(id: string): Promise<void>
  withdraw(input: ConversationWithdrawInput): Promise<ConversationWithdrawAnswer>
  recall(input: ConversationRecallInput): Promise<ConversationRecallAnswer>
  steer(input: ConversationSteerInput): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  configureStationDefaults(
    stationId: string,
    change: StationDefaultsChange,
  ): Promise<void>
  transcript: SignalledTranscriptReader
  agentInfo(input: { id: string; program?: string }): Promise<ConversationAgentInfoAnswer>
  programs(input: { id: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }, requesterSessionId?: string): Promise<ConversationAgentInfoAnswer>
  stationPrograms(input: { stationId: string }): Promise<ConversationProgramsAnswer>
  stationAgents(input: { stationId: string; seat: string | null }): StationAgents
}

export type AgentSession = {
  sessionId: string
  stationId: string
}

export type AgentIdentity = AgentSession & {
  callsign: string
}

export type StartingAgentIdentity = AgentSession & {
  readonly publication: Promise<void>
}

export type AgentSessionVerbs = {
  archive(): Promise<void>
  compact(keep: string): Promise<void>
  draw(card: unknown): Promise<void>
  reveal(what: SessionRevealInput): Promise<void>
  ask(input: Record<string, unknown>): Promise<SessionAskAnswer>
  withdrawAsk(input: SessionWithdrawAskInput): Promise<void>
}

export type AgentReach = Readonly<{ stationId: string; policy: SessionMailPolicy; grants: SessionGrant[] }>

const CAPABILITY_OWNER_CHANGED = "The session capability owner changed during declaration."
const DECLARATION_RETRY_FIRST_MS = 2_000
const DECLARATION_RETRY_LONGEST_MS = 60_000
const DECLARATION_RETRIES = 8

export type HostingPort = {
  sessionCapabilityGeneration?(stationId: string): string | undefined
  runSessionCapabilities?(stationId: string, session: {
    id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean
  }): Promise<readonly { resources: string[]; operations: string[] }[]>
  runSessionMailPolicy?(stationId: string, session: {
    id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean
  }): Promise<SessionMailPolicy>
  runGrantReview?(issuer: string, request: GrantReviewRequest): Promise<unknown>
  checkerGeneration?(stationId: string): object | undefined
  runChecker?(stationId: string, call: GatedCall, transcript: (read: Exclude<ConversationRead, { read: "content" }>) => Promise<ConversationTranscriptAnswer>): Promise<unknown>
  lateRead?(call: GatedCall): (() => Promise<unknown>) | null
  declaredFacts(
    stationId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  agentProgram(stationId: string): AgentProgram | undefined
  agentPrograms(stationId: string): readonly AgentProgram[]
  modelGate?(stationId: string): StationModelGate | undefined
  fenceOf?(stationId: string, seat: string | null): Fence
  seatLadderOf?(stationId: string, seat: string | null): string | null
  seatsOf?(stationId: string): readonly { readonly name: string }[]
  resolvesAs?(stationId: string): string
  succeedsOf?(stationId: string): readonly string[]
  catalogGeneration?(stationId: string): object | undefined
  catalogReadScope?(stationId: string, generation: object): DaemonScope | undefined
  runArrival(
    stationId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
  runPrompted(
    stationId: string,
    event: { session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }; words: string },
  ): Promise<void>
  declaresSessionLifecycle(stationId: string): boolean
  runSessionRemoval(
    stationId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
  ): Promise<void>
  runSessionRestore(
    stationId: string,
    session: { id: string; displayName: string },
  ): Promise<void>
  mailRelations(stationId: string, sender: string, recipient: string): readonly string[]
  gardenSources(): SourceCatalogue
  gardenRoleOf(stationId: string): GardenRole | undefined
}

export type ConversationCustody = {
  spawnInto(
    stationId: string,
    input: {
      displayName: string
      program: AgentProgram
      prompt?: { readonly message: string; readonly voice: PromptVoice }
      cwd?: string
      env?: Record<string, string>
      skills?: Skills
      lifecycleOwner?: { stationId: string }
      by: StartedBy
      guard?: () => void
      link?: SpawnLink
      keepAlive: boolean
    },
  ): Promise<SpawnAnswer>
  landing(stationId: string, choice: { program: AgentProgram; model?: AgentModel; thinkingLevel?: string; account?: string }, seat?: string): SessionLanding
  stationLadder(stationId: string): StationLadder | null
  spawnRestingInto(stationId: string, input: RestingConversationSpawnInput): Promise<{ id: string }>
  revive(id: string, options: ProgramAtHand & SessionReviveOptions & { by: StartedBy }): Promise<void>
  rest(id: string, by: TurnStopper): Promise<void>
  keepAlive(id: string, keepAlive: boolean): Promise<void>
  pin(id: string, ladder: string, by: ConversationPinnedBy): Promise<void>
  unpin(id: string): Promise<void>
  deleteArchived(id: string, source: TranscriptSource): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      delivery: MessageDelivery
      recall: string | null
    },
    voice: PromptVoice,
  ): Promise<ConversationPromptAnswer>
  deliverMail(id: string, message: string, delivery: MessageDelivery, when: SendWhen): Promise<HandedMail>
  markBusyStuck(id: string, reason: ProgramBusyReason): void
  markUnreachableActions(id: string, unreachable: boolean): void
  holdForMemory(id: string, held: boolean): void
  tellFromTend(id: string, text: string): Promise<void>
  canSteer(id: string): boolean
  draft(id: string, draft: string): Promise<void>
  fork(id: string, cursor: string, options?: ProgramAtHand): Promise<ConversationForkAnswer>
  switchProgram(
    id: string,
    program: AgentProgram,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; source?: AgentProgram; targetModel?: { value: string }; by?: ChosenBy },
  ): Promise<void>
  relaunch(
    id: string,
    program: AgentProgram,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; source?: AgentProgram; rewind?: string },
  ): Promise<void>
  restart(
    id: string,
    program: AgentProgram,
    by: TurnStopper,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void },
  ): Promise<void>
  abort(id: string, by: TurnStopper): Promise<void>
  continueInterruptedTurn(id: string): Promise<void>
  withdraw(id: string, message: string | null): Promise<ConversationWithdrawAnswer>
  recall(id: string, by: TurnStopper, program: AgentProgram | undefined): Promise<ConversationRecallAnswer>
  steer(id: string, message: string): Promise<void>
  respond(
    id: string,
    requestId: string,
    answer: ConversationAnswer,
  ): Promise<void>
  configure(
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; by?: ChosenBy },
  ): Promise<void>
  compactAtTurnEnd(id: string, keep: string): Promise<void>
  agentInfo(id: string): Promise<ConversationAgentInfoAnswer>
  programs(id: string, programs: readonly AgentProgram[]): Promise<ConversationProgramsAnswer>
  stationPrograms(programs: readonly AgentProgram[], defaultProgram: string): Promise<ConversationProgramsAnswer>
  transcript(id: string): ConversationState | undefined
  readRestingTranscript(source: TranscriptSource, transport: ConversationTransport | undefined, signal?: AbortSignal): Promise<ConversationRow[]>
}

export type AdapterRegistryUpdate = {
  readonly removeStationIds: readonly string[]
  readonly replacements: readonly {
    readonly stationId: string
    readonly terminal: Terminal
  }[]
}

export type PreparedAdapterRegistry = {
  commit(): void
}

export type PreparedAgentMail = {
  readonly policy: SessionMailPolicy
  assertBaseLive(): void
  assertIdentityLive(): void
  isSnapshotStale(error: unknown): boolean
  refresh(): Promise<PreparedAgentMail>
}

export type SessionPeers = {
  list(ref: SessionPeerRef, readerId: string): SessionPeersAnswer
  mailAmong(input: SessionMailAmongInput, readerId: string): SessionMailAmongAnswer
  transcript(input: ConversationTranscriptInput, readerId: string, by: PageReader, signal?: AbortSignal): Promise<ConversationTranscriptAnswer | ConversationContentAnswer>
  refsOf(sessionId: string): readonly SessionRef[]
}

export type SessionHost = {
  mail: SessionMail
  peers: SessionPeers
  requests: StationRequests
  gardens: Gardens
  /** What a station's role makes a Tendy's garden: the board it starts
   *  with and the roles its children may take. */
  gardenRoleOf(stationId: string): GardenRole
  mailDelivery: MailDelivery
  boards: SessionBoards
  code: SessionCode
  boardComments: BoardComments
  presence: BoardPresence
  captures: PageCaptures
  wireHosting(port: HostingPort): void
  wireConversations(custody: ConversationCustody): void
  wireAccounts(accounts: SignInAccounts): void
  signedOut(notice: SignedOutNotice): Promise<void>
  /** Tells the person once, on the session, that its conversation stopped
   *  starting on its own. */
  startFailed(notice: StartFailedNotice): Promise<void>
  accountSignedIn(program: string, account: string): Promise<void>
  accountSignedOut(program: string, account: string): Promise<void>
  accountRemoved(program: string, account: string): Promise<void>
  reconcileSignIns(): Promise<void>
  /** The working folders a reveal names a file in. */
  wireFiles(files: Pick<SessionFiles, "kindOf">): void
  /** The machine's file store, where long ask texts are kept. */
  wireMachineFiles(files: MachineFileStore): void
  /** The machine's memory line its sessions' heavy shell commands wait in
   *  once the gate allows them. Unwired, they run at once. */
  wireHeavyCommands(heavy: HeavyCommands): void
  wireTendiesElsewhere(seen: (id: string) => boolean): void
  attachCommandFor(id: string): { argv: string[]; env?: Record<string, string> }
  verbsFor(stationId: string, lease?: MutationLease): SessionVerbs
  userVerbs(): UserSessionVerbs
  moveAll(fromStationId: string, toStationId: string): Promise<void>
  resolveAgent(token: string): AgentIdentity | undefined
  /** The session id a reference names: an id, or the callsign of a session. */
  sessionIdOf(reference: string): string
  callsignOf(sessionId: string): string | undefined
  /** The working folder a session on this daemon launched in, as recorded
   *  (relative to the daemon's own folder when not absolute; null = the
   *  daemon's folder); undefined when this daemon holds no such session. */
  launchFolderOf(sessionId: string): string | null | undefined
  resolveGrant(input: GrantUse): Promise<SessionGrant | undefined>
  agentGrants(sessionId: string, issuer: string): Promise<SessionGrant[]>
  ensureAgentCapabilities(sessionId: string, issuer: string, signal?: AbortSignal): Promise<SessionMailPolicy>
  /** Declares and reads a session's grants for the one station that holds it
   *  throughout, retrying when a move or a relaunch overtakes the declaration. */
  agentReach(sessionId: string, issuer: string, signal?: AbortSignal): Promise<AgentReach>
  toolSurfaceOf(sessionId: string): string | undefined
  prepareAgentMail(sessionId: string, issuer: string, signal?: AbortSignal): Promise<PreparedAgentMail>
  admitGrantedCall<T>(use: GrantUse & { input: unknown; for: "user" | "session"; policy: ActionPolicy | null; via?: CallVia }, run: (checked: CheckedCall | null) => Promise<T>): Promise<T>
  checkGrantedCall(use: GrantUse & { for: "user" | "session" }): Promise<string | null>
  readonly gate: CallGate
  personPrompted(sessionId: string, words: string): void
  /** Runs the restore hook of the owner of a session on the board, so it
   *  reprovisions what its revive needs; nothing when the session has no
   *  owner. Rejects with why the owner could not. */
  reprovisionLaunch(sessionId: string): Promise<void>
  judgeProgramCall(sessionId: string, request: ProgramCallRequest, stop: AbortSignal | null): Promise<ProgramCallAnswer>
  judgeTendTool(sessionId: string, name: string, input: unknown): Promise<ProgramCallAnswer>
  noteToolsListed(sessionId: string): void
  /** Records the station a session's program last listed for; a listing that holds none of its
   *  station's declared actions faults the session's row until a listing holds one. */
  noteActionsListed(sessionId: string, stationId: string, declared: readonly string[], listed: readonly string[]): void
  /** Hears each ask for a moved session's program to list its tools again. */
  subscribeRelists(listener: (sessionId: string) => void): () => void
  noteBridgeClosed(child: ConversationChild): void
  whenToolsListed(child: ConversationChild, abandon: AbortSignal): Promise<void>
  judgeMappedCall(sessionId: string, door: string, call: ProgramCall): Promise<ProgramCallAnswer>
  readStationCalls(stationId: string, input?: GrantCallsInput): Promise<{ calls: StationCallSummary[]; next: string | null }>
  recordPersonCall<T>(use: { operation: string; input: unknown }, run: () => Promise<T>): Promise<T>
  resolveStartingAgent(token: string): StartingAgentIdentity | undefined
  readonly conversationStartingAgentLifecycle: ConversationStartingAgentLifecycle
  subscribeToolChanges(listener: () => void): () => void
  agentVerbs(sessionId: string, token: string): AgentSessionVerbs
  registerAdapter(stationId: string, terminal: Terminal): void
  unregisterAdapter(stationId: string): void
  prepareAdapterRegistry(
    update: AdapterRegistryUpdate,
    document?: StateDocument,
  ): PreparedAdapterRegistry
  pollOnce(): Promise<void>
  startPolling(): void
  stop(): Promise<void>
}

const RESTING_READS_KEPT = 8

type RestingStamp = {
  readonly run: ConversationRunRecord
  readonly turns: ReadonlyMap<string, KeptTurn>
  readonly file: string
  readonly titles: string
}

type RestingRead = {
  readonly stamp: RestingStamp
  readonly source: ConversationState
  readonly status: ConversationStatus
  readonly model: string | undefined
  readonly effort: string | undefined
}

const titlesStampOf = (document: StateDocument): string =>
  JSON.stringify(document.stations.map((station) => [station.id, station.title, station.actions?.map((action) => [action.name, action.title]) ?? []]))

const sameRestingStamp = (kept: RestingStamp, now: RestingStamp): boolean =>
  kept.run === now.run && kept.turns === now.turns && kept.file === now.file && kept.titles === now.titles

const isLive = (lease: MutationLease | undefined): boolean => {
  try {
    lease?.assertLive()
    return true
  } catch {
    return false
  }
}

export const createSessionHost = (options: {
  scope: DaemonScope
  writer: StateWriter
  grantStore?: SessionGrantStore
  grantJournal?: GrantJournal
  socketPath: string
  machineId?: string
  clock: OwnerClock
  randomId: () => string
  orphanCleanupCapacity?: number
  orphanCleanupMaxAttempts?: number
  programAdapterBinDirectory?: string
  launchEnvironment: LaunchEnvironment
  conversationPager?: ReturnType<typeof createConversationPager>
  report?: Report
  note?: Report
  warn?: Report
  directoryStands?: (path: string) => boolean
  fileStamp?: (path: string) => Promise<string>
  mainThread?: MainThreadWatch
}): SessionHost => {
  const { writer, socketPath, randomId } = options
  if (options.grantStore !== undefined && options.grantJournal !== undefined) {
    options.grantJournal.indexIssuers(options.grantStore.identity)
  }
  const report = reporterOf(options.report)
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const timers = options.clock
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
  const toolChangeListeners = new Set<() => void>()
  const grantGenerations = new Map<string, number>()
  let grantChanges = 0
  let grantStoreEpoch = 0
  const grantGenerationOf = (sessionId: string): string => `${grantStoreEpoch}:${grantGenerations.get(sessionId) ?? 0}`
  const publishToolChange = (): void => {
    for (const listener of toolChangeListeners) {
      try { listener() }
      catch (error) { report("[tend] a session startup subscriber failed:", error) }
    }
  }
  const scope = options.scope.child(() => {
    drainMail()
    toolChangeListeners.clear()
    for (const starting of [...startingAgents.values()]) {
      if (starting.phase === "result") starting.settle()
    }
  })
  const stopGrantToolChanges = options.grantStore?.subscribeToolChanges((change) => {
    grantChanges += 1
    if (change.kind === "store") {
      grantStoreEpoch = grantChanges
      grantGenerations.clear()
    } else grantGenerations.set(change.sessionId, grantChanges)
    publishToolChange()
  })
  if (stopGrantToolChanges !== undefined) scope.own(stopGrantToolChanges)
  const catalogReads = new Map<string, { generation: object; read: ReturnType<typeof startRestingModelCatalogRead> }>()
  const catalogFailuresLogged = new Map<string, string>()
  scope.own(() => {
    for (const active of catalogReads.values()) active.read.abort()
    catalogReads.clear()
  })
  const conversationPager = options.conversationPager ?? createConversationPager({ incarnation: options.randomId() })
  const transcriptReads = new Set<Promise<unknown>>()
  let activeTranscriptReads = 0
  const waitingTranscriptReads: Array<() => void> = []
  const fileStamp = options.fileStamp ?? (async () => "")
  const restingReads = new Map<string, RestingRead>()
  const keepRestingRead = (sessionId: string, read: RestingRead): void => {
    restingReads.delete(sessionId)
    restingReads.set(sessionId, read)
    for (const oldest of restingReads.keys()) {
      if (restingReads.size <= RESTING_READS_KEPT) break
      restingReads.delete(oldest)
    }
  }
  scope.own(async () => {
    await Promise.allSettled([...transcriptReads])
    if (options.conversationPager === undefined) conversationPager.close()
  })
  const polling = scope.child()
  const terminalRuntime = createTerminalRuntime({
    scope,
    beforeDrain: () => polling.close(),
    timers,
    launchEnvironment: options.launchEnvironment,
    orphanCleanupCapacity: options.orphanCleanupCapacity,
    orphanCleanupMaxAttempts: options.orphanCleanupMaxAttempts,
    report,
  })
  const directoryStands = options.directoryStands ?? (() => true)
  const checkoutGoneOf = (session: SessionRecord): string | undefined => {
    const cwd = session.launch.cwd
    if (session.alive || session.run?.kind !== "conversation" || cwd === undefined || !isAbsolute(cwd) || directoryStands(cwd)) return undefined
    return `The checkout "${cwd}" that "${session.id}" works in is gone; mail reaches it again once that checkout is recreated.`
  }
  const mail = createSessionMail({
    refusesMail: checkoutGoneOf,
    scope,
    writer,
    clock: options.clock,
    report,
    canSteer: (id) => conversationCustody !== undefined && conversationCustody.canSteer(id),
    relations: (stationId, sender, recipient) => hostingPort === undefined ? [] : hostingPort.mailRelations(stationId, sender, recipient),
    heard: (id, through) => mailDelivery.heard(id, through),
  })
  let askTexts: AskTexts = ASK_TEXTS_INLINE
  const agentAnswers: AskAnswerHandler = {
    secretWords: ASK_ANSWERED_PRIVATELY_WORDS,
    open: async () => speakably(ASK_NO_PAGE),
    accepts: () => undefined,
    deliver: async ({ sessionId, ask, values, by }) => {
      await mail.send({ id: sessionId, body: askAnswerBody(ask, values, by), delivery: "steer", when: "now", requestId: askAnswerRequestId(ask) }, { kind: "user" })
    },
  }
  const stationAsks = createStationAsks({ asks: { raise: (sessionId, raisedBy, input) => asks.raise(sessionId, raisedBy, input) }, mailed: agentAnswers })
  const askHandlers: AskAnswerHandlers = {
    agent: agentAnswers,
    station: stationAsks.handler,
    tend: {
      secretWords: ASK_SIGNED_IN_WORDS,
      open: (sessionId, ask) => signIns.handler.open(sessionId, ask),
      accepts: (ask, values, answeredBy) => isStartFailed(ask) ? undefined : signIns.handler.accepts(ask, values, answeredBy),
      deliver: async (answered) => isStartFailed(answered.ask) ? undefined : signIns.handler.deliver(answered),
    },
  }
  const asks = createSessionAsks({
    read: (sessionId) => requireSession(sessionId).session,
    patch: (sessionId, change) => patchOwnedSession(sessionId, undefined, undefined, {
      clause: "an ask belongs to its own session",
      departed: `The session "${sessionId}" left the board mid-ask.`,
    }, change),
    now: stamp,
    mintId: randomId,
    texts: () => askTexts,
    redraw: async (sessionId, reveal) => {
      try {
        const board = await asksWidget.keep(sessionId, reveal ? "anywhere" : "where-it-stands")
        if (reveal && board !== undefined) await revealSession(sessionId, { board, shape: ASKS_WIDGET_SHAPE })
      } catch (error) {
        report("[tend] the questions widget could not be drawn:", error)
      }
    },
    handlers: askHandlers,
  })
  const startFailedAsks = createStartFailedAsks({ asks, read: (sessionId) => requireSession(sessionId).session })
  const signIns = createSignInAsks({
    machine: machineId,
    accounts: () => signInAccounts ?? speakably("Sign-in is not ready on this daemon yet."),
    asks,
    read: (sessionId) => requireSession(sessionId).session,
    sessions: () => writer.current().stations.flatMap((station) => station.sessions),
    now: () => new Date(options.clock.now()),
    report,
  })
  const requests = createStationRequests({ scope, writer, clock: options.clock, mintId: () => `req_${randomId()}` })
  const gardenRoleOf = (stationId: string): GardenRole => hostingPort?.gardenRoleOf(stationId) ?? UNDECLARED_ROLE
  const gardens = createGardens({ scope, writer, clock: options.clock, mintId: () => randomId().slice(0, 13), machineId, sources: () => ({ ...hostingPort?.gardenSources(), ...CORE_SOURCES }), roles: gardenRoleOf, elsewhere: (id) => tendiesElsewhere?.(id) === true })
  const mailReadinessOf = (stationId: string, session: SessionRecord): MailReadiness => {
    if (heldForRemoval.get(session.id) === "archive") return { kind: "archiving" }
    if (session.run?.kind !== "conversation") return MAIL_READY
    if (conversationCustody === undefined) return { kind: "booting" }
    const gone = checkoutGoneOf(session)
    if (gone !== undefined) return { kind: "gone", reason: gone }
    if (session.alive || !isConfiguredAgentLaunch(session.launch) || programAtHand(stationId, session.run.program).program !== undefined) return MAIL_READY
    return { kind: "waits", reason: `The program "${session.run.program}" for "${session.id}": configured program unavailable; the mail waits until its station hosts it.` }
  }
  const mailDelivery = createMailDelivery({
    scope,
    writer,
    machineId,
    timers,
    now: options.clock.now,
    report,
    note: options.note ?? inform,
    warn: options.warn ?? caution,
    port: {
      readinessOf: (stationId, session) => mailReadinessOf(stationId, session),
      revive: (id) => reviveSession(id, undefined, undefined, { then: "continue" }, "automatic"),
      deliverMail: async (id, message, delivery, when) => {
        await whenRelisted(id)
        return conversationsOr().deliverMail(id, message, delivery, when)
      },
      markBusyStuck: (id, reason) => conversationCustody?.markBusyStuck(id, reason),
    },
  })
  drainMail = () => mail.drain()
  if (!scope.accepting) { mail.drain(); throw new Error("The daemon scope is closed.") }
  const mintCommentId = () => `bc-${randomId().replaceAll("-", "").slice(0, 12)}`
  const captures = createPageCaptures({ scope, clock: options.clock, mintId: () => `capture-${randomId()}`, listenMs: PAGE_CAPTURE_LISTEN_MS, answerMs: PAGE_CAPTURE_ANSWER_MS, graceMs: PAGE_CAPTURE_GRACE_MS })
  const drawnBoards = createSessionBoards({ writer, now: () => new Date(options.clock.now()), mintId: mintCommentId, capturePages: captures.capture })
  const asksWidget = createAsksWidget({ writer, boards: drawnBoards, mintBoardId: () => `b-${randomId().replaceAll("-", "").slice(0, 12)}`, report })
  const boards = boardsKeepingAsks(drawnBoards, asksWidget, report)
  const askComments = createAskComments({ writer, asks, comments: () => boardComments })
  const boardComments = createBoardComments({ writer, instant: () => new Date(options.clock.now()).toISOString(),
    mintMessageId: () => `msg-${randomId().slice(0, 13)}`,
    answers: askComments,
    warn: options.warn ?? caution,
  })
  const presence = createBoardPresence({ scope, writer, clock: options.clock })
  let byStation = new Map<string, Terminal>()
  let byTerminalId = new Map<string, Terminal>()
  let hostingPort: HostingPort | undefined
  let tendiesElsewhere: ((id: string) => boolean) | undefined
  let conversationCustody: ConversationCustody | undefined
  let signInAccounts: SignInAccounts | undefined
  const programAdapterPaths =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const launchVariables = options.launchEnvironment.variables
  const launchPath = (): string | undefined => launchVariables().PATH

  const assertProcessAdmissionOpen = (): void => {
    if (!scope.accepting) throw new Error(ADAPTER_CALL_TIMEOUT_MESSAGE)
  }

  const beginStartingAgent = (
    token: string,
    identity: AgentSession,
  ): void => {
    assertProcessAdmissionOpen()
    let resolvePublication!: () => void
    const publication = new Promise<void>((resolve) => {
      resolvePublication = resolve
    })
    const starting = {
      identity: { ...identity, publication },
      phase: "result" as const,
      settle: () => {
        const wasStarting = startingAgents.get(token) === starting
        if (wasStarting) startingAgents.delete(token)
        resolvePublication()
        if (wasStarting) publishToolChange()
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

  const requireSession = (
    id: string,
  ): { stationId: string; session: SessionRecord } => {
    for (const station of writer.current().stations) {
      const session = station.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { stationId: station.id, session }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  const holderFor = (sessionId: string, issuer: string): string => {
    for (const station of writer.current().stations) {
      const session = station.sessions.find((candidate) => candidate.id === sessionId)
      if (session !== undefined) return session.movedFrom?.includes(issuer) === true ? station.id : issuer
    }
    return issuer
  }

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

  const requireAnswerer = async (stationId: string, answererId: string, askingId: string): Promise<void> => {
    const answerer = requireSession(answererId)
    if (answererId === askingId) speakably("A session does not answer its own question for the person.")
    const operation = `actions.${stationId}.answer`
    const store = options.grantStore
    const granted = store !== undefined && await store.authorize({ sessionId: answererId, issuer: answerer.stationId, for: "user", operation, resource: "@action" })
    if (!granted) speakably(`The session "${answererId}" holds no grant to ${operation}.`)
  }

  const grantsOr = (): SessionGrantStore => options.grantStore ?? speakably("Session grants are unavailable on this daemon.")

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

  const grantChangesFor = <Grant extends { resources: readonly string[]; operations: readonly string[] }>(
    managed: readonly Grant[],
    scopes: readonly { resources: readonly string[]; operations: readonly string[] }[],
  ) => {
    const unclaimed = new Map<string, Grant[]>()
    for (const grant of managed) {
      const fingerprint = exactScopeFingerprint([grant])
      unclaimed.set(fingerprint, [...unclaimed.get(fingerprint) ?? [], grant])
    }
    const claimed = new Set<Grant>()
    const minting = scopes.filter((scope) => {
      const grant = unclaimed.get(exactScopeFingerprint([scope]))?.shift()
      if (grant !== undefined) claimed.add(grant)
      return grant === undefined
    })
    return { revoked: managed.filter((grant) => !claimed.has(grant)), minting }
  }

  const validScopeLabels = (labels: unknown): labels is string[] =>
    Array.isArray(labels) && labels.length > 0 && labels.length <= 128 &&
    labels.every((label) => typeof label === "string" && label.length > 0 && label.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(label)) &&
    new Set(labels).size === labels.length

  const capabilitySummary = (sessionId: string, session: SessionRecord) => ({
    id: sessionId, displayName: session.displayName, alive: session.alive,
    ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
    ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
  })

  const declarationBudget = (): (() => boolean) => {
    let remaining = 4
    return () => remaining-- > 0
  }

  type EvaluatedAgentCapabilities = Readonly<{
    policy: SessionMailPolicy
    snapshot: StateDocument
    grants: string
  }>

  const evaluateAgentCapabilities = (sessionId: string, issuer: string, admission?: {
    assertOwnerLive(): void
    takeRound(): boolean
  }): Promise<EvaluatedAgentCapabilities> => afterStationMove(issuer, () => withGrantTransition(sessionId, async () => {
    admission?.assertOwnerLive()
    const port = hostingPort
    const receipt = (policy: SessionMailPolicy, snapshot: StateDocument): EvaluatedAgentCapabilities =>
      ({ policy, snapshot, grants: grantGenerationOf(sessionId) })
    if (port === undefined) return receipt("base", writer.current())
    const hasCapabilityHooks = port.sessionCapabilityGeneration !== undefined ||
      port.runSessionCapabilities !== undefined || port.runSessionMailPolicy !== undefined
    if (!hasCapabilityHooks) return receipt("base", writer.current())
    if (port.sessionCapabilityGeneration === undefined || port.runSessionCapabilities === undefined || port.runSessionMailPolicy === undefined) {
      return speakably("The station's session capability policy is unavailable.")
    }
    const current = requireSession(sessionId)
    if (current.stationId !== issuer) speakably(sessionInOtherStation(sessionId, current.stationId, issuer))
    if (!current.session.alive) throw sessionNotRunning(sessionId)
    const generation = port.sessionCapabilityGeneration(issuer)
    if (generation === undefined) speakably(`The station "${issuer}" is not running for session capabilities.`)
    const changed = (): never => speakably(CAPABILITY_OWNER_CHANGED)
    const ownRecord = () => writer.current().stations.find(station => station.id === issuer)?.sessions.find(session => session.id === sessionId)
    const ownSummaryNow = () => JSON.stringify(capabilitySummary(sessionId, ownRecord()!))
    const assertOwnerLive = (): void => {
      admission?.assertOwnerLive()
      const fresh = ownRecord()
      if (!scope.accepting || hostingPort !== port || fresh === undefined ||
        fresh.token !== current.session.token || !fresh.alive ||
        port.sessionCapabilityGeneration!(issuer) !== generation) changed()
    }
    const store = options.grantStore
    const takeRound = admission?.takeRound ?? declarationBudget()
    let previousDeclaration: string | undefined
    while (takeRound()) {
      assertOwnerLive()
      let snapshot = writer.current()
      const summary = capabilitySummary(sessionId, ownRecord()!)
      const summaryFingerprint = JSON.stringify(summary)
      const scopes = await port.runSessionCapabilities(issuer, summary)
      assertOwnerLive()
      if (!Array.isArray(scopes) || scopes.length > 128 || scopes.some((scope) =>
        scope === null || typeof scope !== "object" || Array.isArray(scope) ||
        Object.keys(scope).sort().join(",") !== "operations,resources" ||
        !validScopeLabels(scope.operations) || !validScopeLabels(scope.resources))) {
        speakably("The sessionCapabilities declaration is invalid.")
      }
      const policy = await port.runSessionMailPolicy(issuer, summary)
      assertOwnerLive()
      if (policy !== "base" && policy !== "granted") {
        speakably('sessionCapabilities.mail must return "base" or "granted".')
      }
      const declaration = JSON.stringify([exactScopeFingerprint(scopes), policy])
      const isRepeatOnHeldSummary = declaration === previousDeclaration && ownSummaryNow() === summaryFingerprint
      previousDeclaration = declaration
      if (writer.current() !== snapshot && !isRepeatOnHeldSummary) continue
      if (store === undefined && scopes.length > 0) grantsOr()
      snapshot = writer.current()
      const managed = store === undefined ? [] : (await store.list()).filter((grant) =>
        grant.sessionId === sessionId && grant.issuer === issuer && grant.for === "session" &&
        grant.state === "active" && isDeclaredEpoch(grant.epoch))
      assertOwnerLive()
      const isHeld = (): boolean => isRepeatOnHeldSummary ? ownSummaryNow() === summaryFingerprint : writer.current() === snapshot
      if (!isHeld()) continue
      const stale = new PreCommitSnapshotStaleError("The session capability snapshot changed before admission.")
      const assertDeclarationLive = (): void => {
        assertOwnerLive()
        if (!isHeld()) throw stale
      }
      const minted: string[] = []
      try {
        assertDeclarationLive()
        if (store !== undefined) {
          const { revoked, minting } = grantChangesFor(managed, scopes)
          for (const grant of revoked) {
            assertDeclarationLive()
            await store.revoke({ issuer, id: grant.id })
            assertDeclarationLive()
          }
          for (const capability of minting) {
            assertDeclarationLive()
            const grant = await store.mint({ issuer, sessionId, for: "session", resources: [...capability.resources],
              operations: [...capability.operations], epoch: `${DECLARED_EPOCH}${randomId()}` })
            minted.push(grant.id)
            assertDeclarationLive()
          }
        }
        assertDeclarationLive()
        return receipt(policy, snapshot)
      } catch (error) {
        const failures: unknown[] = []
        for (const id of minted) {
          try { await store!.revoke({ issuer, id }) }
          catch (failure) { failures.push(failure) }
        }
        if (failures.length > 0) throw new AggregateError([error, ...failures], "The capability declaration and its grant cleanup failed.")
        if (error !== stale) throw error
      }
    }
    throw new CapabilitiesUnsettled()
  }))

  const declarations = new Map<string, { again: boolean; latest: Promise<EvaluatedAgentCapabilities> }>()
  const declareLatest = (sessionId: string, issuer: string): Promise<EvaluatedAgentCapabilities> => {
    const key = JSON.stringify([issuer, sessionId])
    const standing = declarations.get(key)
    if (standing !== undefined) {
      standing.again = true
      return standing.latest
    }
    const latest = Promise.withResolvers<EvaluatedAgentCapabilities>()
    const declaration = { again: false, latest: latest.promise }
    declarations.set(key, declaration)
    const run = async (): Promise<EvaluatedAgentCapabilities> => {
      try {
        let round: Promise<EvaluatedAgentCapabilities>
        do {
          declaration.again = false
          round = evaluateAgentCapabilities(sessionId, issuer)
          await Promise.allSettled([round])
        } while (declaration.again)
        return await round
      } finally {
        declarations.delete(key)
      }
    }
    run().then(latest.resolve, latest.reject)
    return latest.promise
  }

  const grantRetention = {
    isDeclaredHeld: (grant: { issuer: string; sessionId: string }): boolean =>
      writer.current().stations.some((station) => station.id === grant.issuer &&
        station.sessions.some((session) => session.id === grant.sessionId && session.alive)),
    isReferenced: (grantId: string): boolean => options.grantJournal?.references(grantId) ?? false,
  }

  let compacting: Promise<void> | undefined
  const compactGrantsIfDue = (): Promise<void> => {
    const store = options.grantStore
    if (compacting !== undefined) return compacting
    if (store === undefined || !store.isCompactionDue()) return Promise.resolve()
    const running = store.compact(grantRetention)
      .catch((error: unknown) => { report("[tend] the session grant records could not be compacted:", error) })
      .finally(() => { compacting = undefined })
    compacting = running
    return running
  }

  const toolSurfaceOf = (sessionId: string): string | undefined => {
    const owner = writer.current().stations.find((station) => station.sessions.some((session) => session.id === sessionId))
    const session = owner?.sessions.find((candidate) => candidate.id === sessionId)
    if (owner === undefined || session === undefined) return undefined
    return JSON.stringify([owner.id, sessionId, session.displayName, session.alive, session.refs ?? null,
      hostingPort?.sessionCapabilityGeneration?.(owner.id) ?? null, grantGenerationOf(sessionId)])
  }

  const declarationFailures = new Map<string, StateReport>()
  const reobserveStopped = async (sessionId: string): Promise<void> => {
    const found = writer.current().stations.flatMap((station) => station.sessions.map((session) => ({ stationId: station.id, session })))
      .find((candidate) => candidate.session.id === sessionId)
    if (found === undefined || found.session.alive || found.session.terminalSessionId === null) return
    const terminalSessionId = found.session.terminalSessionId
    const adapter = adapterFor(found.stationId, found.session.terminal)
    if (adapter === undefined) return
    const stopped = incarnationOf(found.session)
    if (!await terminalRuntime.call(() => adapter.alive(terminalSessionId, launchVariables()))) return
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === sessionId && isIncarnation(session, stopped) ? { ...session, alive: true } : session),
      })),
    }))
  }

  const declarationFailureLine = (sessionId: string, caller: string, error: unknown): string | undefined => {
    const holder = holdingStationOf(writer.current(), sessionId)
    const issuer = holderFor(sessionId, caller)
    if (holder === undefined || !isSessionInOtherStation(error)) return `[tend] the session "${sessionId}" in "${issuer}" lists none of its station's actions yet${pendingVersionWordsOf(issuer)}: its declaration is pending; Tend asks it again.`
    if (issuer === holder) return undefined
    return `[tend] the session "${sessionId}" calls with a credential for "${caller}", but it is registered in "${holder}" and never moved from "${caller}"; its Tend tools stay refused until it is restarted from "${holder}":`
  }

  const declareAfterMoves = async (sessionId: string, caller: string, issuer: string): Promise<EvaluatedAgentCapabilities> => {
    try {
      return await declareLatest(sessionId, issuer)
    } catch (error) {
      const settled = holderFor(sessionId, caller)
      if (settled === issuer || !isSessionInOtherStation(error)) throw error
      return declareLatest(sessionId, settled)
    }
  }

  const ensureAgentCapabilities = async (sessionId: string, caller: string, signal?: AbortSignal): Promise<SessionMailPolicy> => {
    const issuer = holderFor(sessionId, caller)
    const key = JSON.stringify([issuer, sessionId])
    try {
      signal?.throwIfAborted()
      await untilAborted(reobserveStopped(sessionId), signal)
      signal?.throwIfAborted()
      const { policy } = await untilAborted(declareAfterMoves(sessionId, caller, issuer), signal)
      declarationFailures.delete(key)
      await untilAborted(compactGrantsIfDue(), signal)
      return policy
    } catch (error) {
      if (signal?.aborted === true && error === signal.reason) throw error
      const line = declarationFailureLine(sessionId, caller, error)
      if (line === undefined) throw error
      const note = declarationFailures.get(key) ?? reportOnChange(report)
      declarationFailures.set(key, note)
      note.note(line, error)
      askDeclarationAgain(sessionId)
      throw error
    }
  }

  const agentGrants = async (sessionId: string, caller: string): Promise<SessionGrant[]> => {
    const issuer = holderFor(sessionId, caller)
    const owner = writer.current().stations.find((station) => station.sessions.some((session) => session.id === sessionId && session.alive))
    if (owner?.id !== issuer) return []
    return (await options.grantStore?.list() ?? []).filter((grant) =>
      grant.state === "active" && grant.sessionId === sessionId && grant.issuer === issuer)
  }

  const agentReach = async (sessionId: string, caller: string, signal?: AbortSignal): Promise<AgentReach> => {
    const takeRound = declarationBudget()
    let overtaken: string | undefined
    while (takeRound()) {
      signal?.throwIfAborted()
      const stationId = holderFor(sessionId, caller)
      try {
        const policy = await ensureAgentCapabilities(sessionId, caller, signal)
        const { grants, settled } = await untilAborted(afterStationMove(stationId, () => {
          signal?.throwIfAborted()
          return withGrantTransition(sessionId, async () => {
            signal?.throwIfAborted()
            return { grants: await agentGrants(sessionId, caller), settled: holderFor(sessionId, caller) }
          })
        }), signal)
        if (settled === stationId) {
          if (overtaken !== undefined) report(`[tend] the capabilities of session "${sessionId}" were declared again in "${stationId}" after ${overtaken}; the retry settled.`)
          return { stationId, policy, grants }
        }
        overtaken = `it moved from "${stationId}" to "${settled}" during declaration`
      } catch (error) {
        if (!(error instanceof Error) || error.message !== CAPABILITY_OWNER_CHANGED) throw error
        overtaken = `its owner changed during declaration in "${stationId}"`
      }
    }
    report(`[tend] the capabilities of session "${sessionId}" could not settle in "${holderFor(sessionId, caller)}" after ${overtaken ?? "repeated changes"}; the retry failed.`)
    throw new CapabilitiesUnsettled()
  }

  const prepareAgentMail = async (sessionId: string, caller: string, signal?: AbortSignal): Promise<PreparedAgentMail> => {
    const issuer = holderFor(sessionId, caller)
    const current = requireSession(sessionId)
    const changed = (): never => speakably("The session mail authority changed before admission. Retry the send.")
    const ownRecord = () => writer.current().stations.find(station => station.id === issuer)?.sessions.find(session => session.id === sessionId)
    const assertIdentityLive = (): void => {
      const fresh = ownRecord()
      if (!scope.accepting || current.stationId !== issuer || fresh === undefined ||
        fresh.token !== current.session.token || !fresh.alive) changed()
    }
    const takeRound = declarationBudget()
    const prepare = async (previousPolicy?: SessionMailPolicy): Promise<PreparedAgentMail> => {
      const originalPort = hostingPort
      const originalGeneration = originalPort?.sessionCapabilityGeneration?.(issuer)
      const isOwnerHeld = (): boolean =>
        hostingPort === originalPort && originalPort?.sessionCapabilityGeneration?.(issuer) === originalGeneration
      const assertOwnerLive = (): void => {
        signal?.throwIfAborted()
        assertIdentityLive()
        if (!isOwnerHeld()) changed()
      }
      assertOwnerLive()
      const evaluated = await untilAborted(evaluateAgentCapabilities(sessionId, issuer, { assertOwnerLive, takeRound }), signal)
      assertOwnerLive()
      const summaryAtEvaluation = JSON.stringify(capabilitySummary(sessionId, ownRecord()!))
      const isRepeatedPolicy = evaluated.policy === previousPolicy
      const isAuthorityHeld = (): boolean => isRepeatedPolicy
        ? JSON.stringify(capabilitySummary(sessionId, ownRecord()!)) === summaryAtEvaluation
        : writer.current() === evaluated.snapshot
      const stale = new PreCommitSnapshotStaleError("The session mail authority changed before admission. Retry the send.")
      return {
        policy: evaluated.policy,
        assertIdentityLive,
        assertBaseLive: () => {
          assertIdentityLive()
          if (!isOwnerHeld() || !isAuthorityHeld() || grantGenerationOf(sessionId) !== evaluated.grants) throw stale
        },
        isSnapshotStale: error => error === stale,
        refresh: () => prepare(evaluated.policy),
      }
    }
    return prepare()
  }

  const resolveCurrentGrant = async (use: GrantUse): Promise<SessionGrant | undefined> => {
    const owner = writer.current().stations.find((station) => station.sessions.some((session) =>
      session.id === use.sessionId && session.alive))
    if (owner?.id !== use.issuer) return undefined
    return options.grantStore?.resolve(use)
  }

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

  const gate = createCallGate({
    permissions: () => writer.current().agents?.permissions,
    hosts: (stationId) => writer.current().stations.some((station) => station.id === stationId),
    checkerGeneration: (checker) => hostingPort?.checkerGeneration?.(checker),
    check: async (checker, call) => {
      const port = hostingPort
      if (port?.runChecker === undefined) throw new Error(`The checker "${checker}" cannot judge calls on this daemon.`)
      return await port.runChecker(checker, call, (read) =>
        conversationTranscript({ id: call.sessionId, ...read }, anyOwnedConversation, undefined, "station") as Promise<ConversationTranscriptAnswer>)
    },
    stopTurn: async (sessionId) => {
      try { await conversationsOr().abort(sessionId, "tend") } catch (error) { report("[tend] a turn the checker stopped could not be aborted:", messageOf(error)) }
    },
    tell: async (checker, sessionId, text) => {
      await mail.send({ id: sessionId, body: text, delivery: "steer", when: "now", requestId: `permission-verdict-${randomId()}` }, { kind: "station", stationId: checker, running: STATION_CLOSURE })
    },
    report: (message, error) => { report(message, messageOf(error)) },
    lateRead: (call) => hostingPort?.lateRead?.(call) ?? null,
    checksOff: () => checksOffReason(writer.current()),
    clock: options.clock,
    newId: () => `chk-${randomId().replaceAll("-", "").slice(0, 16)}`,
  })
  const boardSessionIdsOf = (document: StateDocument): Set<string> =>
    new Set(document.stations.flatMap(station => station.sessions.map(session => session.id)))
  let boardSessionIds = boardSessionIdsOf(writer.current())
  scope.own(writer.subscribe(document => {
    const next = boardSessionIdsOf(document)
    for (const id of boardSessionIds) {
      if (!next.has(id)) {
        conversationPager.forget(id)
        gate.sessionLeft(id)
        listedStations.delete(id)
        relistGivenUp.delete(id)
        if (unreachableActions.delete(id)) conversationCustody?.markUnreachableActions(id, false)
      }
    }
    boardSessionIds = next
  }))

  const gatedSessionOf = (sessionId: string): Pick<GatedCall, "caller" | "cwd"> | null => {
    const station = writer.current().stations.find((candidate) => candidate.sessions.some((session) => session.id === sessionId))
    const session = station?.sessions.find((candidate) => candidate.id === sessionId)
    if (station === undefined || session === undefined) return null
    return { caller: { stationId: station.id, displayName: session.displayName, refs: [...(session.refs ?? [])] }, cwd: session.launch.cwd ?? null }
  }

  const policyWordsFor = (policy: ActionPolicy | null, refs: readonly SessionRef[]): string | null =>
    policy !== null && refs.some((ref) => ref.kind === policy.callerRef) ? policy.words : null

  const gatedTendCall = (use: GrantUse & { input: unknown; policy: ActionPolicy | null }): GatedCall | null => {
    if (!gate.covers(TEND_DOOR)) return null
    const session = gatedSessionOf(use.sessionId)
    if (session === null) speakably("PERMISSION_CHECKER_UNAVAILABLE\nThe session is not on this daemon, so the call was refused.")
    return {
      sessionId: use.sessionId,
      ...session,
      door: TEND_DOOR,
      kind: "tend",
      tool: use.operation,
      subject: `${use.operation} ${JSON.stringify(use.input)}`,
      input: use.input,
      policy: policyWordsFor(use.policy, session.caller.refs),
      via: null,
    }
  }

  const gateMappedCall = async (sessionId: string, door: string, call: ProgramCall, input: unknown, cwd: string | null, via: CallVia | null, stop: AbortSignal | null): Promise<GateAnswer> => {
    if (!gate.covers(door)) return { verdict: "unavailable", reason: NO_LONGER_GATED, text: `PERMISSION_CHECKER_UNAVAILABLE\n${NO_LONGER_GATED}` }
    const session = gatedSessionOf(sessionId)
    if (session === null) return { verdict: "unavailable", reason: "The session is not on this daemon.", text: "PERMISSION_CHECKER_UNAVAILABLE\nThe session is not on this daemon, so the call was refused." }
    return gate.judge({ sessionId, caller: session.caller, cwd: via === null ? session.cwd ?? cwd : cwd ?? session.cwd, ...call, door, input, policy: null, via }, stop)
  }

  const judgeMappedCall = async (sessionId: string, door: string, call: ProgramCall, input: unknown, cwd: string | null, via: CallVia | null, stop: AbortSignal | null): Promise<ProgramCallAnswer> => {
    const answer = await gateMappedCall(sessionId, door, call, input, cwd, via, stop)
    if (answer.verdict === "refused") return answer
    return { verdict: answer.verdict, reason: answer.reason, text: answer.verdict === "allowed" ? "" : answer.text, stopsTurn: false }
  }

  let heavyCommands: HeavyCommands | undefined

  const waitForMemory = async (sessionId: string, command: string, stop: AbortSignal | null): Promise<void> => {
    if (heavyCommands === undefined) return
    let held = false
    try {
      const outcome = await heavyCommands.admit({ sessionId, command, signal: stop, onWaiting: () => {
        held = true
        conversationsOr().holdForMemory(sessionId, true)
      } })
      if (outcome !== "past-patience") return
      report(`[tend] "${sessionId}" ran a heavy command without waiting any longer for memory: ${command}`)
      await conversationsOr().tellFromTend(sessionId, `The machine stayed short of memory for ${String(HEAVY_PATIENCE_MS / 1000)} seconds, so \`${command}\` runs without waiting; it may be stopped if it goes over this session's memory share.`)
        .catch((error: unknown) => { report(`[tend] "${sessionId}" could not be told its heavy command ran short of memory:`, messageOf(error)) })
    } finally {
      if (held) conversationsOr().holdForMemory(sessionId, false)
    }
  }

  const judgeProgramCall = async (sessionId: string, request: ProgramCallRequest, stop: AbortSignal | null): Promise<ProgramCallAnswer> => {
    if (!gate.covers(request.door)) return { verdict: "unavailable", reason: NO_LONGER_GATED, text: `PERMISSION_CHECKER_UNAVAILABLE\n${NO_LONGER_GATED}`, stopsTurn: false }
    const call = programCallOf(request.door, request.tool, request.input)
    const answer = await judgeMappedCall(sessionId, request.door, call, request.input, request.cwd, null, stop)
    if (answer.verdict === "allowed" && call.kind === "shell") await waitForMemory(sessionId, call.subject, stop)
    return answer
  }

  const judgeTendTool = async (sessionId: string, name: string, input: unknown): Promise<ProgramCallAnswer> => {
    const { session } = requireSession(sessionId)
    const door = session.run?.kind === "conversation" ? session.run.program : TEND_DOOR
    const call = tendToolCallOf(door, name, input)
    if (call !== null && gate.covers(door)) return judgeMappedCall(sessionId, door, call, input, null, null, null)
    const caller = gatedSessionOf(sessionId)
    const tool = `mcp__tend__${name.replaceAll(".", "_")}`
    if (caller !== null) gate.noteUngated({ sessionId, ...caller, door, kind: "tend", tool, subject: `${tool} ${JSON.stringify(input ?? {})}`, input, policy: null, via: null }, UNGATED_PROGRAM)
    return { verdict: "allowed", reason: UNGATED_PROGRAM, text: "", stopsTurn: false }
  }

  const stationVersionOf = (stationId: string): string | undefined =>
    writer.current().stations.find((station) => station.id === stationId)?.view?.fingerprint
  const versionWordsOf = (stationId: string): string[] => {
    const version = stationVersionOf(stationId)
    return version === undefined ? [] : [`station version ${version}`]
  }
  const pendingVersionWordsOf = (stationId: string): string => versionWordsOf(stationId).map((words) => ` (${words})`).join("")
  type DeclarationRetry = { readonly attempts: number; armed: unknown }
  const declarationRetries = new Map<string, DeclarationRetry>()
  const askDeclarationAgain = (sessionId: string): void => {
    const standing = declarationRetries.get(sessionId)
    const attempts = standing?.attempts ?? 0
    if (standing?.armed !== undefined || attempts >= DECLARATION_RETRIES || !scope.accepting) return
    const retry: DeclarationRetry = { attempts: attempts + 1, armed: undefined }
    retry.armed = timers.setTimeout(() => {
      retry.armed = undefined
      askRelist(sessionId)
    }, cappedExponentialDelay(attempts, DECLARATION_RETRY_FIRST_MS, 2, DECLARATION_RETRY_LONGEST_MS))
    declarationRetries.set(sessionId, retry)
  }
  const settleDeclarationRetry = (sessionId: string): void => {
    const standing = declarationRetries.get(sessionId)
    if (standing?.armed !== undefined) timers.clearTimeout(standing.armed)
    declarationRetries.delete(sessionId)
  }
  scope.own(() => { for (const sessionId of [...declarationRetries.keys()]) settleDeclarationRetry(sessionId) })

  type ToolListing = "listed" | "abandoned" | "bridge-closed"
  type ToolListingWaiter = { readonly token: string; readonly hear: (listing: ToolListing) => void }
  const toolListingWaiters = new Map<string, ToolListingWaiter>()
  const noteToolsListed = (sessionId: string): void => {
    toolListingWaiters.get(sessionId)?.hear("listed")
  }
  const listedStations = new Map<string, string>()
  const relistGivenUp = new Map<string, string>()
  const unreachableActions = new Set<string>()
  const relistListeners = new Set<(sessionId: string) => void>()
  const relistWaiters = new Map<string, Set<() => void>>()
  const liveHolderOf = (sessionId: string): string | undefined =>
    writer.current().stations.find((station) => station.sessions.some((session) => session.id === sessionId && session.alive))?.id
  const owesListing = (sessionId: string): boolean => {
    const listed = listedStations.get(sessionId)
    const holder = liveHolderOf(sessionId)
    return listed !== undefined && holder !== undefined && listed !== holder && relistGivenUp.get(sessionId) !== holder
  }
  const askRelist = (sessionId: string): void => {
    for (const listener of relistListeners) {
      try { listener(sessionId) }
      catch (error) { report("[tend] a tool relisting subscriber failed:", error) }
    }
  }
  const markUnreachable = (sessionId: string, stationId: string, line: string): void => {
    unreachableActions.add(sessionId)
    const warn = options.warn ?? caution
    warn(`[tend] the session "${sessionId}" in "${stationId}" ${line}`)
    conversationCustody?.markUnreachableActions(sessionId, true)
  }
  const noteActionsListed = (sessionId: string, stationId: string, declared: readonly string[], listed: readonly string[]): void => {
    const moved = listedStations.get(sessionId) !== stationId
    listedStations.set(sessionId, stationId)
    if (moved) relistGivenUp.delete(sessionId)
    if (!owesListing(sessionId)) for (const hear of relistWaiters.get(sessionId) ?? []) hear()
    const reaches = declared.length === 0 || listed.some((name) => declared.includes(name))
    if (reaches) {
      settleDeclarationRetry(sessionId)
      if (unreachableActions.delete(sessionId)) conversationCustody?.markUnreachableActions(sessionId, false)
      return
    }
    askDeclarationAgain(sessionId)
    if (unreachableActions.has(sessionId) && !moved) return
    markUnreachable(sessionId, stationId, `lists none of its station's actions (${[`${String(declared.length)} declared`, ...versionWordsOf(stationId)].join(", ")}): its declaration answered none; Tend asks it again.`)
  }
  const whenRelisted = async (sessionId: string): Promise<void> => {
    if (!owesListing(sessionId)) return
    const holder = liveHolderOf(sessionId)!
    const heard = Promise.withResolvers<"listed" | "given-up">()
    const hear = () => heard.resolve("listed")
    const waiters = relistWaiters.get(sessionId) ?? new Set<() => void>()
    waiters.add(hear)
    relistWaiters.set(sessionId, waiters)
    try {
      askRelist(sessionId)
      const listing = await withDeadline<"listed" | "given-up">(heard.promise, { ms: FIRST_TURN_TOOLS_MS, timers: options.clock, expired: () => "given-up" })
      if (listing === "given-up" && owesListing(sessionId) && liveHolderOf(sessionId) === holder) {
        relistGivenUp.set(sessionId, holder)
        markUnreachable(sessionId, holder, `had not listed its tools ${String(FIRST_TURN_TOOLS_MS / 1000)} seconds after it moved here; it cannot reach its station's actions, and its mail no longer waits for them.`)
      }
    } finally {
      waiters.delete(hear)
      if (waiters.size === 0) relistWaiters.delete(sessionId)
    }
  }
  const capabilityGenerations = new Map<string, string | undefined>()
  scope.own(writer.subscribe(() => {
    for (const station of writer.current().stations) {
      const generation = hostingPort?.sessionCapabilityGeneration?.(station.id)
      const isReloaded = capabilityGenerations.has(station.id) && capabilityGenerations.get(station.id) !== generation
      capabilityGenerations.set(station.id, generation)
      if (!isReloaded) continue
      for (const session of station.sessions.filter((each) => each.alive)) {
        settleDeclarationRetry(session.id)
        askRelist(session.id)
      }
    }
  }))
  const relistAskedOn = new Map<string, unknown>()
  scope.own(writer.subscribe(() => {
    for (const sessionId of listedStations.keys()) {
      if (!owesListing(sessionId)) {
        relistAskedOn.delete(sessionId)
        continue
      }
      const record = writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === sessionId)
      if (relistAskedOn.get(sessionId) === record) continue
      relistAskedOn.set(sessionId, record)
      askRelist(sessionId)
    }
  }))
  const noteBridgeClosed = (child: ConversationChild): void => {
    const waiter = toolListingWaiters.get(child.sessionId)
    if (waiter?.token === child.token) waiter.hear("bridge-closed")
  }
  const whenToolsListed = async ({ sessionId, token }: ConversationChild, abandon: AbortSignal): Promise<void> => {
    toolListingWaiters.get(sessionId)?.hear("abandoned")
    const heard = Promise.withResolvers<ToolListing>()
    const waiter: ToolListingWaiter = { token, hear: heard.resolve }
    const onAbandon = () => heard.resolve("abandoned")
    toolListingWaiters.set(sessionId, waiter)
    abandon.addEventListener("abort", onAbandon, { once: true })
    if (abandon.aborted) heard.resolve("abandoned")
    try {
      const listing = await withDeadline<ToolListing | "given-up">(heard.promise, { ms: FIRST_TURN_TOOLS_MS, timers: options.clock, expired: () => "given-up" })
      if (listing === "given-up") report(`[tend] the session "${sessionId}" had not listed its Tend tools ${String(FIRST_TURN_TOOLS_MS / 1000)} seconds after its program started; its prompts no longer wait for them.`)
      if (listing === "bridge-closed") report(`[tend] the Tend bridge of the session "${sessionId}" hung up before it listed its tools; its prompts no longer wait for them.`)
    } finally {
      abandon.removeEventListener("abort", onAbandon)
      if (toolListingWaiters.get(sessionId) === waiter) toolListingWaiters.delete(sessionId)
    }
  }

  const checkTendCall = async (use: GrantUse & { input: unknown; policy: ActionPolicy | null }): Promise<CheckedCall | null> => {
    const call = gatedTendCall(use)
    if (call === null) return null
    const answer = await gate.judge(call, null)
    if (answer.verdict !== "allowed") speakably(answer.text)
    return { reason: answer.reason }
  }

  const PERMISSION_CHECKS_PAGE = 100
  const permissionChecks = async (input: PermissionChecksInput = {}): Promise<PermissionChecksAnswer> => {
    const decoded = decodeTendToolInput("permissions.checks", input)
    const sessionId = decoded.sessionId as string | undefined
    const limit = decoded.limit === undefined ? PERMISSION_CHECKS_PAGE : Math.max(1, Math.min(500, Math.floor(decoded.limit as number)))
    return { checks: gate.checks(sessionId === undefined ? {} : { sessionId }).slice(0, limit).map((check) => ({ ...check })) }
  }

  const switchChecks = async (input: ChecksSwitchInput): Promise<ChecksSwitchAnswer> => {
    const checker = writer.current().agents?.permissions?.checker
    if (checker !== input.stationId || !writer.current().stations.some((station) => station.id === checker)) {
      speakably(`"${input.stationId}" does not judge this machine's calls.`)
    }
    const written = await writer.write((document: StateDocument) => {
      const { checksOff: standing, ...rest } = document
      if (input.checks === "on") return rest
      return { ...rest, checksOff: standing ?? { since: stamp() } }
    })
    return { offSince: written.checksOff?.since ?? null }
  }

  const allowOnce = async (input: PermissionAllowOnceInput): Promise<PermissionCheck> => {
    const decoded = decodeTendToolInput("permissions.allowOnce", input)
    const check = gate.allowOnce(decoded.checkId as string)
    if (check.via === null) await mail.send({ id: check.sessionId, body: `The person allowed \`${check.tool} ${check.subject}\` once. Run it again if you still need it.`, delivery: "steer", when: "now", requestId: `allow-once-${check.id}` }, { kind: "user" })
    return { ...check }
  }

  const isChecker = (stationId: string): boolean => writer.current().agents?.permissions?.checker === stationId

  const stationPermissionChecks = async (stationId: string, input?: PermissionChecksInput): Promise<PermissionChecksAnswer> => {
    const answer = await permissionChecks(input)
    return isChecker(stationId) ? answer : { checks: answer.checks.filter((check) => check.caller.stationId === stationId) }
  }

  const stationAllowOnce = async (stationId: string, input: PermissionAllowOnceInput): Promise<PermissionCheck> => {
    if (!isChecker(stationId)) speakably("Only the checker station allows a refused call once, for the person.")
    return allowOnce(input)
  }

  const stationJudgeCommand = async (stationId: string, input: PermissionJudgeCommandInput): Promise<PermissionJudgment> => {
    const decoded = decodeTendToolInput("permissions.judgeCommand", input)
    const sessionId = decoded.sessionId as string
    const found = requireSession(sessionId)
    requireOwnership(sessionId, found.stationId, stationId, "a station judges only its own sessions' commands")
    const door = found.session.run?.kind === "conversation" ? found.session.run.program : null
    if (door === null || !gate.covers(door)) return { verdict: "allowed", reason: "No checker gates this session's program.", standing: false }
    const reading = programCommandOf(door, decoded.argv as string[])
    if (reading.kind === "unread") return { verdict: "refused", reason: reading.reason }
    const call = reading.call
    const answer = await gateMappedCall(sessionId, door, call, { command: call.subject }, decoded.cwd as string | null, { kind: "on-behalf", stationId }, null)
    return answer.verdict === "allowed" ? { verdict: "allowed", reason: answer.reason, standing: answer.standing } : { verdict: answer.verdict, reason: answer.reason }
  }

  const admitGrantedCall = async <T>(
    called: GrantUse & { input: unknown; for: "user" | "session"; policy: ActionPolicy | null; via?: CallVia },
    run: (checked: CheckedCall | null) => Promise<T>,
  ): Promise<T> => {
    await ensureAgentCapabilities(called.sessionId, called.issuer)
    const use = { ...called, issuer: holderFor(called.sessionId, called.issuer) }
    const checked = await checkTendCall(use)
    const journalOr = (): GrantJournal => options.grantJournal ?? speakably("The grant invocation journal is unavailable on this daemon.")
    const admission = (grant: SessionGrant) => ({ grantId: grant.id, sessionId: use.sessionId,
      operation: use.operation, resource: use.resource, input: use.input, at: stamp(),
      ...(use.via === undefined ? {} : { via: use.via }) })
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
    return finishing(journalOr(), call.id, () => run(checked))
  }

  const checkGrantedCall = async (called: GrantUse & { for: "user" | "session" }): Promise<string | null> => {
    await ensureAgentCapabilities(called.sessionId, called.issuer)
    const use = { ...called, issuer: holderFor(called.sessionId, called.issuer) }
    const grant = await withGrantTransition(use.sessionId, () => resolveCurrentGrant(use))
    return grant === undefined ? "The Tend session credential has no current grant for that procedure." : null
  }

  const finishing = async <T>(journal: GrantJournal, id: string, run: () => Promise<T>): Promise<T> => {
    try {
      const result = await run()
      await journal.finish(id, "succeeded", null)
      return result
    } catch (error) {
      await journal.finish(id, "unknown", error instanceof Error ? error.message : String(error))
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
    if (isDeclaredEpoch(mint.epoch)) speakably(`Grant epochs starting "${DECLARED_EPOCH}" are Tend's own declarations; choose another epoch.`)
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

  const governsThroughOwner = (
    document: StateDocument,
    ownerStationId: string,
    withinStationId: string,
  ): boolean => {
    const owned = document.stations.find((station) => station.id === ownerStationId)
    const acting = document.stations.find((station) => station.id === withinStationId)
    if (owned?.ownerSessionId === undefined) return owned?.formerOwner?.stationId === withinStationId
    return (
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

  const isIncarnationOrItsDeath = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean =>
    session.terminalSessionId === expected.terminalSessionId &&
    (session.alive === expected.alive || (expected.alive && !session.alive))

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

  const isSameTerminalIncarnation = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean => session.terminalSessionId === expected.terminalSessionId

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
    const stationAdapter = byStation.get(stationId)
    if (stationAdapter?.id === terminalId) return stationAdapter
    return byTerminalId.get(terminalId)
  }

  const mintToken = (): string => randomId().replaceAll("-", "")


  const conversationsOr = (): ConversationCustody => {
    if (conversationCustody === undefined) {
      speakably("Conversations are not available on this daemon.")
    }
    return conversationCustody
  }

  const programAtHand = (stationId: string, programId: string): ProgramAtHand => {
    const catalog = hostingPort?.agentPrograms?.(stationId)
    if (catalog !== undefined) {
      const matching = catalog.find((candidate) => candidate.id === programId)
      return matching === undefined ? {} : { program: matching }
    }
    const program = hostingPort?.agentProgram(stationId)
    return program !== undefined && program.id === programId ? { program } : {}
  }

  const noAgentProgram = (stationId: string): string =>
    `The station "${stationId}" declares no agent program — a conversation needs one: machine: local({ terminal, agent: pi() }).`

  const offeredPrograms = (stationId: string): readonly AgentProgram[] =>
    offeredProgramsOf(hostingPort?.agentProgram(stationId), hostingPort?.agentPrograms?.(stationId) ?? [])

  const stationAgents = (input: { stationId: string; seat: string | null }): StationAgents =>
    stationAgentsOf(
      hostingPort?.resolvesAs?.(input.stationId) ?? input.stationId,
      hostingPort?.agentProgram(input.stationId),
      hostingPort?.agentPrograms?.(input.stationId) ?? [],
      hostingPort?.modelGate?.(input.stationId),
      hostingPort?.fenceOf?.(input.stationId, input.seat) ?? ALLOW_EVERYTHING,
      hostingPort?.seatLadderOf?.(input.stationId, input.seat) ?? null,
    )

  const admittedSeatOf = (stationId: string, seat: string | undefined, byStation: boolean): string | null => {
    if (seat === undefined) return null
    if (!byStation) speakably("Only a station's own code spawns a session into a seat.")
    declaredSeatOf(Object.fromEntries((hostingPort?.seatsOf?.(stationId) ?? []).map((each) => [each.name, each])), stationId, seat)
    return seat
  }

  const replacedLaunchesReported = new Set<string>()
  const stationChoiceOf = (stationId: string, explicit: AgentOverride, seat: string | null): AgentChoice => {
    const launch = resolveStationLaunch(writer.current(), stationAgents({ stationId, seat }), explicit) ?? speakably(noAgentProgram(stationId))
    const replaced = launch.replaced
    if (replaced !== undefined && !replacedLaunchesReported.has(`${stationId}\0${replaced}`)) {
      replacedLaunchesReported.add(`${stationId}\0${replaced}`)
      report(`[tend] "${stationId}" launches its declared default instead of its stored choice:`, replaced)
    }
    return launch.choice
  }

  const refuseOverCap = (stationId: string, choice: AgentChoice): void => {
    const gate = hostingPort?.modelGate?.(stationId)
    const refusal = gate === undefined ? undefined : choiceRefusal(gate, choice)
    if (refusal !== undefined) speakably(refusal)
  }

  const accountRefusalOf = (run: ConversationRunRecord, model: string): string | undefined => {
    const account = run.configured?.account
    const refusal = account === undefined ? undefined : allowed(ALLOW_EVERYTHING, { program: run.program, account, model: modelOfValue(model) })
    return refusal === undefined ? undefined : `This conversation runs on ${run.program} · ${account}: ${refusal}.`
  }

  const withAccountFence = (run: ConversationRunRecord, answer: ConversationAgentInfoAnswer): ConversationAgentInfoAnswer => {
    const models = answer.models
    if (run.configured?.account === undefined || !isRecord(models) || !Array.isArray(models.models)) return answer
    const marked = models.models.filter(isRecord).map((row) => {
      const value = typeof row.value === "string" ? row.value : `${String(row.provider)}/${String(row.id)}`
      const refusal = accountRefusalOf(run, value)
      return refusal === undefined ? row : { ...row, refusal }
    })
    return { ...answer, models: { ...models, models: marked } }
  }

  const withRefusedModels = (stationId: string, program: string, answer: ConversationAgentInfoAnswer): ConversationAgentInfoAnswer => {
    const gate = hostingPort?.modelGate?.(stationId)
    const models = answer.models
    if (gate === undefined || !isRecord(models) || !Array.isArray(models.models)) return answer
    return { ...answer, models: { ...models, models: markRefusedModels(gate, program, models.models.filter(isRecord)) } }
  }

  const programNamed = (stationId: string, programId: string): AgentProgram | undefined => {
    const catalog = hostingPort?.agentPrograms?.(stationId)
    if (catalog !== undefined) {
      return catalog.find((candidate) => candidate.id === programId)
    }
    const program = hostingPort?.agentProgram(stationId)
    return program !== undefined && program.id === programId ? program : undefined
  }

  type FoundConversation = {
    stationId: string
    session: SessionRecord
    run: Extract<RunRecord, { kind: "conversation" }>
  }

  const conversationOf = (found: { stationId: string; session: SessionRecord }): FoundConversation => {
    if (found.session.run?.kind !== "conversation") {
      speakably(`The session "${found.session.id}" is not a conversation.`)
    }
    return { ...found, run: found.session.run }
  }

  const requireOwnedConversation = (
    id: string,
    withinStationId: string | undefined,
    clause: string,
  ): FoundConversation => {
    const found = requireSession(id)
    requireOwnership(id, found.stationId, withinStationId, clause)
    return conversationOf(found)
  }

  const ownedConversationWithin = (withinStationId: string | undefined) => (id: string): FoundConversation =>
    requireOwnedConversation(id, withinStationId, "a station reads only its own sessions")

  const anyOwnedConversation = ownedConversationWithin(undefined)

  const peerConversationOf = (readerId: string) => (id: string): FoundConversation =>
    conversationOf(requirePeer(writer.current(), readerId, id))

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

  const isReleased = (session: SessionRecord): boolean =>
    !session.alive && session.run?.kind === "conversation" && session.run.rest.kind === "released"

  /** The person's words wake any resting conversation, so his send is one
   *  operation: revive, then the prompt, under one invocation. A station's
   *  prompt wakes only what the daemon released. */
  const wakesFor = (session: SessionRecord, wakesWith: ReviveThen): boolean =>
    wakesWith === "words" ? !session.alive : isReleased(session)

  /** The person's sends that wait for their conversation to stand again,
   *  by session; a recall takes them back before they are delivered. */
  const waking = new Map<string, readonly Waking[]>()

  const conversationPrompt = async (
    input: ConversationPromptInput,
    wakesWith: ReviveThen,
    voice: PromptVoice,
    withinStationId?: string,
  ): Promise<ConversationPromptAnswer> => {
    const clause = "a station prompts only its own sessions"
    requireOwnedConversation(
      input.id,
      withinStationId,
      clause,
    )
    const admission = promptAdmissionOf(input, withinStationId)
    const admitted = await advanceInputRevision(input.id, withinStationId, clause, admission)
    if (!admitted) return { turn: "repeated" }
    try {
      if (wakesFor(requireSession(input.id).session, wakesWith)) {
        const wake: Waking = { input, isRecalled: false }
        waking.set(input.id, [...(waking.get(input.id) ?? []), wake])
        try {
          await reviveSession(input.id, withinStationId, undefined, { then: wakesWith }, startedBy(withinStationId))
        } finally {
          const rest = (waking.get(input.id) ?? []).filter(each => each !== wake)
          if (rest.length === 0) waking.delete(input.id)
          else waking.set(input.id, rest)
        }
        if (wake.isRecalled) {
          if (admission.request !== undefined) await forgetPromptRequest(input.id, admission.request.key)
          return { turn: "recalled" }
        }
      }
      return await conversationsOr().prompt(input.id, {
        message: voice.kind === "person" ? withOpenAsksLine(input.message, requireSession(input.id).session.asks) : input.message,
        ...(input.attachments === undefined
          ? {}
          : { attachments: input.attachments }),
        delivery: input.delivery,
        recall: input.recall,
      }, voice)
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

  const conversationRestart = async (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const clause = "a station starts over only its own sessions"
    assertProcessAdmissionOpen()
    const found = requireOwnedConversation(id, withinStationId, clause)
    refuseHeldForRemoval(id, "it can start over")
    const { program } = programAtHand(found.stationId, found.run.program)
    if (program === undefined) speakably(`The program "${found.run.program}" is not at hand; load its station/adapter to start the conversation over.`)
    await advanceInputRevision(id, withinStationId, clause)
    await conversationsOr().restart(id, program, stopperOf(withinStationId), {
      guard: (_record, ownerStationId) => {
        lease?.assertLive()
        requireOwnership(id, ownerStationId, withinStationId, clause)
      },
    })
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
    await conversationsOr().abort(id, stopperOf(withinStationId))
  }

  const conversationWithdraw = async (
    input: ConversationWithdrawInput,
    withinStationId?: string,
  ): Promise<ConversationWithdrawAnswer> => {
    requireOwnedConversation(
      input.id,
      withinStationId,
      "a station takes back only its own sessions' queued messages",
    )
    return conversationsOr().withdraw(input.id, input.message)
  }

  const conversationRecall = async (
    input: ConversationRecallInput,
    withinStationId?: string,
  ): Promise<ConversationRecallAnswer> => {
    const found = requireOwnedConversation(input.id, withinStationId, "a station stops only its own sessions")
    const waits = (waking.get(input.id) ?? []).filter(wake => !wake.isRecalled)
    if (waits.length > 0) {
      for (const wake of waits) wake.isRecalled = true
      return { stopping: false, withdrawn: waits.map(({ input: sent }) => ({ message: sent.message, recall: sent.recall, attachments: [...(sent.attachments ?? [])] })) }
    }
    return conversationsOr().recall(input.id, stopperOf(withinStationId), programAtHand(found.stationId, found.run.program).program)
  }

  const conversationSteer = async (input: ConversationSteerInput, withinStationId?: string): Promise<void> => {
    requireOwnedConversation(input.id, withinStationId, "a station steers only its own sessions' waiting messages")
    await conversationsOr().steer(input.id, input.message)
  }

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

  const chosenBy = (withinStationId: string | undefined): ChosenBy => withinStationId === undefined ? "person" : "station"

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
    if (input.setting === "fork") {
      if (typeof input.value !== "string" || input.value.length === 0) speakably("Editing names the cursor of one earlier user message.")
      const program = programAtHand(found.stationId, found.run.program).program
      if (program === undefined) speakably(`The program "${found.run.program}" is not at hand; load its station/adapter to edit a message.`)
      await advanceInputRevision(input.id, withinStationId, "a station edits only its own sessions")
      const revision = requireOwnedConversation(input.id, withinStationId, "a station edits only its own sessions").session.inputRevision ?? 0
      await conversationsOr().relaunch(input.id, program, {
        source: program,
        rewind: input.value,
        guard: (record, ownerStationId) => {
          lease?.assertLive()
          requireOwnership(input.id, ownerStationId, withinStationId, "a station edits only its own sessions")
          if ((record.inputRevision ?? 0) !== revision) speakably("The conversation received new input while its earlier message was being prepared; edit it again.")
        },
      })
      return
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
      const gate = hostingPort?.modelGate?.(found.stationId)
      const within = gate === undefined ? input.targetModel?.value : switchModelWithin(gate, programId, input.targetModel?.value)
      if (typeof within === "object") speakably(within.refusal)
      const targetModel = within === undefined ? undefined : { value: within }
      if (input.targetModel !== undefined && found.run.program === programId) {
        const standing = found.run.configured?.model
        if (standing !== undefined && modelValueOf(standing) === input.targetModel.value) return
        speakably("The conversation already runs that program; configure its model directly.")
      }
      await conversationsOr().switchProgram(input.id, program, {
        ...(targetModel === undefined ? {} : { targetModel }),
        by: chosenBy(withinStationId),
        guard: (_record, ownerStationId) => {
          lease?.assertLive()
          requireOwnership(
            input.id,
            ownerStationId,
            withinStationId,
            "a station configures only its own sessions",
          )
        },
        ...(() => {
          const source = programAtHand(found.stationId, found.run.program).program
          return source === undefined ? {} : { source }
        })(),
      })
      return
    }
    if (input.setting === RESERVED_SETTINGS.model && typeof input.value === "string") {
      const refusal = accountRefusalOf(found.run, input.value)
      if (refusal !== undefined) speakably(refusal)
      refuseOverCap(found.stationId, { program: found.run.program, model: modelOfValue(input.value) })
    }
    if (input.setting === "continue") {
      await advanceInputRevision(input.id, withinStationId, "a station configures only its own sessions")
    }
    const configure = () => conversationsOr().configure(
      input.id,
      { setting: input.setting, value: input.value ?? null },
      {
        by: chosenBy(withinStationId),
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
    if (input.setting !== RESERVED_SETTINGS.compact || found.session.alive) {
      await configure()
      return
    }
    await reviveSession(input.id, withinStationId, lease, { then: "words" }, startedBy(withinStationId))
    try {
      await configure()
    } finally {
      await conversationsOr().continueInterruptedTurn(input.id)
    }
  }

  const conversationTranscript = (
    input: ConversationTranscriptInput,
    locate: (id: string) => FoundConversation,
    signal: AbortSignal | undefined,
    by: PageReader,
  ): Promise<ConversationTranscriptAnswer | ConversationContentAnswer> => {
    if (!scope.accepting) return Promise.reject(new Error("The session host is closed."))
    if (signal?.aborted === true) return Promise.reject(signal.reason)
    if (waitingTranscriptReads.length >= CONVERSATION_MAX_QUEUED_READS) {
      return Promise.reject(new ConversationReadFailure("resource-busy", "Conversation reads are busy. Retry after the current reads finish."))
    }
    const admission = activeTranscriptReads < CONVERSATION_MAX_PARALLEL_READS
      ? (activeTranscriptReads++, undefined)
      : new Promise<void>((resolve, reject) => {
        const admit = () => {
          signal?.removeEventListener("abort", leave)
          resolve()
        }
        const leave = () => {
          const at = waitingTranscriptReads.indexOf(admit)
          if (at === -1) return
          waitingTranscriptReads.splice(at, 1)
          reject(signal?.reason)
        }
        waitingTranscriptReads.push(admit)
        signal?.addEventListener("abort", leave, { once: true })
      })
    const work = (async (): Promise<ConversationTranscriptAnswer | ConversationContentAnswer> => {
      if (admission) await admission
      try {
      signal?.throwIfAborted()
      if (!scope.accepting) throw new Error("The session host is closed.")
      decodeTendToolInput("sessions.transcript", input)
      const owner = locate(input.id)
      const { run, stationId } = owner
      const inputRevision = owner.session.inputRevision ?? 0
      let source = conversationCustody?.transcript(input.id)
      let held = source !== undefined
      let restingStatus: ConversationStatus | undefined
      let restingModel: string | undefined
      let restingEffort: string | undefined
      if (held) restingReads.delete(input.id)
      const restingStampOf = async (): Promise<RestingStamp> => ({
        run,
        turns: await writer.files.sentTurns(input.id),
        file: run.sessionFile === undefined ? "" : await fileStamp(run.sessionFile),
        titles: titlesStampOf(writer.current()),
      })
      const kept = held ? undefined : restingReads.get(input.id)
      const standingStamp = kept === undefined ? undefined : await untilAborted(restingStampOf(), signal)
      if (kept !== undefined && standingStamp !== undefined && sameRestingStamp(kept.stamp, standingStamp)) {
        keepRestingRead(input.id, kept)
        source = kept.source
        restingStatus = kept.status
        restingModel = kept.model
        restingEffort = kept.effort
      }
      if (source === undefined) {
        const [read, restingStamp] = conversationCustody === undefined
          ? [[], undefined]
          : await untilAborted(Promise.all([
            conversationCustody.readRestingTranscript(run, programAtHand(stationId, run.program).program?.transport, signal),
            standingStamp ?? restingStampOf(),
          ]), signal)
        const turns = restingStamp?.turns ?? new Map<string, KeptTurn>()
        signal?.throwIfAborted()
        const rows = withSaidRows(saidReadingIn(turns, run.handoff, stationTitlesOf(() => writer.current())), read, run.handoff?.prefix.rows ?? 0)
        if (!scope.accepting) throw new Error("The session host is closed.")
        const current = locate(input.id).run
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
          if (restingStamp !== undefined) keepRestingRead(input.id, { stamp: restingStamp, source, status: restingStatus, model: restingModel, effort: restingEffort })
        }
      }
      const restingSettings = [
        ...(restingModel === undefined ? [] : [{ id: "model", label: "Model", kind: "text" as const, value: restingModel }]),
        ...(restingEffort === undefined ? [] : [{ id: "effort", label: "Effort", kind: "text" as const, value: restingEffort }]),
      ]
      const mainThread = options.mainThread ?? UNWATCHED
      const result = await conversationPager.readSliced(
        input.id,
        restingSettings.length === 0 ? source : { ...source, program: { ...source.program, settings: restingSettings } },
        input,
        {
          now: () => options.clock.now(),
          read: () => { mainThread.pageRead(input.id, by) },
          hold: (part, work) => mainThread.slice(part, work),
          pause: () => new Promise<void>(resolve => { options.clock.setTimeout(resolve, 0) }),
        },
      )
      if ("kind" in result) return result
      const { progressInterrupted: _mark, ...state } = result
      return { ...state, status: restingStatus ?? summarizeConversation(source).status, held, inputRevision }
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
    const answer = await unmarkedAgentInfo(input, withinStationId)
    const found = requireOwnedConversation(input.id, withinStationId, "a station reads only its own sessions")
    const fenced = input.program === undefined || input.program === found.run.program ? withAccountFence(found.run, answer) : answer
    return withRefusedModels(found.stationId, input.program ?? found.run.program, fenced)
  }

  const unmarkedAgentInfo = async (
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
        } catch {  }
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
        if (generation === undefined) refuseCatalog(found.stationId, program, "the station's programs are not loaded yet")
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

  const catalogKeyOf = (stationId: string, program: AgentProgram): string => `${stationId}\0${program.id}`

  const catalogReportFor = (key: string): Report => (message, detail) => {
    const line = `${message} ${messageOf(detail)}`
    if (catalogFailuresLogged.get(key) === line) return
    catalogFailuresLogged.set(key, line)
    report(message, detail)
  }

  function refuseCatalog(stationId: string, program: AgentProgram, reason: string): never {
    catalogReportFor(catalogKeyOf(stationId, program))(`[tend] ${program.label ?? program.id}'s model catalog is unavailable:`, reason)
    throw catalogUnavailable(reason)
  }

  const readProgramCatalog = (
    stationId: string, program: AgentProgram, generation: object, includeMetadata: boolean,
  ): Promise<ConversationAgentInfoAnswer> => {
    if (!scope.accepting) refuseCatalog(stationId, program, "the daemon is stopping")
    if (program.modelCatalog === undefined) refuseCatalog(stationId, program, `${program.label ?? program.id} offers no model catalog`)
    const key = catalogKeyOf(stationId, program)
    let active = catalogReads.get(key)
    if (active !== undefined && active.generation !== generation) {
      active.read.abort()
      if (!active.read.released()) refuseCatalog(stationId, program, "the read for the station's previous programs has not stopped yet")
      catalogReads.delete(key)
      active = undefined
    }
    if (active === undefined) {
      const owner = hostingPort?.catalogReadScope?.(stationId, generation)
      if (hostingPort?.catalogReadScope !== undefined && owner === undefined) refuseCatalog(stationId, program, "the station reloaded its programs during the read")
      active = { generation, read: startRestingModelCatalogRead(owner ?? scope, program.label ?? program.id, program.modelCatalog, timers, catalogReportFor(key)) }
      catalogReads.set(key, active)
      const held = active
      void held.read.settled.then(
        () => { if (catalogReads.get(key) === held) catalogReads.delete(key) },
        error => report("[tend] model catalog read cleanup failed:", messageOf(error)),
      )
    }
    return active.read.read(includeMetadata).then(answer => {
      catalogFailuresLogged.delete(key)
      return answer
    })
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

  const stationLanding = async (input: SessionLandingInput, withinStationId?: string): Promise<SessionLanding> => {
    const stationId = input.stationId
    if (withinStationId !== undefined && withinStationId !== stationId) speakably("A station reads only its own station's landing.")
    if (!writer.current().stations.some(station => station.id === stationId)) speakably(`The station "${stationId}" is not on the board.`)
    const seat = admittedSeatOf(stationId, input.seat, withinStationId !== undefined)
    const choice = stationChoiceOf(stationId, { program: input.program, model: input.model, effort: input.thinkingLevel, account: input.account }, seat)
    const program = offeredPrograms(stationId).find((candidate) => candidate.id === choice.program)
    if (program === undefined) speakably(`The station does not offer a program "${input.program}".`)
    return conversationsOr().landing(stationId, {
      program,
      ...(choice.model === undefined ? {} : { model: choice.model }),
      ...(choice.effort === undefined ? {} : { thinkingLevel: choice.effort }),
      ...(choice.account === undefined ? {} : { account: choice.account }),
    }, seat ?? undefined)
  }

  const stationLadder = async (input: { stationId: string }, withinStationId?: string): Promise<StationLadder | null> => {
    const stationId = input.stationId
    if (withinStationId !== undefined && withinStationId !== stationId) speakably("A station reads only its own station's ladder.")
    if (!writer.current().stations.some(station => station.id === stationId)) speakably(`The station "${stationId}" is not on the board.`)
    return conversationsOr().stationLadder(stationId)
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
    return withRefusedModels(stationId, program.id, answer)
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
    return conversationsOr().stationPrograms(programs, stationChoiceOf(stationId, NO_AGENT_OVERRIDE, null).program)
  }

  const withCredential = (launch: Launch, token: string): Launch => ({
    ...launch,
    env: {
      ...launch.env,
      ...(programAdapterPaths === undefined
        ? {}
        : programAdapterPaths.environmentFor(launch.env?.PATH ?? launchPath())),
      TEND_SOCKET: socketPath,
      TEND_SESSION_TOKEN: token,
    },
  })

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
      void owned.retire().catch((retirement: unknown) =>
        report("[tend] a terminal spawn could not be retired after its result failed:", messageOf(retirement)))
      throw error
    }
  }

  const startAgentTerminalSpawn = async (options: {
    token: string
    identity: AgentSession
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

  const lifecycleInFlight = new Set<string>()

  type SessionWords = { readonly subject: string; readonly object: string }
  const wordsOfSession = (id: string): SessionWords => ({ subject: `The session "${id}"`, object: `"${id}"` })
  const LISTED_SESSION: SessionWords = { subject: "It", object: "it" }

  const throughLifecycleHook = async (
    run: () => Promise<void>,
  ): Promise<void> => {
    const pending = Promise.resolve().then(run)
    pending.catch(() => undefined)
    const timeout = new Error(LIFECYCLE_HOOK_TIMEOUT_MESSAGE)
    await withDeadline(pending, { ms: SESSION_LIFECYCLE_HOOK_TIMEOUT_MS, timers, expired: () => { throw timeout } })
  }

  const dispatchLifecycleHook = async (
    id: string,
    owner: string,
    action: "archive" | "restore" | "delete",
    invoke: (port: HostingPort) => Promise<void>,
    words: SessionWords,
  ): Promise<void> => {
    const port = hostingPort
    if (port === undefined || port.declaredFacts(owner) === undefined) {
      const done = { archive: "archived", restore: "restored", delete: "deleted" }[action]
      speakably(
        `${words.subject} is owned by "${owner}", which is not running; it can be ${done} once that station returns.`,
      )
    }
    lifecycleInFlight.add(id)
    try {
      await throughLifecycleHook(() => invoke(port))
    } catch (error) {
      const detail = clampDetail(messageOf(error), "the hook failed")
      speakably(
        action === "restore"
          ? `The station "${owner}" could not prepare ${words.object} for its restore: ${detail}`
          : `The station "${owner}" could not release ${words.object} before the ${action}: ${detail}`,
      )
    } finally {
      lifecycleInFlight.delete(id)
    }
  }

  const nestedDispatchRefusal = (id: string, owner: string, words: SessionWords): string | undefined =>
    lifecycleInFlight.has(id)
      ? `${words.subject} is already inside "${owner}"'s lifecycle hook; that hook must finish first.`
      : undefined

  const refuseWith = (refusal: string | undefined): void => {
    if (refusal !== undefined) speakably(refusal)
  }

  const refuseNestedDispatch = (id: string, owner: string): void =>
    refuseWith(nestedDispatchRefusal(id, owner, wordsOfSession(id)))

  const heldForRemoval = new Map<string, SessionRemovalReason>()

  const holdForRemoval = (
    id: string,
    reason: SessionRemovalReason,
  ): (() => void) => {
    heldForRemoval.set(id, reason)
    return () => {
      if (heldForRemoval.get(id) !== reason) return
      heldForRemoval.delete(id)
      mailDelivery.recheck()
    }
  }

  const heldForRestore = new Map<string, symbol>()

  const holdForRestore = (id: string): (() => void) => {
    const token = Symbol(id)
    heldForRestore.set(id, token)
    return () => {
      if (heldForRestore.get(id) === token) heldForRestore.delete(id)
    }
  }

  const heldForRestoreRefusal = (id: string, words: SessionWords): string | undefined =>
    heldForRestore.has(id)
      ? `${words.subject} is being restored; it can be deleted once that finishes.`
      : undefined

  const heldForRemovalRefusal = (id: string, clause: string, words: SessionWords): string | undefined => {
    const reason = heldForRemoval.get(id)
    return reason === undefined
      ? undefined
      : `${words.subject} is being ${reason === "archive" ? "archived" : "deleted"}; ${clause} once that finishes.`
  }

  const refuseHeldForRemoval = (id: string, clause: string): void =>
    refuseWith(heldForRemovalRefusal(id, clause, wordsOfSession(id)))

  const dispatchRemoval = (
    id: string,
    owner: string,
    reason: SessionRemovalReason,
    session: SessionRecord,
    words: SessionWords,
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
      words,
    )

  const spawnInto = async (
    stationId: string,
    rawInput: RawSpawnInput,
    voice: PromptVoice,
    lease?: MutationLease,
  ): Promise<SpawnAnswer> => {
    assertProcessAdmissionOpen()
    const input = validateSpawnInput(rawInput)
    const linkCaller = { kind: "user" } as const
    if (input.link !== undefined) {
      validateSpawnLink(writer.current(), input.link, linkCaller)
    }
    const link = input.link
    const parent: TendyParent | undefined = input.parent === undefined || input.parent === HOME_GARDEN_ID
      ? undefined
      : { id: input.parent, namedBy: voice === PERSON ? { kind: "person" } : { kind: "role", role: stationId } }
    requireStartable(writer.current(), parent, stationId, gardenRoleOf)
    if (input.kind === "conversation") {
      const seat = admittedSeatOf(stationId, input.conversation.seat, voice.kind !== "person")
      const offered = offeredPrograms(stationId)
      const choice = stationChoiceOf(stationId, {
        program: input.conversation.program,
        model: input.conversation.model,
        effort: input.conversation.thinkingLevel,
        account: input.conversation.account,
      }, seat)
      const program = offered.find((candidate) => candidate.id === choice.program)
      if (program === undefined) speakably(noAgentProgram(stationId))
      const owner =
        hostingPort?.declaresSessionLifecycle(stationId) === true
          ? { stationId }
          : undefined
      lease?.assertLive()
      const spawned = {
        displayName: input.displayName,
        ...(input.subtitle === undefined ? {} : { subtitle: input.subtitle }),
        ...(input.refs === undefined ? {} : { refs: input.refs }),
        program,
        ...(lease === undefined ? {} : { guard: () => lease.assertLive() }),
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
        ...(input.conversation.seat === undefined ? {} : { seat: input.conversation.seat }),
        ...(owner === undefined ? {} : { lifecycleOwner: owner }),
        ...(link === undefined ? {} : { link }),
        ...(parent === undefined ? {} : { parent }),
        ...(input.unlisted === undefined ? {} : { unlisted: input.unlisted }),
        keepAlive: input.conversation.keepAlive,
      }
      if (input.begins === "resting") return conversationsOr().spawnRestingInto(stationId, spawned)
      return conversationsOr().spawnInto(stationId, {
        ...spawned,
        by: voice === PERSON ? "person" : "automatic",
        ...(input.conversation.prompt === undefined
          ? {}
          : { prompt: { message: input.conversation.prompt, voice } }),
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
    const lifecycleOwner =
      hostingPort?.declaresSessionLifecycle(stationId) === true
        ? { stationId }
        : undefined
    const neededTerminal = shippedTerminalProgram(terminal)
    if (neededTerminal !== undefined) {
      const missingTerminal = await missingTerminalProgram(neededTerminal, launchPath())
      if (missingTerminal !== undefined) speakably(missingTerminal)
    }
    const id = `sess-${randomId().slice(0, 13)}`
    const token = mintToken()
    const runtimeLaunch = withCredential(launch, token)
    const releaseCleanupCapacity = await terminalRuntime.reserve()
    const { owned, terminalSessionId } = await startAgentTerminalSpawn({
      token,
      identity: { sessionId: id, stationId },
      terminal,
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
          if (!document.stations.some((candidate) => candidate.id === stationId)) {
            speakably(`The station "${stationId}" left the board mid-spawn.`)
          }
          requireStartable(document, parent, stationId, gardenRoleOf)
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
                        callsign: callsignOf(id, takenCallsigns(linked)),
                        displayName,
                        ...(subtitle === undefined ? {} : { subtitle }),
                        ...(refs === undefined ? {} : { refs }),
                        identityRevision: 0,
                        alive: true,
                        machine: machineId,
                        terminal: terminal.id,
                        terminalSessionId,
                        token,
                        launch,
                        card: { station: null, agent: null },
                        asks: [],
                        board: boardOfRole(gardenRoleOf(stationId)),
                        ...(lifecycleOwner === undefined
                          ? {}
                          : { lifecycleOwner }),
                        createdAt: spawnedAt,
                        lastActiveAt: spawnedAt,
                        ...(parent === undefined ? {} : { parentId: parent.id }),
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
    withinStationId: string | undefined,
    lease: MutationLease | undefined,
    options: SessionReviveOptions,
    by: StartedBy,
  ) => {
    requireReviveThen(options)
    const { expectedInputRevision } = options
    requireRevisionShape(expectedInputRevision, "expectedInputRevision")
    if (options.refresh === true && expectedInputRevision === undefined) {
      speakably("Refreshing a conversation requires its current input revision.")
    }
    assertProcessAdmissionOpen()
    const found = requireSession(id)
    requireOwnership(
      id,
      found.stationId,
      withinStationId,
      "a station revives only its own sessions",
    )
    requireExpectedRevision(found.session, expectedInputRevision)
    if (found.session.alive && options.refresh !== true) return
    if (options.refresh === true && found.session.run?.kind !== "conversation") {
      speakably("Only a live conversation can be refreshed.")
    }
    refuseHeldForRemoval(id, "it can be revived")
    if (found.session.run?.kind === "conversation") {
      await conversationsOr().revive(id, {
        by,
        ...programAtHand(found.stationId, found.session.run.program),
        then: options.then,
        ...(options.refresh === true ? { refresh: true } : {}),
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
      const missingTerminal = await missingTerminalProgram(neededTerminal, launchPath())
      if (missingTerminal !== undefined) speakably(missingTerminal)
    }
    const runtimeLaunch = withCredential(recorded, token)
    if (found.session.terminalSessionId !== null) {
      await throughAdapter(
        found.stationId,
        () => adapter.kill(found.session.terminalSessionId!, launchVariables()),
        { lease },
      )
    }
    const releaseCleanupCapacity = await terminalRuntime.reserve()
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
      await owned.retire()
      throw error
    }
  }

  const lifecycleOwnerOf = (stationId: string, session: SessionRecord): string | undefined =>
    hostingPort?.declaresSessionLifecycle(stationId) === true ? stationId : session.lifecycleOwner?.stationId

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
      const unseated = withoutSeat(moving)
      const arriving = hostingPort?.declaresSessionLifecycle(targetStationId) === true
        ? { ...unseated, lifecycleOwner: { stationId: targetStationId } }
        : unseated
      return {
        ...document,
        stations: document.stations.map((station) =>
          station.id === targetStationId
            ? {
                ...station,
                sessions: [
                  ...station.sessions,
                  { ...movedAway(arriving, current.stationId, targetStationId), card: { ...moving.card, station: null } },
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
    void hostingPort?.runArrival(targetStationId, {
      id,
      displayName: found.session.displayName,
      ...(found.session.subtitle === undefined ? {} : { subtitle: found.session.subtitle }),
      ...(found.session.refs === undefined ? {} : { refs: cloneRefs(found.session.refs) }),
      alive: found.session.alive,
    }).catch((error: unknown) =>
      report(`[tend] the arrival of "${id}" in "${targetStationId}" could not run:`, messageOf(error)))
  })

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
        ...movedAway(session, fromStationId, toStationId),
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
      speakably(CREDENTIAL_INVALID)
    }
    requireOwnership(id, found.stationId, withinStationId, words.clause)
    const lifecycleOwner = lifecycleOwnerOf(found.stationId, found.session)
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    refuseHeldForRemoval(id, words.can)
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRemoval(id, reason)
    try {
      if (found.session.run?.kind === "conversation" && found.session.alive) {
        await conversationsOr().rest(id, stopperOf(withinStationId))
      }
      const adapter = adapterFor(found.stationId, found.session.terminal)
      const terminalSessionId = found.session.terminalSessionId
      const expected = incarnationOf(found.session)
      let killedExternally = false
      let removed = found.session
      let closedAsks: readonly SessionAsk[] = []
      if (adapter !== undefined && terminalSessionId !== null) {
        await throughAdapter(
          found.stationId,
          () => adapter.kill(terminalSessionId, launchVariables()),
          {
            lease,
            compensate: async () => markTerminalDead(id, terminalSessionId),
          },
        )
        killedExternally = true
      }
      try {
        if (lifecycleOwner !== undefined) {
          await dispatchRemoval(id, lifecycleOwner, reason, found.session, wordsOfSession(id))
        }
        await writer.write((document: StateDocument) => {
          lease?.assertLive()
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
            speakably(CREDENTIAL_INVALID)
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
          closedAsks = current.session.asks
          removed = withoutSavedCode({ ...current.session, alive: false, asks: reason === "archive" ? asksClosedOnArchive(current.session.asks, stamp()) : current.session.asks })
          const remaining = withoutTendy(document, current.session)
          const stations = remaining.stations.map((candidate) => ({
            ...candidate,
            sessions: candidate.sessions.filter(
              (session) => session.id !== id,
            ),
          }))
          if (reason === "delete") return { ...remaining, stations }
          return {
            ...remaining,
            stations,
            archived: [
              ...document.archived,
              { stationId: current.stationId, session: removed, archivedAt: stamp(), archivedBy: archivedByOf(withinStationId, credentialToken) },
            ],
          }
        })
      } catch (error) {
        if (killedExternally && terminalSessionId !== null) {
          await markTerminalDead(id, terminalSessionId)
        }
        throw error
      }
      stationAsks.closed(closedAsks, ASK_ARCHIVED_WHY)
      if (reason === "delete") {
        await cleanupDeletedArchive(removed)
        pruneAdapterRegistry()
      }
    } finally {
      releaseHold()
    }
  }

  const archivedByOf = (withinStationId: string | undefined, credentialToken: string | undefined): ArchivedBy => {
    if (withinStationId !== undefined) return { kind: "station", stationId: withinStationId }
    if (credentialToken !== undefined) return { kind: "itself" }
    return { kind: "person" }
  }

  const archiveSession = (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ) => removeFromBoard(id, "archive", withinStationId, lease, credentialToken)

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

  const dispatchRestoreHook = (id: string, owner: string, session: SessionRecord): Promise<void> =>
    dispatchLifecycleHook(
      id,
      owner,
      "restore",
      (port) =>
        port.runSessionRestore(owner, {
          id,
          displayName: session.displayName,
          ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
          ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
        }),
      wordsOfSession(id),
    )

  const reprovisionLaunch = async (id: string): Promise<void> => {
    const found = requireSession(id)
    const owner = lifecycleOwnerOf(found.stationId, found.session)
    if (owner === undefined) return
    refuseNestedDispatch(id, owner)
    const releaseHold = holdForRestore(id)
    try {
      await dispatchRestoreHook(id, owner, found.session)
    } finally {
      releaseHold()
    }
  }

  const restoringStationOf = (
    document: StateDocument,
    id: string,
    ownerStationId: string,
    withinStationId: string | undefined,
  ): string => {
    if (withinStationId === undefined || ownerStationId === withinStationId || governsThroughOwner(document, ownerStationId, withinStationId)) {
      return ownerStationId
    }
    if (document.stations.some((station) => station.id === ownerStationId)) {
      return speakably(`The session "${id}" belongs to "${ownerStationId}" — a station restores only its own sessions.`)
    }
    if (hostingPort?.succeedsOf?.(withinStationId).includes(ownerStationId) === true) return withinStationId
    return speakably(`The session "${id}" belongs to "${ownerStationId}", a station that is gone; only a station that declares it succeeds "${ownerStationId}" restores it.`)
  }

  const inheritedBy = (session: SessionRecord, fromStationId: string, toStationId: string): SessionRecord => {
    if (fromStationId === toStationId) return session
    const { lifecycleOwner, ...unseated } = withoutSeat(session)
    const kept = lifecycleOwner === undefined || lifecycleOwner.stationId === fromStationId ? unseated : { ...unseated, lifecycleOwner }
    const owned = hostingPort?.declaresSessionLifecycle(toStationId) === true ? { ...kept, lifecycleOwner: { stationId: toStationId } } : kept
    return { ...movedAway(owned, fromStationId, toStationId), card: { ...session.card, station: null } }
  }

  const requireSuccessorHome = (id: string, session: SessionRecord, fromStationId: string, toStationId: string): void => {
    if (fromStationId === toStationId) return
    const facts = hostingPort?.declaredFacts(toStationId)
    if (facts === undefined) speakably(`The station "${toStationId}" is not running.`)
    requireLikeHomes(id, session, toStationId, facts)
  }

  const restoreSession = async (
    id: string,
    withinStationId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    refuseHeldForRemoval(id, "it can be restored")
    const entry = archivedEntryOf(writer.current(), id)
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    const expected = incarnationOf(entry.session)
    const destination = restoringStationOf(writer.current(), id, entry.stationId, withinStationId)
    requireSuccessorHome(id, entry.session, entry.stationId, destination)
    const arriving = inheritedBy(entry.session, entry.stationId, destination)
    const lifecycleOwner = lifecycleOwnerOf(destination, arriving)
    if (lifecycleOwner !== undefined) refuseNestedDispatch(id, lifecycleOwner)
    const releaseHold =
      lifecycleOwner === undefined ? () => {} : holdForRestore(id)
    try {
      if (lifecycleOwner !== undefined) {
        requireRestorableBoard(writer.current(), id, destination)
        await dispatchRestoreHook(id, lifecycleOwner, arriving)
      }
      const grantStore = options.grantStore
      if (destination !== entry.stationId && grantStore !== undefined) {
        await withGrantTransition(id, () => grantStore.revokeSession({ issuer: entry.stationId, sessionId: id }))
      }
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        refuseHeldForRemoval(id, "it can be restored")
        const committed = archivedEntryOf(document, id)
        if (committed === undefined) {
          speakably(`The session "${id}" is not in the archive.`)
        }
        if (!isIncarnation(committed.session, expected)) {
          speakably(`The session "${id}" is not in the archive.`)
        }
        const landing = restoringStationOf(document, id, committed.stationId, withinStationId)
        if (landing !== destination) speakably(`The session "${id}" changed owners mid-restore; restore it again.`)
        requireRestorableBoard(document, id, landing)
        requireSuccessorHome(id, committed.session, committed.stationId, landing)
        const restored = { ...inheritedBy(committed.session, committed.stationId, landing), alive: false }
        return {
          ...document,
          stations: document.stations.map((candidate) =>
            candidate.id === landing
              ? { ...candidate, sessions: [...candidate.sessions, restored] }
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
      await new Promise<void>((settle) => {
        timers.setTimeout(() => settle(), ARCHIVE_CLEANUP_RETRY_MS)
      })
    }
    try {
      await sweep()
    } catch (error: unknown) {
      report(
        `[tend] resource cleanup for deleted archive "${session.id}" failed twice:`,
        error,
      )
    }
  }

  type ArchivedEntry = StateDocument["archived"][number]

  const archiveDeleteRefusalOf = (
    document: StateDocument,
    entry: ArchivedEntry,
    words: SessionWords,
  ): string | undefined => {
    const { id } = entry.session
    const owner = lifecycleOwnerOf(entry.stationId, entry.session)
    if (liveSessionIn(document, id) !== undefined) return `${words.subject} is still on the board.`
    return heldForRestoreRefusal(id, words) ??
      heldForRemovalRefusal(id, "it can be deleted", words) ??
      (owner === undefined ? undefined : nestedDispatchRefusal(id, owner, words)) ??
      (entry.session.run?.kind === "conversation" && conversationCustody === undefined
        ? "Conversations are not available on this daemon."
        : undefined)
  }

  const deleteOneArchive = async (
    id: string,
    withinStationId: string | undefined,
    lease: MutationLease | undefined,
  ): Promise<void> => {
    const archivedEntry = (document: StateDocument) => {
      if (liveSessionIn(document, id) !== undefined) {
        speakably(`The session "${id}" returned to the board mid-delete; delete it again.`)
      }
      const entry = archivedEntryOf(document, id)
      if (entry === undefined) speakably(`The session "${id}" is not in the archive.`)
      requireOwnership(id, entry.stationId, withinStationId,
        "a station deletes only its own archived sessions")
      return entry
    }
    lease?.assertLive()
    const read = writer.current()
    const entry = archivedEntry(read)
    refuseWith(archiveDeleteRefusalOf(read, entry, wordsOfSession(id)))
    const owner = lifecycleOwnerOf(entry.stationId, entry.session)
    const release = holdForRemoval(id, "delete")
    try {
      if (owner !== undefined) {
        lease?.assertLive()
        await dispatchRemoval(id, owner, "delete", entry.session, wordsOfSession(id))
      }
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        const current = archivedEntry(document)
        if (current.session.token !== entry.session.token) {
          speakably(`The session "${id}" is not in the archive.`)
        }
        return {
          ...document,
          archived: document.archived.filter(candidate => candidate !== current),
        }
      })
      await cleanupDeletedArchive(entry.session)
      pruneAdapterRegistry()
    } finally {
      release()
    }
  }

  const releaseForDelete = async (entry: ArchivedEntry): Promise<string | undefined> => {
    const owner = lifecycleOwnerOf(entry.stationId, entry.session)
    if (owner === undefined) return undefined
    try {
      await dispatchRemoval(entry.session.id, owner, "delete", entry.session, LISTED_SESSION)
      return undefined
    } catch (error: unknown) {
      return messageOf(error)
    }
  }

  const deleteArchivedSessions = async (
    withinStationId: string | undefined,
    lease: MutationLease | undefined,
  ): Promise<DeleteArchivedAnswer> => {
    lease?.assertLive()
    const inReach = (entry: ArchivedEntry) =>
      withinStationId === undefined || entry.stationId === withinStationId
    const read = writer.current()
    const seen = new Set(read.archived.map(entry => entry.session.id))
    const refusals = new Map<string, string>()
    const attempts: ArchivedEntry[] = []
    let alreadyDeleting = 0
    for (const entry of read.archived.filter(inReach)) {
      const reason = archiveDeleteRefusalOf(read, entry, LISTED_SESSION)
      if (heldForRemoval.get(entry.session.id) === "delete") alreadyDeleting += 1
      else if (reason === undefined) attempts.push(entry)
      else refusals.set(entry.session.id, reason)
    }
    const releases = attempts.map(entry => holdForRemoval(entry.session.id, "delete"))
    try {
      const outcomes = await Promise.all(attempts.map(async entry =>
        ({ entry, reason: await releaseForDelete(entry) })))
      const approved = new Map<string, string>()
      for (const { entry, reason } of outcomes) {
        if (reason === undefined) approved.set(entry.session.id, entry.session.token)
        else refusals.set(entry.session.id, reason)
      }
      let deleted: ArchivedEntry[] = []
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        deleted = document.archived.filter(entry => {
          const { id } = entry.session
          if (!inReach(entry) || liveSessionIn(document, id) !== undefined) return false
          if (approved.has(id)) return approved.get(id) === entry.session.token
          return !seen.has(id) &&
            lifecycleOwnerOf(entry.stationId, entry.session) === undefined &&
            archiveDeleteRefusalOf(document, entry, LISTED_SESSION) === undefined
        })
        const removed = new Set(deleted)
        return {
          ...document,
          archived: document.archived.filter(entry => !removed.has(entry)),
        }
      })
      const deletedIds = new Set(deleted.map(entry => entry.session.id))
      for (const id of approved.keys()) {
        if (!deletedIds.has(id)) refusals.set(id, "It changed mid-delete; delete it again.")
      }
      await Promise.all(deleted.map(entry => cleanupDeletedArchive(entry.session)))
      pruneAdapterRegistry()
      const refused = read.archived.flatMap(({ session }) => {
        const reason = refusals.get(session.id)
        return reason === undefined
          ? []
          : [{ id: session.id, title: session.displayName.length > 0 ? session.displayName : session.id, reason }]
      })
      return { deleted: deleted.length, alreadyDeleting, refused }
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
    await deleteOneArchive(id, withinStationId, lease)
  }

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
    rename: SessionRename,
    withinStationId?: string,
    lease?: MutationLease,
  ) => {
    const decoded = decodeTendToolInput("sessions.rename", { id, ...rename }) as SessionRename
    const expected = decoded.expectedIdentityRevision
    requireRevisionShape(expected, "expectedIdentityRevision")
    const applyIdentity = identityPatchOf(decoded)
    await patchOwnedSession(id, withinStationId, lease, {
      clause: "a station renames only its own sessions",
      departed: `The session "${id}" left the board mid-rename.`,
    }, (session) => {
      if (session.identityRevision !== expected) throw new IdentityRevisionMoved(id, expected, identityAt(session))
      return { ...applyIdentity(session), identityRevision: expected + 1 }
    })
  }

  const restSession = async (id: string, withinStationId?: string, lease?: MutationLease): Promise<void> => {
    requireOwnedConversation(id, withinStationId, "a station rests only its own sessions")
    lease?.assertLive()
    await conversationsOr().rest(id, stopperOf(withinStationId))
  }

  const showSession = (id: string, withinStationId?: string, lease?: MutationLease) =>
    patchOwnedSession(id, withinStationId, lease, {
      clause: "a station shows only its own sessions",
      departed: `The session "${id}" left the board before it was shown.`,
    }, (session) => {
      if (session.unlisted !== true) return session
      const { unlisted: _, ...listed } = session
      return listed
    })

  const keepSessionAlive = async (id: string, keepAlive: boolean, withinStationId?: string, lease?: MutationLease): Promise<void> => {
    decodeTendToolInput("sessions.keepAlive", { id, keepAlive })
    requireOwnedConversation(id, withinStationId, "a station keeps alive only its own sessions")
    lease?.assertLive()
    await conversationsOr().keepAlive(id, keepAlive)
  }

  const pinSession = async (input: SessionPinInput, withinStationId?: string, lease?: MutationLease): Promise<void> => {
    decodeTendToolInput("sessions.pin", input)
    requireOwnedConversation(input.id, withinStationId, "a station pins only its own sessions")
    lease?.assertLive()
    await conversationsOr().pin(input.id, input.ladder, withinStationId === undefined ? { kind: "person" } : { kind: "station", station: withinStationId })
  }

  const unpinSession = async (id: string, withinStationId?: string, lease?: MutationLease): Promise<void> => {
    decodeTendToolInput("sessions.unpin", { id })
    requireOwnedConversation(id, withinStationId, "a station unpins only its own sessions")
    lease?.assertLive()
    await conversationsOr().unpin(id)
  }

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

  let sessionFiles: Pick<SessionFiles, "kindOf"> | undefined
  const revealSession = async (
    id: string,
    what: SessionRevealInput,
    withinStationId?: string,
    lease?: MutationLease,
    credentialToken?: string,
  ): Promise<void> => {
    const target = revealTargetOf(what as Parameters<typeof revealTargetOf>[0], (detail) => speakably(`${detail}.`))
    const found = requireSession(id)
    if (credentialToken !== undefined && found.session.token !== credentialToken) {
      speakably(CREDENTIAL_INVALID)
    }
    requireOwnership(id, found.stationId, withinStationId, "a station reveals only on its own sessions' desks")
    if (target.kind === "file") {
      if (sessionFiles === undefined) speakably("This daemon does not read session files.")
      const kind = await sessionFiles.kindOf(id, target.path)
      if (kind === "missing") speakably(`There is no file "${target.path}" in the session's working folder.`)
      if (kind === "folder") speakably(`"${target.path}" is a folder; reveal a file in it.`)
    }
    await patchOwnedSession(id, withinStationId, lease, {
      clause: "a station reveals only on its own sessions' desks",
      departed: `The session "${id}" left the board before it revealed anything.`,
    }, (session) => {
      if (target.kind === "board") {
        const boards = session.run?.kind === "conversation" ? session.run.boards ?? {} : {}
        const board = boards[target.board]
        if (board === undefined) {
          const held = Object.keys(boards)
          speakably(`This session has no board "${target.board}"${held.length === 0 ? "" : `; its boards are ${held.join(", ")}`}.`)
        }
        if (target.shape !== null && !board.shapes.some((shape) => shape.id === target.shape)) {
          speakably(`The board "${target.board}" has no shape "${target.shape}".`)
        }
        if (target.element !== null) {
          const shape = board.shapes.find((candidate) => candidate.id === target.shape)
          if (shape?.kind !== "html") {
            speakably(`The shape "${target.shape}" is not a doc; an element is named inside an html shape.`)
          }
          if (!pageIds(shape.html).has(target.element)) {
            speakably(`The doc "${target.shape}" has no element "${target.element}".`)
          }
        }
      }
      return { ...session, reveal: { nonce: (session.reveal?.nonce ?? 0) + 1, target } }
    })
  }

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
      const program = agent?.program ?? station.agent
      if (agent !== undefined && program !== undefined && (agent.program !== undefined || agent.model !== undefined)) {
        refuseOverCap(stationId, { ...agent, program })
      }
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
      speakably(CREDENTIAL_INVALID)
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
        speakably(CREDENTIAL_INVALID)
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
        if (adapter === undefined) {
          return { stationId, session, sawAdapter: false } as const
        }
        try {
          const alive = await terminalRuntime.call(() =>
            adapter.alive(session.terminalSessionId!, launchVariables()),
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
    for (const station of document.stations) {
      const summary = summaries.get(station.id)!
      if (summary.firstFailure !== undefined) {
        await narrateAdapter(station.id, summary.firstFailure)
      } else if (summary.sawAdapter) {
        await narrateAdapter(station.id, null)
      }
    }
  }

  const waitForPoll = Effect.async<void>(resume => {
    const timer = timers.setTimeout(() => resume(Effect.void), ALIVE_POLL_MS)
    return Effect.sync(() => timers.clearTimeout(timer))
  })
  const owned = (run: () => Promise<void>) => Effect.async<void, unknown>(resume => {
    const running = run()
    void running.then(() => resume(Effect.void), error => resume(Effect.fail(error)))
    return Effect.promise(() => running)
  })
  const ownedPoll = owned(pollOnce)
  const ownedAsksReconcile = Effect.catchAll(owned(() => asksWidget.keepAll()), error => Effect.sync(() => {
    report("[tend] the questions widget could not be drawn at start:", error)
  }))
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
        return { sessionId: session.id, stationId: station.id, callsign: session.callsign }
      }
    }
    return undefined
  }

  mailDelivery.start()

  const ownSessionsOf = (document: StateDocument, stationId: string): SessionRecord[] => [
    ...document.stations
      .filter((station) => station.id === stationId || governsThroughOwner(document, station.id, stationId))
      .flatMap((station) => station.sessions),
    ...document.archived.filter((entry) => entry.stationId === stationId).map((entry) => entry.session),
  ]

  const peerRefOf = (ref: unknown): SessionPeerRef =>
    decodeTendToolInput("sessions.peers", { ref }).ref as SessionPeerRef

  const peers: SessionPeers = {
    list: (ref, readerId) => peersOf(writer.current(), ref, { kind: "agent", sessionId: readerId }),
    mailAmong: (input, readerId) => mailAmongOf(writer.current(), input, { kind: "agent", sessionId: readerId }),
    transcript: (input, readerId, by, signal) => conversationTranscript(input, peerConversationOf(readerId), signal, by),
    refsOf: (sessionId) => everySession(writer.current()).find((session) => session.id === sessionId)?.refs ?? [],
  }

  return {
    mail,
    gardens,
    gardenRoleOf,
    peers,
    requests,
    mailDelivery,
    boards,
    code: createSessionCode({ writer, clock: options.clock }),
    boardComments,
    presence,
    captures,
    verbsFor: (stationId, lease): SessionVerbs => ({
      peers: async (ref) => {
        const document = writer.current()
        return peersOf(document, peerRefOf(ref), { kind: "station", stationId, own: ownSessionsOf(document, stationId) })
      },
      mailAmong: async (input) => {
        const decoded = decodeTendToolInput("sessions.mailAmong", input) as SessionMailAmongInput
        const document = writer.current()
        return mailAmongOf(document, decoded, { kind: "station", stationId, own: ownSessionsOf(document, stationId) })
      },
      send: (input, running) =>
        mail.send(input, { kind: "station", stationId, running }, lease),
      relay: (input, running) =>
        mail.relay(input, { kind: "station", stationId, running }, lease),
      patchBoard: (input) =>
        boards.patch(input, { kind: "station", stationId }, lease),
      readBoard: (input) => boards.read(input, { kind: "station", stationId }),
      boardComments: {
        list: (input) => boardComments.list(input ?? {}, { kind: "station", stationId }),
        draft: (input) => boardComments.draft(input, { kind: "station", stationId }, lease),
        send: (input) => boardComments.send(input, { kind: "station", stationId }, lease),
        reply: (input) => boardComments.reply(input, { kind: "station", stationId }, lease),
        resolve: (input) => boardComments.resolve(input, { kind: "station", stationId }, lease),
        clearResolved: (input) => boardComments.clearResolved(input, { kind: "station", stationId }, lease),
        delete: (input) => boardComments.delete(input, { kind: "station", stationId }, lease),
      },
      messages: (input) =>
        mail.messages(input ?? {}, { kind: "station", stationId }),
      withdrawMail: (input) => {
        lease?.assertLive()
        return mail.withdraw(input, stationId)
      },
      await: (input, awaitOptions) =>
        mail.await(input, { kind: "station", stationId }, awaitOptions),
      openRequest: (input) => requests.open(input, { kind: "station", stationId }, lease),
      progressRequest: (input) => requests.progress(input, { kind: "station", stationId }, lease),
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
      permissionChecks: (input) => stationPermissionChecks(stationId, input),
      allowOnce: (input) => stationAllowOnce(stationId, input),
      judgeCommand: (input) => stationJudgeCommand(stationId, input),
      spawn: (input) => spawnInto(stationId, input, spokenByStation(stationId), lease),
      revive: (id, options) => reviveSession(id, stationId, lease, options, "automatic"),
      move: (id, targetStationId) =>
        moveSession(id, targetStationId, stationId, lease),
      adopt: (input) => gardens.adopt(input, { kind: "station", stationId }),
      gardenBoards: {
        read: async (input) => gardens.boards.read(input),
        propose: (input) => gardens.boards.propose(input, { kind: "station", stationId }),
        drop: (input) => gardens.boards.drop(input, { kind: "station", stationId }),
      },
      archive: (id) => archiveSession(id, stationId, lease),
      restore: (id) => restoreSession(id, stationId, lease),
      delete: (id) => deleteSession(id, stationId, lease),
      deleteArchived: () => deleteArchivedSessions(stationId, lease),
      rename: (id, identity) =>
        renameSession(id, identity, stationId, lease),
      identity: async (id) => {
        const found = requireSession(id)
        requireOwnership(id, found.stationId, stationId, "a station reads only its own sessions' identity")
        return identityAt(found.session)
      },
      show: (id) => showSession(id, stationId, lease),
      keepAlive: (id, keepAlive) => keepSessionAlive(id, keepAlive, stationId, lease),
      pin: (input) => pinSession(input, stationId, lease),
      unpin: (id) => unpinSession(id, stationId, lease),
      rest: (id) => restSession(id, stationId, lease),
      draw: (id, card) =>
        drawCard(id, card, "station", stationId, lease),
      reveal: (id, what) => revealSession(id, what, stationId, lease),
      ask: async (id, input) => {
        lease?.assertLive()
        requireOwnership(id, requireSession(id).stationId, stationId, "a station asks only on its own sessions' boards")
        return asks.raise(id, { kind: "station", stationId }, askInputOf(input as unknown as Record<string, unknown>, (detail) => speakably(detail)))
      },
      askForStation: async (id, input) => {
        lease?.assertLive()
        requireOwnership(id, requireSession(id).stationId, stationId, "a station asks only on its own sessions' boards")
        return stationAsks.raise(id, stationId, input, () => isLive(lease))
      },
      withdrawAsk: async (id, input) => {
        lease?.assertLive()
        requireOwnership(id, requireSession(id).stationId, stationId, "a station withdraws only its own asks")
        const open = requireSession(id).session.asks.filter((ask) => ask.id === input.ask)
        await asks.withdraw(id, input.ask, { kind: "station", stationId }, input.why, input.answeredElsewhere ?? null)
        stationAsks.closed(open, input.why)
      },
      answerAsk: async (id, input) => {
        lease?.assertLive()
        if (input.by.kind !== "session") speakably(ASK_PERSON_ONLY)
        requireOwnership(id, requireSession(id).stationId, stationId, "a station answers only on its own sessions' boards")
        await requireAnswerer(stationId, input.by.sessionId, id)
        await asks.answer(id, input.ask, input.values, { kind: "session", sessionId: input.by.sessionId, name: requireSession(input.by.sessionId).session.displayName })
      },
      prompt: (input, running) => conversationPrompt(input, "continue", stationPromptVoiceOf(input, stationId, running), stationId),
      draft: (input) => conversationDraft(input, stationId),
      fork: (input) => conversationFork(input, stationId),
      restart: (id) => conversationRestart(id, stationId, lease),
      abort: (id) => conversationAbort(id, stationId),
      withdraw: (input) => conversationWithdraw(input, stationId),
      recall: (input) => conversationRecall(input, stationId),
      steer: (input) => conversationSteer(input, stationId),
      respond: (input) => conversationRespond(input, stationId),
      configure: (input) => conversationConfigure(input, stationId, lease),
      transcript: ((input: ConversationTranscriptInput) => conversationTranscript(input, ownedConversationWithin(stationId), undefined, "station")) as ConversationTranscriptReader,
      agentInfo: (input) => conversationAgentInfo(input, stationId),
      programs: (input) => conversationPrograms(input, stationId),
      models: (input) => stationModels(input, stationId),
      landing: (input) => stationLanding(input, stationId),
      ladder: (input) => stationLadder(input, stationId),
    }),
    userVerbs: (): UserSessionVerbs => ({
      permissionChecks,
      allowOnce,
      switchChecks,
      spawnInto: (stationId, input) => spawnInto(stationId, input, PERSON),
      landing: (input) => stationLanding(input),
      ladder: (input) => stationLadder(input),
      revive: (id, options) => reviveSession(id, undefined, undefined, options, "person"),
      reviveForTend: (id, options) => reviveSession(id, undefined, undefined, options, "automatic"),
      move: (id, stationId) => moveSession(id, stationId),
      archive: (id) => archiveSession(id),
      restore: (id) => restoreSession(id),
      delete: (id) => deleteSession(id),
      deleteArchived: () => deleteArchivedSessions(undefined, undefined),
      rename: (id, identity) => renameSession(id, identity),
      show: (id) => showSession(id),
      keepAlive: (id, keepAlive) => keepSessionAlive(id, keepAlive),
      pin: (input) => pinSession(input),
      unpin: (id) => unpinSession(id),
      rest: (id) => restSession(id),
      desk: (id, desk) => rememberDesk(id, desk),
      draw: (id, card) => drawCard(id, card, "station"),
      reveal: (id, what) => revealSession(id, what),
      answerAsk: async (id, input) => {
        if (input.source.kind === "widget") await asksWidget.assertTends(id, input.source.board, input.source.revision)
        await asks.answer(id, input.ask, input.values, { kind: "person" })
      },
      askOpen: async (id, ask, field) => {
        if (field === null) {
          const asked = requireSession(id).session.asks.find((candidate) => candidate.id === ask) ?? speakably(ASK_NO_PAGE)
          return askHandlers[asked.raisedBy.kind].open(id, asked)
        }
        const file = requireSession(id).session.asks.find((candidate) => candidate.id === ask)?.files?.[field] ?? speakably(ASK_NO_TEXT)
        return { file: { machine: file.machine, path: await askTexts.pathOf(file) } }
      },
      prompt: (input) => conversationPrompt(input, "words", PERSON),
      draft: (input) => conversationDraft(input),
      fork: (input) => conversationFork(input),
      restart: (id) => conversationRestart(id),
      abort: (id) => conversationAbort(id),
      withdraw: (input) => conversationWithdraw(input),
      recall: (input) => conversationRecall(input),
      steer: (input) => conversationSteer(input),
      respond: (input) => conversationRespond(input),
      configure: (input) => conversationConfigure(input),
      configureStationDefaults: (stationId, change) =>
        configureStationDefaults(stationId, change),
      transcript: ((input: ConversationTranscriptInput, signal?: AbortSignal, by: PageReader = "app") => conversationTranscript(input, anyOwnedConversation, signal, by)) as SignalledTranscriptReader,
      agentInfo: (input) => conversationAgentInfo(input),
      programs: (input) => conversationPrograms(input),
      models: (input, requesterSessionId) => stationModels(input, undefined, requesterSessionId),
      stationPrograms: (input) => stationPrograms(input),
      stationAgents,
      archived: (known) => {
        const index = archiveIndexOf(writer.current().archived)
        return known === index.revision
          ? { unchanged: true, revision: index.revision }
          : { sessions: index.entries, revision: index.revision }
      },
    }),
    moveAll: moveAllSessions,
    resolveAgent,
    sessionIdOf: (reference) => sessionIdOfReference(writer.current(), reference),
    launchFolderOf: (sessionId) => {
      const session = writer.current().stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === sessionId)
      return session === undefined ? undefined : session.launch.cwd ?? null
    },
    callsignOf: (sessionId) => {
      const document = writer.current()
      return everySession(document)
        .find((candidate) => candidate.id === sessionId)?.callsign
    },
    resolveGrant: resolveCurrentGrant,
    ensureAgentCapabilities,
    toolSurfaceOf,
    prepareAgentMail,
    admitGrantedCall,
    checkGrantedCall,
    gate,
    reprovisionLaunch,
    personPrompted: (sessionId, words) => {
      const owner = writer.current().stations.find((station) => station.sessions.some((session) => session.id === sessionId))
      const session = owner?.sessions.find((candidate) => candidate.id === sessionId)
      if (owner === undefined || session === undefined || hostingPort === undefined) return
      void hostingPort.runPrompted(owner.id, { session: capabilitySummary(sessionId, session), words }).catch((error: unknown) => report(`[tend] "${owner.id}" could not hear the prompt to "${sessionId}":`, messageOf(error)))
    },
    judgeProgramCall,
    judgeTendTool,
    noteToolsListed,
    noteActionsListed,
    subscribeRelists: (listener) => {
      if (!scope.accepting) return () => {}
      relistListeners.add(listener)
      return () => { relistListeners.delete(listener) }
    },
    noteBridgeClosed,
    whenToolsListed,
    judgeMappedCall: (sessionId, door, call) => judgeMappedCall(sessionId, door, call, call.subject, null, null, null),
    recordPersonCall,
    readStationCalls,
    agentGrants,
    agentReach,
    resolveStartingAgent: (token) => startingAgents.get(token)?.identity,
    subscribeToolChanges: (listener) => {
      if (!scope.accepting) return () => {}
      toolChangeListeners.add(listener)
      return () => { toolChangeListeners.delete(listener) }
    },
    conversationStartingAgentLifecycle: {
      begin: beginStartingAgent,
      beginCommit: beginStartingAgentCommit,
      settle: settleStartingAgent,
    },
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
      reveal: (what) => revealSession(sessionId, what, undefined, undefined, token),
      compact: async (keep) => {
        if (requireSession(sessionId).session.token !== token) speakably(CREDENTIAL_INVALID)
        await conversationsOr().compactAtTurnEnd(sessionId, keep)
      },
      ask: async (input) => {
        if (requireSession(sessionId).session.token !== token) speakably(CREDENTIAL_INVALID)
        return asks.askAsAgent(sessionId, input)
      },
      withdrawAsk: async (input) => {
        const caller = requireSession(sessionId).session
        if (caller.token !== token) speakably(CREDENTIAL_INVALID)
        const answeredElsewhere = input.answeredElsewhere ?? null
        if (caller.asks.some((ask) => ask.id === input.ask)) {
          await asks.withdraw(sessionId, input.ask, { kind: "agent" }, input.why, answeredElsewhere)
          return
        }
        const holder = writer.current().stations.flatMap((station) => station.sessions).find((session) => session.asks.some((ask) => ask.id === input.ask))
        if (holder === undefined) speakably("That question is no longer open.")
        await asks.closeBy(holder.id, input.ask, { sessionId, callsign: caller.callsign }, input.why, answeredElsewhere)
      },
    }),
    wireFiles: (files) => {
      sessionFiles = files
    },
    wireHeavyCommands: (heavy) => {
      heavyCommands = heavy
    },
    wireMachineFiles: (files) => {
      askTexts = machineAskTexts(files, randomId)
    },
    wireHosting: (port) => {
      hostingPort = port
    },
    wireTendiesElsewhere: (seen) => {
      tendiesElsewhere = seen
    },
    wireConversations: (custody) => {
      conversationCustody = custody
      mailDelivery.recheck()
    },
    wireAccounts: (accounts) => {
      signInAccounts = accounts
    },
    signedOut: (notice) => signIns.raise(notice),
    startFailed: (notice) => startFailedAsks.raise(notice),
    accountSignedIn: (program, account) => signIns.accountSignedIn(program, account),
    accountSignedOut: (program, account) => signIns.accountSignedOut(program, account),
    accountRemoved: (program, account) => signIns.accountRemoved(program, account),
    reconcileSignIns: () => signIns.reconcile(),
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
      polling.runFork(ownedAsksReconcile)
      polling.runFork(pollLoop)
    },
    stop: () => scope.close(),
  }
}
