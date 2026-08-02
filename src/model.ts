import { Schema } from "effect"
import {
  ArtifactDocumentSchema,
  ArtifactSummarySchema,
  type ArtifactDocument,
  type ArtifactJsonValue,
  type ArtifactSummary,
} from "./artifact"
import {
  ContextPresentationActionMetadataSchema,
  ContextPresentationDataSchema,
  ContextPresentationStatusSchema,
  type ContextDefinition,
} from "./context"
import type {
  SessionAgentStatus,
  SessionActivity,
  SessionIssue,
  SessionLifecycle,
  SessionView,
} from "./session"
import {
  SessionAttachmentIdSchema,
  SessionAgentStatusSchema,
  SessionActivitySchema,
  SessionDisplayNameSchema,
  SessionIssueSchema,
  SessionLifecycleSchema,
} from "./session"
import {
  CONTEXT_ISSUE_WIRE_MESSAGES,
  isContextIssueDetail,
  type ContextIssueCode,
} from "./wire-vocabulary"

export interface CanvasSession {
  readonly id: string
  readonly displayName?: string
  readonly agentStatus?: SessionAgentStatus
  readonly attachmentId: string
  readonly activity?: SessionActivity
  readonly lifecycle?: SessionLifecycle
  readonly issue?: SessionIssue
  /** Present only when reviving this session would be allowed to try. */
  readonly revivable?: true
  readonly artifacts?: readonly ArtifactSummary[]
}

/**
 * The UI-safe subset of a context's session execution target: enough to say
 * where sessions run, while the working directory and command prefix remain
 * inside the trusted context runtime.
 */
export interface CanvasContextExecution {
  readonly kind: "ssh"
  readonly host: string
}

/**
 * The serializable, UI-safe subset of a context's presentation. In
 * particular, action handlers remain inside the trusted context runtime.
 */
export interface CanvasContextPresentation {
  readonly revision: number
  readonly status?: {
    readonly text: string
    readonly tone: "neutral" | "positive" | "warning" | "critical"
  }
  /**
   * The context's own JSON, for the context's own view. Uncapped and opaque:
   * Tend carries it and never reads it.
   */
  readonly data?: ArtifactJsonValue
  readonly actions: readonly {
    readonly id: string
    readonly label?: string
  }[]
  /**
   * The compiled inline surface a context authored for its region, when it
   * authored one. Unlike a board (summary on the snapshot, document behind a
   * fetch) this rides inline: it is capped small so the canvas stays a glance,
   * and the region has nowhere to hide a round trip.
   */
  readonly document?: ArtifactDocument
}

/**
 * That this context ships a `tend.view.tsx`, and which build of it. The module
 * itself is served on demand by `GET /v1/contexts/:id/view` — it is generated
 * JavaScript, and a snapshot republishes whenever any agent anywhere prints a
 * line.
 *
 * `issue` is the bundler's own first line when the view failed to build. The
 * field is present either way, because "this context has a view" is what the
 * renderer needs to know before it can say anything honest about it; with an
 * issue there is nothing to fetch and the region renders the default view.
 */
export interface CanvasContextView {
  readonly fingerprint: string
  readonly issue?: string
}

/**
 * The UI-safe summary of a context's board: enough for the region chip to show
 * a call state without shipping the document on every snapshot. The document
 * itself is served on demand by `GET /v1/contexts/:id/board`.
 *
 * `attention` is always false today. It meant "the compiled board holds an
 * `ask`", and `ask` retired with the semantic component vocabulary — an agent
 * that needs you says so on the agent-status channel and draws the question.
 * The field stays: it is the wire's shape, the renderer reads it, and it is the
 * seat a future call state sits in.
 */
export interface CanvasContextBoard {
  readonly revision: number
  readonly attention: boolean
}

/**
 * What a context asks at its door, compiled and carried whole. Inline like a
 * presentation surface rather than summary-plus-fetch like a board: the drop
 * gesture has nowhere to hide a round trip, least of all to a remote home. The
 * 16-component / 4 KB cap is what pays for that.
 */
export interface CanvasContextIntake {
  readonly revision: number
  readonly document: ArtifactDocument
}

export interface CanvasContext {
  readonly id: string
  readonly title: string
  readonly availability: "active" | "unavailable"
  readonly sessions: readonly CanvasSession[]
  readonly execution?: CanvasContextExecution
  readonly presentation?: CanvasContextPresentation
  readonly view?: CanvasContextView
  readonly board?: CanvasContextBoard
  readonly intake?: CanvasContextIntake
  readonly issue?: CanvasIssue
}


export interface CanvasSnapshot {
  readonly revision: number
  readonly contexts: readonly CanvasContext[]
}

/**
 * What is wrong with a context, on its region. Code and exact sentence both
 * come from the shared wire vocabulary — the renderer refuses any pairing it
 * does not find in the same table.
 */
const ContextIssueDetailSchema = Schema.String.pipe(
  Schema.filter(isContextIssueDetail, {
    message: () => "must be bounded trimmed single-line text",
  }),
)

const contextIssueSchema = <Code extends ContextIssueCode>(code: Code) =>
  Schema.Struct({
    code: Schema.Literal(code),
    message: Schema.Literal(CONTEXT_ISSUE_WIRE_MESSAGES[code]),
    /**
     * The one sentence from the context's own author — which property, and
     * why. Additive and optional: `message` stays the coded literal the
     * renderer re-supplies from its own table, so the code keeps driving the
     * copy and the chrome whether or not a detail came with it.
     */
    detail: Schema.optional(ContextIssueDetailSchema),
  })

export const CanvasIssueSchema = Schema.Union(
  contextIssueSchema("duplicate-context-id"),
  contextIssueSchema("context-discovery-failed"),
  contextIssueSchema("context-reload-failed"),
  contextIssueSchema("context-runtime-failed"),
)

export type CanvasIssue = typeof CanvasIssueSchema.Type

export const CanvasSessionSchema = Schema.Struct({
  id: Schema.String,
  displayName: Schema.optional(SessionDisplayNameSchema),
  agentStatus: Schema.optional(SessionAgentStatusSchema),
  attachmentId: SessionAttachmentIdSchema,
  activity: Schema.optional(SessionActivitySchema),
  lifecycle: Schema.optional(SessionLifecycleSchema),
  issue: Schema.optional(SessionIssueSchema),
  revivable: Schema.optional(Schema.Literal(true)),
  artifacts: Schema.optional(Schema.Array(ArtifactSummarySchema)),
})

export const CanvasContextPresentationSchema = Schema.Struct({
  revision: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
  status: Schema.optional(ContextPresentationStatusSchema),
  data: Schema.optional(ContextPresentationDataSchema),
  actions: Schema.Array(ContextPresentationActionMetadataSchema).pipe(
    Schema.filter(
      (actions) =>
        actions.length <= 8 &&
        new Set(actions.map(({ id }) => id)).size === actions.length,
      {
        message: () =>
          "must include at most 8 actions with distinct identities",
      },
    ),
  ),
  document: Schema.optional(ArtifactDocumentSchema),
})

export const CanvasContextViewSchema = Schema.Struct({
  fingerprint: Schema.String.pipe(
    Schema.filter((value) => value.length > 0 && value.length <= 128, {
      message: () => "must be a bounded non-empty string",
    }),
  ),
  issue: Schema.optional(ContextIssueDetailSchema),
})

export const CanvasContextBoardSchema = Schema.Struct({
  revision: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
  attention: Schema.Boolean,
})

export const CanvasContextIntakeSchema = Schema.Struct({
  revision: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
  document: ArtifactDocumentSchema,
})

export const CanvasContextExecutionSchema = Schema.Struct({
  kind: Schema.Literal("ssh"),
  host: Schema.String,
})

export const CanvasContextSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  availability: Schema.Literal("active", "unavailable"),
  sessions: Schema.Array(CanvasSessionSchema),
  execution: Schema.optional(CanvasContextExecutionSchema),
  presentation: Schema.optional(CanvasContextPresentationSchema),
  view: Schema.optional(CanvasContextViewSchema),
  board: Schema.optional(CanvasContextBoardSchema),
  intake: Schema.optional(CanvasContextIntakeSchema),
  issue: Schema.optional(CanvasIssueSchema),
})

export const CanvasSnapshotSchema = Schema.Struct({
  revision: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value >= 0,
      { message: () => "must be a non-negative safe integer" },
    ),
  ),
  contexts: Schema.Array(CanvasContextSchema),
})

export interface TendModel {
  readonly snapshot: CanvasSnapshot
  readonly replaceContexts: (
    definitions: readonly ContextDefinition[],
    issues?: ReadonlyMap<string, CanvasIssue>,
    unavailableContextIds?: ReadonlySet<string>,
    sessions?: readonly SessionView[],
    presentations?: ReadonlyMap<string, CanvasContextPresentation>,
    artifacts?: ReadonlyMap<string, readonly ArtifactSummary[]>,
    boards?: ReadonlyMap<string, CanvasContextBoard>,
    intakes?: ReadonlyMap<string, CanvasContextIntake>,
    /** Which contexts ship a `tend.view.tsx`, and which build of it. */
    views?: ReadonlyMap<string, CanvasContextView>,
  ) => CanvasSnapshot
}

const canvasViewsEqual = (
  left: CanvasContextView | undefined,
  right: CanvasContextView | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.fingerprint === right.fingerprint &&
    left.issue === right.issue)

const canvasBoardsEqual = (
  left: CanvasContextBoard | undefined,
  right: CanvasContextBoard | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.revision === right.revision &&
    left.attention === right.attention)

const canvasIntakesEqual = (
  left: CanvasContextIntake | undefined,
  right: CanvasContextIntake | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.revision === right.revision &&
    // Replaced wholesale on every `setIntake`, so the same revision is the same
    // frozen document.
    left.document === right.document)

const canvasPresentationsEqual = (
  left: CanvasContextPresentation | undefined,
  right: CanvasContextPresentation | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.revision === right.revision &&
    left.status?.text === right.status?.text &&
    left.status?.tone === right.status?.tone &&
    // Normalized and frozen once per publish, like the compiled document below:
    // the same revision is the same detached object, and walking an uncapped
    // payload on every equality check is exactly what the cap used to prevent.
    left.data === right.data &&
    left.actions.length === right.actions.length &&
    left.actions.every(
      (action, index) =>
        action.id === right.actions[index]?.id &&
        action.label === right.actions[index]?.label,
    ) &&
    // The compiled surface is replaced wholesale with its revision, so the
    // stored document is the same frozen object until the context re-publishes.
    left.document === right.document)

const canvasContextsEqual = (
  left: readonly CanvasContext[],
  right: readonly CanvasContext[],
): boolean =>
  left.length === right.length &&
  left.every(
    (context, index) =>
      context.id === right[index]?.id &&
      context.title === right[index]?.title &&
      context.availability === right[index]?.availability &&
      context.execution?.kind === right[index]?.execution?.kind &&
      context.execution?.host === right[index]?.execution?.host &&
      canvasPresentationsEqual(
        context.presentation,
        right[index]?.presentation,
      ) &&
      canvasViewsEqual(context.view, right[index]?.view) &&
      canvasBoardsEqual(context.board, right[index]?.board) &&
      canvasIntakesEqual(context.intake, right[index]?.intake) &&
      context.issue?.code === right[index]?.issue?.code &&
      context.issue?.message === right[index]?.issue?.message &&
      context.sessions.length === right[index]?.sessions.length &&
      context.sessions.every(
        (session, sessionIndex) =>
          session.id === right[index]?.sessions[sessionIndex]?.id &&
          session.displayName ===
            right[index]?.sessions[sessionIndex]?.displayName &&
          session.agentStatus ===
            right[index]?.sessions[sessionIndex]?.agentStatus &&
          session.attachmentId ===
            right[index]?.sessions[sessionIndex]?.attachmentId &&
          session.activity ===
            right[index]?.sessions[sessionIndex]?.activity &&
          session.lifecycle ===
            right[index]?.sessions[sessionIndex]?.lifecycle &&
          session.issue?.code ===
            right[index]?.sessions[sessionIndex]?.issue?.code &&
          session.issue?.message ===
            right[index]?.sessions[sessionIndex]?.issue?.message &&
          // A revive changes nothing else on the card — same id, same name,
          // same attachment — so leaving this out of the comparison would let
          // the snapshot that first carries a Revive button be judged equal to
          // the one before it and never publish.
          session.revivable ===
            right[index]?.sessions[sessionIndex]?.revivable &&
          (session.artifacts ===
            right[index]?.sessions[sessionIndex]?.artifacts ||
            (session.artifacts !== undefined &&
              right[index]?.sessions[sessionIndex]?.artifacts !== undefined &&
              session.artifacts.length ===
                right[index]?.sessions[sessionIndex]?.artifacts?.length &&
              session.artifacts.every((artifact, artifactIndex) => {
                const other =
                  right[index]?.sessions[sessionIndex]?.artifacts?.[
                    artifactIndex
                  ]
                return (
                  artifact.artifactId === other?.artifactId &&
                  artifact.title === other.title &&
                  artifact.lifecycle === other.lifecycle &&
                  artifact.revision === other.revision &&
                  artifact.updatedAt === other.updatedAt
                )
              }))),
      ),
  )

const freezePresentation = (
  presentation: CanvasContextPresentation,
): CanvasContextPresentation =>
  Object.freeze({
    revision: presentation.revision,
    ...(presentation.status === undefined
      ? {}
      : {
          status: Object.freeze({
            text: presentation.status.text,
            tone: presentation.status.tone,
          }),
        }),
    ...(presentation.data === undefined ? {} : { data: presentation.data }),
    actions: Object.freeze(
      presentation.actions.map((action) =>
        Object.freeze({
          id: action.id,
          ...(action.label === undefined ? {} : { label: action.label }),
        }),
      ),
    ),
    ...(presentation.document === undefined
      ? {}
      : { document: presentation.document }),
  })

const freezeView = (view: CanvasContextView): CanvasContextView =>
  Object.freeze({
    fingerprint: view.fingerprint,
    ...(view.issue === undefined ? {} : { issue: view.issue }),
  })

const freezeBoard = (board: CanvasContextBoard): CanvasContextBoard =>
  Object.freeze({ revision: board.revision, attention: board.attention })

const freezeIntake = (intake: CanvasContextIntake): CanvasContextIntake =>
  Object.freeze({ revision: intake.revision, document: intake.document })

const duplicateIdentityIssue: CanvasIssue = Object.freeze({
  code: "duplicate-context-id",
  message: CONTEXT_ISSUE_WIRE_MESSAGES["duplicate-context-id"],
})

const executionFor = (
  definition: ContextDefinition,
): CanvasContextExecution | undefined =>
  definition.sessionExecution === undefined
    ? undefined
    : Object.freeze({
        kind: definition.sessionExecution.kind,
        host: definition.sessionExecution.host,
      })

export const createTendModel = (): TendModel => {
  let snapshot: CanvasSnapshot = Object.freeze({
    revision: 0,
    contexts: Object.freeze([]),
  })

  return {
    get snapshot() {
      return snapshot
    },
    replaceContexts(
      definitions,
      issues,
      unavailableContextIds,
      sessions = [],
      presentations,
      artifacts,
      boards,
      intakes,
      views,
    ) {
      const definitionsById = new Map<string, ContextDefinition[]>()
      for (const definition of definitions) {
        const candidates = definitionsById.get(definition.id) ?? []
        candidates.push(definition)
        definitionsById.set(definition.id, candidates)
      }
      const previousContextsById = new Map(
        snapshot.contexts.map((context) => [context.id, context]),
      )
      const sessionsByContextId = new Map<string, SessionView[]>()
      for (const session of sessions) {
        if (session.archived) {
          continue
        }
        const controlled =
          sessionsByContextId.get(session.contextId) ?? []
        controlled.push(session)
        sessionsByContextId.set(session.contextId, controlled)
        if (!definitionsById.has(session.contextId)) {
          definitionsById.set(session.contextId, [])
        }
      }
      const contexts = Object.freeze(
        Array.from(definitionsById, ([id, candidates]) => {
          const controlledSessions = Object.freeze(
            (sessionsByContextId.get(id) ?? [])
              .map((session) =>
                Object.freeze({
                  id: session.id,
                  ...(session.displayName === undefined
                    ? {}
                    : { displayName: session.displayName }),
                  ...(session.agentStatus === undefined
                    ? {}
                    : { agentStatus: session.agentStatus }),
                  attachmentId: session.attachmentId,
                  ...(session.activity === undefined
                    ? {}
                    : { activity: session.activity }),
                  ...(session.lifecycle === undefined
                    ? {}
                    : { lifecycle: session.lifecycle }),
                  ...(session.issue === undefined
                    ? {}
                    : { issue: Object.freeze(session.issue) }),
                  ...(session.revivable === undefined
                    ? {}
                    : { revivable: session.revivable }),
                  ...((artifacts?.get(session.id)?.length ?? 0) === 0
                    ? {}
                    : {
                        artifacts: Object.freeze(
                          artifacts!.get(session.id)!.map((artifact) =>
                            Object.freeze({ ...artifact }),
                          ),
                        ),
                      }),
                }),
              )
              .sort((left, right) => left.id.localeCompare(right.id)),
          )
          if (candidates.length === 1) {
            const issue = issues?.get(id)
            const presentation = presentations?.get(id)
            const view = views?.get(id)
            const board = boards?.get(id)
            const intake = intakes?.get(id)
            const execution = executionFor(candidates[0]!)
            return Object.freeze({
              id,
              title: candidates[0]!.title,
              availability: unavailableContextIds?.has(id)
                ? "unavailable"
                : "active",
              sessions: controlledSessions,
              ...(execution === undefined ? {} : { execution }),
              ...(presentation === undefined
                ? {}
                : { presentation: freezePresentation(presentation) }),
              ...(view === undefined ? {} : { view: freezeView(view) }),
              ...(board === undefined ? {} : { board: freezeBoard(board) }),
              ...(intake === undefined
                ? {}
                : { intake: freezeIntake(intake) }),
              ...(issue === undefined
                ? {}
                : { issue: Object.freeze({ ...issue }) }),
            }) satisfies CanvasContext
          }

          const previous = previousContextsById.get(id)
          if (candidates.length === 0) {
            const issue = issues?.get(id)
            const presentation =
              presentations?.get(id) ?? previous?.presentation
            const view = views?.get(id) ?? previous?.view
            const board = boards?.get(id) ?? previous?.board
            const intake = intakes?.get(id) ?? previous?.intake
            const execution = previous?.execution
            return Object.freeze({
              id,
              title: previous?.title ?? id,
              availability: "unavailable",
              sessions: controlledSessions,
              ...(execution === undefined ? {} : { execution }),
              ...(presentation === undefined
                ? {}
                : { presentation: freezePresentation(presentation) }),
              ...(view === undefined ? {} : { view: freezeView(view) }),
              ...(board === undefined ? {} : { board: freezeBoard(board) }),
              ...(intake === undefined
                ? {}
                : { intake: freezeIntake(intake) }),
              ...(issue === undefined
                ? {}
                : { issue: Object.freeze({ ...issue }) }),
            }) satisfies CanvasContext
          }
          return Object.freeze({
            id,
            title:
              previous?.availability === "active" ? previous.title : id,
            availability:
              unavailableContextIds?.has(id) ||
              previous?.availability !== "active"
                ? "unavailable"
                : "active",
            sessions: controlledSessions,
            issue: duplicateIdentityIssue,
          }) satisfies CanvasContext
        }).sort((left, right) => left.id.localeCompare(right.id)),
      )

      if (canvasContextsEqual(snapshot.contexts, contexts)) {
        return snapshot
      }

      snapshot = Object.freeze({
        revision: snapshot.revision + 1,
        contexts,
      })
      return snapshot
    },
  }
}
