import { describe, expect, test } from "bun:test"
import { fieldsRefusal, kindRefusal, type Json } from "../../../../packages/protocol/src/index"
import { LADDERS_LIST, readLadders } from "./ladders"

const RUNG = { program: "stand-in", credential: { kind: "own" }, model: null, effort: null }
const WHOLE = { name: "main", rungs: [RUNG], onWarning: "handOff", returnOnReset: false, onRefusal: { ...RUNG, credential: null, back: "stay" }, serves: ["rest"] }

const without = (field: string): Json => Object.fromEntries(Object.entries(WHOLE).filter(([key]) => key !== field)) as Json

describe("a kept ladder", () => {
  test("reads exactly as written, every rule as chosen", () => {
    const read = readLadders([WHOLE])
    expect(read.kind === "read" ? read.ladders.map((one) => [one.onWarning, one.returnOnReset, one.onRefusal?.back]) : read).toEqual([["handOff", false, "stay"]])
  })

  test("is refused when a rule is not chosen: the warning, the return, or where a refusal route goes after", () => {
    const refusals = [without("onWarning"), without("returnOnReset"), { ...WHOLE, onRefusal: { ...RUNG, credential: null } }, { ...WHOLE, onWarning: "compact" }].map((one) => readLadders([one]).kind)
    expect(refusals).toEqual(["refused", "refused", "refused", "refused"])
  })
})

describe("a ladder's fields", () => {
  test("are drawable, its name typed and the rest kept as JSON for the ladders' own editor, and take every ladder kept before they were declared", () => {
    expect(fieldsRefusal(LADDERS_LIST)).toBeNull()
    expect(LADDERS_LIST.fields.map((field) => [field.path.join("."), field.control.kind])).toEqual([
      ["name", "text"],
      ["rungs", "json"],
      ["onRefusal", "json"],
      ["serves", "json"],
    ])
    expect(kindRefusal(LADDERS_LIST, [WHOLE])).toBeNull()
  })
})
