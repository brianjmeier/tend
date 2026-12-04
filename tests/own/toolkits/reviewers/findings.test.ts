import { describe, expect, test } from "bun:test"

import { hunksOf, splitReview, wordsWith, type Patch, type Split } from "./findings"

const KETTLE: Patch = { path: "src/kettle.ts", patch: "@@ -10,4 +10,5 @@ export const boil = () => {\n const cold = 1\n-const hot = 2\n+const hot = 3\n+const dry = 4\n return hot\n }" }

const TIMER: Patch = { path: "src/timer.ts", patch: "@@ -1 +1 @@\n-off\n+on" }

const BINARY: Patch = { path: "assets/kettle.png", patch: "GitHub sends no patch for this file: it is binary, renamed without changes, or too large to show." }

const PATCHES = [KETTLE, TIMER, BINARY]

const shape = (split: Split): readonly unknown[] => (split.kind === "split" ? [split.opening, split.findings.map((one) => [one.path, one.line])] : [split.words, split.wrong])

describe("a review's words split into findings, each citing a changed line of the pull request", () => {
  test.each([
    ["the first line alone is the opening, with no findings", "abc1234: ran the kettle tests.", ["abc1234: ran the kettle tests.", []]],
    ["each line after the first is one finding, blank lines left out", "abc1234\n\nsrc/kettle.ts:12 hot is 3 where the doc says 2.\nsrc/timer.ts:1 never turns off.\n", ["abc1234", [["src/kettle.ts", 12], ["src/timer.ts", 1]]]],
    ["a citation may stand inside the line, in backticks or after a list mark", "abc1234\n1. `src/kettle.ts:13` dries.\n- Dry at ./src/kettle.ts:11 too.", ["abc1234", [["src/kettle.ts", 13], ["src/kettle.ts", 11]]]],
    ["a line and a column, or a range, cite their first line", "abc1234\nsrc/kettle.ts:12:7 off by one.\nsrc/kettle.ts:10-14 the block.", ["abc1234", [["src/kettle.ts", 12], ["src/kettle.ts", 10]]]],
    ["the first citation of a changed path counts", "abc1234\nlocalhost:3000 answers, but src/timer.ts:1 never turns off.", ["abc1234", [["src/timer.ts", 1]]]],
    ["a hunk's context lines are inside it", "abc1234\nsrc/kettle.ts:14 returns the old value.", ["abc1234", [["src/kettle.ts", 14]]]],
  ] as const)("%s", (_name, words, expected) => {
    expect(shape(splitReview(words, PATCHES))).toEqual(expected as never)
  })

  test.each([
    ["a finding that cites nothing", "abc1234\nThe kettle boils dry.", ["The kettle boils dry.", { kind: "uncited" }]],
    ["a finding that cites a path the pull request does not change", "abc1234\nsrc/stove.ts:3 is hot.", ["src/stove.ts:3 is hot.", { kind: "unchanged path", path: "src/stove.ts" }]],
    ["a finding that cites a line no hunk holds", "abc1234\nsrc/kettle.ts:40 leaks.", ["src/kettle.ts:40 leaks.", { kind: "unchanged line", path: "src/kettle.ts", line: 40 }]],
    ["a finding on a file GitHub shows no patch of", "abc1234\nassets/kettle.png:1 is blurry.", ["assets/kettle.png:1 is blurry.", { kind: "unchanged line", path: "assets/kettle.png", line: 1 }]],
    ["the first wrong finding, after a right one", "abc1234\nsrc/timer.ts:1 never turns off.\nsrc/kettle.ts:9 leaks.\nNo citation.", ["src/kettle.ts:9 leaks.", { kind: "unchanged line", path: "src/kettle.ts", line: 9 }]],
  ] as const)("%s is wrong, and named", (_name, words, expected) => {
    expect(shape(splitReview(words, PATCHES))).toEqual(expected as never)
  })

  test("a file's patch cut across pages is one patch again", () => {
    const halves = [{ path: "src/kettle.ts", patch: KETTLE.patch.slice(0, 40) }, TIMER, { path: "src/kettle.ts", patch: KETTLE.patch.slice(40) }]
    expect(shape(splitReview("abc1234\nsrc/kettle.ts:13 dries.", halves))).toEqual(["abc1234", [["src/kettle.ts", 13]]])
  })

  test("the cited lines are cut from the hunk by code: the cited line marked, each kept line numbered, a removed line unnumbered", () => {
    const split = splitReview("abc1234\nsrc/kettle.ts:12 hot is 3.", PATCHES)
    const lines = split.kind === "split" ? split.findings.map((one) => one.lines) : []
    expect(lines).toEqual(["src/kettle.ts, line 12:\n  10   const cold = 1\n     - const hot = 2\n  11 + const hot = 3\n> 12 + const dry = 4\n  13   return hot\n  14   }"])
  })

  test("a long hunk is cut to six rows each side of the cited line", () => {
    const body = Array.from({ length: 40 }, (_, at) => ` line ${at + 1}`).join("\n")
    const split = splitReview("abc1234\nsrc/long.ts:20 here.", [{ path: "src/long.ts", patch: `@@ -1,40 +1,40 @@\n${body}` }])
    const rows = split.kind === "split" ? (split.findings[0]?.lines.split("\n").slice(1) ?? []) : []
    expect([rows.length, rows[0], rows[6], rows[12]]).toEqual([13, "  14   line 14", "> 20   line 20", "  26   line 26"])
  })

  test("the kept findings are posted under the opening, one per line, in their order", () => {
    expect(wordsWith("abc1234", [{ words: "a" }, { words: "b" }])).toBe("abc1234\na\nb")
  })
})

describe("every line a hunk spans on the new side is citable, and no other line is", () => {
  const seeded = (seed: number) => {
    const state = { at: seed }
    return (below: number): number => {
      state.at = (state.at * 1103515245 + 12345) % 2147483648
      return state.at % below
    }
  }

  test("for a hundred generated patches", () => {
    const wrongs = Array.from({ length: 100 }, (_, seed) => {
      const next = seeded(seed + 1)
      const spans = Array.from({ length: 1 + next(3) }, (_one, at) => ({ first: 1 + at * 50 + next(20), count: 1 + next(8) }))
      const patch = spans.map((span) => [`@@ -${span.first},${span.count} +${span.first},${span.count} @@`, ...Array.from({ length: span.count }, (_line, at) => (at % 2 === 0 ? `+added ${at}` : ` kept ${at}`))].join("\n")).join("\n")
      const inside = (line: number): boolean => spans.some((span) => line >= span.first && line < span.first + span.count)
      return Array.from({ length: 160 }, (_line, at) => at + 1).filter((line) => (splitReview(`abc1234\nsrc/a.ts:${line} x`, [{ path: "src/a.ts", patch }]).kind === "split") !== inside(line))
    })
    expect(wrongs.flat()).toEqual([])
  })

  test("a hunk that only removes lines spans the line before the removal", () => {
    expect(hunksOf("@@ -5,2 +4,0 @@\n-gone\n-gone too").map((one) => [one.first, one.last])).toEqual([[4, 4]])
  })
})
