import { expect, test } from "bun:test"

import type { TendBoardSession } from "../../../protocol/src/client"
import { sessionState } from "./session-state"

const idle = (waiting: number, open: number): TendBoardSession =>
  ({
    id: "s",
    alive: true,
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting, open } },
  }) as unknown as TendBoardSession

test("a session needs the person while an ask waits, and not for one it went on without", () => {
  expect(sessionState(idle(1, 1))).toBe("needs")
  expect(sessionState(idle(0, 1))).toBe("settled")
})
