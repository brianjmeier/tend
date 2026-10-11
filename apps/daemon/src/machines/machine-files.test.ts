import { testClock } from "../../../../packages/protocol/src/test-clock"
import { testIds } from "../test-support/ids"
import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createMachineFileStore } from "./machine-files"
import { uploadTestFile } from "../test-support/machine-file-uploads"
import type { Timers } from "../runtime/timers"

const PLENTY_OF_FREE_STORAGE = async (): Promise<number> => 1024 ** 4

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  )
})

const world = async (machine = "local") => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
  directories.push(stateDirectory)
  return {
    stateDirectory,
    files: createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: machine,
      directory: join(stateDirectory, "files"),
    }),
  }
}

describe("a machine's uploaded files", () => {
  test("an upload becomes a private stable file and an opaque machine-bound handle", async () => {
    const { stateDirectory, files } = await world("dev@host")
    const uploaded = await uploadTestFile(files, {
      machine: "dev@host",
      name: "temporary.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    expect(uploaded.id).toBe(testIds(0)() + ".txt")
    expect(uploaded).toEqual({
      type: "file",
      machine: "dev@host",
      id: expect.stringMatching(
        /^[0-9a-f-]{36}\.txt$/,
      ),
      name: "temporary.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    })
    const path = await files.resolve(uploaded)
    expect(path.startsWith(join(stateDirectory, "files"))).toBe(true)
    expect(await readFile(path, "utf8")).toBe("hello")
    expect((await stat(path)).mode & 0o777).toBe(0o600)
  })

  test("a file uploaded to one machine cannot be resolved by another", async () => {
    const { files } = await world("local")
    await expect(
      files.resolve({
        type: "file",
        machine: "dev@host",
        id: "00000000-0000-4000-8000-000000000000.txt",
        name: "elsewhere.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
      }),
    ).rejects.toThrow("belongs to another machine")
  })

  test("an unattached upload expires after its temporary lease", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    let now = 1_000
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      now: () => now,
      temporaryLeaseMs: 100,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "unused.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    now += 1_000
    await files.collect()

    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("a session claim survives lease expiry and release removes the file", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    let now = 1_000
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      now: () => now,
      temporaryLeaseMs: 100,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    await files.claim("session-1", uploaded)
    now += 101
    await files.collect()
    await expect(files.resolve(uploaded)).resolves.toBeString()

    await files.releaseSession("session-1")
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("a session's claimed files are listed oldest upload first, with the paths the store keeps them at, and only while it holds them", async () => {
    const { files } = await world()
    const upload = (name: string) => uploadTestFile(files, { machine: "local", name, mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    const first = await upload("first.png")
    const second = await upload("second.png")
    const other = await upload("other.png")
    const unclaimed = await upload("unclaimed.png")
    await files.claim("session-1", second)
    await files.claim("session-1", first)
    await files.claim("session-2", other)
    const listed = await files.claimedBy("session-1")
    expect(listed.map(entry => entry.file.name)).toEqual(["first.png", "second.png"])
    expect(listed.map(entry => entry.path)).toEqual([await files.resolve(first), await files.resolve(second)])
    expect((await files.claimedBy("session-2")).map(entry => entry.file.name)).toEqual(["other.png"])
    expect(await files.claimedBy("session-3")).toEqual([])
    expect((await files.claimedBy("session-1")).some(entry => entry.file.id === unclaimed.id)).toBe(false)
    await rm(await files.resolve(second))
    expect((await files.claimedBy("session-1")).map(entry => entry.file.name)).toEqual(["first.png"])
    await files.releaseSession("session-1")
    expect(await files.claimedBy("session-1")).toEqual([])
  })

  test("an upload's note stays with the stored file: the claim and the session's listing carry it, and a file stored before notes carries none", async () => {
    const { files } = await world()
    const board = await uploadTestFile(files, { machine: "local", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note: "The Board state snapshot. Read the complete file before acting on the Board." })
    const dropped = await uploadTestFile(files, { machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note: null })
    const claimed = await files.claim("session-1", board)
    expect(claimed).toEqual({ file: board, path: await files.resolve(board), note: "The Board state snapshot. Read the complete file before acting on the Board." })
    expect((await files.claim("session-1", dropped)).note).toBeNull()
    expect((await files.claimedBy("session-1")).map(entry => entry.note)).toEqual(["The Board state snapshot. Read the complete file before acting on the Board.", null])

    const older = await uploadTestFile(files, { machine: "local", name: "older.txt", mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note: "dropped below" })
    const metadata = `${await files.resolve(older)}.meta.json`
    const { note: _note, ...stored } = JSON.parse(await readFile(metadata, "utf8")) as Record<string, unknown>
    await writeFile(metadata, JSON.stringify(stored))
    expect(await files.claim("session-2", older)).toEqual({ file: older, path: await files.resolve(older), note: null })
  })

  test("a note is one line of at most 1000 characters", async () => {
    const { files } = await world()
    const upload = (note: string) => uploadTestFile(files, { machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note })
    await expect(upload("first\nsecond")).rejects.toThrow("An uploaded file's note is one line of at most 1000 characters.")
    await expect(upload("x".repeat(1001))).rejects.toThrow("An uploaded file's note is one line of at most 1000 characters.")
    await expect(upload("x".repeat(1000))).resolves.toMatchObject({ name: "notes.txt" })
  })

  test("a file shared by two sessions remains until both claims are released", async () => {
    const { files } = await world()
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "shared.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })
    await files.claim("session-1", uploaded)
    await files.claim("session-2", uploaded)

    await files.releaseSession("session-1")
    await expect(files.resolve(uploaded)).resolves.toBeString()

    await files.releaseSession("session-2")
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("discard removes an unsent upload immediately", async () => {
    const { files } = await world()
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "removed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    await files.discard(uploaded)

    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("the machine refuses new bytes instead of evicting a claimed file", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      maximumStoredBytes: 5,
      minimumFreeBytes: 0,
      availableBytes: async () => 100,
    })
    const claimed = await uploadTestFile(files, {
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 4,
      data: "dGVuZA==",
      note: null,
    })
    await files.claim("session-1", claimed)

    await expect(
      uploadTestFile(files, {
        machine: "local",
        name: "too-much.txt",
        mimeType: "text/plain",
        sizeBytes: 2,
        data: "YWk=",
        note: null,
      }),
    ).rejects.toThrow("attachment storage allowance")
    await expect(files.resolve(claimed)).resolves.toBeString()
  })

  test("concurrent uploads cannot race past the machine allowance", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      maximumStoredBytes: 5,
      minimumFreeBytes: 0,
      availableBytes: async () => 100,
    })
    const upload = (name: string) =>
      uploadTestFile(files, {
        machine: "local",
        name,
        mimeType: "text/plain",
        sizeBytes: 4,
        data: "dGVuZA==",
        note: null,
      })

    const answers = await Promise.allSettled([
      upload("one.txt"),
      upload("two.txt"),
    ])

    expect(answers.filter(({ status }) => status === "fulfilled")).toHaveLength(1)
    expect(answers.filter(({ status }) => status === "rejected")).toHaveLength(1)
  })

  test("a file past ten MiB arrives in pieces and is stored whole", async () => {
    const { files } = await world()
    const bytes = Buffer.alloc(12 * 1024 * 1024, 7)
    const upload = await files.begin({ machine: "local", name: "big.pdf", mimeType: "application/pdf", sizeBytes: bytes.byteLength, note: null })
    const half = 6 * 1024 * 1024
    await files.append({ machine: "local", upload, offset: 0, bytes: bytes.subarray(0, half) })
    await files.append({ machine: "local", upload, offset: half, bytes: bytes.subarray(half) })
    const stored = await files.complete({ machine: "local", upload })

    expect(stored).toMatchObject({ name: "big.pdf", sizeBytes: bytes.byteLength })
    expect((await readFile(await files.resolve(stored))).equals(bytes)).toBe(true)
  })

  test("a piece out of order, past the declared size, or an early completion is refused and closes the upload", async () => {
    const { files } = await world()
    const begin = () => files.begin({ machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, note: null })

    const skipped = await begin()
    await expect(files.append({ machine: "local", upload: skipped, offset: 2, bytes: Buffer.from("aGU=", "base64") })).rejects.toThrow("expected bytes from offset 0, not 2")
    await expect(files.append({ machine: "local", upload: skipped, offset: 0, bytes: Buffer.from("aGU=", "base64") })).rejects.toThrow("no longer open")
    const overlong = await begin()
    await expect(files.append({ machine: "local", upload: overlong, offset: 0, bytes: Buffer.from("aGVsbG8hIQ==", "base64") })).rejects.toThrow("do not match its declared size")
    const short = await begin()
    await files.append({ machine: "local", upload: short, offset: 0, bytes: Buffer.from("aGU=", "base64") })
    await expect(files.complete({ machine: "local", upload: short })).rejects.toThrow("do not match its declared size")
    await expect(files.append({ machine: "local", upload: short, offset: 2, bytes: Buffer.from("bGxv", "base64") })).rejects.toThrow("no longer open")
  })

  test("a refused piece releases its reservation at once", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      maximumStoredBytes: 5,
      minimumFreeBytes: 0,
      availableBytes: async () => 100,
    })
    const start = { machine: "local", name: "held.txt", mimeType: "text/plain", sizeBytes: 4, note: null }
    const upload = await files.begin(start)

    await expect(files.append({ machine: "local", upload, offset: 1, bytes: Buffer.from("dGVuZA==", "base64") })).rejects.toThrow("expected bytes")
    await expect(files.begin(start)).resolves.toBeString()
  })

  test("an open upload holds its declared size against the allowance until it goes idle", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    let now = 0
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: () => now, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      maximumStoredBytes: 5,
      minimumFreeBytes: 0,
      availableBytes: async () => 100,
    })
    const start = { machine: "local", name: "held.txt", mimeType: "text/plain", sizeBytes: 4, note: null }
    const upload = await files.begin(start)

    await expect(files.begin(start)).rejects.toThrow("attachment storage allowance")
    now += 10 * 60 * 1000 + 1
    await expect(files.begin(start)).resolves.toBeString()
    await expect(files.append({ machine: "local", upload, offset: 0, bytes: Buffer.from("dGVuZA==", "base64") })).rejects.toThrow("no longer open")
  })

  const reserveWorld = async (freeBytes: number) => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    return createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      maximumStoredBytes: 100,
      minimumFreeBytes: 2 ** 50,
      availableBytes: async () => freeBytes,
    })
  }
  const reserveUpload = {
    machine: "local",
    name: "reserve.txt",
    mimeType: "text/plain",
    sizeBytes: 4,
    data: "dGVuZA==",
    note: null,
  }

  test("the machine refuses an upload that would dip below the free-space reserve it reads", async () => {
    const files = await reserveWorld(2 ** 50 + 3)

    await expect(uploadTestFile(files, reserveUpload)).rejects.toThrow("too low on free storage")
  })

  test("the machine accepts an upload that leaves the free-space reserve it reads intact", async () => {
    const files = await reserveWorld(2 ** 50 + 4)

    await expect(uploadTestFile(files, reserveUpload)).resolves.toMatchObject({ name: "reserve.txt", sizeBytes: 4 })
  })

  test("the store collects on startup and on its machine-owned schedule", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const pending: Array<() => void> = []
    const timers: Timers = {
      setTimeout: (callback) => {
        pending.push(callback)
        return callback
      },
      clearTimeout: () => {},
    }
    let now = 1_000
    const files = createMachineFileStore({ randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      now: () => now,
      temporaryLeaseMs: 100,
      sweepMs: 50,
      timers,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "forgotten.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    await files.start()
    expect(pending).toHaveLength(1)
    now += 101
    pending.shift()!()
    await files.collect()

    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
    files.stop()
  })

  test("the sweep removes stale crash leftovers without metadata", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const directory = join(stateDirectory, "files")
    const clock = testClock({ startsAt: 1_000 })
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, randomId: testIds(0), scope: runtime.scope("services"),
      machineId: "local",
      directory,
      now: clock.now,
      temporaryLeaseMs: 100,
      minimumFreeBytes: 0,
      availableBytes: async () => 100,
    })
    await files.collect()
    const orphan = join(directory, "00000000-0000-4000-8000-000000000000.bin")
    const partial = `${orphan}.00000000-0000-4000-8000-000000000001.part`
    await writeFile(orphan, "orphan")
    await writeFile(partial, "partial")
    await Promise.all([orphan, partial].map(path => utimes(path, clock.now() / 1_000, clock.now() / 1_000)))

    await clock.advance(1_000)
    await files.collect()

    expect(await Bun.file(orphan).exists()).toBe(false)
    expect(await Bun.file(partial).exists()).toBe(false)
  })

  test("the sweep removes a stale file whose crash metadata is unreadable", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const directory = join(stateDirectory, "files")
    const clock = testClock({ startsAt: 1_000 })
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: "local",
      directory,
      now: clock.now,
      temporaryLeaseMs: 100,
    })
    await files.collect()
    const orphan = join(directory, "00000000-0000-4000-8000-000000000000.bin")
    const metadata = `${orphan}.meta.json`
    await writeFile(orphan, "orphan")
    await writeFile(metadata, "not json")
    await Promise.all([orphan, metadata].map(path => utimes(path, clock.now() / 1_000, clock.now() / 1_000)))

    await clock.advance(1_000)
    await files.collect()

    expect(await Bun.file(orphan).exists()).toBe(false)
    expect(await Bun.file(metadata).exists()).toBe(false)
  })

  test("startup reconciliation releases claims for sessions that no longer exist", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-files-"))
    directories.push(stateDirectory)
    const sessions = new Set(["session-1"])
    const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE, scope: runtime.scope("services"),
      machineId: "local",
      directory: join(stateDirectory, "files"),
      sessionIds: () => sessions,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })
    await files.claim("session-1", uploaded)

    sessions.clear()
    await files.collect()

    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })
})

for (const retirement of ["explicit", "root"] as const) {
test(`stop joins an accepted upload step and closes mutation admission (${retirement})`, async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-files-stop-"))
  directories.push(directory)
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<number>()
  const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), scope: runtime.scope("services"), machineId: "local", directory,
    availableBytes: () => { entered.resolve(); return release.promise },
  })
  const begun = files.begin({ machine: "local", name: "hello.txt", mimeType: "text/plain", sizeBytes: 5, note: null })
  await entered.promise
  let stopped = false
  const stopping = (retirement === "root" ? runtime.dispose() : files.stop()).then(() => { stopped = true })
  await new Promise(resolve => setTimeout(resolve, 0))
  const stoppedEarly = stopped
  release.resolve(10 * 1024 ** 3)
  const upload = await begun
  await stopping
  expect(stoppedEarly).toBe(false)
  await expect(files.append({ machine: "local", upload, offset: 0, bytes: Buffer.from("hello") })).rejects.toThrow("closed")
})
}
