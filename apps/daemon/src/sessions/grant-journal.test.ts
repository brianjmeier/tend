import { testIds } from "../test-support/ids"
import { afterEach, expect, test } from "bun:test"
import { lstat, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { openGrantJournal } from "./grant-journal"

const RETAINED_CALLS = 20

const directories: string[] = []
const setup = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-grant-journal-"))
  directories.push(directory)
  return join(directory, "journal.json")
}
const callFiles = async (path: string) => (await readdir(`${path}.calls`)).sort().map((name) => join(`${path}.calls`, name))
const admission = (input: unknown = {}) => ({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input, at: "instant" })
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))) })

test("admits durably before returning and finishes calls in serialized order", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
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
  expect(await (await openGrantJournal({ id: testIds(0), path })).list()).toMatchObject([{ outcome: "succeeded" }])
})

test("records the person's own call by its input's digest, beside the grant calls, outside every issuer's page", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  journal.indexIssuers(() => ({ issuer: "day", epoch: "one" }))
  const person = await journal.admitPerson({ operation: "actions.prs.close", input: { pr: 12, confirmed: true }, at: "2026-10-01T09:00:00.000Z" })
  await journal.admit(admission({ pr: 12, confirmed: true }))
  await journal.finish(person.id, "succeeded", null)
  const listed = await (await openGrantJournal({ id: testIds(0), path })).list()
  expect(listed[0]).toEqual({ id: "call-1", by: "person", operation: "actions.prs.close", inputHash: expect.stringMatching(/^[0-9a-f]{64}$/), at: "2026-10-01T09:00:00.000Z", outcome: "succeeded", answer: null })
  expect(listed[1]).toMatchObject({ id: "call-2", grantId: "g", outcome: "unknown" })
  expect((await journal.issuerPage("day", undefined, 10)).calls.map((call) => call.id)).toEqual(["call-2"])
})

test("pages the calls made to one station's own actions — the person's and agents' — in admission order, and only those", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  await journal.admitPerson({ operation: "actions.prs.close", input: { pr: 1 }, at: "a" })
  await journal.admit({ ...admission({ pr: 2 }), operation: "actions.prs.close" })
  await journal.admit({ ...admission(), operation: "actions.workers.answer" })
  await journal.admit({ ...admission(), operation: "sessions.send" })
  await journal.admitPerson({ operation: "actions.prs.mute", input: { pr: 3 }, at: "b" })
  const first = await journal.stationPage("prs", undefined, 2)
  expect(first.calls.map((call) => call.id)).toEqual(["call-1", "call-2"])
  const rest = await journal.stationPage("prs", first.next!, 2)
  expect(rest).toMatchObject({ calls: [{ id: "call-5", operation: "actions.prs.mute" }], next: null })
  expect((await (await openGrantJournal({ id: testIds(0), path })).stationPage("workers", undefined, 10)).calls.map((call) => call.id)).toEqual(["call-3"])
  await expect(journal.stationPage("workers", "call-1", 10)).rejects.toThrow("unknown station-call cursor")
})

test("restart durably turns unfinished admissions into unknown", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ path, id: () => "call-1" })
  await journal.admit({ grantId: "g", sessionId: "agent", operation: "prompt", resource: "worker", input: { text: "opaque" }, at: "instant" })
  const [file] = await callFiles(path)
  await writeFile(`${file}.01234567-89ab-cdef-0123-456789abcdef.tmp`, "uncommitted", { mode: 0o600 })
  const restarted = await openGrantJournal({ id: testIds(0), path })
  expect(await restarted.list()).toMatchObject([{ outcome: "unknown" }])
  expect(JSON.parse(await Bun.file((await callFiles(path))[0]!).text()).outcome).toBe("unknown")
})

test("uncertain durable write fences later admissions", async () => {
  const path = await setup()
  let fail = true
  const journal = await openGrantJournal({ path, id: () => "call-1", write: async (target, contents, mode) => {
    if (fail) { fail = false; await writeOwnerFile(target, contents, mode); throw new OwnerFileCommitUncertainError(target, new Error("directory sync failed")) }
    await writeOwnerFile(target, contents, mode)
  } })
  const admission = { grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: {}, at: "instant" }
  await expect(journal.admit(admission)).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  await expect(journal.admit(admission)).rejects.toThrow()
  await expect(journal.list()).rejects.toThrow("invalid or unsafe")
  expect(await (await openGrantJournal({ id: testIds(0), path })).list()).toMatchObject([{ outcome: "unknown" }])
})

test("a transient durable write failure does not fence later admissions", async () => {
  const path = await setup()
  let fail = true
  let next = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++next}`, write: async (target, contents, mode) => {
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

test("rejects oversized input and unsafe oversized journal documents", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ id: testIds(0), path })
  await expect(journal.admit({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: "x".repeat(16 * 1024), at: "instant" })).rejects.toThrow("Invalid grant invocation")
  await writeFile(path, " ".repeat(1024 * 1024 + 1), { mode: 0o600 })
  await expect(openGrantJournal({ id: testIds(0), path })).rejects.toThrow()
})

test("retains more than 2,000 calls and recovers an unfinished call beyond the old ceiling", async () => {
  const path = await setup()
  let next = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++next}` })
  for (let index = 0; index < 2_000; index++) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", null)
  }
  await journal.admit(admission({ index: 2_000 }))
  const restarted = await openGrantJournal({ path, id: () => `call-${++next}` })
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
  const journal = await openGrantJournal({ path, id: () => `call-${++next}` })
  for (let index = 0; index < 75; index++) {
    const call = await journal.admit(admission({ index, body: "x".repeat(15_000) }))
    await journal.finish(call.id, "succeeded", null)
  }
  const restarted = await openGrantJournal({ id: testIds(0), path })
  expect(await restarted.list()).toHaveLength(75)
  expect((await restarted.list())[74]).toMatchObject({ id: "call-75", outcome: "succeeded" })
})

test("reads existing single-file journals and appends without rewriting them", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "succeeded" }
  const original = JSON.stringify({ version: 1, calls: [oldCall] })
  await writeFile(path, original, { mode: 0o600 })
  const journal = await openGrantJournal({ path, id: () => "new" })
  const call = await journal.admit(admission({ new: true }))
  await journal.finish(call.id, "succeeded", null)
  expect(await Bun.file(path).text()).toBe(original)
  expect((await (await openGrantJournal({ id: testIds(0), path })).list()).map((entry) => entry.id)).toEqual(["old", "new"])
})

test("recovers an unfinished call in an existing single-file journal", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "admitted" }
  await writeFile(path, JSON.stringify({ version: 1, calls: [oldCall] }), { mode: 0o600 })
  const journal = await openGrantJournal({ id: testIds(0), path })
  expect(await journal.list()).toMatchObject([{ id: "old", outcome: "unknown" }])
  expect(JSON.parse(await Bun.file(path).text()).calls[0].outcome).toBe("unknown")
})

test("rejects a duplicate invocation id across old and new storage", async () => {
  const path = await setup()
  const oldCall = { ...admission({ old: true }), id: "old", outcome: "succeeded" }
  await writeFile(path, JSON.stringify({ version: 1, calls: [oldCall] }), { mode: 0o600 })
  const journal = await openGrantJournal({ path, id: () => "old" })
  await expect(journal.admit(admission())).rejects.toThrow("must be fresh")

  const next = await openGrantJournal({ path, id: () => "new" })
  await next.admit(admission())
  await writeFile(path, JSON.stringify({ version: 1, calls: [{ ...oldCall, id: "new" }] }), { mode: 0o600 })
  await expect(openGrantJournal({ id: testIds(0), path })).rejects.toThrow("invalid or unsafe")
})

test("a reviewed call keeps its verdict beside the call, and a refusal is recorded as refused at once", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  const allowed = await journal.admit({ ...admission({ body: "hello" }), review: { verdict: "allowed" } })
  await journal.finish(allowed.id, "succeeded", null)
  const refused = await journal.admit({ ...admission({ body: "merge it" }), review: { verdict: "refused", reason: "Merging is the person's call." } }, "refused")
  expect(refused.outcome).toBe("refused")
  await expect(journal.finish(refused.id, "succeeded", null)).rejects.toThrow("not unfinished")
  await journal.admit({ ...admission(), review: { verdict: "failed", reason: "The review did not answer within 2 minutes." } }, "refused")
  await expect(journal.admit({ ...admission(), review: { verdict: "refused" } } as never, "refused")).rejects.toThrow("Invalid grant invocation")
  expect(await (await openGrantJournal({ id: testIds(0), path })).list()).toMatchObject([
    { id: "call-1", outcome: "succeeded", review: { verdict: "allowed" } },
    { id: "call-2", outcome: "refused", review: { verdict: "refused", reason: "Merging is the person's call." } },
    { id: "call-3", outcome: "refused", review: { verdict: "failed" } },
  ])
})

test("keeps Tend's answer with each finished call, and a refused admission answers with the review's reason", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  const pushed = await journal.admit(admission({ pr: 3820 }))
  await journal.finish(pushed.id, "unknown", "#3820 is an ADR: its Push is your own, from its desk.")
  const pressed = await journal.admitPerson({ operation: "actions.prs.choose", input: { pr: 3820, option: 0 }, at: "b" })
  await journal.finish(pressed.id, "succeeded", "{\"chosen\":0}")
  await journal.admit({ ...admission(), review: { verdict: "refused", reason: "Merging is the person's call." } }, "refused")
  await journal.admit(admission())
  expect((await (await openGrantJournal({ id: testIds(0), path })).list()).map((call) => call.answer)).toEqual([
    "#3820 is an ADR: its Push is your own, from its desk.",
    "{\"chosen\":0}",
    "Merging is the person's call.",
    null,
  ])
})

test("a call recorded before answers were kept opens with no answer", async () => {
  const path = await setup()
  await writeFile(path, JSON.stringify({ version: 1, calls: [{ ...admission(), id: "old", outcome: "succeeded" }] }), { mode: 0o600 })
  expect(await (await openGrantJournal({ id: testIds(0), path })).list()).toMatchObject([{ id: "old", answer: null }])
})

test("an answer longer than the journal keeps is cut to its first 2,000 characters", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ path, id: () => "call-1" })
  const call = await journal.admit(admission())
  await journal.finish(call.id, "succeeded", "y".repeat(5_000))
  expect((await journal.list())[0]!.answer).toHaveLength(2_000)
})

test("reads one session's latest calls, oldest first", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  for (const sessionId of ["a", "b", "a", "a", "b", "a"]) await journal.admit({ ...admission(), sessionId })
  await journal.admitPerson({ operation: "actions.prs.choose", input: {}, at: "x" })
  await journal.admitPerson({ operation: "actions.prs.close", input: {}, at: "y" })
  expect((await journal.sessionTail("a", 3)).map((call) => call.id)).toEqual(["call-3", "call-4", "call-6"])
  expect((await journal.sessionTail("nobody", 3))).toEqual([])
  const reopened = await openGrantJournal({ id: testIds(0), path })
  expect((await reopened.sessionTail("b", 5)).map((call) => call.id)).toEqual(["call-2", "call-5"])
})

test("answers live beside the calls, so a call file stays exactly the shape an older build reads", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ path, id: () => "call-1" })
  const call = await journal.admit(admission())
  await journal.finish(call.id, "unknown", "Not while the person is away.")
  const [file] = await callFiles(path)
  expect(Object.keys(JSON.parse(await Bun.file(file!).text())).sort()).toEqual(["at", "grantId", "id", "input", "operation", "outcome", "resource", "sessionId"])
  expect((await lstat(`${path}.answers`)).mode & 0o777).toBe(0o700)
  expect((await (await openGrantJournal({ id: testIds(0), path })).list())[0]!.answer).toBe("Not while the person is away.")
})

test("the journal keeps its newest calls once it holds twice what it retains, and pages and answers stay whole", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}`, retainedCalls: RETAINED_CALLS })
  journal.indexIssuers((grantId) => ({ issuer: "workers", epoch: grantId }))
  for (let index = 0; index < 2 * RETAINED_CALLS - 1; index += 1) {
    const call = await journal.admit({ ...admission({ index }), grantId: `grant-${index}` })
    await journal.finish(call.id, "succeeded", `answer ${index}`)
  }
  expect(await callFiles(path)).toHaveLength(2 * RETAINED_CALLS - 1)
  const last = await journal.admit({ ...admission({ index: "last" }), grantId: "grant-last" })
  await journal.finish(last.id, "succeeded", "the last answer")
  expect(await callFiles(path)).toHaveLength(RETAINED_CALLS)
  expect(journal.references("grant-0")).toBe(false)
  expect(journal.references("grant-last")).toBe(true)
  const reopened = await openGrantJournal({ path, id: () => `call-${++n}`, retainedCalls: RETAINED_CALLS })
  reopened.indexIssuers((grantId) => ({ issuer: "workers", epoch: grantId }))
  for (const held of [journal, reopened]) {
    const listed = await held.list()
    expect(listed).toHaveLength(RETAINED_CALLS)
    expect(listed.at(-1)).toMatchObject({ id: last.id, outcome: "succeeded", answer: "the last answer" })
    expect((await held.issuerPage("workers", undefined, 1)).calls.map((call) => call.id)).toEqual([listed[0]!.id])
    expect((await held.sessionTail("agent", 1)).map((call) => call.id)).toEqual([last.id])
  }
  expect((await readdir(`${path}.answers`)).length).toBe(RETAINED_CALLS)
})

test("a prune that fails before its swap keeps the call that came due and the journal admitting", async () => {
  const path = await setup()
  let n = 0
  let isFailing = true
  const reports: string[] = []
  const journal = await openGrantJournal({ path, id: () => `call-${++n}`, retainedCalls: RETAINED_CALLS, report: (message) => { reports.push(message) }, write: async (target, text, mode) => {
    if (isFailing && target.includes(".calls.next")) throw new Error("disk went away")
    await writeOwnerFile(target, text, mode)
  } })
  for (let index = 0; index < 2 * RETAINED_CALLS; index += 1) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", null)
  }
  expect(reports).toEqual(["[tend] the grant-call journal could not be pruned; it keeps every call and tries again:"])
  isFailing = false
  const later = await journal.admit(admission({ index: "later" }))
  await journal.finish(later.id, "succeeded", null)
  expect(await callFiles(path)).toHaveLength(RETAINED_CALLS)
  expect((await journal.list()).at(-1)).toMatchObject({ id: later.id, outcome: "succeeded" })
})

test("pruning never drops a call that is still running", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}`, retainedCalls: RETAINED_CALLS })
  const running = await journal.admit(admission({ running: true }))
  for (let index = 0; index < 2 * RETAINED_CALLS; index += 1) {
    const call = await journal.admit(admission({ index }))
    await journal.finish(call.id, "succeeded", null)
  }
  expect((await callFiles(path)).length).toBeLessThan(2 * RETAINED_CALLS)
  await journal.finish(running.id, "succeeded", null)
  expect((await journal.list())[0]).toMatchObject({ id: running.id, outcome: "succeeded" })
  expect((await (await openGrantJournal({ path, id: () => `call-${++n}`, retainedCalls: RETAINED_CALLS })).list())[0]).toMatchObject({ id: running.id, outcome: "succeeded" })
})
