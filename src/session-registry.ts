import {
  mkdir as nodeMkdir,
  open as nodeOpen,
  readFile as nodeReadFile,
  rename as nodeRename,
  unlink as nodeUnlink,
} from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { Effect, Schema } from "effect"
import {
  ContextIdSchema,
  SessionAttachmentIdSchema,
  SessionDisplayNameSchema,
  SessionExecutionTargetSchema,
  SessionIdSchema,
  SessionRecordLaunchSchema,
} from "./session"

export const SessionRecordSchema = Schema.Struct({
  id: SessionIdSchema,
  zellijSessionId: SessionAttachmentIdSchema,
  contextId: ContextIdSchema,
  archived: Schema.Boolean,
  adapterKey: Schema.optional(SessionIdSchema),
  cleanupContextId: Schema.optional(ContextIdSchema),
  displayName: Schema.optional(SessionDisplayNameSchema),
  execution: Schema.optional(SessionExecutionTargetSchema),
  /**
   * What this session was started with, kept so it can be started again.
   *
   * Optional because every record written before this existed has no launch,
   * and those records must keep decoding — they simply cannot be revived. The
   * asymmetry only runs one way: a registry written by a Tend that persists
   * launches is refused by one that does not, since this schema rejects excess
   * properties. Downgrading past this point means the older Tend cannot read
   * its own sessions.
   */
  launch: Schema.optional(SessionRecordLaunchSchema),
  archivePhase: Schema.optional(
    Schema.Literal(
      "program-closed",
      "transport-closed",
      "cleanup-completed",
    ),
  ),
})

export type SessionRecord = typeof SessionRecordSchema.Type

export const SessionRegistrySchema = Schema.Struct({
  version: Schema.Literal(1),
  sessions: Schema.Array(SessionRecordSchema),
})

export type SessionRegistry = typeof SessionRegistrySchema.Type

export class SessionRegistryError {
  readonly _tag = "SessionRegistryError"
  readonly message = "The session registry is unavailable."
}

export interface SessionRegistryStore {
  readonly load: Effect.Effect<SessionRegistry, SessionRegistryError>
  readonly replace: (
    registry: SessionRegistry,
  ) => Effect.Effect<void, SessionRegistryError>
}

export interface SessionRegistryFileHandle {
  readonly close: () => Promise<void>
  readonly sync: () => Promise<void>
  readonly writeFile: (data: string) => Promise<void>
}

export interface SessionRegistryFileSystem {
  readonly mkdir: (path: string) => Promise<void>
  readonly open: (
    path: string,
    flags: "r" | "wx",
    mode?: number,
  ) => Promise<SessionRegistryFileHandle>
  readonly readFile: (path: string) => Promise<string>
  readonly rename: (from: string, to: string) => Promise<void>
  readonly unlink: (path: string) => Promise<void>
}

export const nodeSessionRegistryFileSystem: SessionRegistryFileSystem = {
  mkdir: async (path) => {
    await nodeMkdir(path, { recursive: true })
  },
  open: (path, flags, mode) => nodeOpen(path, flags, mode),
  readFile: (path) => nodeReadFile(path, "utf8"),
  rename: nodeRename,
  unlink: nodeUnlink,
}

const emptyRegistry = (): SessionRegistry => ({
  version: 1,
  sessions: [],
})

const validateRegistry = (input: unknown) =>
  Schema.decodeUnknown(SessionRegistrySchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(() => new SessionRegistryError()),
    Effect.flatMap((registry) => {
      const ids = new Set<string>()
      const zellijIds = new Set<string>()
      for (const session of registry.sessions) {
        if (
          (session.archived && session.archivePhase !== undefined) ||
          (session.archivePhase === "cleanup-completed" &&
            session.cleanupContextId === undefined) ||
          ids.has(session.id) ||
          zellijIds.has(session.zellijSessionId)
        ) {
          return Effect.fail(new SessionRegistryError())
        }
        ids.add(session.id)
        zellijIds.add(session.zellijSessionId)
      }
      return Effect.succeed(registry)
    }),
  )

const loadRegistry = (
  path: string,
  fileSystem: SessionRegistryFileSystem,
) =>
  Effect.tryPromise({
    try: async () => {
      try {
        return await fileSystem.readFile(path)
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
    catch: () => new SessionRegistryError(),
  }).pipe(
    Effect.flatMap((source) => {
      if (source === undefined) {
        return Effect.succeed(emptyRegistry())
      }
      return Effect.try({
        try: () => JSON.parse(source) as unknown,
        catch: () => new SessionRegistryError(),
      }).pipe(Effect.flatMap(validateRegistry))
    }),
  )

const replaceRegistry = (
  path: string,
  registry: SessionRegistry,
  fileSystem: SessionRegistryFileSystem,
) =>
  validateRegistry(registry).pipe(
    Effect.map((validated) => ({
      ...validated,
      sessions: [...validated.sessions].sort((left, right) =>
        left.id.localeCompare(right.id),
      ),
    })),
    Effect.flatMap((validated) => Effect.tryPromise({
    try: async () => {
      const directory = dirname(path)
      await fileSystem.mkdir(directory)
      const temporaryPath = join(
        directory,
        `.${basename(path)}.${crypto.randomUUID()}.tmp`,
      )
      let handle: SessionRegistryFileHandle | undefined
      try {
        handle = await fileSystem.open(temporaryPath, "wx", 0o600)
        await handle.writeFile(`${JSON.stringify(validated, null, 2)}\n`)
        await handle.sync()
        await handle.close()
        handle = undefined
        await fileSystem.rename(temporaryPath, path)
        const directoryHandle = await fileSystem.open(directory, "r")
        try {
          await directoryHandle.sync()
        } finally {
          await directoryHandle.close()
        }
      } catch (error) {
        await handle?.close().catch(() => undefined)
        await fileSystem.unlink(temporaryPath).catch(() => undefined)
        throw error
      }
    },
    catch: () => new SessionRegistryError(),
    })),
  )

export const makeJsonSessionRegistryStore = (
  path: string,
  fileSystem: SessionRegistryFileSystem = nodeSessionRegistryFileSystem,
): SessionRegistryStore => ({
  load: loadRegistry(path, fileSystem),
  replace: (registry) => replaceRegistry(path, registry, fileSystem),
})

/**
 * The in-memory store most of the suite runs on. It validates and re-sorts on
 * write, exactly as the JSON store does, because the alternative is a store
 * that accepts registries the real one refuses — tests standing on something
 * more forgiving than the thing it stands for, which is how a fake becomes a
 * blind spot with a green checkmark.
 *
 * `load` hands back what was stored, so the sort is observable on readback and
 * not only on disk.
 */
export const makeMemorySessionRegistryStore = (): SessionRegistryStore => {
  let registry = emptyRegistry()
  return {
    load: Effect.sync(() => registry),
    replace: (replacement) =>
      validateRegistry(replacement).pipe(
        Effect.map((validated) => ({
          ...validated,
          sessions: [...validated.sessions].sort((left, right) =>
            left.id.localeCompare(right.id),
          ),
        })),
        Effect.map((validated) => {
          registry = validated
        }),
      ),
  }
}
