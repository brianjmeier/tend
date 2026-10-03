import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Back-burner: a running block that left today's focus. Back-burner on a
 * block whose worker Workers accepted stamps when it left focus; Bring back
 * takes the stamp away. Each press is one entry in the edit history. A
 * back-burner block past one day stands on the closure list, computed by
 * rule and kept in the store for the planner to word.
 */

import { describe, expect, test } from "bun:test"

import { textName, type Block } from "./block"
import { backBurner, bringBack, closedState, decodeClosing, decodeFocus, encodeClosing, encodeFocus, focusOf, PLANNED } from "./focus"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import type { WorkerStart } from "./start"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const at = (time: string, date = "2026-09-21"): number => Date.parse(`${date}T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const rail = { start: at("09:00"), end: at("17:00") }

const INTAKE: Block = { id: "b-intake", name: textName("Backlog intake", false), start: at("11:00"), end: at("13:00"), reason: "", repository: "tend" }
const LOOP: Block = { id: "b-loop", name: textName("Close the loop", false), start: at("13:00"), end: at("15:00"), reason: "", repository: "tend" }
const ACCEPTED: WorkerStart = { state: "accepted", requestId: "start-b-intake-1", slot: "slot-7", block: "b-intake", at: at("09:30") }
const ASKED: WorkerStart = { state: "asked", requestId: "start-b-loop-1", block: "b-loop", at: at("09:31") }

const day: State = { ...EMPTY_STATE, blocks: [INTAKE, LOOP], starts: [ACCEPTED, ASKED] }
const undo = (state: State, when: string): State => steppedState(state, stepOf(state.undo, "undo"), at(when), testIds)
const redo = (state: State, when: string): State => steppedState(state, stepOf(state.undo, "redo"), at(when), testIds)

describe("Back-burner sets a running block beside the plan", () => {
  const burned = backBurner(day, "b-intake", at("10:12"))

  test("it stamps the block back-burner with the instant it left focus, and logs it", () => {
    expect(burned.focus).toEqual([{ block: "b-intake", focusState: "back-burner", leftFocusAt: at("10:12") }])
    expect(focusOf(burned.focus, "b-intake")).toEqual({ block: "b-intake", focusState: "back-burner", leftFocusAt: at("10:12") })
    expect(burned.log.at(-1)).toEqual({ at: at("10:12"), what: "back-burner · Backlog intake", refers: { kind: "block", id: "b-intake" } })
  })

  test("the block stays in the day with its worker: nothing leaves, nothing goes to Later", () => {
    expect(burned.blocks).toEqual([INTAKE, LOOP])
    expect(burned.starts).toEqual([ACCEPTED, ASKED])
    expect(burned.later).toEqual([])
  })

  test("a block with no stamp is planned", () => {
    expect(focusOf(burned.focus, "b-loop")).toBe(PLANNED)
  })

  test("it is one act: named in the corner, and one undo takes the stamp away; redo puts it back", () => {
    expect(burned.undo.entries).toHaveLength(1)
    expect(burned.undo.last).toMatchObject({ kind: "act", what: "back-burnered Backlog intake", ids: ["b-intake"] })
    const undone = undo(burned, "10:13")
    expect(undone.focus).toEqual([])
    expect(undone.blocks).toEqual([INTAKE, LOOP])
    expect(redo(undone, "10:14").focus).toEqual(burned.focus)
  })

  test("only a block whose worker Workers accepted is running: one asked for, or with none, is refused with the reason", () => {
    expect(() => backBurner(day, "b-loop", at("10:12"))).toThrow("Close the loop has no worker running: Back-burner sets aside a block whose worker runs.")
    expect(() => backBurner(day, "b-gone", at("10:12"))).toThrow("There is no block b-gone in the day.")
  })

  test("a block already on the back burner is refused", () => {
    expect(() => backBurner(burned, "b-intake", at("10:20"))).toThrow("Backlog intake is already on the back burner.")
  })
})

describe("Bring back returns it to the plan", () => {
  const burned = backBurner(day, "b-intake", at("10:12"))
  const brought = bringBack(burned, "b-intake", clock, rail, at("10:40"))

  test("the stamp goes and the block is planned again, where it stood, logged", () => {
    expect(brought.focus).toEqual([])
    expect(focusOf(brought.focus, "b-intake")).toBe(PLANNED)
    expect(brought.blocks).toEqual([INTAKE, LOOP])
    expect(brought.log.at(-1)).toEqual({ at: at("10:40"), what: "brought back · Backlog intake", refers: { kind: "block", id: "b-intake" } })
  })

  test("it is one act, and one undo puts the block back on the back burner with the instant it first left focus", () => {
    expect(brought.undo.entries).toHaveLength(2)
    expect(brought.undo.last).toMatchObject({ kind: "act", what: "brought back Backlog intake" })
    expect(undo(brought, "10:41").focus).toEqual([{ block: "b-intake", focusState: "back-burner", leftFocusAt: at("10:12") }])
  })

  test("a block not on the back burner is refused with the reason", () => {
    expect(() => bringBack(day, "b-intake", clock, rail, at("10:40"))).toThrow("Backlog intake is not on the back burner.")
  })

  test("after its old hours pass it lands in the first free hour, and Undo restores its old span and back-burner stamp", () => {
    const late = bringBack(burned, "b-intake", clock, rail, at("14:00"))
    expect(late.blocks.find((block) => block.id === "b-intake")).toMatchObject({ start: at("15:00"), end: at("16:00") })
    expect(late.log.at(-1)?.what).toBe("brought back · Backlog intake · 11:00 – 13:00 → 15:00 – 16:00")
    const undone = undo(late, "14:01")
    expect(undone.blocks.find((block) => block.id === "b-intake")).toEqual(INTAKE)
    expect(undone.focus).toEqual(burned.focus)
  })

  test("with no free time left it remains on the back burner", () => {
    expect(() => bringBack(burned, "b-intake", clock, rail, at("17:00"))).toThrow("Backlog intake stays on the back burner: no empty time remains today.")
    expect(burned.focus).toHaveLength(1)
  })
})

describe("the closure list: a back-burner block past one day", () => {
  const burned = backBurner(day, "b-intake", at("10:12"))

  test("a day to the minute is not past it: the list stays empty and the state is the same one", () => {
    const next = at("10:12", "2026-09-22")
    expect(closedState(burned, next)).toBe(burned)
  })

  test("past a day it joins the list with when it left focus and when it was listed, logged once", () => {
    const next = at("10:13", "2026-09-22")
    const listed = closedState(burned, next)
    expect(listed.closure).toEqual([{ block: "b-intake", leftFocusAt: at("10:12"), listedAt: next }])
    expect(listed.log.at(-1)).toEqual({ at: next, what: "back-burner past a day · Backlog intake", refers: { kind: "block", id: "b-intake" } })
    expect(closedState(listed, at("18:00", "2026-09-22"))).toBe(listed)
  })

  test("the list is in the order each left focus, the block's id apart two that left together", () => {
    const both = backBurner({ ...burned, starts: [ACCEPTED, { ...ACCEPTED, requestId: "r-2", block: "b-loop" }] }, "b-loop", at("09:00"))
    const listed = closedState(both, at("12:00", "2026-09-22"))
    expect(listed.closure.map((entry) => entry.block)).toEqual(["b-loop", "b-intake"])
  })

  test("brought back, or dropped from the day, it leaves the list", () => {
    const listed = closedState(burned, at("12:00", "2026-09-22"))
    expect(bringBack(listed, "b-intake", clock, { start: at("09:00", "2026-09-22"), end: at("17:00", "2026-09-22") }, at("12:05", "2026-09-22")).closure).toEqual([])
    expect(closedState({ ...listed, blocks: [LOOP] }, at("12:05", "2026-09-22")).closure).toEqual([])
  })
})

describe("the stamps and the list on disk", () => {
  test("they read back the same after a restart, instants written as UTC", () => {
    const listed = closedState(backBurner(day, "b-intake", at("10:12")), at("12:00", "2026-09-22"))
    const written = encodeState(listed)
    expect(written.focus).toEqual([{ block: "b-intake", focusState: "back-burner", leftFocusAt: "2026-09-21T13:12:00.000Z" }])
    expect(decodeState(JSON.parse(JSON.stringify(written)))).toEqual(listed)
    expect(decodeFocus(encodeFocus(listed.focus[0]!))).toEqual(listed.focus[0]!)
    expect(decodeClosing(encodeClosing(listed.closure[0]!))).toEqual(listed.closure[0]!)
  })

  test("a store written before back-burner holds no stamps and an empty list", () => {
    const { focus: _focus, closure: _closure, ...before } = encodeState(day)
    expect(decodeState(JSON.parse(JSON.stringify(before)))).toMatchObject({ focus: [], closure: [] })
  })

  test("a stamp that is not one is refused", () => {
    expect(() => decodeFocus({ block: "b-intake", focusState: "somewhere", leftFocusAt: "2026-09-21T13:12:00.000Z" })).toThrow("A back-burner stamp in day.json is not one")
  })
})
