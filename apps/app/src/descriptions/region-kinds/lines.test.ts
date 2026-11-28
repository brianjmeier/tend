import { describe, expect, test } from "bun:test"

import type { FaceState } from "../../../../../packages/view/src/index"
import { STATE_WORD } from "../../kit/primitives"
import { ROW_STATE, stateWordsOf } from "./lines"

const FACES: readonly FaceState[] = ["needs", "working", "idle"]

describe("a line's state", () => {
  test("its dot and its words read one table: a Tendy that is idle rests", () => {
    expect(ROW_STATE).toEqual({ needs: "needs", working: "working", idle: "resting" })
    expect(FACES.map(stateWordsOf)).toEqual(FACES.map((face) => STATE_WORD[ROW_STATE[face]]))
  })
})
