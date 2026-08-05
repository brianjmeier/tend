import { constants } from "node:fs"
import {
  access,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rm,
  unlink,
} from "node:fs/promises"
import { createHash, randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { basename, dirname, join, resolve, sep } from "node:path"

import {
  repository,
  type CommandRunner,
  type CommandOptions,
  type CommandResult,
} from "./github"

export type PreparedReview = {
  checkout: string
  signal: string
}

export interface ReviewWorkspaces {
  prepare(number: number): Promise<PreparedReview>
  start(number: number): Promise<void>
  started(number: number): Promise<boolean>
  remove(number: number): Promise<void>
}

type MutationPhase = "ready" | "review" | "cleanup" | "quarantine"

type FileIdentity = {
  dev: number
  ino: number
  uid: number
}

type OwnedDirectory = FileIdentity & {
  path: string
}

type OwnedRoot = OwnedDirectory & {
  namespace: readonly OwnedDirectory[]
}

const OWNED_STATE_ERROR = "The review workspace is not owned state."
const ESCAPED_PATH_ERROR =
  "The review checkout path escaped its configured root."

export const reviewerContextId = "pr-reviewers"

const configuredContextId = (value: string): string => {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)) {
    throw new Error("The configured reviewer context id is invalid.")
  }
  return value
}

const configuredRepository = (
  repositoryName: string,
): { owner: string; name: string; identity: string } => {
  const match = repositoryName.match(
    /^([A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99}))\/([A-Za-z0-9_.-]{1,100})$/,
  )
  if (match === null || match[2]!.endsWith(".git")) {
    throw new Error("The configured GitHub repository is invalid.")
  }
  const owner = match[1]!.toLowerCase()
  const name = match[2]!.toLowerCase()
  return { owner, name, identity: `github.com/${owner}/${name}` }
}

export const reviewWorkspaceRoot = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
  repositoryName = repository,
  contextId = reviewerContextId,
): string => {
  const configured = configuredRepository(repositoryName)
  return join(
    environment.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state"),
    "tend",
    configuredContextId(contextId),
    "github.com",
    configured.owner,
    configured.name,
  )
}

export const assertInsideRoot = (root: string, candidate: string): string => {
  const resolvedRoot = resolve(root)
  const resolvedCandidate = resolve(candidate)
  if (!resolvedCandidate.startsWith(`${resolvedRoot}${sep}`)) {
    throw new Error(ESCAPED_PATH_ERROR)
  }
  return resolvedCandidate
}

const identityOf = (info: {
  dev: number
  ino: number
  uid: number
}): FileIdentity => ({ dev: info.dev, ino: info.ino, uid: info.uid })

const sameIdentity = (left: FileIdentity, right: FileIdentity): boolean =>
  left.dev === right.dev && left.ino === right.ino && left.uid === right.uid

const currentUid = (): number | undefined => process.getuid?.()

const isOwner = (uid: number): boolean => {
  const expected = currentUid()
  return expected === undefined || uid === expected
}

const privateMode = (mode: number): boolean => (mode & 0o077) === 0

const missing = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT"

const existingInfo = async (path: string) => {
  try {
    return await lstat(path)
  } catch (error) {
    if (missing(error)) return undefined
    throw error
  }
}

const assertPrivateDirectory = async (path: string): Promise<OwnedDirectory> => {
  const configuredInfo = await lstat(path)
  if (
    configuredInfo.isSymbolicLink() ||
    !configuredInfo.isDirectory() ||
    !isOwner(configuredInfo.uid) ||
    !privateMode(configuredInfo.mode)
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
  const canonicalPath = await realpath(path)
  const canonicalInfo = await lstat(canonicalPath)
  if (
    canonicalInfo.isSymbolicLink() ||
    !canonicalInfo.isDirectory() ||
    !sameIdentity(identityOf(configuredInfo), identityOf(canonicalInfo))
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
  return { path: canonicalPath, ...identityOf(canonicalInfo) }
}

const createPrivateDirectory = async (path: string): Promise<OwnedDirectory> => {
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "EEXIST"
    ) {
      throw error
    }
  }
  return assertPrivateDirectory(path)
}

const canonicalizeAncestor = async (
  configuredPath: string,
): Promise<{ path: string; created: OwnedDirectory[] }> => {
  let current = resolve(configuredPath)
  const missingSegments: string[] = []
  while ((await existingInfo(current)) === undefined) {
    const parent = dirname(current)
    if (parent === current) throw new Error(OWNED_STATE_ERROR)
    missingSegments.unshift(basename(current))
    current = parent
  }
  const canonical = await realpath(current)
  const ancestorInfo = await lstat(canonical)
  if (!ancestorInfo.isDirectory()) throw new Error(OWNED_STATE_ERROR)

  const created: OwnedDirectory[] = []
  current = canonical
  for (const segment of missingSegments) {
    current = join(current, segment)
    created.push(await createPrivateDirectory(current))
  }
  return { path: current, created }
}

const assertOwnedRoot = async (
  configuredBase: string,
  ownedSegments: readonly string[],
): Promise<OwnedRoot> => {
  if (
    ownedSegments.length === 0 ||
    ownedSegments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.includes(sep),
    )
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
  const base = await canonicalizeAncestor(configuredBase)
  const namespace = [...base.created]
  let current = base.path
  for (const segment of ownedSegments) {
    current = join(current, segment)
    namespace.push(await createPrivateDirectory(current))
  }
  const final = namespace.at(-1)
  if (final === undefined) throw new Error(OWNED_STATE_ERROR)
  return { ...final, namespace }
}

const verifyRoot = async (root: OwnedRoot): Promise<void> => {
  for (const directory of root.namespace) {
    const info = await existingInfo(directory.path)
    if (
      info === undefined ||
      info.isSymbolicLink() ||
      !info.isDirectory() ||
      !isOwner(info.uid) ||
      !privateMode(info.mode) ||
      !sameIdentity(directory, identityOf(info)) ||
      (await realpath(directory.path)) !== directory.path
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
  }
}

const assertOwnedDirectory = async (
  root: OwnedRoot,
  path: string,
  expected?: FileIdentity,
): Promise<FileIdentity> => {
  await verifyRoot(root)
  const info = await existingInfo(path)
  if (
    info === undefined ||
    info.isSymbolicLink() ||
    !info.isDirectory() ||
    !isOwner(info.uid) ||
    (info.mode & 0o022) !== 0
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
  const identity = identityOf(info)
  if (expected !== undefined && !sameIdentity(expected, identity)) {
    throw new Error(OWNED_STATE_ERROR)
  }
  const canonical = await realpath(path)
  assertInsideRoot(root.path, canonical)
  return identity
}

const assertOwnedControl = async (
  path: string,
  expected?: FileIdentity,
): Promise<FileIdentity | undefined> => {
  const info = await existingInfo(path)
  if (info === undefined) {
    if (expected !== undefined) throw new Error(OWNED_STATE_ERROR)
    return undefined
  }
  if (
    info.isSymbolicLink() ||
    !info.isFile() ||
    !isOwner(info.uid) ||
    info.nlink !== 1
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
  const identity = identityOf(info)
  if (expected !== undefined && !sameIdentity(expected, identity)) {
    throw new Error(OWNED_STATE_ERROR)
  }
  return identity
}

const assertUnchangedControl = async (
  path: string,
  expected: FileIdentity | undefined,
): Promise<void> => {
  const current = await assertOwnedControl(path)
  if (
    (expected === undefined) !== (current === undefined) ||
    (expected !== undefined &&
      current !== undefined &&
      !sameIdentity(expected, current))
  ) {
    throw new Error(OWNED_STATE_ERROR)
  }
}

const assertUnchangedDirectory = async (
  root: OwnedRoot,
  path: string,
  expected: FileIdentity | undefined,
): Promise<void> => {
  if (expected === undefined) {
    if ((await existingInfo(path)) !== undefined) {
      throw new Error(OWNED_STATE_ERROR)
    }
    return
  }
  await assertOwnedDirectory(root, path, expected)
}

const exists = async (path: string): Promise<boolean> => {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

const commandError = (executable: string, result: CommandResult): Error => {
  const detail = result.stderr.trim()
  return new Error(
    `${executable} exited with status ${result.exitCode}.${
      detail.length === 0 ? "" : ` ${detail}`
    }`,
  )
}

const canonicalRemote = (value: string): string | undefined => {
  const trimmed = value.trim()
  const scp = trimmed.match(
    /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/,
  )
  if (scp !== null) {
    return `github.com/${scp[1]!.toLowerCase()}/${scp[2]!.toLowerCase()}`
  }
  try {
    const url = new URL(trimmed)
    if (
      url.hostname.toLowerCase() !== "github.com" ||
      !(url.protocol === "https:" || url.protocol === "ssh:") ||
      url.port !== "" ||
      url.password !== "" ||
      (url.protocol === "https:" && url.username !== "") ||
      (url.protocol === "ssh:" && !["", "git"].includes(url.username)) ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      return undefined
    }
    const parts = url.pathname.replace(/^\//, "").split("/")
    if (parts.length !== 2) return undefined
    const owner = parts[0]!
    const name = parts[1]!.replace(/\.git$/, "")
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name)) {
      return undefined
    }
    return `github.com/${owner.toLowerCase()}/${name.toLowerCase()}`
  } catch {
    return undefined
  }
}

const metadataFor = (
  repositoryIdentity: string,
  number: number,
  head: string,
) => {
  const content = {
    version: 1,
    repository: repositoryIdentity,
    number,
    head,
  } as const
  return {
    ...content,
    contentAddress: createHash("sha256")
      .update(JSON.stringify(content))
      .digest("hex"),
  }
}

const exactReadyMetadata = (
  value: unknown,
  expected: ReturnType<typeof metadataFor>,
): boolean => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).sort().join(",") ===
      "contentAddress,head,number,repository,version" &&
    record.version === expected.version &&
    record.repository === expected.repository &&
    record.number === expected.number &&
    record.head === expected.head &&
    record.contentAddress === expected.contentAddress
  )
}

const readReadyMetadata = async (
  path: string,
  expected: ReturnType<typeof metadataFor>,
): Promise<boolean> => {
  const identity = await assertOwnedControl(path)
  if (identity === undefined) return false
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const before = await handle.stat()
    if (
      !before.isFile() ||
      !isOwner(before.uid) ||
      before.nlink !== 1 ||
      before.size > 4_096 ||
      !sameIdentity(identity, identityOf(before))
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await handle.readFile("utf8")) as unknown
    } catch {
      return false
    }
    const after = await handle.stat()
    if (!sameIdentity(identityOf(before), identityOf(after))) {
      throw new Error(OWNED_STATE_ERROR)
    }
    return exactReadyMetadata(parsed, expected)
  } finally {
    await handle.close()
  }
}

const createEmptyControl = async (
  root: OwnedRoot,
  checkout: string,
  checkoutIdentity: FileIdentity,
  path: string,
): Promise<void> => {
  await verifyRoot(root)
  await assertOwnedDirectory(root, checkout, checkoutIdentity)
  const existing = await assertOwnedControl(path)
  if (existing !== undefined) {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await handle.stat()
      if (
        !sameIdentity(existing, identityOf(info)) ||
        info.size !== 0 ||
        !privateMode(info.mode)
      ) {
        throw new Error(OWNED_STATE_ERROR)
      }
      return
    } finally {
      await handle.close()
    }
  }
  let handle
  try {
    handle = await open(
      path,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    )
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error.code === "EEXIST" || error.code === "ELOOP")
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
    throw error
  }
  try {
    const info = await handle.stat()
    if (
      !info.isFile() ||
      !isOwner(info.uid) ||
      !privateMode(info.mode) ||
      info.nlink !== 1
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
    await handle.sync()
    await verifyRoot(root)
    await assertOwnedDirectory(root, checkout, checkoutIdentity)
    const landed = await assertOwnedControl(path)
    if (landed === undefined || !sameIdentity(identityOf(info), landed)) {
      throw new Error(OWNED_STATE_ERROR)
    }
  } finally {
    await handle.close()
  }
}

const writeReadyMetadata = async (
  root: OwnedRoot,
  checkout: string,
  checkoutIdentity: FileIdentity,
  path: string,
  metadata: ReturnType<typeof metadataFor>,
): Promise<void> => {
  const prior = await assertOwnedControl(path)
  const temporary = join(root.path, `.ready-${randomUUID()}.tmp`)
  const handle = await open(
    temporary,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  )
  let landed = false
  try {
    await handle.writeFile(`${JSON.stringify(metadata)}\n`)
    await handle.sync()
    const temporaryInfo = await handle.stat()
    if (
      !temporaryInfo.isFile() ||
      !isOwner(temporaryInfo.uid) ||
      !privateMode(temporaryInfo.mode) ||
      temporaryInfo.nlink !== 1
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
    await verifyRoot(root)
    await assertOwnedDirectory(root, checkout, checkoutIdentity)
    const current = await assertOwnedControl(path)
    if (
      (prior === undefined) !== (current === undefined) ||
      (prior !== undefined &&
        current !== undefined &&
        !sameIdentity(prior, current))
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
    await rename(temporary, path)
    landed = true
    await verifyRoot(root)
    const destination = await assertOwnedControl(path)
    if (
      destination === undefined ||
      !sameIdentity(identityOf(temporaryInfo), destination)
    ) {
      throw new Error(OWNED_STATE_ERROR)
    }
  } finally {
    await handle.close()
    if (!landed) await rm(temporary, { force: true }).catch(() => {})
  }
}

export const createReviewWorkspaces = ({
  root,
  runner,
  repositoryName = repository,
  contextId = reviewerContextId,
  environment = process.env,
  beforeMutation = async () => {},
}: {
  root?: string
  runner?: CommandRunner
  repositoryName?: string
  contextId?: string
  environment?: Readonly<Record<string, string | undefined>>
  beforeMutation?: (phase: MutationPhase) => Promise<void>
} = {}): ReviewWorkspaces => {
  const configured = configuredRepository(repositoryName)
  const configuredRoot =
    root ?? reviewWorkspaceRoot(environment, repositoryName, contextId)
  const stateBase =
    environment.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state")
  const rootConfiguration =
    root === undefined
      ? {
          base: stateBase,
          segments: [
            "tend",
            configuredContextId(contextId),
            "github.com",
            configured.owner,
            configured.name,
          ],
        }
      : {
          base: dirname(resolve(configuredRoot)),
          segments: [basename(resolve(configuredRoot))],
        }
  let ownedRoot: Promise<OwnedRoot> | undefined
  const rootFor = (): Promise<OwnedRoot> =>
    (ownedRoot ??= assertOwnedRoot(
      rootConfiguration.base,
      rootConfiguration.segments,
    ))

  const pathsFor = async (number: number): Promise<PreparedReview> => {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new Error("The pull request number is invalid.")
    }
    const owned = await rootFor()
    await verifyRoot(owned)
    return {
      checkout: assertInsideRoot(owned.path, join(owned.path, `pr-${number}`)),
      signal: assertInsideRoot(
        owned.path,
        join(owned.path, `.pr-${number}-review`),
      ),
    }
  }
  const readyFor = async (number: number): Promise<string> => {
    const owned = await rootFor()
    return assertInsideRoot(
      owned.path,
      join(owned.path, `.pr-${number}-ready`),
    )
  }

  const run = async (
    argv: readonly string[],
    options: CommandOptions,
    owned: OwnedRoot,
    checkout: string,
    checkoutIdentity: FileIdentity,
  ): Promise<CommandResult> => {
    if (runner === undefined) {
      throw new Error("The review workspace needs a managed command runner.")
    }
    await verifyRoot(owned)
    await assertOwnedDirectory(owned, checkout, checkoutIdentity)
    const result = await runner.run(argv, options)
    await verifyRoot(owned)
    await assertOwnedDirectory(owned, checkout, checkoutIdentity)
    return result
  }

  const successful = async (
    argv: readonly string[],
    options: CommandOptions,
    owned: OwnedRoot,
    checkout: string,
    checkoutIdentity: FileIdentity,
  ): Promise<CommandResult> => {
    const result = await run(argv, options, owned, checkout, checkoutIdentity)
    if (result.exitCode !== 0) throw commandError(argv[0]!, result)
    return result
  }

  const prepare = async (number: number): Promise<PreparedReview> => {
    const owned = await rootFor()
    const paths = await pathsFor(number)
    const checkoutInfo = await existingInfo(paths.checkout)
    if (checkoutInfo === undefined) {
      await mkdir(paths.checkout, { mode: 0o700 })
    }
    const checkoutIdentity = await assertOwnedDirectory(owned, paths.checkout)

    const intendedResult = await successful(
      [
        "gh",
        "pr",
        "view",
        String(number),
        "--repo",
        repositoryName,
        "--json",
        "headRefOid",
        "--jq",
        ".headRefOid",
      ],
      {},
      owned,
      paths.checkout,
      checkoutIdentity,
    )
    const intendedHead = intendedResult.stdout.trim().toLowerCase()
    if (!/^[0-9a-f]{40}$/.test(intendedHead)) {
      throw new Error("GitHub returned an invalid response.")
    }

    const repositoryDirectory = join(paths.checkout, ".git")
    if (!(await exists(repositoryDirectory))) {
      await successful(
        [
          "gh",
          "repo",
          "clone",
          repositoryName,
          ".",
          "--",
          "--filter=blob:none",
        ],
        { cwd: paths.checkout },
        owned,
        paths.checkout,
        checkoutIdentity,
      )
    }
    await assertOwnedDirectory(owned, repositoryDirectory)

    const remote = await successful(
      ["git", "remote", "get-url", "origin"],
      { cwd: paths.checkout },
      owned,
      paths.checkout,
      checkoutIdentity,
    )
    if (canonicalRemote(remote.stdout) !== configured.identity) {
      throw new Error(
        "The review checkout does not match its configured repository.",
      )
    }

    let currentHead = (
      await successful(
        ["git", "rev-parse", "HEAD"],
        { cwd: paths.checkout },
        owned,
        paths.checkout,
        checkoutIdentity,
      )
    ).stdout.trim().toLowerCase()
    const checkoutPullRequest = async (): Promise<void> => {
      await successful(
        [
          "gh",
          "pr",
          "checkout",
          String(number),
          "--repo",
          repositoryName,
          "--detach",
        ],
        { cwd: paths.checkout },
        owned,
        paths.checkout,
        checkoutIdentity,
      )
    }
    if (currentHead !== intendedHead) {
      await checkoutPullRequest()
      currentHead = (
        await successful(
          ["git", "rev-parse", "HEAD"],
          { cwd: paths.checkout },
          owned,
          paths.checkout,
          checkoutIdentity,
        )
      ).stdout.trim().toLowerCase()
    }
    if (currentHead !== intendedHead) {
      throw new Error("The review checkout does not match the pull request head.")
    }

    let symbolic = await run(
      ["git", "symbolic-ref", "-q", "HEAD"],
      { cwd: paths.checkout },
      owned,
      paths.checkout,
      checkoutIdentity,
    )
    if (symbolic.exitCode === 0) {
      await checkoutPullRequest()
      currentHead = (
        await successful(
          ["git", "rev-parse", "HEAD"],
          { cwd: paths.checkout },
          owned,
          paths.checkout,
          checkoutIdentity,
        )
      ).stdout.trim().toLowerCase()
      symbolic = await run(
        ["git", "symbolic-ref", "-q", "HEAD"],
        { cwd: paths.checkout },
        owned,
        paths.checkout,
        checkoutIdentity,
      )
    }
    if (symbolic.exitCode !== 1 || currentHead !== intendedHead) {
      throw new Error("The review checkout is not detached at the pull request head.")
    }
    const status = await successful(
      ["git", "status", "--porcelain=v1", "--untracked-files=all"],
      { cwd: paths.checkout },
      owned,
      paths.checkout,
      checkoutIdentity,
    )
    if (status.stdout.length !== 0) {
      throw new Error("The review checkout is not clean.")
    }

    const ready = await readyFor(number)
    const metadata = metadataFor(configured.identity, number, intendedHead)
    if (!(await readReadyMetadata(ready, metadata))) {
      await beforeMutation("ready")
      await verifyRoot(owned)
      await assertOwnedDirectory(owned, paths.checkout, checkoutIdentity)
      await writeReadyMetadata(
        owned,
        paths.checkout,
        checkoutIdentity,
        ready,
        metadata,
      )
    }
    return paths
  }

  return {
    prepare,
    start: async (number) => {
      const owned = await rootFor()
      const { checkout, signal } = await pathsFor(number)
      const checkoutIdentity = await assertOwnedDirectory(owned, checkout)
      await beforeMutation("review")
      await createEmptyControl(
        owned,
        checkout,
        checkoutIdentity,
        signal,
      )
    },
    started: async (number) => {
      const owned = await rootFor()
      const { checkout, signal } = await pathsFor(number)
      const checkoutIdentity = await assertOwnedDirectory(owned, checkout)
      const control = await assertOwnedControl(signal)
      if (control === undefined) return false
      const handle = await open(signal, constants.O_RDONLY | constants.O_NOFOLLOW)
      try {
        const info = await handle.stat()
        if (
          !sameIdentity(control, identityOf(info)) ||
          info.size !== 0 ||
          !privateMode(info.mode)
        ) {
          throw new Error(OWNED_STATE_ERROR)
        }
        await verifyRoot(owned)
        await assertOwnedDirectory(owned, checkout, checkoutIdentity)
        return true
      } finally {
        await handle.close()
      }
    },
    remove: async (number) => {
      const owned = await rootFor()
      const paths = await pathsFor(number)
      const ready = await readyFor(number)
      const quarantine = assertInsideRoot(
        owned.path,
        join(owned.path, `.pr-${number}-cleanup-owned`),
      )
      const checkoutInfo = await existingInfo(paths.checkout)
      const checkoutIdentity =
        checkoutInfo === undefined
          ? undefined
          : await assertOwnedDirectory(owned, paths.checkout)
      const quarantineInfo = await existingInfo(quarantine)
      const quarantineIdentity =
        quarantineInfo === undefined
          ? undefined
          : await assertOwnedDirectory(owned, quarantine)
      if (checkoutIdentity !== undefined && quarantineIdentity !== undefined) {
        throw new Error(OWNED_STATE_ERROR)
      }
      const readyIdentity = await assertOwnedControl(ready)
      const signalIdentity = await assertOwnedControl(paths.signal)

      await beforeMutation("cleanup")
      await verifyRoot(owned)
      await assertUnchangedDirectory(owned, paths.checkout, checkoutIdentity)
      await assertUnchangedDirectory(owned, quarantine, quarantineIdentity)
      await assertUnchangedControl(ready, readyIdentity)
      await assertUnchangedControl(paths.signal, signalIdentity)

      const cleanupIdentity = checkoutIdentity ?? quarantineIdentity
      if (cleanupIdentity !== undefined) {
        if (checkoutIdentity !== undefined) {
          await rename(paths.checkout, quarantine)
        }
        await verifyRoot(owned)
        await assertOwnedDirectory(owned, quarantine, cleanupIdentity)
        if ((await existingInfo(paths.checkout)) !== undefined) {
          throw new Error(OWNED_STATE_ERROR)
        }
        const quarantineHandle = await open(
          quarantine,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        )
        try {
          const anchored = await quarantineHandle.stat()
          if (!sameIdentity(cleanupIdentity, identityOf(anchored))) {
            throw new Error(OWNED_STATE_ERROR)
          }
          await beforeMutation("quarantine")
          await verifyRoot(owned)
          await assertOwnedDirectory(owned, quarantine, cleanupIdentity)
          const stillAnchored = await quarantineHandle.stat()
          if (!sameIdentity(identityOf(anchored), identityOf(stillAnchored))) {
            throw new Error(OWNED_STATE_ERROR)
          }
          await rm(quarantine, { recursive: true })
          await verifyRoot(owned)
        } finally {
          await quarantineHandle.close()
        }
      }

      for (const [path, identity] of [
        [ready, readyIdentity],
        [paths.signal, signalIdentity],
      ] as const) {
        if (identity === undefined) {
          if ((await existingInfo(path)) !== undefined) {
            throw new Error(OWNED_STATE_ERROR)
          }
          continue
        }
        await assertOwnedControl(path, identity)
        await unlink(path)
      }
      await verifyRoot(owned)
    },
  }
}
