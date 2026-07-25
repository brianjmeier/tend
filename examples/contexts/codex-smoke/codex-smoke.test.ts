import { describe, expect, test } from "bun:test"
import {
  buildCodexSmokeBoard,
  SMOKE_NOTE,
  WRAP_UP_ACTION_ID,
} from "./codex-smoke"

const types = (components: readonly { type: string }[]): string[] =>
  components.map((component) => component.type)

describe("buildCodexSmokeBoard", () => {
  test("always carries the note, the sessions group, and the wrap-up ask", () => {
    const board = buildCodexSmokeBoard([])
    expect(types(board)).toEqual(["note", "group", "ask"])

    const note = board[0]
    expect(note?.properties?.text).toBe(SMOKE_NOTE)

    const ask = board[2]
    expect(ask?.properties?.actions).toEqual([
      { id: WRAP_UP_ACTION_ID, label: "all good — wrap up" },
    ])
  })

  test("with no sessions the group holds a placeholder note, not a ref", () => {
    const [, group] = buildCodexSmokeBoard([])
    expect(group?.children?.map((child) => child.type)).toEqual(["note"])
  })

  test("each started session becomes a labelled session-ref in the group", () => {
    const [, group] = buildCodexSmokeBoard([
      { id: "sess-a", displayName: "codex · michiadas" },
      { id: "sess-b" },
    ])
    const refs = group?.children ?? []
    expect(refs.map((child) => child.type)).toEqual([
      "session-ref",
      "session-ref",
    ])
    expect(refs[0]?.properties).toEqual({
      sessionId: "sess-a",
      label: "codex · michiadas",
    })
    // A session without a display name omits the label rather than emitting undefined.
    expect(refs[1]?.properties).toEqual({ sessionId: "sess-b" })
  })
})
