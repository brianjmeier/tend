import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardContext, type TendBoardSession } from "../../../protocol/src/client"
import { boardsFor } from "./DeskStage"

afterEach(cleanup)

const board: BoardRecord = {
  name: "what #3075 is about",
  revision: 1,
  shapes: [{ id: "registry", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "registry" }],
}

const hand: TendBoardSession = {
  id: "sess-hand",
  displayName: "hand on #3075",
  alive: true,
  machine: "dev-brian",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: { sketch: { revision: 1, shapes: [] } },
  } as unknown as NonNullable<TendBoardSession["conversation"]>,
}

const prs: TendBoardContext = {
  id: "prs",
  title: "Pull requests",
  updatedRevision: 1,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [hand],
  frame: null,
  boards: { "pr:3075": board },
}

describe("the desk's board surface", () => {
  test("a context address opens the context's own board; a session address opens the conversation's", () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const view = render(<Boards address={{ context: "prs" }} boardId="pr:3075" />)
    expect(view.getByRole("img", { name: "what #3075 is about" }).querySelector('[data-shape="registry"]')).not.toBeNull()
    expect(view.container.querySelector('[data-desk-boards="context-prs"]')).not.toBeNull()
    view.unmount()
    const bySession = render(<Boards address={{ session: "sess-hand" }} />)
    expect(bySession.getByRole("img", { name: "sketch" })).not.toBeNull()
    bySession.unmount()
    /* A session the board does not hold renders nothing, like Conversation. */
    const gone = render(<Boards address={{ session: "sess-gone" }} />)
    expect(gone.container.innerHTML).toBe("")
  })
})
