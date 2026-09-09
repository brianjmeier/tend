import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { readRestingTranscript } from "./conversation-host"

test("a resting transcript keeps earlier turns around its written compaction boundary", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-compaction-history-"))
  const sessionFile = join(directory, "session.jsonl")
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
  await Bun.write(
    sessionFile,
    `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`,
  )

  const transcript = await readRestingTranscript(sessionFile)

  expect(
    transcript.messages.map((message) =>
      typeof message === "object" && message !== null
        ? (message as { role?: string }).role
        : undefined,
    ),
  ).toEqual(["user", "assistant", "compactionSummary", "user"])
  expect(transcript.messageEntryIds).toEqual([
    "before-user",
    "before-agent",
    null,
    "after-user",
  ])
  expect(JSON.stringify(transcript.messages)).toContain(
    "The user chose the direct board controls.",
  )
})

test("resting authoritative history retains more than 500 messages", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-paged-history-"))
  const path = join(directory, "session.jsonl")
  await Bun.write(path, Array.from({ length: 650 }, (_, n) => JSON.stringify({ type: "message", id: String(n), parentId: n ? String(n - 1) : null, message: { role: "user", content: String(n) } })).join("\n"))
  expect((await readRestingTranscript(path)).messages).toHaveLength(650)
})
