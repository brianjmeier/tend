import { constants } from "node:fs"
import { access, copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, isAbsolute, join } from "node:path"

import { speakably } from "../../../../packages/protocol/src/errors"
import {
  GIVE_CHUNK_BYTES,
  GIVE_LABEL_MAX,
  GIVE_MAX_BYTES,
  GIVEN_WAIT_MAX_MS,
  type GiveReceipt,
  type GivenFile,
  type GivenListing,
} from "../../../../packages/protocol/src/given-files"
import type { Timers } from "../runtime/timers"
import { encodeBase64 } from "../../../../packages/protocol/src/frames"

type Facts = { readonly kind: "file" | "folder" | "other"; readonly size: number }

export type GivenFilesIo = {
  stat(path: string): Promise<Facts | null>
  readable(path: string): Promise<boolean>
  mkdir(path: string): Promise<void>
  copy(from: string, to: string): Promise<void>
  read(path: string, offset: number, length: number): Promise<Uint8Array>
  readText(path: string): Promise<string | null>
  writeText(path: string, text: string): Promise<void>
  remove(path: string): Promise<void>
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")

const kindOf = (facts: { isFile(): boolean; isDirectory(): boolean }): Facts["kind"] => {
  if (facts.isFile()) return "file"
  if (facts.isDirectory()) return "folder"
  return "other"
}

export const nodeGivenFilesIo: GivenFilesIo = {
  stat: (path) => stat(path).then(
    (facts): Facts => ({ kind: kindOf(facts), size: facts.size }),
    (error: unknown) => { if (isMissing(error)) return null; throw error },
  ),
  readable: (path) => access(path, constants.R_OK).then(() => true, () => false),
  mkdir: async (path) => { await mkdir(path, { recursive: true, mode: 0o700 }) },
  copy: (from, to) => copyFile(from, to),
  read: async (path, offset, length) => {
    const handle = await open(path, "r")
    try {
      const buffer = new Uint8Array(length)
      const { bytesRead } = await handle.read(buffer, 0, length, offset)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  },
  readText: (path) => readFile(path, "utf8").catch((error: unknown) => { if (isMissing(error)) return null; throw error }),
  writeText: async (path, text) => {
    const part = `${path}.part`
    await writeFile(part, text, { mode: 0o600 })
    await rename(part, path)
  },
  remove: (path) => rm(path, { force: true }),
}

export type GiveInput = { readonly path: string; readonly label?: string }

export type GivenFiles = {
  give(sessionId: string, input: GiveInput): Promise<GiveReceipt>
  listing(): GivenListing
  awaitChange(after: number, waitMs: number, signal?: AbortSignal): Promise<GivenListing>
  read(id: string, offset: number, length: number): Promise<Uint8Array>
  pathOf(id: string): string
  reconcile(liveSessions: ReadonlySet<string>): Promise<void>
  start(): Promise<void>
}

const MANIFEST = "given.json"
const GIVE_ID = /^[A-Za-z0-9-]{1,64}$/

type Manifest = { readonly version: 1; readonly revision: number; readonly files: readonly GivenFile[] }

const sizeWords = (bytes: number): string => `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`

export const createGivenFiles = (options: {
  readonly directory: string
  readonly io: GivenFilesIo
  readonly now: () => number
  readonly randomId: () => string
  readonly timers: Timers
  readonly callsignOf: (sessionId: string) => string | undefined
}): GivenFiles => {
  const { io, directory } = options
  let revision = 0
  let files: GivenFile[] = []
  const waiters = new Set<() => void>()
  let queue: Promise<unknown> = Promise.resolve()

  const serialize = <Value>(operation: () => Promise<Value>): Promise<Value> => {
    const next = queue.then(operation, operation)
    queue = next.then(() => undefined, () => undefined)
    return next
  }

  const pathOf = (id: string): string => {
    if (!GIVE_ID.test(id)) speakably("That given file id is not one Tend made.")
    return join(directory, id)
  }

  const listing = (): GivenListing => ({ revision, files: files.map((file) => ({ ...file })) })

  const commit = async (next: GivenFile[]): Promise<void> => {
    const manifest: Manifest = { version: 1, revision: revision + 1, files: next }
    await io.writeText(join(directory, MANIFEST), JSON.stringify(manifest))
    revision = manifest.revision
    files = next
    for (const wake of [...waiters]) wake()
  }

  const give = async (sessionId: string, input: GiveInput): Promise<GiveReceipt> => {
    const callsign = options.callsignOf(sessionId)
    if (callsign === undefined) speakably("Only a live session gives the person a file.")
    const label = input.label === undefined || input.label.trim() === "" ? null : input.label.trim()
    if (label !== null && (label.length > GIVE_LABEL_MAX || /[\0\r\n]/.test(label))) {
      speakably(`A label is one line of at most ${String(GIVE_LABEL_MAX)} characters.`)
    }
    if (!isAbsolute(input.path)) speakably(`Give the file's absolute path, such as /tmp/out/sheet.xlsx; "${input.path}" is relative.`)
    const facts = await io.stat(input.path)
    if (facts === null) speakably(`No file at ${input.path}: check the path, then give it again.`)
    if (facts.kind === "folder") speakably(`${input.path} is a folder; zip it first (zip -r out.zip folder), then give the zip.`)
    if (facts.kind !== "file") speakably(`${input.path} is not a regular file; give a regular file.`)
    if (facts.size > GIVE_MAX_BYTES) {
      speakably(`${input.path} is ${sizeWords(facts.size)}, over 1 GB: split it or compress it, then give the parts.`)
    }
    if (!(await io.readable(input.path))) speakably(`Tend cannot read ${input.path}: make it readable (chmod u+r), then give it again.`)
    return serialize(async () => {
      await io.mkdir(directory)
      const id = options.randomId()
      const staged = pathOf(id)
      await io.copy(input.path, staged)
      const copied = await io.stat(staged)
      if (copied === null || copied.kind !== "file" || copied.size > GIVE_MAX_BYTES) {
        await io.remove(staged)
        if (copied !== null && copied.size > GIVE_MAX_BYTES) {
          speakably(`${input.path} grew to ${sizeWords(copied.size)} while Tend copied it, over 1 GB: split it or compress it, then give the parts.`)
        }
        speakably(`Tend could not stage a copy of ${input.path}.`)
      }
      const file: GivenFile = { id, name: basename(input.path), bytes: copied.size, session: sessionId, callsign, label, at: options.now() }
      try {
        await commit([...files, file])
      } catch (error) {
        await io.remove(staged)
        throw error
      }
      return { id, name: file.name, bytes: file.bytes }
    })
  }

  const awaitChange = (after: number, waitMs: number, signal?: AbortSignal): Promise<GivenListing> => {
    if (revision !== after || signal?.aborted === true) return Promise.resolve(listing())
    const bounded = Math.max(0, Math.min(waitMs, GIVEN_WAIT_MAX_MS))
    return new Promise((resolve) => {
      const wake = (): void => {
        waiters.delete(wake)
        options.timers.clearTimeout(timer)
        signal?.removeEventListener("abort", wake)
        resolve(listing())
      }
      const timer = options.timers.setTimeout(wake, bounded)
      waiters.add(wake)
      signal?.addEventListener("abort", wake, { once: true })
    })
  }

  const read = async (id: string, offset: number, length: number): Promise<Uint8Array> => {
    const file = files.find((candidate) => candidate.id === id)
    if (file === undefined) speakably("That given file is no longer staged: its session was archived.")
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= Math.max(file.bytes, 1)) {
      speakably(`Offset ${String(offset)} is past the end of ${file.name}.`)
    }
    const bounded = Math.max(1, Math.min(length, GIVE_CHUNK_BYTES, file.bytes - offset))
    return io.read(pathOf(id), offset, bounded)
  }

  const reconcile = (liveSessions: ReadonlySet<string>): Promise<void> => serialize(async () => {
    const gone = files.filter((file) => !liveSessions.has(file.session))
    if (gone.length === 0) return
    await commit(files.filter((file) => liveSessions.has(file.session)))
    for (const file of gone) await io.remove(pathOf(file.id))
  })

  const start = (): Promise<void> => serialize(async () => {
    await io.mkdir(directory)
    const text = await io.readText(join(directory, MANIFEST))
    if (text === null) return
    const manifest = JSON.parse(text) as Manifest
    if (manifest.version !== 1 || !Number.isSafeInteger(manifest.revision) || !Array.isArray(manifest.files)) return
    revision = manifest.revision
    files = [...manifest.files]
  })

  return { give, listing, awaitChange, read, pathOf, reconcile, start }
}

const integerOf = (value: unknown, what: string): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) speakably(`${what} takes a whole number.`)
  return value
}

/** The two reads the computer running the Tend app makes of this daemon's given files. */
export const givenFileProcedures = (given: Pick<GivenFiles, "awaitChange" | "read">): Readonly<Record<string, (input: unknown, signal?: AbortSignal) => Promise<unknown>>> => ({
  "files.given": async (input, signal) => {
    const body = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>
    return given.awaitChange(integerOf(body.after, "files.given after"), integerOf(body.waitMs, "files.given waitMs"), signal)
  },
  "files.read": async (input) => {
    const body = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>
    if (typeof body.id !== "string") speakably("files.read takes the given file's id.")
    const bytes = await given.read(body.id, integerOf(body.offset, "files.read offset"), integerOf(body.length, "files.read length"))
    return { data: encodeBase64(bytes) }
  },
})
