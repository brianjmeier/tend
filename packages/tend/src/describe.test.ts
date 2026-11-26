import { describe, expect, test } from "bun:test"

import { DESCRIPTION_CHARS, describedWith, pressesIn } from "./describe"

const GARDEN = ['root = Stack("stack", [title, ship])', 'title = Title("The kitchen")', 'ship = Press("Ship it", "play", @Do("ship"))'].join("\n")

const keptOf = (kept: string, statements: string): string => {
  const merged = describedWith(kept, statements)
  if (merged.kind !== "described") throw new Error(`the description was refused: ${merged.reasons.join(" ")}`)
  return merged.text
}

describe("a garden's description, merged by statement name", () => {
  test("written over nothing, it keeps what root reaches, drops a statement root does not reach and names it, and leaves out a statement written as null", () => {
    expect(describedWith("", `${GARDEN}\nstray = Text("Nobody reaches me")\ngone = null`)).toEqual({ kind: "described", text: GARDEN, statements: ["root", "title", "ship"], dropped: ["stray"] })
  })

  test("two statements sent change those two and leave the rest as they were", () => {
    const patched = describedWith(GARDEN, 'title = Title("The pantry")\nship = Press("Ship the pantry", "check", @Do("ship-pantry"))')
    expect(patched).toEqual({ kind: "described", text: 'root = Stack("stack", [title, ship])\ntitle = Title("The pantry")\nship = Press("Ship the pantry", "check", @Do("ship-pantry"))', statements: ["root", "title", "ship"], dropped: [] })
  })

  test("a new statement is added once root reaches it, and one root does not reach is dropped and named", () => {
    expect(keptOf(GARDEN, 'root = Stack("stack", [title, ship, note])\nnote = Text("Lids are tight")')).toBe(`${GARDEN.replace("[title, ship]", "[title, ship, note]")}\nnote = Text("Lids are tight")`)
    expect(describedWith(GARDEN, 'note = Text("Lids are tight")')).toEqual({ kind: "described", text: GARDEN, statements: ["root", "title", "ship"], dropped: ["note"] })
  })

  test("a statement written as null is taken out, and what only it reached goes with it", () => {
    const kept = `${GARDEN.replace("[title, ship]", "[title, ship, card]")}\ncard = Card([note])\nnote = Text("Lids are tight")`
    expect(describedWith(kept, 'root = Stack("stack", [title, ship])\ncard = null')).toEqual({ kind: "described", text: GARDEN, statements: ["root", "title", "ship"], dropped: ["note"] })
  })

  test("everything sent again rewrites the garden", () => {
    expect(keptOf(GARDEN, 'root = Stack("row", [hello])\nhello = Text("Hello")')).toBe('root = Stack("row", [hello])\nhello = Text("Hello")')
  })

  test("a description with problems is refused whole, each problem named by its statement and part", () => {
    const refused = describedWith(GARDEN, 'ship = Press("Ship it", "rocket", @Do("ship"))')
    expect(refused.kind).toBe("refused")
    const reasons = refused.kind === "refused" ? refused.reasons : []
    expect([reasons.length, reasons[0]?.startsWith('ship, a Press: field "/glyph" expects one of')]).toEqual([1, true])
  })

  test("a part the kit does not have is refused in words that list the parts it has", () => {
    const refused = describedWith(GARDEN, 'root = Stack("stack", [title, Wiggle("hi")])')
    expect(refused.kind === "refused" && refused.reasons.some((reason) => reason.startsWith('root, a Wiggle: Unknown component "Wiggle"') && reason.includes("Stack, Section, Card"))).toBe(true)
  })

  test("a description with no root is refused, and so is one that would hold nothing", () => {
    expect(describedWith("", 'title = Title("The kitchen")').kind).toBe("refused")
    expect(describedWith("", "gone = null")).toEqual({ kind: "refused", reasons: ["the garden would be described by nothing: write root = Part(...), the entry, and the statements it names"] })
    expect(describedWith(GARDEN, "root = null").kind).toBe("refused")
  })

  test("statements that hold no statement are refused, not taken as a change", () => {
    expect(describedWith(GARDEN, "this is no statement")).toEqual({ kind: "refused", reasons: ["statements holds no statement: write one per line as name = Part(...), and name = null to take one out"] })
  })

  test("a description longer than a garden keeps is refused, with the length it would have", () => {
    const long = `root = Stack("stack", [note])\nnote = Text("${"a".repeat(DESCRIPTION_CHARS)}")`
    expect(describedWith("", long)).toEqual({ kind: "refused", reasons: [`the description would hold ${long.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`] })
  })
})

describe("the presses a description holds", () => {
  test("each press is read with its word and what it does, from a statement or inline at any depth", () => {
    const text = `${GARDEN.replace("[title, ship]", "[title, ship, card]")}\ncard = Card([Stack("row", [Press("Wipe it", "x", @Do("wipe"))])])`
    expect(pressesIn(text)).toEqual([
      { word: "Ship it", what: "ship" },
      { word: "Wipe it", what: "wipe" },
    ])
  })

  test("a description with no press holds none", () => {
    expect(pressesIn('root = Stack("stack", [Text("Quiet")])')).toEqual([])
  })
})
