import { expect, test } from "bun:test"

import { HIT_LIMIT, LINE_LIMIT, parseGitGrep, parseGrep } from "./grep-output"

test("git's -z records read path · line · column · text, the column made 0-based, a CR dropped, a long line cut around the hit", () => {
  const long = `${"x".repeat(300)}needle${"y".repeat(300)}`
  const parsed = parseGitGrep(`a b.ts\x002\x005\x00foo Bar baz\r\nlib/long.ts\x007\x00${301}\x00${long}\n`)
  expect(parsed.hits[0]).toEqual({ path: "a b.ts", line: 2, column: 4, text: "foo Bar baz" })
  const cut = parsed.hits[1]!
  expect(cut.path).toBe("lib/long.ts")
  expect(cut.text.length).toBeLessThanOrEqual(LINE_LIMIT + 1)
  expect(cut.text.slice(cut.column, cut.column + 6)).toBe("needle")
  expect(parsed.truncated).toBe(false)
})

test("plain grep records read path · line · text with the column found by the query, and both parsers stop at the cap", () => {
  const parsed = parseGrep("./src/b.ts:1:let Two = 2\n./a.ts:3:two\n", "two", true)
  expect(parsed.hits).toEqual([
    { path: "src/b.ts", line: 1, column: 4, text: "let Two = 2" },
    { path: "a.ts", line: 3, column: 0, text: "two" },
  ])
  expect(parseGrep("./a.ts:1:let Two\n", "two", false).hits[0]!.column).toBe(0)
  const many = Array.from({ length: HIT_LIMIT + 1 }, (_, index) => `./f.ts:${index + 1}:x`).join("\n")
  expect(parseGrep(many, "x", true)).toMatchObject({ truncated: true })
  expect(parseGrep(many, "x", true).hits.length).toBe(HIT_LIMIT)
  const manyZ = Array.from({ length: HIT_LIMIT + 1 }, (_, index) => `f.ts\x00${index + 1}\x001\x00x`).join("\n")
  expect(parseGitGrep(manyZ)).toMatchObject({ truncated: true })
})
