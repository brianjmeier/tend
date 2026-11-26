import { describe, expect, test } from "bun:test"
import { mergeStatements } from "@openuidev/lang-core"

const lines = (...said: readonly string[]): string => said.join("\n")

const base = lines('root = Stack("stack", [a, b])', 'a = Text("A")', 'b = Text("B")')

describe("OpenUI 1.2: mergeStatements(existing, patch)", () => {
  test("a statement with a name already there replaces it in place", () => {
    expect(mergeStatements(base, 'a = Text("A2")')).toBe(lines('root = Stack("stack", [a, b])', 'a = Text("A2")', 'b = Text("B")'))
  })

  test("a new statement is added at the end when something reaches it", () => {
    expect(mergeStatements(base, lines('root = Stack("stack", [a, b, c])', 'c = Text("C")'))).toBe(lines('root = Stack("stack", [a, b, c])', 'a = Text("A")', 'b = Text("B")', 'c = Text("C")'))
  })

  test("a new statement nothing reaches is dropped", () => {
    expect(mergeStatements(base, 'c = Text("C")')).toBe(base)
  })

  test("name = null removes the statement and leaves the reference to it in place", () => {
    expect(mergeStatements(base, "b = null")).toBe(lines('root = Stack("stack", [a, b])', 'a = Text("A")'))
  })

  test("a statement the new root no longer reaches is removed", () => {
    expect(mergeStatements(base, 'root = Stack("stack", [a])')).toBe(lines('root = Stack("stack", [a])', 'a = Text("A")'))
  })

  test("a $ statement is kept though nothing reaches it", () => {
    expect(mergeStatements(lines('$open = false', base), 'root = Stack("stack", [a])')).toBe(lines('$open = false', 'root = Stack("stack", [a])', 'a = Text("A")'))
  })

  test("a patch that does not parse is taken as written", () => {
    expect(mergeStatements(base, "a = Text(")).toBe(lines('root = Stack("stack", [a, b])', "a = Text(", 'b = Text("B")'))
  })
})
