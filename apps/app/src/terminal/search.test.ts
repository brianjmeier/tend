import { describe, expect, test } from "bun:test"
import type { IBuffer, IBufferLine } from "@xterm/xterm"

import { findBufferMatches } from "./search"

const fakeBuffer = (lines: readonly string[]): IBuffer =>
  ({
    length: lines.length,
    getLine: (row: number): IBufferLine | undefined =>
      lines[row] === undefined ? undefined : ({ translateToString: () => lines[row]! } as unknown as IBufferLine),
  }) as unknown as IBuffer

describe("terminal buffer search", () => {
  test("finds case-insensitive and case-sensitive matches across lines with exact column offsets", () => {
    const buffer = fakeBuffer(["Error: file not found", "warning: retry error soon", "done"])
    expect(findBufferMatches(buffer, "error", false)).toEqual([
      { row: 0, col: 0, length: 5 },
      { row: 1, col: 15, length: 5 },
    ])
    expect(findBufferMatches(buffer, "Error", true)).toEqual([{ row: 0, col: 0, length: 5 }])
    expect(findBufferMatches(buffer, "", false)).toEqual([])
  })
})
