import { expect, test } from "bun:test"

import { migrateLegacyGoals } from "./goal-migration"
import { NO_ITEMS, type Items } from "./lib/published-items"
import { EMPTY_STATE } from "./memory"
import { agreeNorth } from "./north"

const at = Date.parse("2026-09-21T12:00:00Z")
const TEND = { kind: "project" as const, id: "p-tend", name: "Tend" }
const norths = agreeNorth([], { scope: TEND, line: "Make Day useful", steer: [], approver: { kind: "user" }, at }).norths
const block = (id: string, name: { kind: "project"; id: string; name: string; source: string; tickets: [] } | { kind: "ticket"; id: string; key: string; title: string; isDone: false }) => ({ id, name, start: at, end: at + 3_600_000, reason: "", repository: "tend" })
const project = block("b-project", { kind: "project", id: "p-tend", name: "Tend", source: "Tracker", tickets: [] })
const ticket = block("b-ticket", { kind: "ticket", id: "t-one", key: "ONE-1", title: "Wire Day", isDone: false })
const unrelated = block("b-other", { kind: "ticket", id: "t-other", key: "OTHER-1", title: "Other work", isDone: false })
const items: Items = { source: "Tracker", publishedAt: at, items: [{ kind: "project", id: "p-tend", key: "", title: "Tend", isDone: false, url: "", repository: "tend", tickets: [{ id: "t-one", key: "ONE-1", title: "Wire Day", isDone: false }] }] }

test("a saved project North becomes one independent Goal attached only to blocks and Workers that inherited it", () => {
  const before = { ...EMPTY_STATE, norths, blocks: [project, ticket, unrelated], starts: [{ state: "accepted" as const, requestId: "r-one", slot: "w-one", block: ticket.id, at }] }
  const migrated = migrateLegacyGoals(before, items)
  expect(migrated.goals).toMatchObject([{ line: "Make Day useful", repository: "tend", revision: 1 }])
  const id = migrated.goals[0]!.id
  expect(migrated.blocks.map((entry) => entry.goalId)).toEqual([id, id, undefined])
  expect(migrated.starts[0]!.goalId).toBe(id)
  expect(migrated.norths).toEqual(norths)
  expect(migrateLegacyGoals(migrated, items)).toBe(migrated)
})

test("a ticket can gain its inherited Goal when its project appears in the publisher's later projection", () => {
  const before = { ...EMPTY_STATE, norths, blocks: [ticket] }
  const first = migrateLegacyGoals(before, NO_ITEMS)
  expect(first.goals).toHaveLength(1)
  expect(first.blocks[0]!.goalId).toBeUndefined()
  const later = migrateLegacyGoals(first, items)
  expect(later.goals).toHaveLength(1)
  expect(later.blocks[0]!.goalId).toBe(first.goals[0]!.id)
})
