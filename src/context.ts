import { Effect, Schema, Scope } from "effect"
import type { ArtifactJsonValue } from "./artifact"
import type { BoardInputComponent } from "./board"
import type { CompanionDefinition, CompanionHandle } from "./companion"
import type { AnyContextCommand } from "./context-command"
import {
  SessionExecutionTargetSchema,
  type SessionCleanupHandler,
  type SessionLaunchResolver,
  type TendToolkit,
} from "./session"

const boundedTrimmedString = (identifier: string, maximumLength: number) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 &&
        value.length <= maximumLength &&
        value.trim() === value &&
        !/[\u0000-\u001f\u007f]/.test(value),
      {
        identifier,
        message: () =>
          `must be a non-empty trimmed string no longer than ${maximumLength} characters`,
      },
    ),
  )

const presentationActionId = boundedTrimmedString(
  "ContextPresentationActionId",
  64,
)
const presentationActionLabel = boundedTrimmedString(
  "ContextPresentationActionLabel",
  80,
)
const presentationStatusText = boundedTrimmedString(
  "ContextPresentationStatusText",
  80,
)
export const ContextPresentationTextBlockSchema = boundedTrimmedString(
  "ContextPresentationTextBlock",
  480,
)

export const ContextPresentationToneSchema = Schema.Literal(
  "neutral",
  "positive",
  "warning",
  "critical",
)

export type ContextPresentationTone =
  typeof ContextPresentationToneSchema.Type

export const ContextPresentationStatusSchema = Schema.Struct({
  text: presentationStatusText,
  tone: ContextPresentationToneSchema,
})

export type ContextPresentationStatus =
  typeof ContextPresentationStatusSchema.Type

/**
 * A presentation action handler. `data` carries the bound input values of the
 * surface that dispatched it (a `text-input`'s answer, a `select`'s choice) —
 * absent when the action came from a surface with no inputs, so every handler
 * written before context actions carried data keeps working untouched.
 * Handlers are trusted context code and validate their own input.
 */
export type ContextPresentationActionHandler = (
  data?: Readonly<Record<string, ArtifactJsonValue>>,
) => Effect.Effect<void, unknown>

const ContextPresentationActionHandlerSchema = Schema.declare(
  (input): input is ContextPresentationActionHandler =>
    typeof input === "function",
  { identifier: "ContextPresentationActionHandler" },
)

export const ContextPresentationActionMetadataSchema = Schema.Struct({
  id: presentationActionId,
  // Optional: a presentation that composes its own components labels its
  // buttons there. The label survives only for the legacy auto-rendered
  // fallback, which skips actions without one.
  label: Schema.optional(presentationActionLabel),
})

export type ContextPresentationActionMetadata =
  typeof ContextPresentationActionMetadataSchema.Type

export const ContextPresentationActionSchema = Schema.Struct({
  id: presentationActionId,
  label: Schema.optional(presentationActionLabel),
  run: ContextPresentationActionHandlerSchema,
})

export type ContextPresentationAction =
  typeof ContextPresentationActionSchema.Type

export const MAXIMUM_PRESENTATION_COMPONENTS = 24
export const MAXIMUM_PRESENTATION_DOCUMENT_BYTES = 8 * 1024

/**
 * An intake is one question at a door, not a form wizard — and unlike a board
 * it rides the snapshot inline, because the drop gesture must not wait on a
 * round trip to a possibly-remote home. The cap is what makes that honest.
 */
export const MAXIMUM_INTAKE_COMPONENTS = 16
export const MAXIMUM_INTAKE_DOCUMENT_BYTES = 4 * 1024

export const ContextPresentationSchema = Schema.Struct({
  status: Schema.optional(ContextPresentationStatusSchema),
  /**
   * The inline surface on this context's region, authored in the same closed
   * component vocabulary a board uses and compiled by the same daemon-side
   * compiler. Kept small on purpose: a region strip is a glance, not a board.
   * Absent leaves today's auto-rendered `actions` buttons in place.
   */
  components: Schema.optional(
    Schema.Array(Schema.Unknown).pipe(
      Schema.filter(
        (components) =>
          components.length <= MAXIMUM_PRESENTATION_COMPONENTS,
        {
          message: () =>
            `must include at most ${MAXIMUM_PRESENTATION_COMPONENTS} components`,
        },
      ),
    ),
  ),
  text: Schema.optional(
    Schema.Array(ContextPresentationTextBlockSchema).pipe(
      Schema.filter((blocks) => blocks.length <= 8, {
        message: () => "must include at most 8 text blocks",
      }),
    ),
  ),
  actions: Schema.optional(
    Schema.Array(ContextPresentationActionSchema).pipe(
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
  ),
})

export type ContextPresentation = typeof ContextPresentationSchema.Type

export const decodeContextPresentation = Schema.decodeUnknown(
  ContextPresentationSchema,
)

export interface ContextToolkit extends TendToolkit {
  readonly run: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<void, never, R | Scope.Scope>
  /**
   * Declares a persistent companion agent alongside one of this context's
   * sessions — one conversation per `(sessionId, id)`. The handle is cheap and
   * idempotent: declaring the same companion twice reaches the same
   * conversation and the same serial queue. Nothing runs until the first
   * `consult` or `dispatch`, and an invalid definition fails on the effect the
   * author runs rather than throwing out of setup.
   */
  readonly companion: (definition: CompanionDefinition) => CompanionHandle
  /**
   * Replaces this context's authored canvas metadata. Action handlers remain
   * inside the trusted context runtime; canvas snapshots include only their
   * stable identity and label. `components` composes the region's inline
   * surface in the board vocabulary — Tend compiles it daemon-side and renders
   * it in its own voice; its buttons dispatch through the same action rails,
   * carrying whatever bound inputs the surface holds.
   */
  readonly setPresentation: (
    presentation: ContextPresentation,
  ) => Effect.Effect<void, unknown>
  /**
   * Replaces this context's board — the durable handwriting-and-references
   * surface behind the context region's board chip. Takes the ordered semantic
   * component list (the same shape `board_update` accepts); Tend compiles the
   * document daemon-side, validates it through the artifact document schema,
   * and stores it per-context in memory alongside the presentation. Action
   * dispatch (answering an `ask`, ticking a plan item) rides the context
   * action rails, so those handlers stay inside the trusted context runtime.
   */
  readonly setBoard: (
    components: readonly BoardInputComponent[],
  ) => Effect.Effect<void, unknown>
  /**
   * Replaces what this context asks when a session arrives by user gesture —
   * the same semantic component list a board takes, compiled by the same
   * compiler, kept small. Tend renders it in the intake panel at the door and
   * hands the bound answers to `onSessionArrive`; it stores nothing else. A
   * context whose question depends on its world re-calls this from its own
   * watcher, exactly as it keeps a board fresh.
   */
  readonly setIntake: (
    components: readonly BoardInputComponent[],
  ) => Effect.Effect<void, unknown>
}

export type ContextCleanup = () => Effect.Effect<void, unknown>

export type ContextSetup = (
  toolkit: ContextToolkit,
) => Effect.Effect<void | ContextCleanup, unknown, Scope.Scope>

const ContextSetupSchema = Schema.declare(
  (input): input is ContextSetup => typeof input === "function",
  { identifier: "ContextSetup" },
)

const ContextSessionCreateHandlerSchema = Schema.declare(
  (input): input is SessionLaunchResolver => typeof input === "function",
  { identifier: "ContextSessionCreateHandler" },
)

const ContextSessionCleanupHandlerSchema = Schema.declare(
  (input): input is SessionCleanupHandler => typeof input === "function",
  { identifier: "ContextSessionCleanupHandler" },
)

/**
 * A session arriving in this context. `data` carries the intake answers when
 * the move came from a user gesture through an intake; a programmatic transfer
 * (another context's `toolkit.sessions.transfer`) carries none, so every
 * handler must read it as optional. The handler runs in the receiving
 * context's trusted runtime, before the registry commits the move.
 */
export interface SessionArrival {
  readonly sessionId: string
  readonly fromContextId: string
  readonly data?: Readonly<Record<string, ArtifactJsonValue>>
  readonly toolkit: TendToolkit
}

export type ContextSessionArriveHandler = (
  arrival: SessionArrival,
) => Effect.Effect<void, unknown>

const ContextSessionArriveHandlerSchema = Schema.declare(
  (input): input is ContextSessionArriveHandler => typeof input === "function",
  { identifier: "ContextSessionArriveHandler" },
)

const ContextCommandSchema = Schema.declare(
  (input): input is AnyContextCommand =>
    typeof input === "object" &&
    input !== null &&
    "id" in input &&
    "description" in input &&
    "input" in input &&
    "output" in input &&
    "run" in input &&
    typeof input.id === "string" &&
    typeof input.description === "string" &&
    Schema.isSchema(input.input) &&
    Schema.isSchema(input.output) &&
    typeof input.run === "function",
  { identifier: "ContextCommand" },
)

/**
 * Prepares the generic program launch for a fresh session owned by this
 * context. Tend supplies the stable session identity before invoking it and
 * validates the returned launch before making any durable or transport change.
 */
/**
 * Prepares the generic launch for a genuinely new session controlled by this
 * context. Tend supplies the stable session identity and configured source
 * repository, validates the returned launch, and does not call the handler
 * again for an idempotent request using an existing session identity.
 */
export type ContextSessionCreateHandler = SessionLaunchResolver
export type ContextSessionCleanupHandler = SessionCleanupHandler

const trimmedNonEmptyString = boundedTrimmedString(
  "ContextDefinitionString",
  256,
)

export const ContextDefinitionSchema = Schema.Struct({
  id: trimmedNonEmptyString,
  title: trimmedNonEmptyString,
  commands: Schema.optional(Schema.Array(ContextCommandSchema)),
  sessionExecution: Schema.optional(SessionExecutionTargetSchema),
  onSessionCreate: Schema.optional(ContextSessionCreateHandlerSchema),
  onSessionCleanup: Schema.optional(ContextSessionCleanupHandlerSchema),
  onSessionArrive: Schema.optional(ContextSessionArriveHandlerSchema),
  setup: Schema.optional(ContextSetupSchema),
})

export type ContextDefinition = typeof ContextDefinitionSchema.Type

export const defineContext = (
  definition: ContextDefinition,
): ContextDefinition => definition

export const decodeContextDefinition = Schema.decodeUnknown(
  ContextDefinitionSchema,
)
