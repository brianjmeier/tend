import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync, closeSync, fstatSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { mailboxFiles, mailboxOf, type MailboxFile } from "./mailbox"

const NOW = Date.parse("2026-10-29T18:13:00.000Z")

const fixture = () => {
  let saved: string | null = null
  let next = 0
  let failure: Error | null = null
  const asides = new Map<string, string>()
  const lines: string[] = []
  const file: MailboxFile = {
    read: async () => { if (failure !== null) throw failure; return saved },
    write: async (_path, text) => { if (failure !== null) throw failure; saved = text },
    moveAside: async (_path, to) => { asides.set(to, saved!); saved = null },
  }
  const io = { file, next: () => `report-${++next}`, log: (line: string) => { lines.push(line) }, now: () => NOW }
  return { mailbox: () => mailboxOf<{ head: string }>("reports.json", io), corrupt: (text: string) => { saved = text }, saved: () => saved, fail: (error: Error | null) => { failure = error }, asides, lines }
}

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const onDisk = () => {
  const root = mkdtempSync(join(tmpdir(), "mailbox-"))
  roots.push(root)
  const path = join(root, "backlog.reports.json")
  let next = 0
  const lines: string[] = []
  return { root, path, lines, mailbox: () => mailboxOf<{ head: string }>(path, { file: mailboxFiles, next: () => `report-${++next}`, log: (line) => { lines.push(line) }, now: () => NOW }) }
}

describe("durable report mailbox", () => {
  test("an unacknowledged report replays after restart and a known acknowledgement removes only its envelope", async () => {
    const setup = fixture()
    await setup.mailbox().file("one", { head: "a" })
    await setup.mailbox().file("two", { head: "b" })
    const reloaded = setup.mailbox()
    const pending = await reloaded.peek("one")
    expect(pending).toEqual({ id: "report-1", report: { head: "a" } })
    await reloaded.ack(pending!.id)
    expect(await setup.mailbox().peek("one")).toBeNull()
    expect(await setup.mailbox().take("two")).toEqual({ head: "b" })
  })

  test("a mailbox of valid JSON followed by NUL bytes, as a kill mid-write leaves it, is read as its entries and said repaired once", async () => {
    const setup = fixture()
    await setup.mailbox().file("worker", { head: "a" })
    setup.corrupt(`${setup.saved()}${"\0".repeat(10790)}`)
    const pending = await setup.mailbox().peek("worker")
    expect(pending).toEqual({ id: "report-1", report: { head: "a" } })
    await setup.mailbox().ack(pending!.id)
    expect(JSON.parse(setup.saved()!)).toEqual([])
    expect(setup.lines).toEqual([expect.stringContaining("reports.json")])
    expect(setup.lines[0]).toContain("repaired")
  })

  test("an unparseable mailbox is moved aside under a dated name, the refusal names the file and the byte, and the next call works on an empty one", async () => {
    const setup = fixture()
    setup.corrupt('[{"session":"w","report":{}}, nope]')
    const refusal = setup.mailbox().peek("worker")
    await expect(refusal).rejects.toThrow("reports.json")
    await expect(setup.mailbox().peek("worker")).resolves.toBeNull()
    expect([...setup.asides]).toEqual([["reports.json.unreadable-2026-10-29T18-13-00-000Z", '[{"session":"w","report":{}}, nope]']])
    expect(setup.lines).toEqual([expect.stringContaining("reports.json.unreadable-2026-10-29T18-13-00-000Z")])
    expect(setup.lines[0]).toContain("byte 30")
    await setup.mailbox().file("worker", { head: "a" })
    expect(await setup.mailbox().take("worker")).toEqual({ head: "a" })
  })

  test("JSON that is not a mailbox is moved aside the same way, not left to refuse every call", async () => {
    const setup = fixture()
    setup.corrupt('{"not":"a list"}')
    await expect(setup.mailbox().take("worker")).rejects.toThrow("reports.json")
    expect(setup.asides.size).toBe(1)
    expect(await setup.mailbox().take("worker")).toBeNull()
  })

  test("a failed read leaves the report available on retry", async () => {
    const setup = fixture()
    await setup.mailbox().file("worker", { head: "a" })
    setup.fail(new Error("read refused"))
    await expect(setup.mailbox().peek("worker")).rejects.toThrow("read refused")
    setup.fail(null)
    expect(await setup.mailbox().peek("worker")).toEqual({ id: "report-1", report: { head: "a" } })
  })

  test("a repeated injected ID refuses a second file without losing the first", async () => {
    let saved: string | null = null
    const file: MailboxFile = { read: async () => saved, write: async (_path, text) => { saved = text }, moveAside: async () => {} }
    const mailbox = mailboxOf<{ head: string }>("reports.json", { file, next: () => "same", log: () => {}, now: () => NOW })
    await mailbox.file("worker", { head: "a" })
    await expect(mailbox.file("worker", { head: "b" })).rejects.toThrow("unique ID")
    expect(await mailbox.peek("worker")).toEqual({ id: "same", report: { head: "a" } })
  })

  test("a migrated envelope receives an injected durable ID before it can be acknowledged", async () => {
    const setup = fixture()
    setup.corrupt(JSON.stringify([{ session: "worker", report: { head: "old" } }]))
    const reloaded = setup.mailbox()
    const pending = await reloaded.peek("worker")
    expect(pending).toEqual({ id: "report-1", report: { head: "old" } })
    expect(await setup.mailbox().peek("worker")).toEqual(pending)
    await setup.mailbox().ack(pending!.id)
    expect(await setup.mailbox().peek("worker")).toBeNull()
  })

  test("a shorter mailbox is never written over a longer one in place: a reader holding the old file still reads it whole, with no NUL bytes", async () => {
    const disk = onDisk()
    const mailbox = disk.mailbox()
    for (const head of ["a".repeat(500), "b".repeat(500), "c".repeat(500)]) await mailbox.file(`w-${head[0]}`, { head })
    const held = openSync(disk.path, "r")
    const before = readFileSync(disk.path, "utf8")
    await mailbox.take("w-a")
    await mailbox.take("w-b")
    const length = fstatSync(held).size
    const buffer = Buffer.alloc(length)
    readSync(held, buffer, 0, length, 0)
    closeSync(held)
    expect(buffer.toString("utf8")).toBe(before)
    expect(readFileSync(disk.path, "utf8")).not.toContain("\0")
    expect(await disk.mailbox().peek("w-c")).toEqual({ id: "report-3", report: { head: "c".repeat(500) } })
  })

  test("a write killed between its temporary file and the rename leaves the previous mailbox intact", async () => {
    const disk = onDisk()
    await disk.mailbox().file("worker", { head: "a" })
    writeFileSync(`${disk.path}.tmp-killed`, '[{"id":"report-9","session":"wor')
    expect(await disk.mailbox().peek("worker")).toEqual({ id: "report-1", report: { head: "a" } })
    expect(disk.lines).toEqual([])
  })

  test("on disk, a NUL-padded mailbox settles and an unparseable one is moved aside beside it", async () => {
    const disk = onDisk()
    await disk.mailbox().file("worker", { head: "a" })
    writeFileSync(disk.path, `${readFileSync(disk.path, "utf8")}${"\0".repeat(64)}`)
    expect(await disk.mailbox().take("worker")).toEqual({ head: "a" })
    writeFileSync(disk.path, "\0garbage")
    await expect(disk.mailbox().peek("worker")).rejects.toThrow(disk.path)
    expect(readFileSync(`${disk.path}.unreadable-2026-10-29T18-13-00-000Z`, "utf8")).toBe("\0garbage")
    expect(await disk.mailbox().peek("worker")).toBeNull()
  })
})
