/**
 * The renderer's view of the world: the board as decoded off the wire
 * (§7), the client port the app holds, and the fake that stands in for it
 * under test.
 *
 * The board types mirror the snapshot exactly — facts and opaque draws,
 * nothing interpreted. `draw` and both card slots are `unknown` on purpose:
 * Tend transports them to the components that declared their shapes and
 * never looks inside.
 *
 * The port is deliberately small. Verbs join it as they are built —
 * take-over, kill, move arrive with sessions — and nothing rides here that
 * the wire no longer speaks.
 */

import type { BoardRecord } from "../../boards/src/board-geometry"
import type { ConversationRead } from "./conversation-pages"
import type { CredentialListing } from "./credentials-wire"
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
  BoardCommentDraftInput,
  BoardCommentReplyInput,
  BoardCommentResolveInput,
  BoardCommentsSendInput,
  BoardPatchInput,
  ConversationAnswer,
  ConversationProgramsAnswer,
  ConversationSettingChange,
  MessageDelivery,
  MessageMeta,
  SettingField,
} from "../../tend/src/index"
import type { ConversationProgressEvent } from "./conversation-wire"
import type { ConversationAsk, ConversationInterruption, ConversationStatus, FrameKind, WireSessionRef } from "./wire-vocabulary"

// ---------------------------------------------------------------------------
// Settings — the shell's, decoded as served.
// ---------------------------------------------------------------------------

export interface TendSettings {
  readonly appearance: "light" | "dark" | "system"
  readonly stationsDirectory: string
}

/** The native shell's one-time account of bundled station sources offered at
 * first install. It is connection metadata only: clients display the result
 * and never treat it as settings or execute work from it. */
export interface TendInitialSources {
  readonly available: readonly {
    readonly name: string
    readonly directory: string
  }[]
  readonly outcome: {
    readonly status: "complete" | "skipped-existing" | "incomplete"
    readonly detail?: string
  }
  /** A packaged, inert source-preparation utility and the source tree it
   * reads. The renderer may show these paths; it never invokes the script. */
  readonly preparation?: {
    readonly script: string
    readonly sourceDirectory: string
  }
}

export type TendChatConfigure = ConversationSettingChange

// ---------------------------------------------------------------------------
// The board (§7), one-to-one with the snapshot document.
// ---------------------------------------------------------------------------

/** The board's whole glance at a conversation — facts only, no transcript
 *  text. Written by the daemon on coarse transitions, so a card can pulse
 *  and stamp without subscribing to the conversation's own stream. */
export interface TendBoardConversation {
  /** The program's catalog id — what a renderer finds a shipped program's
   *  mark by. Shown as the mark, never as text. */
  readonly program: string
  /** The program's name: the mark's tooltip and accessible name, and the
   *  menu row's text. Absent only from an older daemon's glance. */
  readonly programLabel?: string
  /** An authored program's own mark — SVG path data in a 24×24 box, filled
   *  with the text color. Absent: a shipped program's mark by `program`,
   *  else a neutral glyph with the name's initial. */
  readonly programIcon?: string
  readonly status: ConversationStatus
  readonly revision: number
  readonly epoch: number
  readonly pendingRequests: number
  readonly interruptedTurn?: ConversationInterruption
  readonly model?: string
  /** The effort the child is thinking at, as pi names it ("xhigh") — the
   *  card's chip beside the model (ledger 223). Absent from an older
   *  daemon's glance, and from a lane that never said. */
  readonly thinkingLevel?: string
  readonly contextPercent?: number
  /** The agent's own `setStatus` hand-line — the glance's one sentence. */
  readonly statusLine?: string
  /** What a waiting child is asking, in its own words: the pending dialog's
   *  title, else its message's first line (ledger 127). Present only while
   *  it waits; absent from an older daemon's glance. */
  readonly question?: string
  /** The shape of that ask (R10) — the request id an answer names, its
   *  kind, a select's options — so a row can answer where it stands.
   *  Present only while it waits; absent from an older daemon's glance. */
  readonly ask?: ConversationAsk
  /** The conversation's whiteboards, by id — the drawing itself, whole.
   *  Absent is none. */
  readonly boards?: Readonly<Record<string, BoardRecord>>
  /** The hands on each board right now — who else is looking, the same
   *  fact on every renderer. Absent is nobody. */
  readonly boardViewers?: Readonly<Record<string, readonly TendBoardViewer[]>>
}

/** One hand on a board: what it is, what it calls itself, when it came. */
export interface TendBoardViewer {
  readonly kind: "desktop" | "phone" | "tablet"
  readonly name: string
  readonly since: string
}

/** A renderer's own hand, as it announces itself. The daemon names it — a
 *  phone by its pairing, the desktop by the machine — so `name` here is
 *  only what this renderer would guess, kept for telling its own hand
 *  apart before the daemon has answered. */
export interface TendBoardViewerIdentity {
  readonly kind: TendBoardViewer["kind"]
  readonly name?: string
  /** This renderer's own handle (one per page load): two phones wearing the
   *  same name are still two hands on the daemon. Never drawn. */
  readonly id?: string
}

/** The face the daemon recorded for a hand: the heartbeat's answer. */
export interface TendBoardViewerFace {
  readonly kind: TendBoardViewer["kind"]
  readonly name: string
}

/** Presence on a board (board-presence.ts): the heartbeat and the goodbye
 *  a renderer sends while a board is on its screen. */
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
  readonly inputRevision?: number
  readonly displayName: string
  readonly subtitle?: string
  /** What the session is on: chips beside its name, each a desk to open. */
  readonly refs?: WireSessionRef[]
  readonly alive: boolean
  /** The session's recorded machine — compared, never interpreted. */
  readonly machine: string
  /** The adapter's self-declared terminal id — same deal. */
  readonly terminal: string
  /** The whole mail summary (§7): how far the mailbox has been spoken to
   *  and how much it holds. Bodies never ride the snapshot — they are
   *  fetched through `sessions.messages` when someone opens the drawer. */
  readonly mail: { readonly revision: number; readonly count: number }
  /** Two independent draws; both opaque paint. */
  readonly card: { readonly station: unknown; readonly agent: unknown }
  /** Present exactly when this session runs an agent conversation. */
  readonly conversation?: TendBoardConversation
  /** When it was spawned / last moved (ISO) — the ages rows print
   *  (ledger 18 a). Absent for a moment on records from before the clock. */
  readonly createdAt?: string
  readonly lastActiveAt?: string
  /** The session that delegated this one (same station): the tether. */
  readonly parentId?: string
  /** How this session's desk was left, exactly as the desk wrote it down
   *  (DK-08). **Opaque**: the shell carries these bytes from the daemon to
   *  the desk and back, and nothing in core — not this package, not the
   *  decoders, not the renderer — reads a field of them. Absent = never
   *  arranged, so a desk opens on its own default. */
  readonly desk?: string
  /** Kept out of every list the person reads; still opens by key. */
  readonly unlisted?: true
}

/** One titled action a station declares (ledger 177): its route name, the
 *  verb people see, whether it is the + and whether it needs a form. */
export interface TendStationAction {
  readonly name: string
  readonly title: string
  readonly primary?: true
  readonly takesInput: boolean
}

export interface TendBoardFrame {
  readonly kind: FrameKind
  readonly detail: string
}

/** A model as the daemon names it — the id, beside its provider for a
 *  program that routes through one: what `sessions.configure` and a spawn
 *  both speak. */
export type TendModelRef = AgentModel

/** What a session start picks (AG-03): the catalog id of the program a
 *  conversation the action spawns starts on. */
export interface TendSessionStart {
  readonly program: string
}

/** The user's defaults on a station: what its new sessions wear when the
 *  spawn names nothing. Absent means the agent profile decides. */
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
  readonly pendingVersion: { readonly fingerprint: string } | null
  readonly sessions: readonly TendBoardSession[]
  readonly frame: TendBoardFrame | null
  /** The icon the definition declares, a name from the kit's vocabulary;
   *  absent = the renderer's fallback (ledger 177). */
  readonly icon?: string
  /** The definition's titled actions, for ⌘K and the +. */
  readonly actions?: readonly TendStationAction[]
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
}

/** Where a board lives: on a conversation, or on a station — the two owners
 *  `board.patch` knows. The canvas and the desk address boards by this. */
export type BoardAddress =
  | { readonly session: string }
  | { readonly station: string }

/** `board.patch` as the renderer sends it: the session form the daemon has
 *  always taken, or a station owner beside it. */
export type BoardPatchRequest = BoardPatchInput & { readonly station?: string }

/** Where a station is held, beside the machine its definition declares.
 *  Absent for a station two machines claim — the frame carries that. */
export interface TendBoardMachinePin {
  readonly stationId: string
  readonly pinned: string
  readonly declared: string | null
}

export interface TendBoardSnapshot {
  readonly revision: number
  readonly stations: readonly TendBoardStation[]
  /** Absent only from a board built by hand: the stream always decodes a
   *  list, empty included. */
  readonly machinePins?: readonly TendBoardMachinePin[]
  /** The composer's model recents (ledger 59), the reading daemon's own. */
  readonly composer?: { readonly recents: readonly TendModelRef[] }
}

/** The composer's verbs: `composer.recent` notes a chosen model. */
export interface TendComposerPort {
  readonly recent: (model: TendModelRef) => Promise<void>
}

// ---------------------------------------------------------------------------
// The attachment port — take-over's transport, owned by the shell's PTY.
// ---------------------------------------------------------------------------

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
        /** The daemon's speakable refusal when there is one ("revive it
         *  first", "adapter is gone"); the fixed transport sentence
         *  otherwise. */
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

// ---------------------------------------------------------------------------
// The client port and its state.
// ---------------------------------------------------------------------------

export type TendClientIssueCode =
  /** The daemon cannot be reached or will not speak. Retry may fix it. */
  | "daemon-unavailable"
  /**
   * The renderer's own conclusion, not a code any daemon sends: the local
   * daemon is healthy and was built from a different Tend. It is never
   * retried — whoever renders it must not offer a retry as the fix.
   */
  | "daemon-build-skew"
  /** The stream said something this renderer refuses. Retry may fix it. */
  | "protocol-unavailable"
  /**
   * The daemon's network arm answered 401: this device holds no credential
   * it accepts (never paired, or revoked). Never retried — the phone entry
   * renders the pairing screen instead.
   */
  | "device-unpaired"
  /**
   * This phone's Tend app signs a session proof older than the daemon
   * accepts (D038, amended by LD-10a). Never retried and never unpaired —
   * the phone entry asks for an app update; the key and pairing stand.
   */
  | "session-proof-outdated"

export type TendClientState =
  | {
      readonly status: "connecting"
      readonly initialSources?: TendInitialSources
      readonly settings?: TendSettings
      readonly snapshot?: TendBoardSnapshot
      /**
       * Why this connect is happening, when it is worth a word: the shell
       * started the local daemon again after it exited on its own. Cleared
       * by the next `ready`.
       */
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

/** Who spoke, as the wire stamped it (§5) — never as input claimed it. */
export type TendMessageAuthor =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string }

/** Where a request stands, exactly as `requests.list` answers it. `by` is
 *  who answered — absent only on the refusal Tend writes when the receiver
 *  leaves the daemon. */
export type TendRequestOutcome =
  | { readonly state: "pending" }
  | { readonly state: "settled"; readonly result: unknown; readonly at: string; readonly by?: TendMessageAuthor }
  | { readonly state: "refused"; readonly refusal: string; readonly at: string; readonly by?: TendMessageAuthor }

/** One request between stations (SDK-08), whole: `kind` is the sender's
 *  label and `input`/`result` its JSON — carried and shown, never read. */
export interface TendStationRequest {
  readonly id: string
  readonly from: TendMessageAuthor
  readonly to: string
  readonly kind: string
  readonly input: unknown
  readonly openedAt: string
  readonly outcome: TendRequestOutcome
}

/** How committed mail enters a recipient mid-turn (§5). */
export type TendMessageDelivery = MessageDelivery

/** What the daemon stamped beside a body: the delivery named, the station
 *  (and action) the send went through, and that station's tags. */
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

/** One archived record, as the read procedure answers it (amendment 01). */
export interface TendArchivedSession {
  readonly stationId: string
  readonly id: string
  readonly displayName: string
  readonly subtitle?: string
  readonly refs?: WireSessionRef[]
}

/** The archive as `sessions.archived` answers it: every archived session
 *  the daemon could list, and the machines it could not reach — named,
 *  never hidden (h8: an unreachable machine never empties the page). */
export interface TendArchiveListing {
  readonly sessions: readonly TendArchivedSession[]
  readonly unreachable: readonly { readonly machineId: string; readonly detail: string }[]
}

/** The bulk archived-session delete receipt. Remote machines that could not
 *  be reached stay named so the Archive page can keep its retry banner. */
export interface TendDeleteArchivedResult {
  readonly deleted: number
  readonly skipped: number
  readonly unreachable?: readonly { readonly machineId: string; readonly detail: string }[]
}

/** One closed board as the Archive drawer reads it. */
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

/** The person's hand on a board's comments (`board.comments.*`). What they
 *  do lands on the board record and rides the next snapshot — drafts
 *  included, to every device the person holds — so nothing here is read
 *  back but the new draft's id and the ids a send marked sent. Each rejects
 *  with the daemon's speakable sentence; a refused send keeps the drafts. */
export interface TendBoardCommentsPort {
  /** A new draft (`target`), or a draft's words rewritten (`comment`). */
  readonly draft: (input: BoardCommentDraftInput) => Promise<{ readonly comment: string }>
  /** Every draft on the board, or the ones named, to one session as one
   *  message — marked sent in the same commit. */
  readonly send: (input: BoardCommentsSendInput) => Promise<{ readonly sent: readonly string[] }>
  readonly reply: (input: BoardCommentReplyInput) => Promise<void>
  /** `resolved: false` opens a resolved comment again. */
  readonly resolve: (input: BoardCommentResolveInput) => Promise<void>
  readonly delete: (input: BoardCommentDeleteInput) => Promise<void>
}

/** The exact host commit a reload caller must see and present before the
 *  old region becomes interactive again. Its revision belongs to the host's
 *  source document, never to the renderer's merged board clock. */
export interface TendReloadReceipt {
  readonly fingerprint: string
  readonly revision: number
}

/** The user's hand on `stations.load` (CB-01): a local source directory
 *  copied — never linked — under the stations directory as
 *  `destinationName`, then activated. `create` refuses an existing
 *  destination; the same `requestId` recovers the same operation, so a
 *  retry of unchanged input reuses it and changed input takes a fresh one. */
export interface TendStationLoadRequest {
  readonly requestId: string
  readonly source: { readonly machine: "local"; readonly directory: string }
  readonly destinationName: string
  readonly operation: { readonly kind: "create" }
}

/** What the daemon answers once the copy is admitted and activated. */
export interface TendStationLoadReceipt {
  readonly requestId: string
  readonly stationId: string
  readonly destinationName: string
  readonly activation: { readonly machine: string; readonly fingerprint: string; readonly revision: number }
  readonly viewStatus: "absent" | "built" | "failed"
}

/** One entry of a station's change log (WC-08): who changed it in place,
 *  when, between which digests, which files, and the commit message the
 *  change carried — `stations.history`, newest first. */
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
}

/** The user's hand on the session verbs (§5) — same routes as everyone. */
export interface TendSessionVerbsPort {
  readonly revive: (id: string) => Promise<void>
  readonly move: (id: string, stationId: string) => Promise<void>
  readonly archive: (id: string) => Promise<void>
  readonly restore: (id: string) => Promise<void>
  readonly delete: (id: string) => Promise<void>
  readonly deleteArchived: () => Promise<TendDeleteArchivedResult>
  readonly rename: (
    id: string,
    identity: { displayName: string; subtitle?: string | null; refs?: WireSessionRef[] | null },
  ) => Promise<void>
  /** Remember how this session's desk was left (DK-08): the desk's own
   *  bytes, stored beside the session and handed back on the next snapshot.
   *  `null` forgets it. Nothing on this side of the wire looks inside. */
  readonly desk: (id: string, desk: string | null) => Promise<void>
  /** The mail verb (§5): the user speaking into a session's mailbox. The
   *  author is stamped by the daemon from this call's credential — the app
   *  never says who it is. The delivery is always named. */
  readonly send: (id: string, body: string, delivery: TendMessageDelivery) => Promise<void>
  /** The mail read (§5): one page past `afterRevision`, ascending. Bodies
   *  are fetched here precisely so they never ride the snapshot. */
  readonly messages: (
    id: string,
    afterRevision: number,
  ) => Promise<TendMailboxPage>
  /** The document's archive, read whole — what the Session-history drawer lists. */
  readonly archived: () => Promise<readonly TendArchivedSession[]>
  /** The same read with the unreachable machines named; absent on a port
   *  that cannot name them (a fake, the phone's daemonless stand-in). */
  readonly archiveListing?: () => Promise<TendArchiveListing>
}

// ---------------------------------------------------------------------------
// Conversations (chat-surface S7): the chat port.
// ---------------------------------------------------------------------------

/**
 * One line of a conversation stream, decoded to the envelope and, for
 * progress, to the event: Tend's own reading vocabulary
 * (`conversation-wire.ts`), checked exactly. The snapshot is Tend's too;
 * the chat controller reads it tolerantly because the pager may defer an
 * oversized control field, and an older daemon's snapshot may omit one.
 */
export type TendChatStreamLine =
  | { readonly kind: "hello"; readonly epoch: number }
  | { readonly kind: "snapshot"; readonly state: unknown }
  | {
      readonly kind: "progress"
      readonly revision: number
      readonly event: ConversationProgressEvent
    }
  /** The conversation left the board — the stream is over, not idle. */
  | { readonly kind: "end" }

export type TendUploadedFile = {
  readonly type: "file"
  readonly machine: string
  readonly id: string
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
}

export type TendMachineFileUpload = Omit<
  TendUploadedFile,
  "type" | "id" | "machine"
> & { readonly data: string }

/** Machine-owned file transfer, independent of any conversation. */
export interface TendMachineFilesPort {
  readonly upload: (
    machine: string,
    input: TendMachineFileUpload,
  ) => Promise<TendUploadedFile>
  readonly discard: (file: TendUploadedFile) => Promise<void>
}

/** The conversation surface (chat-surface §5): one stream in, the verbs
 *  out. Implemented by the shell bridge and the live harness; refused
 *  politely by the daemonless fake. */
export interface TendChatPort {
  /** Open the session's conversation stream. Answers the disposer. */
  readonly subscribe: (
    sessionId: string,
    handlers: {
      readonly onLine: (line: TendChatStreamLine) => void
      readonly onClosed: () => void
      /** Deterministic protocol/size refusal, distinct from transient loss. */
      readonly onProtocolFailure?: (detail: string) => void
    },
  ) => () => void
  /** The pull-read: `sessions.transcript`, answered tolerantly. */
  readonly transcript: (sessionId: string, query?: ConversationRead, signal?: AbortSignal) => Promise<unknown>
  /** Refresh a live program's description or read a resting program's
   *  authored model catalog. Older or test ports may omit this read; the
   *  stream description remains the fallback. */
  readonly agentInfo?: (sessionId: string, program?: string) => Promise<unknown>
  /** The pull-read: `sessions.programs` — the machine's programs and the
   *  record's current one. */
  readonly programs: (sessionId: string, signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  /** `invocationId` makes the send exactly-once at the daemon (its
   *  invocation store, daemon-server §6): a re-send under the same id
   *  replays the stored answer instead of prompting twice. */
  readonly prompt: (
    sessionId: string,
    input: {
      readonly message: string
      readonly attachments?: readonly TendUploadedFile[]
      /** A delivery mode the program declared, in its own words (SDK-03
       *  design §9.20); the daemon refuses an undeclared one. */
      readonly mode?: string
      readonly invocationId?: string
      /** The words as typed, kept for the composer's ↑ / ↓; null keeps none. */
      readonly recall: string | null
    },
  ) => Promise<void>
  /** Replace the conversation's daemon-backed unsent composer text. */
  readonly draft: (sessionId: string, draft: string) => Promise<void>
  readonly fork: (
    sessionId: string,
    entryId: string,
  ) => Promise<{ readonly cancelled: boolean; readonly text: string; readonly id?: string }>
  readonly abort: (sessionId: string) => Promise<void>
  /** Answer a pending ask in the desk's closed shape: a choice from the
   *  ask's own options, the person's words, or a cancel. */
  readonly respond: (
    sessionId: string,
    requestId: string,
    answer: ConversationAnswer,
  ) => Promise<void>
  /** One setting change per call, by the id the program described. */
  readonly configure: (
    sessionId: string,
    change: TendChatConfigure,
  ) => Promise<void>
}

// ---------------------------------------------------------------------------
// The phone gateway (mobile §1): the daemon's network arm, as the desktop
// governs it over the private socket.
// ---------------------------------------------------------------------------

export type TendGatewayDevice = PairedPhoneView


/** One address the arm could bind — the overlay's when there is one. */
export type TendGatewayAddress = GatewayAddress

/** A pairing code as the daemon holds it: the short code a phone types,
 *  the URL a QR carries (`#pair=<code>`), and when it dies. */
export type TendGatewayCode = NonNullable<GatewayStatus["code"]>

/** The home link: the daemon's outbound line to the Tend relay, and where
 *  a phone reaches this Mac while it holds. */
export type TendHomeLink = HomeLinkStatus

export type TendGatewayStatus = GatewayStatus

/** The desktop's hand on the gateway: socket-only procedures, never a
 *  phone's. Every verb answers the whole status so the section redraws. */
export interface TendGatewayPort {
  readonly status: () => Promise<TendGatewayStatus>
  readonly configure: (enabled: boolean) => Promise<TendGatewayStatus>
  /** Mint (or replace) the pairing code. Refuses while the gateway is off. */
  readonly pair: () => Promise<TendGatewayStatus>
  readonly revoke: (deviceId: string) => Promise<TendGatewayStatus>
  /** Dial another relay (null: the app's own). Redials at once. */
  readonly relay: (url: string | null) => Promise<TendGatewayStatus>
  /** A new seal key: every paired phone must scan again. */
  readonly rekey: () => Promise<TendGatewayStatus>
}

export type TendStationDefaultsChange =
  | { readonly model: TendModelRef | null }
  | { readonly agent: AgentOverride | null }

/** Settings › Agents: the daemon's one view model of the agent policy and
 *  accounts, fanned in across machines, and the user's verbs on it. An
 *  account verb names the machine whose account it is. Every verb rejects
 *  with the daemon's speakable refusal. */
export interface TendAgentsPort {
  readonly policy: () => Promise<AgentPolicyListing>
  /** Fanned out to every reachable machine; the answer names who took it. */
  readonly configure: (change: AgentPolicyChange) => Promise<AgentPolicyConfigured>
  readonly listAccounts: () => Promise<AgentAccountListing>
  readonly addAccount: (machine: string, program: string, name: string) => Promise<AgentAccountRow>
  readonly removeAccount: (machine: string, program: string, name: string) => Promise<void>
  readonly beginSignIn: (machine: string, program: string, name: string) => Promise<AgentSignInStarted>
  readonly completeSignIn: (machine: string, key: string, code: string) => Promise<AgentSignInStatus>
  readonly signInStatus: (machine: string, key: string) => Promise<AgentSignInStatus>
}

/** One station the board lists: a directory from a shipped or user root. */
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

/** The stations a host lists and the directory it reads written ones from. */
export interface TendStationCatalog {
  readonly directory: string
  readonly stations: readonly TendStation[]
}

export interface TendClientPort {
  readonly getState: () => TendClientState
  readonly subscribe: (listener: () => void) => () => void
  readonly start: () => Promise<void>
  readonly retry: () => Promise<void>
  readonly updateSettings: (settings: TendSettings) => Promise<void>
  /** Promote one station's newest passing version and prove its exact commit.
   *  The App separately owns waiting for that fingerprint to be presented. */
  readonly reloadStation: (
    stationId: string,
    expectedFingerprint: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  /** The user's default on one station — its model, or its agent
   *  override — `null` clears it. Lands on the record and rides the next
   *  snapshot; rejects speakably. */
  readonly configureStationDefaults: (
    stationId: string,
    change: TendStationDefaultsChange,
  ) => Promise<void>
  /** Draw on a conversation's whiteboard — `board.patch`, the user's hand.
   *  Lands on the record and rides the next snapshot; rejects speakably. */
  readonly patchBoard: (input: BoardPatchRequest) => Promise<void>
  /** Closed-board history: summaries in, the ordinary board patch on restore. */
  readonly boardArchive: TendBoardArchivePort
  /** The person's comments on a board: draft, send, reply, resolve, delete. */
  readonly boardComments: TendBoardCommentsPort
  readonly presence: TendBoardPresencePort
  /** Drop one station's machine pin so the next load honors its
   *  definition. Rejects with the daemon's speakable refusal. */
  readonly releaseStation: (stationId: string) => Promise<void>
  /** The stations the board lists. */
  readonly listStations: () => Promise<TendStationCatalog>
  /** Copy a shipped station into the user's stations directory under its own
   *  name; from then on it is theirs. Rejects with the daemon's speakable
   *  refusal. */
  readonly customizeStation: (name: string) => Promise<void>
  /** Write one station's settings from the user's answers; the daemon
   *  validates them against the station's declaration and reloads. Rejects
   *  with the daemon's speakable refusal. */
  readonly configureStation: (
    name: string,
    values: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  /** Spawn a conversation in the station's own directory with the daemon's
   *  refusal as its brief — Tend is agent first: a station that cannot run
   *  still gets one. Rejects with the daemon's speakable refusal. */
  readonly repairStation: (name: string) => Promise<{ readonly sessionId: string }>
  /** Every host's declared credentials, entered or not — names and a yes/no,
   *  never a value (CFG-05). */
  readonly listCredentials: () => Promise<CredentialListing>
  /** Enter a value for a credential a station on the reading daemon's own
   *  host declares; the value goes to that host's store and nowhere else.
   *  Rejects with the daemon's speakable refusal. */
  readonly enterCredential: (name: string, value: string) => Promise<void>
  /** Copy a local source directory under the stations directory and
   *  activate it — `stations.load`, the user's hand (CB-01). Rejects with
   *  the daemon's speakable refusal. */
  readonly loadStation: (request: TendStationLoadRequest) => Promise<TendStationLoadReceipt>
  /** A station's change log, newest first — `stations.history`. */
  readonly stationHistory: (stationId: string) => Promise<readonly TendStationChange[]>
  /** The requests addressed to or opened by a station, whole, oldest first
   *  — `requests.list`. */
  readonly listRequests: (stationId: string) => Promise<readonly TendStationRequest[]>
  /** Refuse a pending request by hand, as the person, saying why in one
   *  line — `requests.settle` with a refusal (Brian, 2026-09-24). The
   *  request is one read among `stationId`'s: the settle goes to the
   *  machine that holds that station. Rejects with the daemon's speakable
   *  refusal. */
  readonly refuseRequest: (stationId: string, id: string, refusal: string) => Promise<void>
  readonly sessions: TendSessionVerbsPort
  readonly attachment: TendAttachmentPort
  /** Files already copied into their destination machine's Tend store. */
  readonly machineFiles: TendMachineFilesPort
  /** The conversation surface (chat-surface S7). */
  readonly chat: TendChatPort
  /** The §8 view pipeline's read: the built bundle behind a snapshot's
   *  `view.href`, immutable per fingerprint — the source the loader
   *  blob-imports. */
  readonly fetchViewBundle: (href: string) => Promise<string>
  /** Native machine selection: source is fetched as inert data and imported
   * only by an opaque-origin frame. Parent view imports are refused. */
  readonly isolatedViews?: { readonly frameUrl: string; readonly fetchBundle: (href: string) => Promise<string> }
  /** A view's hand on its own station's actions (§8): rides
   *  `actions.<stationId>.<action>` and rejects with the daemon's
   *  speakable sentence. With `start`, the same action rides
   *  `stations.start` (AG-03): a conversation it spawns without naming a
   *  program starts on the picked one. */
  readonly dispatchAction: (
    stationId: string,
    action: string,
    input: object,
    start?: TendSessionStart,
  ) => Promise<object>
  /** The start picker's read (AG-03): `stations.programs` — every program
   *  the station's machine offers a session that does not exist yet, each
   *  with where it stands, and the declared agent as `currentProgram`. */
  readonly stationPrograms: (stationId: string, signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  /** The phone gateway's governance (mobile §1). */
  readonly gateway: TendGatewayPort
  /** The composer's recents (ledger 59). */
  readonly composer: TendComposerPort
  readonly agents: TendAgentsPort
}

// ---------------------------------------------------------------------------
// The fake.
// ---------------------------------------------------------------------------

export interface FakeTendClientOptions {
  readonly start?: () => Promise<void>
  readonly retry?: () => Promise<void>
  readonly updateSettings?: (settings: TendSettings) => Promise<void>
  readonly reloadStation?: (
    stationId: string,
    expectedFingerprint: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  readonly releaseStation?: (stationId: string) => Promise<void>
  readonly listStations?: () => Promise<TendStationCatalog>
  readonly customizeStation?: (name: string) => Promise<void>
  readonly configureStation?: (
    name: string,
    values: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  readonly repairStation?: (name: string) => Promise<{ readonly sessionId: string }>
  readonly listCredentials?: () => Promise<CredentialListing>
  readonly enterCredential?: (name: string, value: string) => Promise<void>
  readonly loadStation?: (request: TendStationLoadRequest) => Promise<TendStationLoadReceipt>
  readonly stationHistory?: (stationId: string) => Promise<readonly TendStationChange[]>
  readonly listRequests?: (stationId: string) => Promise<readonly TendStationRequest[]>
  readonly refuseRequest?: (stationId: string, id: string, refusal: string) => Promise<void>
  readonly configureStationDefaults?: TendClientPort["configureStationDefaults"]
  readonly patchBoard?: (input: BoardPatchRequest) => Promise<void>
  readonly boardArchive?: TendBoardArchivePort
  readonly boardComments?: TendBoardCommentsPort
  readonly presence?: TendBoardPresencePort
  readonly sessions?: TendSessionVerbsPort
  readonly attachment?: TendAttachmentPort
  readonly machineFiles?: TendMachineFilesPort
  readonly chat?: TendChatPort
  readonly fetchViewBundle?: (href: string) => Promise<string>
  readonly dispatchAction?: (
    stationId: string,
    action: string,
    input: object,
    start?: TendSessionStart,
  ) => Promise<object>
  readonly stationPrograms?: TendClientPort["stationPrograms"]
  readonly gateway?: TendGatewayPort
  /** The composer verbs; absent, the fake moves the model to the head of
   *  its own snapshot's recents and republishes. */
  readonly composer?: TendComposerPort
  readonly agents?: TendAgentsPort
}

/* The fake must not be steadier than the thing it stands for: production
   snapshots arrive as JSON walked into a wholly new deeply frozen graph, so
   the fake publishes through the same trip — nothing survives a publish by
   identity, and nothing the app holds can be written to. */
const deepFreeze = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value
  }
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

/**
 * What a publish has to survive before a test may believe it. Exported so
 * harnesses that publish snapshots themselves hold the same line from the
 * same implementation.
 */
export const asProductionRepublishes = (
  snapshot: TendBoardSnapshot,
): TendBoardSnapshot =>
  deepFreeze(JSON.parse(JSON.stringify(snapshot)) as TendBoardSnapshot)

/* The one refusal a daemonless harness has to give, in one sentence: every
   verb and every read that needs a socket answers with it. Arguments are
   ignored — there is nothing behind this to hand them to. */
const noDaemon = (): Promise<never> =>
  Promise.reject(new Error("There is no daemon behind this board."))

/* Honest by default: a harness with no daemon refuses the verbs the way
   production would refuse without a socket — a test that needs them passes
   its own spies. */
const sessionVerbsUnavailable: TendSessionVerbsPort = {
  revive: noDaemon,
  move: noDaemon,
  archive: noDaemon,
  restore: noDaemon,
  delete: noDaemon,
  deleteArchived: noDaemon,
  rename: noDaemon,
  desk: noDaemon,
  send: noDaemon,
  /* Reads, not writes: a daemonless board has an empty archive and empty
     mailboxes, the same way it has an empty snapshot — each drawer renders
     its empty state. */
  messages: (_id, afterRevision) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  archived: () => Promise.resolve([]),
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

/** The daemonless refusal, like the attachment's: a stream that closes
 *  immediately, verbs that say why. A test that needs a conversation
 *  passes its own port. */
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
  respond: chatUnavailableRefusal,
  configure: chatUnavailableRefusal,
}

const machineFilesUnavailable: TendMachineFilesPort = {
  upload: () =>
    Promise.reject(new Error("Machine file uploads are unavailable here.")),
  discard: () => Promise.resolve(),
}

/* No daemon, nobody to tell: a heartbeat with no daemon is silence, not
   a refusal — presence is a courtesy, never a verb a screen waits on. */
const presenceUnavailable: TendBoardPresencePort = {
  present: ({ viewer }) =>
    Promise.resolve({ kind: viewer.kind, name: viewer.name ?? viewer.kind }),
  absent: () => Promise.resolve(),
}

const agentsUnavailable: TendAgentsPort = {
  policy: noDaemon,
  configure: noDaemon,
  listAccounts: noDaemon,
  addAccount: noDaemon,
  removeAccount: noDaemon,
  beginSignIn: noDaemon,
  completeSignIn: noDaemon,
  signInStatus: noDaemon,
}

/* No daemon, no gateway: the read answers "off, nowhere to bind, nobody
   paired" — the same empty state a daemonless board gives its drawers —
   and the verbs refuse. */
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

export const createFakeTendClient = (
  initialState: TendClientState,
  options: FakeTendClientOptions = {},
): FakeTendClient => {
  const throughTheTrip = (next: TendClientState): TendClientState =>
    next.snapshot === undefined
      ? next
      : { ...next, snapshot: asProductionRepublishes(next.snapshot) }
  /* The initial state takes the same trip a publish does — a fake whose
     first snapshot is live-by-identity is steadier than the thing it
     stands for, which is the blind spot this fake exists to close. */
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
    /* The reads a view rides refuse the same way the verbs do: no daemon, no
       bundle, no action route — a test that renders a custom view passes its
       own. */
    reloadStation: options.reloadStation ?? noDaemon,
    releaseStation: options.releaseStation ?? noDaemon,
    listStations: options.listStations ?? noDaemon,
    customizeStation: options.customizeStation ?? noDaemon,
    configureStation: options.configureStation ?? noDaemon,
    repairStation: options.repairStation ?? noDaemon,
    listCredentials: options.listCredentials ?? noDaemon,
    enterCredential: options.enterCredential ?? noDaemon,
    loadStation: options.loadStation ?? noDaemon,
    stationHistory: options.stationHistory ?? noDaemon,
    listRequests: options.listRequests ?? noDaemon,
    refuseRequest: options.refuseRequest ?? noDaemon,
    configureStationDefaults: options.configureStationDefaults ?? noDaemon,
    patchBoard: options.patchBoard ?? noDaemon,
    boardArchive: options.boardArchive ?? boardArchiveUnavailable,
    boardComments: options.boardComments ?? boardCommentsUnavailable,
    presence: options.presence ?? presenceUnavailable,
    sessions: options.sessions ?? sessionVerbsUnavailable,
    attachment: options.attachment ?? attachmentUnavailable,
    machineFiles: options.machineFiles ?? machineFilesUnavailable,
    chat: options.chat ?? chatUnavailable,
    fetchViewBundle: options.fetchViewBundle ?? noDaemon,
    dispatchAction: options.dispatchAction ?? noDaemon,
    stationPrograms: options.stationPrograms ?? chatUnavailableRefusal,
    gateway: options.gateway ?? gatewayUnavailable,
    agents: options.agents ?? agentsUnavailable,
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
