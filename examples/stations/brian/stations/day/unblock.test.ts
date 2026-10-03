import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Removing a blocker (the refusal audit): Day never touches the tracker. On
 * Brian's word — his own press, or a proposal of the assistant he took — it
 * asks Backlog to `unblock`, and undoing that act asks Backlog to `reblock`.
 */

import { describe, expect, test } from "bun:test"

import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import { REBLOCK, UNBLOCK } from "./lib/published-items"
import type { Outcome } from "./lib/request-pass"
import { askUnblock, heardUnblocks, unblockLinesOf, unblockOpeningsOf } from "./unblock"
import { stepOf, steppedState } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const at = (time: string): number => Date.parse(`2026-09-30T${time}:00-03:00`)
const undo = (state: State): State => steppedState(state, stepOf(state.undo, "undo"), at("19:00"), testIds)
const redo = (state: State): State => steppedState(state, stepOf(state.undo, "redo"), at("19:05"), testIds)
const answered = (id: string, outcome: Outcome<unknown>) => new Map([[id, outcome]])
const settled = (result: unknown): Outcome<unknown> => ({ state: "settled", result, at: "2026-09-30T21:45:00.000Z" })
const refusedWith = (refusal: string): Outcome<unknown> => ({ state: "refused", refusal, at: "2026-09-30T21:45:00.000Z" })

describe("asking Backlog to remove a blocker", () => {
  test("opens Backlog's unblock by both keys, logs it, and is an act ⌘Z walks", () => {
    const asked = askUnblock(EMPTY_STATE, { key: "ONE-13", blockedBy: "ONE-11" }, at("18:40"))
    expect(asked.request).toEqual({ id: asked.state.unblocks[0]!.id, kind: UNBLOCK, input: { key: "ONE-13", blockedBy: "ONE-11" } })
    expect(asked.state.unblocks).toEqual([{ id: asked.request.id, key: "ONE-13", blockedBy: "ONE-11", state: "asked", reason: "", at: at("18:40") }])
    expect(asked.state.log.at(-1)?.what).toBe("asked Backlog to remove ONE-11 blocking ONE-13")
    expect(asked.state.undo.last.what).toBe("removed ONE-11 blocking ONE-13")
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(asked.state))))).toEqual(asked.state)
  })

  test("is refused asked twice while Backlog has not answered, and with keys that are not two", () => {
    const asked = askUnblock(EMPTY_STATE, { key: "ONE-13", blockedBy: "ONE-11" }, at("18:40"))
    expect(() => askUnblock(asked.state, { key: "ONE-13", blockedBy: "ONE-11" }, at("18:41"))).toThrow("Backlog was already asked to remove ONE-11 blocking ONE-13.")
    expect(() => askUnblock(EMPTY_STATE, { key: "ONE-13", blockedBy: "ONE-13" }, at("18:41"))).toThrow("Name the ticket and the one that blocks it, each by its key.")
  })
})

describe("what Backlog answers", () => {
  const asked = askUnblock(EMPTY_STATE, { key: "ONE-13", blockedBy: "ONE-11" }, at("18:40"))
  const id = asked.request.id

  test("unblocked stands in Day's record and Log; refused keeps Backlog's words; each answer is heard once", () => {
    const done = heardUnblocks(asked.state, answered(id, settled({ unblocked: "ONE-13" })), at("18:45"))
    expect(done.state.unblocks[0]).toMatchObject({ state: "unblocked" })
    expect(done.state.log.at(-1)?.what).toBe("Backlog removed ONE-11 blocking ONE-13")
    expect(done.heard).toEqual([id])
    const refused = heardUnblocks(asked.state, answered(id, refusedWith("No such relation.")), at("18:45"))
    expect(refused.state.unblocks[0]).toMatchObject({ state: "refused", reason: "No such relation." })
    expect(refused.state.log.at(-1)?.what).toBe("Backlog did not remove ONE-11 blocking ONE-13 · No such relation.")
    expect(heardUnblocks(asked.state, answered(id, { state: "pending" }), at("18:45"))).toEqual({ state: asked.state, heard: [] })
  })

  test("undo asks Backlog to put the blocker back, and Day forgets it once Backlog has; redo asks nothing again", () => {
    const done = heardUnblocks(asked.state, answered(id, settled({ unblocked: "ONE-13" })), at("18:45")).state
    const back = undo(done)
    expect(back.unblocks).toMatchObject([{ id, state: "reblocking" }])
    expect(unblockOpeningsOf(back)).toEqual([{ id: `reblock-${id}`, kind: REBLOCK, input: { key: "ONE-13", blockedBy: "ONE-11" } }])
    expect(redo(back).unblocks).toMatchObject([{ id, state: "reblocking" }])
    const put = heardUnblocks(back, answered(`reblock-${id}`, settled({ reblocked: "ONE-13" })), at("19:10"))
    expect(put.state.unblocks).toEqual([])
    expect(put.state.log.at(-1)?.what).toBe("Backlog put back ONE-11 blocking ONE-13")
    const kept = heardUnblocks(back, answered(`reblock-${id}`, refusedWith("The tracker is down.")), at("19:10"))
    expect(kept.state.unblocks).toMatchObject([{ state: "reblocking", reason: "The tracker is down." }])
    expect(unblockOpeningsOf(kept.state)).toEqual([])
  })

  test("undone before Backlog answered, the unblock answer is heard and the reblock follows it; a refused one is forgotten at once", () => {
    const back = undo(asked.state)
    expect(unblockOpeningsOf(back).map((opening) => opening.kind)).toEqual([REBLOCK])
    expect(heardUnblocks(back, answered(id, settled({ unblocked: "ONE-13" })), at("19:01")).heard).toEqual([id])
    const refused = heardUnblocks(asked.state, answered(id, refusedWith("No.")), at("18:45")).state
    expect(undo(refused).unblocks).toEqual([])
  })

  test("an unblock not answered yet is opened again under its id", () => {
    expect(unblockOpeningsOf(asked.state)).toEqual([asked.request])
  })

  test("the assistant reads each one, a line", () => {
    const done = heardUnblocks(asked.state, answered(id, settled({ unblocked: "ONE-13" })), at("18:45")).state
    expect(unblockLinesOf([...asked.state.unblocks, ...done.unblocks])).toEqual(["ONE-13 · ONE-11 blocks it · asked, Backlog has not answered", "ONE-13 · ONE-11 no longer blocks it"])
  })
})
