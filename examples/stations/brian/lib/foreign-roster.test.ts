import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { stationIoFixture } from "../testing/station-io"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings"
import { repositoriesOf } from "./managed-repositories"
import { createProfileWorkers } from "./profile-workers"
import { ROSTER_SHAPE_ERROR } from "./roster-shape"
import { createForeignRoster, createWorkerRoster, defaultRosterRoot } from "./worker-roster"
import { createWorkflowProfile } from "./workflow-profile"

const catalog = repositoriesOf(["example-org/tend"])

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const scratch = (): string => {
  const root = mkdtempSync(join(tmpdir(), "tend-foreign-roster-"))
  garbage.push(root)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  return root
}

const entryOf = (fields: Record<string, unknown>, slot = "worker-1") => ({
  slot,
  role: "background",
  origin: { kind: "session", sessionId: "sess-supervisor" },
  supervisor: "sess-supervisor",
  root: "/tmp/clone",
  goal: "review the diff",
  workspace: { mode: "isolated", repository: "example/repo", branch: "work", cwd: "/tmp/clone" },
  sessionId: "sess-worker",
  ...fields,
})

const rosterHolding = (entries: readonly Record<string, unknown>[]): string => {
  const root = scratch()
  writeFileSync(join(root, "roster.json"), JSON.stringify({ version: 1, entries }), { mode: 0o600 })
  return root
}

const readerOf = (root: string) => {
  const lines: string[] = []
  return { lines, roster: createForeignRoster({ root, catalog, warn: (line) => lines.push(line) }) }
}

const upkeep = { now: () => 0, warn: () => {} }

test("a field this copy doesn't know yet is dropped from another station's entry, and the rest of the entry reads", async () => {
  const { roster } = readerOf(rosterHolding([entryOf({ fieldFromTheFutureA: { any: "shape" } })]))
  const [entry] = await roster.entries()
  expect(entry).toEqual(entryOf({}) as never)
  expect(entry).not.toHaveProperty("fieldFromTheFutureA")
})

test("each unknown field is named in one log line, however many readers read it however many times", async () => {
  const root = rosterHolding([entryOf({ fieldFromTheFutureB: 1 }), entryOf({ fieldFromTheFutureB: 2, fieldFromTheFutureC: 3 }, "worker-2")])
  const first = readerOf(root)
  await first.roster.entries()
  await first.roster.entries()
  writeFileSync(join(root, "roster.json"), JSON.stringify({ version: 1, entries: [entryOf({ fieldFromTheFutureB: 4 })] }), { mode: 0o600 })
  await first.roster.entries()
  const second = readerOf(root)
  await second.roster.entries()
  const naming = (field: string) => first.lines.filter((line) => line.includes(field))
  expect(naming("fieldFromTheFutureB")).toHaveLength(1)
  expect(naming("fieldFromTheFutureC")).toHaveLength(1)
  expect(second.lines).toEqual([])
})

test("the owner's read of the same entry still refuses it", async () => {
  const root = rosterHolding([entryOf({ fieldFromTheFutureD: 1 })])
  await expect(createWorkerRoster({ root, catalog, upkeep }).entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
})

test("the owner's write still refuses an entry with an unknown field", async () => {
  const root = rosterHolding([entryOf({})])
  const owner = createWorkerRoster({ root, catalog, upkeep })
  await expect(owner.mutate((entries) => ({ entries: [...entries, entryOf({ fieldFromTheFutureE: 1 }, "worker-2") as never], result: undefined }))).rejects.toThrow(ROSTER_SHAPE_ERROR)
})

test("a malformed known field in another station's entry still throws", async () => {
  const { roster } = readerOf(rosterHolding([entryOf({ restedWork: { revision: 1, said: "done", stage: "other", dismissed: false } })]))
  await expect(roster.entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
})

test("a missing required field, or an unknown field nested inside a known one, still throws", async () => {
  const { slot: _slot, ...slotless } = entryOf({})
  await expect(readerOf(rosterHolding([slotless])).roster.entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
  const nested = entryOf({ restedWork: { revision: 1, said: "done", stage: "woken", dismissed: false, fieldFromTheFutureF: 1 } })
  await expect(readerOf(rosterHolding([nested])).roster.entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
})

test("two entries with one slot still throw once their unknown fields are dropped", async () => {
  const { roster } = readerOf(rosterHolding([entryOf({ fieldFromTheFutureG: 1 }), entryOf({ fieldFromTheFutureG: 2 })]))
  await expect(roster.entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
})

test("reading another station's roster leaves its file as it was, unknown field included", async () => {
  const root = rosterHolding([entryOf({ fieldFromTheFutureH: 1 })])
  const before = readFileSync(join(root, "roster.json"), "utf8")
  const stamp = statSync(join(root, "roster.json"), { bigint: true }).mtimeNs
  await readerOf(root).roster.entries()
  expect(readFileSync(join(root, "roster.json"), "utf8")).toBe(before)
  expect(statSync(join(root, "roster.json"), { bigint: true }).mtimeNs).toBe(stamp)
})

test("another station's oversized roster is refused untouched: only its owner compacts it", async () => {
  const padding = "x".repeat(1_024 * 1_024)
  const root = rosterHolding(Array.from({ length: 5 }, (_, index) => entryOf({ archived: true, archivedAt: "2020-01-01T00:00:00.000Z", goal: padding }, `worker-${index}`)))
  const before = readFileSync(join(root, "roster.json"), "utf8")
  await expect(readerOf(root).roster.entries()).rejects.toThrow(/roster\.json is \d+ bytes; the limit is 4194304 bytes/)
  expect(readFileSync(join(root, "roster.json"), "utf8")).toBe(before)
  expect(readdirSync(root)).toEqual(["roster.json"])
  expect(await createWorkerRoster({ root, catalog, upkeep }).entries()).toHaveLength(5)
  expect(readFileSync(join(root, "roster.json"), "utf8")).not.toBe(before)
  expect(await readerOf(root).roster.entries()).toHaveLength(5)
})

test("another station's roster that does not exist reads empty and creates nothing", async () => {
  const root = join(scratch(), "never-made")
  expect(await readerOf(root).roster.entries()).toEqual([])
  expect(existsSync(root)).toBe(false)
})

test("another station's roster in a directory others can read is still refused", async () => {
  const root = rosterHolding([entryOf({})])
  const open = join(root, "open")
  mkdirSync(open, { mode: 0o755 })
  writeFileSync(join(open, "roster.json"), JSON.stringify({ version: 1, entries: [] }), { mode: 0o600 })
  await expect(readerOf(open).roster.entries()).rejects.toThrow("not private owned state")
})

test("a station's peers read past a field that station doesn't know yet, and its own roster does not", async () => {
  const environment = { XDG_STATE_HOME: scratch() }
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const seed = (station: string, fields: Record<string, unknown>): void => {
    const root = defaultRosterRoot(environment, profile.state.namespace(station))
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileSync(join(root, "roster.json"), JSON.stringify({ version: 1, entries: [entryOf(fields)] }), { mode: 0o600 })
  }
  seed("fixers", { fieldFromTheFutureJ: 1 })
  seed("workers", { fieldFromTheFutureJ: 1 })
  const { peers, roster } = createProfileWorkers(profile, { namespace: "workers", environment, now: () => 0, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false })
  const [peer] = await peers()
  expect(peer?.entries.map((entry) => entry.slot)).toEqual(["worker-1"])
  await expect(roster.entries()).rejects.toThrow(ROSTER_SHAPE_ERROR)
})
