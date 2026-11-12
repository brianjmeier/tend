import { expect, test } from "bun:test"

import type { BoardComment } from "../../../../packages/boards/src/board-comments"
import type { WireSnapshot } from "../state/state-document"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import { withoutDraftCommentsInSnapshot, withoutDraftCommentsSource } from "./draft-privacy"

const comment = (id: string, state: "draft" | "sent"): BoardComment => ({
  id,
  target: { shape: "a", at: { x: 0, y: 0 } },
  author: "user",
  body: `${state} words`,
  state,
  revision: 1,
  createdAt: "2026-09-23T10:00:00.000Z",
  ...(state === "sent" ? { sentAt: "2026-09-23T10:01:00.000Z", to: "sess-plan" } : {}),
})

const snapshot = (revision: number, comments: BoardComment[]): WireSnapshot => ({
  revision,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: [{
    id: "planner", title: "Planner", updatedRevision: 0, draw: null, childRoles: [], view: null, frame: null,
    boards: { notes: { revision: 1, shapes: [], comments } },
    sessions: [{       id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Plan", alive: true, machine: "local", terminal: "fake",
      mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, board: { template: { id: "garden", regions: [] }, proposals: [] },
      conversation: {
        program: "pi", status: "idle", revision: 0, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 },
        boards: { review: { revision: 3, shapes: [], comments } },
      },
    }],
  }],
})

test("a station's board and a conversation's board both lose their drafts, and nothing else", () => {
  const redacted = withoutDraftCommentsInSnapshot(snapshot(7, [comment("bc-1", "sent"), comment("bc-2", "draft")]))
  expect(redacted.stations[0]!.boards!.notes!.comments!.map(({ id }) => id)).toEqual(["bc-1"])
  expect(redacted.stations[0]!.sessions[0]!.conversation!.boards!.review!.comments!.map(({ id }) => id)).toEqual(["bc-1"])
  expect(redacted.revision).toBe(7)
  expect(redacted.stations[0]!.sessions[0]!.conversation!.boards!.review!.revision).toBe(3)
})

test("a snapshot holding no draft is handed on as it is; each upstream snapshot is projected once for every reader", () => {
  const clean = snapshot(1, [comment("bc-1", "sent")])
  expect(withoutDraftCommentsInSnapshot(clean)).toBe(clean)

  let current = snapshot(2, [comment("bc-2", "draft")])
  const listeners = new Set<(next: WireSnapshot) => void>()
  const upstream: SnapshotSource = {
    current: () => current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const source = withoutDraftCommentsSource(upstream)
  const first = source.current()
  expect(source.current()).toBe(first)
  expect(JSON.stringify(first)).not.toContain("draft words")
  const heard: WireSnapshot[] = []
  source.subscribe((next) => heard.push(next))
  source.subscribe((next) => heard.push(next))
  current = snapshot(3, [comment("bc-3", "draft"), comment("bc-4", "sent")])
  for (const listener of listeners) listener(current)
  expect(heard).toHaveLength(2)
  expect(heard[0]).toBe(heard[1]!)
  expect(heard[0]!.stations[0]!.boards!.notes!.comments!.map(({ id }) => id)).toEqual(["bc-4"])
})
