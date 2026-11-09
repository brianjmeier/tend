import { appendFile, copyFile, link, mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"

import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import { decodeBase64 } from "../../../../packages/protocol/src/frames"
import {
  GIVE_CHUNK_BYTES,
  GIVEN_LIST_PROCEDURE,
  GIVEN_READ_PROCEDURE,
  decodeGivenChunk,
  decodeGivenListing,
  type DownloadRecord,
  type GivenFile,
  type GivenListing,
} from "../../../../packages/protocol/src/given-files"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import { reporterOf, type Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"
import type { GivenFiles } from "../sessions/given-files"

export const GIVEN_WAIT_MS = 20_000
export const DOWNLOAD_RETRY_DELAYS_MS: readonly number[] = [1_000, 4_000, 15_000]
export const DOWNLOAD_REWATCH_MS = 30_000
const WATCH_FAILURE_DELAY_MS = 5_000
const WATCH_FAILURE_CAP_MS = 300_000

const watchDelayOf = (failures: number): number => Math.min(WATCH_FAILURE_DELAY_MS * 2 ** (failures - 1), WATCH_FAILURE_CAP_MS)

export type DownloadsIo = {
  mkdir(path: string): Promise<void>
  create(path: string): Promise<void>
  append(path: string, bytes: Uint8Array): Promise<void>
  copy(from: string, to: string): Promise<void>
  /** Mark a file as downloaded from elsewhere, so the system asks before running it. */
  quarantine(path: string, from: string, at: number): Promise<void>
  /** Move `from` to `to` unless `to` is taken; false when it is. */
  place(from: string, to: string): Promise<boolean>
  remove(path: string): Promise<void>
  readText(path: string): Promise<string | null>
  writeText(path: string, text: string): Promise<void>
}

const execFileAsync = promisify(execFile)

const codeOf = (error: unknown): unknown => typeof error === "object" && error !== null && "code" in error ? error.code : undefined

export const nodeDownloadsIo: DownloadsIo = {
  mkdir: async (path) => { await mkdir(path, { recursive: true }) },
  create: (path) => writeFile(path, new Uint8Array()),
  append: (path, bytes) => appendFile(path, bytes),
  copy: (from, to) => copyFile(from, to),
  quarantine: async (path, from, at) => {
    if (process.platform !== "darwin") return
    const stamp = Math.floor(at / 1000).toString(16)
    await execFileAsync("/usr/bin/xattr", ["-w", "com.apple.quarantine", `0081;${stamp};Tend;${from}`, path], { timeout: 10_000 })
  },
  place: async (from, to) => {
    try {
      await link(from, to)
    } catch (error) {
      if (codeOf(error) === "EEXIST") return false
      throw error
    }
    await unlink(from)
    return true
  },
  remove: (path) => rm(path, { force: true }),
  readText: (path) => readFile(path, "utf8").catch((error: unknown) => { if (codeOf(error) === "ENOENT") return null; throw error }),
  writeText: async (path, text) => {
    await mkdir(join(path, ".."), { recursive: true })
    await writeFile(`${path}.part`, text, { mode: 0o600 })
    await rename(`${path}.part`, path)
  },
}

export type DownloadRpc = (
  name: string,
  input: Record<string, unknown>,
  options: { readonly signal: AbortSignal; readonly deadlineMs: number; readonly maximumResponseBytes?: number; readonly lane?: "bulk" },
) => Promise<unknown>

/** One machine whose sessions give files: where the computer running the Tend app learns of them and fetches them. */
export type DownloadSource = {
  readonly machine: string
  given(after: number, signal: AbortSignal): Promise<GivenListing>
  fetch(file: GivenFile, into: string, progress: (doneBytes: number) => void, signal: AbortSignal): Promise<void>
}

const abortable = <Value>(work: Promise<Value>, signal: AbortSignal): Promise<Value> => new Promise((resolve, reject) => {
  if (signal.aborted) { reject(new Error("The download stopped.")); return }
  const stop = (): void => { reject(new Error("The download stopped.")) }
  signal.addEventListener("abort", stop, { once: true })
  work.then(
    (value) => { signal.removeEventListener("abort", stop); resolve(value) },
    (error: unknown) => { signal.removeEventListener("abort", stop); reject(error) },
  )
})

export const remoteDownloadSource = (options: {
  readonly machine: string
  readonly rpc: DownloadRpc
  readonly io: DownloadsIo
  readonly chunkBytes?: number
}): DownloadSource => {
  const chunkBytes = options.chunkBytes ?? GIVE_CHUNK_BYTES
  return {
    machine: options.machine,
    given: async (after, signal) => decodeGivenListing(await abortable(options.rpc(GIVEN_LIST_PROCEDURE, { after, waitMs: GIVEN_WAIT_MS },
      { signal, deadlineMs: GIVEN_WAIT_MS + 10_000 }), signal)),
    fetch: async (file, into, progress, signal) => {
      await options.io.create(into)
      let offset = 0
      while (offset < file.bytes) {
        const data = decodeGivenChunk(await options.rpc(GIVEN_READ_PROCEDURE, { id: file.id, offset, length: chunkBytes },
          { signal, deadlineMs: uploadDeadlineMs(chunkBytes), maximumResponseBytes: Math.ceil(chunkBytes / 3) * 4 + 1024, lane: "bulk" }))
        const bytes = decodeBase64(data)
        if (bytes.byteLength === 0) speakably(`${options.machine} answered no bytes at offset ${String(offset)} of ${file.name}.`)
        if (offset + bytes.byteLength > file.bytes) speakably(`${options.machine} sent more of ${file.name} than its ${String(file.bytes)} bytes.`)
        await options.io.append(into, bytes)
        offset += bytes.byteLength
        progress(offset)
      }
    },
  }
}

export const localDownloadSource = (options: { readonly given: Pick<GivenFiles, "awaitChange" | "pathOf">; readonly io: DownloadsIo }): DownloadSource => ({
  machine: "local",
  given: (after, signal) => abortable(options.given.awaitChange(after, GIVEN_WAIT_MS), signal),
  fetch: async (file, into, progress) => {
    await options.io.copy(options.given.pathOf(file.id), into)
    progress(file.bytes)
  },
})

export type Downloads = {
  list(): readonly DownloadRecord[]
  retry(id: string): Promise<DownloadRecord>
  again(id: string): Promise<DownloadRecord>
  start(): Promise<void>
}

const folderNameOf = (word: string): string => {
  const safe = word.replace(/[/\\\0:]/g, "_").trim()
  return safe === "" || safe === "." || safe === ".." ? "file" : safe
}

const nameAt = (name: string, attempt: number): string => {
  if (attempt === 1) return name
  const extension = extname(name)
  const stem = extension === "" || extension === name ? name : name.slice(0, -extension.length)
  return `${stem} (${String(attempt)})${stem === name ? "" : extension}`
}

type StateFile = { readonly version: 1; readonly downloads: readonly DownloadRecord[] }

export const createDownloads = (options: {
  readonly scope: DaemonScope
  readonly root: string
  readonly statePath: string
  readonly io: DownloadsIo
  readonly timers: Timers
  readonly now: () => number
  readonly randomId: () => string
  readonly sources: () => readonly DownloadSource[]
  readonly report?: Report
  readonly inform: Report
  readonly retryDelaysMs?: readonly number[]
}): Downloads => {
  const { io, timers } = options
  const report = reporterOf(options.report)
  const retryDelays = options.retryDelaysMs ?? DOWNLOAD_RETRY_DELAYS_MS
  const records = new Map<string, DownloadRecord>()
  const transfers = new Map<string, AbortController>()
  const watchers = new Map<string, AbortController>()
  let writes: Promise<unknown> = Promise.resolve()

  const persist = (): Promise<void> => {
    const state: StateFile = { version: 1, downloads: [...records.values()] }
    const text = JSON.stringify(state)
    const next = writes.then(() => io.writeText(options.statePath, text))
    writes = next.catch((error: unknown) => { report("[tend] the downloads list could not be saved:", error) })
    return writes.then(() => undefined)
  }

  const update = (id: string, change: Partial<DownloadRecord>): DownloadRecord | undefined => {
    const held = records.get(id)
    if (held === undefined) return undefined
    const next = { ...held, ...change }
    records.set(id, next)
    return next
  }

  const sleep = (delayMs: number, signal: AbortSignal): Promise<void> => new Promise((resolve) => {
    const done = (): void => { timers.clearTimeout(handle); signal.removeEventListener("abort", done); resolve() }
    const handle = timers.setTimeout(done, delayMs)
    signal.addEventListener("abort", done, { once: true })
  })

  const sourceOf = (machine: string): DownloadSource => {
    const source = options.sources().find((candidate) => candidate.machine === machine)
    if (source === undefined) speakably(`${machine} is out of reach; Tend tries again when it is back.`)
    return source
  }

  const fileOf = (record: DownloadRecord): GivenFile => ({ id: record.give, name: record.name, bytes: record.bytes, session: record.session,
    callsign: record.callsign, label: record.label, at: record.at })

  const transferOnce = async (record: DownloadRecord, signal: AbortSignal): Promise<void> => {
    const folder = join(options.root, folderNameOf(record.callsign))
    const name = folderNameOf(record.name)
    await io.mkdir(folder)
    const part = join(folder, `.${name}.${record.id}.tend-part`)
    await io.remove(part)
    try {
      await sourceOf(record.machine).fetch(fileOf(record), part, (doneBytes) => { update(record.id, { doneBytes }) }, signal)
      if (signal.aborted) return
      await io.quarantine(part, `${record.machine} ${record.callsign}`.replace(/[;\0\r\n]/g, " "), options.now())
      for (let attempt = 1; ; attempt++) {
        const path = join(folder, nameAt(name, attempt))
        if (await io.place(part, path)) {
          update(record.id, { state: "done", doneBytes: record.bytes, cause: null, path })
          return
        }
      }
    } finally {
      await io.remove(part)
    }
  }

  const transfer = async (record: DownloadRecord, signal: AbortSignal): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      try {
        await transferOnce(record, signal)
        break
      } catch (error) {
        if (signal.aborted || !records.has(record.id)) return
        if (attempt >= retryDelays.length) {
          update(record.id, { state: "failed", doneBytes: 0, cause: messageOf(error) })
          break
        }
        update(record.id, { doneBytes: 0 })
        await sleep(retryDelays[attempt]!, signal)
        if (signal.aborted) return
      }
    }
    transfers.delete(record.id)
    await persist()
  }

  const begin = (record: DownloadRecord): void => {
    const controller = new AbortController()
    transfers.set(record.id, controller)
    options.scope.runFork(foreignPromise(async (signal) => {
      signal.addEventListener("abort", () => { controller.abort() }, { once: true })
      try {
        await transfer(record, controller.signal)
      } catch (error) {
        report(`[tend] the download of "${record.name}" failed:`, error)
      }
    }, "settled"))
  }

  const reconcile = async (machine: string, listing: GivenListing): Promise<void> => {
    const given = new Set(listing.files.map((file) => file.id))
    const known = new Set([...records.values()].filter((record) => record.machine === machine).map((record) => record.give))
    let changed = false
    for (const record of [...records.values()]) {
      if (record.machine !== machine || given.has(record.give)) continue
      transfers.get(record.id)?.abort()
      transfers.delete(record.id)
      records.delete(record.id)
      changed = true
    }
    for (const file of listing.files) {
      if (known.has(file.id)) continue
      const record: DownloadRecord = { id: options.randomId(), give: file.id, machine, session: file.session, callsign: file.callsign,
        name: file.name, label: file.label, bytes: file.bytes, doneBytes: 0, state: "downloading", cause: null, path: null, at: options.now() }
      records.set(record.id, record)
      begin(record)
      changed = true
    }
    if (changed) await persist()
  }

  const watch = async (source: DownloadSource, signal: AbortSignal): Promise<void> => {
    let after = -1
    let failures = 0
    let reason: string | null = null
    while (!signal.aborted) {
      try {
        const listing = await source.given(after, signal)
        if (reason !== null) options.inform(`[tend] Tend reads the files ${source.machine} gives again.`)
        failures = 0
        reason = null
        after = listing.revision
        await reconcile(source.machine, listing)
      } catch (error) {
        if (signal.aborted) return
        const now = messageOf(error).replace(/\.$/, "")
        if (now !== reason) report(`[tend] Tend cannot read the files ${source.machine} gives: ${now}; it retries with backoff.`)
        reason = now
        failures += 1
        await sleep(watchDelayOf(failures), signal)
      }
    }
  }

  const syncWatchers = (): void => {
    const sources = options.sources()
    const machines = new Set(sources.map((source) => source.machine))
    for (const [machine, controller] of watchers) {
      if (machines.has(machine)) continue
      controller.abort()
      watchers.delete(machine)
    }
    for (const source of sources) {
      if (watchers.has(source.machine)) continue
      const controller = new AbortController()
      watchers.set(source.machine, controller)
      options.scope.runFork(foreignPromise(async (signal) => {
        signal.addEventListener("abort", () => { controller.abort() }, { once: true })
        await watch(source, controller.signal)
      }, "settled"))
    }
  }

  const supervise = (signal: AbortSignal): Promise<void> => (async () => {
    while (!signal.aborted) {
      syncWatchers()
      await sleep(DOWNLOAD_REWATCH_MS, signal)
    }
    for (const controller of watchers.values()) controller.abort()
  })()

  const recordOf = (id: string): DownloadRecord => {
    const record = records.get(id)
    if (record === undefined) speakably("That download is gone: its session was archived.")
    return record
  }

  return {
    list: () => [...records.values()].sort((left, right) => left.at - right.at),
    retry: async (id) => {
      const record = recordOf(id)
      if (record.state !== "failed") speakably(`${record.name} is ${record.state}; only a failed download takes Retry.`)
      const next = update(id, { state: "downloading", doneBytes: 0, cause: null, path: null })!
      begin(next)
      await persist()
      return next
    },
    again: async (id) => {
      const record = recordOf(id)
      if (record.state === "downloading") speakably(`${record.name} is still downloading.`)
      const next: DownloadRecord = { ...record, id: options.randomId(), doneBytes: 0, state: "downloading", cause: null, path: null, at: options.now() }
      records.set(next.id, next)
      begin(next)
      await persist()
      return next
    },
    start: async () => {
      const text = await io.readText(options.statePath)
      const state = text === null ? null : JSON.parse(text) as StateFile
      for (const record of state?.version === 1 ? state.downloads : []) {
        records.set(record.id, record.state === "downloading"
          ? { ...record, state: "failed", doneBytes: 0, cause: "Tend stopped before this download finished." }
          : record)
      }
      options.scope.runFork(foreignPromise(supervise, "settled"))
    },
  }
}
