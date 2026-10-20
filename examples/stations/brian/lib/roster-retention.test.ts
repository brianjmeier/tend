import { afterEach, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { repositoriesOf } from "./managed-repositories"
import { createWorkerRoster } from "./worker-roster"

const catalog = repositoriesOf(["example-org/tend"])

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const lane = {
  slot: "worker-1",
  role: "background",
  origin: { kind: "session", sessionId: "sess-supervisor" },
  supervisor: "sess-supervisor",
  root: "/tmp/clone",
  goal: "review the diff",
  workspace: { mode: "isolated", repository: "example/repo", branch: "work", cwd: "/tmp/clone" },
  sessionId: "sess-worker",
}

const archivedAt = (n: number, extra: Record<string, unknown> = {}) => ({
  ...lane,
  slot: `old-${n}`,
  sessionId: undefined,
  archived: true,
  goal: `g${n}`,
  ...extra,
})

const rosterHolding = (entries: Record<string, unknown>[], padding: number): string => {
  const root = mkdtempSync(join(tmpdir(), "tend-roster-"))
  garbage.push(root)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const padded = entries.map((entry) => ({ ...entry, goal: `${String(entry.goal)}${"x".repeat(padding)}` }))
  writeFileSync(join(root, "roster.json"), JSON.stringify({ version: 1, entries: padded }), { mode: 0o600 })
  chmodSync(root, 0o700)
  return root
}

test("a roster over the limit names the file, its size and the limit, not ownership", async () => {
  const root = rosterHolding([lane], 5 * 1_024 * 1_024)

  const read = createWorkerRoster({ root, catalog }).entries()

  await expect(read).rejects.toThrow(/roster\.json is \d+ bytes; the limit is 4194304 bytes/)
})

test("an over-limit roster of old archived records recovers on read, live records untouched", async () => {
  const live = { ...lane, slot: "live-1" }
  const root = rosterHolding([live, ...Array.from({ length: 300 }, (_, n) => archivedAt(n))], 16 * 1_024)

  const entries = await createWorkerRoster({ root, catalog }).entries()

  expect(entries.filter((entry) => entry.archived !== true).map((entry) => entry.slot)).toEqual(["live-1"])
  expect(entries.filter((entry) => entry.archived === true)).toHaveLength(200)
  expect(entries.some((entry) => entry.slot === "old-299")).toBe(true)
  expect(entries.some((entry) => entry.slot === "old-0")).toBe(false)
  expect(await createWorkerRoster({ root, catalog }).entries()).toHaveLength(201)
})

test("a write keeps the newest archived records and drops the old ones", async () => {
  const root = rosterHolding(Array.from({ length: 205 }, (_, n) => archivedAt(n)), 0)
  const roster = createWorkerRoster({ root, catalog })

  await roster.mutate((entries) => ({ entries, result: undefined }))

  const slots = (await roster.entries()).map((entry) => entry.slot)
  expect(slots).toHaveLength(200)
  expect(slots[0]).toBe("old-5")
  expect(slots.at(-1)).toBe("old-204")
})

test("an archived record whose clone is kept or awaits cleanup survives retention", async () => {
  const kept = archivedAt(0, { cloneRetention: { at: "2026-09-01T00:00:00.000Z", reason: "unpushed work" } })
  const root = rosterHolding([kept, archivedAt(1), ...Array.from({ length: 250 }, (_, n) => archivedAt(n + 2))], 0)
  const intent = { slot: "old-1", reason: "archive", cwd: "/tmp/clone", at: "2026-09-01T00:00:00.000Z" }
  writeFileSync(join(root, "cleanup.json"), JSON.stringify({ version: 1, intents: [intent] }), { mode: 0o600 })
  const roster = createWorkerRoster({ root, catalog })

  await roster.mutate((entries) => ({ entries, result: undefined }))

  const slots = (await roster.entries()).map((entry) => entry.slot)
  expect(slots).toContain("old-0")
  expect(slots).toContain("old-1")
  expect(slots).not.toContain("old-2")
  expect(slots).toHaveLength(202)
})

test("pruned records land in the private archive file, one per line, before they leave the roster", async () => {
  const root = rosterHolding(Array.from({ length: 205 }, (_, n) => archivedAt(n)), 0)

  await createWorkerRoster({ root, catalog }).mutate((entries) => ({ entries, result: undefined }))

  const file = join(root, "roster.archived.jsonl")
  const lines = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { slot: string })
  expect(lines.map((line) => line.slot)).toEqual(["old-0", "old-1", "old-2", "old-3", "old-4"])
  expect(statSync(file).mode & 0o077).toBe(0)
})

test("when the archive cannot be written the pruned records stay in the roster and the error surfaces", async () => {
  const root = rosterHolding(Array.from({ length: 205 }, (_, n) => archivedAt(n)), 0)
  writeFileSync(join(root, "roster.archived.jsonl"), "", { mode: 0o644 })
  const roster = createWorkerRoster({ root, catalog })

  await expect(roster.mutate((entries) => ({ entries, result: undefined }))).rejects.toThrow()

  const stored = JSON.parse(readFileSync(join(root, "roster.json"), "utf8")) as { entries: unknown[] }
  expect(stored.entries).toHaveLength(205)
})
