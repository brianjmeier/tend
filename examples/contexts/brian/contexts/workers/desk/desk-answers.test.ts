import { describe, expect, test } from "bun:test"
import { decodeIndexAnswer } from "./desk-answers"

describe("decodeIndexAnswer", () => {
  test("preserves the source on legacy Git answers", () => {
    expect(decodeIndexAnswer({ paths: ["src/a.ts"], source: "git", truncated: false })).toEqual({
      rows: [{ path: "src/a.ts", kind: "file" }],
      paths: ["src/a.ts"],
      partialReasons: [],
      truncated: false,
      source: "git",
    })
  })
})
