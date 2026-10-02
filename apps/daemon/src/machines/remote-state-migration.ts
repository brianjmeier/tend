/** Typed, semantics-preserving rewrite for the one legacy remote-state move. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import {
  chmod,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  unlink,
} from "node:fs/promises"
import { basename, dirname, join } from "node:path"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { writeOwnerFile } from "../state/owner-file"
import {
  emptyStateDocument,
  isConfiguredAgentLaunch,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import {
  encodeStateDocumentFile,
  restoreStateDocument,
  StateDocumentNewerError,
} from "../state/state-document-version"
import {
  isPersistentRemoteStateDirectory,
  isRemoteStateMigrationToken,
  isRemoteStateMigrationUid,
  isValidLegacyRemoteStateDirectory,
  REMOTE_STATE_MIGRATION_MANIFEST,
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
  type RemoteStateMigrationMarker,
  type RemoteStateMigrationReceipt,
} from "./remote-state-migration-contract"

const STATE_DOCUMENT = "state-document.json"
const DURABLE_DIRECTORIES = [
  "conversations",
  "contexts",
  "context-pins",
  "hosted-staging",
] as const
const DURABLE_FILES = ["gateway.json", "relay.url"] as const
const LEGACY_STATE_ENTRIES = [
  { path: STATE_DOCUMENT, kind: "file" },
  ...DURABLE_DIRECTORIES.map((path) => ({ path, kind: "directory" as const })),
  ...DURABLE_FILES.map((path) => ({ path, kind: "file" as const })),
] as const
export {
  REMOTE_STATE_MIGRATION_MANIFEST,
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
}
export type { RemoteStateMigrationMarker, RemoteStateMigrationReceipt }

type ManifestEntry = Readonly<{
  path: string
  kind: "directory" | "file"
  bytes?: number
  sha256?: string
}>

const refusalError = (): Error =>
  new Error("The remote state migration was refused.")

const refused = (): never => {
  throw refusalError()
}

/** The one name a conversation's home has inside the conversations
 *  directory — an older record's file or a state directory — checked
 *  before anything is moved by it. */
const conversationEntryName = (path: string, root: string): string => {
  const prefix = `${root}/`
  if (!path.startsWith(prefix)) refused()
  const name = path.slice(prefix.length)
  if (
    name.length === 0 ||
    name.length > 255 ||
    name.includes("/") ||
    name === "." ||
    name === ".." ||
    /[\u0000\r\n]/.test(name)
  ) {
    refused()
  }
  return name
}

const rewriteConversation = (
  session: SessionRecord,
  sourceConversationRoot: string,
  targetConversationRoot: string,
): SessionRecord => {
  if (session.run?.kind !== "conversation") return session
  /* The directories earlier programs kept (a switched record's `retired`)
     are homes under the same root: each moves with it, by its one name, or
     the migration refuses. Left behind, they would name paths outside the
     new store, which the conversation's delete refuses to remove. */
  const retired = session.run.retired
  const movedRetired = retired === undefined
    ? {}
    : { retired: retired.map((path) => `${targetConversationRoot}/${conversationEntryName(path, sourceConversationRoot)}`) }
  if (isConfiguredAgentLaunch(session.launch)) {
    /* A configured record keeps no derived argv or environment: the
       directory moves whole and only explicitly authored paths that name
       this conversation's own home are rebased. A value naming another
       conversation's home under the same root is refused, exactly as the
       raw shape refuses it; an arbitrary provider home outside the owned
       root is carried verbatim, never rewritten. */
    const sourceDir = session.run.stateDir
    if (sourceDir === undefined) return refused()
    const targetDir = `${targetConversationRoot}/${conversationEntryName(sourceDir, sourceConversationRoot)}`
    const ownHome = (value: string): boolean => value === sourceDir || value.startsWith(`${sourceDir}/`)
    const underRoot = (value: string): boolean => value === sourceConversationRoot || value.startsWith(`${sourceConversationRoot}/`)
    const authored = [
      ...(session.launch.cwd === undefined ? [] : [session.launch.cwd]),
      ...Object.values(session.launch.env ?? {}),
    ]
    for (const value of authored) {
      if (underRoot(value) && !ownHome(value)) refused()
    }
    const rebase = (value: string): string =>
      value === sourceDir ? targetDir : value.startsWith(`${sourceDir}/`) ? `${targetDir}${value.slice(sourceDir.length)}` : value
    return {
      ...session,
      launch: {
        ...session.launch,
        ...(session.launch.cwd === undefined ? {} : { cwd: rebase(session.launch.cwd) }),
        ...(session.launch.env === undefined
          ? {}
          : { env: Object.fromEntries(Object.entries(session.launch.env).map(([key, value]) => [key, rebase(value)])) }),
      },
      run: { ...session.run, stateDir: targetDir, ...movedRetired },
    }
  }
  const arguments_ = session.launch.args
  if (arguments_ === undefined) return refused()
  if (session.run.stateDir !== undefined) {
    /* A record with a state directory: the directory moves whole, and
       every launch argument or environment value naming it, or a path
       inside it, follows — a program names its home however it likes, in
       as many places as it likes. What no launch may name is ANOTHER
       conversation's home under the same root: that binding is not this
       record's, and rebasing it would be silently wrong. The program's
       `resume` is carried verbatim — Tend never reads it — which is why a
       program names its files by name inside the directory Tend gives it,
       never by the directory's own path. */
    const sourceDir = session.run.stateDir
    const targetDir = `${targetConversationRoot}/${conversationEntryName(sourceDir, sourceConversationRoot)}`
    const ownHome = (value: string): boolean => value === sourceDir || value.startsWith(`${sourceDir}/`)
    const underRoot = (value: string): boolean => value === sourceConversationRoot || value.startsWith(`${sourceConversationRoot}/`)
    for (const value of [...arguments_, ...Object.values(session.launch.env ?? {})]) {
      if (underRoot(value) && !ownHome(value)) refused()
    }
    const rebase = (value: string): string =>
      value === sourceDir ? targetDir : value.startsWith(`${sourceDir}/`) ? `${targetDir}${value.slice(sourceDir.length)}` : value
    return {
      ...session,
      launch: {
        ...session.launch,
        args: arguments_.map(rebase),
        ...(session.launch.env === undefined ? {} : { env: Object.fromEntries(Object.entries(session.launch.env).map(([key, value]) => [key, rebase(value)])) }),
      },
      run: { ...session.run, stateDir: targetDir, ...movedRetired },
    }
  }
  const sourceFile = session.run.sessionFile
  if (sourceFile === undefined) return refused()
  const filename = conversationEntryName(sourceFile, sourceConversationRoot)
  if (arguments_.filter((argument) => argument === sourceFile).length !== 1) {
    refused()
  }
  const targetFile = `${targetConversationRoot}/${filename}`
  return {
    ...session,
    launch: {
      ...session.launch,
      args: arguments_.map((argument) =>
        argument === sourceFile ? targetFile : argument,
      ),
    },
    run: {
      ...session.run,
      sessionFile: targetFile,
    },
  }
}

export const rewriteRemoteStateDocumentV1 = (input: {
  readonly remoteUid: string
  readonly legacyStateDirectory: string
  readonly persistentStateDirectory: string
  /** Bounded `/tmp/tend-*` smoke/test layout; production omits it. */
  readonly boundedLegacyRootOverride?: string
  readonly document: unknown
  /** The clock an unversioned legacy document's session clocks are stamped
   *  with on the ladder; the build named on the document written back. */
  readonly now: number
  readonly buildId?: string
}): StateDocument => {
  if (
    !isRemoteStateMigrationUid(input.remoteUid) ||
    !isValidLegacyRemoteStateDirectory(input) ||
    !isPersistentRemoteStateDirectory(input.persistentStateDirectory)
  ) {
    refused()
  }

  const document: StateDocument = (() => {
    try {
      return restoreStateDocument(input.document, {
        now: input.now,
        buildId: input.buildId ?? TEND_BUILD_ID,
      }).document
    } catch (error) {
      /* A newer build's document names its versions; it is not a refusal
         the migration should hide behind its generic one. */
      if (error instanceof StateDocumentNewerError) throw error
      return refused()
    }
  })()
  const sourceConversationRoot = `${input.legacyStateDirectory}/conversations`
  const targetConversationRoot = `${input.persistentStateDirectory}/conversations`
  return {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) =>
        rewriteConversation(
          session,
          sourceConversationRoot,
          targetConversationRoot,
        ),
      ),
    })),
    archived: document.archived.map((entry) => ({
      ...entry,
      session: rewriteConversation(
        entry.session,
        sourceConversationRoot,
        targetConversationRoot,
      ),
    })),
  }
}

const codeOf = (error: unknown): string | undefined =>
  (error as NodeJS.ErrnoException | undefined)?.code

const missing = async (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error) => {
      if (codeOf(error) === "ENOENT") return true
      throw error
    },
  )

const validatePrivateDirectory = async (
  path: string,
  uid: number,
): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const standing = await lstat(path)
  if (
    !standing.isDirectory() ||
    standing.isSymbolicLink() ||
    standing.uid !== uid ||
    (standing.mode & 0o077) !== 0
  ) {
    refused()
  }
  return standing
}

/** A conversation's state directory in the prepared generation, whole: the
 *  directory itself and every entry beneath it private to the owner — a
 *  regular file with no other link, or a directory held to the same rule.
 *  Anything else refuses the migration, the statement the one transcript
 *  file made of itself before the directory replaced it; the transcript's
 *  own name is the program's, so the whole directory is held to it. */
const validatePrivateTree = async (path: string, uid: number): Promise<void> => {
  await validatePrivateDirectory(path, uid)
  const children = await readdir(path, { withFileTypes: true })
  for (const child of children) {
    const entry = join(path, child.name)
    if (child.isDirectory()) await validatePrivateTree(entry, uid)
    else if (child.isFile()) await validatePrivateFile(entry, uid)
    else refused()
  }
}

const validateOwnedFile = async (
  path: string,
  uid: number,
): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const standing = await lstat(path)
  if (
    !standing.isFile() ||
    standing.isSymbolicLink() ||
    standing.uid !== uid ||
    standing.nlink !== 1
  ) {
    refused()
  }
  return standing
}

const validatePrivateFile = async (
  path: string,
  uid: number,
): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const standing = await validateOwnedFile(path, uid)
  if ((Number(standing.mode) & 0o077) !== 0) refused()
  return standing
}

const validateOwnedDirectory = async (
  path: string,
  uid: number,
): Promise<void> => {
  const standing = await lstat(path)
  if (
    !standing.isDirectory() ||
    standing.isSymbolicLink() ||
    standing.uid !== uid
  ) {
    refused()
  }
}

const readOwnedFile = async (
  path: string,
  uid: number,
  requirePrivate: boolean,
): Promise<Buffer> => {
  const standing = requirePrivate
    ? await validatePrivateFile(path, uid)
    : await validateOwnedFile(path, uid)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = await file.stat()
    if (
      opened.dev !== standing.dev ||
      opened.ino !== standing.ino ||
      opened.uid !== uid ||
      opened.nlink !== 1 ||
      (requirePrivate && (Number(opened.mode) & 0o077) !== 0)
    ) {
      refused()
    }
    const bytes = await file.readFile()
    const after = await file.stat()
    if (
      after.dev !== opened.dev ||
      after.ino !== opened.ino ||
      after.size !== bytes.byteLength
    ) {
      refused()
    }
    return bytes
  } finally {
    await file.close()
  }
}

const readPrivateFile = (path: string, uid: number): Promise<Buffer> =>
  readOwnedFile(path, uid, true)

const syncDirectory = async (path: string): Promise<void> => {
  const directory = await open(path, constants.O_RDONLY)
  try {
    await directory.sync()
  } finally {
    await directory.close()
  }
}

const readChunks = async (
  file: Awaited<ReturnType<typeof open>>,
  visit: (chunk: Buffer, position: number) => Promise<void> | void,
): Promise<number> => {
  const buffer = Buffer.allocUnsafe(65_536)
  let position = 0
  while (true) {
    const { bytesRead } = await file.read(
      buffer,
      0,
      buffer.byteLength,
      position,
    )
    if (bytesRead === 0) return position
    await visit(buffer.subarray(0, bytesRead), position)
    position += bytesRead
  }
}

const digestPrivateFile = async (
  path: string,
  uid: number,
): Promise<{ bytes: number; sha256: string }> => {
  await validatePrivateFile(path, uid)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const hash = createHash("sha256")
    const bytes = await readChunks(file, (chunk) => {
      hash.update(chunk)
    })
    const after = await file.stat()
    if (
      !after.isFile() ||
      after.uid !== uid ||
      after.nlink !== 1 ||
      (after.mode & 0o077) !== 0 ||
      after.size !== bytes
    ) {
      refused()
    }
    return { bytes, sha256: hash.digest("hex") }
  } finally {
    await file.close()
  }
}

const copyPrivateFile = async (input: {
  source: string
  target: string
  uid: number
}): Promise<{ bytes: number; sha256: string }> => {
  const sourceStanding = await validateOwnedFile(input.source, input.uid)
  const source = await open(
    input.source,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  )
  let target: Awaited<ReturnType<typeof open>> | undefined
  try {
    const opened = await source.stat()
    if (
      opened.dev !== sourceStanding.dev ||
      opened.ino !== sourceStanding.ino ||
      opened.uid !== input.uid ||
      opened.nlink !== 1
    ) {
      refused()
    }
    target = await open(
      input.target,
      constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW |
        constants.O_WRONLY,
      0o600,
    )
    const hash = createHash("sha256")
    const position = await readChunks(source, async (data, filePosition) => {
      hash.update(data)
      let offset = 0
      while (offset < data.byteLength) {
        const written = await target!.write(
          data,
          offset,
          data.byteLength - offset,
          filePosition + offset,
        )
        if (written.bytesWritten <= 0) refused()
        offset += written.bytesWritten
      }
    })
    const closedSource = await source.stat()
    if (
      closedSource.dev !== opened.dev ||
      closedSource.ino !== opened.ino ||
      closedSource.size !== position
    ) {
      refused()
    }
    await target.chmod(0o600)
    await target.sync()
    return { bytes: position, sha256: hash.digest("hex") }
  } finally {
    await target?.close()
    await source.close()
  }
}

const copyPrivateDirectory = async (input: {
  source: string
  target: string
  prefix: string
  uid: number
  entries: ManifestEntry[]
}): Promise<void> => {
  await validateOwnedDirectory(input.source, input.uid)
  await mkdir(input.target, { mode: 0o700 })
  await chmod(input.target, 0o700)
  input.entries.push({ path: input.prefix, kind: "directory" })
  const children = await readdir(input.source, { withFileTypes: true })
  children.sort((left, right) => left.name.localeCompare(right.name))
  for (const child of children) {
    if (
      child.name.length === 0 ||
      child.name.length > 255 ||
      child.name === "." ||
      child.name === ".." ||
      /[\/\u0000\r\n]/.test(child.name)
    ) {
      refused()
    }
    const source = join(input.source, child.name)
    const target = join(input.target, child.name)
    const path = `${input.prefix}/${child.name}`
    if (child.isDirectory()) {
      await copyPrivateDirectory({ ...input, source, target, prefix: path })
      continue
    }
    if (!child.isFile()) refused()
    const copied = await copyPrivateFile({ source, target, uid: input.uid })
    input.entries.push({ path, kind: "file", ...copied })
  }
  await syncDirectory(input.target)
}

const validateConversationFiles = async (input: {
  document: StateDocument
  authoritativeState: string
  directory: string
  numericUid: number
}): Promise<void> => {
  const conversations = `${input.authoritativeState}/conversations`
  const validate = async (
    session: SessionRecord,
    allowMissingExitedTranscript: boolean,
  ): Promise<void> => {
    rewriteConversation(session, conversations, conversations)
    if (session.run?.kind !== "conversation") return
    const home = session.run.stateDir ?? session.run.sessionFile!
    const path = join(input.directory, "conversations", home.slice(conversations.length + 1))
    if (
      allowMissingExitedTranscript &&
      session.alive === false &&
      session.run.summary.status === "exited" &&
      await missing(path)
    ) {
      return
    }
    if (session.run.stateDir !== undefined) await validatePrivateTree(path, input.numericUid)
    else await validatePrivateFile(path, input.numericUid)
  }
  for (const station of input.document.stations) {
    for (const session of station.sessions) await validate(session, false)
  }
  for (const archived of input.document.archived) {
    await validate(archived.session, true)
  }
}

const validatePreparedGeneration = async (input: {
  directory: string
  numericUid: number
  expectedEntries: readonly ManifestEntry[]
}): Promise<void> => {
  await validatePrivateDirectory(input.directory, input.numericUid)
  const expectedPaths = new Set<string>()
  for (const entry of input.expectedEntries) {
    if (
      entry.path.startsWith("/") ||
      entry.path
        .split("/")
        .some((part) => part.length === 0 || part === "." || part === "..") ||
      expectedPaths.has(entry.path)
    ) {
      refused()
    }
    expectedPaths.add(entry.path)
    const path = join(input.directory, entry.path)
    if (entry.kind === "directory") {
      await validatePrivateDirectory(path, input.numericUid)
    } else {
      const digest = await digestPrivateFile(path, input.numericUid)
      if (digest.bytes !== entry.bytes || digest.sha256 !== entry.sha256) refused()
    }
  }
  const actualPaths = new Set<string>()
  const visit = async (directory: string, prefix: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const logical =
        prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`
      actualPaths.add(logical)
      if (entry.isDirectory())
        await visit(join(directory, entry.name), logical)
      else if (!entry.isFile()) refused()
    }
  }
  await visit(input.directory, "")
  if (
    actualPaths.size !== expectedPaths.size ||
    [...actualPaths].some((path) => !expectedPaths.has(path))
  ) {
    refused()
  }
}

const validateAuthorityMarker = async (input: {
  marker: RemoteStateMigrationMarker
  numericUid: number
}): Promise<void> => {
  const standing = await validatePrivateFile(input.marker.path, input.numericUid)
  if ((Number(standing.mode) & 0o777) !== 0o600) refused()
  const manifest = (
    await readPrivateFile(input.marker.path, input.numericUid)
  ).toString("utf8")
  if (manifest !== input.marker.text) refused()
}

const validatePublishedAuthority = async (input: {
  directory: string
  authoritativeState: string
  marker: RemoteStateMigrationMarker
  numericUid: number
  now: number
}): Promise<void> => {
  await validatePrivateDirectory(input.directory, input.numericUid)
  await validateAuthorityMarker({
    marker: input.marker,
    numericUid: input.numericUid,
  })

  const visit = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        await validatePrivateDirectory(path, input.numericUid)
        await visit(path)
      } else if (entry.isFile()) {
        await validatePrivateFile(path, input.numericUid)
      } else {
        refused()
      }
    }
  }
  await visit(input.directory)

  const documentPath = join(input.directory, STATE_DOCUMENT)
  let document: StateDocument
  try {
    document = restoreStateDocument(
      JSON.parse(
        (await readPrivateFile(documentPath, input.numericUid)).toString(
          "utf8",
        ),
      ),
      { now: input.now, buildId: TEND_BUILD_ID },
    ).document
  } catch {
    return refused()
  }
  await validateConversationFiles({
    document,
    authoritativeState: input.authoritativeState,
    directory: input.directory,
    numericUid: input.numericUid,
  })
}

export class RemoteStateMigrationFailure extends Error {
  readonly name = "RemoteStateMigrationFailure"

  constructor(
    readonly authority: "legacy" | "persistent" | "conflict",
    readonly cause: unknown,
  ) {
    super(
      cause instanceof Error
        ? cause.message
        : "The remote state migration was refused.",
    )
  }
}

const validateReceipt = async (input: {
  path: string
  text: string
  uid: number
}): Promise<"missing" | "exact"> => {
  if (await missing(input.path)) return "missing"
  const standing = await validatePrivateFile(input.path, input.uid)
  const contents = (await readPrivateFile(input.path, input.uid)).toString(
    "utf8",
  )
  if ((Number(standing.mode) & 0o777) !== 0o600) {
    refused()
  }
  if (contents !== input.text) refused()
  return "exact"
}

const sameIdentity = (
  left: Awaited<ReturnType<typeof lstat>>,
  right: Awaited<ReturnType<typeof lstat>>,
): boolean => left.dev === right.dev && left.ino === right.ino

const unlinkIfIdentityMatches = async (
  path: string,
  identity: Awaited<ReturnType<typeof lstat>>,
): Promise<void> => {
  const standing = await lstat(path)
  if (!sameIdentity(standing, identity)) refused()
  await unlink(path)
}

const removeOwnedDirectoryIfIdentityMatches = async (input: {
  path: string
  identity: Awaited<ReturnType<typeof lstat>>
  uid: number
}): Promise<void> => {
  const standing = await lstat(input.path)
  if (
    !sameIdentity(standing, input.identity) ||
    !standing.isDirectory() ||
    standing.isSymbolicLink() ||
    standing.uid !== input.uid
  ) {
    refused()
  }
  await rm(input.path, { recursive: true })
}

/**
 * Persistent state and its receipt are authoritative before this runs. The
 * legacy root remains the runtime directory for its socket and retired
 * provisioning fence, so retire only the exact state entries that were
 * migrated rather than deleting the root.
 */
const retireLegacyState = async (input: {
  legacyStateDirectory: string
  numericUid: number
  beforeEntryRetirement?: (
    entry: (typeof LEGACY_STATE_ENTRIES)[number],
  ) => void | Promise<void>
}): Promise<void> => {
  if (await missing(input.legacyStateDirectory)) return
  const rootIdentity = await validatePrivateDirectory(
    input.legacyStateDirectory,
    input.numericUid,
  )
  for (const entry of LEGACY_STATE_ENTRIES) {
    const rootBefore = await validatePrivateDirectory(
      input.legacyStateDirectory,
      input.numericUid,
    )
    if (!sameIdentity(rootBefore, rootIdentity)) refused()
    const path = join(input.legacyStateDirectory, entry.path)
    if (await missing(path)) continue
    const standing = await lstat(path)
    if (
      standing.isSymbolicLink() ||
      standing.uid !== input.numericUid ||
      (entry.kind === "directory"
        ? !standing.isDirectory()
        : !standing.isFile() || standing.nlink !== 1)
    ) {
      refused()
    }
    await input.beforeEntryRetirement?.(entry)
    if (entry.kind === "directory") {
      await removeOwnedDirectoryIfIdentityMatches({
        path,
        identity: standing,
        uid: input.numericUid,
      })
    } else {
      await unlinkIfIdentityMatches(path, standing)
    }
    const rootAfter = await validatePrivateDirectory(
      input.legacyStateDirectory,
      input.numericUid,
    )
    if (!sameIdentity(rootAfter, rootIdentity)) refused()
  }
  await syncDirectory(input.legacyStateDirectory)
}

const cleanupOwnedGeneration = async (input: {
  path: string
  identity: Awaited<ReturnType<typeof lstat>>
  parent: string
  parentIdentity: Awaited<ReturnType<typeof lstat>>
  uid: number
}): Promise<void> => {
  const parentBefore = await validatePrivateDirectory(input.parent, input.uid)
  if (!sameIdentity(parentBefore, input.parentIdentity)) refused()
  const standing = await validatePrivateDirectory(input.path, input.uid)
  if (!sameIdentity(standing, input.identity)) refused()
  await rm(input.path, { recursive: true })
  const parentAfter = await validatePrivateDirectory(input.parent, input.uid)
  if (!sameIdentity(parentAfter, input.parentIdentity)) refused()
  await syncDirectory(input.parent)
}

const reconcileStaleStateGenerations = async (input: {
  persistentStateDirectory: string
  persistentRoot: string
  persistentRootIdentity: Awaited<ReturnType<typeof lstat>>
  numericUid: number
}): Promise<void> => {
  const prefix = `${basename(input.persistentStateDirectory)}.incoming-`
  const entries = (await readdir(input.persistentRoot, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.name.startsWith(prefix) &&
        isRemoteStateMigrationToken(entry.name.slice(prefix.length)),
    )
    .sort((left, right) => left.name.localeCompare(right.name))
  if (entries.length > 32) refused()
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) refused()
    const path = join(input.persistentRoot, entry.name)
    const identity = await validatePrivateDirectory(path, input.numericUid)
    await cleanupOwnedGeneration({
      path,
      identity,
      parent: input.persistentRoot,
      parentIdentity: input.persistentRootIdentity,
      uid: input.numericUid,
    })
  }
}

const inspectExactReceipt = async (input: {
  path: string
  text: string
  uid: number
  allowedLinks: readonly number[]
}): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const standing = await lstat(input.path)
  const expectedBytes = Buffer.from(input.text)
  if (
    !standing.isFile() ||
    standing.isSymbolicLink() ||
    standing.uid !== input.uid ||
    (standing.mode & 0o777) !== 0o600 ||
    !input.allowedLinks.includes(standing.nlink) ||
    standing.size !== expectedBytes.byteLength
  ) {
    refused()
  }
  const file = await open(
    input.path,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  )
  try {
    const opened = await file.stat()
    if (
      !sameIdentity(standing, opened) ||
      !opened.isFile() ||
      opened.uid !== input.uid ||
      (opened.mode & 0o777) !== 0o600 ||
      !input.allowedLinks.includes(opened.nlink) ||
      opened.size !== expectedBytes.byteLength
    ) {
      refused()
    }
    const bytes = await file.readFile()
    const after = await file.stat()
    if (
      !sameIdentity(opened, after) ||
      after.nlink !== opened.nlink ||
      !bytes.equals(expectedBytes)
    ) {
      refused()
    }
    return standing
  } finally {
    await file.close()
  }
}

const inspectDisposableReceiptTemporary = async (input: {
  path: string
  expectedText: string
  uid: number
}): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const standing = await lstat(input.path)
  if (
    !standing.isFile() ||
    standing.isSymbolicLink() ||
    standing.uid !== input.uid ||
    (standing.mode & 0o777) !== 0o600 ||
    standing.nlink !== 1 ||
    standing.size > Buffer.byteLength(input.expectedText)
  ) {
    refused()
  }
  const file = await open(
    input.path,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  )
  try {
    const opened = await file.stat()
    if (
      !sameIdentity(standing, opened) ||
      !opened.isFile() ||
      opened.uid !== input.uid ||
      (opened.mode & 0o777) !== 0o600 ||
      opened.nlink !== 1 ||
      opened.size !== standing.size
    ) {
      refused()
    }
    return standing
  } finally {
    await file.close()
  }
}

const receiptCandidates = async (receiptPath: string): Promise<string[]> => {
  const prefix = `${basename(receiptPath)}.incoming-`
  const candidates = (await readdir(dirname(receiptPath), { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.name.startsWith(prefix) &&
        isRemoteStateMigrationToken(entry.name.slice(prefix.length)),
    )
    .map((entry) => join(dirname(receiptPath), entry.name))
    .sort()
  if (candidates.length > 32) refused()
  return candidates
}

const reconcileReceiptPublication = async (input: {
  path: string
  text: string
  uid: number
}): Promise<"missing" | "exact"> => {
  const parent = dirname(input.path)
  const candidates = await receiptCandidates(input.path)
  if (await missing(input.path)) {
    for (const candidate of candidates) {
      const standing = await inspectDisposableReceiptTemporary({
        path: candidate,
        expectedText: input.text,
        uid: input.uid,
      })
      await unlinkIfIdentityMatches(candidate, standing)
    }
    if (candidates.length > 0) await syncDirectory(parent)
    return "missing"
  }

  const standing = await inspectExactReceipt({
    ...input,
    allowedLinks: [1, 2],
  })
  if (standing.nlink === 1) {
    for (const candidate of candidates) {
      const candidateStanding = await inspectDisposableReceiptTemporary({
        path: candidate,
        expectedText: input.text,
        uid: input.uid,
      })
      await unlinkIfIdentityMatches(candidate, candidateStanding)
    }
    if (candidates.length > 0) await syncDirectory(parent)
  }
  if (standing.nlink === 2) {
    const matching: Array<{
      path: string
      identity: Awaited<ReturnType<typeof lstat>>
    }> = []
    const disposable: Array<{
      path: string
      identity: Awaited<ReturnType<typeof lstat>>
    }> = []
    for (const candidate of candidates) {
      const candidateStanding = await lstat(candidate)
      if (sameIdentity(standing, candidateStanding)) {
        await inspectExactReceipt({
          ...input,
          path: candidate,
          allowedLinks: [2],
        })
        matching.push({ path: candidate, identity: candidateStanding })
      } else {
        disposable.push({
          path: candidate,
          identity: await inspectDisposableReceiptTemporary({
            path: candidate,
            expectedText: input.text,
            uid: input.uid,
          }),
        })
      }
    }
    if (matching.length !== 1) refused()
    await unlinkIfIdentityMatches(matching[0]!.path, matching[0]!.identity)
    for (const candidate of disposable) {
      await unlinkIfIdentityMatches(candidate.path, candidate.identity)
    }
    await syncDirectory(parent)
  }

  await validateReceipt(input)
  return "exact"
}

const publishReceiptNoClobber = async (input: {
  path: string
  text: string
  uid: number
  token: string
  beforePublication?: () => void | Promise<void>
  afterLink?: () => void | Promise<void>
}): Promise<void> => {
  if ((await reconcileReceiptPublication(input)) === "exact") return

  const incoming = `${input.path}.incoming-${input.token}`
  const file = await open(
    incoming,
    constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW |
      constants.O_WRONLY,
    0o600,
  )
  let identity: Awaited<ReturnType<typeof lstat>>
  try {
    await file.writeFile(input.text)
    await file.chmod(0o600)
    await file.sync()
    identity = await lstat(incoming)
    const opened = await file.stat()
    if (
      !sameIdentity(identity, opened) ||
      !opened.isFile() ||
      opened.uid !== input.uid ||
      opened.nlink !== 1 ||
      (opened.mode & 0o777) !== 0o600 ||
      opened.size !== Buffer.byteLength(input.text)
    ) {
      refused()
    }
  } finally {
    await file.close()
  }

  await input.beforePublication?.()
  try {
    await link(incoming, input.path)
  } catch (error) {
    if (codeOf(error) !== "EEXIST") throw error
    await unlinkIfIdentityMatches(incoming, identity!)
    await syncDirectory(dirname(input.path))
    await reconcileReceiptPublication(input)
    return
  }

  await syncDirectory(dirname(input.path))
  await input.afterLink?.()
  await unlinkIfIdentityMatches(incoming, identity!)
  await syncDirectory(dirname(input.path))
  await validateReceipt(input)
}

export type MigrateRemoteStateV1Input = Readonly<{
  readonly remoteUid: string
  readonly legacyStateDirectory: string
  readonly persistentStateDirectory: string
  readonly migrationReceipt: Readonly<{
    path: string
    text: string
    validation?: readonly string[]
  }>
  readonly stageToken: string
  /** The instant the migration runs at: legacy session clocks are stamped
   *  with it and the published document is restored against it. */
  readonly now: number
  /** Bounded `/tmp/tend-*` smoke/test layout; production omits it. */
  readonly boundedLegacyRootOverride?: string
  /** Test seam at the exact authority boundary. */
  readonly beforeStatePublication?: () => void | Promise<void>
  readonly afterStatePublication?: () => void | Promise<void>
  readonly beforeReceiptPublication?: () => void | Promise<void>
  readonly afterReceiptLink?: () => void | Promise<void>
  /** Test seam after one legacy entry's identity capture. */
  readonly beforeLegacyStateEntryRetirement?: (
    entry: (typeof LEGACY_STATE_ENTRIES)[number],
  ) => void | Promise<void>
}>

const migrateRemoteStateV1Transaction = async (
  input: MigrateRemoteStateV1Input,
): Promise<{ readonly kind: "published" | "adopted" }> => {
  const numericUid = Number(input.remoteUid)
  const persistentRoot = dirname(input.persistentStateDirectory)
  let expectedReceipt: RemoteStateMigrationReceipt
  let expectedMarker: RemoteStateMigrationMarker
  try {
    expectedReceipt = remoteStateMigrationReceiptV1({
      remoteUid: input.remoteUid,
      persistentStateDirectory: input.persistentStateDirectory,
    })
    expectedMarker = remoteStateMigrationMarkerV1({
      remoteUid: input.remoteUid,
      legacyStateDirectory: input.legacyStateDirectory,
      persistentStateDirectory: input.persistentStateDirectory,
      ...(input.boundedLegacyRootOverride === undefined
        ? {}
        : {
            boundedLegacyRootOverride: input.boundedLegacyRootOverride,
          }),
    })
  } catch {
    return refused()
  }
  if (
    !isRemoteStateMigrationUid(input.remoteUid) ||
    !Number.isSafeInteger(numericUid) ||
    process.getuid?.() !== numericUid ||
    !isValidLegacyRemoteStateDirectory(input) ||
    !isRemoteStateMigrationToken(input.stageToken) ||
    input.migrationReceipt.path !== expectedReceipt.path ||
    input.migrationReceipt.text !== expectedReceipt.text
  ) {
    refused()
  }

  const persistentRootIdentity = await validatePrivateDirectory(
    persistentRoot,
    numericUid,
  )
  if (!(await missing(input.persistentStateDirectory))) {
    try {
      await validatePublishedAuthority({
        directory: input.persistentStateDirectory,
        authoritativeState: input.persistentStateDirectory,
        marker: expectedMarker,
        numericUid,
        now: input.now,
      })
    } catch (error) {
      const authority = await validateAuthorityMarker({
        marker: expectedMarker,
        numericUid,
      }).then(
        () => "persistent" as const,
        () => "conflict" as const,
      )
      throw new RemoteStateMigrationFailure(authority, error)
    }
    await reconcileStaleStateGenerations({
      persistentStateDirectory: input.persistentStateDirectory,
      persistentRoot,
      persistentRootIdentity,
      numericUid,
    })
    try {
      const receiptState = await reconcileReceiptPublication({
        path: input.migrationReceipt.path,
        text: input.migrationReceipt.text,
        uid: numericUid,
      })
      if (receiptState === "missing") {
        await publishReceiptNoClobber({
          path: input.migrationReceipt.path,
          text: input.migrationReceipt.text,
          uid: numericUid,
          token: input.stageToken,
          beforePublication: input.beforeReceiptPublication,
          afterLink: input.afterReceiptLink,
        })
      }
      await validateReceipt({
        path: input.migrationReceipt.path,
        text: input.migrationReceipt.text,
        uid: numericUid,
      })
      await retireLegacyState({
        legacyStateDirectory: input.legacyStateDirectory,
        numericUid,
        beforeEntryRetirement: input.beforeLegacyStateEntryRetirement,
      })
      return { kind: "adopted" }
    } catch (error) {
      throw new RemoteStateMigrationFailure("persistent", error)
    }
  }
  let receiptState: "missing" | "exact"
  try {
    receiptState = await validateReceipt({
      path: input.migrationReceipt.path,
      text: input.migrationReceipt.text,
      uid: numericUid,
    })
  } catch (error) {
    throw new RemoteStateMigrationFailure("conflict", error)
  }
  if (receiptState !== "missing") {
    throw new RemoteStateMigrationFailure("conflict", refusalError())
  }
  await validatePrivateDirectory(input.legacyStateDirectory, numericUid)
  await reconcileStaleStateGenerations({
    persistentStateDirectory: input.persistentStateDirectory,
    persistentRoot,
    persistentRootIdentity,
    numericUid,
  })

  const stage = `${input.persistentStateDirectory}.incoming-${input.stageToken}`
  if (!(await missing(stage))) refused()
  let stageOwned = false
  let stageIdentity: Awaited<ReturnType<typeof lstat>> | undefined
  try {
    await mkdir(stage, { mode: 0o700 })
    await chmod(stage, 0o700)
    stageIdentity = await validatePrivateDirectory(stage, numericUid)
    stageOwned = true
    const entries: ManifestEntry[] = []
    for (const directory of DURABLE_DIRECTORIES) {
      const source = join(input.legacyStateDirectory, directory)
      if (await missing(source)) continue
      await copyPrivateDirectory({
        source,
        target: join(stage, directory),
        prefix: directory,
        uid: numericUid,
        entries,
      })
    }
    const legacyDocumentPath = join(
      input.legacyStateDirectory,
      STATE_DOCUMENT,
    )
    let legacyDocument: unknown = emptyStateDocument()
    if (!(await missing(legacyDocumentPath))) {
      try {
        legacyDocument = JSON.parse(
          (
            await readOwnedFile(legacyDocumentPath, numericUid, false)
          ).toString("utf8"),
        )
      } catch {
        refused()
      }
    }
    const rewrittenDocument = rewriteRemoteStateDocumentV1({
      remoteUid: input.remoteUid,
      legacyStateDirectory: input.legacyStateDirectory,
      persistentStateDirectory: input.persistentStateDirectory,
      ...(input.boundedLegacyRootOverride === undefined
        ? {}
        : {
            boundedLegacyRootOverride: input.boundedLegacyRootOverride,
          }),
      document: legacyDocument,
      now: input.now,
    })
    const targetDocumentPath = join(stage, STATE_DOCUMENT)
    await writeOwnerFile(
      targetDocumentPath,
      encodeStateDocumentFile(rewrittenDocument, TEND_BUILD_ID),
      0o600,
    )
    entries.push({
      path: STATE_DOCUMENT,
      kind: "file",
      ...(await digestPrivateFile(targetDocumentPath, numericUid)),
    })
    for (const filename of DURABLE_FILES) {
      const source = join(input.legacyStateDirectory, filename)
      if (await missing(source)) continue
      const target = join(stage, filename)
      entries.push({
        path: filename,
        kind: "file",
        ...(await copyPrivateFile({ source, target, uid: numericUid })),
      })
    }
    entries.sort((left, right) => left.path.localeCompare(right.path))
    await validatePreparedGeneration({
      directory: stage,
      numericUid,
      expectedEntries: entries,
    })
    await writeOwnerFile(
      join(stage, REMOTE_STATE_MIGRATION_MANIFEST),
      expectedMarker.text,
      0o600,
    )
    await syncDirectory(stage)
    await validatePublishedAuthority({
      directory: stage,
      authoritativeState: input.persistentStateDirectory,
      marker: {
        ...expectedMarker,
        path: join(stage, REMOTE_STATE_MIGRATION_MANIFEST),
      },
      numericUid,
      now: input.now,
    }).catch(() => refused())
    await input.beforeStatePublication?.()
    if (!(await missing(input.persistentStateDirectory))) refused()
    await rename(stage, input.persistentStateDirectory)
    stageOwned = false
    await syncDirectory(persistentRoot)
    await input.afterStatePublication?.()
    const standingReceipt = await reconcileReceiptPublication({
      path: input.migrationReceipt.path,
      text: input.migrationReceipt.text,
      uid: numericUid,
    })
    if (standingReceipt === "missing") {
      await publishReceiptNoClobber({
        path: input.migrationReceipt.path,
        text: input.migrationReceipt.text,
        uid: numericUid,
        token: input.stageToken,
        beforePublication: input.beforeReceiptPublication,
        afterLink: input.afterReceiptLink,
      })
    }
    await validateReceipt({
      path: input.migrationReceipt.path,
      text: input.migrationReceipt.text,
      uid: numericUid,
    })
    await retireLegacyState({
      legacyStateDirectory: input.legacyStateDirectory,
      numericUid,
      beforeEntryRetirement: input.beforeLegacyStateEntryRetirement,
    })
    return { kind: "published" }
  } catch (error) {
    if (stageOwned && stageIdentity !== undefined) {
      try {
        await cleanupOwnedGeneration({
          path: stage,
          identity: stageIdentity,
          parent: persistentRoot,
          parentIdentity: persistentRootIdentity,
          uid: numericUid,
        })
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          error instanceof Error
            ? error.message
            : "The remote state migration and cleanup failed.",
        )
      }
    }
    throw error
  }
}

const observeRemoteStateAuthority = async (
  input: MigrateRemoteStateV1Input,
): Promise<"legacy" | "persistent" | "conflict"> => {
  try {
    const numericUid = Number(input.remoteUid)
    if (
      !Number.isSafeInteger(numericUid) ||
      process.getuid?.() !== numericUid
    ) {
      return "conflict"
    }
    const expectedMarker = remoteStateMigrationMarkerV1({
      remoteUid: input.remoteUid,
      legacyStateDirectory: input.legacyStateDirectory,
      persistentStateDirectory: input.persistentStateDirectory,
      ...(input.boundedLegacyRootOverride === undefined
        ? {}
        : {
            boundedLegacyRootOverride: input.boundedLegacyRootOverride,
          }),
    })
    const expectedReceipt = remoteStateMigrationReceiptV1({
      remoteUid: input.remoteUid,
      persistentStateDirectory: input.persistentStateDirectory,
    })
    const persistentRoot = dirname(input.persistentStateDirectory)
    await validatePrivateDirectory(persistentRoot, numericUid)
    if (!(await missing(input.persistentStateDirectory))) {
      await validateOwnedDirectory(input.persistentStateDirectory, numericUid)
      await validateAuthorityMarker({
        marker: expectedMarker,
        numericUid,
      })
      return "persistent"
    }
    if (!(await missing(expectedReceipt.path))) return "conflict"
    await validatePrivateDirectory(input.legacyStateDirectory, numericUid)
    return "legacy"
  } catch {
    return "conflict"
  }
}

/**
 * Run only from a command admitted beneath the exclusive persistent
 * `provision.lock`. Isolated tests provide a fresh private root instead.
 */
export const migrateRemoteStateV1 = async (
  input: MigrateRemoteStateV1Input,
): Promise<{ readonly kind: "published" | "adopted" }> => {
  try {
    return await migrateRemoteStateV1Transaction(input)
  } catch (error) {
    const authority = await observeRemoteStateAuthority(input)
    const cause =
      error instanceof RemoteStateMigrationFailure ? error.cause : error
    throw new RemoteStateMigrationFailure(authority, cause)
  }
}
