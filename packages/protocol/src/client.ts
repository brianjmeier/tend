
import type { ProxiedServerRow, ProxiedSignInStarted } from "./proxied-servers"
import type { StoredFilter } from "./page-filters"
import { NO_PALETTE_HISTORY, paletteHistoryOf, type PaletteHistory, type PaletteRunRecord } from "./palette-history"
import type { DownloadListing, DownloadRecord } from "./given-files"
import type { OpenAsksListing } from "./open-asks-wire"
import type { BoardRecord } from "../../boards/src/board-geometry"
import type { TendBoardCapturesPort } from "./page-capture-wire"
import type { ConversationRead } from "./conversation-pages"
import type { ConnectionFailureReason } from "./connection-state"
import type { WireMachineUpdate } from "./board-snapshot"
import type { WireMachineOutOfReach } from "./machine-reach"
import type { WireGarden, WireHomeGarden } from "./garden-tree"
import type { GardenBoard } from "./garden-board"
import type { AskCounts, AskOpened } from "./session-ask"
import type { CredentialListing } from "./credentials-wire"
import type { CredentialAvailability } from "../../tend/src/program-accounts"
import type {
  AgentAccountListing,
  AgentAccountRow,
  AgentPolicyChange,
  AgentPolicyConfigured,
  AgentPolicyListing,
  AgentSignInStarted,
  AgentSignInStatus,
} from "./agents-wire"
import type {
  GatewayAddress,
  GatewayStatus,
  HomeLinkStatus,
  PairedPhoneView,
} from "./phone-gateway-wire"
import { modelValueOf } from "../../tend/src/agent-model"
import type {
  AgentModel,
  AgentOverride,
  BoardCommentDeleteInput,
  BoardCommentsClearResolvedInput,
  BoardCommentDraftInput,
  BoardCommentReplyInput,
  BoardCommentResolveInput,
  BoardCommentsSendAnswer,
  BoardCommentsSendInput,
  BoardPatchInput,
  ConversationAnswer,
  ConversationForkAnswer,
  ConversationPromptAnswer,
  ConversationRecallAnswer,
  ConversationWithdrawAnswer,
  ConversationProgramsAnswer,
  ConversationSettingChange,
  DeleteArchivedAnswer,
  MessageDelivery,
  MessageMeta,
  ReviveThen,
  SessionAnswerAskInput,
  SettingField,
} from "../../tend/src/index"
import type { ConversationProgressEvent } from "./conversation-wire"
import type { SessionFileReading, SessionFileStamp, SessionFolderListing } from "./session-files"
import type { SessionRevealed } from "./session-reveal"
import type { AgentWait, MemoryHold, MovedFor, TurnEnd, ConversationAsk, ConversationInterruption, ConversationStatus, FrameKind, MachineFrameKind, WireSessionRef } from "./wire-vocabulary"


export interface TendSettings {
  readonly appearance: "light" | "dark" | "system"
  readonly stationsDirectory: string
}

export interface TendInitialSources {
  readonly available: readonly {
    readonly name: string
    readonly directory: string
  }[]
  readonly outcome: {
    readonly status: "complete" | "skipped-existing" | "incomplete"
    readonly detail?: string
  }
  readonly preparation?: {
    readonly script: string
    readonly sourceDirectory: string
  }
}

export type TendChatConfigure = ConversationSettingChange


export interface TendBoardConversation {
  readonly program: string
  readonly programLabel?: string
  readonly programIcon?: string
  readonly status: ConversationStatus
  readonly revision: number
  readonly epoch: number
  readonly pendingRequests: number
  readonly asks: AskCounts
  readonly interruptedTurn?: ConversationInterruption
  /** The daemon released it after its idle time: the next words wake it. */
  readonly released?: true
  /** The named ladder it walks until it is unpinned. */
  readonly pinned?: { readonly ladder: string }
  readonly model?: string
  readonly thinkingLevel?: string
  readonly contextPercent?: number
  readonly backgroundTasks?: number
  readonly statusLine?: string
  readonly question?: string
  readonly ask?: ConversationAsk
  readonly waitingForAgent?: AgentWait
  readonly waitingForMemory?: MemoryHold
  readonly movedFor?: MovedFor
  readonly turnEnd?: TurnEnd
  readonly boards?: Readonly<Record<string, BoardRecord>>
  readonly boardViewers?: Readonly<Record<string, readonly TendBoardViewer[]>>
}

export interface TendBoardViewer {
  readonly kind: "desktop" | "phone" | "tablet"
  readonly name: string
  readonly since: string
}

export interface TendBoardViewerIdentity {
  readonly kind: TendBoardViewer["kind"]
  readonly name?: string
  readonly id?: string
}

export interface TendBoardViewerFace {
  readonly kind: TendBoardViewer["kind"]
  readonly name: string
}

export interface TendBoardPresencePort {
  readonly present: (input: {
    readonly session: string
    readonly board: string
    readonly viewer: TendBoardViewerIdentity
  }) => Promise<TendBoardViewerFace>
  readonly absent: (input: {
    readonly session: string
    readonly board: string
    readonly viewer: TendBoardViewerIdentity
  }) => Promise<void>
}

export interface TendBoardSession {
  readonly id: string
  /** The word pair people and agents call the session by. */
  readonly callsign: string
  readonly inputRevision?: number
  /** Advanced by every rename that lands; a rename names the one it read. */
  readonly identityRevision: number
  readonly displayName: string
  readonly subtitle?: string
  /** What the session is on: chips beside its name, each a desk to open. */
  readonly refs?: WireSessionRef[]
  readonly alive: boolean
  /** The session's recorded machine — compared, never interpreted. */
  readonly machine: string
  /** The adapter's self-declared terminal id — same deal. */
  readonly terminal: string
  readonly mail: { readonly revision: number; readonly count: number }
  /** Two independent draws; both opaque paint. */
  readonly card: { readonly station: unknown; readonly agent: unknown }
  /** Present exactly when this session runs an agent conversation. */
  readonly conversation?: TendBoardConversation
  /** When it was spawned / last moved (ISO) — the ages rows print
   *  (ledger 18 a). Absent for a moment on records from before the clock. */
  readonly createdAt?: string
  readonly lastActiveAt?: string
  readonly lastPromptAt?: string
  /** The session that delegated this one (same station): the tether. */
  readonly parentId?: string
  /** How this session's desk was left, exactly as the desk wrote it down
   *  (DK-08). **Opaque**: the shell carries these bytes from the daemon to
   *  the desk and back, and nothing in core — not this package, not the
   *  decoders, not the renderer — reads a field of them. Absent = never
   *  arranged, so a desk opens on its own default. */
  readonly desk?: string
  /** The last thing the session revealed for the person to look at. */
  readonly reveal?: SessionRevealed
  /** Kept out of every list the person reads; still opens by key. */
  readonly unlisted?: true
  /** The garden it lives in: Home's id or a planted garden's. */
  readonly gardenId?: string
}

/** One titled action a station declares (ledger 177): its route name, the
 *  verb people see, whether it is the + and whether it needs a form. */
export interface TendStationAction {
  readonly name: string
  readonly title: string
  readonly primary?: true
  /** The station lends this action to every station wearing a failure. */
  readonly offers?: "station-failure"
  readonly takesInput: boolean
}

export type TendFrameKind = FrameKind | MachineFrameKind

export interface TendBoardFrame {
  readonly kind: TendFrameKind
  readonly detail: string
  readonly reason?: ConnectionFailureReason
}

export type TendModelRef = AgentModel

export type TendSessionStart = AgentOverride & { readonly program: string }

export interface TendStationDefaults {
  readonly model?: TendModelRef
}

export interface TendBoardStation {
  /** Renderer-local output of this view’s explicit present export; never decoded from the wire. */
  readonly presentation?: import("./presentation").StationPresentation
  readonly id: string
  readonly title: string
  /** One reading-daemon clock shared by every station in this snapshot. */
  readonly updatedRevision: number
  readonly defaults?: TendStationDefaults
  /** The station's region draw — opaque. */
  readonly draw: unknown
  readonly view: { readonly href: string; readonly fingerprint: string } | null
  readonly sessions: readonly TendBoardSession[]
  readonly frame: TendBoardFrame | null
  /** The icon the definition declares, a name from the kit's vocabulary;
   *  absent = the renderer's fallback (ledger 177). */
  readonly icon?: string
  /** The definition's titled actions, for ⌘K and the +. */
  readonly actions?: readonly TendStationAction[]
  readonly actionsFingerprint?: string
  /** The catalog id of the agent program the definition declares (AG-03):
   *  what a new conversation starts on, and the start picker's default.
   *  Absent when the station declares no agent, so nothing here offers one. */
  readonly agent?: string
  /** That program's name — the picker's tooltip and accessible name before
   *  any read — and, for an authored program that brought one, its mark
   *  (SVG path data, as a conversation's `programIcon`). Absent from an
   *  older daemon's snapshot, and the icon from a shipped program's, whose
   *  mark the renderer finds by `agent`. */
  readonly agentLabel?: string
  readonly agentIcon?: string
  /** The spawning machine's resolved program, model and effort before a session exists. */
  readonly launchPreview?: import("./agents-wire").AgentLaunchPreview
  /** The station's own whiteboards, by id — a drawing that outlives any one
   *  of its conversations (a PR's board), exactly as a conversation carries
   *  its own. Absent when the station holds none. */
  readonly boards?: Readonly<Record<string, BoardRecord>>
  /** The session this station was activated for and dies with — a
   *  session-owned station nests under that session's row instead of
   *  standing in the rail. Absent for an ordinary declared station. */
  readonly ownerSessionId?: string
  /** How many requests wait for this station and how many it asked —
   *  counts only; the rows are read through `listRequests`. Absent when
   *  both are zero. */
  readonly requests?: { readonly waiting: number; readonly asked: number }
  /** Present on the station that judges its machine's gated calls: since
   *  when the person has had checks off there, or null while they are on. */
  readonly checker?: { readonly offSince: string | null }
}

/** Where a board lives: on a conversation, or on a station — the two owners
 *  `board.patch` knows. The canvas and the desk address boards by this. */
export type BoardAddress =
  | { readonly session: string }
  | { readonly station: string }

export type BoardPatchRequest = BoardPatchInput & { readonly station?: string }

/** Where a station is held, beside the machine its definition declares.
 *  Absent for a station two machines claim — the frame carries that. */
export interface TendBoardMachinePin {
  readonly stationId: string
  readonly machineId: string
  readonly isThisMachine: boolean
  readonly pinned: string
  readonly declared: string | null
}

export interface TendBoardSnapshot {
  readonly revision: number
  /** Home's board on the machine Tend is read from. */
  readonly homeGarden?: WireHomeGarden
  /** The gardens planted under Home on the machine Tend is read from. */
  readonly gardens?: readonly WireGarden[]
  readonly stations: readonly TendBoardStation[]
  readonly machinePins?: readonly TendBoardMachinePin[]
  readonly machineUpdates?: readonly WireMachineUpdate[]
  readonly machinesOutOfReach?: readonly WireMachineOutOfReach[]
  readonly composer?: { readonly recents: readonly TendModelRef[] }
}

export interface TendComposerPort {
  readonly recent: (model: TendModelRef) => Promise<void>
}

/** The daemon's saved filter of each page: kept across leaving the page,
 *  reloads and installs. */
export interface TendPageFiltersPort {
  readonly read: (page: string) => Promise<StoredFilter | null>
  readonly write: (page: string, stored: StoredFilter) => Promise<void>
}


/** The daemon's record of what ⌘K ran, read once as ⌘K opens. */
export interface TendPaletteHistoryPort {
  readonly read: () => Promise<PaletteHistory>
  readonly record: (row: string, query: string) => Promise<void>
}

export type TendAttachmentEvent =
  | {
      readonly kind: "chunk"
      readonly bytes: readonly number[]
    }
  | {
      readonly kind: "closed"
    }
  | {
      readonly kind: "failed"
      readonly issue: {
        readonly code: "attachment-unavailable"
        readonly message: string
      }
    }

export interface TendAttachmentPort {
  readonly attach: (request: {
    readonly attachmentId: string
    readonly rows: number
    readonly cols: number
    readonly onEvent: (event: TendAttachmentEvent) => void
  }) => Promise<void>
  readonly write: (
    attachmentId: string,
    bytes: readonly number[],
  ) => Promise<void>
  readonly resize: (
    attachmentId: string,
    rows: number,
    cols: number,
  ) => Promise<void>
  readonly detach: (attachmentId: string) => Promise<void>
}


export type TendClientIssueCode =
  | "daemon-unavailable"
  | "daemon-crashed"
  | "daemon-build-skew"
  | "protocol-unavailable"
  | "device-unpaired"
  | "session-proof-outdated"

export type TendClientState =
  | {
      readonly status: "connecting"
      readonly initialSources?: TendInitialSources
      readonly settings?: TendSettings
      readonly snapshot?: TendBoardSnapshot
      readonly recovery?: "daemon-restarted"
    }
  | {
      readonly status: "ready"
      readonly initialSources?: TendInitialSources
      readonly snapshot: TendBoardSnapshot
      readonly settings: TendSettings
    }
  | {
      readonly status: "unavailable"
      readonly initialSources?: TendInitialSources
      readonly issue: {
        readonly code: TendClientIssueCode
        readonly message: string
      }
      readonly snapshot?: TendBoardSnapshot
      readonly settings?: TendSettings
    }

export type TendMessageAuthor =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string }

export type TendRequestOutcome =
  | { readonly state: "pending"; readonly progress?: string }
  | { readonly state: "settled"; readonly result: unknown; readonly at: string; readonly by?: TendMessageAuthor }
  | { readonly state: "refused"; readonly refusal: string; readonly at: string; readonly by?: TendMessageAuthor }

export interface TendStationRequest {
  readonly id: string
  readonly from: TendMessageAuthor
  readonly to: string
  readonly kind: string
  readonly input: unknown
  readonly openedAt: string
  readonly outcome: TendRequestOutcome
}

export type TendMessageDelivery = MessageDelivery

export type TendMessageMeta = MessageMeta

/** One message out of a mailbox, exactly as `sessions.messages` answers it. */
export interface TendSessionMessage {
  readonly id: string
  /** Per-mailbox, monotonic from 1 — what a read cursor is compared against. */
  readonly revision: number
  readonly from: TendMessageAuthor
  readonly body: string
  readonly createdAt: string
  /** The sender's requestId, when it named one. */
  readonly requestId?: string
  readonly meta: TendMessageMeta
}

/** One page of a mailbox: at most 32 messages and the cursor to ask again
 *  from. A page shorter than asked for is the end of the mailbox. */
export interface TendMailboxPage {
  readonly messages: readonly TendSessionMessage[]
  readonly nextRevision: number
}

export type TendArchivedBy =
  | { readonly kind: "person" }
  | { readonly kind: "itself" }
  | { readonly kind: "station"; readonly stationId: string }

export interface TendArchivedSession {
  readonly stationId: string
  readonly id: string
  readonly callsign: string
  readonly displayName: string
  readonly subtitle?: string
  readonly refs?: WireSessionRef[]
  readonly machine?: string
  readonly archivedAt?: string
  readonly archivedBy?: TendArchivedBy
}

export type TendArchivedSince =
  | { readonly unchanged: true; readonly revision: string }
  | { readonly sessions: readonly TendArchivedSession[]; readonly revision?: string }

export interface TendArchiveListing {
  readonly sessions: readonly TendArchivedSession[]
  readonly unreachable: readonly { readonly machineId: string; readonly detail: string }[]
}

export type TendArchiveRefusal = DeleteArchivedAnswer["refused"][number]

export type TendDeleteArchivedResult = DeleteArchivedAnswer & {
  readonly unreachable?: readonly { readonly machineId: string; readonly detail: string }[]
}

export interface TendArchivedBoard {
  readonly sessionId: string
  readonly boardId: string
  readonly name?: string
}

export interface TendBoardArchivePort {
  readonly archived: (sessionId: string) => Promise<readonly TendArchivedBoard[]>
  readonly restore: (sessionId: string, boardId: string) => Promise<void>
  readonly delete: (sessionId: string, boardId: string) => Promise<void>
}

export interface TendBoardCommentsPort {
  readonly draft: (input: BoardCommentDraftInput, invocationId: string) => Promise<{ readonly comment: string }>
  readonly send: (input: BoardCommentsSendInput, invocationId: string) => Promise<BoardCommentsSendAnswer>
  readonly reply: (input: BoardCommentReplyInput, invocationId: string) => Promise<void>
  readonly resolve: (input: BoardCommentResolveInput, invocationId: string) => Promise<void>
  readonly clearResolved: (input: BoardCommentsClearResolvedInput, invocationId: string) => Promise<void>
  readonly delete: (input: BoardCommentDeleteInput, invocationId: string) => Promise<void>
}

export interface TendReloadReceipt {
  readonly fingerprint: string
  readonly revision: number
}

export interface TendStationLoadRequest {
  readonly requestId: string
  readonly source: { readonly machine: "local"; readonly directory: string }
  readonly destinationName: string
  readonly operation: { readonly kind: "create" }
}

export interface TendStationLoadReceipt {
  readonly requestId: string
  readonly stationId: string
  readonly destinationName: string
  readonly activation: { readonly machine: string; readonly fingerprint: string; readonly revision: number }
  readonly viewStatus: "absent" | "built" | "failed"
}

export interface TendStationChange {
  readonly at: string
  readonly requestId: string
  readonly stationId: string
  readonly from: string | null
  readonly to: string | null
  readonly files: { readonly added: readonly string[]; readonly changed: readonly string[]; readonly removed: readonly string[]; readonly omitted: number }
  readonly author: { readonly kind: "session"; readonly id: string; readonly machine: string } | { readonly kind: "user" } | { readonly kind: "station"; readonly id: string }
  readonly subject: string
  readonly body: string
  readonly carried?: { readonly slot: string; readonly path: string; readonly from: string }
}

export interface TendSessionFilesPort {
  readonly list: (id: string, path: string) => Promise<SessionFolderListing>
  readonly read: (id: string, path: string, known: SessionFileStamp | null) => Promise<SessionFileReading>
}

export interface TendGardensPort {
  readonly plant: (name: string, parent: string, starter: string, roles: readonly string[]) => Promise<{ readonly id: string }>
  readonly rename: (id: string, name: string) => Promise<void>
  readonly remove: (id: string) => Promise<void>
  readonly transplant: (sessionId: string, gardenId: string) => Promise<void>
  readonly setRoles: (id: string, roles: readonly string[]) => Promise<void>
  readonly board: TendGardenBoardPort
}

export interface TendGardenBoardPort {
  readonly read: (garden: string) => Promise<GardenBoard>
  readonly propose: (garden: string, edit: Readonly<Record<string, unknown>>) => Promise<{ readonly id: string }>
  readonly drop: (garden: string, proposal: string) => Promise<void>
  readonly discard: (garden: string) => Promise<void>
  readonly lock: (garden: string) => Promise<void>
}

export interface TendSessionVerbsPort {
  readonly revive: (id: string, then: ReviveThen) => Promise<void>
  readonly restart: (id: string) => Promise<void>
  readonly move: (id: string, stationId: string) => Promise<void>
  readonly archive: (id: string) => Promise<void>
  readonly restore: (id: string) => Promise<void>
  readonly delete: (id: string) => Promise<void>
  readonly deleteArchived: () => Promise<TendDeleteArchivedResult>
  readonly rename: (
    id: string,
    identity: { displayName: string; subtitle?: string | null; refs?: WireSessionRef[] | null; expectedIdentityRevision: number },
  ) => Promise<void>
  readonly desk: (id: string, desk: string | null) => Promise<void>
  /** Pin the conversation to a named ladder its station's fence allows. */
  readonly pin: (id: string, ladder: string) => Promise<void>
  /** Give the conversation back to its station's ladder. */
  readonly unpin: (id: string) => Promise<void>
  readonly answerAsk: (id: string, input: SessionAnswerAskInput) => Promise<void>
  /** Put a board shape of the session in front of the person: the session's Desk shows it. */
  readonly reveal: (id: string, what: { readonly board: string; readonly shape: string }) => Promise<void>
  /** What an open control on a question opens: the sign-in page (no field), or the file holding a long field's full text. */
  readonly askOpen: (id: string, ask: string, field: string | null) => Promise<AskOpened>
  /** Every question still open on every session of every machine Tend reaches. */
  readonly openAsks: () => Promise<OpenAsksListing>
  /** The session's working folder on its machine, read for the person. */
  readonly files: TendSessionFilesPort
  readonly send: (id: string, body: string, delivery: TendMessageDelivery) => Promise<void>
  readonly messages: (
    id: string,
    afterRevision: number,
  ) => Promise<TendMailboxPage>
  readonly archived: () => Promise<readonly TendArchivedSession[]>
  readonly archivedSince: (revision: string | undefined) => Promise<TendArchivedSince>
  readonly archiveListing?: () => Promise<TendArchiveListing>
}


export type TendChatStreamLine =
  | { readonly kind: "hello"; readonly epoch: number }
  | { readonly kind: "snapshot"; readonly state: unknown }
  | {
      readonly kind: "progress"
      readonly revision: number
      readonly event: ConversationProgressEvent
    }
  | { readonly kind: "end" }

export type TendUploadedFile = {
  readonly type: "file"
  readonly machine: string
  readonly id: string
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
}

export type TendMachineFileUpload = {
  readonly name: string
  readonly mimeType: string
  readonly content: Blob
  readonly note: string | null
}

export interface TendMachineFilesPort {
  readonly upload: (
    machine: string,
    input: TendMachineFileUpload,
  ) => Promise<TendUploadedFile>
  readonly discard: (file: TendUploadedFile) => Promise<void>
}

export interface TendChatPort {
  readonly subscribe: (
    sessionId: string,
    handlers: {
      readonly onLine: (line: TendChatStreamLine) => void
      readonly onClosed: () => void
      readonly onProtocolFailure?: (detail: string) => void
    },
  ) => () => void
  readonly transcript: (sessionId: string, query?: ConversationRead, signal?: AbortSignal) => Promise<unknown>
  readonly agentInfo?: (sessionId: string, program?: string, signal?: AbortSignal) => Promise<unknown>
  readonly programs: (sessionId: string, signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly prompt: (
    sessionId: string,
    input: {
      readonly message: string
      readonly attachments?: readonly TendUploadedFile[]
      readonly delivery: TendMessageDelivery
      readonly invocationId?: string
      readonly recall: string | null
    },
  ) => Promise<ConversationPromptAnswer>
  readonly draft: (sessionId: string, draft: string) => Promise<void>
  readonly fork: (
    sessionId: string,
    entryId: string,
  ) => Promise<ConversationForkAnswer>
  readonly abort: (sessionId: string) => Promise<void>
  readonly withdraw: (sessionId: string, message: string | null) => Promise<ConversationWithdrawAnswer>
  readonly recall: (sessionId: string) => Promise<ConversationRecallAnswer>
  readonly steer: (sessionId: string, message: string) => Promise<void>
  readonly respond: (
    sessionId: string,
    requestId: string,
    answer: ConversationAnswer,
  ) => Promise<void>
  readonly configure: (
    sessionId: string,
    change: TendChatConfigure,
  ) => Promise<void>
}


export type TendGatewayDevice = PairedPhoneView


export type TendGatewayAddress = GatewayAddress

export type TendGatewayCode = NonNullable<GatewayStatus["code"]>

export type TendHomeLink = HomeLinkStatus

export type TendGatewayStatus = GatewayStatus

export interface TendGatewayPort {
  readonly status: () => Promise<TendGatewayStatus>
  readonly configure: (enabled: boolean) => Promise<TendGatewayStatus>
  readonly pair: () => Promise<TendGatewayStatus>
  readonly revoke: (deviceId: string) => Promise<TendGatewayStatus>
  readonly relay: (url: string | null) => Promise<TendGatewayStatus>
  readonly rekey: () => Promise<TendGatewayStatus>
}

export type TendStationDefaultsChange =
  | { readonly model: TendModelRef | null }
  | { readonly agent: AgentOverride | null }

export interface TendAgentsPort {
  readonly policy: () => Promise<AgentPolicyListing>
  readonly configure: (change: AgentPolicyChange) => Promise<AgentPolicyConfigured>
  readonly listAccounts: () => Promise<AgentAccountListing>
  readonly addAccount: (machine: string, program: string, name: string) => Promise<AgentAccountRow>
  readonly removeAccount: (machine: string, program: string, name: string) => Promise<void>
  readonly scheduleAccount: (machine: string, program: string, name: string, availability: readonly CredentialAvailability[]) => Promise<AgentAccountRow>
  readonly probeAccount: (machine: string, program: string, name: string) => Promise<AgentAccountRow>
  readonly beginSignIn: (machine: string, program: string, name: string) => Promise<AgentSignInStarted>
  readonly completeSignIn: (machine: string, key: string, code: string) => Promise<AgentSignInStatus>
  readonly signInStatus: (machine: string, key: string) => Promise<AgentSignInStatus>
  readonly beginProxiedSignIn: (machine: string, server: string) => Promise<ProxiedSignInStarted>
  readonly completeProxiedSignIn: (machine: string, key: string, landing: string) => Promise<ProxiedServerRow>
  readonly signOutProxied: (machine: string, server: string) => Promise<void>
}

export interface TendStation {
  readonly name: string
  readonly origin: "native" | "written"
  readonly stationId?: string
  readonly title?: string
  readonly settings?: {
    readonly schema: Readonly<Record<string, SettingField>>
    readonly values: Readonly<Record<string, unknown>>
    readonly file: string
  }
  readonly needsSetup?: string
}

export interface TendStationCatalog {
  readonly directory: string
  readonly stations: readonly TendStation[]
}

export interface TendDownloadsPort {
  readonly list: () => Promise<DownloadListing>
  readonly retry: (id: string) => Promise<DownloadRecord>
  readonly again: (id: string) => Promise<DownloadRecord>
}

export interface TendClientPort {
  readonly getState: () => TendClientState
  readonly subscribe: (listener: () => void) => () => void
  readonly start: () => Promise<void>
  readonly retry: () => Promise<void>
  /** Join this transport's streams and release its timers when its surface closes. */
  readonly stop?: () => Promise<void>
  readonly updateSettings: (settings: TendSettings) => Promise<void>
  readonly reloadStation: (
    stationId: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  readonly configureStationDefaults: (
    stationId: string,
    change: TendStationDefaultsChange,
  ) => Promise<void>
  readonly patchBoard: (input: BoardPatchRequest) => Promise<void>
  readonly boardArchive: TendBoardArchivePort
  readonly boardComments: TendBoardCommentsPort
  readonly presence: TendBoardPresencePort
  readonly boardCaptures: TendBoardCapturesPort
  readonly releaseStation: (stationId: string) => Promise<void>
  readonly restartStation: (stationId: string) => Promise<void>
  /** The person's own switch for the checks on the machine that holds this
   *  checker station: "off" lets its gated calls run unchecked until "on". */
  readonly switchChecks: (stationId: string, checks: "on" | "off") => Promise<void>
  readonly sendStationHome: (stationId: string) => Promise<void>
  readonly listStations: () => Promise<TendStationCatalog>
  readonly customizeStation: (name: string) => Promise<void>
  readonly configureStation: (
    name: string,
    values: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  readonly listCredentials: () => Promise<CredentialListing>
  readonly enterCredential: (name: string, value: string) => Promise<void>
  readonly loadStation: (request: TendStationLoadRequest) => Promise<TendStationLoadReceipt>
  readonly stationHistory: (stationId: string) => Promise<readonly TendStationChange[]>
  readonly redialMachines: (() => Promise<void>) | null
  readonly listRequests: (stationId: string) => Promise<readonly TendStationRequest[]>
  readonly refuseRequest: (stationId: string, id: string, refusal: string) => Promise<void>
  readonly sessions: TendSessionVerbsPort
  readonly attachment: TendAttachmentPort
  readonly machineFiles: TendMachineFilesPort
  readonly downloads: TendDownloadsPort
  readonly chat: TendChatPort
  readonly fetchViewBundle: (href: string) => Promise<string>
  readonly isolatedViews?: {
    readonly frameUrl: string
    readonly fetchBundle: (href: string) => Promise<string>
    readonly sharesMachine: (stationId: string, otherStationId: string) => boolean
    readonly runsIsolated: (stationId: string) => boolean
    readonly postFrame: (frame: HTMLIFrameElement, port: MessagePort) => void
  }
  readonly dispatchAction: (
    stationId: string,
    action: string,
    input: object,
    start?: TendSessionStart,
  ) => Promise<object>
  readonly stationPrograms: (stationId: string, signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  /** The person's press of a station action from ⌘K, carrying the label of
   *  the page they pressed it from. */
  readonly pressAction: (stationId: string, action: string, input: object, page: string) => Promise<object>
  readonly gateway: TendGatewayPort
  readonly composer: TendComposerPort
  readonly pageFilters: TendPageFiltersPort
  readonly paletteHistory: TendPaletteHistoryPort
  readonly agents: TendAgentsPort
  readonly gardens: TendGardensPort
}


export interface FakeTendClientOptions {
  readonly start?: () => Promise<void>
  readonly retry?: () => Promise<void>
  readonly updateSettings?: (settings: TendSettings) => Promise<void>
  readonly reloadStation?: (
    stationId: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  readonly releaseStation?: (stationId: string) => Promise<void>
  readonly restartStation?: (stationId: string) => Promise<void>
  readonly switchChecks?: (stationId: string, checks: "on" | "off") => Promise<void>
  readonly sendStationHome?: (stationId: string) => Promise<void>
  readonly listStations?: () => Promise<TendStationCatalog>
  readonly customizeStation?: (name: string) => Promise<void>
  readonly configureStation?: (
    name: string,
    values: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  readonly listCredentials?: () => Promise<CredentialListing>
  readonly enterCredential?: (name: string, value: string) => Promise<void>
  readonly loadStation?: (request: TendStationLoadRequest) => Promise<TendStationLoadReceipt>
  readonly stationHistory?: (stationId: string) => Promise<readonly TendStationChange[]>
  readonly redialMachines?: () => Promise<void>
  readonly listRequests?: (stationId: string) => Promise<readonly TendStationRequest[]>
  readonly refuseRequest?: (stationId: string, id: string, refusal: string) => Promise<void>
  readonly configureStationDefaults?: TendClientPort["configureStationDefaults"]
  readonly patchBoard?: (input: BoardPatchRequest) => Promise<void>
  readonly boardArchive?: TendBoardArchivePort
  readonly boardComments?: TendBoardCommentsPort
  readonly presence?: TendBoardPresencePort
  readonly boardCaptures?: TendBoardCapturesPort
  readonly sessions?: TendSessionVerbsPort
  readonly attachment?: TendAttachmentPort
  readonly machineFiles?: TendMachineFilesPort
  readonly downloads?: TendDownloadsPort
  readonly chat?: TendChatPort
  readonly fetchViewBundle?: (href: string) => Promise<string>
  readonly dispatchAction?: (
    stationId: string,
    action: string,
    input: object,
    start?: TendSessionStart,
  ) => Promise<object>
  readonly stationPrograms?: TendClientPort["stationPrograms"]
  readonly pressAction?: TendClientPort["pressAction"]
  readonly gateway?: TendGatewayPort
  readonly composer?: TendComposerPort
  readonly pageFilters?: TendPageFiltersPort
  readonly paletteHistory?: TendPaletteHistoryPort
  readonly agents?: TendAgentsPort
  readonly gardens?: TendGardensPort
}

const deepFreeze = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value
  }
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

export const asProductionRepublishes = (
  snapshot: TendBoardSnapshot,
): TendBoardSnapshot =>
  deepFreeze(JSON.parse(JSON.stringify(snapshot)) as TendBoardSnapshot)

const noDaemon = (): Promise<never> =>
  Promise.reject(new Error("There is no daemon behind this board."))

const sessionVerbsUnavailable: TendSessionVerbsPort = {
  revive: noDaemon,
  restart: noDaemon,
  move: noDaemon,
  archive: noDaemon,
  restore: noDaemon,
  delete: noDaemon,
  deleteArchived: noDaemon,
  rename: noDaemon,
  desk: noDaemon,
  pin: noDaemon,
  unpin: noDaemon,
  answerAsk: noDaemon,
  reveal: noDaemon,
  askOpen: noDaemon,
  openAsks: () => Promise.resolve({ hosts: [], unreachable: [] }),
  files: { list: noDaemon, read: noDaemon },
  send: noDaemon,
  messages: (_id, afterRevision) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  archived: () => Promise.resolve([]),
  archivedSince: () => Promise.resolve({ sessions: [] }),
}

const boardArchiveUnavailable: TendBoardArchivePort = {
  archived: () => Promise.resolve([]),
  restore: noDaemon,
  delete: noDaemon,
}

const boardCommentsUnavailable: TendBoardCommentsPort = {
  draft: noDaemon,
  send: noDaemon,
  reply: noDaemon,
  resolve: noDaemon,
  clearResolved: noDaemon,
  delete: noDaemon,
}

const attachmentUnavailable: TendAttachmentPort = {
  attach: () =>
    Promise.reject(new Error("The Tend session attachment is unavailable.")),
  write: () =>
    Promise.reject(new Error("The Tend session attachment is unavailable.")),
  resize: () =>
    Promise.reject(new Error("The Tend session attachment is unavailable.")),
  detach: () =>
    Promise.reject(new Error("The Tend session attachment is unavailable.")),
}

const chatUnavailableRefusal = (): Promise<never> =>
  Promise.reject(new Error("Conversations are unavailable here."))

const chatUnavailable: TendChatPort = {
  subscribe: (_sessionId, handlers) => {
    queueMicrotask(handlers.onClosed)
    return () => {}
  },
  transcript: chatUnavailableRefusal,
  programs: chatUnavailableRefusal,
  prompt: chatUnavailableRefusal,
  draft: chatUnavailableRefusal,
  fork: chatUnavailableRefusal,
  abort: chatUnavailableRefusal,
  withdraw: chatUnavailableRefusal,
  recall: chatUnavailableRefusal,
  steer: chatUnavailableRefusal,
  respond: chatUnavailableRefusal,
  configure: chatUnavailableRefusal,
}

const machineFilesUnavailable: TendMachineFilesPort = {
  upload: () =>
    Promise.reject(new Error("Machine file uploads are unavailable here.")),
  discard: () => Promise.resolve(),
}

const downloadsUnavailable: TendDownloadsPort = {
  list: () => Promise.resolve({ downloads: [] }),
  retry: noDaemon,
  again: noDaemon,
}

const presenceUnavailable: TendBoardPresencePort = {
  present: ({ viewer }) =>
    Promise.resolve({ kind: viewer.kind, name: viewer.name ?? viewer.kind }),
  absent: () => Promise.resolve(),
}

const boardCapturesUnavailable: TendBoardCapturesPort = {
  listen: noDaemon,
  answer: noDaemon,
}

const gardensUnavailable: TendGardensPort = {
  plant: noDaemon,
  rename: noDaemon,
  remove: noDaemon,
  transplant: noDaemon,
  setRoles: noDaemon,
  board: { read: noDaemon, propose: noDaemon, drop: noDaemon, discard: noDaemon, lock: noDaemon },
}

const agentsUnavailable: TendAgentsPort = {
  policy: noDaemon,
  configure: noDaemon,
  listAccounts: noDaemon,
  addAccount: noDaemon,
  scheduleAccount: noDaemon,
  probeAccount: noDaemon,
  removeAccount: noDaemon,
  beginSignIn: noDaemon,
  completeSignIn: noDaemon,
  signInStatus: noDaemon,
  beginProxiedSignIn: noDaemon,
  completeProxiedSignIn: noDaemon,
  signOutProxied: noDaemon,
}

const gatewayUnavailable: TendGatewayPort = {
  status: () =>
    Promise.resolve({
      enabled: false,
      listening: false,
      port: 0,
      address: null,
      url: null,
      addresses: [],
      away: null,
      devices: [],
      fingerprint: null,
      lines: [],
      relayUrl: null,
      code: null,
    }),
  configure: noDaemon,
  pair: noDaemon,
  revoke: noDaemon,
  relay: noDaemon,
  rekey: noDaemon,
}

export interface FakeTendClient extends TendClientPort {
  readonly publish: (state: TendClientState) => void
}

export const inMemoryPageFilters = (): TendPageFiltersPort => {
  const pages = new Map<string, StoredFilter>()
  return {
    read: async (page) => pages.get(page) ?? null,
    write: async (page, stored) => {
      pages.set(page, stored)
    },
  }
}

export const inMemoryPaletteHistory = (now: () => number): TendPaletteHistoryPort => {
  const runs: PaletteRunRecord[] = []
  return {
    read: async () => (runs.length === 0 ? NO_PALETTE_HISTORY : paletteHistoryOf(runs)),
    record: async (row, query) => {
      runs.push({ row, query, at: now() })
    },
  }
}

export const createFakeTendClient = (
  initialState: TendClientState,
  options: FakeTendClientOptions = {},
): FakeTendClient => {
  const throughTheTrip = (next: TendClientState): TendClientState =>
    next.snapshot === undefined
      ? next
      : { ...next, snapshot: asProductionRepublishes(next.snapshot) }
  let state = throughTheTrip(initialState)
  const listeners = new Set<() => void>()
  const publish = (next: TendClientState) => {
    state = throughTheTrip(next)
    for (const listener of listeners) listener()
  }
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: options.start ?? (() => Promise.resolve()),
    retry: options.retry ?? (() => Promise.resolve()),
    updateSettings:
      options.updateSettings ?? (() => Promise.resolve()),
    reloadStation: options.reloadStation ?? noDaemon,
    releaseStation: options.releaseStation ?? noDaemon,
    restartStation: options.restartStation ?? noDaemon,
    switchChecks: options.switchChecks ?? noDaemon,
    sendStationHome: options.sendStationHome ?? noDaemon,
    listStations: options.listStations ?? noDaemon,
    customizeStation: options.customizeStation ?? noDaemon,
    configureStation: options.configureStation ?? noDaemon,
    listCredentials: options.listCredentials ?? noDaemon,
    enterCredential: options.enterCredential ?? noDaemon,
    loadStation: options.loadStation ?? noDaemon,
    stationHistory: options.stationHistory ?? noDaemon,
    redialMachines: options.redialMachines ?? null,
    listRequests: options.listRequests ?? noDaemon,
    refuseRequest: options.refuseRequest ?? noDaemon,
    configureStationDefaults: options.configureStationDefaults ?? noDaemon,
    patchBoard: options.patchBoard ?? noDaemon,
    boardArchive: options.boardArchive ?? boardArchiveUnavailable,
    boardComments: options.boardComments ?? boardCommentsUnavailable,
    presence: options.presence ?? presenceUnavailable,
    boardCaptures: options.boardCaptures ?? boardCapturesUnavailable,
    sessions: options.sessions ?? sessionVerbsUnavailable,
    attachment: options.attachment ?? attachmentUnavailable,
    machineFiles: options.machineFiles ?? machineFilesUnavailable,
    downloads: options.downloads ?? downloadsUnavailable,
    chat: options.chat ?? chatUnavailable,
    fetchViewBundle: options.fetchViewBundle ?? noDaemon,
    pressAction: options.pressAction ?? noDaemon,
    dispatchAction: options.dispatchAction ?? noDaemon,
    stationPrograms: options.stationPrograms ?? chatUnavailableRefusal,
    gateway: options.gateway ?? gatewayUnavailable,
    agents: options.agents ?? agentsUnavailable,
    gardens: options.gardens ?? gardensUnavailable,
    pageFilters: options.pageFilters ?? inMemoryPageFilters(),
    paletteHistory: options.paletteHistory ?? inMemoryPaletteHistory(() => 0),
    composer: options.composer ?? {
      recent: (model) => {
        const snapshot = state.snapshot
        if (snapshot === undefined) return Promise.resolve()
        const rest = (snapshot.composer?.recents ?? []).filter(
          (entry) => modelValueOf(entry) !== modelValueOf(model),
        )
        publish({ ...state, snapshot: { ...snapshot, composer: { recents: [model, ...rest].slice(0, 5) } } })
        return Promise.resolve()
      },
    },
    publish,
  }
}
