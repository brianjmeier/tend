import { expect, test } from "bun:test"

import { fuzzyMatch, fuzzyRank } from "./fuzzy"

const PATHS = [
  "examples/contexts/brian/lib/worker-desk.tsx",
  "examples/contexts/brian/lib/worker-desk.test.tsx",
  "examples/contexts/brian/lib/desk-backend.ts",
  "examples/contexts/brian/lib/desk-types.ts",
  "packages/kit/src/file-editor.tsx",
  "packages/kit/src/overlays.tsx",
  "docs/redesign/design/gen.ts",
  "README.md",
]
const rank = (query: string) => fuzzyRank(query, PATHS, (path) => path, 5).map((hit) => hit.path)

test("every letter must appear in order; a query with none left over matches nothing", () => {
  expect(fuzzyMatch("wd", "lib/worker-desk.tsx")).not.toBeNull()
  expect(fuzzyMatch("dw", "lib/worker-desk.tsx")).toBeNull()
  expect(fuzzyMatch("xyz", "abc")).toBeNull()
  expect(fuzzyMatch("", "anything")).toEqual({ score: 0, positions: [] })
})

test("word starts, runs of letters and the file's own name read best", () => {
  /* `wd` lands on Worker-Desk's initials rather than on stray letters. */
  expect(rank("wd")[0]).toBe("examples/contexts/brian/lib/worker-desk.tsx")
  expect(rank("wdtest")[0]).toBe("examples/contexts/brian/lib/worker-desk.test.tsx")
  expect(rank("deskback")[0]).toBe("examples/contexts/brian/lib/desk-backend.ts")
  /* A run of letters beats the same letters scattered. */
  expect(rank("overlay")[0]).toBe("packages/kit/src/overlays.tsx")
  /* Letters in the file's name beat the same letters in its folders. */
  expect(rank("editor")[0]).toBe("packages/kit/src/file-editor.tsx")
  /* And the shorter of two equal readings comes first. */
  expect(rank("desk")).toEqual([
    "examples/contexts/brian/lib/desk-types.ts",
    "examples/contexts/brian/lib/desk-backend.ts",
    "examples/contexts/brian/lib/worker-desk.tsx",
    "examples/contexts/brian/lib/worker-desk.test.tsx",
  ])
})

test("case never matters; positions name the letters for a highlight", () => {
  expect(fuzzyMatch("readme", "README.md")).not.toBeNull()
  expect(fuzzyMatch("Readme", "README.md")).not.toBeNull()
  expect(fuzzyMatch("PREF", "apps/dashboard/prefetch.ts")).not.toBeNull()
  expect(fuzzyMatch("wd", "lib/worker-desk.tsx")!.positions).toEqual([4, 11])
})

test("ranking caps at the limit and an empty query keeps the items' own order", () => {
  expect(rank("").length).toBe(5)
  expect(rank("")).toEqual(PATHS.slice(0, 5))
  expect(rank("ts").length).toBe(5)
})
