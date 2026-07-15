import { createHash, randomBytes, randomUUID } from "node:crypto"
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  unlink,
} from "node:fs/promises"
import { dirname, isAbsolute, join } from "node:path"
import { Effect } from "effect"
import { isSessionId } from "./session"

const capabilityFilePattern = /^session-[a-f0-9]{64}\.json$/
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const maximumCapabilityBytes = 4 * 1024

export const TEND_AGENT_CAPABILITY_FILE_ENV =
  "TEND_AGENT_CAPABILITY_FILE" as const

export interface AgentCapability {
  readonly version: 1
  readonly socketPath: string
  readonly token: string
}

export interface PreparedAgentCapability {
  readonly capabilityFilePath: string
}

export class AgentCapabilityError {
  readonly _tag = "AgentCapabilityError"
  readonly message = "The Tend agent capability is unavailable."
}

/**
 * Authenticates cooperating Tend processes as one exact session. It does not
 * isolate hostile processes running as the same operating-system user.
 */
export interface AgentCapabilityManager {
  readonly prepare: (
    sessionId: string,
  ) => Effect.Effect<PreparedAgentCapability, AgentCapabilityError>
  readonly resolveSessionId: (
    token: string,
  ) => Effect.Effect<string, AgentCapabilityError>
  readonly refresh: (
    activeSessionIds: readonly string[],
  ) => Effect.Effect<void, AgentCapabilityError>
  readonly revoke: (
    sessionId: string,
  ) => Effect.Effect<void, AgentCapabilityError>
}

export const applyAgentCapabilityEnvironment = (
  environment: Readonly<Record<string, string>> | undefined,
  capabilityFilePath: string,
): Readonly<Record<string, string>> =>
  Object.freeze({
    ...environment,
    [TEND_AGENT_CAPABILITY_FILE_ENV]: capabilityFilePath,
  })

const isSafeAbsolutePath = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 1024 &&
  !value.includes("\0") &&
  isAbsolute(value)

const isAgentCapability = (value: unknown): value is AgentCapability => {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(",") !== "socketPath,token,version"
  ) {
    return false
  }
  const capability = value as Record<string, unknown>
  return capability.version === 1 &&
    isSafeAbsolutePath(capability.socketPath) &&
    typeof capability.token === "string" &&
    tokenPattern.test(capability.token)
}

const capabilityName = (sessionId: string): string =>
  `session-${createHash("sha256").update(sessionId).digest("hex")}.json`

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : undefined

const ensurePrivateDirectory = async (directoryPath: string): Promise<void> => {
  await mkdir(directoryPath, { recursive: true, mode: 0o700 })
  await chmod(directoryPath, 0o700)
}

const writeCapability = async (
  path: string,
  capability: AgentCapability,
): Promise<void> => {
  const directoryPath = dirname(path)
  const temporaryPath = join(
    directoryPath,
    `.agent-capability.${randomUUID()}.tmp`,
  )
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(temporaryPath, "wx", 0o600)
    await handle.writeFile(`${JSON.stringify(capability)}\n`, "utf8")
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(temporaryPath, path)
  } catch (error) {
    await handle?.close().catch(() => undefined)
    await unlink(temporaryPath).catch(() => undefined)
    throw error
  }
}

export const readAgentCapability = (
  capabilityFilePath: string,
): Effect.Effect<AgentCapability, AgentCapabilityError> =>
  Effect.tryPromise({
    try: async () => {
      if (!isSafeAbsolutePath(capabilityFilePath)) throw new Error()
      const metadata = await lstat(capabilityFilePath)
      const directoryMetadata = await lstat(dirname(capabilityFilePath))
      const currentUserId = process.getuid?.()
      if (
        !metadata.isFile() ||
        (metadata.mode & 0o777) !== 0o600 ||
        !directoryMetadata.isDirectory() ||
        (directoryMetadata.mode & 0o777) !== 0o700 ||
        metadata.uid !== directoryMetadata.uid ||
        (currentUserId !== undefined && metadata.uid !== currentUserId) ||
        metadata.size <= 0 ||
        metadata.size > maximumCapabilityBytes
      ) {
        throw new Error()
      }
      const value: unknown = JSON.parse(
        await readFile(capabilityFilePath, "utf8"),
      )
      if (!isAgentCapability(value)) throw new Error()
      return Object.freeze({ ...value })
    },
    catch: () => new AgentCapabilityError(),
  })

export const makeAgentCapabilityManager = ({
  directoryPath,
  socketPath,
}: {
  readonly directoryPath: string
  readonly socketPath: string
}): AgentCapabilityManager => {
  const sessionByToken = new Map<string, string>()
  const tokenBySession = new Map<string, string>()
  const configurationIsValid =
    isSafeAbsolutePath(directoryPath) && isSafeAbsolutePath(socketPath)

  const prepare = async (
    sessionId: string,
  ): Promise<PreparedAgentCapability> => {
    if (!configurationIsValid || !isSessionId(sessionId)) {
      throw new Error()
    }
    await ensurePrivateDirectory(directoryPath)
    const capabilityFilePath = join(
      directoryPath,
      capabilityName(sessionId),
    )
    const token = randomBytes(32).toString("base64url")
    await writeCapability(capabilityFilePath, {
      version: 1,
      socketPath,
      token,
    })
    const previousToken = tokenBySession.get(sessionId)
    if (previousToken !== undefined) {
      sessionByToken.delete(previousToken)
    }
    tokenBySession.set(sessionId, token)
    sessionByToken.set(token, sessionId)
    return Object.freeze({ capabilityFilePath })
  }

  return {
    prepare: (sessionId) =>
      Effect.tryPromise({
        try: () => prepare(sessionId),
        catch: () => new AgentCapabilityError(),
      }),
    refresh: (activeSessionIds) =>
      Effect.tryPromise({
        try: async () => {
          if (!configurationIsValid || activeSessionIds.length > 10_000) {
            throw new Error()
          }
          const uniqueSessionIds = [...new Set(activeSessionIds)]
          if (!uniqueSessionIds.every(isSessionId)) throw new Error()
          await ensurePrivateDirectory(directoryPath)
          const activeNames = new Set(
            uniqueSessionIds.map(capabilityName),
          )
          for (const sessionId of uniqueSessionIds) {
            await prepare(sessionId)
          }
          for (const entry of await readdir(directoryPath)) {
            const staleCapability =
              capabilityFilePattern.test(entry) && !activeNames.has(entry)
            const staleTemporary =
              entry.startsWith(".agent-capability.") &&
              entry.endsWith(".tmp")
            if (staleCapability || staleTemporary) {
              await unlink(join(directoryPath, entry))
            }
          }
          const activeSet = new Set(uniqueSessionIds)
          for (const [sessionId, token] of tokenBySession) {
            if (!activeSet.has(sessionId)) {
              tokenBySession.delete(sessionId)
              sessionByToken.delete(token)
            }
          }
        },
        catch: () => new AgentCapabilityError(),
      }),
    revoke: (sessionId) =>
      Effect.tryPromise({
        try: async () => {
          if (!configurationIsValid || !isSessionId(sessionId)) {
            throw new Error()
          }
          try {
            await unlink(join(directoryPath, capabilityName(sessionId)))
          } catch (error) {
            if (errorCode(error) !== "ENOENT") throw error
          }
          const token = tokenBySession.get(sessionId)
          if (token !== undefined) sessionByToken.delete(token)
          tokenBySession.delete(sessionId)
        },
        catch: () => new AgentCapabilityError(),
      }),
    resolveSessionId: (token) => {
      const sessionId = tokenPattern.test(token)
        ? sessionByToken.get(token)
        : undefined
      return sessionId === undefined
        ? Effect.fail(new AgentCapabilityError())
        : Effect.succeed(sessionId)
    },
  }
}
