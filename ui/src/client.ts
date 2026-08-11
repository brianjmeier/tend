/**
 * The renderer's view of the world: the canvas as decoded off the wire
 * (§7), the client port the app holds, and the fake that stands in for it
 * under test.
 *
 * The canvas types mirror the snapshot exactly — facts and opaque draws,
 * nothing interpreted. `draw` and both card slots are `unknown` on purpose:
 * Tend transports them to the components that declared their shapes and
 * never looks inside.
 *
 * The port is deliberately small. Verbs join it as they are built —
 * take-over, kill, move arrive with sessions — and nothing rides here that
 * the wire no longer speaks.
 */

import type { FrameKind } from "../../src/wire-vocabulary"

// ---------------------------------------------------------------------------
// Settings — the shell's, decoded as served.
// ---------------------------------------------------------------------------

export interface TendSettings {
  readonly appearance: "light" | "dark"
  readonly contextOrder: "recent" | "directory"
  readonly contextsDirectory: string
  readonly repositoryPath: string
}

// ---------------------------------------------------------------------------
// The canvas (§7), one-to-one with the snapshot document.
// ---------------------------------------------------------------------------

export interface TendCanvasSession {
  readonly id: string
  readonly displayName: string
  readonly alive: boolean
  /** The session's recorded machine — compared, never interpreted. */
  readonly machine: string
  /** The adapter's self-declared terminal id — same deal. */
  readonly terminal: string
  /** Two independent draws; both opaque paint. */
  readonly card: { readonly context: unknown; readonly agent: unknown }
}

export interface TendCanvasFrame {
  readonly kind: FrameKind
  readonly detail: string
}

export interface TendCanvasContext {
  readonly id: string
  readonly title: string
  /** One reading-daemon clock shared by every context in this snapshot. */
  readonly updatedRevision: number
  /** The context's region draw — opaque. */
  readonly draw: unknown
  readonly view: { readonly href: string; readonly fingerprint: string } | null
  readonly pendingVersion: { readonly fingerprint: string } | null
  readonly sessions: readonly TendCanvasSession[]
  readonly frame: TendCanvasFrame | null
}

export interface TendCanvasSnapshot {
  readonly revision: number
  readonly contexts: readonly TendCanvasContext[]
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
      readonly snapshot?: TendCanvasSnapshot
    }
  | {
      readonly status: "ready"
      readonly snapshot: TendCanvasSnapshot
      readonly settings: TendSettings
    }
  | {
      readonly status: "unavailable"
      readonly issue: {
        readonly code: TendClientIssueCode
        readonly message: string
      }
      readonly snapshot?: TendCanvasSnapshot
      readonly settings?: TendSettings
    }

/** One archived record, as the read procedure answers it (amendment 01). */
export interface TendArchivedSession {
  readonly contextId: string
  readonly id: string
  readonly displayName: string
}

/** The exact host commit a reload caller must see and present before the
 *  old region becomes interactive again. Its revision belongs to the host's
 *  source document, never to the renderer's merged canvas clock. */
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
  /** The document's archive, read whole — what the Session-history drawer lists. */
  readonly archived: () => Promise<readonly TendArchivedSession[]>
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
  readonly sessions: TendSessionVerbsPort
  readonly attachment: TendAttachmentPort
  /** The §8 view pipeline's read: the built bundle behind a snapshot's
   *  `view.href`, immutable per fingerprint — the source the loader
   *  blob-imports. */
  readonly fetchViewBundle: (href: string) => Promise<string>
  /** A view's hand on its own context's commands (§8): rides
   *  `commands.<contextId>.<command>` and rejects with the daemon's
   *  speakable sentence. */
  readonly dispatchCommand: (
    contextId: string,
    command: string,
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
  readonly sessions?: TendSessionVerbsPort
  readonly attachment?: TendAttachmentPort
  readonly fetchViewBundle?: (href: string) => Promise<string>
  readonly dispatchCommand?: (
    contextId: string,
    command: string,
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
  snapshot: TendCanvasSnapshot,
): TendCanvasSnapshot =>
  deepFreeze(JSON.parse(JSON.stringify(snapshot)) as TendCanvasSnapshot)

/* Honest by default: a harness with no daemon refuses the verbs the way
   production would refuse without a socket — a test that needs them passes
   its own spies. */
const sessionVerbsUnavailable: TendSessionVerbsPort = {
  kill: () => Promise.reject(new Error("There is no daemon behind this canvas.")),
  revive: () =>
    Promise.reject(new Error("There is no daemon behind this canvas.")),
  move: () => Promise.reject(new Error("There is no daemon behind this canvas.")),
  archive: () =>
    Promise.reject(new Error("There is no daemon behind this canvas.")),
  restore: () =>
    Promise.reject(new Error("There is no daemon behind this canvas.")),
  rename: () =>
    Promise.reject(new Error("There is no daemon behind this canvas.")),
  /* A read, not a write: a daemonless canvas has an empty archive, the same
     way it has an empty snapshot — the drawer renders its empty state. */
  archived: () => Promise.resolve([]),
}

/* The reads a view rides refuse the same way: no daemon, no bundle, no
   command route — a test that renders a custom view passes its own. */
const fetchViewBundleUnavailable = (): Promise<string> =>
  Promise.reject(new Error("There is no daemon behind this canvas."))

const dispatchCommandUnavailable = (): Promise<object> =>
  Promise.reject(new Error("There is no daemon behind this canvas."))

const reloadContextUnavailable = (): Promise<TendReloadReceipt> =>
  Promise.reject(new Error("There is no daemon behind this canvas."))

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
    reloadContext: options.reloadContext ?? reloadContextUnavailable,
    sessions: options.sessions ?? sessionVerbsUnavailable,
    attachment: options.attachment ?? attachmentUnavailable,
    fetchViewBundle: options.fetchViewBundle ?? fetchViewBundleUnavailable,
    dispatchCommand: options.dispatchCommand ?? dispatchCommandUnavailable,
    publish,
  }
}
