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
