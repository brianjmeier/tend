import { decodeBoardCommentHistory, type BoardCommentHistory } from "../../../../packages/boards/src/board-comments"
import { cloneStationDefaults, cloneComposer, sameVisibleStation, type FrameCondition, type ConversationSummary, type WireStationDefaults, type StationActionFacts, type ComposerRecord, type WireConversationSummary, type WireSession, type WireStation, type WireMachinePin, type WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"
import { IDENTITY_REVISION_MOVED } from "../../../../packages/tend/src/identity-revision"
import { decodeIdentityRevisionMoved, wireOfIdentityRevisionMoved, type IdentityRevisionMovedWire } from "../../../../packages/protocol/src/identity-revision-wire"
import type { MachineFailureWire } from "../machines/machine-failures"
export { cloneStationDefaults, cloneComposer, sameVisibleStation } from "../../../../packages/protocol/src/board-snapshot"
export type { FrameCondition, ConversationSummary, WireStationDefaults, StationActionFacts, ComposerRecord, WireConversationSummary, WireSession, WireStation, WireMachinePin, WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"

import { normalize } from "node:path"
import { CONNECTION_FAILURE_REASONS } from "../../../../packages/protocol/src/connection-state"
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
  movedLineOf,
  refusedLineOf,
  PROGRAM_LABEL_MAX,
  type ConversationAsk,
  type ConversationInterruption,
  type ConversationStatus,
  type FrameKind,
  type WireRequestCounts,
  type WireSessionRef,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { CONTENT_FILTERED, MAIL_MAX_TAGS, SEND_DELIVERIES, MESSAGE_TAG, REQUEST_ID_PATTERN, REQUEST_KIND_PATTERN, REQUEST_PROGRESS_MAX_LENGTH, isRequestProgressNote, LINE_BREAK, type MessageMeta, type MessageParty, type SendWhen, type StationRequestOutcome, type MessageAuthor, type SessionMessage, type AgentChoice, type AgentModel, type AgentOverride, type AgentLadder, type AgentRelease, type AgentPermissions, type McpServers, type AgentProgram, type ConversationItem, type ProviderRefusal, type HandoffPrompt, type UsageLimit } from "../../../../packages/tend/src/index"
import { decodeUploadedFileOf as decodeUploadedFile, decodeUsageLimit } from "../../../../packages/protocol/src/conversation-wire"
import { decodeAgentChoice, decodeAgentModel, decodeAgentOverride, decodeAgentLadders, decodeAgentRelease, decodeAgentPermissions, decodeAgentMcpServers, decodeAgentWait, decodeMemoryHold, decodeTurnEnd, decodeDeclaredAgent, decodeLaunchPreview, decodeConversationAsk, decodeProgramFace, decodeSessionRefs, decoderWith } from "../../../../packages/protocol/src/decode"
import { decodeProxiedServers, type ProxiedServer } from "../../../../packages/protocol/src/proxied-servers"
import { SHIPPED_AGENT_CATALOG } from "../../../../packages/tend/src/agents"
import { combinedSkillNames, validStoredSkills, type StoredSkills } from "../../../../packages/tend/src/skills"
import { emptyRecord } from "./state-records"
import { decodeSavedCodeShelf, type SavedCodeShelf } from "../../../../packages/tend/src/saved-code"
import { decodeSessionRevealed, type SessionRevealed } from "../../../../packages/protocol/src/session-reveal"
import { askCountsOf, decodeSessionAsks, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import type { Said, SentTurn } from "../../../../packages/protocol/src/conversation-pages"
import { cloneHomeGarden, decodeHomeGarden, type WireHomeGarden } from "../../../../packages/protocol/src/garden-home"
import { decodeRoles } from "../../../../packages/protocol/src/garden-tree"
import { cloneGardenBoard, decodeGardenBoard, type GardenBoard } from "../../../../packages/protocol/src/garden-board"
import { STARTER_BOARD_NAMES, starterBoard, type StarterBoardName } from "../../../../packages/protocol/src/garden-starter-boards"
import { everyTendy, tendiesOfRole, withTendy } from "./tendies"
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


export type LaunchRecord = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

export type ConfiguredAgentLaunchRecord = {
  kind: "configured-agent"
  cwd?: string
  env?: Record<string, string>
  skills?: StoredSkills
}

export type SessionLaunch = LaunchRecord | ConfiguredAgentLaunchRecord

export const isConfiguredAgentLaunch = (
  launch: SessionLaunch,
): launch is ConfiguredAgentLaunchRecord => "kind" in launch && launch.kind === "configured-agent"

export type PromptRequestRecord = { key: string; digest: string }

export const PROMPT_REQUESTS_KEPT = 64

export type MailboxRecord = {
  revision: number
  bytes: number
  spoken: number
  messages: SessionMessage[]
  /** Spoken messages the kept tail let go, newest last and bounded: each
   *  one's id and a fingerprint of what was sent, so a send repeated under
   *  its key stays a no-op after its message went, and one with other words
   *  is still refused. */
  forgotten?: ForgottenSend[]
}

export type ForgottenSend = { id: string; send: string }

export type ConversationConfigured = {
  model?: AgentModel
  thinkingLevel?: string
  settings?: Readonly<Record<string, string>>
  account?: string
}

export const TRANSCRIPT_MAX_ROWS = 50_000
export const TRANSCRIPT_MAX_BYTES = 64 * 1024 * 1024

export type ConversationHandoffLifecycle = "pending" | "sending" | "sent"

/** A row of carried history. It keeps who said it, stamped where it was
 *  said, since the records that told live with the history it came from. */
export type ConversationPrefixRow = {
  readonly item: ConversationItem
  readonly cursor?: string
  readonly turn?: SentTurn
  readonly said?: Said
}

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

export const PLAIN_FILENAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/

const CONVERSATION_HANDOFF_NONCE = /^[a-f0-9]{16,64}$/

export type TerminalRunRecord = { kind: "terminal" }

export const TRANSCRIPT_ROOTS_MAX = 8
export const TRANSCRIPT_ROOT_MAX_BYTES = 4096
export const TRANSCRIPT_IDENTITY_MAX_DIGITS = 20

export type TranscriptRootDescriptor =
  | { readonly kind: "owned"; readonly relative: string }
  | {
      readonly kind: "external"
      readonly anchor: string
      readonly device: string
      readonly inode: string
      readonly relative: string
    }

export type TranscriptAccessRecord = {
  readonly epoch: number
  readonly roots: readonly TranscriptRootDescriptor[]
}

/** The ladder a conversation walks back up whenever a higher rung frees. */
export type ConversationHome = { readonly kind: "ladder" }

/** Who pinned a conversation: the person, or a station's code on an agent's
 *  call to an action that station declares. */
export type ConversationPinnedBy = { readonly kind: "person" } | { readonly kind: "station"; readonly station: string }

/** The named ladder a conversation walks instead of its station's, until it
 *  is unpinned. */
export type ConversationPin = { readonly ladder: string; readonly by: ConversationPinnedBy; readonly at: string }

/** Where a conversation left from and until when, as the lane says it;
 *  a refusal's move also names the route it goes back to on the next prompt. */
export type ConversationLeftFrom = {
  choice: AgentChoice
  window: string
  resetsAt: string
  refusal?: ProviderRefusal
}

/** A conversation held until an agent on its ladder can take it again,
 *  and the prompt that agent refused, sent again when it wakes. */
export type ConversationHeld = {
  readonly limit: UsageLimit
  readonly until: string | null
  readonly failedPrompt: HandoffPrompt | null
}

/** A compaction the conversation's agent asked for, with the note it keeps;
 *  it runs once the conversation rests, wherever it stands then. */
export type ConversationCompactionAsk = { readonly keep: string }

export type ConversationRest =
  | { readonly kind: "none" }
  | { readonly kind: "released" }
  | { readonly kind: "failed-start"; readonly reason: string }

export const NOT_RESTING: ConversationRest = { kind: "none" }

export type ConversationRunRecord = {
  kind: "conversation"
  program: string
  programLabel?: string
  programIcon?: string
  stateDir?: string
  sessionFile?: string
  resume?: unknown
  files?: Readonly<Record<string, string>>
  skills?: StoredSkills
  summary: ConversationSummary
  keepAlive: boolean
  draft?: string
  sent?: readonly string[]
  configured?: ConversationConfigured
  home?: ConversationHome
  pinned?: ConversationPin
  seat?: string
  leftFrom?: ConversationLeftFrom
  held?: ConversationHeld
  compaction?: ConversationCompactionAsk
  retired?: readonly string[]
  handoff?: ConversationHandoffRecord
  transcriptAccess?: TranscriptAccessRecord
  boards?: BoardsRecord
  boardCommentHistory?: BoardCommentHistory
  archivedBoards?: ClosedBoardsRecord
  boardViewers?: BoardViewersRecord
  savedCode?: SavedCodeShelf
  rest: ConversationRest
  interruptedTurn?: ConversationInterruption
}

export type RunRecord = TerminalRunRecord | ConversationRunRecord

export type ConfiguredConversationRun = ConversationRunRecord & {
  stateDir: string
}

type SessionRecordCommon = {
  id: string
  callsign: string
  displayName: string
  subtitle?: string
  refs?: WireSessionRef[]
  identityRevision: number
  alive: boolean
  machine: string
  terminal: string
  terminalSessionId: string | null
  token: string
  card: { station: unknown; agent: unknown }
  mail?: MailboxRecord
  inputRevision?: number
  promptRequests?: PromptRequestRecord[]
  lifecycleOwner?: SessionLifecycleOwner
  movedFrom?: string[]
  createdAt?: string
  lastActiveAt?: string
  lastPromptAt?: string
  parentId?: string
  desk?: string
  reveal?: SessionRevealed
  asks: readonly SessionAsk[]
  board: GardenBoard
  unlisted?: true
}

export type RawLaunchSessionRecord = SessionRecordCommon & {
  launch: LaunchRecord
  run?: RunRecord
}

export type ConfiguredLaunchSessionRecord = SessionRecordCommon & {
  launch: ConfiguredAgentLaunchRecord
  run: ConfiguredConversationRun
}

export type SessionRecord =
  | RawLaunchSessionRecord
  | ConfiguredLaunchSessionRecord

export const isConfiguredAgentSession = (
  session: SessionRecord,
): session is ConfiguredLaunchSessionRecord =>
  isConfiguredAgentLaunch(session.launch)

export const withSessionRun = <Document extends Pick<StateDocument, "stations" | "tendies">>(
  document: Document,
  id: string,
  run: ConversationRunRecord,
): Document => withTendy(document, id, (session) => withConversationRun(session, run))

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

export const mapConversationRun = (
  session: SessionRecord,
  change: (run: Readonly<ConversationRunRecord>) => ConversationRunRecord,
): SessionRecord => {
  if (session.run?.kind !== "conversation") return session
  return withConversationRun(session, change({ ...session.run }))
}

export const SESSION_DESK_MAX_BYTES = 4096

export type SessionLifecycleOwner = { stationId: string }

export type StationDefaults = {
  agent?: AgentOverride
}

export type AgentPolicyRecord = {
  default?: AgentChoice
  ladders?: Record<string, AgentLadder>
  handoff?: string
  release?: AgentRelease
  permissions?: AgentPermissions
  proxied?: Record<string, ProxiedServer>
  mcpServers?: McpServers
}

export type StationRecord = {
  id: string
  title: string
  updatedRevision: number
  defaults?: StationDefaults
  icon?: string
  actions?: StationActionFacts[]
  actionsFingerprint?: string
  childRoles?: string[]
  starterBoard?: StarterBoardName
  agent?: string
  agentLabel?: string
  agentIcon?: string
  launchPreview?: import("../../../../packages/protocol/src/agents-wire").AgentLaunchPreview
  draw: unknown
  view: { href: string; fingerprint: string } | null
  conditions: FrameCondition[]
  boards?: BoardsRecord
  boardCommentHistory?: BoardCommentHistory
  ownerSessionId?: string
  formerOwner?: FormerOwner
}

/** The station whose session owned a station that outlived it; null when
 *  an older build left the shell without saying. */
export type FormerOwner = { stationId: string | null }

export type StoredInvocationAnswer =
  | { outcome: "result"; result: unknown }
  | {
      outcome: "error"
      message: string
      code?: string
    }
  | {
      outcome: "error"
      message: string
      code: typeof IDENTITY_REVISION_MOVED
      moved: IdentityRevisionMovedWire
    }
  | ({ outcome: "error" } & MachineFailureWire)

export type ArchivedBy =
  | { readonly kind: "person" }
  | { readonly kind: "itself" }
  | { readonly kind: "station"; readonly stationId: string }

export type HeldSessionRecord = {
  stationId: string
  session: SessionRecord
}

export type ArchivedSessionRecord = HeldSessionRecord & {
  archivedAt?: string
  archivedBy?: ArchivedBy
}

export type RequestRecord = {
  id: string
  from: MessageAuthor
  to: string
  kind: string
  input: unknown
  openedAt: string
  openedRevision: number
  outcome: StationRequestOutcome
}

export const homeGardenAsShipped = (): WireHomeGarden => ({ board: starterBoard("home"), tendy: { kind: "none" } })

export type StateDocument = {
  revision: number
  homeGarden: WireHomeGarden
  stations: StationRecord[]
  tendies: HeldSessionRecord[]
  archived: ArchivedSessionRecord[]
  invocations: Record<string, StoredInvocationAnswer>
  retainedInvocations: string[]
  requests: RequestRecord[]
  composer?: ComposerRecord
  agents?: AgentPolicyRecord
  memory?: MemoryRecord
  checksOff?: ChecksOffRecord
}

/** The person turned this machine's checks off at `since`: gated calls run
 *  without asking the checker until they turn them back on. */
export type ChecksOffRecord = { since: string }

export const decodeChecksOffRecord = (value: unknown, where: string): ChecksOffRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["since"], where)
  const since = expectString(value.since, `${where}.since`)
  if (Number.isNaN(Date.parse(since))) refuse(`${where}.since must be a time`)
  return { since }
}

/** This machine's memory floor and CPU pressure limit, each when the person
 *  set one: a start waits rather than leave less than the floor free, and an
 *  automatic start waits while CPU pressure is over the limit. Absent, the
 *  floor is derived and the limit is the default. */
export type MemoryRecord = { floorBytes?: number; cpuLimitPercent?: number }

export const decodeMemoryRecord = (value: unknown, where: string): MemoryRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["floorBytes", "cpuLimitPercent"], where)
  const { floorBytes, cpuLimitPercent } = value
  if (floorBytes !== undefined && (typeof floorBytes !== "number" || !Number.isSafeInteger(floorBytes) || floorBytes < 0)) {
    refuse(`${where}.floorBytes must be a whole number of bytes`)
  }
  if (cpuLimitPercent !== undefined && (typeof cpuLimitPercent !== "number" || !Number.isSafeInteger(cpuLimitPercent) || cpuLimitPercent < 1 || cpuLimitPercent > 100)) {
    refuse(`${where}.cpuLimitPercent must be a whole percentage from 1 to 100`)
  }
  return {
    ...(floorBytes === undefined ? {} : { floorBytes: floorBytes as number }),
    ...(cpuLimitPercent === undefined ? {} : { cpuLimitPercent: cpuLimitPercent as number }),
  }
}

export const COMPOSER_RECENTS_MAX = 5

export const emptyStateDocument = (): StateDocument => ({
  revision: 0,
  homeGarden: homeGardenAsShipped(),
  stations: [],
  tendies: [],
  archived: [],
  invocations: emptyRecord(),
  retainedInvocations: [],
  requests: [],
})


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


export const cloneRefs = (refs: readonly WireSessionRef[]): WireSessionRef[] =>
  refs.map((ref) => ({ ...ref, ...(ref.target === undefined ? {} : { target: { ...ref.target } }) }))

const programLabelLine = (text: string): string | undefined => {
  const line = text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PROGRAM_LABEL_MAX)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim()
  return isProgramLabel(line) ? line : undefined
}

const UNNAMED_PROGRAM_LABEL = "Agent"

export const programLabelOf = (
  run: Pick<ConversationRunRecord, "program" | "programLabel">,
): string =>
  run.programLabel ??
  SHIPPED_AGENT_CATALOG.find((program) => program.id === run.program)?.label ??
  programLabelLine(run.program) ??
  UNNAMED_PROGRAM_LABEL

/** A conversation's summary as every view reads it: a move a usage limit
 *  made is said in its glance line until the conversation goes home. */
export const glanceSummaryOf = (run: ConversationRunRecord): ConversationSummary => {
  const from = run.leftFrom
  if (from === undefined) return run.summary
  const movedFor = { from: programLabelOf({ program: from.choice.program }), until: from.resetsAt }
  const statusLine = from.refusal === undefined ? movedLineOf(movedFor, programLabelOf(run)) : refusedLineOf(movedFor, programLabelOf(run))
  return { ...run.summary, movedFor, statusLine }
}

export const programFaceOf = (
  program: Pick<AgentProgram, "label" | "icon">,
): Pick<ConversationRunRecord, "programLabel" | "programIcon"> => {
  const label = program.label === undefined ? undefined : programLabelLine(program.label)
  return {
    ...(label === undefined ? {} : { programLabel: label }),
    ...(isProgramIcon(program.icon) ? { programIcon: program.icon } : {}),
  }
}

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

export const declaredAgentFieldsOf = (
  source: Pick<StationRecord, "agent" | "agentLabel" | "agentIcon"> | undefined,
): Pick<StationRecord, "agent" | "agentLabel" | "agentIcon"> => ({
  ...(source?.agent === undefined ? {} : { agent: source.agent }),
  ...(source?.agentLabel === undefined ? {} : { agentLabel: source.agentLabel }),
  ...(source?.agentIcon === undefined ? {} : { agentIcon: source.agentIcon }),
})

const wireDefaultsOf = (station: StationRecord): Pick<WireStation, "defaults"> => {
  const agent = station.defaults?.agent
  const isOnDeclared = agent?.program === undefined || agent.program === station.agent
  return agent?.model === undefined || !isOnDeclared ? {} : { defaults: { model: { ...agent.model } } }
}

export const projectStation = (station: StationRecord, sessions: readonly SessionRecord[]): WireStation => ({
  id: station.id,
  title: station.title,
  updatedRevision: station.updatedRevision,
  ...wireDefaultsOf(station),
  ...(station.icon === undefined ? {} : { icon: station.icon }),
  ...(station.actions === undefined
    ? {}
    : { actions: station.actions.map((action) => ({ ...action })) }),
  ...(station.actionsFingerprint === undefined ? {} : { actionsFingerprint: station.actionsFingerprint }),
  ...declaredAgentFieldsOf(station),
  ...(station.launchPreview === undefined ? {} : { launchPreview: station.launchPreview }),
  draw: station.draw,
  view: station.view === null ? null : { ...station.view },
  ...(station.boards === undefined ? {} : { boards: cloneBoards(station.boards) }),
  ...(station.ownerSessionId === undefined ? {} : { ownerSessionId: station.ownerSessionId }),
  childRoles: [...station.childRoles ?? []],
  sessions: sessions.map((session) => ({
    id: session.id,
    callsign: session.callsign,
    inputRevision: session.inputRevision ?? 0,
    identityRevision: session.identityRevision,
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
    ...(session.lastPromptAt === undefined
      ? {}
      : { lastPromptAt: session.lastPromptAt }),
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
    ...(session.desk === undefined ? {} : { desk: session.desk }),
    ...(session.reveal === undefined ? {} : { reveal: session.reveal }),
    ...(session.unlisted === true ? { unlisted: true as const } : {}),
    board: cloneGardenBoard(session.board),
    ...(session.run?.kind === "conversation"
      ? {
          conversation: {
            program: session.run.program,
            programLabel: programLabelOf(session.run),
            ...(session.run.programIcon === undefined ? {} : { programIcon: session.run.programIcon }),
            ...glanceSummaryOf(session.run),
            asks: askCountsOf(session.asks),
            ...(session.run.interruptedTurn === undefined ? {} : { interruptedTurn: { ...session.run.interruptedTurn } }),
            ...(session.run.rest.kind === "released" && !session.alive ? { released: true as const } : {}),
            ...(session.run.pinned === undefined ? {} : { pinned: { ladder: session.run.pinned.ladder } }),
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

export const requestCountsOf = (document: Pick<StateDocument, "requests">): Map<string, WireRequestCounts> => {
  const counts = new Map<string, { waiting: number; asked: number }>()
  const of = (stationId: string) => {
    let entry = counts.get(stationId)
    if (entry === undefined) counts.set(stationId, (entry = { waiting: 0, asked: 0 }))
    return entry
  }
  for (const request of document.requests) {
    if (request.outcome.state !== "pending") continue
    of(request.to).waiting += 1
    if (request.from.kind === "station") of(request.from.stationId).asked += 1
  }
  return counts
}

const projectStationWithRequests = (
  station: StationRecord,
  sessions: readonly SessionRecord[],
  counts: ReadonlyMap<string, WireRequestCounts>,
): WireStation => {
  const projected = projectStation(station, sessions)
  const requests = counts.get(station.id)
  return requests === undefined ? projected : { ...projected, requests }
}

const withChecker = (station: WireStation, document: Pick<StateDocument, "agents" | "checksOff">): WireStation =>
  station.id === document.agents?.permissions?.checker
    ? { ...station, checker: { offSince: document.checksOff?.since ?? null } }
    : station

export const projectSnapshot = (document: StateDocument): WireSnapshot => {
  const counts = requestCountsOf(document)
  return {
    revision: document.revision,
    homeGarden: cloneHomeGarden(document.homeGarden),
    stations: document.stations.map((station) =>
      withChecker(projectStationWithRequests(station, tendiesOfRole(document, station.id), counts), document)),
  ...(document.composer === undefined
    ? {}
    : { composer: cloneComposer(document.composer) }),
  }
}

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
  if (record.kind === "agent" && Object.hasOwn(record, "callsign")) {
    expectExactKeys(record, ["kind", "sessionId", "callsign"], where)
    return {
      kind: "agent",
      sessionId: expectString(record.sessionId, `${where}.sessionId`),
      callsign: expectString(record.callsign, `${where}.callsign`),
    }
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

const decodeParty = (value: unknown, where: string): MessageParty => {
  const author = decodeAuthor(value, where)
  if (author.kind === "station") refuse(`${where}.kind must be "user" or "agent"`)
  if ("callsign" in author) refuse(`${where} names no callsign`)
  return author
}

const decodeMeta = (value: unknown, where: string): MessageMeta => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["delivery"], ["via", "tags"], where)
  const delivery = SEND_DELIVERIES.find((candidate) => candidate === value.delivery)
  if (delivery === undefined) refuse(`${where}.delivery must be one of ${SEND_DELIVERIES.join(", ")}`)
  let via: MessageMeta["via"]
  if (Object.hasOwn(value, "via")) {
    if (!isRecord(value.via)) refuse(`${where}.via must be an object`)
    const stationId = expectString(value.via.stationId, `${where}.via.stationId`)
    if (Object.hasOwn(value.via, "action")) {
      expectExactKeys(value.via, ["stationId", "action", "pressedBy"], `${where}.via`)
      via = { stationId, action: expectString(value.via.action, `${where}.via.action`), pressedBy: decodeParty(value.via.pressedBy, `${where}.via.pressedBy`) }
    } else {
      expectExactKeys(value.via, ["stationId"], `${where}.via`)
      via = { stationId }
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

const decodeMessageWhen = (value: unknown, where: string): SendWhen => {
  if (value !== "now" && value !== "running") refuse(`${where} must be "now" or "running"`)
  return value
}

const decodeMessage = (value: unknown, where: string): SessionMessage => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["id", "revision", "from", "body", "createdAt", "meta", "when"],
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
    when: decodeMessageWhen(record.when, `${where}.when`),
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

const decodeForgotten = (value: unknown, where: string): ForgottenSend[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((item: unknown, index: number) => {
    const at = `${where}[${index}]`
    if (!isRecord(item)) refuse(`${at} must be an object`)
    expectExactKeys(item, ["id", "send"], at)
    return { id: expectString(item.id, `${at}.id`), send: expectString(item.send, `${at}.send`) }
  })
}

const decodeMailbox = (value: unknown, where: string): MailboxRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(record, ["revision", "bytes", "spoken", "messages"], ["forgotten"], where)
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
  const spoken = expectRevision(record.spoken, `${where}.spoken`)
  if (spoken > revision) refuse(`${where}.spoken is ahead of its revision`)
  return {
    revision,
    bytes: expectRevision(record.bytes, `${where}.bytes`),
    spoken,
    messages,
    ...(Object.hasOwn(record, "forgotten") ? { forgotten: decodeForgotten(record.forgotten, `${where}.forgotten`) } : {}),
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
  if (Object.hasOwn(record, "backgroundTasks")) {
    summary.backgroundTasks = expectRevision(record.backgroundTasks, `${where}.backgroundTasks`)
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
  if (Object.hasOwn(record, "waitingForAgent")) {
    summary.waitingForAgent = decodeAgentWait(record.waitingForAgent, `${where}.waitingForAgent`, refuse)
  }
  if (Object.hasOwn(record, "waitingForMemory")) {
    summary.waitingForMemory = decodeMemoryHold(record.waitingForMemory, `${where}.waitingForMemory`, refuse)
  }
  if (Object.hasOwn(record, "turnEnd")) {
    summary.turnEnd = decodeTurnEnd(record.turnEnd, `${where}.turnEnd`, refuse)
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

export const isTranscriptRelative = (value: string): boolean => {
  if (Buffer.byteLength(value) > TRANSCRIPT_ROOT_MAX_BYTES) return false
  if (value === "") return true
  if (value.startsWith("/") || value.endsWith("/") || value.includes("\u0000")) return false
  return value.split("/").every((segment) => /^(?!\.{1,2}$)[^/\u0000]+$/.test(segment))
}

export const isTranscriptAnchor = (value: string): boolean => {
  if (!value.startsWith("/") || value.includes("\u0000")) return false
  if (Buffer.byteLength(value) > TRANSCRIPT_ROOT_MAX_BYTES) return false
  return normalize(value) === value
}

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

const decodeRetired = (value: unknown, where: string): string[] => {
  if (!Array.isArray(value) || value.length === 0) {
    refuse(`${where} must hold at least 1 path`)
  }
  return (value as unknown[]).map((path, index) => {
    const named = expectString(path, `${where}[${index}]`)
    if (named === "") refuse(`${where}[${index}] must not be empty`)
    return named
  })
}

const decodeProviderRefusal = (value: unknown, where: string): ProviderRefusal => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["reason"], where)
  if (value.reason !== CONTENT_FILTERED.reason) refuse(`${where}.reason must be "${CONTENT_FILTERED.reason}"`)
  return CONTENT_FILTERED
}

const decodeHome = (value: unknown, where: string): ConversationHome => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["kind"], where)
  if (value.kind !== "ladder") refuse(`${where}.kind must be "ladder"`)
  return { kind: "ladder" }
}

const decodePinnedBy = (value: unknown, where: string): ConversationPinnedBy => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.kind === "person") {
    expectExactKeys(value, ["kind"], where)
    return { kind: "person" }
  }
  if (value.kind !== "station") refuse(`${where}.kind must be "person" or "station"`)
  expectExactKeys(value, ["kind", "station"], where)
  return { kind: "station", station: expectString(value.station, `${where}.station`) }
}

const decodePin = (value: unknown, where: string): ConversationPin => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["ladder", "by", "at"], where)
  const ladder = expectString(value.ladder, `${where}.ladder`)
  if (ladder === "") refuse(`${where}.ladder must not be empty`)
  const at = expectString(value.at, `${where}.at`)
  if (Number.isNaN(Date.parse(at))) refuse(`${where}.at must be a time`)
  return { ladder, by: decodePinnedBy(value.by, `${where}.by`), at }
}

const decodeCompactionAsk = (value: unknown, where: string): ConversationCompactionAsk => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["keep"], where)
  return { keep: expectString(value.keep, `${where}.keep`) }
}

const decodeLeftFrom = (value: unknown, where: string): ConversationLeftFrom => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["choice", "window", "resetsAt"], ["refusal"], where)
  const resetsAt = expectString(value.resetsAt, `${where}.resetsAt`)
  if (Number.isNaN(Date.parse(resetsAt))) refuse(`${where}.resetsAt must be a time`)
  return {
    choice: decodeAgentChoice(value.choice, `${where}.choice`, refuse),
    window: expectString(value.window, `${where}.window`),
    resetsAt,
    ...(Object.hasOwn(value, "refusal") ? { refusal: decodeProviderRefusal(value.refusal, `${where}.refusal`) } : {}),
  }
}

const decodeHeld = (value: unknown, where: string): ConversationHeld => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["limit", "until", "failedPrompt"], where)
  const until = value.until === null ? null : expectString(value.until, `${where}.until`)
  if (until !== null && Number.isNaN(Date.parse(until))) refuse(`${where}.until must be a time`)
  return { limit: decodeUsageLimit(value.limit, `${where}.limit`, refuse), until, failedPrompt: decodeHeldPrompt(value.failedPrompt, `${where}.failedPrompt`) }
}

const decodeHeldPrompt = (value: unknown, where: string): HandoffPrompt | null => {
  if (value === null) return null
  if (!isRecord(value)) refuse(`${where} must be an object or null`)
  expectKeys(value, ["message"], ["attachments"], where)
  const message = expectString(value.message, `${where}.message`)
  if (!Object.hasOwn(value, "attachments")) return { message }
  if (!Array.isArray(value.attachments)) refuse(`${where}.attachments must be an array`)
  return { message, attachments: (value.attachments as unknown[]).map((file, at) => decodeUploadedFile(file, `${where}.attachments[${at}]`, refuse)) }
}

const decodeRest = (record: Record<string, unknown>, where: string): ConversationRest => {
  const rest = record.rest
  if (!isRecord(rest)) refuse(`${where}.rest must be an object`)
  if (rest.kind === "failed-start") {
    expectExactKeys(rest, ["kind", "reason"], `${where}.rest`)
    return { kind: "failed-start", reason: expectString(rest.reason, `${where}.rest.reason`) }
  }
  expectExactKeys(rest, ["kind"], `${where}.rest`)
  if (rest.kind === "none") return NOT_RESTING
  if (rest.kind === "released") return { kind: "released" }
  return refuse(`${where}.rest.kind is invalid`)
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
      ["kind", "program", "summary", "keepAlive", "rest"],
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
        "boardCommentHistory",
        "archivedBoards",
        "boardViewers",
        "savedCode",
        "interruptedTurn",
        "transcriptAccess",
        "handoff",
        "retired",
        "programLabel",
        "programIcon",
        "home",
        "pinned",
        "seat",
        "leftFrom",
        "held",
        "compaction",
      ],
      where,
    )
    if (Object.hasOwn(record, "stateDir") === Object.hasOwn(record, "sessionFile")) {
      refuse(`${where} needs exactly one of stateDir and sessionFile`)
    }
    if (Object.hasOwn(record, "resume")) {
      const encoded = JSON.stringify(record.resume)
      if (encoded === undefined || Buffer.byteLength(encoded) > CONVERSATION_RESUME_MAX_BYTES) {
        refuse(`${where}.resume must be JSON of at most ${CONVERSATION_RESUME_MAX_BYTES} bytes`)
      }
    }
    const rest = decodeRest(record, where)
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
    if (typeof record.keepAlive !== "boolean") refuse(`${where}.keepAlive must be a boolean`)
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
      keepAlive: record.keepAlive,
      ...(draft === undefined ? {} : { draft }),
      ...(sent === undefined ? {} : { sent }),
      rest,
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
      ...(Object.hasOwn(record, "home")
        ? { home: decodeHome(record.home, `${where}.home`) }
        : {}),
      ...(Object.hasOwn(record, "pinned")
        ? { pinned: decodePin(record.pinned, `${where}.pinned`) }
        : {}),
      ...(Object.hasOwn(record, "seat")
        ? { seat: expectString(record.seat, `${where}.seat`) }
        : {}),
      ...(Object.hasOwn(record, "leftFrom")
        ? { leftFrom: decodeLeftFrom(record.leftFrom, `${where}.leftFrom`) }
        : {}),
      ...(Object.hasOwn(record, "held")
        ? { held: decodeHeld(record.held, `${where}.held`) }
        : {}),
      ...(Object.hasOwn(record, "compaction")
        ? { compaction: decodeCompactionAsk(record.compaction, `${where}.compaction`) }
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
      ...(Object.hasOwn(record, "boardCommentHistory")
        ? { boardCommentHistory: decodeBoardCommentHistory(record.boardCommentHistory, `${where}.boardCommentHistory`, refuse) }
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
      ...(Object.hasOwn(record, "savedCode")
        ? { savedCode: decodeSavedCodeShelf(record.savedCode, `${where}.savedCode`, refuse) }
        : {}),
    }
  }
  refuse(`${where}.kind must be "terminal" or "conversation"`)
}

const decodeArchivedBy = (value: unknown, where: string): ArchivedBy => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.kind === "station") {
    expectExactKeys(value, ["kind", "stationId"], where)
    return { kind: "station", stationId: expectString(value.stationId, `${where}.stationId`) }
  }
  expectExactKeys(value, ["kind"], where)
  if (value.kind === "person" || value.kind === "itself") return { kind: value.kind }
  return refuse(`${where}.kind must be "person", "itself" or "station"`)
}

const decodeSession = (value: unknown, where: string): SessionRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    [
      "id",
      "callsign",
      "displayName",
      "identityRevision",
      "alive",
      "machine",
      "terminal",
      "terminalSessionId",
      "token",
      "launch",
      "card",
      "asks",
      "board",
    ],
    [
      "mail",
      "inputRevision",
      "promptRequests",
      "lifecycleOwner",
      "movedFrom",
      "run",
      "createdAt",
      "lastActiveAt",
      "lastPromptAt",
      "parentId",
      "desk",
      "reveal",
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
    callsign: expectString(record.callsign, `${where}.callsign`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    ...(record.subtitle === undefined ? {} : { subtitle: expectString(record.subtitle, `${where}.subtitle`) }),
    ...(record.refs === undefined ? {} : { refs: decodeSessionRefs(record.refs, `${where}.refs`, refuse) }),
    identityRevision: expectRevision(record.identityRevision, `${where}.identityRevision`),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    terminalSessionId:
      record.terminalSessionId === null
        ? null
        : expectString(record.terminalSessionId, `${where}.terminalSessionId`),
    token: expectString(record.token, `${where}.token`),
    card: decodeCard(record.card, `${where}.card`),
    asks: decodeSessionAsks(record.asks, `${where}.asks`, refuse),
    board: decodeGardenBoard(record.board, `${where}.board`, refuse),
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
    ...(Object.hasOwn(record, "movedFrom")
      ? { movedFrom: expectMovedFrom(record.movedFrom, `${where}.movedFrom`) }
      : {}),
    ...(Object.hasOwn(record, "createdAt")
      ? { createdAt: expectStamp(record.createdAt, `${where}.createdAt`) }
      : {}),
    ...(Object.hasOwn(record, "lastActiveAt")
      ? { lastActiveAt: expectStamp(record.lastActiveAt, `${where}.lastActiveAt`) }
      : {}),
    ...(Object.hasOwn(record, "lastPromptAt")
      ? { lastPromptAt: expectStamp(record.lastPromptAt, `${where}.lastPromptAt`) }
      : {}),
    ...(Object.hasOwn(record, "parentId")
      ? { parentId: expectString(record.parentId, `${where}.parentId`) }
      : {}),
    ...(Object.hasOwn(record, "desk")
      ? { desk: expectDesk(record.desk, `${where}.desk`) }
      : {}),
    ...(Object.hasOwn(record, "reveal")
      ? { reveal: decodeSessionRevealed(record.reveal, `${where}.reveal`, refuse) }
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

const expectMovedFrom = (value: unknown, where: string): string[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > SESSION_MOVED_FROM_MAX) {
    refuse(`${where} must list between 1 and ${SESSION_MOVED_FROM_MAX} stations`)
  }
  const stations = value.map((station, index) => expectString(station, `${where}[${index}]`))
  if (new Set(stations).size !== stations.length) refuse(`${where} names a station twice`)
  return stations
}

export const SESSION_MOVED_FROM_MAX = 32

export const movedAway = <Session extends SessionRecord>(session: Session, fromStationId: string, toStationId: string): Session => {
  if (fromStationId === toStationId) return session
  const kept = (session.movedFrom ?? []).filter((station) => station !== fromStationId && station !== toStationId)
  return { ...session, movedFrom: [...kept, fromStationId].slice(-SESSION_MOVED_FROM_MAX) }
}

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
  let primary: string | undefined
  return value.map((entry: unknown, index: number): StationActionFacts => {
    const at = `${where}[${index}]`
    if (!isRecord(entry)) refuse(`${at} must be an object`)
    expectKeys(entry, ["name", "title", "takesInput"], ["primary", "offers"], at)
    if (typeof entry.takesInput !== "boolean") refuse(`${at}.takesInput must be a boolean`)
    if (Object.hasOwn(entry, "primary") && entry.primary !== true) {
      refuse(`${at}.primary must be true when present`)
    }
    if (Object.hasOwn(entry, "offers") && entry.offers !== "station-failure") {
      refuse(`${at}.offers must be "station-failure" when present`)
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
      ...(entry.offers === "station-failure" ? { offers: "station-failure" as const } : {}),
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

const decodeFormerOwner = (value: unknown, where: string): FormerOwner => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["stationId"], where)
  return { stationId: value.stationId === null ? null : expectString(value.stationId, `${where}.stationId`) }
}

const decodeCondition = (value: unknown, where: string): FrameCondition => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["kind", "detail"], ["reason"], where)
  const record = value
  const kind = expectString(record.kind, `${where}.kind`)
  if (!isFrameKind(kind)) refuse(`${where}.kind "${kind}" is not a frame kind`)
  return {
    kind,
    detail: expectString(record.detail, `${where}.detail`),
    ...(record.reason === undefined ? {} : { reason: decoderWith(refuse).expectOneOf(record.reason, CONNECTION_FAILURE_REASONS, `${where}.reason`) }),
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

export const decodeAgentPolicy = (value: unknown, where: string): AgentPolicyRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["default", "ladders", "handoff", "release", "permissions", "proxied", "mcpServers"], where)
  return {
    ...(Object.hasOwn(value, "default") ? { default: decodeAgentChoice(value.default, `${where}.default`, refuse) } : {}),
    ...(Object.hasOwn(value, "ladders") ? { ladders: decodeAgentLadders(value.ladders, `${where}.ladders`, refuse) } : {}),
    ...(Object.hasOwn(value, "handoff") ? { handoff: expectString(value.handoff, `${where}.handoff`) } : {}),
    ...(Object.hasOwn(value, "release") ? { release: decodeAgentRelease(value.release, `${where}.release`, refuse) } : {}),
    ...(Object.hasOwn(value, "permissions") ? { permissions: decodeAgentPermissions(value.permissions, `${where}.permissions`, refuse) } : {}),
    ...(Object.hasOwn(value, "proxied") ? { proxied: decodeProxiedServers(value.proxied, `${where}.proxied`, refuse) } : {}),
    ...(Object.hasOwn(value, "mcpServers") ? { mcpServers: decodeAgentMcpServers(value.mcpServers, `${where}.mcpServers`, refuse) } : {}),
  }
}

export const decodeStationDefaults = (
  value: unknown,
  where: string,
): StationDefaults => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, [], ["agent"], where)
  return Object.hasOwn(value, "agent") ? { agent: decodeAgentOverride(value.agent, `${where}.agent`, refuse) } : {}
}

export const expectTendiesHeld = (document: Pick<StateDocument, "stations" | "tendies">): void => {
  const roles = new Set(document.stations.map((station) => station.id))
  const homeless = document.tendies.find((held) => !roles.has(held.stationId))
  if (homeless !== undefined) {
    refuse(`the Tendy "${homeless.session.id}" is held by "${homeless.stationId}", which has no station`)
  }
}

const expectSessionsDistinct = (document: Pick<StateDocument, "stations" | "tendies" | "archived">): void => {
  const seenSessionIds = new Set<string>()
  const seenCallsigns = new Set<string>()
  for (const session of everyTendy(document)) {
    if (seenSessionIds.has(session.id)) {
      refuse(`the session "${session.id}" is recorded twice`)
    }
    if (seenCallsigns.has(session.callsign)) {
      refuse(`the callsign "${session.callsign}" names two sessions`)
    }
    seenSessionIds.add(session.id)
    seenCallsigns.add(session.callsign)
  }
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
      "conditions",
    ],
    ["updatedRevision", "defaults", "boards", "boardCommentHistory", "icon", "actions", "actionsFingerprint", "childRoles", "starterBoard", "agent", ...STATION_AGENT_FACE_KEYS, "launchPreview", "ownerSessionId", "formerOwner"],
    where,
  )
  if (!Array.isArray(record.conditions)) {
    refuse(`${where}.conditions must be an array`)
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
    ...(Object.hasOwn(record, "boardCommentHistory")
      ? { boardCommentHistory: decodeBoardCommentHistory(record.boardCommentHistory, `${where}.boardCommentHistory`, refuse) }
      : {}),
    ...(Object.hasOwn(record, "icon")
      ? { icon: expectIconName(record.icon, `${where}.icon`) }
      : {}),
    ...(Object.hasOwn(record, "actions")
      ? { actions: decodeStationActions(record.actions, `${where}.actions`) }
      : {}),
    ...(Object.hasOwn(record, "actionsFingerprint")
      ? { actionsFingerprint: expectString(record.actionsFingerprint, `${where}.actionsFingerprint`) }
      : {}),
    ...(Object.hasOwn(record, "childRoles")
      ? { childRoles: decodeRoles(record.childRoles, `${where}.childRoles`, refuse) }
      : {}),
    ...(Object.hasOwn(record, "starterBoard")
      ? { starterBoard: decoderWith(refuse).expectOneOf(record.starterBoard, STARTER_BOARD_NAMES, `${where}.starterBoard`) }
      : {}),
    ...decodeDeclaredAgent(record, where, refuse),
    ...(Object.hasOwn(record, "launchPreview") ? { launchPreview: decodeLaunchPreview(record.launchPreview, `${where}.launchPreview`, refuse) } : {}),
    ...(Object.hasOwn(record, "ownerSessionId")
      ? { ownerSessionId: expectString(record.ownerSessionId, `${where}.ownerSessionId`) }
      : {}),
    ...(Object.hasOwn(record, "formerOwner")
      ? { formerOwner: decodeFormerOwner(record.formerOwner, `${where}.formerOwner`) }
      : {}),
    draw: record.draw,
    view: decodeView(record.view, `${where}.view`),
    conditions: record.conditions.map((condition: unknown, index: number) =>
      decodeCondition(condition, `${where}.conditions[${index}]`),
    ),
  }
}


const decodeRequestOutcome = (value: unknown, where: string): StationRequestOutcome => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.state === "pending") {
    const hasProgress = Object.hasOwn(value, "progress")
    expectExactKeys(value, hasProgress ? ["state", "progress"] : ["state"], where)
    if (!hasProgress) return { state: "pending" }
    if (!isRequestProgressNote(value.progress)) refuse(`${where}.progress must be one non-empty line of at most ${REQUEST_PROGRESS_MAX_LENGTH} characters`)
    return { state: "pending", progress: value.progress }
  }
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
  if (record.outcome === "error" && Object.hasOwn(record, "moved")) {
    expectExactKeys(record, ["outcome", "message", "code", "moved"], where)
    const moved = decodeIdentityRevisionMoved(record.code, record.moved)
    if (moved === undefined) refuse(`${where}.moved must be the identity that stands under the code ${IDENTITY_REVISION_MOVED}`)
    return { outcome: "error", message: expectString(record.message, `${where}.message`), code: IDENTITY_REVISION_MOVED, moved: wireOfIdentityRevisionMoved(moved) }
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
  expectKeys(
    record,
    ["revision", "stations", "archived", "invocations", "retainedInvocations", "requests", "homeGarden", "tendies"],
    ["composer", "agents", "memory", "checksOff"],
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
  if (!Array.isArray(record.tendies)) refuse("tendies must be an array")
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
  const tendies = record.tendies.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) refuse(`tendies[${index}] must be an object`)
    expectExactKeys(entry, ["stationId", "session"], `tendies[${index}]`)
    return {
      stationId: expectString(entry.stationId, `tendies[${index}].stationId`),
      session: decodeSession(entry.session, `tendies[${index}].session`),
    }
  })
  const archived = record.archived.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) refuse(`archived[${index}] must be an object`)
    expectKeys(entry, ["stationId", "session"], ["archivedAt", "archivedBy"], `archived[${index}]`)
    return {
      stationId: expectString(entry.stationId, `archived[${index}].stationId`),
      session: decodeSession(entry.session, `archived[${index}].session`),
      ...(Object.hasOwn(entry, "archivedAt") ? { archivedAt: expectStamp(entry.archivedAt, `archived[${index}].archivedAt`) } : {}),
      ...(Object.hasOwn(entry, "archivedBy") ? { archivedBy: decodeArchivedBy(entry.archivedBy, `archived[${index}].archivedBy`) } : {}),
    }
  })
  const homeGarden = decodeHomeGarden(record.homeGarden, "homeGarden", refuse)
  expectTendiesHeld({ stations, tendies })
  expectSessionsDistinct({ stations, tendies, archived })
  return {
    revision: record.revision,
    homeGarden,
    stations,
    tendies,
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
    ...(Object.hasOwn(record, "memory")
      ? { memory: decodeMemoryRecord(record.memory, "memory") }
      : {}),
    ...(Object.hasOwn(record, "checksOff")
      ? { checksOff: decodeChecksOffRecord(record.checksOff, "checksOff") }
      : {}),
  }
}
