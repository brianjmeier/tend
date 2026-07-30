import { describe, expect, test } from "bun:test"
import {
  buildCodexSmokeBoard,
  SMOKE_NOTE,
  WRAP_UP_ACTION_ID,
} from "./codex-smoke"
// The compiler `setBoard` validates this list with. A test is not bundled into a
// context, so it reaches the daemon side by relative import.
import { compileBoardDocument } from "../../../src/board"

const types = (components: readonly { type: string }[]): string[] =>
  components.map((component) => component.type)

const marks = (
  board: readonly { properties?: Readonly<Record<string, unknown>> }[],
): readonly Readonly<Record<string, unknown>>[] =>
  board[0]?.properties?.elements as readonly Readonly<
    Record<string, unknown>
  >[]

describe("buildCodexSmokeBoard", () => {
  test("is one drawn surface and one control", () => {
    const board = buildCodexSmokeBoard([])
    expect(types(board)).toEqual(["canvas", "button"])

    // The handwriting the board always carries, drawn as words on the surface.
    expect(marks(board)[0]?.text).toBe(SMOKE_NOTE)

    // Wrapping up is something code does, so it stays a typed control on the
    // same action the presentation button dispatches.
    expect(board[1]?.properties).toEqual({
      label: "all good — wrap up",
      actionId: WRAP_UP_ACTION_ID,
    })
  })

  test("with no sessions the surface says so rather than drawing an empty list", () => {
    expect(marks(buildCodexSmokeBoard([])).map((mark) => mark.text)).toEqual([
      SMOKE_NOTE,
      "no codex sessions yet — start one",
    ])
  })

  test("each started session gets a line, its id printed beside the name", () => {
    const elements = marks(
      buildCodexSmokeBoard([
        { id: "sess-a", displayName: "codex · michiadas" },
        { id: "sess-b" },
      ]),
    )
    expect(elements.map((mark) => mark.text)).toEqual([
      SMOKE_NOTE,
      "codex · michiadas",
      "sess-a",
      // A session without a display name still gets a name to sit under.
      "codex session",
      "sess-b",
    ])
    // A session id is the machine's word for it, so it prints; the name is not.
    const ids = elements.filter((mark) => mark.mono === true)
    expect(ids.map((mark) => mark.text)).toEqual(["sess-a", "sess-b"])
    // One row per session: the name and its id share a baseline.
    expect(elements[1]?.y).toBe(elements[2]?.y)
    expect(Number(elements[3]?.y)).toBeGreaterThan(Number(elements[1]?.y))
  })

  test("what it draws is what the daemon compiler accepts", () => {
    for (const refs of [
      [],
      [{ id: "sess-a", displayName: "codex · michiadas" }],
      Array.from({ length: 40 }, (_, index) => ({ id: `sess-${index}` })),
    ]) {
      expect(compileBoardDocument(buildCodexSmokeBoard(refs)).rootComponentId).toBe(
        "root",
      )
    }
    // A smoke run past the drawing's bound says what it left out rather than
    // showing the first two dozen as if they were all of them.
    const crowded = marks(
      buildCodexSmokeBoard(
        Array.from({ length: 40 }, (_, index) => ({ id: `sess-${index}` })),
      ),
    )
    expect(crowded.map((mark) => mark.text)).toContain(
      "…and 16 more running, not drawn",
    )
  })
})
