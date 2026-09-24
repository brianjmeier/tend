import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { piTransport } from "../../../../packages/tend/src/agents"
import { fakeAgentTransport } from "../../../../packages/tend/src/testing"
import { readRestingTranscript } from "./conversation-host"

/** Every scratch directory a test makes, removed after it. */
const scratches: string[] = []
const scratch = (prefix: string): string => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  scratches.push(directory)
  return directory
}
afterEach(() => {
  for (const directory of scratches.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const transport = piTransport()

const writeLines = async (path: string, entries: readonly unknown[]): Promise<void> => {
  await Bun.write(path, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`)
}

test("a resting transcript keeps earlier turns around its written compaction boundary", async () => {
  const stateDir = scratch("tend-compaction-history-")
  const entries = [
    {
      type: "message",
      id: "before-user",
      parentId: null,
      message: { role: "user", content: "the original request" },
    },
    {
      type: "message",
      id: "before-agent",
      parentId: "before-user",
      message: { role: "assistant", content: [{ type: "text", text: "the original answer" }] },
    },
    {
      type: "compaction",
      id: "compact-1",
      parentId: "before-agent",
      summary: "The user chose the direct board controls.",
      firstKeptEntryId: "before-agent",
      tokensBefore: 42_100,
      timestamp: "2026-08-31T12:00:00.000Z",
    },
    {
      type: "message",
      id: "after-user",
      parentId: "compact-1",
      message: { role: "user", content: "continue from there" },
    },
  ]
  await writeLines(transport.transcript!.file(stateDir), entries)

  const rows = await readRestingTranscript({ stateDir }, transport)

  expect(rows.map((row) => row.item.role)).toEqual(["user", "agent", "note", "user"])
  expect(rows.map((row) => row.cursor)).toEqual(["before-user", "before-agent", "compact-1", "after-user"])
  expect(JSON.stringify(rows)).toContain("The user chose the direct board controls.")
  /* The program's own object rides the row, for the wire that still reads it. */
  expect(rows[0]!.item.detail).toEqual(entries[0]!.message)
})

test("an older record is read from its recorded file, and a forked one from the file its resume names", async () => {
  const store = scratch("tend-history-homes-")
  const sessionFile = join(store, "sess-old.jsonl")
  await writeLines(sessionFile, [{ type: "message", id: "1", parentId: null, message: { role: "user", content: "from the old file" } }])
  expect((await readRestingTranscript({ sessionFile }, transport)).map((row) => row.cursor)).toEqual(["1"])

  const stateDir = join(store, "sess-forked")
  mkdirSync(stateDir)
  await writeLines(join(stateDir, "session.jsonl"), [{ type: "message", id: "a", parentId: null, message: { role: "user", content: "first attempt" } }])
  await writeLines(join(stateDir, "session-fork-1.jsonl"), [{ type: "message", id: "b", parentId: null, message: { role: "user", content: "second attempt" } }])
  expect(JSON.stringify(await readRestingTranscript({ stateDir }, transport))).toContain("first attempt")
  expect(JSON.stringify(await readRestingTranscript({ stateDir, resume: { sessionFile: join(stateDir, "session-fork-1.jsonl") } }, transport))).toContain("second attempt")
})

test("a missing transcript is empty, but a link out or an escaping name is a refusal, never a silent empty history", async () => {
  const store = scratch("tend-history-guard-")
  const elsewhere = scratch("tend-history-secret-")
  const secret = join(elsewhere, "secret.jsonl")
  await writeLines(secret, [{ type: "message", id: "s", parentId: null, message: { role: "user", content: "not this conversation's" } }])
  const stateDir = join(store, "sess-a")
  mkdirSync(stateDir)
  /* A resume naming a file elsewhere is read by name inside the directory
     alone — and that name is not here. */
  expect(await readRestingTranscript({ stateDir, resume: { sessionFile: secret } }, transport)).toEqual([])
  /* The directory's own name standing on a link out of it refuses. */
  symlinkSync(secret, join(stateDir, "session.jsonl"))
  await expect(readRestingTranscript({ stateDir }, transport)).rejects.toMatchObject({ code: "resource-limit" })
  /* A transport naming a file outside the directory refuses. */
  const escaping = { ...transport, transcript: { file: () => secret, select: transport.transcript!.select } }
  await expect(readRestingTranscript({ stateDir }, escaping)).rejects.toMatchObject({ code: "resource-limit" })
  /* A program with no local transcript reads empty until revived. */
  const { transcript: _none, ...silent } = transport
  expect(await readRestingTranscript({ stateDir }, silent)).toEqual([])
})

test("resting authoritative history retains more than 500 rows, paged through the transport", async () => {
  const stateDir = scratch("tend-paged-history-")
  await writeLines(transport.transcript!.file(stateDir), Array.from({ length: 650 }, (_, n) =>
    ({ type: "message", id: String(n), parentId: n ? String(n - 1) : null, message: { role: "user", content: String(n) } })))
  const rows = await readRestingTranscript({ stateDir }, transport)
  expect(rows).toHaveLength(650)
  expect(rows.map((row) => row.cursor)).toEqual(Array.from({ length: 650 }, (_, n) => String(n)))
})

test("the second program's transcript reads through its own select", async () => {
  const fake = fakeAgentTransport()
  const stateDir = scratch("tend-fake-history-")
  await writeLines(fake.transcript!.file(stateDir), [
    { n: 1, who: "user", parts: [{ kind: "text", text: "hello" }] },
    { n: 2, who: "agent", parts: [{ kind: "text", text: "You said: hello" }] },
  ])
  const rows = await readRestingTranscript({ stateDir }, fake)
  expect(rows.map((row) => `${row.cursor}:${row.item.role}`)).toEqual(["1:user", "2:agent"])
})
