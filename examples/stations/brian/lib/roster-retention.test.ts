import { afterEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { repositoriesOf } from "./managed-repositories"
import { createWorkerRoster } from "./worker-roster"

const catalog = repositoriesOf(["example-org/tend"])
const NOW = Date.parse("2026-11-02T06:00:00.000Z")
const DAY = 24 * 60 * 60 * 1_000
const daysAgo = (days: number): string => new Date(NOW - days * DAY).toISOString()
const upkeep = { now: () => NOW, warn: () => {} }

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

const archiveOf = (root: string): Record<string, unknown>[] =>
  readFileSync(join(root, "roster.archived.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))

const touch = (roster: ReturnType<typeof createWorkerRoster>) => roster.mutate((entries) => ({ entries, result: undefined }))

test("a roster over the limit names the file, its size and the limit, not ownership", async () => {
  const root = rosterHolding([lane], 5 * 1_024 * 1_024)

  await expect(createWorkerRoster({ root, catalog, upkeep }).entries()).rejects.toThrow(/roster\.json is \d+ bytes; the limit is 4194304 bytes/)
})

test("an archived goal over the bound is cut to its first line and the full goal is appended once", async () => {
  const long = `Take THE-1 end to end.\n${"Reproduce it, fix it, open the PR. ".repeat(100)}`
  const root = rosterHolding([archivedAt(1, { goal: long }), { ...lane, goal: long }], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)
  await touch(roster)

  const entries = await roster.entries()
  expect(entries.find((entry) => entry.slot === "old-1")?.goal).toBe("Take THE-1 end to end.")
  expect(entries.find((entry) => entry.slot === "worker-1")?.goal).toBe(long)
  expect(archiveOf(root)).toEqual([{ slot: "old-1", sessionId: "sess-1", goal: long }])
  expect(await roster.archivedGoalOf("old-1")).toBe(long)
  expect(statSync(join(root, "roster.archived.jsonl")).mode & 0o077).toBe(0)
})

test("an archive with a line of NUL bytes and a half line from a cut-off write still answers the archived goal", async () => {
  const root = rosterHolding([lane], 0)
  writeFileSync(join(root, "roster.archived.jsonl"), `{"slot":"old-1","sessionId":"sess-1","goal":"Take THE-1 end to end."}\n${"\u0000".repeat(40)}\n{"slot":"old-1","sess`, { mode: 0o600 })

  expect(await createWorkerRoster({ root, catalog, upkeep }).archivedGoalOf("old-1")).toBe("Take THE-1 end to end.")
})

test("an oversize roster recovers by trimming archived goals, live records untouched, none removed", async () => {
  const long = `Brief one-liner.\n${"y".repeat(16 * 1_024)}`
  const live = { ...lane, slot: "live-1", goal: long }
  const root = rosterHolding([live, ...Array.from({ length: 300 }, (_, n) => archivedAt(n, { goal: long }))], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  const entries = await roster.entries()

  expect(entries).toHaveLength(301)
  expect(entries.find((entry) => entry.slot === "live-1")?.goal).toBe(long)
  expect(entries.filter((entry) => entry.archived === true).every((entry) => entry.goal === "Brief one-liner.")).toBe(true)
  expect(archiveOf(root)).toHaveLength(300)
  expect(await createWorkerRoster({ root, catalog, upkeep }).entries()).toHaveLength(301)
})

test("a roster still over the limit after trimming says so and appends nothing", async () => {
  const long = `Brief.\n${"y".repeat(2_000)}`
  const root = rosterHolding([{ ...lane, slot: "live-1" }, archivedAt(1, { goal: long })], 0)
  const big = JSON.parse(readFileSync(join(root, "roster.json"), "utf8")) as { entries: { slot: string; goal: string }[] }
  big.entries[0]!.goal = "z".repeat(5 * 1_024 * 1_024)
  writeFileSync(join(root, "roster.json"), JSON.stringify(big), { mode: 0o600 })

  await expect(createWorkerRoster({ root, catalog, upkeep }).entries()).rejects.toThrow(/the limit is 4194304 bytes/)

  expect(existsSync(join(root, "roster.archived.jsonl"))).toBe(false)
})

test("when the archive cannot be written the goals stay whole in the roster and the error surfaces", async () => {
  const long = `Brief.\n${"y".repeat(2_000)}`
  const root = rosterHolding([archivedAt(1, { goal: long })], 0)
  writeFileSync(join(root, "roster.archived.jsonl"), "", { mode: 0o644 })

  await expect(touch(createWorkerRoster({ root, catalog, upkeep }))).rejects.toThrow()

  const stored = JSON.parse(readFileSync(join(root, "roster.json"), "utf8")) as { entries: { goal: string }[] }
  expect(stored.entries[0]!.goal).toBe(long)
})

test("an archived record that owes supervisor mail is still in the roster after writes", async () => {
  const owing = archivedAt(0, { owed: [{ from: "sess-supervisor", mail: 1, revision: 1, askerMail: null }] })
  const root = rosterHolding([owing, ...Array.from({ length: 300 }, (_, n) => archivedAt(n + 1))], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)

  const entries = await roster.entries()
  expect(entries).toHaveLength(301)
  expect(entries[0]).toEqual(expect.objectContaining({ slot: "old-0", archived: true, owed: expect.any(Array) }))
})

const bulkOf = (n: number) => ({
  goal: `Take THE-${n} end to end.`,
  origin: { kind: "station", stationId: "fixers", goal: `Fix PR #${n}.\n${"Reproduce it, push the fix. ".repeat(40)}` },
  rested: { at: daysAgo(10), said: "w".repeat(600) },
  recipe: {
    workspace: { mode: "isolated", repository: "example-org/tend", branch: "work" },
    model: "claude-opus-5-5",
    thinkingLevel: "high",
    refs: [{ kind: "pr", id: String(n) }],
    launchPreview: { program: { id: "claude", label: "Claude Code" }, model: { kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, effort: { kind: "named", name: "high" } },
  },
  named: { revision: 3, items: 9, at: daysAgo(10), title: "t".repeat(200) },
  done: { at: daysAgo(10), summary: "Pushed the fix.", pr: n, inputRevision: 4 },
  leaving: { at: daysAgo(10), reach: "worker", end: "archive" },
})

const bulky = (n: number, extra: Record<string, unknown> = {}) => archivedAt(n, { ...bulkOf(n), ...extra })

test("2,000 archived Workers older than a week leave a roster of 76 live ones for its archive, the live ones untouched", async () => {
  const live = Array.from({ length: 76 }, (_, n) => ({ ...lane, slot: `live-${n}`, sessionId: `sess-live-${n}`, goal: `Live goal ${n}\n${"keep me whole ".repeat(200)}` }))
  const root = rosterHolding([...live, ...Array.from({ length: 2_000 }, (_, n) => bulky(n + 1))], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)

  expect(statSync(join(root, "roster.json")).size).toBeLessThan(1_024 * 1_024)
  const entries = await roster.entries()
  expect(entries.map((entry) => entry.slot)).toEqual(live.map((entry) => entry.slot))
  expect(entries).toEqual(live.map((entry) => expect.objectContaining(entry)))
  const moved = archiveOf(root).flatMap((line) => ("entry" in line ? [(line.entry as { slot: string }).slot] : []))
  expect(moved).toHaveLength(2_000)
})

test("a moved Worker is still found by its slot and by its session, whole", async () => {
  const root = rosterHolding([lane, bulky(7)], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)

  expect((await roster.entries()).map((entry) => entry.slot)).toEqual(["worker-1"])
  const found = await roster.archivedOf("old-7")
  expect(found).toEqual(expect.objectContaining({ slot: "old-7", archived: true, done: expect.objectContaining({ pr: 7 }), recipe: expect.objectContaining({ model: "claude-opus-5-5" }) }))
  expect((await roster.archivedOf("sess-7"))?.slot).toBe("old-7")
  expect(await roster.archivedGoalOf("old-7")).toBe("Take THE-7 end to end.")
  expect(await roster.archivedOf("old-8")).toBeUndefined()
})

test("an archived Worker younger than a week stays, keeping its slot, PR and refs but shelving its rested words and launch recipe", async () => {
  const young = { ...bulkOf(3), leaving: { at: daysAgo(2), reach: "worker", end: "archive" }, rested: { at: daysAgo(2), said: "w".repeat(600) } }
  const root = rosterHolding([lane, archivedAt(3, young)], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)

  const kept = (await roster.entries()).find((entry) => entry.slot === "old-3")!
  expect(kept).toEqual(expect.objectContaining({ slot: "old-3", sessionId: "sess-3", archived: true, done: expect.objectContaining({ pr: 3 }), leaving: young.leaving }))
  expect(kept.rested).toBeUndefined()
  expect(kept.recipe as unknown).toEqual({ workspace: young.recipe.workspace, refs: young.recipe.refs })
  expect(kept.origin).toEqual({ kind: "station", stationId: "fixers", goal: "Fix PR #3." })
  expect(archiveOf(root)).toEqual([{ slot: "old-3", sessionId: "sess-3", fields: { rested: young.rested, recipe: young.recipe, origin: young.origin } }])
  await touch(roster)
  expect(archiveOf(root)).toHaveLength(1)
})

test("an old archived Worker whose clone is kept, or whose session still supervises a live one, stays", async () => {
  const kept = bulky(1, { cloneRetention: { at: daysAgo(30), reason: "unpushed work" } })
  const supervising = bulky(2)
  const child = { ...lane, slot: "child", sessionId: "sess-child", supervisor: "sess-2" }
  const root = rosterHolding([kept, supervising, child, bulky(3)], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await touch(roster)

  expect((await roster.entries()).map((entry) => entry.slot)).toEqual(["old-1", "old-2", "child"])
})

test("a Worker archived today is kept a week even when it was created long ago", async () => {
  const root = rosterHolding([{ ...lane, createdAt: daysAgo(40) }], 0)
  const roster = createWorkerRoster({ root, catalog, upkeep })

  await roster.patch("worker-1", (entry) => ({ ...entry, archived: true }))
  await touch(roster)

  expect((await roster.entries())[0]).toEqual(expect.objectContaining({ slot: "worker-1", archived: true, archivedAt: new Date(NOW).toISOString() }))
})

test("a roster over the limit is compacted on read, said once, and read on", async () => {
  const live = { ...lane, slot: "live-1" }
  const root = rosterHolding([live, ...Array.from({ length: 2_000 }, (_, n) => bulky(n + 1, { goal: `Take it.\n${"z".repeat(1_500)}` }))], 0)
  expect(statSync(join(root, "roster.json")).size).toBeGreaterThan(4 * 1_024 * 1_024)
  const said: string[] = []
  const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => NOW, warn: (line) => said.push(line) } })

  expect((await roster.entries()).map((entry) => entry.slot)).toEqual(["live-1"])
  expect(await roster.entries()).toHaveLength(1)

  expect(said).toEqual([expect.stringMatching(/roster\.json was over its 4194304-byte limit; it was compacted to \d+ bytes and read on\./)])
  expect(statSync(join(root, "roster.json")).size).toBeLessThan(1_024 * 1_024)
  expect(await roster.archivedOf("old-12")).toEqual(expect.objectContaining({ slot: "old-12", goal: expect.stringMatching(/^Take it\.\nzzz/) }))
})

test("a roster past three quarters of its limit after compaction warns once, naming its biggest fields", async () => {
  const heavy = Array.from({ length: 40 }, (_, n) => ({ ...lane, slot: `live-${n}`, sessionId: `sess-${n}`, goal: "g".repeat(80 * 1_024) }))
  const root = rosterHolding(heavy, 0)
  const said: string[] = []
  const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => NOW, warn: (line) => said.push(line) } })

  await roster.patch("live-0", (entry) => ({ ...entry, goal: `${entry.goal}a` }))
  await roster.patch("live-1", (entry) => ({ ...entry, goal: `${entry.goal}b` }))

  expect(said).toEqual([expect.stringMatching(/roster\.json is \d+ bytes after compaction, past 75% of its 4194304-byte limit; the biggest fields are goal \d+ bytes, /)])
})
