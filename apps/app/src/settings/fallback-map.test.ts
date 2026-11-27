import { describe, expect, test } from "bun:test"

import { CardId, isBack, LadderName, mapOfLadder, ModelId, ProgramName, REST, samePicked, type Json, type Line, type Picked } from "../../../../packages/protocol/src/index"
import { addCard, addLine, cardsInOrder, conditionsBetween, freeSpot, lineAt, linesOf, mapOfItem, offeredTargets, pruned, removeCard, removeLine, retimed, shownPlace, tidy, withLine, type ShownMap } from "./fallback-map"

const route = (program: string, model: string | null): Picked => ({ program: ProgramName.spelled(program), credential: { kind: "own" }, model: model === null ? null : ModelId.spelled(model), effort: null })
const id = (one: string): CardId => CardId.spelled(one)
const line = (from: string, on: Line["on"], to: string): Line => ({ from: id(from), on, to: id(to) })
const card = (one: string, x: number, y: number) => ({ id: id(one), route: route("pi", one), at: { x, y } })

const BRANCHING: ShownMap = {
  name: LadderName.spelled("branching"),
  serves: [REST],
  start: id("a"),
  cards: [card("c", 192, 128), card("a", 0, 0), card("b", 192, 0)],
  lines: [line("a", "rate-limited", "b"), line("a", "spent", "c")],
}

describe("a kept item drawn", () => {
  test("is its ladder's map or the map as written, and one that reads as neither says why", () => {
    const ladder = { name: "main", rungs: [route("pi", null)], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] } as unknown as Json
    const read = mapOfItem(ladder)
    expect(read.kind === "decoded" ? read.value.start : read).toBe(id("rung-1"))
    expect(mapOfItem({ name: "x", serves: [], start: "nowhere", cards: [], lines: [] })).toEqual({ kind: "refused", why: "value: it starts on nowhere, a card this map does not have" })
  })
})

describe("a map's cards", () => {
  test("are read in the order a Tendy walks them from the start, a card no line reaches last", () => {
    const loose = { ...BRANCHING, cards: [...BRANCHING.cards, card("d", 384, 0)] }
    expect(cardsInOrder(loose).map((one) => String(one.id))).toEqual(["a", "b", "c", "d"])
  })

  test("each say their lines in words, which is tried first on one condition, and a line back as going back to its card", () => {
    const twice = { ...BRANCHING, lines: [...BRANCHING.lines, line("a", "rate-limited", "c"), line("b", "free-again", "a"), line("c", "next-message", "a")] }
    const named = (picked: Picked): string => `pi ${picked.model}`
    expect(linesOf(twice, id("a")).map((one) => one.words(named))).toEqual([
      "Too many requests (429), tried first, goes to pi b",
      "Out of usage goes to pi c",
      "Too many requests (429), tried second, goes to pi c",
    ])
    expect([...linesOf(twice, id("b")), ...linesOf(twice, id("c"))].map((one) => one.words(named))).toEqual(["Back to pi a when it is free again", "Back to pi a after the next message"])
  })
})

describe("a map changed", () => {
  test("a new card takes the first spot no card holds, three across, and its own id", () => {
    expect(freeSpot(BRANCHING)).toEqual({ x: 368, y: 0 })
    const added = addCard(BRANCHING, route("claude", null))
    expect(added.cards.at(-1)).toEqual({ id: id("card-1"), route: route("claude", null), at: { x: 368, y: 0 } })
    expect(addCard({ ...BRANCHING, start: null, cards: [], lines: [] }, route("pi", null)).start).toBe(id("card-1"))
  })

  test("a card removed takes its lines with it, and the start goes to the card chosen", () => {
    const removed = removeCard(BRANCHING, id("a"), id("b"))
    expect([removed.start, removed.cards.map((one) => String(one.id)), removed.lines] as unknown).toEqual([id("b"), ["c", "b"], []])
    expect(removeCard({ ...BRANCHING, cards: [card("a", 0, 0)], lines: [] }, id("a"), null).start).toBeNull()
  })

  test("a line is added, changed, moved earlier among its card's lines on its condition, and removed; one it already has, or back to its own card, is not offered", () => {
    const more = addLine(BRANCHING, line("a", "rate-limited", "c"))
    expect(more.lines.map((one) => `${one.on} ${one.to}`)).toEqual(["rate-limited b", "spent c", "rate-limited c"])
    expect(retimed(more, 2, -1).lines.map((one) => `${one.on} ${one.to}`)).toEqual(["rate-limited c", "spent c", "rate-limited b"])
    expect(withLine(more, 1, { ...lineAt(more, 1), on: "overloaded" }).lines[1]!.on).toBe("overloaded")
    expect(removeLine(more, 0).lines).toHaveLength(2)
    expect(offeredTargets(BRANCHING, id("a"), "rate-limited").map((one) => String(one.id))).toEqual(["c"])
  })

  test("a line back is offered only up to a card passed on the way there, on another account, and a line's condition only as one the map takes", () => {
    const other = { ...BRANCHING, cards: BRANCHING.cards.map((one) => (one.id === id("a") ? { ...one, route: route("claude", "a") } : one)) }
    expect([offeredTargets(other, id("b"), "free-again"), offeredTargets(other, id("a"), "free-again"), offeredTargets(BRANCHING, id("b"), "free-again"), offeredTargets(BRANCHING, id("b"), "next-message")].map((cards) => cards.map((one) => String(one.id)))).toEqual([["a"], [], [], ["a"]])
    const back = addLine(other, line("b", "next-message", "a"))
    expect([conditionsBetween(back, 2).filter(isBack), conditionsBetween(back, 0).filter(isBack)]).toEqual([["free-again", "next-message"], []])
  })

  test("a line back that no longer goes up the map is taken out when the map is written, and said", () => {
    const other = { ...BRANCHING, cards: BRANCHING.cards.map((one) => (one.id === id("a") ? { ...one, route: route("claude", "a") } : one)) }
    const back = addLine(other, line("b", "free-again", "a"))
    expect(pruned(back)).toEqual({ map: back, removed: [] })
    expect(pruned(removeLine(back, 0))).toEqual({ map: { ...removeLine(back, 0), lines: [line("a", "spent", "c")] }, removed: [line("b", "free-again", "a")] })
  })
})

describe("Tidy", () => {
  test("lays a ladder's map out as the translation does: rungs down the first column, each refusal card beside its rung", () => {
    const careful = { program: ProgramName.spelled("pi"), credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    const translated = mapOfLadder({ name: LadderName.spelled("main"), rungs: [route("pi", "a"), route("pi", "b"), route("pi", "c")], onWarning: "stay", returnOnReset: true, onRefusal: careful, serves: [REST] }, samePicked)
    const scrambled = { ...translated, cards: translated.cards.map((one) => ({ ...one, at: { x: 8, y: 8 } })) }
    expect(tidy(scrambled).cards.map((one) => one.at)).toEqual(translated.cards.map((one) => one.at))
  })

  test("gives each of ten cards its own place, from the start down", () => {
    const ten = Array.from({ length: 10 }, (_, at) => card(`n${at}`, 0, 0))
    const chain = { ...BRANCHING, start: id("n0"), cards: ten, lines: ten.slice(1).map((one, at) => line(`n${at}`, "any-refusal", String(one.id))) }
    const places = tidy(chain).cards.map((one) => `${one.at.x},${one.at.y}`)
    expect(new Set(places).size).toBe(10)
    expect(places.slice(0, 2)).toEqual(["0,0", "0,160"])
  })
})

describe("a place shown", () => {
  test("is as kept at 528 wide and wider, and compresses across when narrower, the card keeping its size", () => {
    expect([shownPlace({ x: 368, y: 160 }, 900), shownPlace({ x: 368, y: 160 }, 344), shownPlace({ x: 0, y: 0 }, 344)]).toEqual([
      { x: 368, y: 160 },
      { x: 184, y: 160 },
      { x: 0, y: 0 },
    ])
  })
})
