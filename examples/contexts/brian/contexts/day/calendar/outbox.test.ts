import { expect, test } from "bun:test"

import type { Block } from "../block"
import {
  beginCalendarStep, decodeCalendarOutbox, EMPTY_CALENDAR_OUTBOX, encodeCalendarOutbox,
  enqueueCalendarWrites, failedCalendarWrite, retireCalendarWrites, sentCalendarWrite,
} from "./outbox"

const AT = Date.parse("2026-09-21T13:12:00Z")
const block: Block = { id: "block-one", name: { kind: "text", line: "Build Day", isResolving: false }, start: AT, end: AT + 3_600_000, reason: "", repository: "tend" }

test("each calendar intent carries the same stable block identity and operation token after restart", () => {
  const first = enqueueCalendarWrites(EMPTY_CALENDAR_OUTBOX, [{ kind: "blockCut", block }], AT)
  expect(first.writes).toMatchObject([{ id: "calendar:block-one:1", blockId: "block-one", kind: "blockCut", block }])
  const restored = decodeCalendarOutbox(encodeCalendarOutbox(first))
  expect(restored).toEqual(first)
  const moved = enqueueCalendarWrites(restored, [{ kind: "blockMoved", block: { ...block, start: AT + 60_000 } }], AT + 1)
  expect(moved.writes.map((write) => write.id)).toEqual(["calendar:block-one:1", "calendar:block-one:2"])
})

test("a refusal keeps the same write retryable and success clears only that write", () => {
  const queued = enqueueCalendarWrites(EMPTY_CALENDAR_OUTBOX, [{ kind: "blockCut", block }, { kind: "blockDropped", block }], AT)
  const failed = failedCalendarWrite(queued, queued.writes[0]!.id, "Calendar unavailable", AT + 1)
  expect(failed.writes[0]).toMatchObject({ id: "calendar:block-one:1", lastError: "Calendar unavailable", attemptedAt: AT + 1 })
  expect(sentCalendarWrite(failed, queued.writes[0]!.id).writes).toMatchObject([{ id: "calendar:block-one:2", kind: "blockDropped" }])
})

test("one undo claim keeps its outbound ids until every provider write has landed", () => {
  const claimed = beginCalendarStep(EMPTY_CALENDAR_OUTBOX, [{ kind: "blockMoved", block }], "undo", 2, AT)
  expect(claimed.step).toEqual({ direction: "undo", position: 2, at: AT, writeIds: ["calendar:block-one:1"] })
  expect(decodeCalendarOutbox(encodeCalendarOutbox(claimed))).toEqual(claimed)
  expect(() => beginCalendarStep(claimed, [{ kind: "blockDropped", block }], "redo", 2, AT + 1)).toThrow("already pending")
  expect(sentCalendarWrite(claimed, claimed.writes[0]!.id)).toMatchObject({ writes: [], step: { direction: "undo", position: 2 } })
})

test("read-only retirement persists write evidence and never puts it back in the replay queue", () => {
  const queued = beginCalendarStep(EMPTY_CALENDAR_OUTBOX, [{ kind: "blockMoved", block }], "undo", 2, AT)
  const retired = retireCalendarWrites(queued)
  expect(retired).toMatchObject({ next: 2, writes: [], step: null, retired: queued.writes, retiredSteps: [queued.step] })
  expect(decodeCalendarOutbox(encodeCalendarOutbox(retired))).toEqual(retired)
  expect(retireCalendarWrites(retired)).toBe(retired)
  expect(enqueueCalendarWrites(retired, [{ kind: "blockCut", block }], AT + 1).writes.map((write) => write.id)).toEqual(["calendar:block-one:2"])
})
