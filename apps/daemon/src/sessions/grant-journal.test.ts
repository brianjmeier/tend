import { testIds } from "../test-support/ids"
import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { lstat, mkdir, readdir, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { canonicalJson } from "../../../../packages/tend/src/canonical-json"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal, type GrantJournal } from "./grant-journal"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []
const setup = async () => {
  const directory = await temporary.create("tend-grant-journal-")
  directories.push(directory)
  return join(directory, "journal.json")
}
const callFiles = async (path: string) => (await readdir(`${path}.calls`)).sort().map((name) => join(`${path}.calls`, name))
const hashOf = (input: unknown): string => createHash("sha256").update(canonicalJson(input)).digest("hex")
const unsyncedWrite: typeof writeOwnerFile = (path, contents, mode) => writeFile(path, contents, { mode })
const admission = (input: unknown = {}) => ({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input, at: "instant" })
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))) })

test("admits durably before returning and finishes calls in serialized order", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  const input = { answer: "yes", labels: ["opaque"] }
  const admitted = await journal.admit({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input, at: "2026-09-27T12:00:00.000Z" })
  input.labels.push("mutated")
  const [callFile] = await callFiles(path)
  expect(JSON.parse(await Bun.file(callFile!).text()).outcome).toBe("admitted")
  expect((await lstat(`${path}.calls`)).mode & 0o777).toBe(0o700)
  expect((await lstat(callFile!)).mode & 0o777).toBe(0o600)
  const finished = journal.finish(admitted.id, "succeeded", null)
  const listed = journal.list()
  await finished
  expect(await listed).toMatchObject([{ id: "call-1", grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: { answer: "yes", labels: ["opaque"] }, outcome: "succeeded" }])
  expect(await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).toMatchObject([{ outcome: "succeeded" }])
})

test("records the person's own call by its input's digest, beside the grant calls, outside every issuer's page", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  journal.indexIssuers(() => ({ issuer: "day", epoch: "one" }))
  const person = await journal.admitPerson({ operation: "actions.prs.close", input: { pr: 12, confirmed: true }, at: "2026-10-01T09:00:00.000Z" })
  await journal.admit(admission({ pr: 12, confirmed: true }))
  await journal.finish(person.id, "succeeded", null)
  const listed = await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()
  expect(listed[0]).toEqual({ id: "call-1", by: "person", operation: "actions.prs.close", inputHash: expect.stringMatching(/^[0-9a-f]{64}$/), at: "2026-10-01T09:00:00.000Z", outcome: "succeeded", answer: null })
  expect(listed[1]).toMatchObject({ id: "call-2", grantId: "g", outcome: "unknown" })
  expect((await journal.issuerPage("day", undefined, 10)).calls.map((call) => call.id)).toEqual(["call-2"])
})

test("pages the calls made to one station's own actions — the person's and agents' — in admission order, and only those", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  await journal.admitPerson({ operation: "actions.prs.close", input: { pr: 1 }, at: "a" })
  await journal.admit({ ...admission({ pr: 2 }), operation: "actions.prs.close" })
  await journal.admit({ ...admission(), operation: "actions.workers.answer" })
  await journal.admit({ ...admission(), operation: "sessions.send" })
  await journal.admitPerson({ operation: "actions.prs.mute", input: { pr: 3 }, at: "b" })
  const first = await journal.stationPage("prs", undefined, 2)
  expect(first.calls.map((call) => call.id)).toEqual(["call-1", "call-2"])
  const rest = await journal.stationPage("prs", first.next!, 2)
  expect(rest).toMatchObject({ calls: [{ id: "call-5", operation: "actions.prs.mute" }], next: null })
  expect((await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).stationPage("workers", undefined, 10)).calls.map((call) => call.id)).toEqual(["call-3"])
  await expect(journal.stationPage("workers", "call-1", 10)).rejects.toThrow("unknown station-call cursor")
})

test("restart durably turns unfinished admissions into unknown", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "call-1" })
  await journal.admit({ grantId: "g", sessionId: "agent", operation: "prompt", resource: "worker", input: { text: "opaque" }, at: "instant" })
  const [file] = await callFiles(path)
  await writeFile(`${file}.01234567-89ab-cdef-0123-456789abcdef.tmp`, "uncommitted", { mode: 0o600 })
  const restarted = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect(await restarted.list()).toMatchObject([{ outcome: "unknown" }])
  expect(JSON.parse(await Bun.file((await callFiles(path))[0]!).text()).outcome).toBe("unknown")
})

test("uncertain durable write fences later admissions", async () => {
  const path = await setup()
  let fail = true
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "call-1", write: async (target, contents, mode) => {
    if (fail) { fail = false; await writeOwnerFile(target, contents, mode); throw new OwnerFileCommitUncertainError(target, new Error("directory sync failed")) }
    await writeOwnerFile(target, contents, mode)
  } })
  const admission = { grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: {}, at: "instant" }
  await expect(journal.admit(admission)).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  await expect(journal.admit(admission)).rejects.toThrow()
  await expect(journal.list()).rejects.toThrow("invalid or unsafe")
  expect(await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).toMatchObject([{ outcome: "unknown" }])
})

test("a transient durable write failure does not fence later admissions", async () => {
  const path = await setup()
  let fail = true
  let next = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++next}`, write: async (target, contents, mode) => {
    if (fail) { fail = false; throw new Error("ENOSPC: no space left on device, write") }
    await writeOwnerFile(target, contents, mode)
  } })
  const input = { grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: {}, at: "instant" }

  await expect(journal.admit(input)).rejects.toThrow("no space left on device")
  expect(await journal.list()).toEqual([])
  const admitted = await journal.admit(input)
  await journal.finish(admitted.id, "succeeded", null)

  expect(await journal.list()).toMatchObject([{ id: "call-2", outcome: "succeeded" }])
})

test("admits a 100 KiB input, keeps a bounded record of it, and still hashes the real input", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  const input = { blocks: [{ html: "x".repeat(50 * 1024) }, { html: "y".repeat(50 * 1024) }] }
  const call = await journal.admit(admission(input))
  expect(call.inputHash).toBe(hashOf(input))
  expect(Buffer.byteLength(JSON.stringify(call.input), "utf8")).toBeLessThan(2 * 1024)
  expect(call.input).toMatchObject({ bytes: Buffer.byteLength(JSON.stringify(input), "utf8") })
  await journal.finish(call.id, "succeeded", null)
  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect(await reopened.list()).toEqual([{ ...call, outcome: "succeeded" }])
})

test("a journal written before input hashes were kept still loads, hashing its input", async () => {
  const path = await setup()
  const older = { id: "older-1", grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: { n: 1 }, at: "instant", outcome: "succeeded" as const }
  await mkdir(`${path}.calls`, { mode: 0o700 })
  await writeOwnerFile(join(`${path}.calls`, `${"0".repeat(16)}-${createHash("sha256").update(older.id).digest("hex")}.json`), JSON.stringify(older), 0o600)
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect(await journal.list()).toEqual([{ ...older, inputHash: hashOf({ n: 1 }), answer: null }])
})

test("refuses an input that is not JSON and says so, and keeps the unsafe-document refusal", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  await expect(journal.admit(admission({ big: 1n }))).rejects.toThrow("input cannot be written as JSON")
  await writeFile(path, " ".repeat(1024 * 1024 + 1), { mode: 0o600 })
  await expect(openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).rejects.toThrow()
})

test("retains more than 2,000 calls and recovers an unfinished call beyond the old ceiling", async () => {
  const path = await setup()
  let next = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++next}`, write: unsyncedWrite })
  for (let index = 0; index < 2_000; index++) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", null)
  }
  await journal.admit(admission({ index: 2_000 }))
  const restarted = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++next}`, write: unsyncedWrite })
  const calls = await restarted.list()
  expect(calls).toHaveLength(2_001)
  expect(calls[0]).toMatchObject({ id: "call-1", outcome: "succeeded" })
  expect(calls[2_000]).toMatchObject({ id: "call-2001", outcome: "unknown" })
  const later = await restarted.admit(admission({ index: 2_001 }))
  await restarted.finish(later.id, "succeeded", null)
  expect(await restarted.list()).toHaveLength(2_002)
})

test("retains more than 1 MiB across calls and reads it after restart", async () => {
  const path = await setup()
  let next = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++next}` })
  for (let index = 0; index < 75; index++) {
    const call = await journal.admit(admission({ index, body: "x".repeat(15_000) }))
    await journal.finish(call.id, "succeeded", null)
  }
  const restarted = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect(await restarted.list()).toHaveLength(75)
  expect((await restarted.list())[74]).toMatchObject({ id: "call-75", outcome: "succeeded" })
})

test("reads existing single-file journals and appends without rewriting them", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "succeeded" }
  const original = JSON.stringify({ version: 1, calls: [oldCall] })
  await writeFile(path, original, { mode: 0o600 })
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "new" })
  const call = await journal.admit(admission({ new: true }))
  await journal.finish(call.id, "succeeded", null)
  expect(await Bun.file(path).text()).toBe(original)
  expect((await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).map((entry) => entry.id)).toEqual(["old", "new"])
})

test("recovers an unfinished call in an existing single-file journal", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "admitted" }
  await writeFile(path, JSON.stringify({ version: 1, calls: [oldCall] }), { mode: 0o600 })
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect(await journal.list()).toMatchObject([{ id: "old", outcome: "unknown" }])
  expect(JSON.parse(await Bun.file(path).text()).calls[0].outcome).toBe("unknown")
})

test("rejects a duplicate invocation id across old and new storage", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "succeeded" }
  await writeFile(path, JSON.stringify({ version: 1, calls: [oldCall] }), { mode: 0o600 })
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "old" })
  await expect(journal.admit(admission())).rejects.toThrow("must be fresh")

  const next = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "new" })
  await next.admit(admission())
  await writeFile(path, JSON.stringify({ version: 1, calls: [{ ...oldCall, id: "new" }] }), { mode: 0o600 })
  await expect(openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).rejects.toThrow("invalid or unsafe")
})

test("a reviewed call keeps its verdict beside the call, and a refusal is recorded as refused at once", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  const allowed = await journal.admit({ ...admission({ body: "hello" }), review: { verdict: "allowed" } })
  await journal.finish(allowed.id, "succeeded", null)
  const refused = await journal.admit({ ...admission({ body: "merge it" }), review: { verdict: "refused", reason: "Merging is the person's call." } }, "refused")
  expect(refused.outcome).toBe("refused")
  await expect(journal.finish(refused.id, "succeeded", null)).rejects.toThrow("not unfinished")
  await journal.admit({ ...admission(), review: { verdict: "failed", reason: "The review did not answer within 2 minutes." } }, "refused")
  await expect(journal.admit({ ...admission(), review: { verdict: "refused" } } as never, "refused")).rejects.toThrow("review is malformed")
  expect(await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).toMatchObject([
    { id: "call-1", outcome: "succeeded", review: { verdict: "allowed" } },
    { id: "call-2", outcome: "refused", review: { verdict: "refused", reason: "Merging is the person's call." } },
    { id: "call-3", outcome: "refused", review: { verdict: "failed" } },
  ])
})

test("keeps Tend's answer with each finished call, and a refused admission answers with the review's reason", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  const pushed = await journal.admit(admission({ pr: 3820 }))
  await journal.finish(pushed.id, "unknown", "#3820 is an ADR: its Push is your own, from its desk.")
  const pressed = await journal.admitPerson({ operation: "actions.prs.choose", input: { pr: 3820, option: 0 }, at: "b" })
  await journal.finish(pressed.id, "succeeded", "{\"chosen\":0}")
  await journal.admit({ ...admission(), review: { verdict: "refused", reason: "Merging is the person's call." } }, "refused")
  await journal.admit(admission())
  expect((await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).map((call) => call.answer)).toEqual([
    "#3820 is an ADR: its Push is your own, from its desk.",
    "{\"chosen\":0}",
    "Merging is the person's call.",
    null,
  ])
})

test("a call recorded before answers were kept opens with no answer", async () => {
  const path = await setup()
  await writeFile(path, JSON.stringify({ version: 1, calls: [{ ...admission(), id: "old", outcome: "succeeded" }] }), { mode: 0o600 })
  expect(await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list()).toMatchObject([{ id: "old", answer: null }])
})

test("an answer longer than the journal keeps is cut to its first 2,000 characters", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "call-1" })
  const call = await journal.admit(admission())
  await journal.finish(call.id, "succeeded", "y".repeat(5_000))
  expect((await journal.list())[0]!.answer).toHaveLength(2_000)
})

test("reads one session's latest calls, oldest first", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}` })
  for (const sessionId of ["a", "b", "a", "a", "b", "a"]) await journal.admit({ ...admission(), sessionId })
  await journal.admitPerson({ operation: "actions.prs.choose", input: {}, at: "x" })
  await journal.admitPerson({ operation: "actions.prs.close", input: {}, at: "y" })
  expect((await journal.sessionTail("a", 3)).map((call) => call.id)).toEqual(["call-3", "call-4", "call-6"])
  expect((await journal.sessionTail("nobody", 3))).toEqual([])
  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  expect((await reopened.sessionTail("b", 5)).map((call) => call.id)).toEqual(["call-2", "call-5"])
})

test("answers live beside the calls, so a call file stays exactly the shape an older build reads", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => "call-1" })
  const call = await journal.admit(admission())
  await journal.finish(call.id, "unknown", "Not while the person is away.")
  const [file] = await callFiles(path)
  expect(Object.keys(JSON.parse(await Bun.file(file!).text())).sort()).toEqual(["at", "grantId", "id", "input", "operation", "outcome", "resource", "sessionId"])
  expect((await lstat(`${path}.answers`)).mode & 0o777).toBe(0o700)
  expect((await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })).list())[0]!.answer).toBe("Not while the person is away.")
})

const journalFiles = async (path: string): Promise<number> => {
  const directory = dirname(path)
  const names = await readdir(directory)
  const inside = await Promise.all(names.filter((name) => name.endsWith(".calls") || name.endsWith(".answers")).map(async (name) => (await readdir(join(directory, name))).length))
  return names.filter((name) => !name.endsWith(".calls") && !name.endsWith(".answers")).length + inside.reduce((sum, count) => sum + count, 0)
}
const issuerOf = (grantId: string) => ({ issuer: grantId.startsWith("p") ? "prs" : "workers", epoch: grantId })
const record = async (journal: GrantJournal, count: number): Promise<void> => {
  const running = await journal.admit({ ...admission({ running: true }), grantId: "w-running", operation: "actions.workers.answer" })
  for (let index = 0; index < count; index += 1) {
    const sessionId = ["a", "b", "c"][index % 3]!
    if (index % 7 === 0) {
      const person = await journal.admitPerson({ operation: "actions.prs.close", input: { index }, at: `t${index}` })
      await journal.finish(person.id, "succeeded", `{"closed":${index}}`)
    }
    if (index % 5 === 0) {
      await journal.admit({ ...admission({ index }), sessionId, grantId: `p-${index % 4}`, operation: "actions.prs.merge", review: { verdict: "refused", reason: `refused ${index}` } }, "refused")
    } else {
      const prs = index % 2 === 0
      const call = await journal.admit({ ...admission({ index }), sessionId, grantId: `${prs ? "p" : "w"}-${index % 4}`, operation: prs ? "actions.prs.merge" : "sessions.send" })
      const failed = index % 3 === 0
      await journal.finish(call.id, failed ? "unknown" : "succeeded", failed ? `failed ${index}` : null)
    }
  }
  await journal.finish(running.id, "succeeded", "done at last")
}
const pages = async <T extends { id: string }>(read: (after: string | undefined) => Promise<{ calls: T[]; next: string | null }>): Promise<T[]> => {
  const all: T[] = []
  let after: string | undefined
  let more = true
  while (more) {
    const page = await read(after)
    all.push(...page.calls)
    more = page.next !== null
    after = page.next ?? undefined
  }
  return all
}
const readers = async (journal: GrantJournal) => ({
  list: await journal.list(),
  workers: await pages((after) => journal.issuerPage("workers", after, 4)),
  prs: await pages((after) => journal.issuerPage("prs", after, 4)),
  prsStation: await pages((after) => journal.stationPage("prs", after, 4)),
  workersStation: await pages((after) => journal.stationPage("workers", after, 4)),
  tails: await Promise.all(["a", "b", "c", "nobody"].map((sessionId) => journal.sessionTail(sessionId, 5))),
  references: ["p-0", "p-1", "p-2", "p-3", "w-0", "w-1", "w-2", "w-3", "w-running", "gone"].map((grantId) => journal.references(grantId)),
})
const opened = async (path: string, compactAt: number, prefix: string): Promise<GrantJournal> => {
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `${prefix}-${++n}`, compactAt })
  journal.indexIssuers(issuerOf)
  return journal
}

test("a compacted journal answers every reader as the uncompacted one does, before and after a restart", async () => {
  const whole = await setup()
  const compacted = await setup()
  const kept = await opened(whole, Number.MAX_SAFE_INTEGER, "call")
  const folding = await opened(compacted, 8, "call")
  await record(kept, 60)
  await record(folding, 60)
  expect((await callFiles(compacted)).length).toBeLessThan(8)
  const expected = await readers(kept)
  expect(expected.list.some((call) => call.answer === "done at last")).toBe(true)
  expect(await readers(folding)).toEqual(expected)
  expect(await readers(await opened(compacted, 8, "call"))).toEqual(expected)
  expect(await readers(await opened(whole, Number.MAX_SAFE_INTEGER, "call"))).toEqual(expected)
})

test("opening a large per-call journal compacts it once, and a boot then reads a bounded number of files", async () => {
  const path = await setup()
  await record(await opened(path, Number.MAX_SAFE_INTEGER, "call"), 500)
  const before = await readers(await opened(path, Number.MAX_SAFE_INTEGER, "call"))
  expect(await journalFiles(path)).toBeGreaterThan(500)

  const migrated = await opened(path, 256, "later")

  expect(await readers(migrated)).toEqual(before)
  expect(await journalFiles(path)).toBe(1)
  await record(migrated, 400)
  expect(await journalFiles(path)).toBeLessThan(2 * 256)
  expect((await readers(await opened(path, 256, "call"))).list).toEqual((await readers(migrated)).list)
})

test("the journal keeps its newest calls and every running one when it compacts, and pages and answers stay whole", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, keptCalls: 20, compactAt: 10 })
  journal.indexIssuers((grantId) => ({ issuer: "workers", epoch: grantId }))
  const running = await journal.admit({ ...admission({ running: true }), grantId: "grant-running" })
  for (let index = 0; index < 59; index += 1) {
    const call = await journal.admit({ ...admission({ index }), grantId: `grant-${index}` })
    await journal.finish(call.id, "succeeded", `answer ${index}`)
  }
  expect(journal.references("grant-0")).toBe(false)
  expect(journal.references("grant-58")).toBe(true)
  expect(journal.references("grant-running")).toBe(true)
  await journal.finish(running.id, "succeeded", "the running answer")
  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, keptCalls: 20, compactAt: 10 })
  reopened.indexIssuers((grantId) => ({ issuer: "workers", epoch: grantId }))
  for (const held of [journal, reopened]) {
    const listed = await held.list()
    const answers = listed.slice(1).map((call) => call.answer)
    expect(listed[0]).toMatchObject({ id: running.id, outcome: "succeeded", answer: "the running answer" })
    expect(answers).toEqual(Array.from({ length: answers.length }, (_, index) => `answer ${59 - answers.length + index}`))
    expect(answers.length).toBeLessThan(20 + 10)
    expect((await held.issuerPage("workers", undefined, 1)).calls.map((call) => call.id)).toEqual([running.id])
    expect((await held.sessionTail("agent", 1)).map((call) => call.answer)).toEqual(["answer 58"])
  }
})

test("a compaction whose history write fails restores the calls and keeps admitting", async () => {
  const path = await setup()
  let n = 0
  let isFailing = true
  const reports: string[] = []
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 10, report: (message) => { reports.push(message) }, write: async (target, text, mode) => {
    if (isFailing && target.endsWith(".history")) throw new Error("disk went away")
    await writeOwnerFile(target, text, mode)
  } })
  for (let index = 0; index < 10; index += 1) await journal.admit(admission({ index }))
  expect(reports).toEqual(["[tend] the grant-call journal could not be compacted; it keeps every call and tries again:"])
  expect(await callFiles(path)).toHaveLength(10)
  isFailing = false
  const later = await journal.admit(admission({ index: "later" }))
  await journal.finish(later.id, "succeeded", null)
  expect(existsSync(`${path}.calls`)).toBe(false)
  expect((await journal.list()).map((call) => call.id)).toEqual(Array.from({ length: 11 }, (_, index) => `call-${index + 1}`))
})

test.each([true, false])("a compaction cut off around its history write (history written: %p) opens to the same calls", async (written) => {
  const path = await setup()
  let n = 0
  let isCrashing = true
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 10, write: async (target, text, mode) => {
    if (isCrashing && target.endsWith(".history")) {
      isCrashing = false
      if (written) await writeOwnerFile(target, text, mode)
      throw new OwnerFileCommitUncertainError(target, new Error("power lost"))
    }
    await writeOwnerFile(target, text, mode)
  } })
  for (let index = 0; index < 9; index += 1) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", `answer ${index}`)
  }
  const before = await journal.list()
  await expect(journal.admit(admission({ index: 9 }))).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  await expect(journal.list()).rejects.toThrow("invalid or unsafe")

  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: Number.MAX_SAFE_INTEGER })

  expect(await reopened.list()).toEqual([...before, { ...admission({ index: 9 }), inputHash: hashOf({ index: 9 }), id: "call-10", outcome: "unknown", answer: null }])
  expect(existsSync(`${path}.calls.compacting`)).toBe(false)
  expect(existsSync(`${path}.history`)).toBe(written)
})

test("a folded call whose grant is gone opens and leaves only its issuer's page, while a recent one still refuses", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 4 })
  journal.indexIssuers(issuerOf)
  for (const grantId of ["w-gone", "w-kept", "w-kept", "w-kept"]) await journal.admit({ ...admission(), grantId })
  await journal.admit({ ...admission(), grantId: "w-recent" })
  const withoutGone = (grantId: string) => (grantId === "w-gone" ? undefined : issuerOf(grantId))

  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `later-${++n}`, compactAt: Number.MAX_SAFE_INTEGER })
  reopened.indexIssuers(withoutGone)

  expect((await reopened.list()).map((call) => ("grantId" in call ? call.grantId : call.id))).toEqual(["w-gone", "w-kept", "w-kept", "w-kept", "w-recent"])
  expect((await reopened.issuerPage("workers", undefined, 10)).calls.map((call) => call.grantId)).toEqual(["w-kept", "w-kept", "w-kept", "w-recent"])
  expect(reopened.references("w-gone")).toBe(true)
  const strict = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `strict-${++n}`, compactAt: Number.MAX_SAFE_INTEGER })
  expect(() => strict.indexIssuers((grantId) => (grantId === "w-recent" ? undefined : issuerOf(grantId))))
    .toThrow("references a missing grant: w-recent")
})

test("a running call folded into a full history still finishes with the longest answer, and the journal reopens", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 921 })
  const running = await journal.admit(admission({ running: true }))
  for (let index = 0; index < 400; index += 1) await journal.admit(admission({ index, pad: "y".repeat(2_000) }), "refused")
  for (let index = 0; index < 520; index += 1) await journal.admit(admission({ index, pad: "x".repeat(15_000) }), "refused")
  expect(existsSync(`${path}.calls`)).toBe(false)
  const answer = "\u0000".repeat(2_000)

  await journal.finish(running.id, "succeeded", answer)

  expect((await lstat(`${path}.history`)).size).toBeLessThanOrEqual(8 * 1024 * 1024)
  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `later-${++n}`, compactAt: 921 })
  expect((await reopened.list())[0]).toMatchObject({ id: running.id, outcome: "succeeded", answer })
})

test("a compaction cut off before its history, then calls made by an older build, opens to every call", async () => {
  const path = await setup()
  let n = 0
  let isCrashing = true
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 10, write: async (target, text, mode) => {
    if (isCrashing && target.endsWith(".history")) {
      isCrashing = false
      throw new OwnerFileCommitUncertainError(target, new Error("power lost"))
    }
    await writeOwnerFile(target, text, mode)
  } })
  for (let index = 0; index < 9; index += 1) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", `answer ${index}`)
  }
  const before = await journal.list()
  await expect(journal.admit(admission({ index: 9 }))).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  const older = { ...admission({ index: "older" }), id: "older-1", outcome: "succeeded" as const }
  await mkdir(`${path}.calls`, { mode: 0o700 })
  await writeOwnerFile(join(`${path}.calls`, `${"0".repeat(16)}-${createHash("sha256").update(older.id).digest("hex")}.json`), JSON.stringify(older), 0o600)

  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: Number.MAX_SAFE_INTEGER })

  const expected = [...before, { ...admission({ index: 9 }), inputHash: hashOf({ index: 9 }), id: "call-10", outcome: "unknown" as const, answer: null }, { ...older, inputHash: hashOf({ index: "older" }), answer: null }]
  expect(await reopened.list()).toEqual(expected)
  expect(existsSync(`${path}.calls.compacting`)).toBe(false)
  expect(await (await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `again-${++n}`, compactAt: Number.MAX_SAFE_INTEGER })).list()).toEqual(expected)
})

test("a preview cuts on whole characters within its byte budget", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path })
  const emoji = await journal.admit(admission({ text: "a".repeat(1000) + "😀".repeat(40) + "z".repeat(20 * 1024) }))
  const cjk = await journal.admit(admission({ text: "字".repeat(20 * 1024) }))
  for (const call of [emoji, cjk]) {
    const preview = (call.input as { preview: string }).preview
    expect(Buffer.byteLength(preview, "utf8")).toBeLessThanOrEqual(1024)
    expect(new TextDecoder().decode(new TextEncoder().encode(preview))).toBe(preview)
  }
  expect((emoji.input as { preview: string }).preview).toBe("{\"text\":\"" + "a".repeat(1000) + "😀".repeat(3))
})

test("the worst call and a full history of large calls always write and reload", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `call-${++n}`, compactAt: 16 })
  const label = "l".repeat(256)
  const worst = { grantId: label, sessionId: label, operation: label, resource: label, at: label, input: "x".repeat(16 * 1024 - 2), review: { verdict: "refused" as const, reason: "\u0001".repeat(2_000) } }
  for (let index = 0; index < 400; index++) {
    await journal.admit(worst, "refused")
  }
  const reopened = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path, id: () => `again-${++n}`, compactAt: 16 })
  expect((await reopened.list()).length).toBeGreaterThan(0)
})
