import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS } from "../../test-support/board-canvas"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { BoardCanvas } from "./LazyBoardCanvas"

afterEach(cleanup)

const drawing = (revision: number): BoardRecord => ({
  name: "review",
  revision,
  shapes: [{ id: "note", kind: "rect", x: 100, y: 200, w: 200, h: 100, text: "Rename it" }],
})

const planner = (board: BoardRecord): TendBoardSession => ({
  id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: board } } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

test("the lazily loaded board keeps the same canvas, and its tool, when the board changes after loading", async () => {
  const client = createFakeTendClient({ status: "ready" } as never, { patchBoard: () => Promise.resolve() })
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={planner(drawing(3))} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
  const first = await view.findByRole("img", { name: "review" })
  fireEvent.click(view.getByRole("button", { name: "Comment" }))
  view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={planner(drawing(4))} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
  expect(view.getByRole("img", { name: "review" })).toBe(first)
  expect(view.getByRole("button", { name: "Comment" }).getAttribute("aria-pressed")).toBe("true")
})
