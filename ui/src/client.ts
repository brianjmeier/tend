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

import type { BoardRecord } from "../../src/board-geometry"
import type { BoardPatchInput } from "../../src/tend/index"
import type { ConversationStatus, FrameKind } from "../../src/wire-vocabulary"

// ---------------------------------------------------------------------------
// Settings — the shell's, decoded as served.
// ---------------------------------------------------------------------------

export interface TendSettings {
  readonly appearance: "light" | "dark"
  readonly contextsDirectory: string
}

// ---------------------------------------------------------------------------
// The board (§7), one-to-one with the snapshot document.
// ---------------------------------------------------------------------------

/** The board's whole glance at a conversation — facts only, no transcript
 *  text. Written by the daemon on coarse transitions, so a card can pulse
 *  and stamp without subscribing to the conversation's own stream. */
export interface TendBoardConversation {
  readonly program: string
  readonly status: ConversationStatus
  readonly revision: number
  readonly epoch: number
  readonly pendingRequests: number
  readonly model?: string
  readonly contextPercent?: number
  /** The agent's own `setStatus` hand-line — the glance's one sentence. */
  readonly statusLine?: string
  /** The conversation's whiteboards, by id — the drawing itself, whole.
   *  Absent is none. */
  readonly boards?: Readonly<Record<string, BoardRecord>>
}

export interface TendBoardSession {
  readonly id: string
  readonly displayName: string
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
  readonly card: { readonly context: unknown; readonly agent: unknown }
  /** Present exactly when this session runs an agent conversation. */
  readonly conversation?: TendBoardConversation
}

export interface TendBoardFrame {
  readonly kind: FrameKind
  readonly detail: string
}

/** A model as the daemon names it — the provider and its id, the pair
 *  `sessions.configure` and a spawn both speak. */
export interface TendModelRef {
  readonly provider: string
  readonly modelId: string
}

/** The user's defaults on a context: what its new sessions wear when the
 *  spawn names nothing. Absent means the agent profile decides. */
export interface TendContextDefaults {
  readonly model?: TendModelRef
}

export interface TendBoardContext {
  readonly id: string
  readonly title: string
  /** One reading-daemon clock shared by every context in this snapshot. */
  readonly updatedRevision: number
  readonly defaults?: TendContextDefaults
  /** The context's region draw — opaque. */
  readonly draw: unknown
  readonly view: { readonly href: string; readonly fingerprint: string } | null
  readonly pendingVersion: { readonly fingerprint: string } | null
  readonly sessions: readonly TendBoardSession[]
  readonly frame: TendBoardFrame | null
}

/** Where a context is held, beside the machine its definition declares.
 *  Absent for a context two machines claim — the frame carries that. */
export interface TendBoardMachinePin {
  readonly contextId: string
  readonly pinned: string
  readonly declared: string | null
}

export interface TendBoardSnapshot {
  readonly revision: number
  readonly contexts: readonly TendBoardContext[]
  /** Absent only from a board built by hand: the stream always decodes a
   *  list, empty included. */
  readonly machinePins?: readonly TendBoardMachinePin[]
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

export type TendClientState =
  | {
      readonly status: "connecting"
      readonly settings?: TendSettings
      readonly snapshot?: TendBoardSnapshot
    }
  | {
      readonly status: "ready"
      readonly snapshot: TendBoardSnapshot
      readonly settings: TendSettings
    }
  | {
      readonly status: "unavailable"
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
  | { readonly kind: "context"; readonly contextId: string }

/** One message out of a mailbox, exactly as `sessions.messages` answers it. */
export interface TendSessionMessage {
  readonly id: string
  /** Per-mailbox, monotonic from 1 — what a read cursor is compared against. */
  readonly revision: number
  readonly from: TendMessageAuthor
  readonly body: string
  readonly createdAt: string
}

/** One page of a mailbox: at most 32 messages and the cursor to ask again
 *  from. A page shorter than asked for is the end of the mailbox. */
export interface TendMailboxPage {
  readonly messages: readonly TendSessionMessage[]
  readonly nextRevision: number
}

/** One archived record, as the read procedure answers it (amendment 01). */
export interface TendArchivedSession {
  readonly contextId: string
  readonly id: string
  readonly displayName: string
}

/** The exact host commit a reload caller must see and present before the
 *  old region becomes interactive again. Its revision belongs to the host's
 *  source document, never to the renderer's merged board clock. */
export interface TendReloadReceipt {
  readonly fingerprint: string
  readonly revision: number
}

/** The user's hand on the session verbs (§5) — same routes as everyone. */
export interface TendSessionVerbsPort {
  readonly kill: (id: string) => Promise<void>
  readonly revive: (id: string) => Promise<void>
  readonly move: (id: string, contextId: string) => Promise<void>
  readonly archive: (id: string) => Promise<void>
  readonly restore: (id: string) => Promise<void>
  readonly rename: (id: string, displayName: string) => Promise<void>
  /** The mail verb (§5): the user speaking into a session's mailbox. The
   *  author is stamped by the daemon from this call's credential — the app
   *  never says who it is. */
  readonly send: (id: string, body: string) => Promise<void>
  /** The mail read (§5): one page past `afterRevision`, ascending. Bodies
   *  are fetched here precisely so they never ride the snapshot. */
  readonly messages: (
    id: string,
    afterRevision: number,
  ) => Promise<TendMailboxPage>
  /** The document's archive, read whole — what the Session-history drawer lists. */
  readonly archived: () => Promise<readonly TendArchivedSession[]>
}

// ---------------------------------------------------------------------------
// Conversations (chat-surface S7): the chat port.
// ---------------------------------------------------------------------------

/**
 * One line of a conversation stream, decoded to the envelope only. The
 * payloads (`state`, `event`) are pi-shaped and read tolerantly by the chat
 * controller — an exact-key decode here would break every time pi grows a
 * field, and pi's side of the boundary is somebody else's protocol.
 */
export type TendChatStreamLine =
  | { readonly kind: "hello"; readonly epoch: number }
  | { readonly kind: "snapshot"; readonly state: unknown }
  | {
      readonly kind: "progress"
      readonly revision: number
      readonly event: unknown
    }
  /** The conversation left the board — the stream is over, not idle. */
  | { readonly kind: "end" }

export type TendChatImage = {
  readonly type: "image"
  readonly data: string
  readonly mimeType: string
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
    },
  ) => () => void
  /** The pull-read: `sessions.transcript`, answered tolerantly. */
  readonly transcript: (sessionId: string) => Promise<unknown>
  readonly prompt: (
    sessionId: string,
    input: {
      readonly message: string
      readonly images?: readonly TendChatImage[]
      readonly mode?: "steer" | "followUp"
    },
  ) => Promise<void>
  readonly abort: (sessionId: string) => Promise<void>
  readonly respond: (
    sessionId: string,
    requestId: string,
    response: object,
  ) => Promise<void>
  /** One control change per call: {model} | {thinkingLevel} | {compact}. */
  readonly configure: (sessionId: string, change: object) => Promise<void>
  /** The agent's palette: commands, models, thinking levels, stats. */
  readonly agentInfo: (sessionId: string) => Promise<unknown>
}

export interface TendClientPort {
  readonly getState: () => TendClientState
  readonly subscribe: (listener: () => void) => () => void
  readonly start: () => Promise<void>
  readonly retry: () => Promise<void>
  readonly updateSettings: (settings: TendSettings) => Promise<void>
  /** Promote one context's newest passing version and prove its exact commit.
   *  The App separately owns waiting for that fingerprint to be presented. */
  readonly reloadContext: (
    contextId: string,
    expectedFingerprint: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  /** The user's default model on one context — `null` clears it. Lands
   *  on the record and rides the next snapshot; rejects speakably. */
  readonly configureContext: (
    contextId: string,
    change: { readonly model: TendModelRef | null },
  ) => Promise<void>
  /** Draw on a conversation's whiteboard — `board.patch`, the user's hand.
   *  Lands on the record and rides the next snapshot; rejects speakably. */
  readonly patchBoard: (input: BoardPatchInput) => Promise<void>
  /** Drop one context's machine pin so the next load honors its
   *  definition. Rejects with the daemon's speakable refusal. */
  readonly releaseContext: (contextId: string) => Promise<void>
  readonly sessions: TendSessionVerbsPort
  readonly attachment: TendAttachmentPort
  /** The conversation surface (chat-surface S7). */
  readonly chat: TendChatPort
  /** The §8 view pipeline's read: the built bundle behind a snapshot's
   *  `view.href`, immutable per fingerprint — the source the loader
   *  blob-imports. */
  readonly fetchViewBundle: (href: string) => Promise<string>
  /** A view's hand on its own context's actions (§8): rides
   *  `actions.<contextId>.<action>` and rejects with the daemon's
   *  speakable sentence. */
  readonly dispatchAction: (
    contextId: string,
    action: string,
    input: object,
  ) => Promise<object>
}

// ---------------------------------------------------------------------------
// The fake.
// ---------------------------------------------------------------------------

export interface FakeTendClientOptions {
  readonly start?: () => Promise<void>
  readonly retry?: () => Promise<void>
  readonly updateSettings?: (settings: TendSettings) => Promise<void>
  readonly reloadContext?: (
    contextId: string,
    expectedFingerprint: string,
    signal?: AbortSignal,
  ) => Promise<TendReloadReceipt>
  readonly releaseContext?: (contextId: string) => Promise<void>
  readonly configureContext?: (
    contextId: string,
    change: { readonly model: TendModelRef | null },
  ) => Promise<void>
  readonly patchBoard?: (input: BoardPatchInput) => Promise<void>
  readonly sessions?: TendSessionVerbsPort
  readonly attachment?: TendAttachmentPort
  readonly chat?: TendChatPort
  readonly fetchViewBundle?: (href: string) => Promise<string>
  readonly dispatchAction?: (
    contextId: string,
    action: string,
    input: object,
  ) => Promise<object>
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
  kill: noDaemon,
  revive: noDaemon,
  move: noDaemon,
  archive: noDaemon,
  restore: noDaemon,
  rename: noDaemon,
  send: noDaemon,
  /* Reads, not writes: a daemonless board has an empty archive and empty
     mailboxes, the same way it has an empty snapshot — each drawer renders
     its empty state. */
  messages: (_id, afterRevision) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  archived: () => Promise.resolve([]),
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
  prompt: chatUnavailableRefusal,
  abort: chatUnavailableRefusal,
  respond: chatUnavailableRefusal,
  configure: chatUnavailableRefusal,
  agentInfo: chatUnavailableRefusal,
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
    reloadContext: options.reloadContext ?? noDaemon,
    releaseContext: options.releaseContext ?? noDaemon,
    configureContext: options.configureContext ?? noDaemon,
    patchBoard: options.patchBoard ?? noDaemon,
    sessions: options.sessions ?? sessionVerbsUnavailable,
    attachment: options.attachment ?? attachmentUnavailable,
    chat: options.chat ?? chatUnavailable,
    fetchViewBundle: options.fetchViewBundle ?? noDaemon,
    dispatchAction: options.dispatchAction ?? noDaemon,
    publish,
  }
}
