import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { GIVE_MAX_BYTES } from "../../../../packages/protocol/src/given-files"
import { createGivenFiles, nodeGivenFilesIo, type GivenFilesIo } from "./given-files"
import type { Timers } from "../runtime/timers"

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

const tempRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "tend-given-"))
  roots.push(root)
  return root
}

const heldTimers = () => {
  const armed = new Map<number, () => void>()
  let next = 0
  const timers: Timers = {
    setTimeout: (callback) => { armed.set(++next, callback); return next },
    clearTimeout: (handle) => { armed.delete(handle as number) },
  }
  return { timers, armed: () => armed.size, fireAll: () => { for (const [handle, callback] of [...armed]) { armed.delete(handle); callback() } } }
}

const store = async (options: { io?: GivenFilesIo; live?: Set<string> } = {}) => {
  const root = await tempRoot()
  let ids = 0
  const live = options.live ?? new Set(["sess-a", "sess-b"])
  const { timers, armed, fireAll } = heldTimers()
  const given = createGivenFiles({
    directory: join(root, "given"),
    io: options.io ?? nodeGivenFilesIo,
    now: () => 1_000,
    randomId: () => `give-${String(++ids)}`,
    timers,
    callsignOf: (session) => live.has(session) ? `callsign-of-${session}` : undefined,
  })
  await given.start()
  return { root, given, live, armed, fireAll }
}

describe("files.give on the session's machine", () => {
  test("refuses a directory and says to zip it first", async () => {
    const { root, given } = await store()
    await mkdir(join(root, "folder"))
    await expect(given.give("sess-a", { path: join(root, "folder") })).rejects.toThrow(/folder.*zip it first/i)
  })

  test("refuses a missing file and names the path to check", async () => {
    const { root, given } = await store()
    await expect(given.give("sess-a", { path: join(root, "nope.xlsx") })).rejects.toThrow(/No file at .*nope\.xlsx.*check the path/i)
  })

  test("refuses a file over 1 GB and says to split or compress it", async () => {
    const root = await tempRoot()
    const path = join(root, "huge.bin")
    await writeFile(path, "x")
    const io: GivenFilesIo = { ...nodeGivenFilesIo, stat: async () => ({ kind: "file", size: GIVE_MAX_BYTES + 1 }) }
    const { given } = await store({ io })
    await expect(given.give("sess-a", { path })).rejects.toThrow(/over 1 GB.*split it or compress it/i)
  })

  test("a file that grows past 1 GB between the check and the copy is refused and leaves no staged copy", async () => {
    let stats = 0
    const io: GivenFilesIo = { ...nodeGivenFilesIo, stat: async (target) => {
      const facts = await nodeGivenFilesIo.stat(target)
      stats += 1
      return stats === 1 || facts === null ? facts : { ...facts, size: GIVE_MAX_BYTES + 1 }
    } }
    const { root, given } = await store({ io })
    const path = join(root, "growing.log")
    await writeFile(path, "x")
    await expect(given.give("sess-a", { path })).rejects.toThrow(/over 1 GB/)
    expect(given.listing().files).toEqual([])
    expect(await readdir(join(root, "given"))).toEqual([])
  })

  test("refuses a relative path and asks for an absolute one", async () => {
    const { given } = await store()
    await expect(given.give("sess-a", { path: "out/sheet.xlsx" })).rejects.toThrow(/absolute path/i)
  })

  test("stages a copy at once, so a later edit or removal of the original does not matter", async () => {
    const { root, given } = await store()
    const path = join(root, "paraquat-poc-summary.xlsx")
    await writeFile(path, "first bytes")
    const receipt = await given.give("sess-a", { path, label: "POC summary" })
    expect(receipt).toEqual({ id: "give-1", name: "paraquat-poc-summary.xlsx", bytes: 11 })
    await writeFile(path, "changed later")
    await rm(path)
    expect(new TextDecoder().decode(await given.read("give-1", 0, 100))).toBe("first bytes")
    expect(given.listing()).toEqual({ revision: 1, files: [
      { id: "give-1", name: "paraquat-poc-summary.xlsx", bytes: 11, session: "sess-a", callsign: "callsign-of-sess-a", label: "POC summary", at: 1_000 },
    ] })
  })

  test("a wait answers at once when the listing moved past the caller, and on the next give otherwise", async () => {
    const { root, given, fireAll } = await store()
    expect((await given.awaitChange(-1, 10_000)).revision).toBe(0)
    const waiting = given.awaitChange(0, 10_000)
    const path = join(root, "a.csv")
    await writeFile(path, "a,b")
    await given.give("sess-a", { path })
    expect((await waiting).files.map((file) => file.name)).toEqual(["a.csv"])
    const quiet = given.awaitChange(1, 10_000)
    fireAll()
    expect((await quiet).revision).toBe(1)
  })

  test("a stopped wait answers at once with the listing and leaves nothing waiting", async () => {
    const { root, given, armed } = await store()
    const stop = new AbortController()
    const waiting = given.awaitChange(0, 10_000, stop.signal)
    expect(armed()).toBe(1)
    stop.abort()
    expect(await waiting).toEqual({ revision: 0, files: [] })
    expect(armed()).toBe(0)
    const path = join(root, "a.csv")
    await writeFile(path, "a,b")
    await given.give("sess-a", { path })
    expect(armed()).toBe(0)
  })

  test("a wait already stopped answers at once without arming a timer", async () => {
    const { given, armed } = await store()
    const stop = new AbortController()
    stop.abort()
    expect(await given.awaitChange(0, 10_000, stop.signal)).toEqual({ revision: 0, files: [] })
    expect(armed()).toBe(0)
  })

  test("reads past the end are refused and a read is bounded to the file", async () => {
    const { root, given } = await store()
    const path = join(root, "a.txt")
    await writeFile(path, "0123456789")
    await given.give("sess-a", { path })
    expect(new TextDecoder().decode(await given.read("give-1", 8, 100))).toBe("89")
    await expect(given.read("give-1", 11, 4)).rejects.toThrow(/past the end/)
    await expect(given.read("give-9", 0, 4)).rejects.toThrow(/no longer/)
  })

  test("archiving a session discards its staged copies and keeps the others'", async () => {
    const { root, given, live } = await store()
    const path = join(root, "a.txt")
    await writeFile(path, "a")
    await given.give("sess-a", { path })
    await given.give("sess-b", { path })
    live.delete("sess-a")
    await given.reconcile(live)
    expect(given.listing().files.map((file) => file.session)).toEqual(["sess-b"])
    expect(given.listing().revision).toBe(3)
    expect((await readdir(join(root, "given"))).filter((name) => name.startsWith("give-"))).toEqual(["give-2"])
    await expect(given.read("give-1", 0, 1)).rejects.toThrow(/no longer/)
  })

  test("staged gives survive a restart of the daemon", async () => {
    const { root, given } = await store()
    const path = join(root, "a.txt")
    await writeFile(path, "kept")
    await given.give("sess-a", { path })
    const again = createGivenFiles({
      directory: join(root, "given"), io: nodeGivenFilesIo, now: () => 2_000, randomId: () => "unused",
      timers: heldTimers().timers, callsignOf: () => "x",
    })
    await again.start()
    expect(again.listing().revision).toBe(1)
    expect(new TextDecoder().decode(await again.read("give-1", 0, 4))).toBe("kept")
    expect(JSON.parse(await readFile(join(root, "given", "given.json"), "utf8")).revision).toBe(1)
  })
})
