import { describe, expect, test } from "bun:test"

import type { FileEdit } from "../../../protocol/src/index"
import type { ProgramEvent } from "../index"
import { translate } from "./translate"

const editsIn = (events: readonly ProgramEvent[]): readonly (readonly FileEdit[])[] => events.flatMap((event) => (event.kind === "tool-edits" ? [event.edits] : []))

describe("a file edit's diff, from Codex's file change", () => {
  test("Codex's file change is the unified diff it sends per change, numbered, and only on a change that completed", () => {
    const changes = [
      { path: "/work/app/a.ts", kind: { type: "update" }, diff: "@@ -1,1 +1,1 @@\n-a\n+b" },
      { path: "/work/app/b.ts", kind: "add", diff: "+b" },
    ]
    const completed = (status: string): string => JSON.stringify({ method: "item/completed", params: { item: { type: "fileChange", id: "item_7", changes, status } } })
    expect(editsIn(translate(completed("completed")))).toEqual([[
      { kind: "numbered", path: "/work/app/a.ts", diff: "@@ -1,1 +1,1 @@\n-a\n+b" },
      { kind: "numbered", path: "/work/app/b.ts", diff: "+b" },
    ]])
    expect(editsIn(translate(completed("declined")))).toEqual([])
    expect(editsIn(translate(completed("failed")))).toEqual([])
  })
})
