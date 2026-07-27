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
const companionFilePattern = /^companion-[a-f0-9]{64}\.json$/
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const maximumCapabilityBytes = 4 * 1024
const maximumCompanionsPerSession = 8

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
 * What a capability holder may reach on the session it authenticates as. A
 * session's own agent holds all three; a companion holds a narrower grant —
 * always `metadata`, plus whatever its context asked for.
 */
export type AgentGrant = "metadata" | "board" | "control"

const sessionGrants: ReadonlySet<AgentGrant> = new Set<AgentGrant>([
  "metadata",
  "board",
  "control",
])

export interface AgentCaller {
  readonly sessionId: string
  readonly grants: ReadonlySet<AgentGrant>
}

export interface CompanionGrantRequest {
  readonly sessionId: string
  readonly companionId: string
  readonly capabilities: readonly "board"[]
}

/**
 * Authenticates cooperating Tend processes as one exact session. It does not
 * isolate hostile processes running as the same operating-system user.
 */
export interface AgentCapabilityManager {
  readonly prepare: (
    sessionId: string,
  ) => Effect.Effect<PreparedAgentCapability, AgentCapabilityError>
  /**
   * Mints a capability for a companion of `sessionId`, scoped to the parent
   * session's own surfaces: read of its metadata always, write of what it
   * keeps only when the context granted `board`. Cleanup rides `revoke`, so a
   * session's archive takes its companions' grants with it.
   */
  readonly prepareCompanion: (
    request: CompanionGrantRequest,
  ) => Effect.Effect<PreparedAgentCapability, AgentCapabilityError>
  readonly resolveCaller: (
    token: string,
  ) => Effect.Effect<AgentCaller, AgentCapabilityError>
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

/**
 * The same rule as `applyAgentCapabilityEnvironment` in the case where there is
 * nothing to apply: whatever else is in this environment, the capability
 * variable is Tend's to write and nobody else's.
 *
 * Silence is not enough. A context composes a launch environment, so it can put
 * a path of its choosing under this name — and when nothing overwrites it, that
 * path is what the program reads. Every caller of `applyAgentCapabilityEnvironment`
 * needs a partner for the branch where no capability was minted, or the
 * not-minting quietly promotes the context's value to the real one.
 */
export const withoutAgentCapabilityEnvironment = (
  environment: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> | undefined => {
  if (environment === undefined) return undefined
  if (!Object.hasOwn(environment, TEND_AGENT_CAPABILITY_FILE_ENV)) {
    return environment
  }
  const { [TEND_AGENT_CAPABILITY_FILE_ENV]: _removed, ...rest } = environment
  return Object.freeze(rest)
}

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

const companionCapabilityName = (
  sessionId: string,
  companionId: string,
): string =>
  `companion-${createHash("sha256")
    .update(sessionId)
    .update("\u0000")
    .update(companionId)
    .digest("hex")}.json`

const isCompanionId = (value: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)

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
  const callerByToken = new Map<string, AgentCaller>()
  const tokenBySession = new Map<string, string>()
  const companionTokens = new Map<string, Map<string, string>>()
  const configurationIsValid =
    isSafeAbsolutePath(directoryPath) && isSafeAbsolutePath(socketPath)

  const mint = async (
    capabilityFilePath: string,
  ): Promise<string> => {
    const token = randomBytes(32).toString("base64url")
    await writeCapability(capabilityFilePath, {
      version: 1,
      socketPath,
      token,
    })
    return token
  }

  const forgetCompanions = (sessionId: string): readonly string[] => {
    const held = companionTokens.get(sessionId)
    if (held === undefined) return []
    companionTokens.delete(sessionId)
    const names: string[] = []
    for (const [companionId, token] of held) {
      callerByToken.delete(token)
      names.push(companionCapabilityName(sessionId, companionId))
    }
    return names
  }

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
    const token = await mint(capabilityFilePath)
    const previousToken = tokenBySession.get(sessionId)
    if (previousToken !== undefined) {
      callerByToken.delete(previousToken)
    }
    tokenBySession.set(sessionId, token)
    callerByToken.set(token, Object.freeze({ sessionId, grants: sessionGrants }))
    return Object.freeze({ capabilityFilePath })
  }

  const prepareCompanion = async ({
    sessionId,
    companionId,
    capabilities,
  }: CompanionGrantRequest): Promise<PreparedAgentCapability> => {
    const held = companionTokens.get(sessionId) ?? new Map<string, string>()
    if (
      !configurationIsValid ||
      !isSessionId(sessionId) ||
      !isCompanionId(companionId) ||
      capabilities.some((capability) => capability !== "board") ||
      (!held.has(companionId) &&
        held.size >= maximumCompanionsPerSession)
    ) {
      throw new Error()
    }
    await ensurePrivateDirectory(directoryPath)
    const capabilityFilePath = join(
      directoryPath,
      companionCapabilityName(sessionId, companionId),
    )
    const token = await mint(capabilityFilePath)
    const previousToken = held.get(companionId)
    if (previousToken !== undefined) callerByToken.delete(previousToken)
    held.set(companionId, token)
    companionTokens.set(sessionId, held)
    callerByToken.set(
      token,
      Object.freeze({
        sessionId,
        grants: new Set<AgentGrant>([
          "metadata",
          ...(capabilities.includes("board") ? (["board"] as const) : []),
        ]),
      }),
    )
    return Object.freeze({ capabilityFilePath })
  }

  return {
    prepareCompanion: (request) =>
      Effect.tryPromise({
        try: () => prepareCompanion(request),
        catch: () => new AgentCapabilityError(),
      }),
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
            /* A companion grant is minted per consult and never outlives the
               daemon that knows its token, so every companion file on disk at
               a refresh is already dead. */
            const staleCompanion = companionFilePattern.test(entry)
            const staleTemporary =
              entry.startsWith(".agent-capability.") &&
              entry.endsWith(".tmp")
            if (staleCapability || staleCompanion || staleTemporary) {
              await unlink(join(directoryPath, entry))
            }
          }
          for (const sessionId of companionTokens.keys()) {
            forgetCompanions(sessionId)
          }
          const activeSet = new Set(uniqueSessionIds)
          for (const [sessionId, token] of tokenBySession) {
            if (!activeSet.has(sessionId)) {
              tokenBySession.delete(sessionId)
              callerByToken.delete(token)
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
          // A session's archive takes its companions' grants with it.
          for (const name of [
            capabilityName(sessionId),
            ...forgetCompanions(sessionId),
          ]) {
            try {
              await unlink(join(directoryPath, name))
            } catch (error) {
              if (errorCode(error) !== "ENOENT") throw error
            }
          }
          const token = tokenBySession.get(sessionId)
          if (token !== undefined) callerByToken.delete(token)
          tokenBySession.delete(sessionId)
        },
        catch: () => new AgentCapabilityError(),
      }),
    resolveCaller: (token) => {
      const caller = tokenPattern.test(token)
        ? callerByToken.get(token)
        : undefined
      return caller === undefined
        ? Effect.fail(new AgentCapabilityError())
        : Effect.succeed(caller)
    },
  }
}
