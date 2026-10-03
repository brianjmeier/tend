import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
import { describe, expect, test } from "bun:test"

import { textName, type Block } from "./block"
import { EMPTY_STATE, type State } from "./memory"
import { acted, FOCUS_UNTOUCHED, LATER_UNTOUCHED, NO_STEP, outboundOf, refusedStep, stepOf, steppedState, UNDO_HEIGHT } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)

const LOOP: Block = { id: "b-loop", name: textName("Close the loop", false), start: at("13:00"), end: at("15:00"), reason: "", repository: "" }
const WIRE: Block = { id: "b-wire", name: textName("Wire the cut", false), start: at("11:30"), end: at("12:00"), reason: "", repository: "" }
const moved = (block: Block, start: string, end: string): Block => ({ ...block, start: at(start), end: at(end) })

const cut = (state: State, block: Block, when = "10:12"): State =>
  acted(state, { ...state, blocks: [...state.blocks, block] }, { what: `cut ${block.id}`, before: [], after: [block], later: LATER_UNTOUCHED }, at(when))

const move = (state: State, block: Block, to: Block, when = "10:20"): State =>
  acted(state, { ...state, blocks: state.blocks.map((each) => (each.id === block.id ? to : each)) }, { what: `moved ${block.id}`, before: [block], after: [to], later: LATER_UNTOUCHED }, at(when))

const undo = (state: State, when = "10:30"): State => steppedState(state, stepOf(state.undo, "undo"), at(when), testIds)
const redo = (state: State, when = "10:31"): State => steppedState(state, stepOf(state.undo, "redo"), at(when), testIds)

describe("every act pushes one entry at the position", () => {
  test("an act is one entry, and the corner names it", () => {
    const after = cut(EMPTY_STATE, LOOP)
    expect(after.undo.entries).toEqual([{ what: "cut b-loop", before: [], after: [LOOP], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED }])
    expect(after.undo.position).toBe(1)
    expect(after.undo.last).toEqual({ kind: "act", isRefused: false, what: "cut b-loop", reason: "", ids: ["b-loop"], at: at("10:12") })
  })

  test("an act that moves several blocks is one entry, and one undo puts every one of them back together", () => {
    const day = { ...EMPTY_STATE, blocks: [WIRE, LOOP] }
    const recut = acted(day, { ...day, blocks: [moved(WIRE, "14:00", "14:30"), moved(LOOP, "15:00", "17:00")] }, { what: "took the re-cut", before: [WIRE, LOOP], after: [moved(WIRE, "14:00", "14:30"), moved(LOOP, "15:00", "17:00")], later: LATER_UNTOUCHED }, at("10:12"))
    expect(recut.undo.entries).toHaveLength(1)
    expect(undo(recut).blocks).toEqual([WIRE, LOOP])
  })
})

describe("undo walks back and redo walks forward", () => {
  const day = move(cut(EMPTY_STATE, LOOP), LOOP, moved(LOOP, "14:00", "16:00"))

  test("undo puts back the last act, then the one before it", () => {
    const once = undo(day)
    expect(once.blocks).toEqual([LOOP])
    expect(once.undo.position).toBe(1)
    const twice = undo(once)
    expect(twice.blocks).toEqual([])
    expect(twice.undo.position).toBe(0)
  })

  test("redo walks forward again, in order, and the entries stay where they were", () => {
    const back = undo(undo(day))
    expect(redo(back).blocks).toEqual([LOOP])
    expect(redo(redo(back)).blocks).toEqual([moved(LOOP, "14:00", "16:00")])
    expect(redo(redo(back)).undo.entries).toEqual(day.undo.entries)
  })

  test("with nothing behind the position there is nothing to undo, and nothing ahead of it nothing to redo", () => {
    expect(stepOf(EMPTY_STATE.undo, "undo")).toBe(NO_STEP)
    expect(stepOf(day.undo, "redo")).toBe(NO_STEP)
    expect(steppedState(day, NO_STEP, at("10:30"), testIds)).toBe(day)
  })

  test("each step is a line in the day's log, and the corner names what it did", () => {
    const once = undo(day)
    expect(once.log.at(-1)).toEqual({ at: at("10:30"), what: "undone · moved b-loop", refers: { kind: "block", id: "b-loop" } })
    expect(once.undo.last).toEqual({ kind: "undo", isRefused: false, what: "moved b-loop", reason: "", ids: ["b-loop"], at: at("10:30") })
    expect(redo(once).log.at(-1)).toEqual({ at: at("10:31"), what: "redone · moved b-loop", refers: { kind: "block", id: "b-loop" } })
  })

  test("a fresh act after an undo drops everything ahead of the position", () => {
    const fresh = cut(undo(day), WIRE, "10:40")
    expect(fresh.undo.entries.map((entry) => entry.what)).toEqual(["cut b-loop", "cut b-wire"])
    expect(fresh.undo.position).toBe(2)
    expect(stepOf(fresh.undo, "redo")).toBe(NO_STEP)
  })

  test("a name the publisher resolved since stays on the block when its span goes back", () => {
    const resolved = { ...day, blocks: [{ ...moved(LOOP, "14:00", "16:00"), name: { kind: "ticket" as const, id: "t-1", key: "ONE-1", title: "Close the loop", isDone: false } }] }
    expect(undo(resolved).blocks).toEqual([{ ...LOOP, name: resolved.blocks[0]!.name }])
  })
})

describe("the stack is bounded by its height, never by the day", () => {
  test(`past ${UNDO_HEIGHT} entries the oldest falls off the bottom`, () => {
    const blocks = Array.from({ length: UNDO_HEIGHT + 1 }, (_, index): Block => ({ ...LOOP, id: `b-${index}` }))
    const full = blocks.reduce((state, block) => cut(state, block), EMPTY_STATE)
    expect(full.undo.entries).toHaveLength(UNDO_HEIGHT)
    expect(full.undo.position).toBe(UNDO_HEIGHT)
    expect(full.undo.entries[0]!.what).toBe("cut b-1")
  })

  test("an act from yesterday is undone today like any other", () => {
    const yesterday = cut(EMPTY_STATE, { ...LOOP, start: at("13:00") - 86_400_000, end: at("15:00") - 86_400_000 })
    expect(undo(yesterday, "10:30").blocks).toEqual([])
  })
})

describe("the outbound half of a step", () => {
  const day = move(cut(EMPTY_STATE, LOOP), LOOP, moved(LOOP, "14:00", "16:00"))

  test("undoing a move moves the block back; undoing a cut drops it; redoing a cut cuts it again", () => {
    expect(outboundOf(day.blocks, stepOf(day.undo, "undo"))).toEqual([{ kind: "blockMoved", block: LOOP }])
    const once = undo(day)
    expect(outboundOf(once.blocks, stepOf(once.undo, "undo"))).toEqual([{ kind: "blockDropped", block: LOOP }])
    const twice = undo(once)
    expect(outboundOf(twice.blocks, stepOf(twice.undo, "redo"))).toEqual([{ kind: "blockCut", block: LOOP }])
  })

  test("a step whose outbound failed lands nothing: the blocks and the position stand, and the reason is on the rows it touched", () => {
    const refused = refusedStep(day, stepOf(day.undo, "undo"), "Google refused the write.", at("10:30"))
    expect(refused.blocks).toEqual(day.blocks)
    expect(refused.undo.position).toBe(day.undo.position)
    expect(refused.undo.entries).toEqual(day.undo.entries)
    expect(refused.undo.last).toEqual({ kind: "undo", isRefused: true, what: "moved b-loop", reason: "Google refused the write.", ids: ["b-loop"], at: at("10:30") })
    expect(refused.log).toEqual(day.log)
  })

  test("the next act clears the reason", () => {
    const refused = refusedStep(day, stepOf(day.undo, "undo"), "Google refused the write.", at("10:30"))
    expect(cut(refused, WIRE, "10:40").undo.last).toMatchObject({ kind: "act", isRefused: false, reason: "" })
  })
})
