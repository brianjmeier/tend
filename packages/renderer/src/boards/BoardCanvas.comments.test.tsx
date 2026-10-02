/**
 * The Board with the person's comments on it (D1–D4): the Comment tool in
 * the strip under N; pins for every comment the snapshot carries, at the
 * point each was made, under every tool; the composer beside its pin (the
 * phone's bottom sheet); the batch panel that sends the drafts to the
 * board's session as one message; the thread under a sent pin, Resolve,
 * Reopen, Delete — each one the daemon's verb, each answer the next
 * snapshot; and an HTML page read like a page yet moved from anywhere on
 * it, its document's pointer reaching the sheet as the sheet's own.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import type { BoardComment } from "../../../boards/src/board-comments"
import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { BoardCommentDeleteInput, BoardCommentDraftInput, BoardCommentReplyInput, BoardCommentResolveInput, BoardCommentsSendInput, BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardCommentsPort, type TendBoardSession, type TendBoardStation } from "../../../protocol/src/client"
import { BoardCanvas } from "./BoardCanvas"
import { PIN_PX } from "./board-comment-layout"

afterEach(cleanup)

const NOW = Date.now()
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const draft: BoardComment = {
  id: "bc-1", target: { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } },
  author: "user", body: "Rename it to Parse.", state: "draft", revision: 3, createdAt: ago(9),
}
const sent: BoardComment = {
  id: "bc-2", target: { shape: "page", element: { selector: "#t", text: "Title" }, at: { x: 450, y: 40 }, box: { x: 400, y: 0, w: 600, h: 400 } },
  author: "user", body: "Make this heading shorter.", state: "sent", revision: 3, createdAt: ago(8), sentAt: ago(5), to: "sess-plan",
  replies: [{ author: { session: "sess-plan" }, body: "Done — shortened.", at: ago(2) }],
}
const resolved: BoardComment = {
  id: "bc-3", target: { shape: "note", at: { x: 280, y: 280 }, box: { x: 100, y: 200, w: 200, h: 100 } },
  author: "user", body: "Move it left.", state: "resolved", revision: 2, createdAt: ago(20), sentAt: ago(15), to: "sess-plan",
  resolvedAt: ago(1), resolvedBy: { session: "sess-plan" },
}

const drawing = (comments: readonly BoardComment[] = [draft, sent, resolved], selection: string[] = []): BoardRecord => ({
  name: "review",
  revision: 3,
  shapes: [
    { id: "note", kind: "rect", x: 100, y: 200, w: 200, h: 100, text: "Rename it" },
    { id: "page", kind: "html", x: 400, y: 0, w: 600, h: 400, html: "<h1 id='t'>Title</h1><p>Body</p>" },
  ],
  ...(selection.length === 0 ? {} : { selection }),
  ...(comments.length === 0 ? {} : { comments: [...comments] }),
})

const conversation = (board: BoardRecord) =>
  ({ program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: board } }) as unknown as NonNullable<TendBoardSession["conversation"]>

const planner = (board: BoardRecord): TendBoardSession => ({
  id: "sess-plan", displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: conversation(board),
})

type Calls = { drafts: BoardCommentDraftInput[]; sends: BoardCommentsSendInput[]; replies: BoardCommentReplyInput[]; resolves: BoardCommentResolveInput[]; deletes: BoardCommentDeleteInput[]; patches: BoardPatchInput[] }

/** A daemon that answers every verb, or refuses each with the sentence given. */
const world = (refuse?: string) => {
  const calls: Calls = { drafts: [], sends: [], replies: [], resolves: [], deletes: [], patches: [] }
  const answer = <T,>(value: T): Promise<T> => (refuse === undefined ? Promise.resolve(value) : Promise.reject(new Error(refuse)))
  const boardComments: TendBoardCommentsPort = {
    draft: (input) => { calls.drafts.push(input); return answer({ comment: "bc-new" }) },
    send: (input) => { calls.sends.push(input); return answer({ sent: ["bc-1"] }) },
    reply: (input) => { calls.replies.push(input); return answer(undefined) },
    resolve: (input) => { calls.resolves.push(input); return answer(undefined) },
    delete: (input) => { calls.deletes.push(input); return answer(undefined) },
  }
  const client = createFakeTendClient({ status: "ready" } as never, {
    boardComments,
    patchBoard: (input) => { calls.patches.push(input); return Promise.resolve() },
  })
  return { client, calls }
}

const open = (it: ReturnType<typeof world>, board = drawing(), extra: Partial<Parameters<typeof BoardCanvas>[0]> = {}) => {
  const session = planner(board)
  const view = render(
    <BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={(id) => (id === "sess-plan" ? session : undefined)} {...extra} />,
  )
  return { view, svg: view.getByRole("img", { name: "review" }), session }
}

test("removed cards and HTML pages release their retained canvas resources on board changes, not pointermoves", () => {
  const it = world()
  const sizes: Array<{ glances: number; htmlHooks: number }> = []
  const observe = (size: { glances: number; htmlHooks: number }) => sizes.push(size)
  const revised = (revision: number, suffix: number, present: boolean): BoardRecord => ({
    name: "cache churn",
    revision,
    shapes: present ? [
      { id: `card-${suffix}`, kind: "rect", x: 0, y: 0, w: 100, h: 40, link: { session: "sess-plan" } },
      { id: `page-${suffix}`, kind: "html", x: 200, y: 0, w: 200, h: 100, html: "<p>Page</p>" },
    ] : [],
  })
  const canvas = (board: BoardRecord) => (
    <BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={planner(board)} onRetainedShapeCaches={observe} />
  )
  const view = render(canvas(revised(1, 0, true)))
  expect(sizes.at(-1)).toEqual({ glances: 1, htmlHooks: 1 })

  const svg = view.getByRole("img", { name: "cache churn" })
  const checks = sizes.length
  fireEvent.pointerDown(svg, { clientX: 600, clientY: 400, button: 0, pointerId: 1 })
  fireEvent.pointerMove(svg, { clientX: 620, clientY: 420, pointerId: 1 })
  expect(sizes).toHaveLength(checks)

  for (let index = 1; index <= 4; index++) {
    view.rerender(canvas(revised(index * 2, index - 1, false)))
    expect(sizes.at(-1)).toEqual({ glances: 0, htmlHooks: 0 })
    view.rerender(canvas(revised(index * 2 + 1, index, true)))
    expect(sizes.at(-1)).toEqual({ glances: 1, htmlHooks: 1 })
  }
})

const pinsOf = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll("[data-comment-pin]")] as HTMLElement[]
const pressed = (view: ReturnType<typeof render>, name: string) => view.getByRole("button", { name }).getAttribute("aria-pressed")

describe("the Comment tool and the pins", () => {
  test("N picks the tool and Esc leaves it; the pins stand under every tool at the point each comment was made, numbered by its place; the resolved hide until the panel asks; the strip counts the drafts", async () => {
    const it = world()
    /* What other suites left in this DOM's storage is theirs. */
    const stored = () => Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index)).sort()
    const storedBefore = stored()
    const { view } = open(it)
    /* Under Select, the tool the board opens in: the draft and the sent pin, not the resolved. */
    expect(pressed(view, "Select")).toBe("true")
    let pins = pinsOf(view)
    expect(pins.map((pin) => pin.getAttribute("data-comment-pin"))).toEqual(["bc-1", "bc-2"])
    expect(pins[0]?.getAttribute("data-state")).toBe("draft")
    expect(pins[0]?.textContent).toBe("1")
    /* At the pressed point, its corner on it: (150, 250) → left 150, top 250 − the pin. */
    expect(pins[0]?.style.left).toBe("150px")
    expect(pins[0]?.style.top).toBe(`${250 - PIN_PX}px`)
    /* The page's element, once the document has loaded (the test DOM lays
       every element at the page's corner, with no size): the pressed point
       kept inside the element, so at the page's corner here. */
    await waitFor(() => expect(pinsOf(view)[1]?.style.left).toBe("400px"))
    pins = pinsOf(view)
    expect(pins[1]?.style.top).toBe(`${0 - PIN_PX}px`)
    expect(pins[1]?.getAttribute("data-state")).toBe("sent")
    expect(pins[1]?.querySelector("[data-replies]")?.textContent).toBe("1")
    expect(view.getByRole("button", { name: "Comment" }).querySelector("[data-badge]")?.textContent).toBe("1")
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()

    fireEvent.keyDown(window, { key: "n" })
    expect(pressed(view, "Comment")).toBe("true")
    const panel = view.getByRole("complementary", { name: "Board comments" })
    /* The panel has a band of its own (panelReserveOf): the drawing
       narrows by it, and no pin draws under it. */
    expect((view.container.querySelector("[data-comment-pins]") as HTMLElement).style.right).toBe("312px")
    expect((view.getByRole("img", { name: "review" }).parentElement as HTMLElement).style.paddingRight).toBe("312px")
    expect(within(panel).getByRole("region", { name: "Drafts" }).textContent).toContain("Rename it to Parse.")
    expect(within(panel).getByRole("region", { name: "Sent" }).textContent).toContain("Title")
    expect(panel.textContent).toContain("1 resolved, hidden")
    fireEvent.click(within(panel).getByRole("switch", { name: "Show resolved" }))
    pins = pinsOf(view)
    expect(pins.map((pin) => pin.getAttribute("data-comment-pin"))).toEqual(["bc-1", "bc-2", "bc-3"])
    expect(pins[2]?.getAttribute("data-state")).toBe("resolved")
    expect(within(panel).getByRole("region", { name: "Resolved" }).textContent).toContain("Move it left.")
    fireEvent.keyDown(window, { key: "Escape" })
    expect(pressed(view, "Select")).toBe("true")
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()
    expect(pinsOf(view)).toHaveLength(3)
    /* Nothing of this touched the drawing, and nothing was stored here. */
    expect(it.calls.patches).toEqual([])
    expect(stored()).toEqual(storedBefore)
  })

  test("a pin on a shape smaller than two pins on screen is a dot; a positional selector that finds other words is a stale pin, at the pressed point, and says so", async () => {
    const it = world()
    const tiny: BoardComment = { ...draft, id: "bc-tiny", target: { shape: "dot", at: { x: 10, y: 10 }, box: { x: 0, y: 0, w: 30, h: 20 } } }
    const stale: BoardComment = {
      ...sent, id: "bc-stale",
      target: { shape: "page", element: { selector: "html > body:nth-of-type(1) > p:nth-of-type(1)", text: "Gone words", box: { x: 0, y: 40, w: 600, h: 20 } }, at: { x: 700, y: 50 }, box: { x: 400, y: 0, w: 600, h: 400 } },
    }
    const board = drawing([tiny, stale])
    board.shapes = [...board.shapes, { id: "dot", kind: "rect", x: 0, y: 0, w: 30, h: 20 } as never]
    const { view } = open(it, board)
    const dot = view.getByRole("button", { name: "Comment 1 (draft): dot" })
    expect(dot.hasAttribute("data-small")).toBe(true)
    expect(dot.style.width).toBe("12px")
    /* The page's paragraph says "Body" now, not "Gone words": the pin is
       stale, at the point pressed through the page's box. */
    await waitFor(() => expect(view.getByRole("button", { name: "Comment 2 (sent · 1 reply · element changed): Gone words" })).toBeDefined())
    const marked = view.getByRole("button", { name: /element changed/ })
    expect(marked.getAttribute("title")).toContain("changed since")
    expect(marked.style.left).toBe("700px")
    expect(marked.style.top).toBe(`${50 - PIN_PX}px`)
  })

  test("pins follow a shape that moved: the same relative place inside its box now", () => {
    const it = world()
    const moved = drawing([draft])
    moved.shapes = [{ ...moved.shapes[0]!, x: 500, y: 600, w: 400, h: 50 } as never, moved.shapes[1]!]
    const { view } = open(it, moved)
    /* A quarter along, half down, of the box as it stands now. */
    expect(pinsOf(view)[0]?.style.left).toBe("600px")
    expect(pinsOf(view)[0]?.style.top).toBe(`${625 - PIN_PX}px`)
  })

  test("mid-drag, a pin rides the shape where it is drawn, not where it was stored (BD-06)", () => {
    const it = world()
    const { view, svg } = open(it, drawing([draft]))
    /* Pressed on the note at (150, 250) under Select and dragged +100,+80,
       with no lift: the pin is a quarter along, half down, of the box as it
       stands under the hand. */
    fireEvent.pointerDown(svg, { clientX: 150, clientY: 250, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 200, clientY: 290, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 250, clientY: 330, buttons: 1, pointerId: 1 })
    expect(it.calls.patches).toEqual([])
    expect(pinsOf(view)[0]?.style.left).toBe("250px")
    expect(pinsOf(view)[0]?.style.top).toBe(`${330 - PIN_PX}px`)
    fireEvent.pointerUp(svg, { clientX: 250, clientY: 330, pointerId: 1 })
    expect(pinsOf(view)[0]?.style.left).toBe("250px")
  })
})

describe("writing a comment", () => {
  test("a press on a shape opens the composer beside the point; Add sends the draft verb with the target and the words, and the composer closes; a refusal stays in it", async () => {
    const it = world()
    const { view, svg } = open(it)
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    fireEvent.pointerDown(svg, { clientX: 110, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 110, clientY: 250, pointerId: 1 })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.textContent).toContain("Rename it")
    /* Its pin stands where the comment will land — the pressed point, a
       pin that is not yet a button — and the composer beside it, never
       over the shape's words: to the right would cover the note (100–300
       across, 200–300 down), so it stands below the note, its right edge
       on the pin's, inside the room the panel leaves. */
    const coming = view.getByRole("img", { name: "New comment (draft): Rename it" })
    expect(coming.style.left).toBe("110px")
    expect(coming.style.top).toBe(`${250 - PIN_PX}px`)
    expect(Number.parseFloat(dialog.style.top)).toBeGreaterThanOrEqual(300 + 12)
    expect(Number.parseFloat(dialog.style.left)).toBe(8)
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "Rename it to Parse." } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", target: { shape: "note", at: { x: 110, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }, body: "Rename it to Parse." }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.patches).toEqual([])

    cleanup()
    const refused = world('The board "plan" already holds 200 comments; delete resolved ones before adding another.')
    const again = open(refused)
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.pointerDown(again.svg, { clientX: 150, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.change(again.view.getByRole("textbox", { name: "Comment" }), { target: { value: "One more" } })
    fireEvent.click(again.view.getByRole("button", { name: "Add" }))
    await waitFor(() => expect(again.view.getByRole("alert").textContent).toContain("already holds 200 comments"))
    expect(again.view.getByRole("dialog", { name: "New comment" })).toBeDefined()
  })

  test("words half typed are never lost: a press on the sheet, or on another shape, while writing puts them down as a draft on what they were about", async () => {
    const it = world()
    const { view, svg } = open(it, drawing([]))
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    fireEvent.pointerDown(svg, { clientX: 110, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 110, clientY: 250, pointerId: 1 })
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "A thought, half" } })
    /* A mis-tap on the bare sheet: the composer closes and the words are a draft. */
    fireEvent.pointerDown(svg, { clientX: 700, clientY: 600, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 700, clientY: 600, pointerId: 1 })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", target: { shape: "note", at: { x: 110, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }, body: "A thought, half" }])
    /* Another shape pressed while writing: the first words go down on the
       first shape, and the composer opens on the second. */
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 260, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 120, clientY: 260, pointerId: 1 })
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "Second thought" } })
    fireEvent.pointerDown(svg, { clientX: 500, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 500, clientY: 100, pointerId: 1 })
    await waitFor(() => expect(it.calls.drafts).toHaveLength(2))
    expect(it.calls.drafts[1]).toMatchObject({ target: { shape: "note", at: { x: 120, y: 260 } }, body: "Second thought" })
    expect(view.getByRole("dialog", { name: "New comment" }).textContent).toContain("page")
    /* An empty composer leaves nothing behind. */
    fireEvent.keyDown(view.getByRole("textbox", { name: "Comment" }), { key: "Escape" })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.drafts).toHaveLength(2)
  })

  test("a press on the bare sheet under the Comment tool pans the drawing and opens nothing", () => {
    const it = world()
    const { view, svg } = open(it)
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 50, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 80, clientY: 70, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 80, clientY: 70, pointerId: 1 })
    expect(view.queryByRole("dialog")).toBeNull()
    expect(svg.getAttribute("viewBox")?.startsWith("-30 -20 ")).toBe(true)
    expect(it.calls.patches).toEqual([])
  })

  test("a shape selected, then the Comment tool — from the strip, or a bare N, which never types into the shape: the composer opens on it, the keyboard's way in", () => {
    const it = world()
    const { view } = open(it, drawing([], ["note"]))
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    expect(view.getByRole("dialog", { name: "New comment" }).textContent).toContain("Rename it")
    /* The selection goes: the island would stand over the pin. */
    expect(it.calls.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: [] }] }])
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()

    cleanup()
    const again = open(world(), drawing([], ["note"]))
    fireEvent.keyDown(window, { key: "n" })
    expect(pressed(again.view, "Comment")).toBe("true")
    expect(again.view.getByRole("dialog", { name: "New comment" }).textContent).toContain("Rename it")
    /* No text editor opened on the shape with an "n" in it. */
    expect(again.view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
    expect((again.view.getByRole("textbox", { name: "Comment" }) as HTMLTextAreaElement).value).toBe("")
  })

  test("closing the composer hands focus back to where it opened from: the pin, or the sheet", async () => {
    const it = world()
    const { view, svg } = open(it)
    const pin = pinsOf(view)[0]!
    pin.focus()
    fireEvent.click(pin)
    const dialog = view.getByRole("dialog", { name: "Comment 1" })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(document.activeElement).toBe(pinsOf(view)[0]!)
    /* From a press on the sheet: back to the sheet. */
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.pointerDown(svg, { clientX: 110, clientY: 250, button: 0, pointerId: 1 })
    const fresh = view.getByRole("dialog", { name: "New comment" })
    expect(fresh.contains(document.activeElement)).toBe(true)
    fireEvent.click(within(fresh).getByRole("button", { name: "Close comment" }))
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(document.activeElement).toBe(svg)
  })

  test("a draft's pin opens its words to rewrite or remove; the batch panel removes a draft too", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.click(pinsOf(view)[0]!)
    const dialog = view.getByRole("dialog", { name: "Comment 1" })
    expect((within(dialog).getByRole("textbox", { name: "Comment" }) as HTMLTextAreaElement).value).toBe("Rename it to Parse.")
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "Rename it to Parse, please." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-1", body: "Rename it to Parse, please." }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.click(view.getByRole("button", { name: "Remove draft 1" }))
    expect(it.calls.deletes).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-1" }])
  })
})

describe("sending the batch", () => {
  test("the panel sends every draft to the board's session as one message and prints the word; a refusal prints and nothing else changes", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.keyDown(window, { key: "n" })
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(panel.textContent).toContain("To Planner")
    fireEvent.click(within(panel).getByRole("button", { name: "Send comments (1)" }))
    /* By id — the drafts this panel showed ticked, never one it has not shown. */
    expect(it.calls.sends).toEqual([{ session: "sess-plan", board: "plan", to: "sess-plan", comments: ["bc-1"] }])
    await waitFor(() => expect(within(panel).getByRole("status").textContent).toBe("Sent 1 to Planner"))

    cleanup()
    const refused = world('The session "sess-plan" is archived; comments are sent to a session on the board. Your drafts are kept.')
    const again = open(refused)
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.click(again.view.getByRole("button", { name: "Send comments (1)" }))
    await waitFor(() => expect(again.view.getByRole("alert").textContent).toContain("Your drafts are kept."))
    expect(again.view.queryByRole("status")).toBeNull()
  })

  test("a station's board chooses among the sessions hosted there and sends to the chosen one", () => {
    const it = world()
    const hosted = (id: string, displayName: string): TendBoardSession => ({ ...planner(drawing([])), id, displayName })
    const stations: TendBoardStation[] = [{
      id: "planner", title: "Planning", updatedRevision: 1, draw: null, view: null, pendingVersion: null, frame: null,
      sessions: [hosted("s1", "Planner"), hosted("s2", "Builder")],
      boards: { plan: drawing([draft]) },
    }]
    const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} address={{ station: "planner" }} stations={stations} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
    fireEvent.keyDown(window, { key: "n" })
    const send = view.getByRole("button", { name: "Send comments (1)" }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(view.getByLabelText("Comment recipient"), { target: { value: "s2" } })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    expect(it.calls.sends).toEqual([{ station: "planner", board: "plan", to: "s2", comments: ["bc-1"] }])
  })
})

describe("a sent comment's thread", () => {
  test("its pin opens the words, where they went, and the agent's reply under them; Resolve, then Reopen once resolved, then Delete — each the daemon's verb", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.click(pinsOf(view)[1]!)
    const dialog = view.getByRole("dialog", { name: "Comment 2" })
    expect(dialog.textContent).toContain("Make this heading shorter.")
    expect(dialog.textContent).toContain("sent to Planner · 5m ago")
    expect(within(dialog).getByRole("list", { name: "Replies" }).textContent).toContain("Done — shortened.")
    expect(within(dialog).getByRole("list", { name: "Replies" }).textContent).toContain("Planner")
    fireEvent.click(within(dialog).getByRole("button", { name: "Resolve" }))
    expect(it.calls.resolves).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-2", resolved: true }])
    /* The snapshot answers: the comment resolved, its pin now hidden
       unless open, its composer offering to reopen. */
    const answered = drawing([draft, { ...sent, state: "resolved", resolvedAt: ago(0), resolvedBy: { session: "sess-plan" } }, resolved])
    const session = planner(answered)
    view.rerender(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} />)
    await waitFor(() => expect(view.getByRole("dialog", { name: "Comment 2" }).textContent).toContain("resolved by Planner"))
    fireEvent.click(view.getByRole("button", { name: "Reopen" }))
    expect(it.calls.resolves[1]).toEqual({ session: "sess-plan", board: "plan", comment: "bc-2", resolved: false })
    /* One verb at a time: Delete waits for the reopen to land. */
    await waitFor(() => expect((view.getByRole("button", { name: "Delete comment" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(view.getByRole("button", { name: "Delete comment" }))
    expect(it.calls.deletes).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-2" }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.patches).toEqual([])
  })
})

describe("answering in a thread", () => {
  test("the person replies under a sent comment: Reply sends the reply verb, and the field empties once it landed; a refusal keeps the words", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.click(pinsOf(view)[1]!)
    const dialog = view.getByRole("dialog", { name: "Comment 2" })
    const field = within(dialog).getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
    expect((within(dialog).getByRole("button", { name: "Reply" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(field, { target: { value: "  The page's heading.  " } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Reply" }))
    expect(it.calls.replies).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-2", body: "The page's heading." }])
    await waitFor(() => expect(field.value).toBe(""))
    /* ⌘↩ replies too. */
    fireEvent.change(field, { target: { value: "And the subtitle." } })
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    expect(it.calls.replies[1]?.body).toBe("And the subtitle.")
    await waitFor(() => expect(field.value).toBe(""))

    cleanup()
    const refused = world('The session "sess-plan" has a full mailbox.')
    const again = open(refused)
    fireEvent.click(pinsOf(again.view)[1]!)
    const box = again.view.getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "Still there?" } })
    fireEvent.click(again.view.getByRole("button", { name: "Reply" }))
    await waitFor(() => expect(again.view.getByRole("alert").textContent).toContain("full mailbox"))
    expect(box.value).toBe("Still there?")
  })

  test("an answer half written is back in the field when the thread is opened again, after another pin was looked at", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.click(pinsOf(view)[1]!)
    fireEvent.change(view.getByRole("textbox", { name: "Reply" }), { target: { value: "Keep the kicker" } })
    fireEvent.click(pinsOf(view)[0]!)
    expect(view.getByRole("dialog", { name: "Comment 1" })).toBeDefined()
    fireEvent.click(pinsOf(view)[1]!)
    expect((view.getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement).value).toBe("Keep the kicker")
    expect(it.calls.replies).toEqual([])
    expect(it.calls.drafts).toEqual([])
  })

  test("a draft has no thread to answer, and a resolved comment is reopened before it is answered", () => {
    const it = world()
    const { view } = open(it, drawing(), {})
    fireEvent.click(pinsOf(view)[0]!)
    expect(within(view.getByRole("dialog", { name: "Comment 1" })).queryByRole("textbox", { name: "Reply" })).toBeNull()
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.click(view.getByRole("switch", { name: "Show resolved" }))
    fireEvent.click(pinsOf(view)[2]!)
    expect(within(view.getByRole("dialog", { name: "Comment 3" })).queryByRole("textbox", { name: "Reply" })).toBeNull()
  })
})

describe("an HTML page on the board (D4)", () => {
  test("is read like a page and moved from anywhere on it: its document's presses arrive on the sheet as pointer events, a still one selects, a drag moves; a wheel it could not use pans", async () => {
    const it = world()
    const { view, svg } = open(it, drawing([]))
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    /* No white of its own, no cursor imposed, and the document takes the pointer. */
    const frame = view.container.querySelector("iframe")!
    expect(frame.className).not.toContain("bg-white")
    expect(frame.className).toContain("bg-transparent")
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin")
    expect((view.container.querySelector("foreignObject") as SVGElement).style.pointerEvents).toBe("auto")
    /* The document forwards a press as the sheet's own event (HtmlShape). */
    const forwarded = (type: string, x: number, y: number, buttons: number) =>
      svg.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, clientX: x, clientY: y, isPrimary: true }))
    /* Each gesture is flushed as a browser would between events. */
    act(() => {
      forwarded("pointerdown", 500, 100, 1)
      forwarded("pointerup", 500, 100, 0)
    })
    expect(it.calls.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["page"] }] }])
    act(() => {
      forwarded("pointerdown", 500, 100, 1)
      forwarded("pointermove", 540, 130, 1)
      forwarded("pointerup", 540, 130, 0)
    })
    expect(it.calls.patches[1]?.ops).toEqual([{ op: "set", id: "page", fields: { x: 440, y: 30 } }])
    /* A finger does the same — on the page where the last move left it. */
    const finger = (type: string, x: number, y: number) =>
      svg.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", button: 0, buttons: 1, clientX: x, clientY: y, isPrimary: true }))
    act(() => {
      finger("pointerdown", 500, 100)
      finger("pointermove", 510, 120)
      finger("pointerup", 510, 120)
    })
    expect(it.calls.patches[2]?.ops).toEqual([{ op: "set", id: "page", fields: { x: 450, y: 50 } }])
    /* The page's document is never unmounted while it moves. */
    expect(view.container.querySelector("iframe")).toBe(frame)
    /* Under the Comment tool a tap inside the page picks the element under
       it — a finger here — and the composer names it; Add drafts on it. */
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    const doc = frame.contentDocument!
    const heading = doc.querySelector("#t")!
    expect(doc.documentElement.hasAttribute("data-tend-picking")).toBe(true)
    const tap = (type: string) => heading.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", button: 0, buttons: type === "pointerdown" ? 1 : 0, clientX: 30, clientY: 12 }))
    /* The tap lands in the page's own document, outside React's own
       events: the render it causes is flushed as a browser would. */
    act(() => {
      tap("pointerdown")
      tap("pointerup")
    })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.textContent).toContain("Title")
    expect(heading.hasAttribute("data-tend-picked")).toBe(true)
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "Shorter." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
    /* The page still stands where its last move (in flight: this daemon
       never answers with a new snapshot) left it; the point is sent with
       the page as painted, so the daemon keeps its place on the page as
       committed. */
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", target: { shape: "page", element: { selector: "#t", text: "Title", box: { x: 0, y: 0, w: 0, h: 0 } }, at: { x: 480, y: 62 }, box: { x: 450, y: 50, w: 600, h: 400 } }, body: "Shorter." }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(doc.querySelector("[data-tend-picked]")).toBeNull())
    fireEvent.keyDown(window, { key: "Escape" })
    expect(doc.documentElement.hasAttribute("data-tend-picking")).toBe(false)
    /* A tap on the page itself — the room below short content, which
       lands on its root or body — is a comment on the page at that point,
       not on an element named `html` quoting the stylesheet. */
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    const below = (type: string) => doc.body.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: type === "pointerdown" ? 1 : 0, clientX: 300, clientY: 380 }))
    act(() => {
      below("pointerdown")
      below("pointerup")
    })
    const onPage = view.getByRole("dialog", { name: "New comment" })
    expect(onPage.textContent).toContain("page")
    expect(onPage.textContent).not.toContain("html{")
    fireEvent.change(within(onPage).getByRole("textbox", { name: "Comment" }), { target: { value: "More room below." } })
    fireEvent.click(within(onPage).getByRole("button", { name: "Add" }))
    expect(it.calls.drafts[1]).toEqual({ session: "sess-plan", board: "plan", target: { shape: "page", at: { x: 750, y: 430 }, box: { x: 450, y: 50, w: 600, h: 400 } }, body: "More room below." })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.keyDown(window, { key: "Escape" })
    /* A wheel the page could not use reaches the sheet and pans it. */
    svg.dispatchEvent(new window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 0, deltaY: 40, clientX: 500, clientY: 100 }))
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    expect(svg.getAttribute("viewBox")?.startsWith("0 40 ")).toBe(true)
  })
})

describe("on a sheet too narrow for the band", () => {
  test("the desk's board beside its chat, the iPad's: the batch rides the bar, and the list opens afloat inside the sheet — never a window-wide sheet over the chat", () => {
    const it = world()
    const { view } = open(it)
    /* The sheet, 720px wide (the desk's board beside a 300px chat). */
    const sheet = view.container.querySelector("[data-sheet] > div") as HTMLElement
    sheet.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 720, height: 1000, right: 720, bottom: 1000, toJSON: () => ({}) }) as DOMRect
    fireEvent.keyDown(window, { key: "n" })
    expect(pressed(view, "Comment")).toBe("true")
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()
    expect((view.container.querySelector("[data-comment-pins]") as HTMLElement).style.right).toBe("0px")
    const bar = view.container.querySelector("[data-comment-bar]") as HTMLElement
    expect(bar.textContent).toContain("1 draft")
    fireEvent.click(view.getByRole("button", { name: "Comment list" }))
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(panel.getAttribute("data-comment-panel")).toBe("float")
    expect(panel.className).toContain("absolute")
    expect(panel.className).not.toContain("fixed")
    expect(panel.style.bottom).toBe(bar.style.bottom)
    expect(document.querySelector("[data-scrim]")).toBeNull()
    /* The list took the bar's place; closing it brings the bar back. */
    expect(view.container.querySelector("[data-comment-bar]")).toBeNull()
    fireEvent.click(within(panel).getByRole("button", { name: "Close comments" }))
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()
    expect(view.container.querySelector("[data-comment-bar]")).not.toBeNull()
    expect(pressed(view, "Comment")).toBe("true")
  })
})

describe("on the phone", () => {
  test("the Comment tool stands in the strip, one tap away; the batch is a bar above the strip; the composer is a bottom sheet; pins take a finger's hit zone", () => {
    const it = world()
    const { view, svg } = open(it, drawing(), { companion: "phone", viewer: { kind: "phone", name: "iPhone" } })
    expect(pinsOf(view)[0]?.className).toContain("before:size-11")
    fireEvent.click(within(view.getByRole("toolbar", { name: "Tools" })).getByRole("button", { name: "Comment" }))
    const bar = view.container.querySelector("[data-comment-bar]") as HTMLElement
    expect(bar.textContent).toContain("1 draft · to Planner")
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()
    fireEvent.pointerDown(svg, { clientX: 150, clientY: 250, button: 0, pointerId: 7, pointerType: "touch" })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.className).toContain("fixed")
    expect(dialog.style.left).toBe("")
    expect(view.container.querySelector("[data-comment-bar]")).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: "Close comment" }))
    fireEvent.click(view.getByRole("button", { name: "Comment list" }))
    const sheet = view.getByRole("complementary", { name: "Board comments" })
    expect(sheet.getAttribute("data-comment-panel")).toBe("sheet")
    fireEvent.click(within(sheet).getByRole("button", { name: "Send comments (1)" }))
    expect(it.calls.sends).toEqual([{ session: "sess-plan", board: "plan", to: "sess-plan", comments: ["bc-1"] }])
  })
})
