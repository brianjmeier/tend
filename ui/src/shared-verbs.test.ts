import { describe, expect, test } from "bun:test"

import { wireVerbs } from "./shared-verbs"

describe("the closed-board archive port", () => {
  test("reads summaries and restores through the ordinary board patch", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return name === "boards.archived"
        ? {
            boards: [
              {
                sessionId: "sess-plan",
                boardId: "cycle-26-priorities",
                name: "Cycle 26 Priorities",
              },
            ],
          }
        : {}
    })

    expect(await ports.boardArchive.archived("sess-plan")).toEqual([
      {
        sessionId: "sess-plan",
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ])
    await ports.boardArchive.restore("sess-plan", "cycle-26-priorities")

    expect(calls).toEqual([
      { name: "boards.archived", body: { session: "sess-plan" } },
      {
        name: "board.patch",
        body: {
          session: "sess-plan",
          board: "cycle-26-priorities",
          ops: [{ op: "restore" }],
        },
      },
    ])
  })

  test("refuses a malformed archive answer before the drawer sees it", async () => {
    const ports = wireVerbs(async () => ({
      boards: [{ sessionId: "sess-plan", boardId: 26 }],
    }))

    await expect(ports.boardArchive.archived("sess-plan")).rejects.toThrow(
      /malformed archived-boards list/,
    )
  })
})
