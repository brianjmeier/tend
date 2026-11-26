import { expect, test } from "bun:test"

import { lines } from "../../part"
import { inStack, said } from "../../said"

const pressing = (does: string, ...more: readonly string[]): readonly string[] => said(lines(inStack(`Press("Open", "plus", ${does})`), ...more)).filter((one) => one.startsWith("root Press"))

test("a Press without its glyph is a problem, and so is a Press without a word", () => {
  expect(said(inStack('Press("Open")')).join("\n")).toContain("root Press")
  expect(said(inStack('Press("", "plus", @Do("open"))'))).toEqual(['root Press: "word": Too small: expected string to have >=1 characters'])
})

test('a Press that does @Do("word") is the kit\'s own', () => {
  expect(pressing('@Do("open")')).toEqual([])
})

test("a Press that does anything but @Do is reported, named by what it would have done", () => {
  const refused = [
    ['@OpenUrl("https://evil.example")', [], "@OpenUrl"],
    ['@ToAssistant("hello")', [], "@ToAssistant"],
    ["@Run(q)", ['q = Query("tickets", {})'], "@Run"],
    ["@Set($open, true)", ["$open = false"], "@Set"],
    ['Action([@Set($w, "b"), @Do("open")])', ['$w = "a"'], "@Action"],
    ["go", ['go = @OpenUrl("https://evil.example")'], "@OpenUrl"],
  ] as const
  for (const [does, more, named] of refused) {
    expect(pressing(does, ...more)).toEqual([`root Press: "does": only @Do("word") is the kit's own, so ${named} does nothing here and this Press is left out`])
  }
})

test("a @Do without one word is reported", () => {
  for (const does of ['@Do("")', "@Do($w)", '@Do("a", "b")']) {
    expect(pressing(does, '$w = "x"')).toEqual(['root Press: "does": @Do takes one word, so this Press is left out'])
  }
})

test("a @Do wrapped alone in an Action draws, since it does the same, and is reported", () => {
  expect(pressing('Action([@Do("open")])')).toEqual(['root Press: "does": write the @Do on its own; Action(...) is not the kit\'s own'])
})
