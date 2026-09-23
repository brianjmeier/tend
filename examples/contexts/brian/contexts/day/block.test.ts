import { describe, expect, test } from "bun:test"

import { blockWordsOf, cutBlock, decodeName, encodeName, nameOf, readName, type Block, type BlockName } from "./block"
import { EMPTY_STATE } from "./memory"
import { planningClockOf } from "./time"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

const PROJECT: BlockName = {
  kind: "project", id: "p-day", name: "Bring the Day station to life",
  tickets: [{ id: "THE-4401", title: "Agree on the smallest useful scope", isDone: true }, { id: "THE-4402", title: "Prototype the focus-group view", isDone: false }, { id: "THE-4403", title: "Walk through one complete day", isDone: false }],
}

describe("the one thing a cut asks for: a name", () => {
  test("a Linear ticket's id names a ticket, read in capitals", () => {
    expect(nameOf("THE-4410")).toEqual({ kind: "ticket", id: "THE-4410", title: "" })
    expect(nameOf("the-4410")).toEqual({ kind: "ticket", id: "THE-4410", title: "" })
  })

  test("anything else is a line of text", () => {
    expect(nameOf("Close the loop")).toEqual({ kind: "text", line: "Close the loop" })
    expect(nameOf("THE-4410 and THE-4411")).toEqual({ kind: "text", line: "THE-4410 and THE-4411" })
  })

  test("the name is one line, trimmed; nothing, or more than a line, is refused with the reason", () => {
    expect(readName("  Close the loop ")).toBe("Close the loop")
    expect(() => readName("   ")).toThrow("A block's name is one line of at most 200 characters: a ticket, a project or a line of text.")
    expect(() => readName("Finish.\nThen test.")).toThrow("A block's name is one line")
  })

  test("every kind of name is written and read back the same", () => {
    for (const name of [nameOf("THE-4410"), nameOf("Close the loop"), PROJECT]) expect(decodeName(JSON.parse(JSON.stringify(encodeName(name))))).toEqual(name)
  })

  test("a name the store does not know is refused", () => {
    expect(() => decodeName({ kind: "meeting", line: "Product sync" })).toThrow("A block's name in day.json is not one: a ticket, a project or a line of text.")
  })
})

describe("a cut", () => {
  test("adds the block where it was dropped and writes the day's log", () => {
    const cut = cutBlock(EMPTY_STATE, { id: "b-1", name: nameOf("Close the loop"), start: at("13:00"), end: at("15:00"), reason: "" }, clock, at("10:12"))
    expect(cut.blocks).toEqual([{ id: "b-1", name: { kind: "text", line: "Close the loop" }, start: at("13:00"), end: at("15:00"), reason: "" }])
    expect(cut.log).toEqual([{ at: at("10:12"), what: "block cut · Close the loop · 13:00 – 15:00" }])
  })

  test("a block ends after it starts, or it is refused and nothing is cut", () => {
    expect(() => cutBlock(EMPTY_STATE, { id: "b-1", name: nameOf("Close the loop"), start: at("15:00"), end: at("15:00"), reason: "" }, clock, at("10:12"))).toThrow("A block ends after it starts.")
  })
})

describe("a block's words", () => {
  const block = (name: BlockName, over: Partial<Block> = {}): Block => ({ id: "b-1", name, start: at("11:00"), end: at("12:00"), reason: "", ...over })

  test("a line of text is the block's title and nothing more", () => {
    expect(blockWordsOf(block(nameOf("Close the loop")), at("10:12"))).toEqual({ title: "Close the loop", chips: [], state: "resting", headline: "Not begun", children: [] })
  })

  test("a ticket wears its mono id; before its title is known the id is its title", () => {
    expect(blockWordsOf(block(nameOf("THE-4410")), at("10:12"))).toMatchObject({ title: "THE-4410", chips: [] })
    expect(blockWordsOf(block({ kind: "ticket", id: "THE-4410", title: "Wire the cut" }), at("10:12"))).toMatchObject({ title: "Wire the cut", chips: ["THE-4410"] })
  })

  test("a project wears its chip, its tickets nested with their own dots and ids, the headline counting them", () => {
    expect(blockWordsOf(block(PROJECT), at("11:12"))).toEqual({
      title: "Bring the Day station to life",
      chips: ["Project · Linear"],
      state: "working",
      headline: "In progress · 1 of 3 tickets done",
      children: [
        { id: "THE-4401", title: "Agree on the smallest useful scope", state: "settled", word: "", age: "" },
        { id: "THE-4402", title: "Prototype the focus-group view", state: "resting", word: "", age: "" },
        { id: "THE-4403", title: "Walk through one complete day", state: "resting", word: "", age: "" },
      ],
    })
  })

  test("the state is the clock's: not begun, in progress, ended — and done once every ticket is", () => {
    const text = block(nameOf("Close the loop"))
    expect([at("10:59"), at("11:00"), at("11:59"), at("12:00")].map((now) => blockWordsOf(text, now).headline)).toEqual(["Not begun", "In progress", "In progress", "Ended"])
    const done = block({ ...PROJECT, tickets: PROJECT.tickets.map((ticket) => ({ ...ticket, isDone: true })) })
    expect(blockWordsOf(done, at("11:30"))).toMatchObject({ state: "settled", headline: "Done · 3 of 3 tickets done" })
  })

  test("the decider's reason stands after the dot when there is one", () => {
    expect(blockWordsOf(block(nameOf("Close the loop"), { reason: "stop at useful" }), at("10:12")).headline).toBe("Not begun · stop at useful")
  })

  test("the headline never repeats the end: no budget, no time left", () => {
    const headlines = [at("10:00"), at("11:30"), at("12:30")].map((now) => blockWordsOf(block(PROJECT), now).headline)
    expect(headlines.every((headline) => !/ends|left|\d{1,2}:\d{2}|\dm\b/.test(headline))).toBe(true)
  })
})
