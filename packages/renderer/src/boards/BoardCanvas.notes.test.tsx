import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS } from "../../test-support/board-canvas"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { boardSession } from "../../../protocol/test-support/board-snapshots"
import { BoardCanvas } from "./BoardCanvas"
import { NOTE_GAP_PX, type BoardNote } from "./BoardNotes"

afterEach(cleanup)

const near = { id: "near", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "near" } as const
const page = { id: "page", kind: "html", x: 0, y: 400, w: 600, h: 400, html: "<h1 id='t'>Title</h1><p>Body</p>" } as const
const drawing: BoardRecord = { name: "review", revision: 1, shapes: [near, page] }

const session: TendBoardSession = boardSession("sess-plan", {
  displayName: "Planner",
  terminal: "rpc",
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: drawing } } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const noteOf = (key: string, at: Pick<BoardNote, "board" | "shape" | "element">): BoardNote => ({ key, ...at, content: <p>{`note ${key}`}</p> })

const mount = (notes: readonly BoardNote[]) => {
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={createFakeTendClient({ status: "ready" } as never)} session={session} notes={notes} />)
  const svg = view.getByRole("img", { name: "review" }) as unknown as SVGSVGElement
  const camera = () => {
    const [x, y, scale] = /translate\((\S+)px, (\S+)px\) scale\((\S+)\)/.exec(svg.style.transform)!.slice(1).map(Number) as [number, number, number]
    return { x, y, scale }
  }
  const note = (key: string) => view.container.querySelector<HTMLElement>(`[data-board-note="${key}"]`)
  return { view, camera, note }
}

test("a note stands to the right of its shape, top-aligned, at the camera's place for it", () => {
  const it = mount([noteOf("a", { board: "plan", shape: "near", element: null })])
  const camera = it.camera()
  const drawn = it.note("a")
  expect(drawn?.textContent).toBe("note a")
  expect(parseFloat(drawn!.style.left)).toBeCloseTo((near.x + near.w) * camera.scale + camera.x + NOTE_GAP_PX, 6)
  expect(parseFloat(drawn!.style.top)).toBeCloseTo(near.y * camera.scale + camera.y, 6)
})

test("a note on an element inside a doc stands beside that element once the doc has loaded", async () => {
  const it = mount([noteOf("t", { board: "plan", shape: "page", element: "t" })])
  await waitFor(() => expect(it.note("t")).not.toBeNull())
  const camera = it.camera()
  expect(parseFloat(it.note("t")!.style.top)).toBeCloseTo(page.y * camera.scale + camera.y, 6)
})

test("a note whose shape, element or board is not on show draws nothing", async () => {
  const it = mount([
    noteOf("shape", { board: "plan", shape: "nowhere", element: null }),
    noteOf("element", { board: "plan", shape: "page", element: "gone" }),
    noteOf("board", { board: "other", shape: "near", element: null }),
    noteOf("here", { board: "plan", shape: "page", element: "t" }),
  ])
  await waitFor(() => expect(it.note("here")).not.toBeNull())
  expect(it.note("shape")).toBeNull()
  expect(it.note("element")).toBeNull()
  expect(it.note("board")).toBeNull()
})
