import { Effect, Schema, Scope } from "effect"
import type { BoardInputComponent } from "./board"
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

export type ContextPresentationActionHandler = () => Effect.Effect<
  void,
  unknown
>

const ContextPresentationActionHandlerSchema = Schema.declare(
  (input): input is ContextPresentationActionHandler =>
    typeof input === "function",
  { identifier: "ContextPresentationActionHandler" },
)

export const ContextPresentationActionMetadataSchema = Schema.Struct({
  id: presentationActionId,
  label: presentationActionLabel,
})

export type ContextPresentationActionMetadata =
  typeof ContextPresentationActionMetadataSchema.Type

export const ContextPresentationActionSchema = Schema.Struct({
  id: presentationActionId,
  label: presentationActionLabel,
  run: ContextPresentationActionHandlerSchema,
})

export type ContextPresentationAction =
  typeof ContextPresentationActionSchema.Type

export const ContextPresentationSchema = Schema.Struct({
  status: Schema.optional(ContextPresentationStatusSchema),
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
   * Replaces this context's authored canvas metadata. Action handlers remain
   * inside the trusted context runtime; canvas snapshots include only their
   * stable identity and label.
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
  setup: Schema.optional(ContextSetupSchema),
})

export type ContextDefinition = typeof ContextDefinitionSchema.Type

export const defineContext = (
  definition: ContextDefinition,
): ContextDefinition => definition

export const decodeContextDefinition = Schema.decodeUnknown(
  ContextDefinitionSchema,
)
