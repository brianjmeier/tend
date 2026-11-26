import { describe, expect, test } from "bun:test"

import { KIT, problemsIn } from "./index"

const wordsOf = (text: string): readonly string[] => problemsIn(text).map((problem) => `${problem.part}: ${problem.message}`)

describe("the kit, read without drawing anything", () => {
  test("it names ten parts, each with a line saying what it is and what it holds", () => {
    expect(KIT.map((part) => [part.name, part.holds])).toEqual([
      ["Stack", "any"],
      ["Section", "any"],
      ["Card", "any"],
      ["Title", "none"],
      ["Label", "none"],
      ["Text", "none"],
      ["Press", "none"],
      ["Badge", "none"],
      ["Board", ["Column"]],
      ["Column", "any"],
    ])
    expect(KIT.every((part) => part.description.length > 0)).toBe(true)
  })

  test("a description written only with kit parts has no problems", () => {
    const text = [
      'root = Stack("stack", [title, work])',
      'title = Title("The week")',
      'work = Board("Work", [Column("Doing", [Card([Label("Now"), Text("Writing the kit."), Badge("Going", "good"), Press("Open", "plus", @Do("open"))])]), Column("Done", [])])',
      'more = Section("More", "row", [])',
    ].join("\n")
    expect(wordsOf(text)).toEqual([])
  })

  test("a part the kit does not have is named in the problems", () => {
    expect(wordsOf('root = Stack("stack", [Title("Here"), Gauge("x")])').join("\n")).toContain('Unknown component "Gauge"')
  })

  test("a prop of the wrong kind is named with the part it belongs to", () => {
    const problems = problemsIn('root = Stack("stack", [Title(3), Text("Still here")])')
    expect(problems.map((problem) => problem.part)).toEqual(["Title"])
  })

  test("a Board holds only Columns", () => {
    expect(problemsIn('root = Board("Work", [Card([Text("Loose")])])').map((problem) => problem.part)).toContain("Board")
  })

  test("a Press without its glyph is a problem, and so is a Press without a word", () => {
    expect(problemsIn('root = Stack("stack", [Press("Open")])').map((problem) => problem.part)).toContain("Press")
    expect(problemsIn('root = Stack("stack", [Press("", "plus", @Do("open"))])').map((problem) => problem.part)).toContain("Press")
  })

  test("a Stack lays out only in the ways the kit draws", () => {
    expect(problemsIn('root = Stack("diagonal", [])').map((problem) => problem.part)).toEqual(["Stack"])
  })
})
