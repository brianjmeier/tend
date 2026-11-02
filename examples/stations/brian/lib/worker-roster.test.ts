
import { afterEach, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createWorkerRoster, type RosterEntry } from "./worker-roster"
import { repositoriesOf } from "./managed-repositories"

const catalog = repositoriesOf(["example-org/tend"])

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const rosterHolding = (entry: Record<string, unknown>): string => {
  const root = mkdtempSync(join(tmpdir(), "tend-roster-"))
  garbage.push(root)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const file = join(root, "roster.json")
  writeFileSync(file, JSON.stringify({ version: 1, entries: [entry] }), { mode: 0o600 })
  chmodSync(root, 0o700)
  return root
}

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

test("a roster carrying the retired wake stamps still decodes, without them", async () => {
  const root = rosterHolding({
    ...lane,
    restNotifiedAt: "2026-09-01T00:00:00.000Z",
    completionMailedAt: "2026-09-01T00:00:01.000Z",
    launchFailureWakeFailedAt: "2026-09-01T00:00:02.000Z",
    launchFailureWakeCompletedAt: "2026-09-01T00:00:03.000Z",
    wakeFailedAt: "2026-09-01T00:00:04.000Z",
  })

  const entries = await createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()

  expect(entries).toHaveLength(1)
  const entry = entries[0] as RosterEntry & Record<string, unknown>
  expect(entry.slot).toBe("worker-1")
  expect(entry.restNotifiedAt).toBe("2026-09-01T00:00:00.000Z")
  expect(entry.completionMailedAt).toBe("2026-09-01T00:00:01.000Z")
  expect(entry.launchFailureWakeFailedAt).toBeUndefined()
  expect(entry.launchFailureWakeCompletedAt).toBeUndefined()
  expect(entry.wakeFailedAt).toBeUndefined()
})

test("a roster written before the station rename reads its station origin as a station", async () => {
  const root = rosterHolding({ ...lane, origin: { kind: "context", contextId: "backlog", goal: "Build" } })

  const [entry] = await createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()

  expect(entry!.origin).toEqual({ kind: "station", stationId: "backlog", goal: "Build" })
})

test("a leaving mark written before a mark said how it ends reads as an archive; a delete mark stays a delete", async () => {
  const at = "2026-10-09T00:00:00.000Z"
  const before = rosterHolding({ ...lane, leaving: { at, reach: "worker" } })
  const deleting = rosterHolding({ ...lane, leaving: { at, reach: "worker", end: "delete" } })

  const [archived] = await createWorkerRoster({ root: before, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()
  const [deleted] = await createWorkerRoster({ root: deleting, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()

  expect(archived!.leaving).toEqual({ at, reach: "worker", end: "archive" })
  expect(deleted!.leaving).toEqual({ at, reach: "worker", end: "delete" })
})

test("a key the roster never knew is still refused", async () => {
  const root = rosterHolding({ ...lane, somethingElse: "no" })

  await expect(createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow()
})

test("a conversation-only Worker recipe and workspace survive roster decoding without acquiring checkout fields", async () => {
  const root = rosterHolding({
    ...lane,
    workspace: { mode: "conversation" },
    launch: { workspace: { mode: "conversation" } },
  })
  const [entry] = await createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()
  expect(entry?.workspace).toEqual({ mode: "conversation" })
  expect(entry?.launch?.workspace).toEqual({ mode: "conversation" })
  const invalid = rosterHolding({ ...lane, workspace: { mode: "conversation", cwd: "/tmp/clone" } })
  await expect(createWorkerRoster({ root: invalid, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow()
})

test("a saved account must be a nonempty name", async () => {
  const root = rosterHolding({ ...lane, launch: { workspace: { mode: "conversation" }, account: "" } })
  await expect(createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow()
})

test("a saved launch preview rejects a guessed model instead of rewriting it on reopen", async () => {
  const root = rosterHolding({ ...lane, launch: { workspace: { mode: "conversation" }, launchPreview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "guessed", value: "default" }, effort: { kind: "unknown" },
  } } })
  await expect(createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow()
})

test("a saved launch recipe remains readable after its repository is removed from settings", async () => {
  const root = rosterHolding({
    ...lane,
    launch: { workspace: { mode: "isolated", repository: "repo", branch: "work" } },
  })
  const entries = await createWorkerRoster({ root, catalog: repositoriesOf([]), upkeep: { now: () => 0, warn: () => {} } }).entries()
  expect(entries[0]?.launch?.workspace).toEqual({ mode: "isolated", repository: "repo", branch: "work" })
})

test("a saved launch recipe still refuses a non-text repository", async () => {
  const root = rosterHolding({
    ...lane,
    launch: { workspace: { mode: "isolated", repository: 42 } },
  })
  await expect(createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow()
})

test("a Worker's done word is kept whole — its sentence, its PR or none — and a PR that is not a number is refused", async () => {
  const said = await createWorkerRoster({ catalog, upkeep: { now: () => 0, warn: () => {} }, root: rosterHolding({ ...lane, done: { at: "2026-09-12T03:46:00.000Z", summary: "Pushed the fix; PR is up.", pr: 42 } }) }).entries()
  expect(said[0]!.done).toEqual({ at: "2026-09-12T03:46:00.000Z", summary: "Pushed the fix; PR is up.", pr: 42, inputRevision: null })
  const none = await createWorkerRoster({ catalog, upkeep: { now: () => 0, warn: () => {} }, root: rosterHolding({ ...lane, done: { at: "2026-09-12T03:46:00.000Z", summary: "Nothing to push.", pr: null } }) }).entries()
  expect(none[0]!.done?.pr).toBeNull()
  await expect(createWorkerRoster({ catalog, upkeep: { now: () => 0, warn: () => {} }, root: rosterHolding({ ...lane, done: { at: "x", summary: "s", pr: "42" } }) }).entries()).rejects.toThrow()
})
