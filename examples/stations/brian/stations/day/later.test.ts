import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Later: what is on Brian's radar but not today, and never running. A
 * block leaves today for it (`Later`), a block he is in is set aside into it
 * stamped with the time (`Park`), a row goes back into today at the first
 * empty time from now (`Plan`), and a row or a block is dropped. Each act is
 * one entry in the edit history, and one undo puts the day and Later back
 * together. Filing a parked idea as a ticket is a request to the publisher,
 * opened on Brian's press and answered on a later tick.
 */

import { describe, expect, test } from "bun:test"

import { NOTHING_ASKED, type Asked } from "./asked"
import { textName, type Block, type BlockName } from "./block"
import { decodeLaterRow, dropBlock, dropRow, encodeLaterRow, filedState, fileRow, FILE_REQUEST, isKeptForRow, parkBlock, parkRow, planRow, toLater, type LaterRow } from "./later"
import { FILE_TICKET } from "./lib/published-items"
import { EMPTY_STATE, type State } from "./memory"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const RAIL = { start: at("09:00"), end: at("17:00") }

const PROJECT: BlockName = {
  kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE",
  tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }],
}
const DAY: Block = { id: "b-day", name: PROJECT, start: at("09:00"), end: at("11:30"), reason: "", repository: "" }
const LOOP: Block = { id: "b-loop", name: textName("Close the loop", false), start: at("13:00"), end: at("15:00"), reason: "", repository: "" }
const IDEA: LaterRow = { id: "l-idea", name: textName("A richer station layout", false), at: at("09:40"), isParked: true, isFiling: false, reason: "" }
const TICKET: LaterRow = { id: "l-4266", name: { kind: "ticket", id: "t-4266", key: "ONE-4266", title: "Retire Planner", isDone: false }, at: at("08:00"), isParked: false, isFiling: false, reason: "" }

const day: State = { ...EMPTY_STATE, blocks: [DAY, LOOP], later: [TICKET] }
const undo = (state: State): State => steppedState(state, stepOf(state.undo, "undo"), at("10:30"), testIds)

describe("Later moves a block out of today", () => {
  const moved = toLater(day, "b-loop", at("10:12"))

  test("the block leaves the day and stands in Later under its own name, stamped with when it went", () => {
    expect(moved.state.blocks).toEqual([DAY])
    expect(moved.state.later).toEqual([TICKET, { id: "b-loop", name: LOOP.name, at: at("10:12"), isParked: false, isFiling: false, reason: "" }])
    expect(moved.dropped).toEqual([LOOP])
  })

  test("it is one act: logged, named in the corner, and one undo puts the block back and takes the row away", () => {
    expect(moved.state.log.at(-1)).toEqual({ at: at("10:12"), what: "block to Later · Close the loop", refers: { kind: "block", id: "b-loop" } })
    expect(moved.state.undo.last).toMatchObject({ kind: "act", what: "moved Close the loop to Later" })
    expect(undo(moved.state)).toMatchObject({ blocks: [DAY, LOOP], later: [TICKET] })
  })

  test("a block no longer in the day is refused with the reason", () => {
    expect(() => toLater(day, "b-gone", at("10:12"))).toThrow("There is no block b-gone in the day.")
  })

  test("a repository attached by hand survives Later and Plan, including a restart", () => {
    const attached = { ...LOOP, repository: "tend" }
    const moved = toLater({ ...day, blocks: [DAY, attached] }, "b-loop", at("10:12"))
    const row = moved.state.later.find((candidate) => candidate.id === "b-loop")!
    expect(row.repository).toBe("tend")
    expect(decodeLaterRow(JSON.parse(JSON.stringify(encodeLaterRow(row)))).repository).toBe("tend")
    const planned = planRow(moved.state, "b-loop", RAIL, clock, at("11:30"))
    expect(planned.state.blocks.find((candidate) => candidate.id === "b-loop")?.repository).toBe("tend")
  })

  test("a planned AFK event remains an AFK event through Later and Plan", () => {
    const coffee = { ...LOOP, id: "b-coffee", purpose: "afk" as const, name: { kind: "text" as const, line: "Coffee break", isResolving: false }, start: at("14:00"), end: at("14:20"), repository: "" }
    const moved = toLater({ ...day, blocks: [coffee] }, coffee.id, at("10:12"))
    const row = moved.state.later.find((candidate) => candidate.id === coffee.id)!
    expect(decodeLaterRow(JSON.parse(JSON.stringify(encodeLaterRow(row)))).purpose).toBe("afk")
    expect(row.durationMs).toBe(20 * 60_000)
    const replanned = planRow(moved.state, coffee.id, RAIL, clock, at("11:30")).state.blocks[0]!
    expect(replanned.purpose).toBe("afk")
    expect(replanned.end - replanned.start).toBe(20 * 60_000)
  })

  test("replanning a break skips a gap shorter than its planned duration", () => {
    const coffee = { ...IDEA, id: "b-coffee", purpose: "afk" as const, durationMs: 20 * 60_000, name: { kind: "text" as const, line: "Coffee break", isResolving: false } }
    const busy = { ...LOOP, start: at("11:45"), end: at("12:00") }
    const planned = planRow({ ...day, blocks: [busy], later: [coffee] }, coffee.id, RAIL, clock, at("11:30"))
    expect(planned.cut[0]).toMatchObject({ start: at("12:00"), end: at("12:20"), purpose: "afk" })
  })
})

describe("Park sets aside the block Brian is in", () => {
  test("an in-progress block leaves the day for Later, stamped parked at the time; one undo puts it back", () => {
    const parked = parkBlock(day, "b-day", clock, at("10:12"))
    expect(parked.state.blocks).toEqual([LOOP])
    expect(parked.state.later.at(-1)).toEqual({ id: "b-day", name: PROJECT, at: at("10:12"), isParked: true, isFiling: false, reason: "" })
    expect(parked.dropped).toEqual([DAY])
    expect(parked.state.log.at(-1)).toEqual({ at: at("10:12"), what: "block parked · Bring the Day station to life · 10:12", refers: { kind: "block", id: "b-day" } })
    expect(parked.state.undo.last).toMatchObject({ what: "parked Bring the Day station to life at 10:12" })
    expect(undo(parked.state)).toMatchObject({ blocks: [LOOP, DAY], later: [TICKET] })
  })

  test("a block not begun, or one already over, is refused with the reason: Park is for the block in progress", () => {
    expect(() => parkBlock(day, "b-loop", clock, at("10:12"))).toThrow("Close the loop is not in progress: Park sets aside the block you are in; Later moves one out of today.")
    expect(() => parkBlock(day, "b-day", clock, at("11:30"))).toThrow("Bring the Day station to life is not in progress")
  })

  test("Park on a row already in Later stamps it parked now; one undo takes the stamp back", () => {
    const parked = parkRow(day, "l-4266", at("10:12"))
    expect(parked.later).toEqual([{ ...TICKET, at: at("10:12"), isParked: true }])
    expect(parked.log.at(-1)).toEqual({ at: at("10:12"), what: "parked · Retire Planner", refers: { kind: "block", id: "l-4266" } })
    expect(undo(parked).later).toEqual([TICKET])
  })
})

describe("Later holds only work that is not running", () => {
  const running: State = { ...day, starts: [{ state: "accepted", requestId: "r-1", slot: "slot-7", block: "b-day", at: at("09:05") }, { state: "asked", requestId: "r-2", block: "b-loop", at: at("09:06") }] }

  test("Later or Park on a block whose worker runs, or is asked for, is refused with the reason, pointing at Back-burner", () => {
    expect(() => toLater(running, "b-day", at("10:12"))).toThrow("Bring the Day station to life has a worker: Later holds only work that is not running; Back-burner sets it beside the plan.")
    expect(() => parkBlock(running, "b-day", clock, at("10:12"))).toThrow("Bring the Day station to life has a worker")
    expect(() => toLater(running, "b-loop", at("10:12"))).toThrow("Close the loop has a worker")
  })

  test("a block whose worker Workers refused holds none, and goes to Later as any other", () => {
    const refused: State = { ...day, starts: [{ state: "refused", requestId: "r-3", refusal: "No slot.", block: "b-loop", at: at("09:06") }] }
    expect(toLater(refused, "b-loop", at("10:12")).state.later.map((row) => row.id)).toEqual(["l-4266", "b-loop"])
  })
})

describe("Plan puts a row into today", () => {
  test("a block with an end at the first empty time from now — an hour on the quarter, stopping at the next block — named as the row was; the row leaves Later", () => {
    const planned = planRow({ ...day, later: [TICKET, IDEA] }, "l-idea", RAIL, clock, at("10:12"))
    const block: Block = { id: "l-idea", name: IDEA.name, start: at("11:30"), end: at("12:30"), reason: "", repository: "" }
    expect(planned.cut).toEqual([block])
    expect(planned.state.blocks).toEqual([DAY, LOOP, block])
    expect(planned.state.later).toEqual([TICKET])
    expect(planned.state.log.at(-1)).toEqual({ at: at("10:12"), what: "planned · A richer station layout · 11:30 – 12:30", refers: { kind: "block", id: "l-idea" } })
    expect(planned.state.undo.last).toMatchObject({ what: "planned A richer station layout 11:30 – 12:30" })
  })

  test("one undo takes the block back out of today and puts the row back in Later", () => {
    const planned = planRow(day, "l-4266", RAIL, clock, at("10:12"))
    expect(undo(planned.state)).toMatchObject({ blocks: [DAY, LOOP], later: [TICKET] })
  })

  test("a day with no empty time left, or a row no longer in Later, is refused with the reason and nothing moves", () => {
    const full: State = { ...day, blocks: [{ ...DAY, end: at("17:00") }] }
    expect(() => planRow(full, "l-4266", RAIL, clock, at("10:12"))).toThrow("There is no empty time left today to plan Retire Planner into.")
    expect(() => planRow(day, "l-gone", RAIL, clock, at("10:12"))).toThrow("There is no row l-gone in Later.")
  })
})

describe("Drop", () => {
  test("drops a block from the day: logged, one undo puts it back", () => {
    const dropped = dropBlock(day, "b-loop", at("10:12"))
    expect(dropped.state.blocks).toEqual([DAY])
    expect(dropped.dropped).toEqual([LOOP])
    expect(dropped.state.log.at(-1)).toEqual({ at: at("10:12"), what: "block dropped · Close the loop", refers: { kind: "block", id: "b-loop" } })
    expect(dropped.state.undo.last).toMatchObject({ what: "dropped Close the loop" })
    expect(undo(dropped.state).blocks).toEqual([DAY, LOOP])
  })

  test("drops a row from Later: logged, one undo puts it back", () => {
    const dropped = dropRow(day, "l-4266", at("10:12"))
    expect(dropped.later).toEqual([])
    expect(dropped.log.at(-1)).toEqual({ at: at("10:12"), what: "dropped from Later · Retire Planner", refers: { kind: "block", id: "l-4266" } })
    expect(dropped.undo.last).toMatchObject({ what: "dropped Retire Planner from Later" })
    expect(undo(dropped).later).toEqual([TICKET])
  })
})

describe("filing a parked idea as a ticket", () => {
  test("Brian's press is one file-ticket request to open with the publisher, keyed by the row, with the idea's words, and the row says it is filing — no entry in the edit history", () => {
    const filed = fileRow({ ...day, later: [IDEA] }, "l-idea", at("10:12"))
    expect(filed.request).toEqual({ id: "file-l-idea", kind: FILE_TICKET, input: { title: "A richer station layout" } })
    expect(FILE_REQUEST("l-idea")).toBe("file-l-idea")
    expect(filed.state.later).toEqual([{ ...IDEA, isFiling: true }])
    expect(filed.state.log.at(-1)).toEqual({ at: at("10:12"), what: "filing as a ticket · A richer station layout", refers: { kind: "block", id: "l-idea" } })
    expect(filed.state.undo).toEqual(day.undo)
  })

  test("only an idea is filed: a ticket or a project row is refused with the reason", () => {
    expect(() => fileRow(day, "l-4266", at("10:12"))).toThrow("Retire Planner is already a ticket or a project; only an idea is filed.")
  })

  test("the publisher's answer, read on a later tick, makes the idea the ticket it filed; a refusal leaves the idea with the reason", () => {
    const standing: State = { ...day, later: [{ ...IDEA, isFiling: true }, { ...IDEA, id: "l-two", isFiling: true }] }
    const asked: Asked = new Map([
      ["file-l-idea", { state: "settled", result: { item: { kind: "ticket", id: "t-99", key: "ONE-99", title: "A richer station layout", isDone: false, url: "", repository: "" }, source: "Tracker · ONE" }, at: "" }],
      ["file-l-two", { state: "refused", refusal: "The source is down.", at: "" }],
    ])
    const filed = filedState(standing, asked, at("10:20"))
    expect(filed.heard).toEqual(["file-l-idea", "file-l-two"])
    expect(filed.state.later).toEqual([
      { ...IDEA, name: { kind: "ticket", id: "t-99", key: "ONE-99", title: "A richer station layout", isDone: false } },
      { ...IDEA, id: "l-two", reason: "The source is down." },
    ])
    expect(filed.state.log.slice(-2)).toEqual([{ at: at("10:20"), what: "filed as a ticket · A richer station layout · ONE-99", refers: { kind: "block", id: "l-idea" } }, { at: at("10:20"), what: "not filed · A richer station layout · The source is down.", refers: { kind: "block", id: "l-two" } }])
  })

  test("while the publisher has not answered, the row keeps filing", () => {
    const standing: State = { ...day, later: [{ ...IDEA, isFiling: true }] }
    expect(filedState(standing, new Map([["file-l-idea", { state: "pending" }]]), at("10:20"))).toEqual({ state: standing, heard: [] })
    expect(filedState(standing, NOTHING_ASKED, at("10:20"))).toEqual({ state: standing, heard: [] })
  })

  test("an answer no filing row read is kept only for a row that stands in Later without filing — the press opened it and Day stopped before it saved the row — so the next press reads it back", () => {
    const standing: State = { ...day, later: [IDEA, { ...IDEA, id: "l-two", isFiling: true }] }
    expect(isKeptForRow(standing, "file-l-idea")).toBe(true)
    /* A filing row reads its own answer; a row gone from Later reads none. */
    expect(isKeptForRow(standing, "file-l-two")).toBe(false)
    expect(isKeptForRow(standing, "file-l-gone")).toBe(false)
  })
})

test("a row is written and read back the same", () => {
  for (const row of [IDEA, TICKET, { ...IDEA, isFiling: true, reason: "No." }]) expect(decodeLaterRow(JSON.parse(JSON.stringify(encodeLaterRow(row))))).toEqual(row)
  expect(() => decodeLaterRow({ id: "l-1", at: "yesterday" })).toThrow("A row in Later in day.json is not one")
})
