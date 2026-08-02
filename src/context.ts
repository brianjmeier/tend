import { Effect, ParseResult, Schema, Scope } from "effect"
import { join } from "node:path"
import type { ArtifactJsonValue } from "./artifact"
import type { BoardInputComponent } from "./board"
import type { AnyContextCommand } from "./context-command"
import {
  SessionExecutionTargetSchema,
  type SessionCleanupHandler,
  type SessionLaunchResolver,
  type ContextRuntimeToolkit,
} from "./session"
import {
  isContextIssueDetail,
  MAXIMUM_PRESENTATION_COMPONENTS,
} from "./wire-vocabulary"

/**
 * The one character class Tend refuses in an authored identifier — shared
 * between `boundedTrimmedString` and the state-directory name rule below, so
 * the two cannot drift apart one escape at a time.
 */
const controlCharacters = /[\u0000-\u001f\u007f]/

const boundedTrimmedString = (identifier: string, maximumLength: number) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 &&
        value.length <= maximumLength &&
        value.trim() === value &&
        !controlCharacters.test(value),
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
/**
 * The data channel, normalized: whatever the author handed over, put through
 * JSON and handed back detached from their object. Returns nothing when the
 * value cannot survive the trip at all — a cycle, a `BigInt`, a function — which
 * is the only thing this refuses.
 *
 * **There is no cap.** Not on bytes, not on nodes, not on depth (Brian:
 * "remove the cap"). This rides every snapshot to every home, so a heavy
 * payload is a slow canvas — the author's rope, and their view is the only
 * thing that reads it.
 */
export const publishableJson = (
  value: unknown,
): ArtifactJsonValue | undefined => {
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    return undefined
  }
  return serialized === undefined
    ? undefined
    : (JSON.parse(serialized) as ArtifactJsonValue)
}

export const ContextPresentationDataSchema = Schema.Unknown.pipe(
  Schema.filter((value) => publishableJson(value) !== undefined, {
    identifier: "ContextPresentationData",
    message: () => "must be a value JSON can carry",
  }),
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
  /**
   * Dumb JSON for this context's own view to read — grouping, relations,
   * whatever the outside world told the author. Tend never looks inside it and
   * has no vocabulary for what is in there; it rides the snapshot to every home
   * and is replaced wholesale on every publish, memory-only. A context with no
   * `tend.view.tsx` may still publish it, and nothing will read it.
   */
  data: Schema.optional(ContextPresentationDataSchema),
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

/**
 * What a context says about the work it is handing to `run`.
 *
 * `label` names the job in the author's own words — "poll pull requests" — and
 * exists for one moment: the one where that job dies. The region already says
 * "Context behavior stopped unexpectedly."; with a label it can say *which*
 * behavior, next to the line the failure itself produced. A context with one
 * `run` needs no label. A context with three needs them, and finds that out
 * the first time one of the three stops.
 */
export interface ContextRunOptions {
  readonly label?: string
}

export interface ContextToolkit extends ContextRuntimeToolkit {
  /**
   * Forks `effect` into this context's scope. It stops when the context does.
   *
   * A forked effect that *fails* takes the context down and says so on the
   * region — that is the point, and it is why an author who wraps a poll in
   * `catchAll(() => Effect.void)` has bought silence rather than durability.
   * `supervisedLoop` is the shape that survives weather without buying it.
   */
  readonly run: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    options?: ContextRunOptions,
  ) => Effect.Effect<void, never, R | Scope.Scope>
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
   * Replaces this context's board — the durable drawn surface behind the
   * context region's board chip. Takes the ordered component list (a `canvas`
   * for what a reader reads, controls for what code reads back); Tend compiles
   * the document daemon-side, validates it
   * through the artifact document schema, and stores it per-context in memory
   * alongside the presentation. Action dispatch (a button press, a canvas
   * handed back) rides the context action rails, so those handlers stay inside
   * the trusted context runtime.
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
  readonly toolkit: ContextRuntimeToolkit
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

/**
 * What Tend tells a context about where it runs. The entire surface is one
 * function on purpose — see docs/context-storage-seam.md.
 */
export interface ContextEnvironment {
  /**
   * The absolute path of the directory Tend reserves for `name` —
   * `<stateRoot>/<name>`. Pure path arithmetic: no I/O, nothing is created,
   * nothing is watched, nothing is cleaned up. The caller owns everything at
   * and below the returned path; Tend never looks inside it.
   *
   * `name` must be a single clean path component (see the name rule at
   * `makeContextEnvironment`); anything else throws synchronously, naming the
   * offender.
   */
  readonly stateDirectory: (name: string) => string
}

/**
 * The function form of a context module's default export: called once per
 * (re)load with the environment, before the returned definition is decoded
 * exactly as a static one is. A context that needs no paths keeps exporting
 * the plain object and does not change a byte.
 */
export type ContextDefinitionFactory = (
  tend: ContextEnvironment,
) => ContextDefinition

/**
 * The name rule, whole: non-empty, ≤ 128 characters, equal to its own
 * `trim()`, not `.` or `..`, and containing no `/`, no `\`, and no character
 * in `controlCharacters` — the class `boundedTrimmedString` already refuses,
 * plus the two separators. Everything past the returned directory is the
 * author joining paths in their own trusted code. (Both prior attempts at a
 * richer rule were wrong when actually executed — one rejected every
 * hyphenated context id, the corrected one still admitted ".." as a segment —
 * which is why the rule is one component, small enough to run against every
 * real name in the repo.)
 *
 * Returns the sentence fragment naming what is wrong, or nothing when the
 * name is clean.
 */
const stateDirectoryNameOffence = (name: string): string | undefined =>
  name.length === 0
    ? "it is empty"
    : name.length > 128
      ? `it is ${name.length} characters long and the limit is 128`
      : name !== name.trim()
        ? "it has leading or trailing whitespace"
        : name === "." || name === ".."
          ? "it names a directory relative to another one"
          : name.includes("/") || name.includes("\\")
            ? "it contains a path separator"
            : controlCharacters.test(name)
              ? "it contains a control character"
              : undefined

/**
 * The `run` label rule: non-empty, ≤ 64 characters, equal to its own `trim()`,
 * and able to sit on one line.
 *
 * Only the first three questions are asked here. The fourth defers to
 * `isContextIssueDetail`, because that is the wire the label has to survive —
 * a label is prefixed onto the failure's own line and rendered as one issue
 * detail, so restating its rule here would give us two rules to keep in step
 * and a label that typechecks, throws nothing, and then silently fails to
 * render. 64 rather than the wire's 240: the label is a name for the work, and
 * the rest of the line belongs to what went wrong.
 *
 * Returns the sentence fragment naming what is wrong, or nothing when the
 * label is clean.
 */
export const contextRunLabelOffence = (
  label: string,
): string | undefined =>
  label.length === 0
    ? "it is empty"
    : label.length > 64
      ? `it is ${label.length} characters long and the limit is 64`
      : label !== label.trim()
        ? "it has leading or trailing whitespace"
        : isContextIssueDetail(label)
          ? undefined
          : "it does not fit on one line"

/**
 * Builds the environment a context definition factory receives. Pure: the
 * returned `stateDirectory` is path arithmetic over `stateRoot` and performs
 * no I/O — contexts already `mkdir` recursively before every write, and the
 * SDK adding I/O would duplicate that and give the call a failure channel it
 * does not need. A bad name is an author bug and throws, like
 * `compileBoardDocument`.
 */
export const makeContextEnvironment = (
  stateRoot: string,
): ContextEnvironment =>
  Object.freeze({
    stateDirectory: (name: string): string => {
      const offence = stateDirectoryNameOffence(name)
      if (offence !== undefined) {
        throw new Error(
          `stateDirectory(${JSON.stringify(name)}) needs a single clean path component: ${offence}.`,
        )
      }
      return join(stateRoot, name)
    },
  })

export function defineContext(definition: ContextDefinition): ContextDefinition
export function defineContext(
  definition: ContextDefinitionFactory,
): ContextDefinitionFactory
export function defineContext(
  definition: ContextDefinition | ContextDefinitionFactory,
): ContextDefinition | ContextDefinitionFactory {
  return definition
}

export const decodeContextDefinition = Schema.decodeUnknown(
  ContextDefinitionSchema,
)

const maximumReportedIssues = 6
const maximumReasonLength = 120

/**
 * `commands[0].id` — the way an author would say where they are looking, and
 * the way they would navigate there in an editor.
 */
const pathOf = (path: ReadonlyArray<PropertyKey>): string =>
  path.reduce<string>(
    (rendered, key) =>
      typeof key === "number"
        ? `${rendered}[${key}]`
        : rendered === ""
          ? String(key)
          : `${rendered}.${String(key)}`,
    "",
  )

const shortened = (reason: string): string =>
  reason.length <= maximumReasonLength
    ? reason
    : `${reason.slice(0, maximumReasonLength - 1).trimEnd()}…`

/**
 * One line an author can act on, out of a `ParseError` that is 806 characters
 * for a single stray key.
 *
 * The copy decision, since this is the first schema failure Tend words itself:
 * **say where and say what, and say nothing about the schema.** Effect's own
 * rendering leads with the entire expected shape — every optional, the nested
 * `sessionExecution` union — and reaches the finding on its last two lines. An
 * author does not need the shape described back to them; they wrote it. They
 * need the property and the problem, which is the same contract the board
 * compiler already keeps ("select at components[0]: …"), so this reads like the
 * rest of Tend rather than like a decoder.
 *
 * Three things this drops on purpose:
 *
 * - **The `undefined` arm of an optional.** Every failure inside an optional
 *   field is reported twice, once for the real shape and once as "Expected
 *   undefined, actual […]" — an artifact of `Schema.optional`, never anything
 *   the author did.
 * - **A root-level structural expectation.** When the value is not an object at
 *   all, the issue's own message *is* the 806-character dump, so it is the one
 *   case that must not be quoted.
 * - **The tail, past six issues** — but never silently: a truncated list that
 *   does not say it was truncated reads as a complete one.
 */
export const describeContextDefinitionFailure = (
  error: ParseResult.ParseError,
  /**
   * What the refused value *was*, for the root-level sentence. A static
   * module's default export and a factory's return value fail the same
   * decode, but "the default export is not a context definition" is false for
   * the second — the default export was a perfectly good function.
   */
  subject: string = "the default export",
): string => {
  const issues = ParseResult.ArrayFormatter.formatErrorSync(error)
    .filter(({ message }) => !message.startsWith("Expected undefined, actual"))
    .map(({ path, message }) => ({ where: pathOf(path), reason: message }))

  const named = issues.filter(({ where }) => where !== "")
  if (named.length === 0) {
    return `context definition is invalid: ${subject} is not a context definition`
  }

  const shown = named
    .slice(0, maximumReportedIssues)
    .map(({ where, reason }) => `${where} ${shortened(reason)}`)
  const remaining = named.length - shown.length

  return `context definition is invalid: ${shown.join("; ")}${
    remaining > 0 ? `; and ${remaining} more` : ""
  }`
}
