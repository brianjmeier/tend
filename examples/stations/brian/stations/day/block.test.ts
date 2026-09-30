import { describe, expect, test } from "bun:test"

import { arrangeBlock, blockWordsOf, cutBlock, decodeName, encodeName, readName, textName, type Block, type BlockName } from "./block"
import { EMPTY_STATE } from "./memory"
import { FOCUS_UNTOUCHED, LATER_UNTOUCHED } from "./undo"
import { planningClockOf } from "./time"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

const PROJECT: BlockName = {
  kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE",
  tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }, { id: "t-3", key: "ONE-3", title: "Walk through one complete day", isDone: false }],
}
const TICKET: BlockName = { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false }
const TEXT = textName("Close the loop", false)

describe("the one thing a cut asks for: a name", () => {
  test("words are a line of text: Day reads nothing into them", () => {
    expect(textName("ONE-10", false)).toEqual({ kind: "text", line: "ONE-10", isResolving: false })
    expect(textName("Close the loop", true)).toEqual({ kind: "text", line: "Close the loop", isResolving: true })
  })

  test("the name is one line, trimmed; nothing, or more than a line, is refused with the reason", () => {
    expect(readName("  Close the loop ")).toBe("Close the loop")
    expect(() => readName("   ")).toThrow("A block's name is one line of at most 200 characters: a ticket, a project or a line of text.")
    expect(() => readName("Finish.\nThen test.")).toThrow("A block's name is one line")
  })

  test("every kind of name is written and read back the same", () => {
    for (const name of [TICKET, TEXT, textName("Close the loop", true), PROJECT]) expect(decodeName(JSON.parse(JSON.stringify(encodeName(name))))).toEqual(name)
  })

  test("a name the store does not know is refused", () => {
    expect(() => decodeName({ kind: "meeting", line: "Product sync" })).toThrow("A block's name in day.json is not one: a ticket, a project or a line of text.")
  })
})

describe("a cut", () => {
  test("adds the block where it was dropped and writes the day's log", () => {
    const cut = cutBlock(EMPTY_STATE, { id: "b-1", name: TEXT, start: at("13:00"), end: at("15:00"), reason: "", repository: "" }, clock, at("10:12"))
    expect(cut.blocks).toEqual([{ id: "b-1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: at("13:00"), end: at("15:00"), reason: "", repository: "" }])
    expect(cut.log).toEqual([{ at: at("10:12"), what: "block cut · Close the loop · 13:00 – 15:00", refers: { kind: "block", id: "b-1" } }])
  })

  test("is one entry in the edit history, named the way the corner says it", () => {
    const block: Block = { id: "b-1", name: TEXT, start: at("13:00"), end: at("15:00"), reason: "", repository: "" }
    const cut = cutBlock(EMPTY_STATE, block, clock, at("10:12"))
    expect(cut.undo.entries).toEqual([{ what: "cut Close the loop 13:00 – 15:00", before: [], after: [block], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED }])
    expect(cut.undo.last).toMatchObject({ kind: "act", what: "cut Close the loop 13:00 – 15:00", at: at("10:12") })
  })

  test("a block ends after it starts, or it is refused and nothing is cut", () => {
    expect(() => cutBlock(EMPTY_STATE, { id: "b-1", name: TEXT, start: at("15:00"), end: at("15:00"), reason: "", repository: "" }, clock, at("10:12"))).toThrow("A block ends after it starts.")
  })
})

describe("a block's words", () => {
  const block = (name: BlockName, over: Partial<Block> = {}): Block => ({ id: "b-1", name, start: at("11:00"), end: at("12:00"), reason: "", repository: "", ...over })

  test("a line of text is the block's title and nothing more", () => {
    expect(blockWordsOf(block(TEXT), at("10:12"))).toEqual({ title: "Close the loop", chips: [], state: "resting", headline: "Not started", children: [] })
  })

  test("a ticket wears the key its source prints; a ticket with no title wears its key as its title", () => {
    expect(blockWordsOf(block(TICKET), at("10:12"))).toMatchObject({ title: "Wire the cut", chips: ["ONE-10"] })
    expect(blockWordsOf(block({ ...TICKET, title: "" }), at("10:12"))).toMatchObject({ title: "ONE-10", chips: [] })
  })

  test("a ticket its source says is done is Done", () => {
    expect(blockWordsOf(block({ ...TICKET, isDone: true }), at("11:30"))).toMatchObject({ state: "settled", headline: "Done" })
  })

  test("a project wears its chip with the source's label, its tickets nested with their own dots and keys, the headline counting them", () => {
    expect(blockWordsOf(block(PROJECT), at("11:12"))).toEqual({
      title: "Bring the Day station to life",
      chips: ["Project · Tracker · ONE"],
      state: "working",
      headline: "In progress · 1 of 3 tickets done",
      children: [
        { id: "ONE-1", title: "Agree on the smallest useful scope", state: "settled", word: "", age: "" },
        { id: "ONE-2", title: "Prototype the focus-group view", state: "resting", word: "", age: "" },
        { id: "ONE-3", title: "Walk through one complete day", state: "resting", word: "", age: "" },
      ],
    })
  })

  test("the state is the clock's: not started, in progress, ended — and done once every ticket is", () => {
    const text = block(TEXT)
    expect([at("10:59"), at("11:00"), at("11:59"), at("12:00")].map((now) => blockWordsOf(text, now).headline)).toEqual(["Not started", "In progress", "In progress", "Ended"])
    const done = block({ ...PROJECT, tickets: PROJECT.tickets.map((ticket) => ({ ...ticket, isDone: true })) })
    expect(blockWordsOf(done, at("11:30"))).toMatchObject({ state: "settled", headline: "Done · 3 of 3 tickets done" })
  })

  test("the decider's reason stands after the dot when there is one", () => {
    expect(blockWordsOf(block(TEXT, { reason: "stop at useful" }), at("10:12")).headline).toBe("Not started · stop at useful")
  })

  test("the headline never repeats the end: no budget, no time left", () => {
    const headlines = [at("10:00"), at("11:30"), at("12:30")].map((now) => blockWordsOf(block(PROJECT), now).headline)
    expect(headlines.every((headline) => !/ends|left|\d{1,2}:\d{2}|\dm\b/.test(headline))).toBe(true)
  })
})

describe("a block carried by hand", () => {
  const RAIL = { start: at("09:00"), end: at("17:00") }
  const LOOP: Block = { id: "b-loop", name: TEXT, start: at("13:00"), end: at("15:00"), reason: "stop at useful", repository: "" }
  const WIRE: Block = { id: "b-wire", name: TICKET, start: at("11:30"), end: at("12:00"), reason: "", repository: "" }
  const DAY = { ...EMPTY_STATE, blocks: [WIRE, LOOP] }

  test("a move writes its two new instants and nothing else of the block, and logs it", () => {
    const arranged = arrangeBlock(DAY, "b-loop", { start: at("14:00"), end: at("16:00") }, RAIL, clock, at("10:12"))
    expect(arranged.moved).toEqual([{ ...LOOP, start: at("14:00"), end: at("16:00") }])
    expect(arranged.state.blocks).toEqual([WIRE, { ...LOOP, start: at("14:00"), end: at("16:00") }])
    expect(arranged.state.log).toEqual([{ at: at("10:12"), what: "block moved · Close the loop · 14:00 – 16:00", refers: { kind: "block", id: "b-loop" } }])
  })

  test("a move or a resize is one entry in the edit history, holding the block as it stood and as it stands", () => {
    const move = arrangeBlock(DAY, "b-loop", { start: at("14:00"), end: at("16:00") }, RAIL, clock, at("10:12")).state
    expect(move.undo.entries).toEqual([{ what: "moved Close the loop to 14:00", before: [LOOP], after: [{ ...LOOP, start: at("14:00"), end: at("16:00") }], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED }])
    const resize = arrangeBlock(move, "b-wire", { start: at("11:30"), end: at("12:45") }, RAIL, clock, at("10:14")).state
    expect(resize.undo.entries.map((entry) => entry.what)).toEqual(["moved Close the loop to 14:00", "resized Wire the cut to 11:30 – 12:45"])
  })

  test("an edge carried alone is a resize", () => {
    expect(arrangeBlock(DAY, "b-wire", { start: at("11:30"), end: at("12:45") }, RAIL, clock, at("10:12")).state.log).toEqual([{ at: at("10:12"), what: "block resized · Wire the cut · 11:30 – 12:45", refers: { kind: "block", id: "b-wire" } }])
  })

  test("whatever else a block holds stays with it: the stamp does not care what time it is", () => {
    const stamped = { ...LOOP, worker: { slot: "s-1" } } as Block
    expect(arrangeBlock({ ...EMPTY_STATE, blocks: [stamped] }, "b-loop", { start: at("09:00"), end: at("11:00") }, RAIL, clock, at("10:12")).moved).toEqual([{ ...stamped, start: at("09:00"), end: at("11:00") }])
  })

  test("a drop where it already stood writes nothing", () => {
    expect(arrangeBlock(DAY, "b-loop", { start: at("13:00"), end: at("15:00") }, RAIL, clock, at("10:12"))).toEqual({ state: DAY, moved: [] })
  })

  test("a block over another is written as it was dropped: the two stay two blocks", () => {
    expect(arrangeBlock(DAY, "b-wire", { start: at("14:30"), end: at("15:00") }, RAIL, clock, at("10:12")).state.blocks.map((block) => block.id)).toEqual(["b-wire", "b-loop"])
  })

  test("a block over another resizes as any block does: one entry in the edit history, its two new instants and nothing else", () => {
    const over = arrangeBlock(DAY, "b-wire", { start: at("14:30"), end: at("15:30") }, RAIL, clock, at("10:12")).state
    const apart = arrangeBlock(over, "b-wire", { start: at("15:00"), end: at("15:30") }, RAIL, clock, at("10:14"))
    expect(apart.moved).toEqual([{ ...WIRE, start: at("15:00"), end: at("15:30") }])
    expect(apart.state.undo.entries.at(-1)).toEqual({ what: "resized Wire the cut to 15:00 – 15:30", before: [{ ...WIRE, start: at("14:30"), end: at("15:30") }], after: [{ ...WIRE, start: at("15:00"), end: at("15:30") }], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED })
  })

  test("an edge carried off the rail is refused with the reason; an edge already off it may stay there, or come onto it", () => {
    const late: Block = { ...LOOP, start: at("16:00"), end: at("18:00") }
    const day = { ...EMPTY_STATE, blocks: [late] }
    expect(() => arrangeBlock(day, "b-loop", { start: at("16:30"), end: at("18:30") }, RAIL, clock, at("10:12"))).toThrow("Close the loop would end at 18:30, off the rail: a drag moves an edge only where the rail shows it (09:00 – 17:00).")
    expect(() => arrangeBlock(DAY, "b-loop", { start: at("08:00"), end: at("10:00") }, RAIL, clock, at("10:12"))).toThrow("Close the loop would start at 08:00, off the rail")
    expect(arrangeBlock(day, "b-loop", { start: at("15:30"), end: at("18:00") }, RAIL, clock, at("10:12")).moved).toEqual([{ ...late, start: at("15:30") }])
    expect(arrangeBlock(day, "b-loop", { start: at("15:00"), end: at("17:00") }, RAIL, clock, at("10:12")).moved).toEqual([{ ...late, start: at("15:00"), end: at("17:00") }])
  })

  test("a block that is not there, or a span that ends before it starts, is refused with the reason", () => {
    expect(() => arrangeBlock(DAY, "b-gone", { start: at("14:00"), end: at("15:00") }, RAIL, clock, at("10:12"))).toThrow("There is no block b-gone in the day to move.")
    expect(() => arrangeBlock(DAY, "b-loop", { start: at("15:00"), end: at("14:00") }, RAIL, clock, at("10:12"))).toThrow("A block ends after it starts.")
  })
})
