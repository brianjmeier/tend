import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { openGrantJournal } from "./grant-journal"

const directories: string[] = []
const setup = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-grant-journal-"))
  directories.push(directory)
  return join(directory, "journal.json")
}
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))) })

test("admits durably before returning and finishes calls in serialized order", async () => {
  const path = await setup()
  let n = 0
  const journal = await openGrantJournal({ path, id: () => `call-${++n}` })
  const input = { answer: "yes", labels: ["opaque"] }
  const admitted = await journal.admit({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input, at: "2026-09-27T12:00:00.000Z" })
  input.labels.push("mutated")
  expect(JSON.parse(await Bun.file(path).text()).calls[0].outcome).toBe("admitted")
  const finished = journal.finish(admitted.id, "succeeded")
  const listed = journal.list()
  await finished
  expect(await listed).toMatchObject([{ id: "call-1", grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: { answer: "yes", labels: ["opaque"] }, outcome: "succeeded" }])
  expect(await (await openGrantJournal({ path })).list()).toMatchObject([{ outcome: "succeeded" }])
})

test("restart durably turns unfinished admissions into unknown", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ path, id: () => "call-1" })
  await journal.admit({ grantId: "g", sessionId: "agent", operation: "prompt", resource: "worker", input: { text: "opaque" }, at: "instant" })
  const restarted = await openGrantJournal({ path })
  expect(await restarted.list()).toMatchObject([{ outcome: "unknown" }])
  expect(JSON.parse(await Bun.file(path).text()).calls[0].outcome).toBe("unknown")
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
  expect(await (await openGrantJournal({ path })).list()).toMatchObject([{ outcome: "unknown" }])
})

test("rejects oversized input and unsafe oversized journal documents", async () => {
  const path = await setup()
  const journal = await openGrantJournal({ path })
  await expect(journal.admit({ grantId: "g", sessionId: "agent", operation: "answer", resource: "worker", input: "x".repeat(16 * 1024), at: "instant" })).rejects.toThrow("Invalid grant invocation")
  await writeFile(path, " ".repeat(1024 * 1024 + 1), { mode: 0o600 })
  await expect(openGrantJournal({ path })).rejects.toThrow()
})
