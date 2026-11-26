import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Press without its glyph is a problem, and so is a Press without a word", () => {
  expect(problemsIn('root = Stack("stack", [Press("Open")])').map((problem) => problem.part)).toContain("Press")
  expect(problemsIn('root = Stack("stack", [Press("", "plus", @Do("open"))])').map((problem) => problem.part)).toContain("Press")
})

test("a Press that does @Do, or an Action of only @Do, is the kit's own", () => {
  expect(problemsIn('root = Press("Open", "plus", @Do("open"))')).toEqual([])
  expect(problemsIn('root = Press("Open", "plus", Action([@Do("open"), @Do("close")]))')).toEqual([])
})

test("a Press that does anything but @Do is reported, named by what it would have done", () => {
  const refused = [
    ['@OpenUrl("https://example.com")', "", "@OpenUrl"],
    ['@ToAssistant("hello")', "", "@ToAssistant"],
    ["@Run(q)", 'q = Query("tickets", {})', "@Run"],
    ["@Set($open, true)", "$open = false", "@Set"],
    ['Action([@Do("open"), @OpenUrl("https://example.com")])', "", "@OpenUrl"],
    ["go", 'go = @OpenUrl("https://example.com")', "@OpenUrl"],
  ] as const
  for (const [does, more, named] of refused) {
    const problems = problemsIn(`root = Press("Open", "plus", ${does})\n${more}`)
    expect(problems.map((problem) => `${problem.part}: ${problem.message}`)).toEqual([`Press: "does": only @Do is the kit's own, so ${named} does nothing here and this Press is left out`])
  }
})

test("a Press whose Action names nothing to do is reported", () => {
  expect(problemsIn('root = Press("Open", "plus", Action([]))').map((problem) => problem.message)).toEqual(['"does": names nothing to do, so this Press is left out'])
})
