import { describe, expect, test } from "bun:test"
import { fieldsRefusal, kindRefusal, ProgramName, type Json } from "../../../../packages/protocol/src/index"
import { LADDERS_LIST, laddersIn, laddersRefusal, readLadders, unlistedRefusal } from "./ladders"
import { ANYTHING, decide, pairIn, walkOf } from "./routing"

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

const PAIR = [
  { kind: "accounts", name: "pair", applies: { kind: "roles", roles: ["fixer"] }, start: "a", cards: [{ id: "a", program: "stand-in", credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 0 } }], lines: [] },
  { kind: "models", name: "pair", applies: { kind: "roles", roles: ["fixer"] }, start: "m", cards: [{ id: "m", target: { kind: "default" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
]

const named = (value: Json): unknown => {
  const read = readLadders(value)
  return read.kind === "read" ? read.maps.map((one) => `${one.kind} ${one.name}`) : read.why
}

describe("a kept ladder", () => {
  test("reads as its Accounts map and its Models map", () => {
    expect(named([WHOLE])).toEqual(["accounts main", "models main"])
  })

  test("is read but never written: a write takes Accounts maps and Models maps only", () => {
    expect([laddersRefusal([...PAIR, WHOLE]), laddersRefusal(PAIR)]).toEqual(["fallback map 3 is written as a ladder: write it as an Accounts map and a Models map", null])
  })

  test("is refused when a rule is not chosen: the warning, the return, or where a refusal route goes after", () => {
    const refusals = [without("onWarning"), without("returnOnReset"), { ...WHOLE, onRefusal: { ...RUNG, credential: null } }, { ...WHOLE, onWarning: "compact" }].map((one) => readLadders([one]).kind)
    expect(refusals).toEqual(["refused", "refused", "refused", "refused"])
  })
})

describe("a map kept with its way back written on its lines", () => {
  test("reads as its two maps, and is never written again in that shape", () => {
    expect(named([KEPT_WITH_BACK])).toEqual(["accounts kept", "models kept"])
    expect(laddersRefusal([...PAIR, KEPT_WITH_BACK])).toBe("fallback map 3 is written as a map with its way back on its lines: write it as an Accounts map and a Models map, with the restore mark on the account card")
  })
})

describe("a map of whole routes", () => {
  test("reads as its two maps, and is never written again in that shape", () => {
    expect(named([MAP])).toEqual(["accounts branching", "models branching"])
    expect(laddersRefusal([...PAIR, MAP])).toBe("fallback map 3 is written as one map of whole routes: write it as an Accounts map and a Models map")
  })
})

describe("the fallback maps kept", () => {
  test("read as written: an Accounts map and a Models map beside a one-map item and a kept ladder", () => {
    expect(named([WHOLE, MAP, ...PAIR])).toEqual(["accounts main", "models main", "accounts branching", "models branching", "accounts pair", "models pair"])
    expect(laddersRefusal(PAIR)).toBeNull()
  })

  test("that do not read are refused naming which and why; two of one kind and name are refused, and so are two of one kind for one role", () => {
    expect(whyOf([WHOLE, { ...MAP, start: "c" }])).toBe("fallback map 2 does not read: value: it starts on c, a card this map does not have")
    expect(whyOf([MAP, { ...MAP }])).toBe("two Accounts maps are named branching: give each its own name")
    expect(whyOf([...PAIR, { ...PAIR[0], name: "other" }])).toBe("the Accounts maps pair and other both apply to the role fixer: a role takes one")
  })

  test("are read by routing whole, and one that does not read is passed over", () => {
    expect(laddersIn([MAP, { ...MAP, name: "broken", lines: [{ from: "a", on: "spent", to: "z" }] }, WHOLE]).map((one) => `${one.kind} ${one.name}`) as unknown).toEqual(["accounts branching", "models branching", "accounts main", "models main"])
  })

  test("naming a program not listed for the garden are refused naming the card", () => {
    expect(unlistedRefusal(laddersIn([MAP]), [ProgramName.spelled("stand-in")])).toBe("the Accounts map branching's card account-2 names the program pi, which is not listed under Programs for this garden: list it there first")
    expect(unlistedRefusal(laddersIn([MAP]), [ProgramName.spelled("stand-in"), ProgramName.spelled("pi")])).toBeNull()
  })
})

describe("the maps as Settings writes them today", () => {
  test("are written, read, and walked on their lines: overloaded on the first account goes to the second", () => {
    const first = PAIR[0]!
    const accounts = { ...first, applies: { kind: "everything" }, cards: [...first.cards, { ...first.cards[0]!, id: "b", program: "pi", at: { x: 184, y: 160 } }], lines: [{ from: "a", on: "overloaded", to: "b" }] }
    const drawn = [accounts, { ...PAIR[1]!, applies: { kind: "everything" } }]
    const read = readLadders(drawn)
    if (read.kind === "refused") throw new Error(read.why)
    const walk = walkOf(pairIn(read.maps), ANYTHING, () => true)
    const refusal = { kind: "overloaded" } as const
    const on = (program: string) => ({ program, credential: { kind: "own" }, model: null, effort: null }) as never
    expect([laddersRefusal(drawn), decide({ route: on("stand-in"), wanted: null, startedHere: true, warnedOff: null }, { kind: "refused", refusal }, walk, { at: "2026-01-05T09:00:00.000Z" as never, marks: [] })]).toEqual([
      null,
      { kind: "move", to: on("pi"), wanted: { card: "m", locked: false } as never, why: { kind: "left", refusal } },
    ])
  })
})

describe("a fallback map's fields", () => {
  test("are drawable, its name typed and the rest kept as JSON for the maps' own editor, start as an Accounts map, and take every ladder and map kept", () => {
    expect(fieldsRefusal(LADDERS_LIST)).toBeNull()
    expect(LADDERS_LIST.fields.map((field) => [field.path.join("."), field.control.kind])).toEqual([
      ["name", "text"],
      ["kind", "json"],
      ["applies", "json"],
      ["start", "json"],
      ["cards", "json"],
      ["lines", "json"],
    ])
    expect([LADDERS_LIST.starts, kindRefusal(LADDERS_LIST, [WHOLE, MAP, ...PAIR])]).toEqual([{ kind: "accounts", name: "", applies: { kind: "everything" }, start: null, cards: [], lines: [] }, null])
  })
})
