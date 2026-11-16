
import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS, shownBoardText } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { BoardComment } from "../../../boards/src/board-comments"
import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { BoardCommentDeleteInput, BoardCommentDraftInput, BoardCommentReplyInput, BoardCommentResolveInput, BoardCommentsClearResolvedInput, BoardCommentsSendInput, BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardCommentsPort, type TendBoardSession, type TendBoardStation } from "../../../protocol/src/client"
import { BoardCanvas } from "./BoardCanvas"
import { machineDeadlineMessage } from "../../../protocol/src/machine-deadline"
import { PIN_PX } from "./board-comment-layout"
import { bridgedPages, type PageLayout } from "../../test-support/page-frames"
import { installPageCapturePort } from "./page-capture"
import type { TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"

afterEach(() => {
  cleanup()
  installPageCapturePort(undefined)
})

const CHOSEN_ID = expect.stringMatching(/^bc-test-root-\d+-id-\d+$/)

const targetOf = (input: BoardCommentDraftInput | undefined) => input !== undefined && "target" in input ? input.target : undefined

const NOW = 0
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
  id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: conversation(board),
})

type Calls = { drafts: BoardCommentDraftInput[]; sends: BoardCommentsSendInput[]; replies: BoardCommentReplyInput[]; resolves: BoardCommentResolveInput[]; deletes: BoardCommentDeleteInput[]; clears: BoardCommentsClearResolvedInput[]; patches: BoardPatchInput[] }

const world = (refuse?: string) => {
  const calls: Calls = { drafts: [], sends: [], replies: [], resolves: [], deletes: [], clears: [], patches: [] }
  const answer = <T,>(value: T): Promise<T> => (refuse === undefined ? Promise.resolve(value) : Promise.reject(new Error(refuse)))
  const boardComments: TendBoardCommentsPort = {
    draft: (input) => { calls.drafts.push(input); return answer({ comment: "comment" in input ? input.comment : input.id }) },
    send: (input) => { calls.sends.push(input); return answer({ sent: ["bc-1"], kept: [] }) },
    reply: (input) => { calls.replies.push(input); return answer(undefined) },
    resolve: (input) => { calls.resolves.push(input); return answer(undefined) },
    clearResolved: (input) => { calls.clears.push(input); return answer(undefined) },
    delete: (input) => { calls.deletes.push(input); return answer(undefined) },
  }
  const client = createFakeTendClient({ status: "ready" } as never, {
    boardComments,
    patchBoard: (input) => { calls.patches.push(input); return Promise.resolve() },
  })
  return { client, calls }
}

const heldWorld = () => {
  const answers: Array<{ readonly verb: string; readonly input: object; readonly answer: ReturnType<typeof Promise.withResolvers<unknown>> }> = []
  const held = <T,>(verb: string, input: object): Promise<T> => {
    const answer = Promise.withResolvers<unknown>()
    answers.push({ verb, input, answer })
    return answer.promise as Promise<T>
  }
  const boardComments: TendBoardCommentsPort = {
    draft: (input) => held("draft", input),
    send: (input) => held("send", input),
    reply: (input) => held("reply", input),
    resolve: (input) => held("resolve", input),
    clearResolved: (input) => held("clearResolved", input),
    delete: (input) => held("delete", input),
  }
  const client = createFakeTendClient({ status: "ready" } as never, { boardComments, patchBoard: () => Promise.resolve() })
  return { client, answers, calls: { drafts: [], sends: [], replies: [], resolves: [], deletes: [], clears: [], patches: [] } as Calls }
}

const headingAbove = (y: number): PageLayout => ({ height: 0, elementAt: (doc, at) => (at.y < y ? doc.querySelector("#t") : doc.body) })

const open = (it: ReturnType<typeof world>, board = drawing(), extra: Partial<Parameters<typeof BoardCanvas>[0]> = {}) => {
  const session = planner(board)
  const view = render(
    <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={(id) => (id === "sess-plan" ? session : undefined)} pageFrames={bridgedPages(headingAbove(30)).frames} {...extra} />,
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
    <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={planner(board)} onRetainedShapeCaches={observe} />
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
    const stored = () => Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index)).sort()
    const storedBefore = stored()
    const { view } = open(it)
    expect(pressed(view, "Select")).toBe("true")
    let pins = pinsOf(view)
    expect(pins.map((pin) => pin.getAttribute("data-comment-pin"))).toEqual(["bc-1", "bc-2"])
    expect(pins[0]?.getAttribute("data-state")).toBe("draft")
    expect(pins[0]?.textContent).toBe("1")
    expect(pins[0]?.style.left).toBe("150px")
    expect(pins[0]?.style.top).toBe(`${250 - PIN_PX}px`)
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
    expect((view.container.querySelector("[data-comment-pins]") as HTMLElement).style.right).toBe("312px")
    expect((view.getByRole("img", { name: "review" }).parentElement?.parentElement as HTMLElement).style.paddingRight).toBe("312px")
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
    expect(pinsOf(view)[0]?.style.left).toBe("600px")
    expect(pinsOf(view)[0]?.style.top).toBe(`${625 - PIN_PX}px`)
  })

  test("mid-drag, a pin rides the shape where it is drawn, not where it was stored (BD-06)", () => {
    const it = world()
    const { view, svg } = open(it, drawing([draft]))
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
  test("a press on a shape opens the composer beside the point; Add sends the draft verb with the target and the words, and the composer closes; a refusal stays on the comment's pin with Retry", async () => {
    const it = world()
    const { view, svg } = open(it)
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    fireEvent.pointerDown(svg, { clientX: 110, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 110, clientY: 250, pointerId: 1 })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.textContent).toContain("Rename it")
    const coming = view.getByRole("img", { name: "New comment (draft): Rename it" })
    expect(coming.style.left).toBe("110px")
    expect(coming.style.top).toBe(`${250 - PIN_PX}px`)
    expect(Number.parseFloat(dialog.style.top)).toBeGreaterThanOrEqual(300 + 12)
    expect(Number.parseFloat(dialog.style.left)).toBe(8)
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "Rename it to Parse." } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", id: CHOSEN_ID, target: { shape: "note", at: { x: 110, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }, body: "Rename it to Parse." }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.patches).toEqual([])

    cleanup()
    const refused = world('The board "plan" holds no shape "note".')
    const again = open(refused)
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.pointerDown(again.svg, { clientX: 150, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.change(again.view.getByRole("textbox", { name: "Comment" }), { target: { value: "One more" } })
    fireEvent.click(again.view.getByRole("button", { name: "Add" }))
    expect(again.view.queryByRole("dialog")).toBeNull()
    const failedPin = await waitFor(() => again.view.getByRole("button", { name: /\(draft · not delivered\): Rename it$/ }))
    fireEvent.click(failedPin)
    await waitFor(() => expect(again.view.getByRole("alert").textContent).toContain('holds no shape "note"'))
    fireEvent.click(again.view.getByRole("button", { name: "Retry" }))
    expect(refused.calls.drafts).toHaveLength(2)
    expect(refused.calls.drafts[1]).toEqual(refused.calls.drafts[0]!)
  })

  test("words half typed are never lost: a press on the sheet, or on another shape, while writing puts them down as a draft on what they were about", async () => {
    const it = world()
    const { view, svg } = open(it, drawing([]))
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    fireEvent.pointerDown(svg, { clientX: 110, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 110, clientY: 250, pointerId: 1 })
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "A thought, half" } })
    fireEvent.pointerDown(svg, { clientX: 700, clientY: 600, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 700, clientY: 600, pointerId: 1 })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", id: CHOSEN_ID, target: { shape: "note", at: { x: 110, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }, body: "A thought, half" }])
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 260, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 120, clientY: 260, pointerId: 1 })
    fireEvent.change(view.getByRole("textbox", { name: "Comment" }), { target: { value: "Second thought" } })
    fireEvent.pointerDown(svg, { clientX: 500, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 500, clientY: 100, pointerId: 1 })
    await waitFor(() => expect(it.calls.drafts).toHaveLength(2))
    expect(it.calls.drafts[1]).toMatchObject({ target: { shape: "note", at: { x: 120, y: 260 } }, body: "Second thought" })
    expect(view.getByRole("dialog", { name: "New comment" }).textContent).toContain("page")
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
    expect(shownBoardText(svg)?.startsWith("-30 -20 ")).toBe(true)
    expect(it.calls.patches).toEqual([])
  })

  test("a shape selected, then the Comment tool — from the strip, or a bare N, which never types into the shape: the composer opens on it, the keyboard's way in", () => {
    const it = world()
    const { view } = open(it, drawing([], ["note"]))
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    expect(view.getByRole("dialog", { name: "New comment" }).textContent).toContain("Rename it")
    expect(it.calls.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: [] }] }])
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()

    cleanup()
    const again = open(world(), drawing([], ["note"]))
    fireEvent.keyDown(window, { key: "n" })
    expect(pressed(again.view, "Comment")).toBe("true")
    expect(again.view.getByRole("dialog", { name: "New comment" }).textContent).toContain("Rename it")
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

describe("a comment shows before the machine answers", () => {
  const addAt = (it: { view: ReturnType<typeof render>; svg: HTMLElement }, x: number, words: string) => {
    fireEvent.pointerDown(it.svg, { clientX: x, clientY: 250, button: 0, pointerId: 1 })
    fireEvent.pointerUp(it.svg, { clientX: x, clientY: 250, pointerId: 1 })
    fireEvent.change(it.view.getByRole("textbox", { name: "Comment" }), { target: { value: words } })
    fireEvent.click(it.view.getByRole("button", { name: "Add" }))
  }

  test("an added comment stands at once as a sending pin, a slow one holds no other, and the board's comment takes its place with no duplicate", async () => {
    const it = heldWorld()
    const opened = open(it, drawing([]))
    fireEvent.keyDown(window, { key: "n" })
    addAt(opened, 110, "Slow one")
    expect(opened.view.queryByRole("dialog")).toBeNull()
    expect(opened.view.getByRole("img", { name: "Comment 1 (draft · sending): Rename it" })).toBeDefined()
    addAt(opened, 150, "Quick one")
    expect(it.answers.map((held) => [(held.input as { id: string }).id, (held.input as { body: string }).body])).toEqual([[CHOSEN_ID, "Slow one"], [CHOSEN_ID, "Quick one"]])
    const quickId = (it.answers[1]!.input as { id: string }).id
    await act(async () => { it.answers[1]!.answer.resolve({ comment: quickId }) })
    const quick: BoardComment = { ...draft, id: quickId, body: "Quick one", target: { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } } }
    const session = planner(drawing([quick]))
    opened.view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={bridgedPages(headingAbove(30)).frames} />)
    await waitFor(() => expect(pinsOf(opened.view)).toHaveLength(2))
    expect(pinsOf(opened.view).map((pin) => pin.getAttribute("data-outgoing"))).toEqual([null, "going"])
    expect(opened.view.getAllByRole("button", { name: /^Comment 1 \(draft\)/ })).toHaveLength(1)
  })

  test("a comment added just before the board is left keeps its words: opened again, the board shows it, and its refusal stands with Retry", async () => {
    const it = heldWorld()
    const first = open(it, drawing([]))
    fireEvent.keyDown(window, { key: "n" })
    addAt(first, 110, "Before I go")
    const canvas = <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={first.session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => first.session} pageFrames={bridgedPages(headingAbove(30)).frames} />
    first.view.rerender(<p>Another session</p>)
    await act(async () => { it.answers[0]!.answer.reject(new Error('The machine "brian_theoai_ai@dev-brian" is unreachable.')) })
    first.view.rerender(canvas)
    await waitFor(() => expect(pinsOf(first.view).map((pin) => pin.getAttribute("data-outgoing"))).toEqual(["failed"]))
    fireEvent.click(pinsOf(first.view)[0]!)
    expect(first.view.getByRole("alert").textContent).toContain("Comment not delivered")
    fireEvent.click(first.view.getByRole("button", { name: "Retry" }))
    expect(it.answers.map((held) => [held.verb, (held.input as { body: string }).body])).toEqual([["draft", "Before I go"], ["draft", "Before I go"]])
  })

  test("a delete hides the comment at once and brings it back, with Retry, only when it really failed", async () => {
    const it = heldWorld()
    const opened = open(it)
    fireEvent.click(pinsOf(opened.view)[0]!)
    fireEvent.click(opened.view.getByRole("button", { name: "Delete draft" }))
    expect(opened.view.queryByRole("dialog")).toBeNull()
    expect(pinsOf(opened.view).map((pin) => pin.getAttribute("data-comment-pin"))).toEqual(["bc-2"])
    await act(async () => { it.answers[0]!.answer.reject(new Error('The machine "brian_theoai_ai@dev-brian" is unreachable.')) })
    await waitFor(() => expect(pinsOf(opened.view).map((pin) => pin.getAttribute("data-comment-pin"))).toEqual(["bc-1", "bc-2"]))
    expect(pinsOf(opened.view)[0]!.getAttribute("data-outgoing")).toBe("failed")
    fireEvent.click(pinsOf(opened.view)[0]!)
    expect(opened.view.getByRole("alert").textContent).toContain("Delete not delivered")
    fireEvent.click(opened.view.getByRole("button", { name: "Retry" }))
    expect(it.answers.map((held) => [held.verb, held.input])).toEqual([["delete", { session: "sess-plan", board: "plan", comment: "bc-1" }], ["delete", { session: "sess-plan", board: "plan", comment: "bc-1" }]])
  })
})

describe("sending the batch", () => {
  test("the panel sends every draft to the board's session as one message and prints the word; a refusal prints and nothing else changes", async () => {
    const it = world()
    const { view } = open(it)
    fireEvent.keyDown(window, { key: "n" })
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(panel.textContent).toContain("To Planner")
    fireEvent.click(within(panel).getByRole("button", { name: "Send drafts (1)" }))
    expect(it.calls.sends).toEqual([{ session: "sess-plan", board: "plan", to: "sess-plan", comments: ["bc-1"] }])
    await waitFor(() => expect(within(panel).getByRole("status").textContent).toBe("Sent 1 to Planner"))

    cleanup()
    const refused = world('The session "sess-plan" is archived; comments are sent to a session on the board. Your drafts are kept.')
    const again = open(refused)
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.click(again.view.getByRole("button", { name: "Send drafts (1)" }))
    await waitFor(() => expect(again.view.getByRole("alert").textContent).toContain("Your drafts are kept."))
    expect(again.view.queryByRole("status")).toBeNull()
  })

  test("a station's board chooses among the sessions hosted there and sends to the chosen one", () => {
    const it = world()
    const hosted = (id: string, displayName: string): TendBoardSession => ({ ...planner(drawing([])), id, displayName })
    const stations: TendBoardStation[] = [{
      id: "planner", title: "Planning", updatedRevision: 1, draw: null, view: null, frame: null,
      sessions: [hosted("s1", "Planner"), hosted("s2", "Builder")],
      boards: { plan: drawing([draft]) },
    }]
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "planner" }} stations={stations} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
    fireEvent.keyDown(window, { key: "n" })
    const send = view.getByRole("button", { name: "Send drafts (1)" }) as HTMLButtonElement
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
    const answered = drawing([draft, { ...sent, state: "resolved", resolvedAt: ago(0), resolvedBy: { session: "sess-plan" } }, resolved])
    const session = planner(answered)
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} />)
    await waitFor(() => expect(view.getByRole("dialog", { name: "Comment 2" }).textContent).toContain("resolved by Planner"))
    fireEvent.click(view.getByRole("button", { name: "Reopen" }))
    expect(it.calls.resolves[1]).toEqual({ session: "sess-plan", board: "plan", comment: "bc-2", resolved: false })
    await waitFor(() => expect((view.getByRole("button", { name: "Delete comment" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(view.getByRole("button", { name: "Delete comment" }))
    expect(it.calls.deletes).toEqual([{ session: "sess-plan", board: "plan", comment: "bc-2" }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(it.calls.patches).toEqual([])
  })
})

describe("answering in a thread", () => {
  test("the person replies under a sent comment: Reply sends the reply verb and the field empties at once; a refusal keeps the reply under the thread with Retry", async () => {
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
    expect(within(again.view.getByRole("list", { name: "Replies" })).getAllByRole("listitem").at(-1)!.textContent).toContain("Still there?")
    fireEvent.click(again.view.getByRole("button", { name: "Retry" }))
    expect(refused.calls.replies.map((reply) => reply.body)).toEqual(["Still there?", "Still there?"])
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

  test("Clear resolved in the list asks the board to move its resolved comments to history, once", async () => {
    const it = world()
    const { view } = open(it, drawing(), {})
    fireEvent.keyDown(window, { key: "n" })
    fireEvent.click(view.getByRole("button", { name: "Clear resolved" }))
    await Promise.resolve()
    expect(it.calls.clears).toEqual([{ session: "sess-plan", board: "plan" }])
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
  const pointer = (target: Element, type: string, x: number, y: number, buttons: number) =>
    target.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, clientX: x, clientY: y, isPrimary: true }))

  test("is read like a page: a still press in it selects it, a drag in it selects text and moves nothing, its edge band moves it once selected, the Comment tool names the element under a still press, and the wheel over it pans the board", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const { view, svg } = open(it, drawing([]), { pageFrames: pages.frames })
    const frame = view.container.querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts")
    expect(frame.className).toContain("bg-transparent")
    expect(frame.className.split(" ")).toContain("pointer-events-auto")
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    const page = pages.latest()
    await waitFor(() => expect(page.doc.querySelector("#t")?.textContent).toBe("Title"))
    expect(view.container.querySelector("[data-page-edge]")).toBeNull()
    act(() => page.press({ x: 100, y: 100 }))
    await waitFor(() => expect(it.calls.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["page"] }] }]))
    act(() => page.press({ x: 100, y: 100 }, { to: { x: 140, y: 130 } }))
    const edge = view.container.querySelector('[data-page-edge="page"]')!
    expect(Number(edge.getAttribute("x"))).toBe(390)
    act(() => {
      pointer(edge, "pointerdown", 396, 100, 1)
      pointer(svg, "pointermove", 436, 130, 1)
      pointer(svg, "pointerup", 436, 130, 0)
    })
    expect(it.calls.patches.map((patch) => patch.ops)).toEqual([[{ op: "select", ids: ["page"] }], [{ op: "set", id: "page", fields: { x: 440, y: 30 } }]])
    expect(view.container.querySelector("iframe")).toBe(frame)

    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    await waitFor(() => {
      page.hover({ x: 80, y: 10 })
      expect(page.doc.querySelector("#t")!.hasAttribute("data-tend-hover")).toBe(true)
    })
    act(() => page.press({ x: 80, y: 10 }))
    const dialog = await waitFor(() => view.getByRole("dialog", { name: "New comment" }))
    expect(dialog.textContent).toContain("Title")
    await waitFor(() => expect(page.doc.querySelector("#t")!.hasAttribute("data-tend-picked")).toBe(true))
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "Shorter." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
    expect(it.calls.drafts).toEqual([{ session: "sess-plan", board: "plan", id: CHOSEN_ID, target: { shape: "page", element: { selector: "#t", text: "Title", box: { x: 0, y: 0, w: 0, h: 0 } }, at: { x: 520, y: 40 }, box: { x: 440, y: 30, w: 600, h: 400 } }, body: "Shorter." }])
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(page.doc.querySelector("[data-tend-picked]")).toBeNull())
    act(() => page.press({ x: 80, y: 10 }, { to: { x: 160, y: 10 } }))
    expect(view.queryByRole("dialog")).toBeNull()
    fireEvent.keyDown(window, { key: "Escape" })

    act(() => page.wheel({ at: { x: 100, y: 100 }, dx: 0, dy: 40 }))
    await waitFor(() => expect(shownBoardText(svg).startsWith("0 40 ")).toBe(true))
  })

  test("drawn smaller than it can be read, a page is a plain shape: its frame takes no pointer, a press selects it, a drag moves it, and a comment names the page", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const { view, svg } = open(it, drawing([]), { pageFrames: pages.frames, initialCamera: { x: 0, y: 0, scale: 0.3 } })
    const frame = view.container.querySelector("iframe")!
    expect(frame.className.split(" ")).toContain("pointer-events-none")
    act(() => {
      pointer(svg, "pointerdown", 150, 30, 1)
      pointer(svg, "pointerup", 150, 30, 0)
    })
    expect(it.calls.patches.at(-1)?.ops).toEqual([{ op: "select", ids: ["page"] }])
    expect(view.container.querySelector("[data-page-edge]")).toBeNull()
    act(() => {
      pointer(svg, "pointerdown", 150, 30, 1)
      pointer(svg, "pointermove", 162, 39, 1)
      pointer(svg, "pointerup", 162, 39, 0)
    })
    expect(it.calls.patches.at(-1)?.ops).toMatchObject([{ op: "set", id: "page" }])
    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    expect(frame.className.split(" ")).toContain("pointer-events-none")
    act(() => {
      pointer(svg, "pointerdown", 150, 30, 1)
      pointer(svg, "pointerup", 150, 30, 0)
    })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.textContent).toContain("page")
    expect(dialog.textContent).not.toContain("Title")
  })

  test("while space is held the page takes no pointer, so a drag over it pans; under Comment its edge band comments on the page as a whole", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const { view } = open(it, drawing([]), { pageFrames: pages.frames })
    const frame = view.container.querySelector("iframe")!
    expect(frame.className.split(" ")).toContain("pointer-events-auto")
    fireEvent.keyDown(window, { key: " " })
    expect(frame.className.split(" ")).toContain("pointer-events-none")
    fireEvent.keyUp(window, { key: " " })
    expect(frame.className.split(" ")).toContain("pointer-events-auto")
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    await waitFor(() => expect(pages.latest().doc.querySelector("#t")).not.toBeNull())
    expect(view.container.querySelector('[data-page-edge="page"]')).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    const band = view.container.querySelector('[data-page-edge="page"]')!
    act(() => {
      pointer(band, "pointerdown", 396, 100, 1)
      pointer(band, "pointerup", 396, 100, 0)
    })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "The whole page." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
    expect(targetOf(it.calls.drafts.at(-1))).toEqual({ shape: "page", at: { x: 396, y: 100 }, box: { x: 400, y: 0, w: 600, h: 400 } })
  })

  test("drawing tools draw over a page: its frame takes no pointer under any of them", async () => {
    const it = world()
    const { view } = open(it, drawing([]), { pageFrames: bridgedPages(headingAbove(30)).frames })
    const frame = view.container.querySelector("iframe")!
    for (const key of ["p", "r", "e", "t"]) {
      fireEvent.keyDown(window, { key })
      expect(frame.className.split(" ")).toContain("pointer-events-none")
      fireEvent.keyDown(window, { key: "v" })
      expect(frame.className.split(" ")).toContain("pointer-events-auto")
    }
  })

  test("many pages shown small show as pictures of themselves, never their outline in huge letters; until a picture loads its live page shows", async () => {
    const it = world()
    const report = (index: number) => ({ id: `page-${index}`, kind: "html" as const, x: index * 700, y: 0, w: 600, h: 400, html: `<h1 id='t'>Report ${index}</h1><h2>Runners</h2><p>Body</p>` })
    const board: BoardRecord = { name: "review", revision: 3, shapes: Array.from({ length: 6 }, (_, index) => report(index)) }
    const { view } = open(it, board, { initialCamera: { x: 0, y: 0, scale: 0.2 } })
    expect(view.container.querySelector("[data-page-stand-in]")).toBeNull()
    expect([...view.container.querySelectorAll<HTMLElement>("[style*=font-size]")].filter((held) => parseFloat(held.style.fontSize) >= 600 / 16)).toHaveLength(0)
    const pictures = () => [...view.container.querySelectorAll<HTMLImageElement>("img[data-page-picture]")]
    const document = (id: string) => view.container.querySelector<HTMLElement>(`[data-page-frame="${id}"] [data-page-document]`)!
    expect(pictures()).toHaveLength(0)
    expect(document("page-2").classList.contains("invisible")).toBe(false)
    await waitFor(() => expect(pictures()).toHaveLength(6))
    act(() => { pictures().forEach((picture) => fireEvent.load(picture)) })
    expect(document("page-2").classList.contains("invisible")).toBe(true)
    const picture = view.container.querySelector<HTMLImageElement>('[data-page-frame="page-2"] img[data-page-picture]')!
    expect(decodeURIComponent(picture.src)).toContain("Report 2")
    const shown = view.getByRole("img", { name: "page-2" })
    expect(shown.tagName).toBe("CANVAS")
    expect(shown.classList.contains("invisible")).toBe(false)
    expect([shown.style.width, shown.style.height]).toEqual(["600px", "400px"])
  })

  test("a page's picture is drawn again when its html changes, and its live page shows until the new one loads", async () => {
    const it = world()
    const report = (index: number, words: string) => ({ id: `page-${index}`, kind: "html" as const, x: index * 700, y: 0, w: 600, h: 400, html: `<h1>${words} ${index}</h1>` })
    const board = (words: string, revision: number): BoardRecord => ({ name: "review", revision, shapes: Array.from({ length: 6 }, (_, index) => report(index, words)) })
    const opened = open(it, board("Draft", 3), { initialCamera: { x: 0, y: 0, scale: 0.2 } })
    const picture = () => opened.view.container.querySelector<HTMLImageElement>('[data-page-frame="page-0"] img[data-page-picture]')
    const document = () => opened.view.container.querySelector<HTMLElement>('[data-page-frame="page-0"] [data-page-document]')!
    await waitFor(() => expect(picture()).not.toBeNull())
    act(() => { fireEvent.load(picture()!) })
    expect(decodeURIComponent(picture()!.src)).toContain("Draft 0")
    const next = planner(board("Final", 4))
    opened.view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={next} initialCamera={{ x: 0, y: 0, scale: 0.2 }} resolveSession={() => next} pageFrames={bridgedPages(headingAbove(30)).frames} />)
    expect(document().classList.contains("invisible")).toBe(false)
    await waitFor(() => expect(decodeURIComponent(picture()!.src)).toContain("Final 0"))
    act(() => { fireEvent.load(picture()!) })
    expect(document().classList.contains("invisible")).toBe(true)
  })

  test("many pages shown small keep their pages, so their pins hold to their elements, and the Comment tool on a pictured page comments on the page; zooming in brings them back live", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const report = (index: number) => ({ id: `page-${index}`, kind: "html" as const, x: index * 700, y: 0, w: 600, h: 400, html: `<h1 id='t'>Report ${index}</h1><h2>Runners</h2><h3>job-1</h3><p>Body</p>` })
    const changed: BoardComment = {
      ...sent, id: "bc-page",
      target: { shape: "page-0", element: { selector: "html > body:nth-of-type(1) > h2:nth-of-type(1)", text: "Gone words" }, at: { x: 40, y: 20 }, box: { x: 0, y: 0, w: 600, h: 400 } },
    }
    const board: BoardRecord = { name: "review", revision: 3, shapes: Array.from({ length: 6 }, (_, index) => report(index)), comments: [changed] }
    const { view, svg } = open(it, board, { pageFrames: pages.frames, initialCamera: { x: 0, y: 0, scale: 0.1 } })
    const pictures = () => [...view.container.querySelectorAll<HTMLImageElement>("img[data-page-picture]")]
    const shownDocuments = () => [...view.container.querySelectorAll("[data-page-document]")].filter((held) => !held.classList.contains("invisible"))
    await waitFor(() => expect(pictures()).toHaveLength(6))
    act(() => { pictures().forEach((picture) => fireEvent.load(picture)) })
    expect(view.container.querySelectorAll("iframe")).toHaveLength(6)
    expect(shownDocuments()).toHaveLength(0)
    await waitFor(() => expect(view.getByRole("button", { name: /element changed/ })).toBeDefined())

    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    const press = (type: string, x: number, y: number, buttons: number) =>
      svg.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, clientX: x, clientY: y, isPrimary: true }))
    act(() => {
      press("pointerdown", 72, 1, 1)
      press("pointerup", 72, 1, 0)
    })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "Merge these." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
    expect(targetOf(it.calls.drafts[0])).toEqual({ shape: "page-1", at: { x: 720, y: 10 }, box: { x: 700, y: 0, w: 600, h: 400 } })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())

    fireEvent.click(view.getByRole("button", { name: "Zoom to 100%" }))
    expect(pictures()).toHaveLength(0)
    expect(shownDocuments().length).toBeGreaterThan(0)
    expect(view.container.querySelectorAll("iframe")).toHaveLength(6)
  })

  test("is an HTML layer under the board's camera, never inside an SVG, at its board box; ink drawn before it stays under it and ink drawn after it paints over it", () => {
    const it = world()
    const board: BoardRecord = { name: "review", revision: 3, shapes: [
      { id: "under", kind: "rect", x: 420, y: 20, w: 100, h: 40 },
      { id: "page", kind: "html", x: 400, y: 0, w: 600, h: 400, html: "<h1 id='t'>Title</h1>" },
      { id: "over", kind: "ellipse", x: 440, y: 60, w: 100, h: 40 },
    ] }
    const { view, svg } = open(it, board)
    const frame = view.container.querySelector("iframe")!
    const layer = frame.closest<HTMLElement>("[data-page-frame]")!
    expect(frame.closest("svg, foreignObject")).toBeNull()
    expect(svg.contains(layer)).toBe(true)
    expect([layer.style.left, layer.style.top, layer.style.width, layer.style.height]).toEqual(["400px", "0px", "600px", "400px"])
    const order = (shape: string) => layer.compareDocumentPosition(view.container.querySelector(`[data-shape="${shape}"]`)!)
    expect(order("under") & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    expect(order("over") & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("asked by the daemon for its look, the board captures a page shown whole on its sheet at its place on screen, and answers without a page cut by the sheet's edge", async () => {
    const taken: unknown[] = []
    installPageCapturePort({ capture: async (rect) => { taken.push(rect); return { png: "iVBORw0KGgo=", width: 600, height: 400 } } })
    const asks: ((ask: { ask: string; revision: number; pages: string[] } | null) => void)[] = []
    const answers: unknown[] = []
    const boardCaptures: TendBoardCapturesPort = {
      listen: (_input, signal) => new Promise((resolve) => { asks.push(resolve); signal.addEventListener("abort", () => resolve(null), { once: true }) }),
      answer: async (input) => { answers.push(input) },
    }
    const board: BoardRecord = { name: "review", revision: 3, shapes: [
      { id: "page", kind: "html", x: 400, y: 0, w: 600, h: 400, html: "<h1 id='t'>Title</h1>" },
      { id: "wide", kind: "html", x: 1100, y: 0, w: 600, h: 400, html: "<p>Cut</p>" },
    ] }
    const client = createFakeTendClient({ status: "ready" } as never, { boardCaptures })
    const { view, svg } = open({ client, calls: world().calls }, board)
    const rect = (left: number, top: number, width: number, height: number) => () => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect
    svg.parentElement!.getBoundingClientRect = rect(0, 0, 1200, 800)
    view.container.querySelector<HTMLElement>('[data-page-frame="page"]')!.getBoundingClientRect = rect(400, 0, 600, 400)
    view.container.querySelector<HTMLElement>('[data-page-frame="wide"]')!.getBoundingClientRect = rect(1100, 0, 600, 400)
    await waitFor(() => expect(asks).toHaveLength(1))
    await act(async () => { asks[0]!({ ask: "ask-1", revision: 3, pages: ["page", "wide"] }) })
    await waitFor(() => expect(answers).toHaveLength(1))
    expect(taken).toEqual([{ x: 400, y: 0, width: 600, height: 400 }])
    expect(answers[0]).toEqual({ holder: { session: "sess-plan" }, ask: "ask-1", pages: { page: { png: "iVBORw0KGgo=", width: 600, height: 400, revision: 3 } } })
    installPageCapturePort(undefined)
  })

  test("is as tall as its content, at its authored width: the frame, the selection ring, and a new comment's box all take the height the page measures, and follow it when it changes", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const { view, svg } = open(it, drawing([], ["page"]), { pageFrames: pages.frames })
    const object = () => view.container.querySelector<HTMLElement>('[data-page-frame="page"]')!
    const ring = () => view.container.querySelector('[data-shape="page"] [data-ring]')!
    expect([object().style.width, object().style.height]).toEqual(["600px", "400px"])
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    act(() => pages.latest().report(640))
    await waitFor(() => expect(object().style.height).toBe("640px"))
    expect(object().style.width).toBe("600px")
    expect(Number(ring().getAttribute("height")) - Number(ring().getAttribute("width"))).toBe(640 - 600)
    fireEvent.click(view.getByRole("button", { name: "Comment" }))
    act(() => {
      pointer(svg, "pointerdown", 500, 600, 1)
      pointer(svg, "pointerup", 500, 600, 0)
    })
    const dialog = view.getByRole("dialog", { name: "New comment" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "Below the fold." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
    expect(targetOf(it.calls.drafts[0])).toEqual({ shape: "page", at: { x: 500, y: 600 }, box: { x: 400, y: 0, w: 600, h: 640 } })
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    act(() => pages.latest().report(120))
    await waitFor(() => expect(object().style.height).toBe("120px"))
  })
})

describe("a page's drawn height", () => {
  const heightMeasures = (it: ReturnType<typeof world>) => it.calls.patches.flatMap((patch) => patch.ops.filter((op) => op.op === "measure" && op.part === "height"))

  test("is stored on the board as the page's h, so every placer reads the page as tall as it is drawn; a height already stored or already sent writes nothing more", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    open(it, drawing([]), { pageFrames: pages.frames })
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    act(() => pages.latest().report(640.4))
    await waitFor(() => expect(heightMeasures(it)).toEqual([{ op: "measure", id: "page", part: "height", h: 641 }]))
    expect(it.calls.patches.at(-1)).toMatchObject({ session: "sess-plan", board: "plan", expectedRevision: 3 })
    act(() => pages.latest().report(640.4))
    act(() => pages.latest().report(400))
    act(() => pages.latest().report(0))
    act(() => pages.latest().report(1200))
    await waitFor(() => expect(heightMeasures(it)).toHaveLength(2))
    expect(heightMeasures(it).map((op) => op.op === "measure" && op.part === "height" && op.h)).toEqual([641, 1200])
  })

  test("a height the machine didn't answer in time shows the person nothing, and is sent again on the next pass", async () => {
    const it = world()
    const deadline = machineDeadlineMessage("brian@dev-brian", "board.patch", 5_000)
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => { it.calls.patches.push(input); return input.ops.some((op) => op.op === "measure") ? Promise.reject(new Error(deadline)) : Promise.resolve() },
    })
    const pages = bridgedPages(headingAbove(30))
    const { view } = open({ ...it, client }, drawing([]), { pageFrames: pages.frames })
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    act(() => pages.latest().report(641))
    await waitFor(() => expect(heightMeasures(it)).toHaveLength(1))
    await act(async () => { for (let turn = 0; turn < 12; turn++) await Promise.resolve() })
    expect(view.queryByRole("status")).toBeNull()
    expect(view.queryByRole("alert")).toBeNull()
    act(() => pages.latest().report(641))
    await waitFor(() => expect(heightMeasures(it)).toHaveLength(2))
    expect(heightMeasures(it).map((op) => op.op === "measure" && op.part === "height" && op.h)).toEqual([641, 641])
  })

  test("is stored again when the agent rewrites the page with its first-frame h, though it draws as tall as before; another viewer's height for the same page is not fought over", async () => {
    const it = world()
    const pages = bridgedPages(headingAbove(30))
    const first = drawing([])
    const opened = open(it, first, { pageFrames: pages.frames })
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    act(() => pages.latest().report(641))
    await waitFor(() => expect(heightMeasures(it)).toHaveLength(1))
    const showing = (board: BoardRecord) => {
      const session = planner(board)
      opened.view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={pages.frames} />)
    }
    const withPage = (revision: number, fields: { h: number; html?: string }): BoardRecord =>
      ({ ...first, revision, shapes: first.shapes.map((shape) => (shape.kind === "html" ? { ...shape, ...fields } : shape)) })
    showing(withPage(4, { h: 652 }))
    await act(async () => pages.latest().report(641))
    expect(heightMeasures(it)).toHaveLength(1)
    showing(withPage(5, { h: 400, html: "<h1 id='t'>Title</h1><p>Body, reworded</p>" }))
    await waitFor(() => expect(pages.pages.length).toBeGreaterThan(1))
    act(() => pages.latest().report(641))
    await waitFor(() => expect(heightMeasures(it)).toHaveLength(2))
    expect(it.calls.patches.at(-1)).toMatchObject({ expectedRevision: 5, ops: [{ op: "measure", id: "page", part: "height", h: 641 }] })
  })
})

describe("on a sheet too narrow for the band", () => {
  test("the desk's board beside its chat, the iPad's: the batch rides the bar, and the list opens afloat inside the sheet — never a window-wide sheet over the chat", () => {
    const it = world()
    const { view } = open(it)
    const sheet = view.container.querySelector("[data-sheet] > div") as HTMLElement
    sheet.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 720, height: 1000, right: 720, bottom: 1000, toJSON: () => ({}) }) as DOMRect
    fireEvent.keyDown(window, { key: "n" })
    expect(pressed(view, "Comment")).toBe("true")
    expect(view.queryByRole("complementary", { name: "Board comments" })).toBeNull()
    expect((view.container.querySelector("[data-comment-pins]") as HTMLElement).style.right).toBe("0px")
    const bar = view.container.querySelector("[data-comment-bar]") as HTMLElement
    expect(bar.textContent).toContain("1 comment to send")
    fireEvent.click(view.getByRole("button", { name: "Comment list" }))
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(panel.getAttribute("data-comment-panel")).toBe("float")
    expect(panel.className).toContain("absolute")
    expect(panel.className).not.toContain("fixed")
    expect(panel.style.bottom).toBe(bar.style.bottom)
    expect(document.querySelector("[data-scrim]")).toBeNull()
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
    expect(bar.textContent).toContain("1 comment to send · to Planner")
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
    fireEvent.click(within(sheet).getByRole("button", { name: "Send drafts (1)" }))
    expect(it.calls.sends).toEqual([{ session: "sess-plan", board: "plan", to: "sess-plan", comments: ["bc-1"] }])
  })
})

test("a comment on an anchored drawing names its doc element and quoted words", async () => {
  const it = world()
  const source: BoardRecord = { name: "review", revision: 1, shapes: [
    { id: "page", kind: "html", x: 200, y: 100, w: 300, h: 200, html: '<p id="row">Row 3806</p>' },
    { id: "circle", kind: "ellipse", x: 4, y: 8, w: 100, h: 40, anchor: { page: "page", element: "row" }, placement: { x: 0, y: 0, scale: 1 } },
  ] }
  const pages = bridgedPages({ height: 200, elementAt: doc => doc.querySelector("#row") })
  const { view } = open(it, source, { pageFrames: pages.frames })
  await waitFor(() => expect(pages.latest().doc.querySelector("#row")?.textContent).toBe("Row 3806"))
  fireEvent.keyDown(window, { key: "n" })
  const circle = view.container.querySelector('[data-shape="circle"]')!
  fireEvent.pointerDown(circle, { clientX: 230, clientY: 130, button: 0, pointerId: 1 })
  fireEvent.pointerUp(circle, { clientX: 230, clientY: 130, pointerId: 1 })
  expect(view.getByText("Row 3806")).toBeDefined()
})

test("a comment on an anchored drawing keeps the drawing's id and its element's selector", async () => {
  const it = world()
  const source: BoardRecord = { name: "review", revision: 1, shapes: [
    { id: "page", kind: "html", x: 200, y: 100, w: 300, h: 200, html: '<figure id="flow"></figure>' },
    { id: "parse", kind: "rect", x: 4, y: 8, w: 100, h: 40, anchor: { page: "page", element: "flow" }, placement: { x: 0, y: 0, scale: 1 } },
  ] }
  const pages = bridgedPages({ height: 200, elementAt: doc => doc.querySelector("#flow") })
  const { view } = open(it, source, { pageFrames: pages.frames })
  await waitFor(() => expect(pages.latest().doc.querySelector("#flow")).not.toBeNull())
  fireEvent.keyDown(window, { key: "n" })
  const box = view.container.querySelector('[data-shape="parse"]')!
  fireEvent.pointerDown(box, { clientX: 230, clientY: 130, button: 0, pointerId: 1 })
  fireEvent.pointerUp(box, { clientX: 230, clientY: 130, pointerId: 1 })
  const dialog = view.getByRole("dialog", { name: "New comment" })
  expect(dialog.textContent).toContain("#flow")
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Comment" }), { target: { value: "About this box." } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
  expect(targetOf(it.calls.drafts[0])).toMatchObject({ shape: "parse", element: { selector: "#flow" } })
})
