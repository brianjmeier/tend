import { describe, expect, test } from "bun:test"
import { indexRootTree, TREE_INDEX_LIMITS } from "./tree-index"
import type { FilesIndexRow, FilesListEntry } from "../desk-types"

const tree: Record<string, FilesListEntry[]> = {
  "": [{ name: "empty", kind: "directory" }, { name: "ignored", kind: "directory" }, { name: "file.ts", kind: "file" }],
  "empty": [],
  "ignored": [{ name: "nested", kind: "directory" }],
  "ignored/nested": [{ name: "deep.ts", kind: "file" }],
}

describe("indexRootTree", () => {
  test("returns files, nested folders, empty folders and ignored folders from the supplied root", () => {
    const answer = indexRootTree((path) => ({ entries: tree[path] ?? [], truncated: false }))
    expect(answer.rows).toEqual([
      { path: "empty", kind: "directory" },
      { path: "file.ts", kind: "file" },
      { path: "ignored", kind: "directory" },
      { path: "ignored/nested", kind: "directory" },
      { path: "ignored/nested/deep.ts", kind: "file" },
    ])
    expect(answer.partialReasons).toEqual([])
  })

  test("preserves root lister permission refusals instead of claiming a complete index", () => {
    expect(() => indexRootTree((path) => {
      if (path === "private") throw new Error("permission denied")
      return { entries: [{ name: "private", kind: "directory" }], truncated: false }
    })).toThrow("permission denied")
  })

  test("reports entry, depth, row and byte bounds with their exact reason", () => {
    const entryBound = indexRootTree(() => ({ entries: [], truncated: true }))
    expect(entryBound.partialReasons).toEqual([{ kind: "directory-list-limit", path: "" }])
    const deep = indexRootTree((path) => ({ entries: path === "" ? [{ name: "d", kind: "directory" }] : [], truncated: false }), { limits: { depth: 0 } })
    expect(deep.partialReasons).toEqual([{ kind: "depth-limit", path: "d" }])
    const rowBound = indexRootTree(() => ({ entries: [{ name: "a", kind: "file" }, { name: "b", kind: "file" }], truncated: false }), { limits: { rows: 1 } })
    expect(rowBound.partialReasons).toEqual([{ kind: "row-limit" }])
    const byteBound = indexRootTree(() => ({ entries: [{ name: "long-path", kind: "file" }], truncated: false }), { limits: { bytes: 1 } })
    expect(byteBound.partialReasons).toEqual([{ kind: "byte-limit" }])
  })

  test("excludes git metadata without marking the user tree partial", () => {
    let calls = 0
    const answer = indexRootTree((path) => {
      calls += 1
      if (path === "") return { entries: [{ name: ".git", kind: "directory" }, { name: "src", kind: "directory" }], truncated: false }
      return { entries: [], truncated: false }
    })
    expect(calls).toBe(2)
    expect(answer.rows).toEqual([{ path: "src", kind: "directory" }])
    expect(answer.partialReasons).toEqual([])
  })

  test("accounts exact JSON row and compatibility-path bytes for quoted and escaped names", () => {
    const path = 'quote"and\\slash'
    const row: FilesIndexRow = { path, kind: "file" }
    const encoder = new TextEncoder()
    const base = encoder.encode(JSON.stringify({ rows: [], paths: [], partialReasons: [], truncated: false, source: "walk" })).byteLength
    const rowAndPath = encoder.encode(JSON.stringify(row)).byteLength + encoder.encode(JSON.stringify(path)).byteLength
    const budget = { bytes: base + rowAndPath + 128 }
    const exact = indexRootTree(() => ({ entries: [{ name: path, kind: "file" }], truncated: false }), { limits: budget })
    expect(exact.rows).toEqual([row])
    expect(encoder.encode(JSON.stringify(exact)).byteLength).toBeLessThanOrEqual(budget.bytes)
    const oneByteShort = indexRootTree(() => ({ entries: [{ name: path, kind: "file" }], truncated: false }), { limits: { bytes: budget.bytes - 1 } })
    expect(oneByteShort.rows).toEqual([])
    expect(oneByteShort.partialReasons).toEqual([{ kind: "byte-limit" }])
    expect(TREE_INDEX_LIMITS.bytes).toBe(600 * 1024)
  })
})
