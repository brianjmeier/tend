import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import type { DownloadRecord } from "../../../../packages/protocol/src/given-files"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { createGivenFiles, givenFileProcedures, nodeGivenFilesIo, type GivenFiles } from "../sessions/given-files"
import { DOWNLOAD_RETRY_DELAYS_MS, createDownloads, localDownloadSource, nodeDownloadsIo, remoteDownloadSource, type DownloadRpc, type DownloadSource, type Downloads, type DownloadsIo } from "./downloads"

let runtime: DaemonRuntime
const roots: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const tempRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "tend-downloads-"))
  roots.push(root)
  return root
}

const neverTimers: Timers = { setTimeout: () => 0, clearTimeout: () => {} }

const until = async (what: string, holds: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 400; turn++) {
    if (holds()) return
    await new Promise((resolve) => setImmediate(resolve))
    await Bun.sleep(1)
  }
  throw new Error(`Timed out waiting until ${what}.`)
}

type Devbox = { readonly given: GivenFiles; readonly folder: string; readonly live: Set<string>; readonly rpc: DownloadRpc; readonly reads: number[] }

const devbox = async (cut?: (offset: number) => boolean): Promise<Devbox> => {
  const root = await tempRoot()
  const live = new Set(["sess-keen"])
  let ids = 0
  const given = createGivenFiles({ directory: join(root, "state", "given"), io: nodeGivenFilesIo, now: () => 5, randomId: () => `g${String(++ids)}`,
    timers: neverTimers, callsignOf: (session) => live.has(session) ? "keen-zebra" : undefined })
  await given.start()
  const procedures = givenFileProcedures(given)
  const reads: number[] = []
  const rpc: DownloadRpc = async (name, input, options) => {
    if (options.signal.aborted) throw new Error("aborted")
    if (name === "files.read") {
      const offset = (input as { offset: number }).offset
      reads.push(offset)
      if (cut?.(offset) === true) throw new Error("The machine channel to dev-brian closed.")
    }
    const procedure = procedures[name]
    if (procedure === undefined) throw new Error(`no procedure ${name}`)
    return procedure(input)
  }
  const folder = join(root, "work")
  await mkdir(folder)
  return { given, folder, live, rpc, reads }
}

const giveFile = async (box: Devbox, name: string, bytes: Uint8Array | string, label?: string): Promise<string> => {
  const path = join(box.folder, name)
  await writeFile(path, bytes)
  return (await box.given.give("sess-keen", { path, ...(label === undefined ? {} : { label }) })).id
}

const mac = async (sources: readonly DownloadSource[], clock: TestClock = testClock({ startsAt: 1_000 }), io: DownloadsIo = nodeDownloadsIo) => {
  const root = await tempRoot()
  let ids = 0
  const failures: unknown[] = []
  const errors: string[] = []
  const notes: string[] = []
  const downloads: Downloads = createDownloads({
    scope: runtime.scope("services"),
    root: join(root, "Downloads", "Tend"),
    statePath: join(root, "state", "downloads.json"),
    io,
    timers: clock.timers,
    now: clock.now,
    randomId: () => `d${String(++ids)}`,
    sources: () => sources,
    report: (message, detail) => { errors.push(message); failures.push(detail) },
    inform: (message) => { notes.push(message) },
  })
  await downloads.start()
  return { downloads, root, clock, failures, errors, notes, tendFolder: join(root, "Downloads", "Tend") }
}

const only = (downloads: Downloads): DownloadRecord => {
  const listed = downloads.list()
  if (listed.length !== 1) throw new Error(`expected one download, found ${String(listed.length)}`)
  return listed[0]!
}

describe("a file an agent gives downloads to the person's computer by itself", () => {
  test("a remote file given on the devbox arrives byte for byte under Downloads/Tend/<callsign>/, with progress rising to done", async () => {
    const box = await devbox()
    const sheet = new Uint8Array(10_000).map((_, index) => (index * 7) % 256)
    const seen: number[] = []
    const source = remoteDownloadSource({ machine: "dev-brian", rpc: async (name, input, options) => {
      const answer = await box.rpc(name, input, options)
      if (name === "files.read") seen.push(...placed.downloads.list().map((record) => record.doneBytes))
      return answer
    }, io: nodeDownloadsIo, chunkBytes: 4_096 })
    const placed = await mac([source])
    await giveFile(box, "paraquat-poc-summary.xlsx", sheet, "POC summary")
    await until("the download is done", () => placed.downloads.list()[0]?.state === "done")
    const record = only(placed.downloads)
    const expected = join(placed.tendFolder, "keen-zebra", "paraquat-poc-summary.xlsx")
    expect(record).toMatchObject({ machine: "dev-brian", session: "sess-keen", callsign: "keen-zebra", name: "paraquat-poc-summary.xlsx",
      label: "POC summary", bytes: 10_000, doneBytes: 10_000, state: "done", cause: null, path: expected })
    expect(new Uint8Array(await readFile(expected))).toEqual(sheet)
    expect(seen).toEqual([0, 4_096, 8_192])
    expect(await readdir(join(placed.tendFolder, "keen-zebra"))).toEqual(["paraquat-poc-summary.xlsx"])
  })

  test("every file is marked as downloaded from its machine before it takes its name, so macOS asks before running it", async () => {
    const box = await devbox()
    const marked: { path: string; from: string; at: number; placed: boolean }[] = []
    let placedCount = 0
    const io: DownloadsIo = { ...nodeDownloadsIo,
      quarantine: async (path, from, at) => { marked.push({ path, from, at, placed: placedCount > 0 }) },
      place: async (from, to) => { placedCount += 1; return nodeDownloadsIo.place(from, to) } }
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io })], testClock({ startsAt: 1_000 }), io)
    await giveFile(box, "run-me.command", "#!/bin/sh")
    await until("the download is done", () => placed.downloads.list()[0]?.state === "done")
    expect(marked).toEqual([{ path: join(placed.tendFolder, "keen-zebra", ".run-me.command.d1.tend-part"), from: "dev-brian keen-zebra", at: 1_000, placed: false }])
  })

  test("a file that cannot be marked never shows under its name, and fails with Retry", async () => {
    const box = await devbox()
    const io: DownloadsIo = { ...nodeDownloadsIo, quarantine: async () => { throw new Error("xattr refused") } }
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io })], testClock({ startsAt: 1_000 }), io)
    await giveFile(box, "tool.app.zip", "zip")
    for (const delay of DOWNLOAD_RETRY_DELAYS_MS) {
      await placed.clock.whenPending((pending) => pending.includes(delay))
      await placed.clock.advance(delay)
    }
    await until("the download failed", () => placed.downloads.list()[0]?.state === "failed")
    expect(only(placed.downloads).cause).toBe("xattr refused")
    expect(await readdir(join(placed.tendFolder, "keen-zebra"))).toEqual([])
  })

  test("a machine that sends more than the file's declared bytes is stopped, and nothing shows", async () => {
    const box = await devbox()
    const padded: DownloadRpc = async (name, input, options) => {
      const answer = await box.rpc(name, input, options)
      return name === "files.read" ? { data: Buffer.from("more than declared").toString("base64") } : answer
    }
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: padded, io: nodeDownloadsIo })])
    await giveFile(box, "small.txt", "abc")
    for (const delay of DOWNLOAD_RETRY_DELAYS_MS) {
      await placed.clock.whenPending((pending) => pending.includes(delay))
      await placed.clock.advance(delay)
    }
    await until("the download failed", () => placed.downloads.list()[0]?.state === "failed")
    expect(only(placed.downloads).cause).toBe("dev-brian sent more of small.txt than its 3 bytes.")
    expect(await readdir(join(placed.tendFolder, "keen-zebra"))).toEqual([])
  })

  test("a name already taken gets \" (2)\" and leaves the first file alone", async () => {
    const box = await devbox()
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io: nodeDownloadsIo })])
    await mkdir(join(placed.tendFolder, "keen-zebra"), { recursive: true })
    await writeFile(join(placed.tendFolder, "keen-zebra", "out.csv"), "older")
    await giveFile(box, "out.csv", "a,b\n1,2\n")
    await until("the download is done", () => placed.downloads.list()[0]?.state === "done")
    expect(only(placed.downloads).path).toBe(join(placed.tendFolder, "keen-zebra", "out (2).csv"))
    expect(await readFile(join(placed.tendFolder, "keen-zebra", "out.csv"), "utf8")).toBe("older")
    expect(await readFile(join(placed.tendFolder, "keen-zebra", "out (2).csv"), "utf8")).toBe("a,b\n1,2\n")
  })

  test("a transfer cut halfway leaves no partial file, retries with backoff three times, then shows failed until Retry", async () => {
    let healed = false
    const box = await devbox((offset) => !healed && offset > 0)
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io: nodeDownloadsIo, chunkBytes: 4 })])
    await giveFile(box, "video.mp4", "0123456789")
    for (const delay of [1_000, 4_000, 15_000]) {
      await placed.clock.whenPending((pending) => pending.includes(delay))
      expect(only(placed.downloads).state).toBe("downloading")
      expect(await readdir(join(placed.tendFolder, "keen-zebra"))).toEqual([])
      await placed.clock.advance(delay)
    }
    await until("the download failed", () => placed.downloads.list()[0]?.state === "failed")
    expect(box.reads.filter((offset) => offset === 0)).toHaveLength(4)
    expect(only(placed.downloads)).toMatchObject({ state: "failed", cause: "The machine channel to dev-brian closed.", path: null })
    expect(await readdir(join(placed.tendFolder, "keen-zebra"))).toEqual([])
    healed = true
    await placed.downloads.retry(only(placed.downloads).id)
    await until("the retried download is done", () => placed.downloads.list()[0]?.state === "done")
    expect(await readFile(join(placed.tendFolder, "keen-zebra", "video.mp4"), "utf8")).toBe("0123456789")
  })

  test("Download again pulls the staged copy once more into a fresh name", async () => {
    const box = await devbox()
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io: nodeDownloadsIo })])
    await giveFile(box, "shot.png", "png bytes")
    await until("the download is done", () => placed.downloads.list()[0]?.state === "done")
    await placed.downloads.again(only(placed.downloads).id)
    await until("both are done", () => placed.downloads.list().filter((record) => record.state === "done").length === 2)
    expect(placed.downloads.list().map((record) => record.path)).toEqual([
      join(placed.tendFolder, "keen-zebra", "shot.png"),
      join(placed.tendFolder, "keen-zebra", "shot (2).png"),
    ])
  })

  test("archiving the session drops its records and staged copies; the downloaded file stays", async () => {
    const box = await devbox()
    const placed = await mac([remoteDownloadSource({ machine: "dev-brian", rpc: box.rpc, io: nodeDownloadsIo })])
    await giveFile(box, "notes.txt", "kept")
    await until("the download is done", () => placed.downloads.list()[0]?.state === "done")
    box.live.delete("sess-keen")
    await box.given.reconcile(box.live)
    await until("the record is dropped", () => placed.downloads.list().length === 0)
    expect(box.given.listing().files).toEqual([])
    expect(await readFile(join(placed.tendFolder, "keen-zebra", "notes.txt"), "utf8")).toBe("kept")
  })

  test("a local session's file is copied, and its records survive a restart of the daemon", async () => {
    const box = await devbox()
    const placed = await mac([localDownloadSource({ given: box.given, io: nodeDownloadsIo })])
    await giveFile(box, "local.csv", "x,y")
    const statePath = join(placed.root, "state", "downloads.json")
    let saved = ""
    await until("the finished download is saved", () => {
      void readFile(statePath, "utf8").then((text) => { saved = text }, () => {})
      return saved.includes("\"done\"")
    })
    expect(only(placed.downloads)).toMatchObject({ machine: "local", doneBytes: 3, path: join(placed.tendFolder, "keen-zebra", "local.csv") })
    const again = createDownloads({ scope: runtime.scope("services"), root: placed.tendFolder, statePath, io: nodeDownloadsIo, timers: neverTimers,
      now: () => 9, randomId: () => "unused", sources: () => [], report: () => {}, inform: () => {} })
    await again.start()
    expect(again.list()).toEqual(placed.downloads.list())
  })
})

type Outcome = { readonly fails: string } | "answers"

const flakyMachine = (clock: TestClock, outcomes: Outcome[]) => {
  const attempts: number[] = []
  const source: DownloadSource = {
    machine: "brian@dev-brian",
    given: (_after, signal) => {
      attempts.push(clock.now())
      const outcome = outcomes.shift()
      if (outcome === undefined) return new Promise((_resolve, reject) => { signal.addEventListener("abort", () => { reject(new Error("stopped")) }, { once: true }) })
      if (outcome === "answers") return Promise.resolve({ revision: attempts.length, files: [] })
      return Promise.reject(new Error(outcome.fails))
    },
    fetch: () => Promise.reject(new Error("nothing to fetch")),
  }
  return { source, attempts }
}

const gapsOf = (attempts: readonly number[]): number[] => attempts.slice(1).map((at, index) => at - attempts[index]!)

const waitOut = async (clock: TestClock, attempts: readonly number[], delays: readonly number[]): Promise<void> => {
  for (const delay of delays) {
    const before = attempts.length
    await clock.whenPending((pending) => pending.includes(delay))
    await clock.advance(delay)
    await until(`the attempt after ${String(delay)} ms`, () => attempts.length > before)
  }
}

const outOfReach = { fails: "brian@dev-brian is out of reach." }

describe("watching a machine that is out of reach backs off and logs only its changes", () => {
  test("many failed reads log one line, and the gaps between them double up to five minutes", async () => {
    const clock = testClock({ startsAt: 1_000 })
    const machine = flakyMachine(clock, Array.from({ length: 9 }, () => outOfReach))
    const placed = await mac([machine.source], clock)
    await until("the first read", () => machine.attempts.length === 1)
    await waitOut(clock, machine.attempts, [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000])
    expect(gapsOf(machine.attempts)).toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000])
    expect(placed.errors).toEqual(["[tend] Tend cannot read the files brian@dev-brian gives: brian@dev-brian is out of reach; it retries with backoff."])
    expect(placed.notes).toEqual([])
  })

  test("a read that succeeds logs one recovery line and the next failure waits the first delay again", async () => {
    const clock = testClock({ startsAt: 1_000 })
    const machine = flakyMachine(clock, [outOfReach, outOfReach, outOfReach, "answers", outOfReach, outOfReach])
    const placed = await mac([machine.source], clock)
    await until("the first read", () => machine.attempts.length === 1)
    await waitOut(clock, machine.attempts, [5_000, 10_000, 20_000])
    await until("the read after recovery", () => machine.attempts.length === 5)
    await waitOut(clock, machine.attempts, [5_000])
    expect(gapsOf(machine.attempts)).toEqual([5_000, 10_000, 20_000, 0, 5_000])
    expect(placed.notes).toEqual(["[tend] Tend reads the files brian@dev-brian gives again."])
    expect(placed.errors).toHaveLength(2)
  })

  test("a failure whose reason changes logs once more", async () => {
    const clock = testClock({ startsAt: 1_000 })
    const signIn = { fails: "brian@dev-brian needs a sign-in." }
    const machine = flakyMachine(clock, [outOfReach, outOfReach, signIn, signIn])
    const placed = await mac([machine.source], clock)
    await until("the first read", () => machine.attempts.length === 1)
    await waitOut(clock, machine.attempts, [5_000, 10_000, 20_000])
    expect(placed.errors).toEqual([
      "[tend] Tend cannot read the files brian@dev-brian gives: brian@dev-brian is out of reach; it retries with backoff.",
      "[tend] Tend cannot read the files brian@dev-brian gives: brian@dev-brian needs a sign-in; it retries with backoff.",
    ])
  })
})
