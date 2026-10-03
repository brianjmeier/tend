import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Wrap up: the day's end, once per planning day. What is left over — not
 * done, not running — goes to Later; what finished is filed to the Log;
 * running work stays where it is. One press is one entry in the edit
 * history. Skip tonight skips the evening's run. The north is not moved.
 */

import { describe, expect, test } from "bun:test"

import { textName, type Block } from "./block"
import { NO_ITEMS, type Items } from "./lib/published-items"
import { EMPTY_STATE, hasRunOn, type State } from "./memory"
import { agreeNorth } from "./north"
import type { WorkerStart } from "./start"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"
import { isWrapUpDue, skipTonight, SKIPPED_TONIGHT, WRAPPED_UP, wrapUp } from "./wrap-up"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const at = (time: string, date = "2026-09-21"): number => Date.parse(`${date}T${time}:00-03:00`)
const block = (id: string, line: string, from: string, to: string, date = "2026-09-21"): Block => ({ id, name: textName(line, false), start: at(from, date), end: at(to, date), reason: "", repository: "" })

const WIRE: Block = { id: "b-wire", name: { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: true }, start: at("09:00"), end: at("10:00"), reason: "", repository: "" }
const LOOP = block("b-loop", "Close the loop", "13:00", "15:00")
const NOTES = block("b-notes", "Tidy the intake notes", "18:00", "19:00")
const INTAKE = block("b-intake", "Backlog intake", "11:00", "13:00")
const READ = block("b-read", "Read path", "15:00", "16:00")
const YESTERDAY = block("b-yesterday", "Yesterday's block", "10:00", "11:00", "2026-09-20")
const ACCEPTED: WorkerStart = { state: "accepted", requestId: "start-b-intake-1", slot: "slot-7", block: "b-intake", at: at("09:30") }
const ASKED: WorkerStart = { state: "asked", requestId: "start-b-read-1", block: "b-read", at: at("14:50") }
const REFUSED: WorkerStart = { state: "refused", requestId: "start-b-loop-1", refusal: "No repository.", block: "b-loop", at: at("12:00") }

const TEND = { kind: "project" as const, id: "p-tend", name: "Tend" }
const norths = agreeNorth([], { scope: TEND, line: "One working station flow, end to end.", steer: [], approver: { kind: "user" }, at: at("09:05") }).norths

const day: State = { ...EMPTY_STATE, blocks: [WIRE, LOOP, NOTES, INTAKE, READ, YESTERDAY], starts: [ACCEPTED, ASKED, REFUSED], norths }
const FIVE = at("17:00")

describe("Wrap up files what finished and moves what is left over to Later", () => {
  const wrapped = wrapUp(day, clock, NO_ITEMS, FIVE)

  test("what is left over today — not done, not running — leaves the day for Later, a row each, stamped with the time", () => {
    expect(wrapped.state.blocks.map((each) => each.id)).toEqual(["b-wire", "b-intake", "b-read", "b-yesterday"])
    expect(wrapped.state.later).toEqual([
      { id: "b-loop", name: LOOP.name, at: FIVE, isParked: false, isFiling: false, reason: "" },
      { id: "b-notes", name: NOTES.name, at: FIVE, isParked: false, isFiling: false, reason: "" },
    ])
    expect(wrapped.dropped).toEqual([LOOP, NOTES])
  })

  test("running work stays where it is: a block whose worker was asked for or accepted never goes to Later", () => {
    expect(wrapped.state.blocks).toContainEqual(INTAKE)
    expect(wrapped.state.blocks).toContainEqual(READ)
    expect(wrapped.state.starts).toEqual(day.starts)
  })

  test("a block on tonight's list stays in the day for Night to start (slice 8)", () => {
    const listed: State = { ...day, night: { ...day.night, list: [{ ref: { kind: "block", id: "b-loop" }, note: "", at: at("16:00") }] } }
    const kept = wrapUp(listed, clock, NO_ITEMS, FIVE)
    expect(kept.state.blocks.map((each) => each.id)).toContain("b-loop")
    expect(kept.state.later.map((row) => row.id)).toEqual(["b-notes"])
  })

  test("what finished is filed to the Log, and stays drawn where it stood today", () => {
    expect(wrapped.state.blocks).toContainEqual(WIRE)
    expect(wrapped.state.log).toEqual([
      { at: FIVE, what: `${WRAPPED_UP} · 2 to Later · 1 to the log`, refers: { kind: "none", id: "" } },
      { at: FIVE, what: "done · Wire the day cut", refers: { kind: "block", id: "b-wire" } },
      { at: FIVE, what: "to Later · Close the loop", refers: { kind: "block", id: "b-loop" } },
      { at: FIVE, what: "to Later · Tidy the intake notes", refers: { kind: "block", id: "b-notes" } },
    ])
  })

  test("another day's blocks are not today's to wrap up", () => {
    expect(wrapped.state.blocks).toContainEqual(YESTERDAY)
  })

  test("a block is done by the latest words its source published", () => {
    const items: Items = { source: "Tracker · ONE", publishedAt: at("16:59"), items: [{ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "", repository: "" }] }
    expect(wrapUp(day, clock, items, FIVE).state.later.map((row) => row.id)).toEqual(["b-wire", "b-loop", "b-notes"])
  })

  test("the north is not moved", () => {
    expect(wrapped.state.norths).toBe(day.norths)
    expect(wrapped.state.approvals).toBe(day.approvals)
  })

  test("it is one act: one entry in the edit history, and one undo puts every block back and takes every row away", () => {
    expect(wrapped.state.undo.entries).toHaveLength(1)
    expect(wrapped.state.undo.last).toMatchObject({ kind: "act", what: "wrapped up · 2 to Later · 1 to the log", ids: ["b-loop", "b-notes"] })
    const undone = steppedState(wrapped.state, stepOf(wrapped.state.undo, "undo"), at("17:05"), testIds)
    expect(undone.blocks.map((each) => each.id).sort()).toEqual(day.blocks.map((each) => each.id).sort())
    expect(undone.later).toEqual([])
    expect(undone.log.at(-1)).toEqual({ at: at("17:05"), what: "undone · wrapped up · 2 to Later · 1 to the log", refers: { kind: "none", id: "" } })
  })

  test("with nothing left over it writes the log and pushes nothing onto the edit history", () => {
    const quiet = wrapUp({ ...day, blocks: [WIRE, INTAKE] }, clock, NO_ITEMS, FIVE)
    expect(quiet.state.undo).toBe(day.undo)
    expect(quiet.dropped).toEqual([])
    expect(quiet.state.log[0]).toEqual({ at: FIVE, what: `${WRAPPED_UP} · 0 to Later · 1 to the log`, refers: { kind: "none", id: "" } })
  })
})

describe("Wrap up is keyed by the planning day", () => {
  test("the timer runs once, while a later manual press can process new work without logging old completions twice", () => {
    const wrapped = wrapUp(day, clock, NO_ITEMS, FIVE).state
    expect(hasRunOn(wrapped, "wrap-up", "2026-09-21")).toBe(true)
    expect(isWrapUpDue(wrapped, clock, "17:00", at("17:30"))).toBe(false)
    const newBlock = block("b-new", "Evening follow-up", "18:00", "19:00")
    const repeated = wrapUp({ ...wrapped, blocks: [...wrapped.blocks, newBlock] }, clock, NO_ITEMS, at("18:30")).state
    expect(repeated.later.map((row) => row.id)).toContain("b-new")
    expect(repeated.log.filter((line) => line.what === "done · Wire the day cut")).toHaveLength(1)
    expect(repeated.log.filter((line) => line.what.startsWith("wrapped up ·"))).toHaveLength(2)
    const undone = steppedState(wrapped, stepOf(wrapped.undo, "undo"), at("17:05"), testIds)
    expect(wrapUp(undone, clock, NO_ITEMS, at("18:00")).state.later.map((row) => row.id)).toEqual(["b-loop", "b-notes"])
  })

  test("a 21:00 Wrap up in Buenos Aires is tonight's, though UTC has turned; the next planning day runs again", () => {
    const late = wrapUp(day, clock, NO_ITEMS, at("21:00")).state
    expect(late.ran["wrap-up"]).toBe("2026-09-21")
    expect(wrapUp(late, clock, NO_ITEMS, at("23:59")).state.log.filter((line) => line.what === "done · Wire the day cut")).toHaveLength(1)
    expect(wrapUp(late, clock, NO_ITEMS, at("17:00", "2026-09-22")).state.ran["wrap-up"]).toBe("2026-09-22")
  })
})

describe("the evening run is due at the Wrap up time", () => {
  test("not before the time, and from the time on until it ran", () => {
    expect(isWrapUpDue(day, clock, "17:00", at("16:59"))).toBe(false)
    expect(isWrapUpDue(day, clock, "17:00", FIVE)).toBe(true)
    expect(isWrapUpDue(day, clock, "17:00", at("17:59"))).toBe(true)
    expect(isWrapUpDue(day, clock, "17:00", at("18:01"))).toBe(false)
    expect(isWrapUpDue(wrapUp(day, clock, NO_ITEMS, FIVE).state, clock, "17:00", at("17:01"))).toBe(false)
  })

  test("a time the clocks skip is due when the shifted time comes", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    expect(isWrapUpDue(EMPTY_STATE, madrid, "02:30", Date.parse("2026-03-29T01:29:00Z"))).toBe(false)
    expect(isWrapUpDue(EMPTY_STATE, madrid, "02:30", Date.parse("2026-03-29T01:30:00Z"))).toBe(true)
  })
})

describe("Skip tonight", () => {
  const skipped = skipTonight(day, clock, at("15:00"))

  test("skips tonight's run: it is not due, and it says so in the log", () => {
    expect(isWrapUpDue(skipped, clock, "17:00", at("18:00"))).toBe(false)
    expect(hasRunOn(skipped, SKIPPED_TONIGHT, "2026-09-21")).toBe(true)
    expect(skipped.log).toEqual([{ at: at("15:00"), what: "Wrap up skipped tonight", refers: { kind: "none", id: "" } }])
    expect(skipped.blocks).toBe(day.blocks)
  })

  test("Skip is one undo entry; undo re-arms tonight and redo skips it again", () => {
    expect(skipped.undo.entries).toHaveLength(1)
    const undone = steppedState(skipped, stepOf(skipped.undo, "undo"), at("15:01"), testIds)
    expect(isWrapUpDue(undone, clock, "17:00", FIVE)).toBe(true)
    const redone = steppedState(undone, stepOf(undone.undo, "redo"), at("15:02"), testIds)
    expect(isWrapUpDue(redone, clock, "17:00", FIVE)).toBe(false)
  })

  test("skips one evening only: the next day's run is due again", () => {
    expect(isWrapUpDue(skipped, clock, "17:00", at("17:00", "2026-09-22"))).toBe(true)
  })

  test("the press still wraps up a skipped evening", () => {
    expect(wrapUp(skipped, clock, NO_ITEMS, at("18:00")).state.later.map((row) => row.id)).toEqual(["b-loop", "b-notes"])
  })

  test("it is refused twice, and once the day is wrapped up", () => {
    expect(() => skipTonight(skipped, clock, at("15:01"))).toThrow("Tonight's Wrap up is already skipped.")
    expect(() => skipTonight(wrapUp(day, clock, NO_ITEMS, FIVE).state, clock, at("17:01"))).toThrow("The day is already wrapped up: it ran at 17:00.")
  })
})
