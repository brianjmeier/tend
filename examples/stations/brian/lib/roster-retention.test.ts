import { afterEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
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
  sessionId: `sess-${n}`,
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

const archiveOf = (root: string): { slot: string; sessionId: string | null; goal: string }[] =>
  readFileSync(join(root, "roster.archived.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))

const touch = (roster: ReturnType<typeof createWorkerRoster>) => roster.mutate((entries) => ({ entries, result: undefined }))

test("a roster over the limit names the file, its size and the limit, not ownership", async () => {
  const root = rosterHolding([lane], 5 * 1_024 * 1_024)

  await expect(createWorkerRoster({ root, catalog }).entries()).rejects.toThrow(/roster\.json is \d+ bytes; the limit is 4194304 bytes/)
})

test("an archived goal over the bound is cut to its first line and the full goal is appended once", async () => {
  const long = `Take THE-1 end to end.\n${"Reproduce it, fix it, open the PR. ".repeat(100)}`
  const root = rosterHolding([archivedAt(1, { goal: long }), { ...lane, goal: long }], 0)
  const roster = createWorkerRoster({ root, catalog })

  await touch(roster)
  await touch(roster)

  const entries = await roster.entries()
  expect(entries.find((entry) => entry.slot === "old-1")?.goal).toBe("Take THE-1 end to end.")
  expect(entries.find((entry) => entry.slot === "worker-1")?.goal).toBe(long)
  expect(archiveOf(root)).toEqual([{ slot: "old-1", sessionId: "sess-1", goal: long }])
  expect(await roster.archivedGoalOf("old-1")).toBe(long)
  expect(statSync(join(root, "roster.archived.jsonl")).mode & 0o077).toBe(0)
})

test("an oversize roster recovers by trimming archived goals, live records untouched, none removed", async () => {
  const long = `Brief one-liner.\n${"y".repeat(16 * 1_024)}`
  const live = { ...lane, slot: "live-1", goal: long }
  const root = rosterHolding([live, ...Array.from({ length: 300 }, (_, n) => archivedAt(n, { goal: long }))], 0)
  const roster = createWorkerRoster({ root, catalog })

  const entries = await roster.entries()

  expect(entries).toHaveLength(301)
  expect(entries.find((entry) => entry.slot === "live-1")?.goal).toBe(long)
  expect(entries.filter((entry) => entry.archived === true).every((entry) => entry.goal === "Brief one-liner.")).toBe(true)
  expect(archiveOf(root)).toHaveLength(300)
  expect(await createWorkerRoster({ root, catalog }).entries()).toHaveLength(301)
})

test("a roster still over the limit after trimming says so and appends nothing", async () => {
  const long = `Brief.\n${"y".repeat(2_000)}`
  const root = rosterHolding([{ ...lane, slot: "live-1" }, archivedAt(1, { goal: long })], 0)
  const big = JSON.parse(readFileSync(join(root, "roster.json"), "utf8")) as { entries: { slot: string; goal: string }[] }
  big.entries[0]!.goal = "z".repeat(5 * 1_024 * 1_024)
  writeFileSync(join(root, "roster.json"), JSON.stringify(big), { mode: 0o600 })

  await expect(createWorkerRoster({ root, catalog }).entries()).rejects.toThrow(/the limit is 4194304 bytes/)

  expect(existsSync(join(root, "roster.archived.jsonl"))).toBe(false)
})

test("when the archive cannot be written the goals stay whole in the roster and the error surfaces", async () => {
  const long = `Brief.\n${"y".repeat(2_000)}`
  const root = rosterHolding([archivedAt(1, { goal: long })], 0)
  writeFileSync(join(root, "roster.archived.jsonl"), "", { mode: 0o644 })

  await expect(touch(createWorkerRoster({ root, catalog }))).rejects.toThrow()

  const stored = JSON.parse(readFileSync(join(root, "roster.json"), "utf8")) as { entries: { goal: string }[] }
  expect(stored.entries[0]!.goal).toBe(long)
})

test("an archived record that owes supervisor mail is still in the roster after writes", async () => {
  const owing = archivedAt(0, { owed: [{ from: "sess-supervisor", mail: 1, revision: 1, at: "2026-09-01T00:00:00.000Z" }] })
  const root = rosterHolding([owing, ...Array.from({ length: 300 }, (_, n) => archivedAt(n + 1))], 0)
  const roster = createWorkerRoster({ root, catalog })

  await touch(roster)

  const entries = await roster.entries()
  expect(entries).toHaveLength(301)
  expect(entries[0]).toEqual(expect.objectContaining({ slot: "old-0", archived: true, owed: expect.any(Array) }))
})
