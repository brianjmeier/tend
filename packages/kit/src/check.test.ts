import { describe, expect, test } from "bun:test"

import { problemsIn } from "./check"
import { lines } from "./part"

const wordsOf = (text: string): readonly string[] => problemsIn(text).map((problem) => `${problem.part}: ${problem.message}`)

describe("a description read without drawing anything", () => {
  test("one written only with kit parts has no problems", () => {
    const text = lines(
      'root = Stack("stack", [title, work])',
      'title = Title("The week")',
      'work = Board("Work", [Column("Doing", [Card([Label("Now"), Text("Writing the kit."), Badge("Going", "good"), Press("Open", "plus", @Do("open"))])]), Column("Done", [])])',
      'more = Section("More", "row", [])',
    )
    expect(wordsOf(text)).toEqual([])
  })

  test("a part the kit does not have is named in the problems", () => {
    expect(wordsOf('root = Stack("stack", [Title("Here"), Gauge("x")])').join("\n")).toContain('Unknown component "Gauge"')
  })
})

test("a bare value put among a part's children is named, since only parts are drawn", () => {
  expect(wordsOf('root = Stack("row", ["loose words", Text("Kept")])')).toEqual(["Stack: holds only parts, so the value put in it is left out"])
})
