import { describe, expect, test } from "bun:test"

import { BOARD_MAX_ID_CHARS } from "./board-geometry"
import { pageLinkTargetOf } from "./page-policy"

const decode = (attributes: Readonly<Record<string, string>>) => pageLinkTargetOf((name) => attributes[name] ?? null)

describe("a page element's link", () => {
  test("naming a session alone opens that session, as a box's link {session} does", () => {
    expect(decode({ "data-board-session": "sess-1" })).toEqual({ session: "sess-1" })
  })

  test("naming a board and its holder goes to that board", () => {
    expect(decode({ "data-board-link": "b-1", "data-board-session": "sess-1" })).toEqual({ to: { session: "sess-1", board: "b-1" } })
    expect(decode({ "data-board-link": "b-1", "data-board-station": "prs", "data-board-shape": "intro" })).toEqual({ to: { station: "prs", board: "b-1", shape: "intro" } })
  })

  test("a station alone, both holders, a board with no holder, or an over-long id is no link", () => {
    expect(decode({ "data-board-station": "prs" })).toBeUndefined()
    expect(decode({ "data-board-session": "sess-1", "data-board-station": "prs" })).toBeUndefined()
    expect(decode({ "data-board-link": "b-1" })).toBeUndefined()
    expect(decode({ "data-board-session": "sess-1", "data-board-shape": "intro" })).toBeUndefined()
    expect(decode({ "data-board-session": "s".repeat(BOARD_MAX_ID_CHARS + 1) })).toBeUndefined()
    expect(decode({})).toBeUndefined()
  })
})
