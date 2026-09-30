import { expect, test } from "bun:test"

import { projectWorkers } from "./worker-projection"
import type { RosterEntry } from "./worker-roster"

const entry = (slot: string, changes: Partial<RosterEntry> = {}): RosterEntry => ({
  slot,
  sessionId: `session-${slot}`,
  role: "frontline",
  origin: { kind: "user" },
  supervisor: null,
  root: slot,
  goal: slot,
  ...changes,
})

test("an absent session is unknown to Day, while explicit archive and departure are retirement facts", () => {
  const workers = projectWorkers([
    entry("missing"),
    entry("archived", { archived: true }),
    entry("departed", { departed: true }),
  ], []).workers

  expect(workers.map((worker) => [worker.slot, worker.state, worker.retirement])).toEqual([
    ["missing", "departed", undefined],
    ["archived", "archived", { kind: "archived" }],
    ["departed", "departed", { kind: "departed" }],
  ])
})

test("a New worker draft stands off the rows and the ungrouped lane, and is listed with its workspace among the drafts", () => {
  const draft = entry("draft", { goal: "New worker", provisional: true, recipe: { workspace: { mode: "conversation" }, interactive: true } })
  const projection = projectWorkers([entry("real"), draft], [
    { id: "session-real", displayName: "worker:real · Real", alive: true },
    { id: "session-draft", displayName: "worker:draft · New worker", alive: true, unlisted: true },
    { id: "session-orphan", displayName: "Nobody's", alive: true, unlisted: true },
  ])
  expect(projection.workers.map((worker) => worker.slot)).toEqual(["real"])
  expect(projection.drafts).toEqual([{ slot: "draft", sessionId: "session-draft", workspace: { mode: "conversation" } }])
  expect(projection.ungrouped).toEqual([])
})
