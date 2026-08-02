import type {
  ContextIssueCode,
  MutationErrorCode,
  SessionIssueCode,
} from "../../src/wire-vocabulary"

export { isSessionAgentStatus, isSessionDisplayName } from "../../src/wire-vocabulary"

export interface TendSettings {
  readonly appearance: "light" | "dark"
  readonly contextsDirectory: string
  readonly repositoryPath: string
  readonly remoteHomes?: readonly string[]
  /**
   * Prop 2 — the shared board — behind its experimental flag. Absent means off,
   * so a settings file that never mentions it gets no board chips, no board
   * column and no board agent tools; only `true` turns them on. Nothing else in
   * the shell gates on it.
   */
  readonly boardEnabled?: boolean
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
        readonly message: "The Tend session attachment is unavailable."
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

export interface TendCanvasSession {
  readonly id: string
  readonly displayName?: string
  readonly agentStatus?: string
  readonly attachmentId: string
  readonly lifecycle?: "starting" | "alive" | "missing"
  readonly activity?: "running" | "idle" | "requires-attention"
  readonly issue?: {
    readonly code: "zellij-unavailable" | "companion-unavailable"
    readonly message: string
  }
  /**
   * The daemon kept what this session was started with, so it can be started
   * again. Absent for every session created before Tend did that — which is
   * why the card asks for this as well as `lifecycle`, rather than offering a
   * Revive button to anything that is not running.
   */
  readonly revivable?: true
  readonly artifacts?: readonly TendArtifactSummary[]
}

/** The board is the artifact whose id is literally "board" — a UI convention,
 * no daemon change. Every board surface in the shell keys off this. */
export const reservedBoardArtifactId = "board"

export interface TendArtifactSummary {
  readonly artifactId: string
  readonly title: string
  readonly lifecycle: "active" | "archived"
  readonly revision: number
  readonly updatedAt: string
}

export type TendArtifactJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly TendArtifactJsonValue[]
  | { readonly [key: string]: TendArtifactJsonValue }

export interface TendArtifactComponent {
  readonly id: string
  readonly type: string
  readonly properties?: Readonly<Record<string, TendArtifactJsonValue>>
  readonly children?: readonly string[]
}

export interface TendArtifactDocument {
  readonly version: 1
  readonly rootComponentId: string
  readonly components: readonly TendArtifactComponent[]
  readonly data: Readonly<Record<string, TendArtifactJsonValue>>
}

export interface TendArtifactView extends TendArtifactSummary {
  readonly sessionId: string
  readonly document: TendArtifactDocument
}

export interface TendArtifactInteraction {
  readonly artifactId: string
  readonly artifactRevision: number
  readonly componentId: string
  readonly actionId: string
  readonly data: Readonly<Record<string, TendArtifactJsonValue>>
}

/**
 * The user's drawn marks handed back to a `canvas` on a session artifact. The
 * marks merge into the document daemon-side (stamped `author: "user"`); the
 * canvas's declared action fires separately with only the counts as data.
 */
export interface TendArtifactCanvasMarks {
  readonly artifactId: string
  readonly artifactRevision: number
  readonly componentId: string
  readonly actionId: string
  readonly add: ReadonlyArray<Readonly<Record<string, TendArtifactJsonValue>>>
  readonly removeIndexes: readonly number[]
}

export interface TendArtifactCanvasMarksResult {
  readonly revision: number
  readonly delivered: boolean
}

export interface TendCanvasIssue {
  readonly code: ContextIssueCode
  readonly message: string
  /**
   * The failure's own sentence, from the context's author — which property and
   * why. Optional, bounded and single-line; `message` remains the copy the
   * renderer supplies for the code, so chrome never depends on this being here.
   */
  readonly detail?: string
}

export interface TendCanvasPresentation {
  readonly revision: number
  readonly status?: {
    readonly text: string
    readonly tone: "neutral" | "positive" | "warning" | "critical"
  }
  /**
   * The context's own JSON, published through `setPresentation({ data })` for
   * its own `tend.view.tsx` to read. Uncapped and opaque — Tend carries it and
   * never looks inside. Absent when the context published none.
   */
  readonly data?: TendArtifactJsonValue
  readonly actions: readonly {
    readonly id: string
    /**
     * Present only for the legacy auto-rendered buttons. A presentation that
     * composes `document` labels its buttons there instead.
     */
    readonly label?: string
  }[]
  /**
   * The context's own inline surface for its region, compiled daemon-side from
   * the board vocabulary and rendered by `ArtifactRenderer` in Tend's voice.
   * Absent leaves the legacy auto-rendered action buttons in place.
   */
  readonly document?: TendArtifactDocument
}

/**
 * That this context ships a `tend.view.tsx`, and which build of it. The module
 * is fetched on demand (`inspectContextView`) and re-imported when the
 * fingerprint changes. `issue` is the bundler's own first line when the view
 * did not build — there is nothing to fetch, and the region says so over the
 * default rendering.
 */
export interface TendCanvasContextView {
  readonly fingerprint: string
  readonly issue?: string
}

/** The built module served by `GET /v1/contexts/:id/view`. */
export interface TendContextViewModule {
  readonly fingerprint: string
  readonly source: string
}

export interface TendCanvasContextExecution {
  readonly kind: "ssh"
  readonly host: string
}

export interface TendCanvasContextBoard {
  readonly revision: number
  readonly attention: boolean
}

/**
 * What a context asks when a session arrives by user gesture, compiled
 * daemon-side from the board vocabulary and carried whole on the snapshot —
 * inline, not summary-plus-fetch, because the drop gesture cannot wait on a
 * round trip to a possibly-remote home. Absent means no question: the move
 * fires the moment the card lands.
 */
export interface TendCanvasContextIntake {
  readonly revision: number
  readonly document: TendArtifactDocument
}

/**
 * The full context board document + revision served by
 * `GET /v1/contexts/:id/board`, fetched lazily when the region chip opens.
 */
export interface TendContextBoardView {
  readonly revision: number
  readonly document: TendArtifactDocument
}

export interface TendCanvasContext {
  readonly id: string
  readonly title: string
  readonly availability: "active" | "unavailable"
  readonly sessions: readonly TendCanvasSession[]
  readonly execution?: TendCanvasContextExecution
  readonly presentation?: TendCanvasPresentation
  /** This context's own React view, when it ships one. */
  readonly view?: TendCanvasContextView
  /**
   * Summary of this context's board (the region chip's call state). `attention`
   * is computed daemon-side, where the document lives. Absent means no board.
   * The document is fetched on demand via `inspectContextBoard`.
   */
  readonly board?: TendCanvasContextBoard
  /** The question this context asks at its door, when it asks one. */
  readonly intake?: TendCanvasContextIntake
  readonly issue?: TendCanvasIssue
  /**
   * Home affiliation, a homeId (`"ssh:<host>"`). Absent means the local home.
   * Assigned by the shell's client layer, never by a daemon: a remote home's
   * contexts always carry it once merged onto the canvas.
   */
  readonly home?: string
  /**
   * True while this context belongs to a remote home whose stream is
   * unreachable and its last-known snapshot is being retained. Shell-assigned
   * like `home` — the canvas-stream decoder rejects any wire context carrying
   * it.
   */
  readonly unreachable?: true
  /**
   * Session ids that flipped to `requires-attention` while this remote home was
   * unreachable, surfaced on the first snapshot after reconnect. Shell-assigned
   * like `home`; the canvas-stream decoder rejects any wire context carrying it.
   */
  readonly attentionWhileAway?: readonly string[]
}

export interface TendCanvasSnapshot {
  readonly revision: number
  readonly contexts: readonly TendCanvasContext[]
}

export interface TendHomeView {
  readonly id: string
  readonly host: string
  readonly status: "connected" | "connecting" | "unreachable"
  readonly issue?: {
    readonly code: string
    readonly message: string
  }
}

export interface TendHomeProvisionStage {
  readonly id: string
  readonly ok: boolean
  readonly detail?: string
}

export interface TendHomeProvisionResult {
  readonly host: string
  readonly stages: readonly TendHomeProvisionStage[]
}

export interface TendSessionView {
  readonly id: string
  readonly displayName?: string
  readonly agentStatus?: string
  readonly attachmentId: string
  readonly contextId: string
  readonly archived: boolean
  readonly lifecycle?: "starting" | "alive" | "missing"
  readonly activity?: "running" | "idle" | "requires-attention"
  readonly issue?: {
    readonly code: SessionIssueCode
    readonly message: string
  }
  readonly revivable?: true
}

export interface TendContextBuilderSession {
  readonly id: string
  readonly name: string
  readonly attachmentId: string
}

/**
 * Every code a failed RPC can arrive with. Taken from the shared wire
 * vocabulary rather than restated here, because a code the daemon can raise and
 * this list does not name gets reported to the person as "invalid response"
 * instead of as whatever actually went wrong.
 */
export type TendMutationErrorCode = MutationErrorCode

export class TendMutationError extends Error {
  readonly code: TendMutationErrorCode

  constructor(code: TendMutationErrorCode, message: string) {
    super(message)
    this.name = "TendMutationError"
    this.code = code
  }
}

export type TendClientState =
  | {
      readonly status: "connecting"
      readonly settings?: TendSettings
      readonly snapshot?: TendCanvasSnapshot
      readonly homes?: readonly TendHomeView[]
    }
  | {
      readonly status: "ready"
      readonly snapshot: TendCanvasSnapshot
      readonly settings: TendSettings
      readonly homes?: readonly TendHomeView[]
    }
  | {
      readonly status: "unavailable"
      readonly issue: {
        readonly code:
          | "daemon-unavailable"
          | "protocol-unavailable"
          | "registry-unavailable"
          | "contexts-unavailable"
          /**
           * The renderer's own conclusion, not a code any daemon sends: the
           * local daemon is healthy and was built from a different Tend. It
           * sits beside the wire codes because the canvas is equally
           * unavailable either way — but unlike them it is never retried, so
           * whoever renders it must not offer a retry as the fix.
           */
          | "daemon-build-skew"
        readonly message: string
      }
      readonly snapshot?: TendCanvasSnapshot
      readonly settings?: TendSettings
      readonly homes?: readonly TendHomeView[]
    }

export interface TendClientPort {
  readonly getState: () => TendClientState
  readonly subscribe: (listener: () => void) => () => void
  readonly start: () => Promise<void>
  readonly retry: () => Promise<void>
  readonly openContextSource: (contextId: string) => Promise<void>
  /**
   * Moves a session into another context. `data` carries the destination's
   * intake answers when the move came through its intake panel; the
   * destination's `onSessionArrive` receives them before the move commits.
   */
  readonly transferSession: (
    sessionId: string,
    toContextId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<TendSessionView>
  readonly archiveSession: (sessionId: string) => Promise<TendSessionView>
  readonly inspectArchivedSessions: () => Promise<readonly TendSessionView[]>
  readonly restoreSession: (sessionId: string) => Promise<TendSessionView>
  /**
   * Starts a session's program again from the launch the daemon kept. The
   * session keeps its identity, so nothing pointing at it has to be reopened —
   * the next snapshot simply reports it alive.
   */
  readonly reviveSession: (sessionId: string) => Promise<TendSessionView>
  readonly setSessionDisplayName: (
    sessionId: string,
    displayName: string | null,
  ) => Promise<TendSessionView>
  readonly sendSessionInput: (
    sessionId: string,
    input: string,
  ) => Promise<void>
  readonly inspectArtifacts: (
    sessionId: string,
  ) => Promise<readonly TendArtifactView[]>
  readonly dispatchArtifactInteraction: (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) => Promise<void>
  readonly applyArtifactCanvasMarks: (
    sessionId: string,
    marks: TendArtifactCanvasMarks,
  ) => Promise<TendArtifactCanvasMarksResult>
  readonly inspectContextBoard: (
    contextId: string,
  ) => Promise<TendContextBoardView>
  /** The built `tend.view.tsx` this context ships, for the region to import. */
  readonly inspectContextView: (
    contextId: string,
  ) => Promise<TendContextViewModule>
  readonly startContextBuilder: () => Promise<TendContextBuilderSession>
  /**
   * Runs one action a context published. `data` carries the bound input values
   * of the surface that dispatched it — a component-composed presentation or
   * board answering with a typed reply. Omitted for a plain button.
   */
  readonly invokeContextAction: (
    contextId: string,
    actionId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<void>
  readonly updateSettings: (settings: TendSettings) => Promise<void>
  readonly provisionHome: (host: string) => Promise<TendHomeProvisionResult>
  readonly attachment: TendAttachmentPort
}

export interface FakeTendClientOptions {
  readonly start?: () => Promise<void>
  readonly retry?: () => Promise<void>
  readonly openContextSource?: (contextId: string) => Promise<void>
  readonly transferSession?: (
    sessionId: string,
    toContextId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<TendSessionView>
  readonly archiveSession?: (sessionId: string) => Promise<TendSessionView>
  readonly inspectArchivedSessions?: () => Promise<
    readonly TendSessionView[]
  >
  readonly restoreSession?: (sessionId: string) => Promise<TendSessionView>
  readonly reviveSession?: (sessionId: string) => Promise<TendSessionView>
  readonly setSessionDisplayName?: (
    sessionId: string,
    displayName: string | null,
  ) => Promise<TendSessionView>
  readonly sendSessionInput?: (
    sessionId: string,
    input: string,
  ) => Promise<void>
  readonly inspectArtifacts?: (
    sessionId: string,
  ) => Promise<readonly TendArtifactView[]>
  readonly dispatchArtifactInteraction?: (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) => Promise<void>
  readonly applyArtifactCanvasMarks?: (
    sessionId: string,
    marks: TendArtifactCanvasMarks,
  ) => Promise<TendArtifactCanvasMarksResult>
  readonly inspectContextBoard?: (
    contextId: string,
  ) => Promise<TendContextBoardView>
  readonly inspectContextView?: (
    contextId: string,
  ) => Promise<TendContextViewModule>
  readonly startContextBuilder?: () => Promise<TendContextBuilderSession>
  readonly invokeContextAction?: (
    contextId: string,
    actionId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<void>
  readonly updateSettings?: (settings: TendSettings) => Promise<void>
  readonly provisionHome?: (host: string) => Promise<TendHomeProvisionResult>
  readonly attachment?: TendAttachmentPort
}

/* The fake used to hand the app whatever object a test wrote — unfrozen, with
   every untouched context carried across publishes **by reference**. Production
   does the opposite: a snapshot arrives as JSON, the canvas-stream decoder walks
   it into a wholly new deeply frozen graph, and the client layer merges homes on
   top of that. Nothing survives a publish by identity, and nothing the app holds
   can be written to. A fake steadier than the thing it stands for is not a
   convenience, it is a blind spot — it is why the intake panel could compare its
   document by object identity, close itself mid-typing whenever any agent
   anywhere printed a line, and have no test able to see it.

   Rebuilt through JSON rather than by hand: the round trip cannot forget a
   nested field the way a hand-written copy can, and it also refuses anything a
   snapshot could never really hold — `undefined` in an array, a function, a
   cycle.

   Note what this deliberately does *not* do: re-run `decodeSnapshot`. That
   decodes the **wire**, and this port sits one step later — after the client
   layer has stamped `home`, `unreachable` and `attentionWhileAway`, which the
   wire decoder rejects on purpose. Nor is the decoder idempotent: it accepts an
   issue only with its *wire* sentence and hands back the *safe* one, so its own
   output will not go through it twice. Running it here would have meant
   rewriting eight tests into a vocabulary this boundary does not speak, four of
   them the very tests covering the shell-assigned fields. Freezing and
   rebuilding is the property production actually has here; wire validation
   belongs to `canvas-stream.test.ts`, which does it against the wire. */
const deepFreeze = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value
  }
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

/**
 * What a publish has to survive before a test may believe it. Exported so the
 * harnesses in `App.test.tsx` that publish snapshots themselves — rather than
 * through this fake — hold the same line from the same implementation, instead
 * of each carrying its own JSON round trip that can drift from this one.
 *
 * Parity target: `canvas-stream.ts`'s `decodeSnapshot` (the `Object.freeze` at
 * its return, and the 17 in that file). This is the freeze-and-rebuild half of
 * what it does, deliberately without the wire validation — see
 * `createFakeTendClient` below for why that half cannot live here.
 */
export const asProductionRepublishes = (
  snapshot: TendCanvasSnapshot,
): TendCanvasSnapshot =>
  deepFreeze(JSON.parse(JSON.stringify(snapshot)) as TendCanvasSnapshot)

const throughTheCodec = asProductionRepublishes

export const createFakeTendClient = (
  initialState: TendClientState,
  options: FakeTendClientOptions = {},
): TendClientPort => {
  let state =
    initialState.snapshot === undefined
      ? initialState
      : { ...initialState, snapshot: throughTheCodec(initialState.snapshot) }
  const listeners = new Set<() => void>()

  const publishSnapshot = (snapshot: TendCanvasSnapshot) => {
    if (state.snapshot === undefined) return
    state = { ...state, snapshot: throughTheCodec(snapshot) }
    for (const listener of listeners) listener()
  }

  const findSession = (sessionId: string) => {
    const snapshot = state.snapshot
    if (snapshot === undefined) return undefined
    for (const context of snapshot.contexts) {
      const session = context.sessions.find((candidate) =>
        candidate.id === sessionId,
      )
      if (session !== undefined) return { context, session }
    }
    return undefined
  }

  const transferSession = async (sessionId: string, toContextId: string) => {
    const found = findSession(sessionId)
    const snapshot = state.snapshot
    if (found !== undefined && snapshot !== undefined) {
      publishSnapshot({
        revision: snapshot.revision + 1,
        contexts: snapshot.contexts.map((context) => {
          if (context.id === found.context.id) {
            return {
              ...context,
              sessions: context.sessions.filter(
                (session) => session.id !== sessionId,
              ),
            }
          }
          if (context.id === toContextId) {
            return {
              ...context,
              sessions: [...context.sessions, found.session],
            }
          }
          return context
        }),
      })
    }
    return {
      id: sessionId,
      attachmentId: found?.session.attachmentId ?? "fake-attachment",
      contextId: toContextId,
      archived: false,
      ...(found?.session.lifecycle === undefined
        ? {}
        : { lifecycle: found.session.lifecycle }),
      ...(found?.session.activity === undefined
        ? {}
        : { activity: found.session.activity }),
      ...(found?.session.issue === undefined
        ? {}
        : { issue: found.session.issue }),
    }
  }

  const archiveSession = async (sessionId: string) => {
    const found = findSession(sessionId)
    const snapshot = state.snapshot
    if (found !== undefined && snapshot !== undefined) {
      publishSnapshot({
        revision: snapshot.revision + 1,
        contexts: snapshot.contexts.map((context) =>
          context.id !== found.context.id
            ? context
            : {
                ...context,
                sessions: context.sessions.filter(
                  (session) => session.id !== sessionId,
                ),
              },
        ),
      })
    }
    return {
      id: sessionId,
      attachmentId: found?.session.attachmentId ?? "fake-attachment",
      contextId: found?.context.id ?? "fake-context",
      archived: true,
      ...(found?.session.lifecycle === undefined
        ? {}
        : { lifecycle: found.session.lifecycle }),
      ...(found?.session.activity === undefined
        ? {}
        : { activity: found.session.activity }),
      ...(found?.session.issue === undefined
        ? {}
        : { issue: found.session.issue }),
    }
  }

  const setSessionDisplayName = async (
    sessionId: string,
    displayName: string | null,
  ) => {
    const found = findSession(sessionId)
    const snapshot = state.snapshot
    if (found !== undefined && snapshot !== undefined) {
      publishSnapshot({
        revision: snapshot.revision + 1,
        contexts: snapshot.contexts.map((context) =>
          context.id !== found.context.id
            ? context
            : {
                ...context,
                sessions: context.sessions.map((session) => {
                  if (session.id !== sessionId) return session
                  const { displayName: _previousDisplayName, ...stable } = session
                  return {
                    ...stable,
                    ...(displayName === null ? {} : { displayName }),
                  }
                }),
              },
        ),
      })
    }
    return {
      id: sessionId,
      ...(displayName === null ? {} : { displayName }),
      attachmentId: found?.session.attachmentId ?? "fake-attachment",
      contextId: found?.context.id ?? "fake-context",
      archived: false,
      ...(found?.session.lifecycle === undefined
        ? {}
        : { lifecycle: found.session.lifecycle }),
      ...(found?.session.activity === undefined
        ? {}
        : { activity: found.session.activity }),
      ...(found?.session.issue === undefined
        ? {}
        : { issue: found.session.issue }),
    }
  }

  const restoreSession = async (sessionId: string) => ({
    id: sessionId,
    attachmentId: "fake-attachment",
    contextId: "fake-context",
    archived: false,
  })

  /* The daemon answers a revive by publishing a snapshot in which the session
     is alive again, and the card's Revive button disappears because of that
     snapshot and nothing else. A fake that only resolved would leave every
     test asserting on a button that never goes away for the same reason
     production's would. */
  const reviveSession = async (sessionId: string) => {
    const found = findSession(sessionId)
    const snapshot = state.snapshot
    if (found !== undefined && snapshot !== undefined) {
      publishSnapshot({
        revision: snapshot.revision + 1,
        contexts: snapshot.contexts.map((context) =>
          context.id !== found.context.id
            ? context
            : {
                ...context,
                sessions: context.sessions.map((session) =>
                  session.id !== sessionId
                    ? session
                    : { ...session, lifecycle: "alive" as const },
                ),
              },
        ),
      })
    }
    return {
      id: sessionId,
      attachmentId: found?.session.attachmentId ?? "fake-attachment",
      contextId: found?.context.id ?? "fake-context",
      archived: false,
      lifecycle: "alive" as const,
      ...(found?.session.revivable === undefined
        ? {}
        : { revivable: found.session.revivable }),
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start: options.start ?? (async () => undefined),
    retry: options.retry ?? (async () => undefined),
    openContextSource: options.openContextSource ?? (async () => undefined),
    transferSession: options.transferSession ?? transferSession,
    archiveSession: options.archiveSession ?? archiveSession,
    inspectArchivedSessions: options.inspectArchivedSessions ?? (async () => []),
    restoreSession: options.restoreSession ?? restoreSession,
    reviveSession: options.reviveSession ?? reviveSession,
    setSessionDisplayName:
      options.setSessionDisplayName ?? setSessionDisplayName,
    sendSessionInput: options.sendSessionInput ?? (async () => undefined),
    inspectArtifacts: options.inspectArtifacts ?? (async () => []),
    dispatchArtifactInteraction:
      options.dispatchArtifactInteraction ?? (async () => undefined),
    applyArtifactCanvasMarks:
      options.applyArtifactCanvasMarks ??
      (async (_sessionId, marks) => ({
        revision: marks.artifactRevision + 1,
        delivered: true,
      })),
    inspectContextBoard:
      options.inspectContextBoard ??
      (async () => {
        throw new TendMutationError(
          "artifact-not-found",
          "The Tend artifact is unavailable.",
        )
      }),
    inspectContextView:
      options.inspectContextView ??
      (async () => {
        throw new TendMutationError(
          "context-view-unavailable",
          "That context view is no longer available. Refresh the canvas, then try again.",
        )
      }),
    startContextBuilder:
      options.startContextBuilder ??
      (async () => ({
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "fake-context-builder-attachment",
      })),
    invokeContextAction: options.invokeContextAction ?? (async () => undefined),
    updateSettings: options.updateSettings ?? (async () => undefined),
    provisionHome:
      options.provisionHome ??
      (async (host) => ({ host, stages: [] })),
    attachment:
      options.attachment ??
      {
        attach: async () => undefined,
        write: async () => undefined,
        resize: async () => undefined,
        detach: async () => undefined,
      },
  }
}
