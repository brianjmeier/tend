import { describe, expect, test } from "bun:test"
import { fieldsRefusal, kindRefusal, ProgramName, type Json } from "../../../../packages/protocol/src/index"
import { LADDERS_LIST, laddersIn, laddersRefusal, readLadders, unlistedRefusal } from "./ladders"
import { ANYTHING, decide, walkOf } from "./routing"

const RUNG = { program: "stand-in", credential: { kind: "own" }, model: null, effort: null }
const WHOLE = { name: "main", rungs: [RUNG], onWarning: "handOff", returnOnReset: false, onRefusal: { ...RUNG, credential: null, back: "stay" }, serves: ["rest"] }
const MAP = {
  name: "branching",
  serves: ["builder"],
  start: "a",
  cards: [
    { id: "a", route: RUNG, at: { x: 0, y: 0 } },
    { id: "b", route: { ...RUNG, program: "pi" }, at: { x: 192, y: 0 } },
  ],
  lines: [
    { from: "a", on: "rate-limited", to: "b" },
    { from: "b", on: "free-again", to: "a" },
  ],
}
const KEPT_WITH_BACK = { ...MAP, name: "kept", lines: [{ from: "a", on: "rate-limited", to: "b", back: "whenFree" }] }

const without = (field: string): Json => Object.fromEntries(Object.entries(WHOLE).filter(([key]) => key !== field)) as Json

const whyOf = (value: Json): string => {
  const read = readLadders(value)
  return read.kind === "refused" ? read.why : "read"
}

describe("a kept ladder", () => {
  test("reads as its fallback map, every rule as chosen drawn as a line: staying after a refused request is no line back", () => {
    const read = readLadders([WHOLE])
    expect((read.kind === "read" ? read.maps.map((one) => [one.name, one.lines.map((line) => `${line.from} ${line.on} ${line.to}`)]) : read) as unknown).toEqual([["main", ["rung-1 content-refused rung-1"]]])
  })

  test("is read but never written: a write takes maps only", () => {
    expect([laddersRefusal([MAP, WHOLE]), laddersRefusal([MAP])]).toEqual(["fallback map 2 is written as a ladder: write a map, with its start, cards and lines", null])
  })
})

describe("a map kept with its way back written on its lines", () => {
  test("reads with each way back drawn as a line of its own, and is never written again in that shape", () => {
    const read = readLadders([KEPT_WITH_BACK])
    expect((read.kind === "read" ? read.maps.map((one) => one.lines.map((line) => `${line.from} ${line.on} ${line.to}`)) : read) as unknown).toEqual([["a rate-limited b", "b any-refusal a", "b free-again a"]])
    expect(laddersRefusal([MAP, KEPT_WITH_BACK])).toBe("fallback map 2 has a way back written on a line: draw each way back as a line of its own")
  })

  test("is refused when a rule is not chosen: the warning, the return, or where a refusal route goes after", () => {
    const refusals = [without("onWarning"), without("returnOnReset"), { ...WHOLE, onRefusal: { ...RUNG, credential: null } }, { ...WHOLE, onWarning: "compact" }].map((one) => readLadders([one]).kind)
    expect(refusals).toEqual(["refused", "refused", "refused", "refused"])
  })
})

describe("a kept fallback map", () => {
  test("reads as written beside a kept ladder", () => {
    const read = readLadders([WHOLE, MAP])
    expect((read.kind === "read" ? read.maps.map((one) => [one.name, one.start, one.cards.length]) : read) as unknown).toEqual([
      ["main", "rung-1", 1],
      ["branching", "a", 2],
    ])
  })

  test("that does not read is refused naming which and why, and two of one name are refused", () => {
    expect(whyOf([WHOLE, { ...MAP, start: "c" }])).toBe("fallback map 2 does not read: value: it starts on c, a card this map does not have")
    expect(whyOf([MAP, { ...MAP }])).toBe("two fallback maps are named branching: give each its own name")
  })

  test("is read by routing whole, and one that does not read is passed over", () => {
    expect(laddersIn([MAP, { ...MAP, name: "broken", lines: [{ from: "a", on: "spent", to: "z" }] }, WHOLE]).map((one) => one.name) as unknown).toEqual(["branching", "main"])
  })

  test("naming a program not listed for the garden is refused naming its card", () => {
    expect(unlistedRefusal(laddersIn([MAP]), [ProgramName.spelled("stand-in")])).toBe("the fallback map branching's card b names the program pi, which is not listed under Programs for this garden: list it there first")
    expect(unlistedRefusal(laddersIn([MAP]), [ProgramName.spelled("stand-in"), ProgramName.spelled("pi")])).toBeNull()
  })
})

describe("a fallback map as Settings writes it", () => {
  test("is written, read, and walked on its lines: overloaded on the first card goes to the second", () => {
    const drawn = { ...MAP, lines: [...MAP.lines, { from: "a", on: "overloaded", to: "b" }] }
    const read = readLadders([drawn])
    if (read.kind === "refused") throw new Error(read.why)
    const [map] = read.maps
    const walk = walkOf(map!, ANYTHING, () => true)
    const refusal = { kind: "overloaded" } as const
    expect([laddersRefusal([drawn]), decide({ route: map!.cards[0]!.route, startedHere: true, warnedOff: null }, { kind: "refused", refusal }, walk, { at: "2026-01-05T09:00:00.000Z" as never, marks: [] })]).toEqual([null, { kind: "move", to: map!.cards[1]!.route, why: { kind: "left", refusal } }])
  })
})

describe("a fallback map's fields", () => {
  test("are drawable, its name typed and the rest kept as JSON for the maps' own editor, and take every ladder and map kept", () => {
    expect(fieldsRefusal(LADDERS_LIST)).toBeNull()
    expect(LADDERS_LIST.fields.map((field) => [field.path.join("."), field.control.kind])).toEqual([
      ["name", "text"],
      ["start", "json"],
      ["cards", "json"],
      ["lines", "json"],
      ["serves", "json"],
    ])
    expect(kindRefusal(LADDERS_LIST, [WHOLE, MAP])).toBeNull()
  })
})
