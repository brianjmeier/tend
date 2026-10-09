import { createSerialWorker } from "../runtime/serial-worker"
import { createPeriodicSweep } from "../runtime/liveness"
import type { DaemonScope } from "../runtime/daemon-runtime"

import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises"
import { extname, join } from "node:path"

import type { Timers } from "../runtime/timers"
import type { MachineFileUploadInput, UploadedFile } from "../../../../packages/tend/src/index"
import { report as defaultReport } from "../runtime/report"
import { speakably } from "../../../../packages/protocol/src/errors"

export const MAX_MACHINE_FILE_BYTES = 10 * 1024 * 1024
export const MACHINE_FILE_TEMPORARY_LEASE_MS = 24 * 60 * 60 * 1000
export const MAX_MACHINE_FILE_STORE_BYTES = 2 * 1024 * 1024 * 1024
export const MIN_MACHINE_FREE_BYTES = 1024 * 1024 * 1024
export const MACHINE_FILE_SWEEP_MS = 60 * 60 * 1000

const METADATA_SUFFIX = ".meta.json"

const FILE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[a-z0-9]{1,10})?$/
const hasLineControl = (value: string): boolean => /[\0\r\n]/.test(value)

const validateMetadata = (file: {
  name: string
  mimeType: string
  sizeBytes: number
}): void => {
  if (
    file.name.trim() === "" ||
    file.name.length > 255 ||
    hasLineControl(file.name)
  ) {
    speakably("An uploaded file needs a file name of at most 255 characters.")
  }
  if (
    file.mimeType.trim() === "" ||
    file.mimeType.length > 255 ||
    hasLineControl(file.mimeType)
  ) {
    speakably("An uploaded file needs a MIME type of at most 255 characters.")
  }
  if (
    !Number.isSafeInteger(file.sizeBytes) ||
    file.sizeBytes <= 0 ||
    file.sizeBytes > MAX_MACHINE_FILE_BYTES
  ) {
    speakably("An uploaded file must be between 1 byte and 10 MiB.")
  }
}

const MAX_NOTE_LENGTH = 1000

const validateNote = (note: string | null): void => {
  if (note !== null && (note.length > MAX_NOTE_LENGTH || hasLineControl(note))) {
    speakably(`An uploaded file's note is one line of at most ${String(MAX_NOTE_LENGTH)} characters.`)
  }
}

const joinFileOperations = async <T>(operations: readonly Promise<T>[]): Promise<T[]> => {
  let failed = false
  let failure: unknown
  const settled = await Promise.allSettled(operations.map(operation => operation.catch(error => {
    if (!failed) { failed = true; failure = error }
    throw error
  })))
  const values: T[] = []
  for (const result of settled) {
    if (result.status === "rejected") throw failure
    values.push(result.value)
  }
  return values
}

export const freeBytesOn = (directory: string) => async (): Promise<number> => {
  const facts = await statfs(directory)
  return facts.bavail * facts.bsize
}

export type ClaimedFile = { readonly file: UploadedFile; readonly path: string; readonly note: string | null }

export type MachineFileStore = {
  readonly machineId: string
  upload(input: MachineFileUploadInput): Promise<UploadedFile>
  resolve(file: UploadedFile): Promise<string>
  discard(file: UploadedFile): Promise<void>
  claim(sessionId: string, file: UploadedFile): Promise<ClaimedFile>
  claimedBy(sessionId: string): Promise<ClaimedFile[]>
  releaseSession(sessionId: string): Promise<void>
  collect(): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>
}

export const createMachineFileStore = (options: {
  scope: DaemonScope
  machineId: string
  directory: string
  now: () => number
  randomId: () => string
  temporaryLeaseMs?: number
  maximumStoredBytes?: number
  minimumFreeBytes?: number
  availableBytes: () => Promise<number>
  sweepMs?: number
  timers: Timers
  sessionIds?: () => ReadonlySet<string>
}): MachineFileStore => {
  const now = options.now
  const temporaryLeaseMs =
    options.temporaryLeaseMs ?? MACHINE_FILE_TEMPORARY_LEASE_MS
  const maximumStoredBytes =
    options.maximumStoredBytes ?? MAX_MACHINE_FILE_STORE_BYTES
  const minimumFreeBytes = options.minimumFreeBytes ?? MIN_MACHINE_FREE_BYTES
  const sweepMs = options.sweepMs ?? MACHINE_FILE_SWEEP_MS
  const timers = options.timers
  const availableBytes = options.availableBytes
  const pathOf = (id: string): string => {
    if (!FILE_ID.test(id)) speakably("The uploaded file id is invalid.")
    return join(options.directory, id)
  }
  const metadataPathOf = (id: string): string =>
    `${pathOf(id)}${METADATA_SUFFIX}`

  type StoredFile = {
    version: 1
    file: UploadedFile
    note: string | null
    leaseExpiresAt: number
    sessionIds: string[]
  }

  const writeMetadata = async (stored: StoredFile): Promise<void> => {
    const path = metadataPathOf(stored.file.id)
    const part = `${path}.${options.randomId()}.part`
    try {
      await writeFile(part, JSON.stringify(stored), { mode: 0o600, flag: "wx" })
      await rename(part, path)
    } finally {
      await rm(part, { force: true }).catch(() => {})
    }
  }

  const readMetadata = async (id: string): Promise<StoredFile | undefined> => {
    const value = await readFile(metadataPathOf(id), "utf8")
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => undefined)
    if (
      typeof value !== "object" ||
      value === null ||
      (value as { version?: unknown }).version !== 1
    ) {
      return undefined
    }
    const stored = value as Partial<StoredFile>
    if (
      stored.file?.type !== "file" ||
      stored.file.id !== id ||
      typeof stored.file.machine !== "string" ||
      typeof stored.file.name !== "string" ||
      typeof stored.file.mimeType !== "string" ||
      typeof stored.file.sizeBytes !== "number" ||
      typeof stored.leaseExpiresAt !== "number" ||
      !Array.isArray(stored.sessionIds) ||
      stored.sessionIds.some((sessionId) => typeof sessionId !== "string") ||
      (stored.note !== undefined && stored.note !== null && typeof stored.note !== "string")
    ) {
      return undefined
    }
    return { ...stored, note: stored.note ?? null } as StoredFile
  }

  const requireThisMachine = (machine: string): void => {
    if (machine !== options.machineId) {
      speakably(`The uploaded file belongs to another machine (${machine}).`)
    }
  }

  const sameFile = (left: UploadedFile, right: UploadedFile): boolean =>
    left.type === right.type &&
    left.machine === right.machine &&
    left.id === right.id &&
    left.name === right.name &&
    left.mimeType === right.mimeType &&
    left.sizeBytes === right.sizeBytes

  const requireStoredFile = async (
    file: UploadedFile,
  ): Promise<{ path: string; stored: StoredFile }> => {
    requireThisMachine(file.machine)
    validateMetadata(file)
    const path = pathOf(file.id)
    const stored = await readMetadata(file.id)
    const facts = await stat(path).catch(() => undefined)
    if (stored === undefined) {
      throw new Error(`The uploaded file "${file.name}" is no longer available.`)
    }
    if (
      !sameFile(stored.file, file) ||
      !facts?.isFile() ||
      facts.size !== file.sizeBytes
    ) {
      speakably(`The uploaded file "${file.name}" is no longer available.`)
    }
    return { path, stored }
  }

  const collectExpired = async (): Promise<void> => {
    await mkdir(options.directory, { recursive: true, mode: 0o700 })
    const entries = await readdir(options.directory, { withFileTypes: true })
    const metadataIds = new Set(
      entries
        .filter(
          (entry) => entry.isFile() && entry.name.endsWith(METADATA_SUFFIX),
        )
        .map((entry) => entry.name.slice(0, -METADATA_SUFFIX.length)),
    )
    const validSessionIds = options.sessionIds?.()
    await joinFileOperations(
      entries
        .filter(
          (entry) => entry.isFile() && entry.name.endsWith(METADATA_SUFFIX),
        )
        .map(async (entry) => {
          const id = entry.name.slice(0, -METADATA_SUFFIX.length)
          if (!FILE_ID.test(id)) return
          const stored = await readMetadata(id)
          if (stored === undefined) {
            const metadataPath = metadataPathOf(id)
            const facts = await stat(metadataPath).catch(() => undefined)
            if (
              facts !== undefined &&
              now() - facts.mtimeMs > temporaryLeaseMs
            ) {
              await rm(pathOf(id), { force: true })
              await rm(metadataPath, { force: true })
            }
            return
          }
          const sessionIds =
            validSessionIds === undefined
              ? stored.sessionIds
              : stored.sessionIds.filter((id) => validSessionIds.has(id))
          if (sessionIds.length === 0 && stored.leaseExpiresAt <= now()) {
            await rm(pathOf(id), { force: true })
            await rm(metadataPathOf(id), { force: true })
            return
          }
          if (sessionIds.length !== stored.sessionIds.length) {
            await writeMetadata({ ...stored, sessionIds })
          }
        }),
    )
    await joinFileOperations(
      entries
        .filter(
          (entry) =>
            entry.isFile() &&
            (entry.name.endsWith(".part") ||
              (FILE_ID.test(entry.name) && !metadataIds.has(entry.name))),
        )
        .map(async (entry) => {
          const path = join(options.directory, entry.name)
          const facts = await stat(path).catch(() => undefined)
          if (
            facts !== undefined &&
            now() - facts.mtimeMs > temporaryLeaseMs
          ) {
            await rm(path, { force: true })
          }
        }),
    )
  }

  const storedBytes = async (): Promise<number> => {
    const entries = await readdir(options.directory, { withFileTypes: true })
    const sizes = await joinFileOperations(
      entries
        .filter((entry) => entry.isFile() && FILE_ID.test(entry.name))
        .map((entry) =>
          stat(join(options.directory, entry.name)).then((facts) => facts.size),
        ),
    )
    return sizes.reduce((total, size) => total + size, 0)
  }

  let started = false
  let stopped = false
  const mutations = createSerialWorker({
    parent: options.scope,
    closedMessage: "The machine file store is closed.",
    closeAdmission: () => {
      stopped = true
      sweeper.stop()
    },
  })
  const scope = mutations.scope
  const mutate = <Value>(operation: () => Promise<Value>): Promise<Value> => mutations.serialize(operation)

  const sweeper = createPeriodicSweep({
    timers,
    everyMs: sweepMs,
    again: () => true,
    sweep: () => mutate(collectExpired),
    report: (error) => { defaultReport("[tend] the machine attachment sweep failed:", error) },
  })
  const armSweep = (): void => { if (started) sweeper.arm() }

  return {
    machineId: options.machineId,
    upload: (input) => mutate(async () => {
      requireThisMachine(input.machine)
      validateMetadata(input)
      validateNote(input.note)
      await collectExpired()
      if ((await storedBytes()) + input.sizeBytes > maximumStoredBytes) {
        speakably(
          "This machine's attachment storage allowance is full. Remove attachments or sessions before uploading another file.",
        )
      }
      if ((await availableBytes()) - input.sizeBytes < minimumFreeBytes) {
        speakably(
          "This machine is too low on free storage to accept another attachment.",
        )
      }
      if (input.data.length !== Math.ceil(input.sizeBytes / 3) * 4) {
        speakably("The uploaded file bytes do not match its declared size.")
      }
      const bytes = Buffer.from(input.data, "base64")
      if (
        bytes.byteLength !== input.sizeBytes ||
        bytes.toString("base64") !== input.data
      ) {
        speakably("The uploaded file bytes do not match its declared size.")
      }
      const extension = extname(input.name).toLowerCase()
      const safeExtension = /^\.[a-z0-9]{1,10}$/.test(extension)
        ? extension
        : ".bin"
      const id = `${options.randomId()}${safeExtension}`
      const path = pathOf(id)
      const part = `${path}.${options.randomId()}.part`
      await mkdir(options.directory, { recursive: true, mode: 0o700 })
      try {
        await writeFile(part, bytes, { mode: 0o600, flag: "wx" })
        await rename(part, path)
        await writeMetadata({
          version: 1,
          file: {
            type: "file",
            machine: options.machineId,
            id,
            name: input.name,
            mimeType: input.mimeType,
            sizeBytes: input.sizeBytes,
          },
          note: input.note,
          leaseExpiresAt: now() + temporaryLeaseMs,
          sessionIds: [],
        }).catch(async (error: unknown) => {
          await rm(path, { force: true })
          throw error
        })
      } finally {
        await rm(part, { force: true }).catch(() => {})
      }
      return {
        type: "file",
        machine: options.machineId,
        id,
        name: input.name,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
      }
    }),
    resolve: async (file) => (await requireStoredFile(file)).path,
    discard: (file) => mutate(async () => {
      const { stored } = await requireStoredFile(file)
      if (stored.sessionIds.length > 0) {
        await writeMetadata({ ...stored, leaseExpiresAt: now() })
        return
      }
      await rm(pathOf(file.id), { force: true })
      await rm(metadataPathOf(file.id), { force: true })
    }),
    claim: (sessionId, file) => mutate(async () => {
      if (sessionId.trim() === "" || hasLineControl(sessionId)) {
        speakably("A file claim needs a session id.")
      }
      const { path, stored } = await requireStoredFile(file)
      if (!stored.sessionIds.includes(sessionId)) {
        await writeMetadata({
          ...stored,
          leaseExpiresAt: now(),
          sessionIds: [...stored.sessionIds, sessionId],
        })
      }
      return { file: stored.file, path, note: stored.note }
    }),
    claimedBy: (sessionId) => mutate(async () => {
      await mkdir(options.directory, { recursive: true, mode: 0o700 })
      const entries = await readdir(options.directory, { withFileTypes: true })
      const found = await joinFileOperations(
        entries
          .filter((entry) => entry.isFile() && entry.name.endsWith(METADATA_SUFFIX))
          .map(async (entry): Promise<(ClaimedFile & { readonly at: number }) | undefined> => {
            const id = entry.name.slice(0, -METADATA_SUFFIX.length)
            if (!FILE_ID.test(id)) return undefined
            const stored = await readMetadata(id)
            if (stored === undefined || !stored.sessionIds.includes(sessionId)) return undefined
            const path = pathOf(id)
            const facts = await stat(path).catch(() => undefined)
            if (!facts?.isFile() || facts.size !== stored.file.sizeBytes) return undefined
            return { file: stored.file, path, note: stored.note, at: facts.mtimeMs }
          }),
      )
      return found
        .filter((entry): entry is ClaimedFile & { readonly at: number } => entry !== undefined)
        .sort((left, right) => left.at - right.at || left.file.id.localeCompare(right.file.id))
        .map(({ file, path, note }) => ({ file, path, note }))
    }),
    releaseSession: (sessionId) => mutate(async () => {
      await mkdir(options.directory, { recursive: true, mode: 0o700 })
      const entries = await readdir(options.directory, { withFileTypes: true })
      await joinFileOperations(
        entries
          .filter(
            (entry) => entry.isFile() && entry.name.endsWith(METADATA_SUFFIX),
          )
          .map(async (entry) => {
            const id = entry.name.slice(0, -METADATA_SUFFIX.length)
            if (!FILE_ID.test(id)) return
            const stored = await readMetadata(id)
            if (stored === undefined || !stored.sessionIds.includes(sessionId)) {
              return
            }
            const sessionIds = stored.sessionIds.filter(
              (candidate) => candidate !== sessionId,
            )
            if (sessionIds.length === 0) {
              await rm(pathOf(id), { force: true })
              await rm(metadataPathOf(id), { force: true })
              return
            }
            await writeMetadata({ ...stored, sessionIds })
          }),
      )
    }),
    collect: () => mutate(collectExpired),
    start: async () => {
      if (started || stopped) return
      await mutate(collectExpired)
      if (stopped) return
      started = true
      armSweep()
    },
    stop: () => scope.close(),
  }
}
