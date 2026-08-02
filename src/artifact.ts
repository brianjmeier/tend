import {
  mkdir as nodeMkdir,
  lstat as nodeLstat,
  open as nodeOpen,
  readFile as nodeReadFile,
  rename as nodeRename,
  unlink as nodeUnlink,
} from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { Cause, Effect, Exit, Schema } from "effect"
import { SessionIdSchema, isSessionId } from "./session"
import {
  ARTIFACT_ERROR_WIRE_MESSAGES,
  type ArtifactErrorCode,
} from "./wire-vocabulary"

export type ArtifactJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly ArtifactJsonValue[]
  | { readonly [key: string]: ArtifactJsonValue }

export interface ArtifactComponent {
  readonly id: string
  readonly type: string
  readonly properties?: Readonly<Record<string, ArtifactJsonValue>>
  readonly children?: readonly string[]
}

export interface ArtifactDocument {
  readonly version: 1
  readonly rootComponentId: string
  readonly components: readonly ArtifactComponent[]
  readonly data: Readonly<Record<string, ArtifactJsonValue>>
}

export interface ArtifactInteraction {
  readonly artifactId: string
  readonly artifactRevision: number
  readonly componentId: string
  readonly actionId: string
  readonly data: Readonly<Record<string, ArtifactJsonValue>>
}

export type ArtifactLifecycle = "active" | "archived"

export interface ArtifactView {
  readonly sessionId: string
  readonly artifactId: string
  readonly title: string
  readonly lifecycle: ArtifactLifecycle
  readonly revision: number
  readonly updatedAt: string
  readonly document: ArtifactDocument
}

export interface ArtifactSummary {
  readonly artifactId: string
  readonly title: string
  readonly lifecycle: ArtifactLifecycle
  readonly revision: number
  readonly updatedAt: string
}

export const summarizeArtifact = (
  artifact: ArtifactView,
): ArtifactSummary =>
  Object.freeze({
    artifactId: artifact.artifactId,
    title: artifact.title,
    lifecycle: artifact.lifecycle,
    revision: artifact.revision,
    updatedAt: artifact.updatedAt,
  })

export interface CreateArtifactInput {
  readonly sessionId: string
  readonly artifactId: string
  readonly title: string
  readonly document: ArtifactDocument
}

export interface UpdateArtifactInput {
  readonly sessionId: string
  readonly artifactId: string
  readonly expectedRevision: number
  readonly title?: string
  readonly document?: ArtifactDocument
}

export interface ArchiveArtifactInput {
  readonly sessionId: string
  readonly artifactId: string
  readonly expectedRevision: number
}

export type AgentArtifactCommand =
  | {
      readonly action: "create"
      readonly artifactId: string
      readonly title: string
      readonly document: ArtifactDocument
    }
  | {
      readonly action: "update"
      readonly artifactId: string
      readonly expectedRevision: number
      readonly title?: string
      readonly document?: ArtifactDocument
    }
  | {
      readonly action: "archive"
      readonly artifactId: string
      readonly expectedRevision: number
    }

export type { ArtifactErrorCode }

export class ArtifactError {
  readonly _tag = "ArtifactError"
  readonly message: string

  constructor(readonly code: ArtifactErrorCode) {
    this.message = ARTIFACT_ERROR_WIRE_MESSAGES[code]
  }
}

const normalizedIdentity = (maximumLength: number) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 &&
        value.length <= maximumLength &&
        value.trim() === value &&
        /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value),
      { message: () => "must be a safe bounded identity" },
    ),
  )

export const ArtifactIdSchema = normalizedIdentity(128)
export const ArtifactComponentIdSchema = normalizedIdentity(128)
export const ArtifactComponentTypeSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 64 &&
      /^[a-z][a-z0-9-]*$/.test(value),
    { message: () => "must be a safe component type" },
  ),
)
export const ArtifactTitleSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 120 &&
      value.trim() === value &&
      !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value),
    { message: () => "must be bounded single-line text" },
  ),
)

const ArtifactComponentWireSchema = Schema.Struct({
  id: ArtifactComponentIdSchema,
  type: ArtifactComponentTypeSchema,
  properties: Schema.optional(Schema.Unknown),
  children: Schema.optional(Schema.Array(ArtifactComponentIdSchema)),
})

export const ArtifactDocumentSchema = Schema.Struct({
  version: Schema.Literal(1),
  rootComponentId: ArtifactComponentIdSchema,
  components: Schema.Array(ArtifactComponentWireSchema),
  data: Schema.Unknown,
})

const ExpectedArtifactRevisionSchema = Schema.Number.pipe(
  Schema.filter(
    (value) => Number.isSafeInteger(value) && value > 0,
    { message: () => "must be a positive safe integer" },
  ),
)

export const ArtifactInteractionSchema = Schema.Struct({
  artifactId: ArtifactIdSchema,
  artifactRevision: ExpectedArtifactRevisionSchema,
  componentId: ArtifactComponentIdSchema,
  actionId: normalizedIdentity(64),
  data: Schema.Unknown,
})

export const ArtifactSummarySchema = Schema.Struct({
  artifactId: ArtifactIdSchema,
  title: ArtifactTitleSchema,
  lifecycle: Schema.Literal("active", "archived"),
  revision: ExpectedArtifactRevisionSchema,
  updatedAt: Schema.String.pipe(
    Schema.filter(
      (value) => {
        const parsed = new Date(value)
        return !Number.isNaN(parsed.valueOf()) && parsed.toISOString() === value
      },
      { message: () => "must be an ISO timestamp" },
    ),
  ),
})

export const AgentArtifactCommandSchema = Schema.Union(
  Schema.Struct({
    action: Schema.Literal("create"),
    artifactId: ArtifactIdSchema,
    title: ArtifactTitleSchema,
    document: ArtifactDocumentSchema,
  }),
  Schema.Struct({
    action: Schema.Literal("update"),
    artifactId: ArtifactIdSchema,
    expectedRevision: ExpectedArtifactRevisionSchema,
    title: Schema.optional(ArtifactTitleSchema),
    document: Schema.optional(ArtifactDocumentSchema),
  }),
  Schema.Struct({
    action: Schema.Literal("archive"),
    artifactId: ArtifactIdSchema,
    expectedRevision: ExpectedArtifactRevisionSchema,
  }),
)

const ArtifactRecordSchema = Schema.Struct({
  sessionId: SessionIdSchema,
  artifactId: ArtifactIdSchema,
  title: ArtifactTitleSchema,
  lifecycle: Schema.Literal("active", "archived"),
  revision: ExpectedArtifactRevisionSchema,
  updatedAt: Schema.String,
  document: ArtifactDocumentSchema,
})

const ArtifactRegistrySchema = Schema.Struct({
  version: Schema.Literal(1),
  artifacts: Schema.Array(ArtifactRecordSchema),
})

interface ArtifactRegistry {
  readonly version: 1
  readonly artifacts: readonly ArtifactView[]
}

const maximumDocumentBytes = 256 * 1024
const maximumSessionInspectionBytes = 384 * 1024
const maximumArtifactsPerSession = 512
/**
 * Every component in a decoded document, the root included. Exported because
 * the board compiler is sugar over this document and has to derive its authored
 * budget from this number instead of restating it — it was restated once, and
 * the two disagreed by exactly the root stack the compiler adds. This bound is
 * generic across agent-authored artifacts and is not to be widened to make room
 * for one producer's wrapper.
 */
export const maximumArtifactComponents = 512
const maximumComponents = maximumArtifactComponents
const maximumChildren = 512
const maximumJsonDepth = 32
const maximumJsonNodes = 10_000
const maximumInteractionBytes = 3 * 1024

const sessionInspectionFits = (
  artifacts: readonly ArtifactView[],
  sessionId: string,
): boolean => {
  const sessionArtifacts = artifacts.filter(
    (artifact) => artifact.sessionId === sessionId,
  )
  return sessionArtifacts.length <= maximumArtifactsPerSession &&
    new TextEncoder().encode(JSON.stringify(sessionArtifacts)).byteLength <=
      maximumSessionInspectionBytes
}

const isPlainRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null)

const isJsonValue = (value: unknown): value is ArtifactJsonValue => {
  let nodes = 0
  const visit = (candidate: unknown, depth: number): boolean => {
    nodes += 1
    if (nodes > maximumJsonNodes || depth > maximumJsonDepth) return false
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    ) {
      return true
    }
    if (typeof candidate === "number") return Number.isFinite(candidate)
    if (Array.isArray(candidate)) {
      return candidate.every((entry) => visit(entry, depth + 1))
    }
    if (!isPlainRecord(candidate)) return false
    return Object.entries(candidate).every(
      ([key, entry]) =>
        key.length <= 128 &&
        key !== "__proto__" &&
        visit(entry, depth + 1),
    )
  }
  return visit(value, 0)
}

/**
 * Whether a component itself declares the dispatched action id. A `button` and
 * a `canvas` each carry one `actionId`. Anything else the author never drew is
 * refused, so an interaction can only ever replay a control that exists in the
 * document the user saw.
 *
 * `ask` and `plan` left the board vocabulary but not this gate: the store is
 * open and keeps documents written before they did, and the renderer still
 * draws those. Refusing them here would leave a drawn control that answers
 * nowhere — the exact failure this gate was written to end.
 */
const componentDeclaresAction = (
  component: ArtifactComponent,
  actionId: string,
): boolean => {
  const properties = component.properties
  if (properties === undefined) return false
  if (properties.actionId === actionId) return true
  const declaredIn = (
    list: ArtifactJsonValue | undefined,
    key: "id" | "actionId",
  ): boolean =>
    Array.isArray(list) &&
    list.some(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        !Array.isArray(entry) &&
        (entry as Record<string, ArtifactJsonValue>)[key] === actionId,
    )
  if (component.type === "ask") return declaredIn(properties.actions, "id")
  if (component.type === "plan") return declaredIn(properties.items, "actionId")
  return false
}

export const freezeJson = <A extends ArtifactJsonValue>(value: A): A => {
  if (Array.isArray(value)) {
    value.forEach((entry) => freezeJson(entry))
  } else if (isPlainRecord(value)) {
    Object.values(value).forEach((entry) => freezeJson(entry as ArtifactJsonValue))
  }
  return Object.freeze(value)
}

/**
 * The serialised form of a value, when that value is something Tend is willing
 * to carry across the trust boundary: JSON that round-trips, free of the four
 * characters the wire refuses, within `maximumBytes`. `undefined` when it is
 * not — including when `JSON.stringify` throws on a cycle.
 *
 * Returns the *source*, not a parsed copy, because the two callers do not agree
 * on what to parse and should not be made to. `decodeArtifactInteraction`
 * measures the whole envelope; `boundedInteractionData` measures only the data
 * record. Sharing the parse would have silently changed one of those scopes,
 * which is the sort of thing a shared helper is supposed to prevent, not cause.
 */
const boundedJsonWithin = (
  value: unknown,
  maximumBytes: number,
): string | undefined => {
  let source: string
  try {
    source = JSON.stringify(value)
  } catch {
    return undefined
  }
  return /[\u007f\u0085\u2028\u2029]/.test(source) ||
    new TextEncoder().encode(source).byteLength > maximumBytes
    ? undefined
    : source
}

export const decodeArtifactInteraction = (
  input: unknown,
): Effect.Effect<ArtifactInteraction, ArtifactError> =>
  Schema.decodeUnknown(ArtifactInteractionSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(() => new ArtifactError("artifact-request-invalid")),
    Effect.flatMap((decoded) => {
      if (!isPlainRecord(decoded.data) || !isJsonValue(decoded.data)) {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      // The whole envelope is what must fit here, not just its data.
      const source = boundedJsonWithin(decoded, maximumInteractionBytes)
      if (source === undefined) {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      const copy = JSON.parse(source) as ArtifactInteraction
      freezeJson(copy.data)
      return Effect.succeed(Object.freeze(copy))
    }),
  )

/**
 * Bounds a free interaction payload exactly the way `decodeArtifactInteraction`
 * bounds its `data`: a plain JSON record, no control characters, within the
 * interaction byte cap. Returns a frozen deep copy, or `undefined` when the
 * payload is not safe to carry. The rule itself is `boundedJsonWithin` above,
 * which this and `decodeArtifactInteraction` now genuinely share — the claim
 * that they had "one discipline" used to sit over two hand-maintained copies of
 * it.
 */
export const boundedInteractionData = (
  input: unknown,
): Readonly<Record<string, ArtifactJsonValue>> | undefined => {
  if (!isPlainRecord(input) || !isJsonValue(input)) return undefined
  // Only the data record is measured here — this payload arrives without an
  // envelope, so the caller's budget is the whole of it.
  const source = boundedJsonWithin(input, maximumInteractionBytes)
  return source === undefined
    ? undefined
    : freezeJson(JSON.parse(source) as Record<string, ArtifactJsonValue>)
}

export const decodeArtifactDocument = (
  input: unknown,
): Effect.Effect<ArtifactDocument, ArtifactError> =>
  Schema.decodeUnknown(ArtifactDocumentSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(() => new ArtifactError("artifact-request-invalid")),
    Effect.flatMap((decoded) => {
      if (
        decoded.components.length > maximumComponents ||
        !isPlainRecord(decoded.data) ||
        !isJsonValue(decoded.data)
      ) {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      const ids = new Set<string>()
      for (const component of decoded.components) {
        if (
          ids.has(component.id) ||
          (component.children?.length ?? 0) > maximumChildren ||
          (component.properties !== undefined &&
            (!isPlainRecord(component.properties) ||
              !isJsonValue(component.properties)))
        ) {
          return Effect.fail(new ArtifactError("artifact-request-invalid"))
        }
        ids.add(component.id)
      }
      if (
        !ids.has(decoded.rootComponentId) ||
        decoded.components.some((component) =>
          component.children?.some((childId) => !ids.has(childId)),
        )
      ) {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      let source: string
      try {
        source = JSON.stringify(decoded)
      } catch {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      if (new TextEncoder().encode(source).byteLength > maximumDocumentBytes) {
        return Effect.fail(new ArtifactError("artifact-request-invalid"))
      }
      const copy = JSON.parse(source) as ArtifactDocument
      for (const component of copy.components) {
        if (component.properties !== undefined) {
          freezeJson(component.properties)
        }
        if (component.children !== undefined) Object.freeze(component.children)
        Object.freeze(component)
      }
      freezeJson(copy.data)
      Object.freeze(copy.components)
      return Effect.succeed(Object.freeze(copy))
    }),
  )

const validTimestamp = (value: string): boolean => {
  const parsed = new Date(value)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString() === value
}

const decodeRecord = (
  input: unknown,
): Effect.Effect<ArtifactView, ArtifactError> =>
  Schema.decodeUnknown(ArtifactRecordSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(() => new ArtifactError("artifact-store-unavailable")),
    Effect.flatMap((record) =>
      validTimestamp(record.updatedAt)
        ? decodeArtifactDocument(record.document).pipe(
            Effect.mapError(
              () => new ArtifactError("artifact-store-unavailable"),
            ),
            Effect.map((document) =>
              Object.freeze({ ...record, document }) as ArtifactView,
            ),
          )
        : Effect.fail(new ArtifactError("artifact-store-unavailable")),
    ),
  )

const decodeRegistry = (
  input: unknown,
): Effect.Effect<ArtifactRegistry, ArtifactError> =>
  Schema.decodeUnknown(ArtifactRegistrySchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(() => new ArtifactError("artifact-store-unavailable")),
    Effect.flatMap((decoded) =>
      Effect.forEach(decoded.artifacts, decodeRecord).pipe(
        Effect.flatMap((artifacts) => {
          const keys = new Set<string>()
          for (const artifact of artifacts) {
            const key = `${artifact.sessionId}\0${artifact.artifactId}`
            if (keys.has(key)) {
              return Effect.fail(
                new ArtifactError("artifact-store-unavailable"),
              )
            }
            keys.add(key)
          }
          for (const sessionId of new Set(
            artifacts.map((artifact) => artifact.sessionId),
          )) {
            if (!sessionInspectionFits(artifacts, sessionId)) {
              return Effect.fail(
                new ArtifactError("artifact-store-unavailable"),
              )
            }
          }
          return Effect.succeed(
            Object.freeze({
              version: 1 as const,
              artifacts: Object.freeze(artifacts),
            }),
          )
        }),
      ),
    ),
  )

const emptyRegistry = (): ArtifactRegistry =>
  Object.freeze({ version: 1, artifacts: Object.freeze([]) })

export interface ArtifactStore {
  readonly load: Effect.Effect<ArtifactRegistry, ArtifactError>
  readonly replace: (
    registry: ArtifactRegistry,
  ) => Effect.Effect<void, ArtifactError>
}

const sortRegistry = (registry: ArtifactRegistry): ArtifactRegistry => ({
  version: 1,
  artifacts: [...registry.artifacts].sort(
    (left, right) =>
      left.sessionId.localeCompare(right.sessionId) ||
      left.artifactId.localeCompare(right.artifactId),
  ),
})

export const makeJsonArtifactStore = (path?: string): ArtifactStore => {
  if (path === undefined) {
    let registry = emptyRegistry()
    return {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        decodeRegistry(replacement).pipe(
          Effect.map((validated) => {
            registry = sortRegistry(validated)
          }),
        ),
    }
  }

  const load = Effect.tryPromise({
    try: async () => {
      try {
        const metadata = await nodeLstat(path)
        if (!metadata.isFile() || (metadata.mode & 0o777) !== 0o600) {
          throw new Error("artifact store is not private")
        }
        return await nodeReadFile(path, "utf8")
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return undefined
        }
        throw error
      }
    },
    catch: () => new ArtifactError("artifact-store-unavailable"),
  }).pipe(
    Effect.flatMap((source) => {
      if (source === undefined) return Effect.succeed(emptyRegistry())
      return Effect.try({
        try: () => JSON.parse(source) as unknown,
        catch: () => new ArtifactError("artifact-store-unavailable"),
      }).pipe(Effect.flatMap(decodeRegistry))
    }),
  )

  const replace = (replacement: ArtifactRegistry) =>
    decodeRegistry(replacement).pipe(
      Effect.map(sortRegistry),
      Effect.flatMap((validated) =>
        Effect.tryPromise({
          try: async () => {
            const directory = dirname(path)
            await nodeMkdir(directory, { recursive: true })
            const temporaryPath = join(
              directory,
              `.${basename(path)}.${crypto.randomUUID()}.tmp`,
            )
            let handle: Awaited<ReturnType<typeof nodeOpen>> | undefined
            try {
              handle = await nodeOpen(temporaryPath, "wx", 0o600)
              await handle.writeFile(`${JSON.stringify(validated, null, 2)}\n`)
              await handle.sync()
              await handle.close()
              handle = undefined
              await nodeRename(temporaryPath, path)
              const directoryHandle = await nodeOpen(directory, "r")
              try {
                await directoryHandle.sync()
              } finally {
                await directoryHandle.close()
              }
            } catch (error) {
              await handle?.close().catch(() => undefined)
              await nodeUnlink(temporaryPath).catch(() => undefined)
              throw error
            }
          },
          catch: () => new ArtifactError("artifact-store-unavailable"),
        }),
      ),
    )

  return { load, replace }
}

export interface ArtifactService {
  readonly create: (
    input: CreateArtifactInput,
  ) => Effect.Effect<ArtifactView, ArtifactError>
  readonly update: (
    input: UpdateArtifactInput,
  ) => Effect.Effect<ArtifactView, ArtifactError>
  readonly archive: (
    input: ArchiveArtifactInput,
  ) => Effect.Effect<ArtifactView, ArtifactError>
  readonly inspectSession: (
    sessionId: string,
  ) => Effect.Effect<readonly ArtifactView[], ArtifactError>
  readonly dispatchInteraction: <A, E, R>(
    sessionId: string,
    input: unknown,
    deliver: (interaction: ArtifactInteraction) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, ArtifactError | E, R>
}

export const startArtifactService = ({
  store,
  now = () => new Date().toISOString(),
}: {
  readonly store: ArtifactStore
  readonly now?: () => string
}): Effect.Effect<ArtifactService, ArtifactError> =>
  Effect.gen(function* () {
    const loaded = yield* Effect.exit(store.load)
    if (Exit.isFailure(loaded)) {
      return yield* Effect.fail(
        new ArtifactError("artifact-store-unavailable"),
      )
    }
    let registry = loaded.value
    const semaphore = yield* Effect.makeSemaphore(1)

    const persist = (next: ArtifactRegistry, view: ArtifactView) =>
      Effect.gen(function* () {
        const orderedNext = sortRegistry(next)
        const replaced = yield* Effect.exit(store.replace(orderedNext))
        if (Exit.isSuccess(replaced)) {
          registry = orderedNext
          return view
        }
        if (Cause.isInterruptedOnly(replaced.cause)) {
          return yield* Effect.interrupt
        }
        const readBack = yield* Effect.exit(store.load)
        if (
          Exit.isFailure(readBack) &&
          Cause.isInterruptedOnly(readBack.cause)
        ) {
          return yield* Effect.interrupt
        }
        if (Exit.isSuccess(readBack)) {
          registry = sortRegistry(readBack.value)
          if (JSON.stringify(registry) === JSON.stringify(orderedNext)) {
            return view
          }
        }
        return yield* Effect.fail(
          new ArtifactError("artifact-store-unavailable"),
        )
      })

    const validateKey = (sessionId: string, artifactId: string) =>
      isSessionId(sessionId) && Schema.is(ArtifactIdSchema)(artifactId)

    const indexOf = (sessionId: string, artifactId: string) =>
      registry.artifacts.findIndex(
        (artifact) =>
          artifact.sessionId === sessionId &&
          artifact.artifactId === artifactId,
      )

    const replaceAt = (index: number, artifact: ArtifactView) => ({
      version: 1 as const,
      artifacts: registry.artifacts.map((current, currentIndex) =>
        currentIndex === index ? artifact : current,
      ),
    })

    /**
     * The three ways to touch a live artifact — update, archive, and delivering
     * an interaction to one — ask the registry the same question in the same
     * order: does it exist, is it still active, and is the caller holding the
     * revision it thinks it is. Answered once, so the three cannot drift.
     */
    const resolveMutableArtifact = (
      sessionId: string,
      artifactId: string,
      expectedRevision: number,
    ): Effect.Effect<
      { readonly artifact: ArtifactView; readonly index: number },
      ArtifactError
    > =>
      Effect.suspend(() => {
        const index = indexOf(sessionId, artifactId)
        if (index === -1) {
          return Effect.fail(new ArtifactError("artifact-not-found"))
        }
        const artifact = registry.artifacts[index]!
        if (artifact.lifecycle === "archived") {
          return Effect.fail(new ArtifactError("artifact-archived"))
        }
        if (artifact.revision !== expectedRevision) {
          return Effect.fail(new ArtifactError("artifact-revision-conflict"))
        }
        return Effect.succeed({ artifact, index })
      })

    const create = (input: CreateArtifactInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const existing = indexOf(input.sessionId, input.artifactId)
          if (
            !validateKey(input.sessionId, input.artifactId) ||
            !Schema.is(ArtifactTitleSchema)(input.title) ||
            existing !== -1
          ) {
            return yield* Effect.fail(
              new ArtifactError(
                existing === -1
                  ? "artifact-request-invalid"
                  : "artifact-already-exists",
              ),
            )
          }
          const document = yield* decodeArtifactDocument(input.document)
          const updatedAt = now()
          if (!validTimestamp(updatedAt)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-store-unavailable"),
            )
          }
          const view = Object.freeze({
            sessionId: input.sessionId,
            artifactId: input.artifactId,
            title: input.title,
            lifecycle: "active" as const,
            revision: 1,
            updatedAt,
            document,
          })
          const next = {
            version: 1 as const,
            artifacts: [...registry.artifacts, view],
          }
          if (!sessionInspectionFits(next.artifacts, input.sessionId)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          return yield* persist(next, view)
        }),
      )

    const update = (input: UpdateArtifactInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          if (
            !validateKey(input.sessionId, input.artifactId) ||
            !Number.isSafeInteger(input.expectedRevision) ||
            input.expectedRevision < 1 ||
            (input.title === undefined && input.document === undefined) ||
            (input.title !== undefined &&
              !Schema.is(ArtifactTitleSchema)(input.title))
          ) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          const { artifact: current, index } = yield* resolveMutableArtifact(
            input.sessionId,
            input.artifactId,
            input.expectedRevision,
          )
          const document =
            input.document === undefined
              ? current.document
              : yield* decodeArtifactDocument(input.document)
          const updatedAt = now()
          if (!validTimestamp(updatedAt)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-store-unavailable"),
            )
          }
          const view = Object.freeze({
            ...current,
            title: input.title ?? current.title,
            revision: current.revision + 1,
            updatedAt,
            document,
          })
          const next = replaceAt(index, view)
          if (!sessionInspectionFits(next.artifacts, input.sessionId)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          return yield* persist(next, view)
        }),
      )

    const archive = (input: ArchiveArtifactInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          if (
            !validateKey(input.sessionId, input.artifactId) ||
            !Number.isSafeInteger(input.expectedRevision) ||
            input.expectedRevision < 1
          ) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          const { artifact: current, index } = yield* resolveMutableArtifact(
            input.sessionId,
            input.artifactId,
            input.expectedRevision,
          )
          const updatedAt = now()
          if (!validTimestamp(updatedAt)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-store-unavailable"),
            )
          }
          const view = Object.freeze({
            ...current,
            lifecycle: "archived" as const,
            revision: current.revision + 1,
            updatedAt,
          })
          return yield* persist(replaceAt(index, view), view)
        }),
      )

    const inspectSession = (sessionId: string) =>
      Effect.suspend(() =>
        isSessionId(sessionId)
          ? Effect.succeed(
              Object.freeze(
                registry.artifacts
                  .filter((artifact) => artifact.sessionId === sessionId)
                  .sort((left, right) =>
                    left.artifactId.localeCompare(right.artifactId),
                  ),
              ),
            )
          : Effect.fail(new ArtifactError("artifact-request-invalid")),
      )

    const dispatchInteraction = <A, E, R>(
      sessionId: string,
      input: unknown,
      deliver: (interaction: ArtifactInteraction) => Effect.Effect<A, E, R>,
    ): Effect.Effect<A, ArtifactError | E, R> =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          if (!isSessionId(sessionId)) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          const decoded = yield* decodeArtifactInteraction(input)
          const { artifact } = yield* resolveMutableArtifact(
            sessionId,
            decoded.artifactId,
            decoded.artifactRevision,
          )
          const component = artifact.document.components.find(
            ({ id }) => id === decoded.componentId,
          )
          if (
            component === undefined ||
            !componentDeclaresAction(component, decoded.actionId)
          ) {
            return yield* Effect.fail(
              new ArtifactError("artifact-request-invalid"),
            )
          }
          return yield* deliver(decoded)
        }),
      )

    return { archive, create, dispatchInteraction, inspectSession, update }
  })
