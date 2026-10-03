/**
 * The Board, from the outside: every kind of shape lands in the SVG
 * as its own element carrying the author's text; a pick dispatches the
 * one op the canvas knows; an arrow at a shape the board lacks draws
 * nothing; a linked shape prints its session's name and state word.
 */

import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS } from "../../test-support/board-canvas"
import { setCoarsePointer, setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, createEvent, fireEvent, render, within } from "../../test-support/render"

import { TOOL_TITLE } from "../../../kit/src/board"
import { mermaidFlowchart } from "../../../kit/src/board-authoring/mermaid-flowchart"
import { BOARD_CARD_DRAG_TYPE, CARD_DROP_BOX, cardKindType } from "../../../kit/src/board-card"
import { standKit } from "../../../kit/test-support/render-on-clock"
import { boardFitCamera } from "../../../boards/src/board-fit"
import { renderedArrowRoute, type BoardRecord, type BoardShape } from "../../../boards/src/board-geometry"
import { BOARD_WASH_OPACITY } from "../../../boards/src/board-palette"
import { DRAWING_SHEETS, scorecardLayout } from "../../../boards/src/drawing-scorecard"
import type { BoardOp, BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession } from "../../../protocol/src/client"
import { TOOL_GLYPH, TOOL_LETTER } from "../sheet/sheet-keys"
import { routeArrow, routeBoard } from "../../../boards/src/board-route"
import { applyOpsLocally } from "./apply-ops"
import { arrowEnds, BoardCanvas, boundsOf, fitCamera, islandPlaceOf, sessionStateWord, wheelCamera } from "./BoardCanvas"
import { TOOL_KEYS, type Tool } from "./pen"
import { readFileSync } from "node:fs"
import { join } from "node:path"

afterEach(cleanup)

const tipTexts = () => [...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)

const conversation = (boards?: Record<string, BoardRecord>, status = "idle") =>
  ({
    program: "pi",
    status,
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    ...(boards === undefined ? {} : { boards }),
  }) as unknown as NonNullable<TendBoardSession["conversation"]>

const session = (boards?: Record<string, BoardRecord>): TendBoardSession => ({
  id: "sess-plan",
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: conversation(boards),
})
const worker: TendBoardSession = {
  ...session(),
  id: "sess-w1",
  displayName: "rank worker",
  conversation: conversation(undefined, "running"),
}

const board: BoardRecord = {
  name: "rollout",
  revision: 2,
  shapes: [
    { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
    { id: "deliver", kind: "ellipse", x: 200, y: 0, w: 80, h: 40, text: "deliver" },
    { id: "note", kind: "text", x: 0, y: 100, text: "model: sol" },
    { id: "a1", kind: "arrow", from: "intake", to: "deliver", text: "then" },
    { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 } },
    { id: "dangling", kind: "arrow", from: "deliver", to: "gone" },
    { id: "scribble", kind: "path", points: [{ x: 0, y: 300 }, { x: 10, y: 310 }] },
    { id: "w", kind: "rect", x: 0, y: 400, w: 100, h: 40, text: "worker", link: { session: "sess-w1" } },
    { id: "lost", kind: "rect", x: 0, y: 500, w: 100, h: 40, link: { session: "sess-gone" } },
  ],
  selection: ["deliver"],
}

/** A still press: down and up at one spot. */
const press = (target: Element, at: { x: number; y: number }, shift = false) => {
  fireEvent.pointerDown(target, { clientX: at.x, clientY: at.y, button: 0, pointerId: 1, shiftKey: shift })
  fireEvent.pointerUp(target, { clientX: at.x, clientY: at.y, pointerId: 1, shiftKey: shift })
}

const world = (answer: (input: BoardPatchInput) => Promise<void> = () => Promise.resolve()) => {
  const patches: BoardPatchInput[] = []
  const client = createFakeTendClient({ status: "ready" } as never, {
    patchBoard: (input) => {
      patches.push(input)
      return answer(input)
    },
  })
  const resolveSession = (id: string) => (id === "sess-w1" ? worker : undefined)
  return { client, patches, resolveSession }
}

const settleBoardRequests = async () => {
  await act(async () => { for (let turn = 0; turn < 12; turn++) await Promise.resolve() })
}

describe("the Board", () => {
  test.each([["desktop", 1440], ["iPad", 820]] as const)("%s edits Mermaid-imported native nodes independently", async (_device, width) => {
    setScreenWidth(width, width === 820 ? 1180 : 900)
    setCoarsePointer(width === 820)
    try {
      const plan = mermaidFlowchart("flowchart LR\n A[Read] --> B[Write]", {
        destination: { session: "sess-plan", board: "plan" }, board: { revision: 0, shapes: [] }, namespace: "native", origin: { x: 40, y: 40 },
      })
      const shapes = plan.patch.ops.flatMap((op) => op.op === "add" ? [op.shape] : [])
      const node = shapes.find((shape) => shape.id === "native:0:node:A")!
      if (node.kind !== "rect") throw new Error("expected native rectangle")
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { name: "plan", revision: 1, shapes } })} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      const rect = view.container.querySelector('[data-shape="native:0:node:A"] rect')!
      const svg = view.getByRole("img", { name: "plan" })
      const x = node.x + node.w / 2
      const y = node.y + node.h / 2
      fireEvent.pointerDown(rect, { clientX: x, clientY: y, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: x + 30, clientY: y + 20, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: x + 30, clientY: y + 20, pointerId: 1 })
      expect(it.patches.at(-1)?.ops).toEqual([{ op: "set", id: node.id, fields: { x: node.x + 30, y: node.y + 22 } }])
      expect(view.container.querySelector('[data-shape="native:0:edge:0"]')).not.toBeNull()
      const arrow = shapes.find((shape) => shape.id === "native:0:edge:0")!
      if (arrow.kind !== "arrow") throw new Error("expected bound native arrow")
      const beforeEnd = arrowEnds(arrow, new Map(shapes.map((shape) => [shape.id, shape])))!
      const moved = applyOpsLocally({ revision: 1, shapes }, it.patches.at(-1)!.ops)!
      const afterEnd = arrowEnds(arrow, new Map(moved.shapes.map((shape) => [shape.id, shape])))!
      expect(afterEnd.from).not.toEqual(beforeEnd.from)
      fireEvent.dblClick(view.container.querySelector('[data-shape="native:0:node:A"] rect')!)
      const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
      fireEvent.input(editor, { target: { value: "Read carefully" } })
      fireEvent.keyDown(editor, { key: "Enter" })
      await settleBoardRequests()
      expect(it.patches.at(-1)?.ops).toEqual([{ op: "set", id: node.id, fields: { text: "Read carefully" } }])
      expect(shapes.find((shape) => shape.id === "native:0:edge:0")).toMatchObject({ from: "native:0:node:A", to: "native:0:node:B" })
    } finally {
      setScreenWidth(1440)
      setCoarsePointer(false)
    }
  })

  test.each([
    ["plain", {}, false],
    ["Meta", { metaKey: true }, true],
    ["Control", { ctrlKey: true }, true],
  ] as const)("near-aligned drag with %s shows guides and commits the snap unless bypassed", (_label, modifiers, bypass) => {
    const it = world()
    const drawing: BoardRecord = {
      revision: 1,
      shapes: [
        { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
        { id: "rank", kind: "rect", x: 200, y: 100, w: 100, h: 40 },
      ],
      selection: [],
    }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawing })} />)
    const svg = view.container.querySelector("svg[data-board]")!
    const camera = fitCamera(drawing.shapes, { width: 800, height: 600 })
    const from = { x: 50 * camera.scale + camera.x, y: 20 * camera.scale + camera.y }
    const to = { x: from.x, y: from.y + 100 * camera.scale - 3 }
    fireEvent.pointerDown(svg, { clientX: from.x, clientY: from.y, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: to.x, clientY: to.y, pointerId: 1, ...modifiers })
    const intake = view.container.querySelector('[data-shape="intake"] rect')!
    expect(Number(intake.getAttribute("y"))).toBeCloseTo(bypass ? 100 - 3 / camera.scale : 100)
    const guides = view.container.querySelectorAll("[data-snap-guide]")
    expect([...guides].map((guide) => guide.getAttribute("data-snap-guide"))).toEqual(bypass ? [] : ["y"])
    fireEvent.pointerUp(svg, { clientX: to.x, clientY: to.y, pointerId: 1, ...modifiers })
    expect(it.patches[0]?.ops).toMatchObject([{ op: "set", id: "intake", fields: { y: bypass ? 100 - 3 / camera.scale : 100 } }])
    expect(view.container.querySelector("[data-snap-guide]")).toBeNull()
  })

  test.each([
    ["move", "Meta"], ["resize", "Meta"], ["create", "Meta"],
    ["move", "Control"], ["resize", "Control"], ["create", "Control"],
  ] as const)("a stationary %s modifier transition with %s redraws the shape and guide before drop", (kind, modifier) => {
    const it = world()
    const drawing: BoardRecord = {
      revision: 1,
      shapes: [
        { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
        { id: "rank", kind: "rect", x: 200, y: 100, w: 100, h: 40 },
      ],
      selection: kind === "resize" ? ["intake"] : [],
    }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawing })} />)
    const svg = view.container.querySelector("svg[data-board]")!
    const camera = fitCamera(drawing.shapes, { width: 800, height: 600 })
    const screen = (x: number, y: number) => ({ x: x * camera.scale + camera.x, y: y * camera.scale + camera.y })
    const from = kind === "move" ? screen(50, 20) : kind === "resize" ? screen(100, 40) : screen(120, 50)
    const to = kind === "move"
      ? screen(50, 120 - 3 / camera.scale)
      : kind === "resize"
        ? screen(200 - 3 / camera.scale, 80)
        : screen(200 - 3 / camera.scale, 100 - 3 / camera.scale)
    if (kind === "create") fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    const downTarget = kind === "resize" ? view.container.querySelector('[data-handle="se"]')! : svg
    fireEvent.pointerDown(downTarget, { clientX: from.x, clientY: from.y, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: to.x, clientY: to.y, pointerId: 1 })
    const shape = () => view.container.querySelector(kind === "create" ? '[data-preview="rect"] rect' : '[data-shape="intake"] rect')!
    const attribute = kind === "move" ? "y" : "width"
    const aligned = kind === "move" ? 100 : kind === "resize" ? 200 : 80
    const raw = aligned - 3 / camera.scale
    expect(Number(shape().getAttribute(attribute))).toBeCloseTo(aligned)
    expect(view.container.querySelectorAll("[data-snap-guide]").length).toBeGreaterThan(0)

    const heldModifier = modifier === "Meta" ? { metaKey: true } : { ctrlKey: true }
    fireEvent.keyDown(window, { key: modifier, ...heldModifier })
    expect(Number(shape().getAttribute(attribute))).toBeCloseTo(raw)
    expect(view.container.querySelectorAll("[data-snap-guide]")).toHaveLength(0)
    fireEvent.keyUp(window, { key: modifier, metaKey: false, ctrlKey: false })
    expect(Number(shape().getAttribute(attribute))).toBeCloseTo(aligned)
    expect(view.container.querySelectorAll("[data-snap-guide]").length).toBeGreaterThan(0)

    fireEvent.keyDown(window, { key: modifier, ...heldModifier })
    fireEvent.pointerUp(svg, { clientX: to.x, clientY: to.y, pointerId: 1, ...heldModifier })
    const op = it.patches[0]?.ops[0]
    const committed = op?.op === "set" ? op.fields : op?.op === "add" ? op.shape : undefined
    expect((committed as Record<string, unknown> | undefined)?.[kind === "move" ? "y" : "w"] as number | undefined).toBeCloseTo(raw)
    expect(view.container.querySelectorAll("[data-snap-guide]")).toHaveLength(0)
    view.unmount()
  })

  test("a linked card shows what runs in it — the program's mark, model and effort — at its state row's end, and a card too narrow for it keeps the word", () => {
    const it = world()
    const claude = { ...worker, conversation: { ...worker.conversation!, program: "claude-code", programLabel: "Claude Code", model: "anthropic/claude-opus-5", thinkingLevel: "high" } }
    const shapes: BoardShape[] = [
      { id: "roomy", kind: "rect", x: 0, y: 0, w: 260, h: 150, text: "Build", link: { session: worker.id } },
      { id: "tight", kind: "rect", x: 300, y: 0, w: 72, h: 96, text: "Build", link: { session: worker.id } },
    ]
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes, selection: [] } })} resolveSession={() => claude} />)
    const face = view.container.querySelector('[data-glance="roomy"] [data-card="state"] [data-card="program"] [data-program-face]')!
    expect(face.getAttribute("data-program-face")).toBe("claude-code")
    expect(face.getAttribute("title")).toBe("Claude Code")
    expect(face.textContent).toBe("claude-opus-5high")
    expect(view.container.querySelector('[data-glance="tight"] [data-card="program"]')).toBeNull()
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes: [{ id: "roomy", kind: "rect", x: 0, y: 0, w: 190, h: 150, text: "Build", link: { session: worker.id } }], selection: [] } })} resolveSession={() => claude} />)
    expect(view.container.querySelector('[data-glance="roomy"] [data-program-face]')?.textContent).toBe("claude-opus-5")
    view.unmount()
  })

  test("linked subtitle occupies its own line when space permits and remains accessible on a small card", () => {
    const it = world()
    const linked = { ...worker, subtitle: "Authored secondary description", conversation: { ...worker.conversation!, statusLine: "Independent agent status" } }
    const shapes: BoardShape[] = [
      { id: "normal", kind: "rect", x: 0, y: 0, w: 260, h: 150, text: "Authored title", link: { session: worker.id } },
      { id: "small", kind: "rect", x: 300, y: 0, w: 100, h: 40, text: "Small", link: { session: worker.id } },
    ]
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes, selection: [] } })} resolveSession={() => linked} />)
    const normal = view.container.querySelector('[data-glance="normal"]')!
    expect(normal.querySelector('[data-card="subtitle"]')?.textContent).toBe(linked.subtitle)
    expect(normal.querySelector('[data-card="hand"]')?.textContent).toBe("Independent agent status")
    const small = view.container.querySelector('[data-glance="small"]')!
    expect(small.querySelector('[data-card="subtitle"]')).toBeNull()
    expect(small.getAttribute("aria-label")).toContain(linked.subtitle)
    expect(small.querySelector("title")?.textContent).toContain(linked.subtitle)
    expect(it.patches).toEqual([])
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes, selection: [] } })} resolveSession={() => undefined} />)
    expect(view.container.querySelector('[data-glance="small"] title')?.textContent).toContain(linked.subtitle)
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes, selection: [] } })} resolveSession={() => ({ ...linked, subtitle: undefined })} />)
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, shapes, selection: [] } })} resolveSession={() => undefined} />)
    expect(view.container.querySelector('[data-glance="small"] title')?.textContent).not.toContain(linked.subtitle)
  })
  test("draft text grows on its shape without a patch or duplicate old label, and Escape restores it", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["intake"] } })} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
    const before = Number.parseFloat(editor.style.height)
    fireEvent.input(editor, { target: { value: "one\ntwo\nthree\nfour" } })
    expect(Number.parseFloat(editor.style.height)).toBeGreaterThan(before)
    expect(view.container.querySelector('[data-shape="intake"] [data-label]')).toBeNull()
    const draftRect = view.container.querySelector('[data-shape="intake"] rect')!
    expect(Number(draftRect.getAttribute("height"))).toBeGreaterThan(40)
    expect(it.patches).toHaveLength(0)
    fireEvent.keyDown(editor, { key: "Escape" })
    expect(view.container.querySelector('[data-shape="intake"] [data-label]')?.textContent).toBe("intake")
    expect(it.patches).toHaveLength(0)
  })
  test("draft box geometry is the committed geometry and whitespace survives saving", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["intake"] } })} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" })
    const text = "  one  two\n\nthree\tfour\nfive"
    fireEvent.input(editor, { target: { value: text } })
    const geometry = () => {
      const rect = view.container.querySelector('[data-shape="intake"] rect')!
      return ["x", "y", "width", "height"].map((name) => rect.getAttribute(name))
    }
    const draft = geometry()
    fireEvent.keyDown(editor, { key: "Enter" })
    expect(geometry()).toEqual(draft)
    const rows = Array.from(view.container.querySelectorAll('[data-shape="intake"] tspan'))
    expect(Number(rows[2]!.getAttribute("y")) - Number(rows[0]!.getAttribute("y"))).toBe(28)
    expect(it.patches).toHaveLength(1)
    const committed = applyOpsLocally(board, it.patches[0]!.ops)!
    expect(committed.shapes.find((shape) => shape.id === "intake")).toMatchObject({ text })
    expect(view.container.querySelector('[data-shape="intake"] [data-label]')?.getAttribute("xml:space")).toBe("preserve")
  })

  test("linked title grows and keeps every authored line on save", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["w"] } })} resolveSession={it.resolveSession} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
    const text = "  first  title\nsecond\nthird\nfourth"
    fireEvent.input(editor, { target: { value: text } })
    expect(view.container.querySelector('[data-shape="w"] [data-card="title"]')).toBeNull()
    expect(editor.style.fontSize).toBeTruthy()
    fireEvent.keyDown(editor, { key: "Enter" })
    const lines = Array.from(view.container.querySelectorAll('[data-shape="w"] [data-card="title"]'), (line) => line.textContent)
    expect(lines.join("")).toBe(text.replaceAll("\n", ""))
    expect(view.container.querySelector('[data-shape="w"] [data-card="state"]')).not.toBeNull()
  })

  test("with a box selected, every tool key — the letters and the digits — switches the tool and C opens the colours; no key opens the editor over its text (BD-03)", () => {
    /* Each key sheetCommandOf maps, with one labelled box selected: every
       tool's keys (its letter and, for the drawing tools, Excalidraw's
       digit — pen.ts's TOOL_KEYS, the strip's letters among them); a key
       that maps to nothing ("x", "0") is nothing. */
    expect((Object.keys(TOOL_LETTER) as Tool[]).map((tool) => TOOL_KEYS[tool][0]?.toUpperCase())).toEqual(Object.values(TOOL_LETTER))
    const cases: readonly { key: string; pressed?: string; colours?: true }[] = [
      ...(Object.keys(TOOL_KEYS) as Tool[]).flatMap((tool) => TOOL_KEYS[tool].map((key) => ({ key, pressed: TOOL_TITLE[TOOL_GLYPH[tool]] }))),
      { key: "c", colours: true },
      { key: "x" },
      { key: "0" },
    ]
    expect(cases.filter(({ key }) => /^[1-9]$/.test(key))).toHaveLength(9)
    for (const { key, pressed, colours } of cases) {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["intake"] } })} />)
      const label = () => view.container.querySelector('[data-shape="intake"] [data-label]')?.textContent
      const toolOn = () => view.container.querySelector("[data-sheet]")?.getAttribute("data-tool")
      const before = toolOn()
      expect(label()).toBe("intake")
      fireEvent.keyDown(document.body, { key })
      expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
      if (pressed !== undefined) expect(view.getByRole("button", { name: pressed }).getAttribute("aria-pressed")).toBe("true")
      else expect(toolOn()).toBe(before)
      if (colours === true) expect(view.getByRole("group", { name: "Colours" })).toBeTruthy()
      expect(label()).toBe("intake")
      expect(it.patches.flatMap((patch) => patch.ops).filter((op) => op.op === "set")).toEqual([])
      view.unmount()
    }
  })

  test("Enter on one selected box opens the editor holding its text; composition does not save", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["note"] } })} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
    expect(editor.value).toBe("model: sol")
    fireEvent.input(editor, { target: { value: "review\nthen publish" } })
    fireEvent.keyDown(editor, { key: "Enter", isComposing: true })
    expect(it.patches).toHaveLength(0)
    fireEvent.keyDown(editor, { key: "Enter", shiftKey: true })
    expect(it.patches).toHaveLength(0)
    fireEvent.keyDown(editor, { key: "Escape" })
    fireEvent.blur(editor)
    expect(it.patches).toHaveLength(0)
  })

  test("arrow Enter edits its label and click-away commits once", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["a1"] } })} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
    expect(editor.value).toBe("then")
    fireEvent.input(editor, { target: { value: "review\nthen\npublish" } })
    expect(it.patches).toHaveLength(0)
    fireEvent.blur(editor)
    expect(it.patches).toHaveLength(1)
    expect(it.patches[0]?.ops).toEqual([{ op: "set", id: "a1", fields: { text: "review\nthen\npublish" } }])
  })

  test("selected labels preserve fit shortcuts and ignore composition entry", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["note"] } })} />)
    fireEvent.keyDown(document.body, { key: "!", code: "Digit1", shiftKey: true })
    expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
    fireEvent.keyDown(document.body, { key: "r", isComposing: true })
    expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
    fireEvent.keyDown(document.body, { key: "r", metaKey: true })
    expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
  })

  test("composition Escape stays in the editor and Enter saves once after composition", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["note"] } })} />)
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = view.getByRole("textbox", { name: "Shape text" })
    fireEvent.input(editor, { target: { value: "new label" } })
    fireEvent.keyDown(editor, { key: "Escape", isComposing: true })
    expect(view.queryByRole("textbox", { name: "Shape text" })).toBeTruthy()
    expect(it.patches).toHaveLength(0)
    fireEvent.keyDown(editor, { key: "Enter" })
    fireEvent.blur(editor)
    expect(it.patches).toHaveLength(1)
  })

  test("Enter does not edit paths or multiple selected shapes", () => {
    for (const selection of [["scribble"], ["intake", "note"]]) {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection } })} />)
      fireEvent.keyDown(document.body, { key: "Enter" })
      expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
      expect(it.patches).toHaveLength(0)
      view.unmount()
    }
  })

  test("a square rect draws square corners; a plain rect keeps its round ones", () => {
    const it = world()
    const cells: BoardRecord = {
      ...board,
      shapes: [
        { id: "cell", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "open", corners: "square" },
        { id: "box", kind: "rect", x: 100, y: 0, w: 100, h: 40, text: "fixed" },
      ],
      selection: [],
    }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: cells })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    expect(svg.querySelector(`[data-shape="cell"] rect`)?.getAttribute("rx")).toBe("0")
    expect(svg.querySelector(`[data-shape="box"] rect`)?.getAttribute("rx")).toBe("6")
    view.unmount()
  })

  test("a washed rect lays its colour's wash over the surface and writes in its colour, its outline in ink; a plain rect has no wash", () => {
    const it = world()
    const cells: BoardRecord = {
      ...board,
      shapes: [
        { id: "cell", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "open", color: "amber", fill: "wash", corners: "square" },
        { id: "box", kind: "rect", x: 100, y: 0, w: 100, h: 40, text: "fixed", color: "green" },
      ],
      selection: [],
    }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: cells })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    const washed = svg.querySelector(`[data-shape="cell"]`)!
    expect(washed.getAttribute("class")).toContain("stroke-board-ink")
    expect(washed.querySelector("[data-wash]")?.getAttribute("class")).toContain(`fill-board-amber/${BOARD_WASH_OPACITY * 100}`)
    expect(washed.querySelector("text")?.getAttribute("class")).toContain("fill-board-amber")
    const plain = svg.querySelector(`[data-shape="box"]`)!
    expect(plain.getAttribute("class")).toContain("stroke-board-green")
    expect(plain.querySelector("[data-wash]")).toBeNull()
    view.unmount()
  })

  test("draws every kind as geometry with the author's text, and the selection as a highlight", () => {
    const it = world()
    const illustrated: BoardRecord = {
      ...board,
      shapes: [
        ...board.shapes,
        { id: "curve", kind: "arrow", from: { x: 0, y: 350 }, to: { x: 200, y: 350 }, points: [{ x: 90, y: 290 }] },
      ],
    }
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: illustrated })} resolveSession={it.resolveSession} />,
    )
    const svg = view.getByRole("img", { name: "rollout" })
    const shape = (id: string) => svg.querySelector(`[data-shape="${id}"]`)
    expect(shape("intake")?.querySelector("rect")?.getAttribute("width")).toBe("100")
    expect(shape("intake")?.textContent).toBe("intake")
    expect(shape("deliver")?.querySelector("ellipse")?.getAttribute("rx")).toBe("40")
    expect(shape("deliver")?.getAttribute("data-selected")).toBe("true")
    expect(shape("intake")?.getAttribute("data-selected")).toBeNull()
    expect(shape("note")?.textContent).toBe("model: sol")
    expect(shape("scribble")?.querySelector("polyline")?.getAttribute("points")).toBe("0,300 10,310")
    /* An arrow between shapes stops at their edges, not their centers. */
    const line = shape("a1")?.querySelector("line")
    expect(line?.getAttribute("x1")).toBe("100")
    expect(line?.getAttribute("x2")).toBe("200")
    expect(shape("a1")?.textContent).toBe("then")
    const free = shape("free")?.querySelector("line")
    expect([free?.getAttribute("x1"), free?.getAttribute("x2")]).toEqual(["0", "50"])
    const curve = shape("curve")?.querySelector("polyline")
    const route = curve?.getAttribute("points")?.split(" ")
    expect(route?.[0]).toBe("0,350")
    expect(route?.at(-1)).toBe("200,350")
    expect(route?.length).toBeGreaterThan(3)
    expect(shape("curve")?.querySelector("[data-arrowhead]")?.getAttribute("points")?.split(" ")).toHaveLength(3)
    expect(view.container.querySelector("marker")).toBeNull()
    /* Nothing explains itself: no copy on the sheet but the author's. */
    expect(svg.textContent).not.toMatch(/click|drag|select|empty/i)
  })

  test("wraps a box's prose at word boundaries instead of painting one overflowing line", () => {
    const it = world()
    const prose = "why this changed and what happens next"
    const proseBoard: BoardRecord = {
      revision: 1,
      shapes: [{ id: "why", kind: "rect", x: 0, y: 0, w: 100, h: 80, text: prose }],
    }
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: proseBoard })} />,
    )

    const lines = Array.from(
      view.container.querySelectorAll('[data-shape="why"] [data-label] tspan'),
      (line) => line.textContent ?? "",
    )
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join("")).toBe(prose)
  })

  test("an arrow at a shape the board no longer holds draws nothing", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    expect(view.container.querySelector('[data-shape="dangling"]')).toBeNull()
    const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
    expect(arrowEnds(board.shapes[5] as never, byId)).toBeUndefined()
    /* An arrow naming itself resolves to nothing too. */
    expect(
      arrowEnds({ id: "self", kind: "arrow", from: "self", to: { x: 0, y: 0 } }, byId),
    ).toBeUndefined()
    expect(
      arrowEnds(
        {
          id: "around",
          kind: "arrow",
          from: "intake",
          to: "deliver",
          points: [{ x: 50, y: -100 }, { x: 240, y: -100 }],
        },
        byId,
      ),
    ).toEqual({ from: { x: 50, y: 0 }, to: { x: 240, y: 0 } })
  })

  /* Review (#115): renaming the evidence card to `file` replaced a
     `kind: shape.kind` with a shared literal, so an ellipse and a diamond
     were clipped as rectangles — a diagonal line stopped at the bounding
     box's corner, visibly off the painted rim. Each drawn kind keeps its
     own edge; only the file card borrows the rectangle's. */
  test("a line stops at the shape it names — the ellipse's rim, the diamond's facet, the rect's and the card's side", () => {
    const at = (kind: "rect" | "ellipse" | "diamond" | "file") =>
      new Map<string, BoardShape>([
        [
          "shape",
          kind === "file"
            ? { id: "shape", kind, x: 0, y: 0, w: 100, h: 100, source: { machine: "dev", root: "monorepo", path: "a.ts" } }
            : { id: "shape", kind, x: 0, y: 0, w: 100, h: 100 },
        ],
      ])
    const toward = (kind: "rect" | "ellipse" | "diamond" | "file") =>
      arrowEnds({ id: "line", kind: "arrow", from: "shape", to: { x: 200, y: 200 } }, at(kind))!.from
    /* Half the diagonal of the box, for a rect and for the card. */
    expect(toward("rect")).toEqual({ x: 100, y: 100 })
    expect(toward("file")).toEqual({ x: 100, y: 100 })
    /* 50/√2 from the centre: the rim, not the corner. */
    const rim = toward("ellipse")
    expect(rim.x).toBeCloseTo(85.355339, 4)
    expect(rim.y).toBeCloseTo(85.355339, 4)
    /* The facet: |dx|/rx + |dy|/ry = 1. */
    expect(toward("diamond")).toEqual({ x: 75, y: 75 })
  })

  test("a linked box is a card — the title, the dot and word; the name and the hand line when the box has room — and a press on it opens the session", () => {
    const opened: string[] = []
    const it = world()
    const busy: TendBoardSession = {
      ...worker,
      conversation: { ...conversation(undefined, "running"), statusLine: "ranking 212 items by project, two duplicates folded" },
    }
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board })}
        resolveSession={(id) => (id === "sess-w1" ? busy : undefined)}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
      />,
    )
    const glance = view.container.querySelector('[data-glance="w"]')!
    expect(glance.getAttribute("role")).toBe("link")
    expect(glance.getAttribute("aria-label")).toBe("Open rank worker")
    expect(glance.getAttribute("data-tone")).toBe("running")
    /* A 100×40 box has room for the title alone (title · name · state ·
       hand as the box has room, page 4). */
    expect(glance.querySelector('[data-card="title"]')?.textContent).toBe("worker")
    expect(glance.querySelector('[data-card="name"]')).toBeNull()
    expect(glance.querySelector('[data-card="hand"]')).toBeNull()
    expect(view.container.textContent).not.toMatch(/mail|\d+ (new|unread)/i)
    /* A 200×100 box carries the whole card: the hand line cut to the box. */
    const roomy: BoardRecord = { ...board, shapes: board.shapes.map((shape) => (shape.id === "w" && shape.kind === "rect" ? { ...shape, w: 200, h: 100 } : shape)) }
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: roomy })}
        resolveSession={(id) => (id === "sess-w1" ? busy : undefined)}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
      />,
    )
    const card = view.container.querySelector('[data-glance="w"]')!
    expect(card.querySelector('[data-card="name"]')?.textContent).toBe("rank worker")
    expect(card.querySelector('[data-card="state"] text')?.textContent).toBe("working")
    /* A live card is a door: the open glyph at the state row's end. */
    expect(card.querySelector("[data-card-open]")).not.toBeNull()
    /* Left-aligned inside the box's padding (page 4), never centred. */
    expect(card.querySelector('[data-card="title"]')?.getAttribute("x")).toBe("10")
    const hand = card.querySelector('[data-card="hand"]')?.textContent ?? ""
    expect(hand.startsWith("ranking 212")).toBe(true)
    expect(hand.endsWith("…")).toBe(true)
    expect(card.querySelector('[data-card="hand"]')?.getAttribute("class")).toContain("font-sans")
    /* A press on the glance is the glance's — not a pick of the shape:
       click = beside, ⌘-click = a tab (page 4 A). */
    press(glance, { x: 0, y: 0 })
    fireEvent.click(glance)
    fireEvent.click(glance, { metaKey: true })
    expect(opened).toEqual(["sess-w1 beside", "sess-w1 tab"])
    expect(it.patches).toEqual([])
    expect(sessionStateWord({ ...worker, conversation: conversation(undefined, "waiting") })).toBe("needs you")
    expect(sessionStateWord({ ...worker, conversation: conversation(undefined, "idle") })).toBe("settled")
    expect(sessionStateWord({ ...worker, conversation: conversation(undefined, "stopping") })).toBe("stopping")
    expect(sessionStateWord({ ...worker, alive: false })).toBe("resting")
    expect(sessionStateWord({ ...worker, conversation: undefined })).toBe("working")
  })

  test("a card whose session sits in a station another session owns prints `word · <that station's title>` on its state line; its home station's title never (session-owned stations)", () => {
    const it = world()
    const busy: TendBoardSession = { ...worker, conversation: conversation(undefined, "running") }
    const roomy: BoardRecord = { ...board, shapes: board.shapes.map((shape) => (shape.id === "w" && shape.kind === "rect" ? { ...shape, w: 200, h: 100 } : shape)) }
    const owned = [
      { id: "workers", title: "Workers", sessions: [{ ...worker, id: "w-extract" }] },
      { id: "review", title: "Review", ownerSessionId: "w-extract", sessions: [busy] },
    ] as unknown as readonly TendBoardStation[]
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: roomy })} resolveSession={(id) => (id === "sess-w1" ? busy : undefined)} stations={owned} />,
    )
    const state = () => view.container.querySelector('[data-glance="w"] [data-card="state"] text')?.textContent
    expect(state()).toBe("working · Review")
    /* The same session in a station nobody owns: the word alone. */
    const plain = [{ id: "workers", title: "Workers", sessions: [{ ...worker, id: "w-extract" }, busy] }] as unknown as readonly TendBoardStation[]
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: roomy })} resolveSession={(id) => (id === "sess-w1" ? busy : undefined)} stations={plain} />)
    expect(state()).toBe("working")
  })

  test("the state row lays out by priority: the word, then what runs in it, then where it sits — a card too narrow for both keeps the program and gives up the place", () => {
    const it = world()
    const codex: TendBoardSession = { ...worker, conversation: { ...conversation(undefined, "running"), program: "codex", model: "openai/gpt-6-sol" } }
    const sized = (w: number): BoardRecord => ({ ...board, shapes: board.shapes.map((shape) => (shape.id === "w" && shape.kind === "rect" ? { ...shape, w, h: 100 } : shape)) })
    const owned = [
      { id: "workers", title: "Workers", sessions: [{ ...worker, id: "w-extract" }] },
      { id: "review", title: "Review", ownerSessionId: "w-extract", sessions: [codex] },
    ] as unknown as readonly TendBoardStation[]
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: sized(200) })} resolveSession={(id) => (id === "sess-w1" ? codex : undefined)} stations={owned} />)
    const state = () => view.container.querySelector('[data-glance="w"] [data-card="state"] text')?.textContent
    const face = () => view.container.querySelector('[data-glance="w"] [data-card="state"] [data-program-face]')?.textContent
    expect([state(), face()]).toEqual(["working", "gpt-6-sol"])
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: sized(320) })} resolveSession={(id) => (id === "sess-w1" ? codex : undefined)} stations={owned} />)
    expect([state(), face()]).toEqual(["working · Review", "gpt-6-sol"])
  })

  test("a link whose session left the snapshot prints the last name seen, greyed, and `gone`; never seen, its word alone — never the id — and the link stands (TDA-14)", () => {
    const it = world()
    const reviewer: TendBoardSession = { ...worker, id: "sess-gone", displayName: "old reviewer" }
    const with_ = (sessions: readonly TendBoardSession[]) =>
      [{ id: "workers", title: "Workers", sessions }] as unknown as readonly TendBoardStation[]
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board })}
        resolveSession={(id) => (id === "sess-gone" ? reviewer : it.resolveSession(id))}
        stations={with_([worker, reviewer])}
      />,
    )
    const lost = () => view.container.querySelector('[data-glance="lost"]')!
    expect(lost().getAttribute("data-tone")).toBe("running")
    expect(lost().querySelector("circle")).not.toBeNull()
    /* The snapshot moves on without the reviewer: the canvas remembers its name. */
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board })}
        resolveSession={it.resolveSession}
        stations={with_([worker])}
      />,
    )
    expect(lost().getAttribute("data-tone")).toBe("gone")
    expect(lost().hasAttribute("data-gone")).toBe(true)
    /* The dot draws only when something is going on (ledger 322): gone draws none. */
    expect(lost().querySelector("circle")).toBeNull()
    /* A gone card is no door: no link role, no open glyph (ledger 185 a);
       its click only selects (h4). */
    expect(lost().getAttribute("role")).toBeNull()
    expect(lost().querySelector("[data-card-open]")).toBeNull()
    /* A box with no title of its own prints the name where the title
       would be, cut to the box. */
    expect(lost().querySelector('[data-card="name"]')?.textContent?.startsWith("old review")).toBe(true)
    /* The shape keeps its link: the store says so, the canvas draws it. */
    expect(view.container.querySelector('[data-shape="lost"]')).not.toBeNull()
    /* A gone card is no door: the ↗ leaves with the link role (ledger 185 a). */
    expect(lost().querySelector("path")).toBeNull()
    view.unmount()
    /* A canvas that never saw the session prints no name line — never the
       join key; the word `gone` stands under the box's own text. */
    const fresh = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} resolveSession={it.resolveSession} />)
    const unseen = fresh.container.querySelector('[data-glance="lost"]')!
    expect(unseen.querySelector('[data-card="name"]')).toBeNull()
    expect(unseen.querySelector('[data-card="state"]')?.textContent).toBe("gone")
    expect(unseen.textContent).not.toContain("sess-gone")
  })

  test("the island links one selected box through the picker — sessions by station, the owner left out — then relinks and unlinks it", async () => {
    const it = world()
    const idle: TendBoardSession = { ...worker, id: "sess-w2", displayName: "journal export", alive: false, conversation: undefined as never }
    const stations = [
      { id: "planner", title: "Planner", sessions: [session()] },
      { id: "workers", title: "Workers", sessions: [worker, idle] },
    ] as unknown as readonly TendBoardStation[]
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} resolveSession={it.resolveSession} stations={stations} onDelegate={() => {}} />,
    )
    const island = () => view.getByRole("toolbar", { name: "Selection" })
    const verbs = () => [...island().querySelectorAll("button")].map((button) => button.textContent).filter((word) => /[A-Z]/.test(word?.[0] ?? "") && word !== "S" && word !== "M" && word !== "L" && word !== "B")
    /* `deliver` is the one selected box, unlinked and wordy: Delegate… · Link… · Duplicate · Delete —
       Delegate… only where a hand can take it (a window of its own offers none). */
    expect(verbs()).toEqual(["Delegate…", "Link…", "Duplicate", "Delete"])
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} resolveSession={it.resolveSession} stations={stations} />)
    expect(verbs()).toEqual(["Link…", "Duplicate", "Delete"])
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} resolveSession={it.resolveSession} stations={stations} onDelegate={() => {}} />)
    fireEvent.click(view.getByRole("button", { name: "Link…" }))
    const menu = view.getByRole("menu", { name: "Link a session" })
    expect(within(menu).queryByRole("group", { name: "Planner" })).toBeNull()
    expect(within(menu).getByRole("group", { name: "Workers" })).toBeTruthy()
    const rows = within(menu).getAllByRole("menuitemradio")
    expect(rows.map((row) => row.textContent)).toEqual(["rank workerworking", "journal exportresting"])
    fireEvent.click(rows[0]!)
    await Promise.resolve()
    expect(it.patches).toEqual([
      { session: "sess-plan", board: "plan", ops: [{ op: "link", id: "deliver", session: "sess-w1" }] },
    ])
    expect(view.queryByRole("menu", { name: "Link a session" })).toBeNull()
    /* Painted at once: the linked box is a card, and its island offers
       Open beside · Relink · Unlink (h4). */
    expect(view.container.querySelector('[data-glance="deliver"]')?.getAttribute("data-tone")).toBe("running")
    expect(view.container.querySelector('[data-glance="deliver"] [data-card="title"]')?.textContent).toBe("deliver")
    expect(verbs()).toEqual(["Open beside", "Relink", "Unlink", "Duplicate", "Delete"])
    fireEvent.click(view.getByRole("button", { name: "Relink" }))
    const again = within(view.getByRole("menu", { name: "Link a session" })).getAllByRole("menuitemradio")
    expect(again[0]?.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(again[1]!)
    await Promise.resolve()
    expect(it.patches[1]).toEqual({
      session: "sess-plan",
      board: "plan",
      ops: [
        { op: "unlink", id: "deliver" },
        { op: "link", id: "deliver", session: "sess-w2" },
      ],
    })
    fireEvent.click(view.getByRole("button", { name: "Unlink" }))
    await Promise.resolve()
    expect(it.patches[2]).toEqual({ session: "sess-plan", board: "plan", ops: [{ op: "unlink", id: "deliver" }] })
    expect(view.queryByRole("button", { name: "Relink" })).toBeNull()
    /* Escape closes the picker and nothing else. */
    fireEvent.click(view.getByRole("button", { name: "Link…" }))
    fireEvent.keyDown(view.getByRole("menu", { name: "Link a session" }), { key: "Escape" })
    expect(view.queryByRole("menu", { name: "Link a session" })).toBeNull()
    expect(it.patches).toHaveLength(3)
  })

  test("Delegate… hands the box to the intake; a linked card's Open beside opens it beside; a gone card offers Unlink alone", () => {
    const it = world()
    const opened: string[] = []
    const delegated: string[] = []
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board })}
        resolveSession={it.resolveSession}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
        onDelegate={(shape, boardId) => delegated.push(`${shape.id}@${boardId}`)}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Delegate…" }))
    expect(delegated).toEqual(["deliver@plan"])
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: { ...board, selection: ["w"] } })}
        resolveSession={it.resolveSession}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["sess-w1 beside"])
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: { ...board, selection: ["lost"] } })}
        resolveSession={it.resolveSession}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
      />,
    )
    const island = view.getByRole("toolbar", { name: "Selection" })
    expect(within(island).queryByRole("button", { name: "Open beside" })).toBeNull()
    expect(within(island).queryByRole("button", { name: "Relink" })).toBeNull()
    expect(within(island).getByRole("button", { name: "Unlink" })).toBeTruthy()
  })

  test("Enter edits a selected linked label and preserves explicit opening", () => {
    const opened: string[] = []
    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: { ...board, selection: ["w"] } })}
        resolveSession={it.resolveSession}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
      />,
    )
    fireEvent.keyDown(document.body, { key: "Enter" })
    expect(opened).toEqual([])
    expect((view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement).value).toBe("worker")
    fireEvent.keyDown(view.getByRole("textbox", { name: "Shape text" }), { key: "Escape" })
    fireEvent.click(view.getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["sess-w1 beside"])
  })

  test("a press on a shape selects it; a press on empty space clears; both through board.patch", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const svg = view.getByRole("img", { name: "rollout" })
    /* The fitted camera (scale 520/540, offset 265.19/40) puts intake's
       center at (313, 59) on screen; (10, 10) is empty board. */
    press(svg, { x: 313, y: 59 })
    press(svg, { x: 10, y: 10 })
    await Promise.resolve()
    expect(it.patches).toEqual([
      { session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["intake"] }] },
      { session: "sess-plan", board: "plan", ops: [{ op: "select", ids: [] }] },
    ])
  })

  test("the strip switches between the session's boards; an unnamed board is its id", () => {
    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board, scratch: { revision: 1, shapes: [] } })}
      />,
    )
    const tabs = view.getAllByRole("tab")
    expect(tabs.map((tab) => tab.textContent)).toEqual(["rollout", "scratch"])
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true")
    fireEvent.click(tabs[1]!)
    expect(view.getByRole("img", { name: "scratch" }).getAttribute("data-board")).toBe("scratch")
    expect(view.container.querySelectorAll("[data-shape]")).toHaveLength(0)
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true")
  })

  test("the drawing scorecard reads label px from the same Fit this canvas takes", () => {
    /* BD-23: the scorecard's pure fit in packages/boards must frame a drawing
       exactly as the canvas does, or its label px would score a camera
       nobody sees. The worker lifecycle has routed loop-backs and edge
       labels beyond its boxes, so every part of the bounds rule counts. */
    const fixture = JSON.parse(readFileSync(join(import.meta.dir, "../../../boards/src/drawing-scorecard-fixtures/13-worker-lifecycle.json"), "utf8")) as BoardRecord
    const drawn = scorecardLayout(fixture).shapes
    for (const sheet of Object.values(DRAWING_SHEETS)) {
      expect(boardFitCamera(drawn, sheet)).toEqual(fitCamera(drawn, sheet))
    }
  })

  test("the pure Fit frames an authored HTML page like the canvas", () => {
    const shapes: BoardShape[] = [
      { id: "page", kind: "html", x: 100, y: 200, w: 500, h: 300, html: "<h1>Plan</h1>" },
      { id: "next", kind: "rect", x: 900, y: 325, w: 100, h: 50 },
      { id: "link", kind: "arrow", from: "page", to: "next" },
    ]
    for (const sheet of Object.values(DRAWING_SHEETS)) {
      expect(boardFitCamera(shapes, sheet)).toEqual(fitCamera(shapes, sheet))
    }
  })

  test("a board's first render fits the camera to its drawing; the camera is kept per board", () => {
    /* The drawing spans 0..280 × 0..540; the unmeasured canvas is 800×600
       with a 40px margin, so the height decides: 520/540, centered. */
    const fitted = fitCamera(board.shapes, { width: 800, height: 600 })
    expect(fitted.scale).toBeCloseTo(520 / 540, 10)
    expect(fitted.x).toBeCloseTo((800 - 280 * fitted.scale) / 2, 8)
    expect(fitted.y).toBeCloseTo(40, 8)
    /* A fit never magnifies a small drawing; an empty one sits at the origin. */
    expect(fitCamera([board.shapes[0]!], { width: 800, height: 600 })).toEqual({
      scale: 1,
      x: 350,
      y: 280,
    })
    expect(fitCamera([], { width: 800, height: 600 })).toEqual({ x: 0, y: 0, scale: 1 })

    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board, scratch: { revision: 1, shapes: [] } })}
      />,
    )
    const viewBox = () =>
      view
        .getByRole("img")
        .getAttribute("viewBox")!
        .split(" ")
        .map(Number)
    expect(viewBox()[0]).toBeCloseTo(-fitted.x / fitted.scale, 8)
    expect(viewBox()[1]).toBeCloseTo(-fitted.y / fitted.scale, 8)
    expect(viewBox()[2]).toBeCloseTo(800 / fitted.scale, 8)
    expect(viewBox()[3]).toBeCloseTo(600 / fitted.scale, 8)
    const tabs = view.getAllByRole("tab")
    fireEvent.click(tabs[1]!)
    expect(viewBox()).toEqual([0, 0, 800, 600])
    fireEvent.click(tabs[0]!)
    expect(viewBox()[0]).toBeCloseTo(-fitted.x / fitted.scale, 8)
  })

  test("the camera moves the SVG viewport rather than a retained descendant layer", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    const canvas = view.getByRole("img", { name: "rollout" })

    expect(canvas.getAttribute("viewBox")).not.toBeNull()
    expect(canvas.querySelector("g[transform]")).toBeNull()
  })

  test("the strip's + starts a board through board.patch and switches to it", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "New board" }))
    await Promise.resolve()
    expect(it.patches).toHaveLength(1)
    /* One patch: the empty stroke and the drawn name 'Board N' (h4). */
    expect(it.patches[0]).toMatchObject({ session: "sess-plan", create: true, ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] })
    expect(it.patches[0]?.board).toMatch(/^b-[a-z0-9-]+$/)
    expect(it.patches[0]?.board).not.toBe("plan")
    /* No words about it: the control is the whole affordance. */
    expect(view.container.textContent).not.toMatch(/add a board|new board/i)
  })

  /* A station's own board — a PR's drawing — reads from the snapshot's
     station and patches with the station as owner, never a session. */
  const prs: TendBoardStation = {
    id: "prs",
    title: "Pull requests",
    updatedRevision: 1,
    draw: null,
    view: null,
    pendingVersion: null,
    sessions: [worker],
    frame: null,
    boards: { "pr:3075": board },
  }

  test("a station address draws the station's board and patches with the station as owner", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[prs]} initialBoardId="pr:3075" />)
    const svg = view.getByRole("img", { name: "rollout" })
    expect(svg.querySelector('[data-shape="intake"]')?.textContent).toBe("intake")
    fireEvent.click(view.getByRole("button", { name: "New board" }))
    await Promise.resolve()
    expect(it.patches[0]).toMatchObject({ station: "prs", create: true, ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] })
    expect(it.patches[0]).not.toHaveProperty("session")
  })

  test("a board asked for by id before it exists stands empty until the first stroke creates it", async () => {
    const it = world()
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    /* The strip shows the wanted board, the sheet stands under its id. */
    expect(view.getByRole("tab", { name: "pr:3075" }).getAttribute("aria-selected")).toBe("true")
    const svg = view.getByRole("img", { name: "pr:3075" })
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 80, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 30, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 10, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches).toHaveLength(1)
    expect(it.patches[0]).toMatchObject({ station: "prs", board: "pr:3075", create: true })
    expect(it.patches[0]?.ops[0]).toMatchObject({ op: "add", shape: { kind: "rect" } })
    /* The stroke rides ahead of the snapshot on the empty sheet. */
    expect(svg.querySelector('[data-shape]')).not.toBeNull()
  })

  test("a wanted board named like an inherited object property can start", () => {
    const it = world()
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="__proto__" />)
    const svg = view.getByRole("img", { name: "__proto__" })
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 80, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 30, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 10, pointerId: 1 })
    expect(it.patches[0]).toMatchObject({ board: "__proto__", create: true })
  })

  /** A rectangle drawn on the wanted sheet, the way the two tests below draw one. */
  const drawRect = (view: ReturnType<typeof render>, svg: Element) => {
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 80, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 30, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 10, pointerId: 1 })
  }

  test("a coalesced create and drop lets the next wanted-board stroke create again", async () => {
    let finishStart!: () => void
    let calls = 0
    let dropped = false
    const it = world((input) => {
      calls++
      if (calls === 1) return new Promise<void>((resolve) => { finishStart = resolve })
      if (dropped && input.create !== true) return Promise.reject(new Error('The station "prs" holds no board "pr:3075".'))
      if (input.create === true) dropped = false
      return Promise.resolve()
    })
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    const svg = view.getByRole("img", { name: "pr:3075" })
    drawRect(view, svg)
    drawRect(view, svg)
    const additions = () => it.patches.filter((sent) => sent.ops.some((op) => op.op === "add"))
    expect(additions()).toHaveLength(1)
    expect(additions()[0]).toHaveProperty("create", true)
    await act(async () => { finishStart(); for (let turn = 0; turn < 12; turn++) await Promise.resolve() })
    expect(additions()).toHaveLength(2)
    expect(additions()[1]).not.toHaveProperty("create")
    /* The board was created, then dropped by another hand before this
       client saw it: its next snapshot still has no board under this id. */
    dropped = true
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[{ ...empty, boards: {} }]} initialBoardId="pr:3075" />)
    const beforeRetry = it.patches.length
    drawRect(view, view.getByRole("img", { name: "pr:3075" }))
    await settleBoardRequests()
    const retried = it.patches.slice(beforeRetry)
    expect(retried.some((sent) => sent.create !== true)).toBe(true)
    expect(retried.filter((sent) => sent.create === true)).toHaveLength(1)
    expect(view.getByRole("img", { name: "pr:3075" }).querySelectorAll("[data-shape]")).toHaveLength(1)
  })

  test("an unrelated absent snapshot after a start answer does not start the board twice", async () => {
    const it = world()
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    drawRect(view, view.getByRole("img", { name: "pr:3075" }))
    await settleBoardRequests()
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[{ ...empty, boards: {} }]} initialBoardId="pr:3075" />)
    expect(view.getByRole("img", { name: "pr:3075" }).querySelector("[data-shape]")).not.toBeNull()
    drawRect(view, view.getByRole("img", { name: "pr:3075" }))
    await settleBoardRequests()
    const additions = it.patches.filter((sent) => sent.ops.some((op) => op.op === "add"))
    expect(additions).toHaveLength(2)
    expect(additions[0]).toHaveProperty("create", true)
    expect(additions[1]).not.toHaveProperty("create")
  })

  test("a later wanted-board stroke waits for its first create before another is considered", async () => {
    let finishStart!: () => void
    let created = false
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        patches.push(input)
        if (input.create === true) {
          return new Promise<void>((resolve) => { finishStart = () => { created = true; resolve() } })
        }
        return created ? Promise.resolve() : Promise.reject(new Error('The station "prs" holds no board "pr:3075".'))
      },
    })
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    const svg = view.getByRole("img", { name: "pr:3075" })
    drawRect(view, svg)
    drawRect(view, svg)
    await act(async () => { await Promise.resolve() })
    expect(patches.filter((sent) => sent.create === true)).toHaveLength(1)
    await act(async () => { finishStart(); for (let turn = 0; turn < 12; turn++) await Promise.resolve() })
    expect(patches.filter((sent) => sent.create === true)).toHaveLength(1)
    expect(patches.filter((sent) => sent.ops.some((op) => op.op === "add"))).toHaveLength(2)
  })

  test("a wanted board dropped while the sheet stays up is started again by the next stroke, and its old strokes do not haunt the empty sheet", async () => {
    const it = world()
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    const svg = view.getByRole("img", { name: "pr:3075" })
    drawRect(view, svg)
    /* A second stroke before the snapshot answers draws on the board the
       first one is starting; it does not start it again. */
    drawRect(view, svg)
    await settleBoardRequests()
    /* Three patches: the first rect, the first one's selection let go as
       the tool is picked again, the second rect. Only the first starts. */
    expect(it.patches).toHaveLength(3)
    expect(it.patches[0]).toMatchObject({ board: "pr:3075", create: true })
    expect(it.patches[1]).toMatchObject({ board: "pr:3075", ops: [{ op: "select", ids: [] }] })
    expect(it.patches[1]).not.toHaveProperty("create")
    expect(it.patches[2]?.ops[0]).toMatchObject({ op: "add", shape: { kind: "rect" } })
    expect(it.patches[2]).not.toHaveProperty("create")
    /* The snapshot carries the board; the hand archives it from the pill. */
    const drawn = it.patches.flatMap((sent) => sent.ops).find((op) => op.op === "add")
    const rect = (drawn as Extract<BoardOp, { op: "add" }>).shape
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[{ ...prs, boards: { "pr:3075": { revision: 3, shapes: [rect] } } }]} initialBoardId="pr:3075" />,
    )
    expect(it.patches).toHaveLength(3)
    fireEvent.contextMenu(view.getByRole("tab", { name: "pr:3075" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Archive" }))
    await Promise.resolve()
    expect(it.patches[3]).toMatchObject({ board: "pr:3075", ops: [{ op: "drop" }] })
    expect(it.patches[3]).not.toHaveProperty("create")
    /* The snapshot lets the board go: the wanted sheet stands empty again,
       and nothing the hand sent before the drop is painted on it. */
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    expect(view.getByRole("tab", { name: "pr:3075" }).getAttribute("aria-selected")).toBe("true")
    expect(view.getByRole("img", { name: "pr:3075" }).querySelector("[data-shape]")).toBeNull()
    /* The next stroke starts the board again. */
    drawRect(view, view.getByRole("img", { name: "pr:3075" }))
    await settleBoardRequests()
    expect(it.patches).toHaveLength(5)
    expect(it.patches[4]).toMatchObject({ board: "pr:3075", create: true })
    expect(it.patches[4]?.ops[0]).toMatchObject({ op: "add", shape: { kind: "rect" } })
    expect(view.queryByRole("status")).toBeNull()
  })

  test("two hands starting the same wanted board: the second's refused start lands as a plain stroke, and the sentence is the start's when that is refused too", async () => {
    /* The daemon already holds the board another hand started first: a
       `create` refuses, a plain patch on it lands. */
    const raced: BoardPatchInput[] = []
    const racedClient = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        raced.push(input)
        return input.create === true
          ? Promise.reject(new Error('The station "prs" already holds a board "pr:3075"; leave out "create" to draw on it, or choose a new id.'))
          : Promise.resolve()
      },
    })
    const empty: TendBoardStation = { ...prs, boards: {} }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={racedClient} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    const svg = view.getByRole("img", { name: "pr:3075" })
    drawRect(view, svg)
    await Promise.resolve()
    await Promise.resolve()
    expect(raced).toHaveLength(2)
    expect(raced[0]).toMatchObject({ board: "pr:3075", create: true })
    expect(raced[1]).not.toHaveProperty("create")
    expect(raced[1]?.ops).toEqual(raced[0]?.ops)
    /* No sentence: the stroke landed, and it stays on the sheet. */
    await Promise.resolve()
    expect(view.queryByRole("status")).toBeNull()
    expect(svg.querySelector("[data-shape]")).not.toBeNull()
    cleanup()

    /* A full shelf is a definite refusal, so no plain retry is sent. */
    const full: BoardPatchInput[] = []
    const fullClient = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        full.push(input)
        return Promise.reject(
          new Error(
            input.create === true
              ? 'The station "prs" already holds 8 boards; drop one before drawing a new one.'
              : 'The station "prs" holds no board "pr:3075" and no boards yet; send "create": true to start one.',
          ),
        )
      },
    })
    const again = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={fullClient} address={{ station: "prs" }} stations={[empty]} initialBoardId="pr:3075" />)
    const sheet = again.getByRole("img", { name: "pr:3075" })
    drawRect(again, sheet)
    expect((await again.findByRole("status")).textContent).toBe('The station "prs" already holds 8 boards; drop one before drawing a new one.')
    expect(full).toHaveLength(1)
    /* The refusal drops the pending paint. */
    expect(sheet.querySelector("[data-shape]")).toBeNull()
  })

  test("an uncertain create transport failure does not send a plain retry", async () => {
    const sent: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        sent.push(input)
        return Promise.reject(new Error("socket unavailable"))
      },
    })
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} address={{ station: "prs" }} stations={[{ ...prs, boards: {} }]} initialBoardId="pr:3075" />)
    drawRect(view, view.getByRole("img", { name: "pr:3075" }))
    expect((await view.findByRole("status")).textContent).toBe("socket unavailable")
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveProperty("create", true)
  })

  test("the board opens in Select, V pressed (BD-04); a rectangle is one add and Escape returns to select", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ scratch: { revision: 1, shapes: [] } })} />)
    const tools = view.getByRole("toolbar", { name: "Tools" })
    /* Twelve tools (Comment last), the colour, then the undo/redo pair. */
    expect(tools.querySelectorAll("button")).toHaveLength(15)
    expect(view.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe("true")
    expect(view.getByRole("button", { name: "Smart draw" }).getAttribute("aria-pressed")).toBe("false")
    expect(view.container.querySelector("[data-sheet]")?.getAttribute("data-tool")).toBe("select")
    /* The tooltip is data — the name and the key — not a sentence. */
    expect(view.getByRole("button", { name: "Rectangle" }).getAttribute("title")).toBe("Rectangle · R")
    expect(view.getByRole("button", { name: "Smart draw" }).getAttribute("title")).toBe("Smart draw · S")
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    expect(view.getByRole("button", { name: "Rectangle" }).getAttribute("aria-pressed")).toBe("true")
    const svg = view.getByRole("img", { name: "scratch" })
    fireEvent.pointerDown(svg, { clientX: 120, clientY: 80, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 30, pointerId: 1 })
    /* The preview stands while the hand is down. */
    expect(svg.querySelector('[data-preview="rect"] rect')?.getAttribute("width")).toBe("60")
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 10, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches).toHaveLength(1)
    /* One patch: the add, and the new shape selected. */
    expect(it.patches[0]?.ops).toHaveLength(2)
    expect(it.patches[0]?.ops[0]).toMatchObject({ op: "add", shape: { kind: "rect", x: 20, y: 10, w: 100, h: 70 } })
    const madeId = (it.patches[0]?.ops[0] as { shape: { id: string } }).shape.id
    expect(madeId).toMatch(/^s-[a-z0-9-]+$/)
    expect(it.patches[0]?.ops[1]).toEqual({ op: "select", ids: [madeId] })
    /* The drawing tool hands back to select after one shape. */
    expect(view.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    fireEvent.keyDown(window, { key: "Escape" })
    expect(view.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.keyDown(window, { key: "d" })
    expect(view.getByRole("button", { name: "Diamond" }).getAttribute("aria-pressed")).toBe("true")
    expect(svg.textContent).not.toMatch(/rectangle|pencil|select|diamond/i)
  })

  test("smart draw maps a sketched line and stays in hand for the next stroke", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ scratch: { revision: 1, shapes: [] } })} />)
    fireEvent.click(view.getByRole("button", { name: "Smart draw" }))
    const svg = view.getByRole("img", { name: "scratch" })
    fireEvent.pointerDown(svg, { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 150, clientY: 101, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 200, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 200, clientY: 100, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches[0]?.ops[0]).toMatchObject({
      op: "add",
      shape: { kind: "line", from: { x: 100, y: 100 }, to: { x: 200, y: 100 } },
    })
    expect(view.getByRole("button", { name: "Smart draw" }).getAttribute("aria-pressed")).toBe("true")
  })

  test("the first shape lands under the pointer and the camera stays put — the sheet never refits under the hand", async () => {
    /* An empty board: the camera is the origin at 1:1 and the pointer maps
       straight through. The snapshot then brings the shape back; nothing
       moves. */
    const it = world()
    const empty = session({ scratch: { revision: 1, shapes: [] } })
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={empty} />)
    const viewBox = () => view.getByRole("img").getAttribute("viewBox")
    expect(viewBox()).toBe("0 0 800 600")
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    const svg = view.getByRole("img", { name: "scratch" })
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 200, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 400, clientY: 260, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 400, clientY: 260, pointerId: 1 })
    await Promise.resolve()
    const made = (it.patches[0]?.ops[0] as { shape: BoardRecord["shapes"][number] }).shape
    expect(made).toMatchObject({ kind: "rect", x: 300, y: 200, w: 100, h: 60 })
    /* Painted at once, before the snapshot answers. */
    expect(svg.querySelector(`[data-shape="${made.id}"] rect`)?.getAttribute("x")).toBe("300")
    expect(viewBox()).toBe("0 0 800 600")
    /* The snapshot answers with the shape: the camera does not move. */
    view.rerender(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ scratch: { revision: 2, shapes: [made], selection: [made.id] } })} />,
    )
    expect(viewBox()).toBe("0 0 800 600")
    expect(svg.querySelectorAll(`[data-shape="${made.id}"]`)).toHaveLength(1)
  })

  test("a dragged shape has one painted position while the drag stands: its own, moved (BD-06)", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const svg = view.getByRole("img", { name: "rollout" })

    /* Deliver starts selected. Its fitted centre is near (496, 59). */
    fireEvent.pointerDown(svg, { clientX: 496, clientY: 59, button: 0, pointerId: 1 })
    expect(svg.querySelector('[data-shape="deliver"]')).not.toBeNull()
    const cx = () => Number(svg.querySelector('[data-shape="deliver"] ellipse')?.getAttribute("cx"))
    const before = cx()
    fireEvent.pointerMove(svg, { clientX: 536, clientY: 59, pointerId: 1 })

    expect(svg.querySelector("[data-preview]")).toBeNull()
    expect(svg.querySelectorAll('[data-shape="deliver"]')).toHaveLength(1)
    expect(cx()).toBeGreaterThan(before)
  })

  test("what the hand sent is on the sheet before the daemon answers, and leaves with a refusal", async () => {
    let settle: (() => void) | undefined
    let refuse: ((error: Error) => void) | undefined
    const it = world(
      () =>
        new Promise<void>((resolve, reject) => {
          settle = resolve
          refuse = reject
        }),
    )
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const svg = view.getByRole("img", { name: "rollout" })
    /* A move: intake's center is (313, 59) on screen under the fitted camera. */
    fireEvent.pointerDown(svg, { clientX: 313, clientY: 59, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 353, clientY: 59, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 353, clientY: 59, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches[0]?.ops[0]).toMatchObject({ op: "set", id: "intake" })
    const moved = (it.patches[0]?.ops[0] as unknown as { fields: { x: number } }).fields.x
    expect(moved).toBeCloseTo(41.5, 0)
    /* The pending set is painted from the op. */
    expect(Number(svg.querySelector('[data-shape="intake"] rect')?.getAttribute("x"))).toBeCloseTo(moved, 6)
    refuse!(new Error('The session "sess-plan" does not exist.'))
    await view.findByRole("status")
    /* The refusal drops the pending paint: intake is back where the store holds it. */
    expect(svg.querySelector('[data-shape="intake"] rect')?.getAttribute("x")).toBe("0")
    void settle
  })

  test("the selection's island speaks in words — Delete and Duplicate; the keys do the same", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    const island = view.getByRole("toolbar", { name: "Selection" })
    expect(within(island).getByRole("button", { name: "Delete" }).className).toContain("text-red")
    /* Duplicate: one patch adding the copy and selecting it — the copy is
       the selection at once, before the daemon answers. */
    fireEvent.click(view.getByRole("button", { name: "Duplicate" }))
    expect(it.patches[0]?.ops.map((op) => op.op)).toEqual(["add", "select"])
    const copy = (it.patches[0]?.ops[0] as unknown as { shape: { id: string; kind: string; x: number } }).shape
    expect(copy).toMatchObject({ kind: "ellipse", x: 210 })
    /* Delete takes the selection — the copy. */
    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    expect(it.patches[1]?.ops).toEqual([{ op: "remove", id: copy.id }])
    /* ⌘A: everything the sheet shows; Shift+→: one set per shape that can move. */
    fireEvent.keyDown(window, { key: "a", metaKey: true })
    expect(it.patches[2]?.ops).toEqual([{ op: "select", ids: board.shapes.map((shape) => shape.id) }])
    fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })
    const nudged = it.patches[3]?.ops ?? []
    expect(nudged).toHaveLength(7)
    expect(nudged[0]).toEqual({ op: "set", id: "intake", fields: { x: 10, y: 0 } })
    /* ⌘D: one patch of copies of the whole selection. */
    fireEvent.keyDown(window, { key: "d", metaKey: true })
    expect(it.patches[4]?.ops.filter((op) => op.op === "add")).toHaveLength(board.shapes.length)
    expect(it.patches[4]?.ops.at(-1)?.op).toBe("select")
    await Promise.resolve()
  })

  test("⌘G groups the selection in one patch and ⌘Z takes it back in one; the island offers Group and Ungroup; a double-click in a group picks the member (BD-22)", async () => {
    const it = world()
    const two: BoardRecord = { ...board, selection: ["intake", "deliver"] }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: two })} />)
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByRole("button", { name: "Group" })).toBeDefined()
    fireEvent.keyDown(window, { key: "g", metaKey: true })
    const grouping = it.patches[0]?.ops ?? []
    expect(grouping.map((op) => (op.op === "set" ? [op.id, typeof op.fields.group] : op.op))).toEqual([["intake", "string"], ["deliver", "string"]])
    fireEvent.keyDown(window, { key: "z", metaKey: true })
    expect(it.patches[1]?.ops).toEqual([{ op: "replace", shape: board.shapes[1] }, { op: "replace", shape: board.shapes[0] }])
    view.unmount()

    const grouped: BoardRecord = {
      ...board,
      shapes: board.shapes.map((shape) => (shape.id === "intake" || shape.id === "deliver" ? { ...shape, group: "g1" } : shape)),
      selection: ["intake", "deliver"],
    }
    const again = world()
    const view2 = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={again.client} session={session({ plan: grouped })} />)
    fireEvent.dblClick(view2.container.querySelector('[data-shape="intake"] rect')!)
    expect(again.patches[0]?.ops).toEqual([{ op: "select", ids: ["intake"] }])
    expect(view2.queryByRole("textbox", { name: "Shape text" })).toBeNull()
    /* Ungroup from the member alone takes the whole group apart. */
    fireEvent.click(within(view2.getByRole("toolbar", { name: "Selection" })).getByRole("button", { name: "Ungroup" }))
    expect(again.patches[1]?.ops).toEqual([
      { op: "set", id: "intake", fields: { group: null } },
      { op: "set", id: "deliver", fields: { group: null } },
    ])
    await Promise.resolve()
  })

  test("board tabs do not carry a second close system", () => {
    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board, scratch: { revision: 1, shapes: [] } })}
      />,
    )
    expect(view.getByRole("tab", { name: "rollout" })).toBeDefined()
    expect(view.getByRole("tab", { name: "scratch" })).toBeDefined()
    expect(view.queryByRole("button", { name: /^Hide board/ })).toBeNull()
    expect(view.queryByRole("button", { name: "Show hidden boards" })).toBeNull()
  })

  test("archiving is a separate explicit action that drops the board", async () => {
    const it = world()
    const dropped: string[] = []
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: board, scratch: { revision: 1, shapes: [] } })}
        onDropped={(id) => dropped.push(id)}
      />,
    )

    /* The pill's ⋯ (right-click): Rename · Archive. */
    fireEvent.contextMenu(view.getByRole("tab", { name: "rollout" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Archive" }))
    await Promise.resolve()
    expect(it.patches).toEqual([
      { session: "sess-plan", board: "plan", ops: [{ op: "drop" }] },
    ])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(dropped).toEqual(["plan"])
  })

  test("⌘Z undoes the hand's last stroke as one patch and ⌘⇧Z redoes it; the row's pair says the same", async () => {
    const it = world()
    /* Tips stand as the pointer rests: the delay is injected (kit tip.tsx),
       and its default is proven once, in tip.test.tsx. */
    const view = render(standKit(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />, { tipDelay: 0 }))
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const undo = view.getByRole("button", { name: "Undo" }) as HTMLButtonElement
    expect(undo.disabled).toBe(true)
    /* A disabled press refuses the pointer, so its reason stands on focus. */
    await act(async () => {
      fireEvent.focus(undo)
    })
    expect(tipTexts()).toContain("Nothing to undo")
    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    expect(it.patches[0]?.ops).toEqual([{ op: "remove", id: "deliver" }])
    /* Painted gone at once; ⌘Z brings it back at its index, painted at once. */
    expect(view.container.querySelector('[data-shape="deliver"]')).toBeNull()
    fireEvent.keyDown(window, { key: "z", metaKey: true })
    expect(it.patches[1]?.ops).toEqual([{ op: "add", shape: board.shapes[1], at: 1 }])
    expect(view.container.querySelector('[data-shape="deliver"]')).not.toBeNull()
    expect((view.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.keyDown(window, { key: "z", metaKey: true, shiftKey: true })
    expect(it.patches[2]?.ops).toEqual([{ op: "remove", id: "deliver" }])
    fireEvent.click(view.getByRole("button", { name: "Undo" }))
    expect(it.patches[3]?.ops).toEqual([{ op: "add", shape: board.shapes[1], at: 1 }])
    fireEvent.keyDown(window, { key: "y", metaKey: true })
    expect(it.patches[4]?.ops).toEqual([{ op: "remove", id: "deliver" }])
    /* A move undoes to a replace of the prior shape, whole. */
    const svg = view.getByRole("img", { name: "rollout" })
    fireEvent.pointerDown(svg, { clientX: 313, clientY: 59, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 353, clientY: 59, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 353, clientY: 59, pointerId: 1 })
    expect(it.patches[5]?.ops[0]).toMatchObject({ op: "set", id: "intake" })
    fireEvent.keyDown(window, { key: "z", metaKey: true })
    expect(it.patches[6]?.ops).toEqual([{ op: "replace", shape: board.shapes[0] }])
    await Promise.resolve()
  })

  test("the wheel pans; ⌘-wheel zooms about the cursor, a few notches doubling it, within 0.1–10", () => {
    const at = { x: 100, y: 100 }
    expect(wheelCamera({ x: 0, y: 0, scale: 1 }, { deltaX: 10, deltaY: 20, zoom: false, at })).toEqual({ x: -10, y: -20, scale: 1 })
    const once = wheelCamera({ x: 0, y: 0, scale: 1 }, { deltaX: 0, deltaY: -100, zoom: true, at })
    expect(once.scale).toBeCloseTo(1.2, 10)
    /* The point under the cursor stays under it. */
    expect((at.x - once.x) / once.scale).toBeCloseTo(100, 8)
    let camera = { x: 0, y: 0, scale: 1 }
    for (let notch = 0; notch < 4; notch += 1) camera = wheelCamera(camera, { deltaX: 0, deltaY: -100, zoom: true, at })
    expect(camera.scale).toBeGreaterThan(2)
    expect(wheelCamera({ x: 0, y: 0, scale: 9.9 }, { deltaX: 0, deltaY: -1000, zoom: true, at }).scale).toBe(10)
    expect(wheelCamera({ x: 0, y: 0, scale: 0.11 }, { deltaX: 0, deltaY: 1000, zoom: true, at }).scale).toBe(0.1)
  })

  test("Delete removes the selection in one patch; double-click edits a shape's text as one set", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    fireEvent.keyDown(window, { key: "Delete" })
    await Promise.resolve()
    expect(it.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "remove", id: "deliver" }] }])
    fireEvent.dblClick(view.container.querySelector('[data-shape="intake"] rect')!)
    const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
    expect(editor.value).toBe("intake")
    fireEvent.input(editor, { target: { value: "intake\nparse the feed" } })
    fireEvent.keyDown(editor, { key: "Enter" })
    await Promise.resolve()
    expect(it.patches[1]).toEqual({
      session: "sess-plan",
      board: "plan",
      ops: [{ op: "set", id: "intake", fields: { text: "intake\nparse the feed" } }],
    })
    expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
    /* Escape cancels: no patch, and the blur that follows commits nothing. */
    fireEvent.dblClick(view.container.querySelector('[data-shape="intake"] rect')!)
    const again = view.getByRole("textbox", { name: "Shape text" })
    fireEvent.input(again, { target: { value: "abandoned" } })
    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.blur(again)
    await Promise.resolve()
    expect(it.patches).toHaveLength(2)
  })

  test("a still press on a box in Smart draw or Pencil picks it and keeps the tool; V then resizes the pick by its handles; a double-click opens its editor; two pen taps in an ink tool open nothing, a palm beside the pen changing nothing (BD-04)", async () => {
    for (const [toolName, toolId] of [
      ["Smart draw", "smart"],
      ["Pencil", "path"],
    ] as const) {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: [] } })} />)
      const toolOn = () => view.container.querySelector("[data-sheet]")?.getAttribute("data-tool")
      fireEvent.click(view.getByRole("button", { name: toolName }))
      const svg = view.getByRole("img", { name: "rollout" })
      /* The fitted camera puts intake's centre at (313, 59) on screen. A
         mouse's still press there picks intake and adds nothing — and the
         tool stays: the ticket asks for a pick, not a tool change, and a
         pick that landed in Select would turn the next drag on a shape
         into a move where ink was meant. */
      press(svg, { x: 313, y: 59 })
      expect(it.patches[0]?.ops).toEqual([{ op: "select", ids: ["intake"] }])
      expect(toolOn()).toBe(toolId)
      expect(view.getByRole("button", { name: toolName }).getAttribute("aria-pressed")).toBe("true")
      /* V keeps the pick and lands where its handles work. */
      fireEvent.keyDown(window, { key: "v" })
      expect(toolOn()).toBe("select")
      expect(it.patches).toHaveLength(1)
      const handle = view.container.querySelector('[data-handle="se"]')
      expect(handle).not.toBeNull()
      /* A drag of intake's SE handle, by 60 × 20 screen px, resizes intake
         by that much in board units. */
      const camera = fitCamera(board.shapes, { width: 800, height: 600 })
      const se = { x: 100 * camera.scale + camera.x, y: 40 * camera.scale + camera.y }
      fireEvent.pointerDown(handle!, { clientX: se.x, clientY: se.y, button: 0, pointerId: 2 })
      fireEvent.pointerMove(svg, { clientX: se.x + 60, clientY: se.y + 20, pointerId: 2 })
      fireEvent.pointerUp(svg, { clientX: se.x + 60, clientY: se.y + 20, pointerId: 2 })
      const resized = it.patches[1]?.ops[0] as { op: string; id: string; fields: { w: number; h: number } }
      expect([resized.op, resized.id, Math.round(resized.fields.w), Math.round(resized.fields.h)]).toEqual([
        "set",
        "intake",
        Math.round(100 + 60 / camera.scale),
        Math.round(40 + 20 / camera.scale),
      ])
      expect(it.patches.flatMap((patch) => patch.ops).filter((op) => op.op === "add")).toEqual([])

      /* Back in the ink tool, a second still press and the dblclick the
         browser fires at the svg (the capture retargets it) open the editor. */
      fireEvent.click(view.getByRole("button", { name: toolName }))
      press(svg, { x: 313, y: 59 })
      press(svg, { x: 313, y: 59 })
      fireEvent.dblClick(svg, { clientX: 313, clientY: 59 })
      const editor = view.getByRole("textbox", { name: "Shape text" }) as HTMLTextAreaElement
      expect(editor.value).toBe("intake")
      fireEvent.keyDown(editor, { key: "Escape" })
      expect(it.patches.flatMap((patch) => patch.ops).filter((op) => op.op === "add")).toEqual([])

      /* The pen's two taps on intake, in the ink tool: two dots of ink, no
         pick, and the dblclick they make is ignored — even with a palm
         resting beside the pen through the second tap, which the sheet
         drops without counting it as a press. */
      fireEvent.click(view.getByRole("button", { name: toolName }))
      const before = it.patches.length
      for (let tap = 0; tap < 2; tap += 1) {
        fireEvent.pointerDown(svg, { clientX: 300, clientY: 55, button: 0, buttons: 1, pointerId: 7, pointerType: "pen", pressure: 0.5 })
        if (tap === 1) fireEvent.pointerDown(svg, { clientX: 360, clientY: 120, button: 0, buttons: 1, pointerId: 9, pointerType: "touch", width: 40, height: 40 })
        fireEvent.pointerUp(svg, { clientX: 300, clientY: 55, pointerId: 7, pointerType: "pen", buttons: 0, pressure: 0 })
        if (tap === 1) fireEvent.pointerUp(svg, { clientX: 360, clientY: 120, pointerId: 9, pointerType: "touch", buttons: 0 })
      }
      fireEvent.dblClick(svg, { clientX: 300, clientY: 55 })
      expect(view.queryByRole("textbox", { name: "Shape text" })).toBeNull()
      expect(toolOn()).toBe(toolName === "Pencil" ? "path" : "smart")
      const penOps = it.patches.slice(before).flatMap((patch) => patch.ops)
      expect(penOps.map((op) => op.op)).toEqual(["add", "add"])
      const dot = (penOps[0] as { shape: { kind: string; points: { x: number; y: number }[] } }).shape
      expect(dot.kind).toBe("path")
      expect(dot.points).toHaveLength(2)
      expect(dot.points[1]).toEqual(dot.points[0]!)
      view.unmount()
    }
  })

  test("double-clicking a tab renames the board as one rename op", async () => {
    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board, scratch: { revision: 1, shapes: [] } })} />,
    )
    fireEvent.dblClick(view.getAllByRole("tab")[1]!)
    const field = view.getByRole("textbox", { name: "Board name" })
    fireEvent.input(field, { target: { value: "  ideas " } })
    fireEvent.keyDown(field, { key: "Enter" })
    await Promise.resolve()
    expect(it.patches).toEqual([{ session: "sess-plan", board: "scratch", ops: [{ op: "rename", name: "ideas" }] }])
  })

  test("a refused patch prints the daemon's sentence and nothing else", async () => {
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: () => Promise.reject(new Error("The session \"sess-plan\" does not exist.")),
    })
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    press(view.getByRole("img", { name: "rollout" }), { x: 313, y: 59 })
    expect((await view.findByRole("status")).textContent).toBe('The session "sess-plan" does not exist.')
  })

  test("the rubber band: a drag on empty space with the select tool selects what it touches; a middle button pans", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const svg = view.getByRole("img", { name: "rollout" })
    /* From the empty corner across intake (0,0 → 100,40 on the board; the
       fitted camera puts the origin at (253, 39) on screen — see the move test). */
    fireEvent.pointerDown(svg, { clientX: 240, clientY: 30, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 300, clientY: 60, pointerId: 1 })
    expect(svg.querySelector("[data-marquee]")).not.toBeNull()
    fireEvent.pointerUp(svg, { clientX: 300, clientY: 60, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches[0]?.ops[0]).toMatchObject({ op: "select" })
    expect((it.patches[0]?.ops[0] as { ids: string[] }).ids).toContain("intake")
    expect(svg.querySelector("[data-marquee]")).toBeNull()
    /* The middle button pans whatever the tool: the camera moves, no patch. */
    const viewBox = () => svg.getAttribute("viewBox")
    const before = viewBox()
    fireEvent.pointerDown(svg, { clientX: 400, clientY: 300, button: 1, pointerId: 2 })
    fireEvent.pointerMove(svg, { clientX: 440, clientY: 300, pointerId: 2 })
    fireEvent.pointerUp(svg, { clientX: 440, clientY: 300, pointerId: 2 })
    expect(viewBox()).not.toBe(before)
    expect(it.patches).toHaveLength(1)
  })

  test("the island's swatches recolour the selection; a text selection wears S·M·L and B; the palette's colour rides the next shape", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["note"] } })} />)
    const island = view.getByRole("toolbar", { name: "Selection" })
    expect(island.textContent).toContain("1 selected")
    fireEvent.click(within(island).getByRole("button", { name: "green" }))
    expect(it.patches[0]?.ops).toEqual([{ op: "set", id: "note", fields: { color: "green" } }])
    /* Painted at once, by name — the tokens resolve it per appearance. */
    expect(view.container.querySelector('[data-shape="note"]')?.getAttribute("data-color")).toBe("green")
    expect(view.container.querySelector('[data-shape="note"] text')?.getAttribute("class")).toContain("fill-board-green")
    fireEvent.click(within(island).getByRole("button", { name: "Text size L" }))
    expect(it.patches[1]?.ops).toEqual([{ op: "set", id: "note", fields: { size: "l" } }])
    expect(view.container.querySelector('[data-shape="note"] text')?.getAttribute("style")).toContain("24px")
    fireEvent.click(within(island).getByRole("button", { name: "Bold" }))
    expect(it.patches[2]?.ops).toEqual([{ op: "set", id: "note", fields: { bold: true } }])
    expect(view.container.querySelector('[data-shape="note"] text')?.getAttribute("class")).toContain("font-semibold")
    /* S·M·L·B act on the selection's text shapes; a box alone sends nothing. */
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Bold" }))
    expect(it.patches).toHaveLength(3)
    /* The well: C opens the six swatches; the pick is what the next rect
       wears — the kit's red is the wire's brick. */
    fireEvent.click(view.getByRole("button", { name: "Colour · ink" }))
    fireEvent.click(within(view.getByRole("group", { name: "Colours" })).getByRole("button", { name: "red" }))
    expect(view.getByRole("button", { name: "Colour · red" })).toBeTruthy()
    fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
    const svg = view.getByRole("img", { name: "rollout" })
    press(svg, { x: 500, y: 500 })
    await Promise.resolve()
    const added = it.patches.at(-1)?.ops[0] as { op: string; shape: { color?: string } }
    expect(added.op).toBe("add")
    expect(added.shape.color).toBe("brick")
  })

  describe("the ends (BD-58)", () => {
    const dressed: BoardRecord = {
      ...board,
      shapes: [
        ...board.shapes,
        { id: "l", kind: "line", from: { x: 0, y: 600 }, to: { x: 100, y: 600 }, fromHead: "diamond", toHead: "triangle", dash: true },
        { id: "fd", kind: "arrow", from: { x: 0, y: 650 }, to: { x: 100, y: 650 }, toHead: "filled-diamond", color: "brick" },
      ],
      selection: [],
    }
    const query = (view: ReturnType<typeof render>, selector: string) => view.container.querySelector(selector)

    test("every head draws from the one drawer: a hollow head wears the paper, a filled one the shape's colour, the shaft stops at a closed head's base, the dash dashes the shaft alone", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: dressed })} />)
      /* An arrow without fields draws as it always has: one open head at `to`, the whole shaft. */
      expect(query(view, '[data-shape="free"] [data-arrowhead]')?.getAttribute("data-head")).toBe("arrow")
      expect(query(view, '[data-shape="free"] [data-arrowtail]')).toBeNull()
      expect(query(view, '[data-shape="free"] line')?.getAttribute("x2")).toBe("50")
      /* The line: a diamond at `from`, a triangle at `to`, both filled with the surface; the shaft between their bases, dashed 6 on 4 off in stroke widths. */
      const line = query(view, '[data-shape="l"]')!
      expect(line.querySelector("[data-arrowtail]")?.tagName.toLowerCase()).toBe("polygon")
      expect(line.querySelector("[data-arrowtail]")?.getAttribute("data-head")).toBe("diamond")
      expect(line.querySelector("[data-arrowtail]")?.getAttribute("class")).toBe("fill-surface")
      expect(line.querySelector("[data-arrowhead]")?.getAttribute("data-head")).toBe("triangle")
      expect(line.querySelector("[data-arrowhead]")?.getAttribute("class")).toBe("fill-surface")
      expect(line.querySelector("[data-arrowhead]")?.getAttribute("points")).toBe("100,600 88,595 88,605")
      const shaft = line.querySelector("line")!
      expect([shaft.getAttribute("x1"), shaft.getAttribute("x2")]).toEqual(["16", "88"])
      expect(shaft.getAttribute("stroke-dasharray")).toBe("7.5 5")
      expect(line.querySelector("[data-arrowhead]")?.getAttribute("stroke-dasharray")).toBeNull()
      /* The filled diamond wears the stroke's colour. */
      expect(query(view, '[data-shape="fd"] [data-arrowhead]')?.getAttribute("class")).toBe("fill-board-brick")
      expect(query(view, '[data-shape="fd"] line')?.getAttribute("x2")).toBe("84")
      expect(query(view, '[data-shape="fd"] line')?.getAttribute("stroke-dasharray")).toBeNull()
    })

    test("an island whose row is wider than the sheet wraps and stays inside it; one that fits stands on one row by the selection", () => {
      /* 1440 px with the conversation panel open leaves the sheet ~720 px;
         the island with the Ends control is ~800 px on one row. */
      const at = { top: { left: 600, top: 300 }, bottom: { left: 700, top: 360 } }
      const wide = islandPlaceOf(at, { width: 720, height: 800 }, { width: 800, height: 32 }, 800)
      expect(wide.narrow).toBe(true)
      expect(wide.maxWidth).toBe(704)
      expect(wide.left).toBeGreaterThanOrEqual(8)
      expect(wide.left + Math.min(800, wide.maxWidth)).toBeLessThanOrEqual(720 - 8)
      /* Wrapped to two rows, it stands above the selection within the sheet. */
      const wrapped = islandPlaceOf(at, { width: 720, height: 800 }, { width: 704, height: 72 }, 800)
      expect(wrapped).toEqual({ left: 8, top: 300 - 16 - 72, narrow: true, maxWidth: 704 })
      /* At 1920 the same row fits: no wrap, its left edge on the handle. */
      const fits = islandPlaceOf(at, { width: 1600, height: 900 }, { width: 800, height: 32 }, 800)
      expect(fits).toEqual({ left: 600 - 3.5, top: 300 - 16 - 32, narrow: false, maxWidth: 1584 })
      /* Near the sheet's right edge a row that fits slides left, never past the edge. */
      const edge = islandPlaceOf({ top: { left: 1100, top: 300 }, bottom: { left: 1150, top: 360 } }, { width: 1200, height: 900 }, { width: 800, height: 32 }, 800)
      expect(edge.narrow).toBe(false)
      expect(edge.left + 800).toBe(1200 - 8)
    })

    test("a bound arrow selected alone, its boxes not, has the island and the Ends control, and a choice patches it alone", () => {
      /* How an agent's diagram joins its boxes: `a1` runs intake → deliver. */
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...dressed, selection: ["a1"] } })} />)
      const island = view.getByRole("toolbar", { name: "Selection" })
      const ends = within(island).getByRole("group", { name: "Ends" })
      expect((within(ends).getByRole("combobox", { name: "To end" }) as HTMLSelectElement).value).toBe("arrow")
      fireEvent.change(within(ends).getByRole("combobox", { name: "From end" }), { target: { value: "diamond" } })
      expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "a1", fields: { fromHead: "diamond" } }]])
      /* The island stands over the arrow's own ends, resolved against the whole board: intake's right side to deliver's left. */
      const a1 = board.shapes.find((shape) => shape.id === "a1")!
      const box = boundsOf([a1], board.shapes)!
      expect(box.x).toBeLessThanOrEqual(100)
      expect(box.x + box.w).toBeGreaterThanOrEqual(200)
      expect(boundsOf([board.shapes.find((shape) => shape.id === "a1")!])).toBeUndefined()
    })

    test("selecting an arrow shows the Ends control; a head, a swap and the dash are each one patch of the whole selection and one undo step; a mixed selection shows mixed and lands together", async () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...dressed, selection: ["free"] } })} />)
      const island = () => view.getByRole("toolbar", { name: "Selection" })
      const ends = () => within(island()).getByRole("group", { name: "Ends" })
      const from = () => within(ends()).getByRole("combobox", { name: "From end" }) as HTMLSelectElement
      const to = () => within(ends()).getByRole("combobox", { name: "To end" }) as HTMLSelectElement
      const dash = () => within(ends()).getByRole("button", { name: "Dash" })
      /* A plain arrow reads as today's drawing: none → arrow, solid. */
      expect(from().value).toBe("none")
      expect(to().value).toBe("arrow")
      expect(dash().getAttribute("aria-pressed")).toBe("false")
      expect([...to().options].map((option) => option.textContent)).toEqual(["None", "Arrow", "Triangle", "Diamond", "Filled diamond"])
      /* A head: one set, painted at once. */
      fireEvent.change(to(), { target: { value: "triangle" } })
      expect(it.patches[0]?.ops).toEqual([{ op: "set", id: "free", fields: { toHead: "triangle" } }])
      expect(query(view, '[data-shape="free"] [data-arrowhead]')?.getAttribute("data-head")).toBe("triangle")
      expect(to().value).toBe("triangle")
      fireEvent.change(from(), { target: { value: "filled-diamond" } })
      expect(it.patches[1]?.ops).toEqual([{ op: "set", id: "free", fields: { fromHead: "filled-diamond" } }])
      expect(query(view, '[data-shape="free"] [data-arrowtail]')?.getAttribute("data-head")).toBe("filled-diamond")
      /* Swap: each end takes the other's head. */
      fireEvent.click(within(ends()).getByRole("button", { name: "Swap ends" }))
      expect(it.patches[2]?.ops).toEqual([{ op: "set", id: "free", fields: { fromHead: "triangle", toHead: "filled-diamond" } }])
      expect(from().value).toBe("triangle")
      expect(to().value).toBe("filled-diamond")
      /* The dash toggles on, then off — off reaches the daemon as `dash: false`, which removes the field. */
      fireEvent.click(dash())
      expect(it.patches[3]?.ops).toEqual([{ op: "set", id: "free", fields: { dash: true } }])
      expect(dash().getAttribute("aria-pressed")).toBe("true")
      expect(query(view, '[data-shape="free"] line')?.getAttribute("stroke-dasharray")).toBe("7.5 5")
      fireEvent.click(dash())
      expect(it.patches[4]?.ops).toEqual([{ op: "set", id: "free", fields: { dash: false } }])
      expect(query(view, '[data-shape="free"] line')?.getAttribute("stroke-dasharray")).toBeNull()
      /* Each choice was one undo step: ⌘Z restores the prior ends exactly, one patch per press. */
      fireEvent.keyDown(window, { key: "z", metaKey: true })
      expect(it.patches[5]?.ops).toEqual([{ op: "replace", shape: { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 }, fromHead: "triangle", toHead: "filled-diamond", dash: true } }])
      fireEvent.keyDown(window, { key: "z", metaKey: true })
      expect(it.patches[6]?.ops).toEqual([{ op: "replace", shape: { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 }, fromHead: "triangle", toHead: "filled-diamond" } }])
      fireEvent.keyDown(window, { key: "z", metaKey: true })
      expect(it.patches[7]?.ops).toEqual([{ op: "replace", shape: { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 }, fromHead: "filled-diamond", toHead: "triangle" } }])
      expect(from().value).toBe("filled-diamond")
      /* A head picked with the keyboard's focus left on its select: ⌘Z,
         pressed where focus stands, undoes that pick (the select keeps its
         letters and arrows, but has no text of its own to undo), and ⌘⇧Z
         puts it back. */
      from().focus()
      expect(document.activeElement).toBe(from())
      fireEvent.change(from(), { target: { value: "diamond" } })
      expect(it.patches[8]?.ops).toEqual([{ op: "set", id: "free", fields: { fromHead: "diamond" } }])
      expect(document.activeElement).toBe(from())
      fireEvent.keyDown(from(), { key: "z", metaKey: true })
      expect(it.patches[9]?.ops).toEqual([{ op: "replace", shape: { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 }, fromHead: "filled-diamond", toHead: "triangle" } }])
      expect(from().value).toBe("filled-diamond")
      fireEvent.keyDown(from(), { key: "z", metaKey: true, shiftKey: true })
      expect(it.patches[10]?.ops).toEqual([{ op: "set", id: "free", fields: { fromHead: "diamond" } }])
      expect(from().value).toBe("diamond")
      /* A bare letter on the select stays the select's: no tool, no editor, no patch. */
      fireEvent.keyDown(from(), { key: "t" })
      expect(it.patches).toHaveLength(11)
      fireEvent.keyDown(from(), { key: "z", metaKey: true })
      expect(from().value).toBe("filled-diamond")
      from().blur()
      /* A selection of several: the differing ends read as mixed, and one choice sets all of them in one patch. */
      view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...dressed, selection: ["free", "l", "fd", "intake"] } })} />)
      expect(island().textContent).toContain("4 selected")
      expect(from().value).toBe("")
      expect(from().options[0]?.textContent).toBe("Mixed")
      expect(dash().getAttribute("aria-pressed")).toBe("mixed")
      fireEvent.change(to(), { target: { value: "diamond" } })
      expect(it.patches[12]?.ops).toEqual([
        { op: "set", id: "free", fields: { toHead: "diamond" } },
        { op: "set", id: "l", fields: { toHead: "diamond" } },
        { op: "set", id: "fd", fields: { toHead: "diamond" } },
      ])
      expect(to().value).toBe("diamond")
      fireEvent.click(dash())
      /* Mixed: the next press dashes every one of them. */
      expect(it.patches[13]?.ops).toEqual([
        { op: "set", id: "free", fields: { dash: true } },
        { op: "set", id: "l", fields: { dash: true } },
        { op: "set", id: "fd", fields: { dash: true } },
      ])
      expect(dash().getAttribute("aria-pressed")).toBe("true")
      fireEvent.click(within(ends()).getByRole("button", { name: "Swap ends" }))
      expect(it.patches[14]?.ops).toEqual([
        { op: "set", id: "free", fields: { fromHead: "diamond", toHead: "filled-diamond" } },
        { op: "set", id: "l", fields: { fromHead: "diamond", toHead: "diamond" } },
        { op: "set", id: "fd", fields: { fromHead: "diamond", toHead: "none" } },
      ])
      /* A box alone shows no Ends control. */
      view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...dressed, selection: ["intake"] } })} />)
      expect(within(island()).queryByRole("group", { name: "Ends" })).toBeNull()
      await Promise.resolve()
    })
  })

  test("the zoom pill reads the camera and offers fit and 1:1; ⇧1 and ⇧0 do the same", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    const percent = view.getByRole("button", { name: "Zoom to 100%" })
    const fitted = Number(percent.getAttribute("data-zoom"))
    expect(fitted).toBeGreaterThan(0)
    expect(fitted).toBeLessThanOrEqual(100)
    fireEvent.click(percent)
    expect(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")).toBe("100")
    fireEvent.click(view.getByRole("button", { name: "Fit the drawing" }))
    expect(Number(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom"))).toBe(fitted)
    fireEvent.keyDown(window, { key: ")", code: "Digit0", shiftKey: true })
    expect(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")).toBe("100")
    fireEvent.keyDown(window, { key: "!", code: "Digit1", shiftKey: true })
    expect(Number(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom"))).toBe(fitted)
    expect(it.patches).toEqual([])
  })

  test("the agent's selection is its own: a dashed outline and its hand-voice signature, never the selection's colour, and no handles", () => {
    const it = world()
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: { ...board, selection: ["intake"], selectedBy: { session: "sess-w1" } } })}
        resolveSession={it.resolveSession}
      />,
    )
    const intake = view.container.querySelector('[data-shape="intake"]')!
    expect(intake.getAttribute("data-selected")).toBe("agent")
    expect(intake.getAttribute("class")).toContain("stroke-board-ink")
    expect(intake.querySelector("[data-ring]")?.getAttribute("stroke-dasharray")).toBe("4 4")
    expect(intake.querySelector("[data-ring]")?.getAttribute("class")).toContain("stroke-board-presence")
    /* The signature is the program that runs the session (h4 'pi · <what>'),
       by its mark; the name is the mark's accessible name and the pill's
       tooltip, never text (Brian, 2026-09-23). */
    const presence = view.container.querySelector('[data-presence="sess-w1"]')!
    /* Ring and label read as one: the label wears the ring's colour, never a state's (BD-40). */
    expect(presence.querySelector(".text-board-presence")).not.toBeNull()
    expect(presence.querySelector(".text-amber, [data-state]")).toBeNull()
    expect(presence.querySelector("svg[data-program-mark='pi']")?.getAttribute("aria-label")).toBe("pi")
    expect(presence.querySelector("[title='pi']")).not.toBeNull()
    expect(presence.textContent).toBe("here")
    expect(view.container.querySelector("[data-handle]")).toBeNull()
    /* The person's own selection wears the selection's halo and its handles. */
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["intake"], selectedBy: "user" } })} resolveSession={it.resolveSession} />)
    expect(view.container.querySelector('[data-shape="intake"] [data-ring]')?.getAttribute("class")).toContain("stroke-board-selection")
    expect(view.container.querySelector("[data-presence]")).toBeNull()
    expect(view.container.querySelectorAll("[data-handle]:not([data-hit])")).toHaveLength(4)
  })

  test("every selected kind wears the selection's halo over its own colour; a multi-selection a dashed box with handles, all in the selection's colour", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...board, selection: ["intake", "note", "free", "scribble"] } })} />)
    expect(view.container.querySelector('[data-shape="intake"]')?.getAttribute("class")).toContain("stroke-board-ink")
    expect(view.container.querySelector('[data-shape="intake"] rect')?.getAttribute("class")).toContain("fill-surface")
    for (const id of ["intake", "note", "free", "scribble"]) {
      expect(view.container.querySelector(`[data-shape="${id}"] [data-ring]`)?.getAttribute("class")).toContain("stroke-board-selection")
    }
    expect(view.container.querySelector("[data-group-box]")?.getAttribute("class")).toContain("stroke-board-selection")
    const handles = [...view.container.querySelectorAll("[data-handle]:not([data-hit])")]
    expect(handles).toHaveLength(4)
    for (const handle of handles) expect(handle.getAttribute("class")).toContain("stroke-board-selection")
  })

  test("a selected accent box keeps its accent stroke and gains the selection's halo (BD-40)", () => {
    const it = world()
    const accented = { ...board, shapes: [{ id: "intake", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "intake", color: "accent" as const }, ...board.shapes.slice(1)], selection: ["intake"] }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: accented })} />)
    const intake = view.container.querySelector('[data-shape="intake"]')!
    expect(intake.getAttribute("data-selected")).toBe("true")
    expect(intake.getAttribute("class")).toContain("stroke-board-accent")
    expect(intake.getAttribute("class")).not.toContain("stroke-board-selection")
    expect(intake.querySelector("[data-ring]")?.getAttribute("class")).toContain("stroke-board-selection")
    expect(intake.querySelector("[data-ring]")?.getAttribute("stroke-dasharray")).toBeNull()
  })

  test("the boards island carried to the window's edge shows the 'new window' zone and leaves for a window under the cursor", () => {
    const it = world()
    const carried: { x: number; y: number; board: string }[] = []
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} onCarryOut={(screen, boardId) => carried.push({ ...screen, board: boardId })} />,
    )
    const island = view.container.querySelector("[data-boards-island]")!
    /* A press that stays under the slop is a press: no zone, no window. */
    fireEvent.pointerDown(island, { button: 0, clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 33, clientY: 22, pointerId: 1 })
    expect(view.container.querySelector("[data-new-window-zone]")).toBeNull()
    fireEvent.pointerUp(window, { clientX: 33, clientY: 22, pointerId: 1 })
    expect(carried).toEqual([])
    /* Carried to within 28px of the right edge: the zone; let go there. */
    fireEvent.pointerDown(island, { button: 0, clientX: 30, clientY: 20, pointerId: 2 })
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300, pointerId: 2 })
    expect(view.container.querySelector("[data-new-window-zone]")).toBeNull()
    fireEvent.pointerMove(window, { clientX: window.innerWidth - 10, clientY: 300, pointerId: 2 })
    expect(view.container.querySelector("[data-new-window-zone]")?.getAttribute("data-new-window-zone")).toBe("right")
    fireEvent.pointerUp(window, { clientX: window.innerWidth - 10, clientY: 300, pointerId: 2 })
    expect(view.container.querySelector("[data-new-window-zone]")).toBeNull()
    expect(carried).toEqual([{ x: window.screenX + window.innerWidth - 10, y: window.screenY + 300, board: "plan" }])
    /* Carried and let go in the middle: nothing leaves. */
    fireEvent.pointerDown(island, { button: 0, clientX: 30, clientY: 20, pointerId: 3 })
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300, pointerId: 3 })
    fireEvent.pointerUp(window, { clientX: 400, clientY: 300, pointerId: 3 })
    expect(carried).toHaveLength(1)
  })

  test("the zoom menu offers Fit · 100% · 50% · 200%", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Zoom menu" }))
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Fit⇧1", "100%⇧0", "50%", "200%"])
    fireEvent.click(view.getByRole("menuitem", { name: /^200%/ }))
    expect(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")).toBe("200")
    expect(view.queryByRole("menuitem", { name: /^50%/ })).toBeNull()
  })

  test("Esc clears the selection and never leaves the pane; an inactive sheet hears no keys", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    /* fireEvent answers false when the key was taken (defaultPrevented). */
    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(false)
    expect(it.patches[0]?.ops).toEqual([{ op: "select", ids: [] }])
    /* Inside a field the bare letter is the field's. */
    const field = document.createElement("input")
    document.body.appendChild(field)
    fireEvent.keyDown(field, { key: "r" })
    expect(view.getByRole("button", { name: "Rectangle" }).getAttribute("aria-pressed")).toBe("false")
    field.remove()
    view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} active={false} />)
    fireEvent.keyDown(window, { key: "r" })
    expect(view.getByRole("button", { name: "Rectangle" }).getAttribute("aria-pressed")).toBe("false")
  })

  test("the chrome is utilities — no stylesheet of its own or second board-close control", () => {
    const here = join(import.meta.dir, "./")
    for (const file of ["BoardCanvas.tsx", "LinkPicker.tsx", "pen.ts", "glance.ts", "apply-ops.ts", "Stage.tsx"]) {
      const source = readFileSync(join(here, file), "utf8")
      expect(source).not.toMatch(/whiteboard__|boards\.css|stage--whiteboard|stage__separator|stage__whiteboard/)
    }
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} />)
    expect(view.queryByRole("button", { name: /^Hide board/ })).toBeNull()
    expect(view.getByLabelText("Board")).toBeTruthy()
  })

  describe("a routed arrow", () => {
    const waypoints = [{ x: 150, y: -60 }, { x: 350, y: -60 }]
    const routedBoard: BoardRecord = {
      name: "routed",
      revision: 2,
      shapes: [
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 60 },
        { id: "mid", kind: "rect", x: 200, y: 0, w: 100, h: 60 },
        { id: "b", kind: "rect", x: 400, y: 0, w: 100, h: 60 },
        { id: "a1", kind: "arrow", from: "a", to: "b", points: waypoints, route: "auto" },
      ],
      selection: ["a1"],
    }
    const arrow = routedBoard.shapes[3] as Extract<BoardRecord["shapes"][number], { kind: "arrow" }>
    /* The canvas fits the drawing to the unmeasured viewport on its first
       paint; the same camera maps a board point to the pointer's. */
    const camera = fitCamera(routedBoard.shapes, { width: 800, height: 600 })
    const onScreen = (point: { x: number; y: number }) => ({
      x: point.x * camera.scale + camera.x,
      y: point.y * camera.scale + camera.y,
    })

    test("is drawn as the route every renderer draws, with one handle per waypoint", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: routedBoard })} />)
      const svg = view.getByRole("img", { name: "routed" })

      const ends = arrowEnds(arrow, new Map(routedBoard.shapes.map((shape) => [shape.id, shape])))!
      const drawn = renderedArrowRoute(arrow, ends.from, ends.to)
      expect(svg.querySelector('[data-shape="a1"] polyline')?.getAttribute("points")).toBe(
        drawn.map((point) => `${point.x},${point.y}`).join(" "),
      )

      const handles = Array.from(svg.querySelectorAll("[data-waypoint]:not([data-hit])"))
      expect(handles.map((handle) => handle.getAttribute("data-waypoint"))).toEqual(["0", "1"])
      const half = Number(handles[0]!.getAttribute("width")) / 2
      expect(Number(handles[0]!.getAttribute("x")) + half).toBeCloseTo(waypoints[0]!.x, 6)
      expect(Number(handles[1]!.getAttribute("y")) + half).toBeCloseTo(waypoints[1]!.y, 6)
    })

    test("hands its route to the person when a waypoint is dragged, and wears no handles mid-gesture", async () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: routedBoard })} />)
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      const svg = view.getByRole("img", { name: "routed" })
      const handle = svg.querySelector('[data-waypoint="0"]')!

      const from = onScreen(waypoints[0]!)
      const to = onScreen({ x: 150, y: -140 })
      fireEvent.pointerDown(handle, { clientX: from.x, clientY: from.y, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: to.x, clientY: to.y, pointerId: 1 })
      /* The handles stand down while the hand is drawing; the arrow is
         drawn as itself, solid, on its new route until the up (BD-06). */
      expect(svg.querySelector("[data-waypoint]")).toBeNull()
      expect(svg.querySelector("[data-preview]")).toBeNull()
      const shaft = svg.querySelector('[data-shape="a1"] > polyline:not([data-arrowhead])')!
      expect(shaft.hasAttribute("stroke-dasharray") || svg.querySelector('[data-shape="a1"]')!.hasAttribute("stroke-dasharray")).toBe(false)
      /* The curve through the moved waypoint: the route the up will set. */
      const moved = { ...arrow, points: [{ x: 150, y: -140 }, waypoints[1]!], route: "hand" as const }
      const movedEnds = arrowEnds(moved, new Map(routedBoard.shapes.map((shape) => [shape.id, shape])))!
      const curve = renderedArrowRoute(moved, movedEnds.from, movedEnds.to)
      const drawn = shaft.getAttribute("points")!.split(" ").map((pair) => pair.split(",").map(Number))
      expect(drawn).toHaveLength(curve.length)
      drawn.forEach(([x, y], index) => {
        expect(x!).toBeCloseTo(curve[index]!.x, 6)
        expect(y!).toBeCloseTo(curve[index]!.y, 6)
      })
      fireEvent.pointerUp(svg, { clientX: to.x, clientY: to.y, pointerId: 1 })
      await Promise.resolve()

      expect(it.patches).toHaveLength(1)
      const op = it.patches[0]!.ops[0] as unknown as {
        op: string
        id: string
        fields: { points: { x: number; y: number }[]; route: string }
      }
      expect(op.op).toBe("set")
      expect(op.id).toBe("a1")
      expect(op.fields.route).toBe("hand")
      expect(op.fields.points[0]!.x).toBeCloseTo(150, 6)
      expect(op.fields.points[0]!.y).toBeCloseTo(-140, 6)
      expect(op.fields.points[1]).toEqual(waypoints[1]!)
    })

    test("wears no waypoint handles when it is not the only shape selected", () => {
      const it = world()
      const view = render(
        <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...routedBoard, selection: ["a1", "mid"] } })} />,
      )
      expect(view.container.querySelector("[data-waypoint]")).toBeNull()
      /* The group's own four corners still stand. */
      expect(view.container.querySelectorAll("[data-handle]:not([data-hit])")).toHaveLength(4)
    })
  })
  /* WB-04-1b: the card on the canvas. Its store arrived with WB-04-1a; here
     the drawing catches up — drawn, hit, moved, connected, removed, undone
     through the ops every shape already has. */
  /* DK-04: a file card — the agent's direction of pointing. Simpler than an
     evidence card on purpose: a tab with a name, and a path only when the
     name alone would not say which file. */
  describe("a file card", () => {
    const card: BoardRecord["shapes"][number] = {
      id: "fc",
      kind: "file",
      x: 0,
      y: 0,
      w: 220,
      /* The drop's own height for a card naming a whole file: room for the
         head and no more, which is what keeps it the simpler card. */
      h: 40,
      source: { machine: "devbox", root: "tend", path: "apps/dashboard/lib/notification-center/focus.ts" },
    }
    const drawn = (shapes: BoardRecord["shapes"]): BoardRecord => ({ name: "files", revision: 1, shapes })

    test("is drawn as a card standing on its own — four rounded corners, the file's own name, no range and no revision", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn([card]) })} />)
      const svg = view.getByRole("img", { name: "files" })
      const shape = svg.querySelector('[data-shape="fc"]')!
      expect(shape.getAttribute("data-kind")).toBe("file")
      /* A card, not a tab: rounded on all four corners (Brian rejected the
         file-explorer silhouette — a thing on a whiteboard is a card). */
      const face = shape.querySelector("rect.fill-surface")!
      expect(face.getAttribute("rx")).toBe("8")
      expect(shape.querySelector("path.fill-surface")).toBeNull()
      expect(shape.querySelector("[data-file-card-name]")!.textContent).toBe("focus.ts")
      /* At the drop's own height the card says the file and nothing else —
         no lines, because it points at none, and no room for the source. */
      expect(shape.querySelector("[data-file-card-lines]")).toBeNull()
      expect(shape.querySelector("[data-file-card-where]")).toBeNull()
      expect(svg.textContent).not.toContain("127")

      /* Given room, it says where it came from. */
      const taller = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ other: drawn([{ ...card, h: 72 }]) })} />)
      expect(taller.container.querySelector('[data-shape="fc"] [data-file-card-where]')!.textContent).toContain("devbox")
    })

    test("two checkouts of the same relative path are told apart, and a card too small to say so carries its whole identity in its title", () => {
      const it = world()
      /* The same file name, the same relative path, two roots — an ordinary
         pair of worktrees, and both valid sources. */
      const a = { ...card, id: "a", h: 72, source: { machine: "local", root: "checkout-a", path: "src/index.ts" } }
      const b = { ...card, id: "b", h: 72, x: 300, source: { machine: "local", root: "checkout-b", path: "src/index.ts" } }
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn([a, b]) })} />)
      const where = (id: string) => view.container.querySelector(`[data-shape="${id}"] [data-file-card-where]`)?.textContent ?? null
      expect(view.container.querySelector('[data-shape="a"] [data-file-card-name]')!.textContent).toBe("index.ts")
      /* Where it came from is what tells them apart, and the card says it as
         a matter of course rather than only when it must. */
      expect(where("a")).toBe("local · checkout-a/src")
      expect(where("b")).toBe("local · checkout-b/src")

      /* A card with no room for that line still names itself whole on
         hover: two cards of one name always differ somewhere in the title. */
      const small = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ other: drawn([{ ...a, h: 40 }, { ...b, h: 40 }]) })} />)
      expect(small.container.querySelector('[data-shape="a"] [data-file-card-where]')).toBeNull()
      const titleOf = (id: string) => small.container.querySelector(`[data-shape="${id}"] title`)?.textContent ?? null
      expect(titleOf("a")).toBe("local · checkout-a/src/index.ts")
      expect(titleOf("b")).toBe("local · checkout-b/src/index.ts")
      expect(titleOf("a")).not.toBe(titleOf("b"))
    })

    test("truncation never eats the part that tells two checkouts apart: what differs is at the head, and the whole source is on the card besides", () => {
      const it = world()
      /* The reviewer's case: an ordinary 210px card, and a path long enough
         that the line cannot print whole. */
      const deep = "packages/renderer/src/boards/index.ts"
      const a = { ...card, id: "a", h: 72, w: 210, source: { machine: "local", root: "checkout-a", path: deep } }
      const b = { ...card, id: "b", h: 72, w: 210, x: 300, source: { machine: "local", root: "checkout-b", path: deep } }
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn([a, b]) })} />)
      const where = (id: string) => view.container.querySelector(`[data-shape="${id}"] [data-file-card-where]`)!.textContent!
      /* Cut from the tail, so the machine and the root — which is where two
         checkouts differ — survive. */
      expect(where("a")).toContain("checkout-a")
      expect(where("b")).toContain("checkout-b")
      expect(where("a")).not.toBe(where("b"))
      /* And the whole source, however narrow the card. */
      const titleOf = (id: string) => view.container.querySelector(`[data-shape="${id}"] title`)!.textContent
      expect(titleOf("a")).toBe(`local · checkout-a/${deep}`)
      expect(titleOf("b")).toBe(`local · checkout-b/${deep}`)
    })

    test("an arrow at a file card stops at its edge, and the card moves and is selected like any other shape", () => {
      const it = world()
      const linked = drawn([
        { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
        { ...card, x: 300, y: 0 },
        { id: "a-fc", kind: "arrow", from: "intake", to: "fc" },
      ])
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: linked })} />)
      const line = view.container.querySelector('[data-shape="a-fc"] line')
      expect(line).not.toBeNull()
      /* It stops before the card's left edge (300), not at its centre. */
      expect(Number(line!.getAttribute("x2"))).toBeLessThan(310)
    })
  })

  /* DK-04: a card arrives by being dragged onto the board, or — for a hand
     that cannot cross a rail with a drag — by a verb that asks for one. */
  describe("a card carried in from a desk", () => {
    /* One shape, so the camera has an extent to fit: a board with nothing
       on it has no bounds and no scale to map a drop through. */
    const empty: BoardRecord = { name: "files", revision: 1, shapes: [{ id: "seed", kind: "rect", x: 0, y: 0, w: 100, h: 40 }] }
    const fileCard = { source: { machine: "devbox", root: "tend", path: "apps/focus.ts" } }
    /* happy-dom's drag events carry neither a DataTransfer nor pointer
       coordinates, so both are hung on a plain event by hand. */
    const transfer = (types: readonly string[], data: Record<string, string>) => ({
      types,
      getData: (type: string) => data[type] ?? "",
      setData: () => {},
      dropEffect: "none",
      effectAllowed: "none",
    })
    const drag = (kind: string, types: readonly string[], data: Record<string, string> = {}, at = { x: 100, y: 100 }) => {
      /* The window's own constructor, not the global: an event built from
         Node's is refused by happy-dom's `dispatchEvent`. */
      const event = new window.Event(kind, { bubbles: true, cancelable: true })
      Object.assign(event, { clientX: at.x, clientY: at.y, dataTransfer: transfer(types, data) })
      return event
    }

    test("the footprint shows where it would land BEFORE the release, from the drag's type alone", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} />)
      const svg = view.getByRole("img", { name: "files" })
      expect(view.container.querySelector("[data-board-drop-footprint]")).toBeNull()

      fireEvent(svg, drag("dragover", [BOARD_CARD_DRAG_TYPE, cardKindType("file")]))
      const footprint = view.container.querySelector("[data-board-drop-footprint]")!
      expect(footprint.getAttribute("data-board-drop-footprint")).toBe("file")
      expect(footprint.getAttribute("width")).toBe(String(CARD_DROP_BOX.file.w))

      /* And it goes when the drag leaves. */
      fireEvent.dragLeave(svg)
      expect(view.container.querySelector("[data-board-drop-footprint]")).toBeNull()
    })

    test("a drop writes the card the desk carried; anything else dropped on a board is not a card", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} />)
      const svg = view.getByRole("img", { name: "files" })

      /* A file from the desktop, a link, a selection from another app. */
      fireEvent(svg, drag("drop", ["text/plain"], { "text/plain": "hello" }))
      expect(it.patches).toHaveLength(0)

      fireEvent(svg, drag("drop", [BOARD_CARD_DRAG_TYPE], { [BOARD_CARD_DRAG_TYPE]: JSON.stringify(fileCard) }))
      expect(it.patches).toHaveLength(1)
      const op = it.patches[0]!.ops[0]!
      expect(op.op).toBe("add")
      const shape = (op as { shape: BoardRecord["shapes"][number] }).shape
      expect(shape.kind).toBe("file")
      if (shape.kind !== "file") throw new Error("unreachable")
      expect(shape.source).toEqual(fileCard.source)
    })

    test("a malformed card is refused rather than guessed at", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} />)
      const svg = view.getByRole("img", { name: "files" })
      const bads = [
        "not json",
        "{}",
        JSON.stringify({ source: { machine: "devbox", root: "tend" } }),
        /* A revision speaks for lines, so it cannot arrive without them. */
        JSON.stringify({ ...fileCard, revision: "a".repeat(64) }),
        JSON.stringify({ ...fileCard, range: { from: 9, to: 4 } }),
      ]
      for (const bad of bads) {
        fireEvent(svg, drag("drop", [BOARD_CARD_DRAG_TYPE], { [BOARD_CARD_DRAG_TYPE]: bad }))
      }
      expect(it.patches).toHaveLength(0)
    })

    test("pressing a card opens what it names — the file, and its lines where it has them", () => {
      const it = world()
      const opened: unknown[] = []
      const drawn: BoardRecord = {
        name: "files",
        revision: 1,
        shapes: [
          { id: "fc", kind: "file", x: 0, y: 0, w: 200, h: 40, source: fileCard.source },
          {
            id: "ev",
            kind: "file",
            x: 0,
            y: 100,
            w: 250,
            h: 72,
            source: fileCard.source,
            range: { from: 12, to: 40 },
            revision: "a".repeat(64),
          },
        ],
      }
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn })} onOpenCard={(card) => opened.push(card)} />)
      /* The open is read at a still release, through the sheet's own
         pointer path — the sheet takes the pointer at the press, so a click
         on the face would never reach the card in a browser. The fitted
         camera maps a board point to the screen. */
      const fc = view.container.querySelector('[data-shape="fc"]')!
      const sheet = view.container.querySelector("svg")!
      const camera = fitCamera(drawn.shapes, { width: 800, height: 600 })
      const onScreen = (point: { x: number; y: number }) => ({ x: point.x * camera.scale + camera.x, y: point.y * camera.scale + camera.y })
      const captured: number[] = []
      sheet.setPointerCapture = (id) => {
        captured.push(id)
      }
      press(fc, onScreen({ x: 100, y: 20 }))
      expect(opened).toEqual([fileCard.source])
      expect(captured).toEqual([1])
      expect(it.patches).toEqual([])
      press(view.container.querySelector('[data-shape="ev"]')!, onScreen({ x: 125, y: 136 }))
      /* The press hands back where to look, never the revision: that is a
         fact about the card, not a place in the file. */
      expect(opened[1]).toEqual({ ...fileCard.source, range: { from: 12, to: 40 } })

      /* A card is still an ordinary shape under the hand (DK-04): a press
         that travels moves it, and a shift press picks it — neither opens. */
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      const from = onScreen({ x: 100, y: 20 })
      const to = onScreen({ x: 150, y: 20 })
      fireEvent.pointerDown(fc, { clientX: from.x, clientY: from.y, button: 0, pointerId: 1 })
      fireEvent.pointerMove(sheet, { clientX: to.x, clientY: to.y, pointerId: 1 })
      fireEvent.pointerUp(sheet, { clientX: to.x, clientY: to.y, pointerId: 1 })
      expect(it.patches).toHaveLength(1)
      const moved = it.patches[0]?.ops[0] as { op: string; id: string; fields: { x: number; y: number } }
      expect([moved.op, moved.id, Math.round(moved.fields.x), Math.round(moved.fields.y)]).toEqual(["set", "fc", 50, 0])
      /* The move redrew the card; press the card as it stands now. */
      press(view.container.querySelector('[data-shape="fc"]')!, onScreen({ x: 150, y: 20 }), true)
      expect(it.patches[1]?.ops).toEqual([{ op: "select", ids: ["fc"] }])
      expect(opened).toHaveLength(2)
      /* A finger's tap in Smart draw reports a move or two under the click
         slop: still a still press, so it opens the card as a mouse's does
         (one reading of "still", the pen's). */
      fireEvent.click(view.getByRole("button", { name: "Smart draw" }))
      const tapAt = onScreen({ x: 150, y: 20 })
      fireEvent.pointerDown(sheet, { clientX: tapAt.x, clientY: tapAt.y, button: 0, buttons: 1, pointerId: 3, pointerType: "touch" })
      fireEvent.pointerMove(sheet, { clientX: tapAt.x + 1, clientY: tapAt.y + 1, pointerId: 3, pointerType: "touch", buttons: 1 })
      fireEvent.pointerUp(sheet, { clientX: tapAt.x + 1, clientY: tapAt.y + 1, pointerId: 3, pointerType: "touch", buttons: 0 })
      expect(opened).toHaveLength(3)
      expect(it.patches.flatMap((patch) => patch.ops).filter((op) => op.op === "add")).toEqual([])

      /* Without a host to open into, a card is an ordinary shape. */
      const inert = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ other: drawn })} />)
      expect(inert.container.querySelector('[data-shape="fc"]')!.getAttribute("role")).toBeNull()
    })

    test("a card asked for by a verb lands where the eye is, once per nonce", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} place={{ card: fileCard, nonce: 1 }} />)
      expect(it.patches).toHaveLength(1)
      /* The same nonce again asks for nothing more. */
      view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} place={{ card: fileCard, nonce: 1 }} />)
      expect(it.patches).toHaveLength(1)
      view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: empty })} place={{ card: fileCard, nonce: 2 }} />)
      expect(it.patches).toHaveLength(2)
    })

    /* DK-12: a card the desk cannot open is drawn as one. It still names its
       file and lines — that is the useful half, and pointing at a file on
       another branch is a fine thing to do — it just stops looking like
       something that opens. The board works none of this out: it draws the
       answer the desk gives it, per card. */
    test("a card the desk cannot open is drawn as one, and says which kind of cannot", () => {
      const it = world()
      const drawn: BoardRecord = {
        revision: 1,
        shapes: [{ id: "ev", kind: "file", x: 0, y: 0, w: 250, h: 72, source: fileCard.source, range: { from: 12, to: 40 } }],
      }
      const view = render(
        <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn })} onOpenCard={() => {}} reachOf={() => "gone"} />,
      )
      const card = view.container.querySelector('[data-file-card="ev"]')
      expect(card?.getAttribute("data-file-card-reach")).toBe("gone")
      /* The reason leads the source line and the source stays after it:
         which checkout a card meant is still worth reading. */
      const where = card?.querySelector("[data-file-card-where]")?.textContent ?? ""
      expect(where).toContain("not on disk")
      /* And the label says why, for a hand that cannot see the dashes. */
      expect(view.container.querySelector('[aria-label*="not on disk"]')).not.toBeNull()
    })

    test("with no answer from the desk a card is drawn as reachable — a board decides nothing and reads nothing", () => {
      const it = world()
      const drawn: BoardRecord = {
        revision: 1,
        shapes: [{ id: "ev", kind: "file", x: 0, y: 0, w: 250, h: 72, source: fileCard.source }],
      }
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: drawn })} onOpenCard={() => {}} />)
      expect(view.container.querySelector('[data-file-card="ev"]')?.getAttribute("data-file-card-reach")).toBeNull()
      expect(view.container.querySelector('[aria-label^="Open "]')).not.toBeNull()
    })
  })

  describe("a card that points at lines", () => {
    const card: BoardRecord["shapes"][number] = {
      id: "ev",
      kind: "file",
      x: 200,
      y: 0,
      w: 300,
      h: 120,
      source: { machine: "devbox", root: "tend", path: "src/focus.ts" },
      range: { from: 127, to: 130 },
      revision: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
    }
    const pinned: BoardRecord = {
      name: "pinned",
      revision: 3,
      shapes: [
        { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
        card,
        { id: "a-ev", kind: "arrow", from: "intake", to: "ev", text: "the gate" },
      ],
    }
    const camera = fitCamera(pinned.shapes, { width: 800, height: 600 })
    const onScreen = (at: { x: number; y: number }) => ({ x: camera.x + at.x * camera.scale, y: camera.y + at.y * camera.scale })

    test("leads with the file's NAME and the lines it points at, the machine and directories quiet beneath — never the revision", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: pinned })} />)
      const svg = view.getByRole("img", { name: "pinned" })
      const shape = svg.querySelector('[data-shape="ev"]')!
      expect(shape.getAttribute("data-kind")).toBe("file")
      expect(shape.querySelector("rect")?.getAttribute("width")).toBe("300")
      /* The name first — a path trimmed from the front used to eat the very
         thing a reader looks for. */
      const title = shape.querySelector("[data-file-card-name]")!
      expect(title.textContent).toBe("focus.ts")
      expect(title.getAttribute("class")).toContain("font-mono")
      /* And the lines beside it, never trimmed. */
      expect(shape.querySelector("[data-file-card-lines]")!.textContent).toBe("lines 127–130")
      expect(shape.querySelector("[data-file-card-where]")!.textContent).toBe("devbox · tend/src")
      /* The hand is the agent's voice alone; a card is a fact. */
      expect(shape.querySelector(".font-hand")).toBeNull()
      /* The revision is a fact to compare, not a thing to read: it is the
         daemon's business and the card prints none of it. */
      expect(svg.textContent).not.toContain("a1b2c3")

      /* Too short for a body: the head alone, and the name still whole. */
      const short: BoardRecord = {
        ...pinned,
        shapes: [{ ...card, h: 24, w: 200, source: { ...card.source, path: "apps/dashboard/lib/notification-center/focus.ts" } }],
      }
      const shortView = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ other: short })} />)
      expect(shortView.container.querySelector('[data-shape="ev"] [data-file-card-name]')?.textContent).toBe("focus.ts")
      expect(shortView.container.querySelector('[data-shape="ev"] [data-file-card-lines]')?.textContent).toBe("lines 127–130")
      expect(shortView.container.querySelector('[data-shape="ev"] [data-file-card-where]')).toBeNull()
    })

    test("an arrow at a card stops at its edge like at a box", () => {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: pinned })} />)
      const line = view.container.querySelector('[data-shape="a-ev"] line')
      expect(line).not.toBeNull()
      expect(Number(line!.getAttribute("x2"))).toBeLessThan(Number(onScreen({ x: 210, y: 0 }).x))
    })

  })

  /* BD-05: a drag re-renders what moved, not the whole board. */
  describe("a drag paints what moved", () => {
    /** Ninety-six shapes: eight copies of a dozen — labelled boxes, arrows
     *  with and without a label, a line, a text, a path — on a grid. */
    const many = (): BoardShape[] =>
      Array.from({ length: 8 }, (_, copy) => {
        const x = (copy % 4) * 800
        const y = Math.floor(copy / 4) * 500
        const id = (name: string) => `${name}${copy}`
        return [
          { id: id("intake"), kind: "rect", x, y, w: 160, h: 56, text: "intake\nparse the feed" },
          { id: id("rank"), kind: "rect", x: x + 260, y, w: 160, h: 56, text: "rank\nby project" },
          { id: id("deliver"), kind: "ellipse", x: x + 520, y: y - 12, w: 180, h: 80, text: "deliver\ntop bar" },
          { id: id("a1"), kind: "arrow", from: id("intake"), to: id("rank"), text: "then" },
          { id: id("a2"), kind: "arrow", from: id("rank"), to: id("deliver") },
          { id: id("worker"), kind: "rect", x: x + 260, y: y + 140, w: 160, h: 56, text: "rank worker" },
          { id: id("a3"), kind: "arrow", from: id("rank"), to: id("worker") },
          { id: id("note"), kind: "text", x, y: y + 160, text: "model: sol, thinking high" },
          { id: id("gate"), kind: "diamond", x, y: y + 240, w: 160, h: 80, text: "green?" },
          { id: id("gate-line"), kind: "line", from: id("gate"), to: id("worker") },
          { id: id("scribble"), kind: "path", points: [{ x: x + 520, y: y + 200 }, { x: x + 580, y: y + 180 }, { x: x + 640, y: y + 214 }] },
          { id: id("old"), kind: "rect", x: x + 520, y: y + 240, w: 160, h: 56, text: "first reviewer" },
        ] satisfies BoardShape[]
      }).flat()

    /** The 96-shape board on a camera at 1:1, each shape's paints counted. */
    const counted = () => {
      const it = world()
      const painted = new Map<string, number>()
      const view = render(
        <BoardCanvas {...CANVAS_TEST_PROPS}
          client={it.client}
          session={session({ plan: { name: "many", revision: 1, shapes: many(), selection: [] } })}
          initialCamera={{ x: 0, y: 0, scale: 1 }}
          onShapePainted={(id) => painted.set(id, (painted.get(id) ?? 0) + 1)}
        />,
      )
      return { view, svg: view.getByRole("img", { name: "many" }), painted }
    }

    test("on a 96-shape board, fifty pointermoves of a one-box drag paint no shape but the moved one and the arrow anchored to it", () => {
      const { svg, painted } = counted()
      expect(svg.querySelectorAll("[data-shape]")).toHaveLength(96)
      expect(painted.size).toBe(96)
      /* The press picks intake0 and the first move past the slop starts the
         move; the fifty moves after that are the drag. Its arrow "then"
         (a10) follows it (BD-06); nothing else is painted. */
      fireEvent.pointerDown(svg, { clientX: 80, clientY: 28, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: 90, clientY: 28, pointerId: 1, metaKey: true })
      expect(Number(svg.querySelector('[data-shape="intake0"] rect')?.getAttribute("x"))).toBe(10)
      painted.clear()
      for (let step = 1; step <= 50; step += 1) fireEvent.pointerMove(svg, { clientX: 90 + step * 2, clientY: 28 + step, pointerId: 1, metaKey: true })
      expect(Number(svg.querySelector('[data-shape="intake0"] rect')?.getAttribute("x"))).toBe(110)
      expect([...painted.keys()].sort()).toEqual(["a10", "intake0"])
      expect(painted.get("intake0")).toBe(50)
      expect(painted.get("a10")).toBe(50)
      fireEvent.pointerUp(svg, { clientX: 190, clientY: 78, pointerId: 1, metaKey: true })
    })

    /** The counted board and a pinch: two fingers down, the second walked
     *  200 px away over twenty moves (three times their span), both lifted. */
    const pinched = () => {
      const { view, svg, painted } = counted()
      const finger = (pointerId: number, at: { x: number; y: number }) => ({ clientX: at.x, clientY: at.y, pointerId, pointerType: "touch", buttons: 1 })
      const pinch = () => {
        fireEvent.pointerDown(svg, { ...finger(7, { x: 300, y: 300 }), button: 0 })
        fireEvent.pointerDown(svg, { ...finger(8, { x: 400, y: 300 }), button: 0 })
        painted.clear()
        for (let step = 1; step <= 20; step += 1) fireEvent.pointerMove(svg, finger(8, { x: 400 + step * 10, y: 300 }))
        fireEvent.pointerUp(svg, { ...finger(8, { x: 600, y: 300 }), buttons: 0 })
        fireEvent.pointerUp(svg, { ...finger(7, { x: 300, y: 300 }), buttons: 0 })
        expect(view.container.querySelector("[data-zoom]")?.getAttribute("data-zoom")).toBe("300")
      }
      return { svg, painted, pinch }
    }

    test("on a 96-shape board, a two-finger pinch of twenty moves zooms the board and paints no shape", () => {
      const { painted, pinch } = pinched()
      pinch()
      expect(painted.size).toBe(0)
    })

    test("with one shape selected, a pinch paints that shape alone, once per move, for its ring", () => {
      const { svg, painted, pinch } = pinched()
      fireEvent.pointerDown(svg, { clientX: 80, clientY: 28, button: 0, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: 80, clientY: 28, pointerId: 1 })
      expect(svg.querySelector('[data-shape="intake0"]')?.getAttribute("data-selected")).toBe("true")
      pinch()
      expect([...painted.keys()]).toEqual(["intake0"])
      expect(painted.get("intake0")).toBe(20)
    })
  })
})

/* UX-20's general case on the board: on the phone every kit Menu is a sheet
   portaled to the body, past the canvas's own `floatingRef` — so a finger on
   one of its rows must not read as a press outside the menu (use-dismiss's
   sheet rule), or the row leaves before its click lands. */
describe("the phone's sheets (UX-20)", () => {
  afterEach(() => setScreenWidth(1440))
  /* A finger on a row: the pointer lands (what use-dismiss hears, in the
     capture phase) and then the tap's click follows. */
  const tap = (element: Element) => {
    fireEvent.pointerDown(element, { pointerType: "touch", isPrimary: true })
    fireEvent.click(element)
  }
  const sheet = () => document.querySelector("[data-menu-sheet]") as HTMLElement | null

  test("a tap on the Board sheet's Rename row opens the name field, instead of dismissing the sheet", () => {
    setScreenWidth(390)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} companion="phone" />)
    fireEvent.click(view.getByRole("button", { name: "Board menu · rollout" }))
    const rows = sheet()
    expect(rows).not.toBeNull()
    expect(view.container.contains(rows)).toBe(false)
    expect(rows!.getAttribute("aria-label")).toBe("Board")
    tap(within(rows!).getByRole("menuitem", { name: "Rename" }))
    expect((view.getByRole("textbox", { name: "Board name" }) as HTMLInputElement).value).toBe("rollout")
    expect(sheet()).toBeNull()
  })

  test("a tap on the Zoom sheet's 200% row zooms, instead of dismissing the sheet", () => {
    setScreenWidth(390)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: board })} companion="phone" />)
    fireEvent.click(view.getByRole("button", { name: "Zoom menu" }))
    const rows = sheet()
    expect(rows).not.toBeNull()
    expect(view.container.contains(rows)).toBe(false)
    expect(rows!.getAttribute("aria-label")).toBe("Zoom")
    tap(within(rows!).getByRole("menuitem", { name: "200%" }))
    expect(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")).toBe("200")
    expect(sheet()).toBeNull()
  })
})

/* BD-06: a move, a resize and a group scale are drawn as the shapes
   themselves, solid, at the live geometry; every line anchored to them
   ends on their edge each frame, and an auto-routed arrow attached to them
   re-routes at most once a frame. Creation previews stay dashed. */
describe("moving and resizing show the real shape, and its arrows follow (BD-06)", () => {
  type Line = Extract<BoardShape, { kind: "arrow" | "line" }>
  /* intake → rank by a plain arrow; intake → deliver by a routed one that
     bends round "block"; far → further by a routed one, round "stone", that
     nothing here moves. */
  const live = (selection: string[] = []): BoardRecord =>
    routeBoard({
      name: "live",
      revision: 2,
      shapes: [
        { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
        { id: "rank", kind: "rect", x: 300, y: 0, w: 100, h: 40, text: "rank" },
        { id: "deliver", kind: "rect", x: 300, y: 200, w: 100, h: 40, text: "deliver" },
        { id: "block", kind: "rect", x: 170, y: 90, w: 60, h: 60 },
        { id: "far", kind: "rect", x: 700, y: 400, w: 100, h: 40 },
        { id: "stone", kind: "rect", x: 730, y: 490, w: 40, h: 40 },
        { id: "further", kind: "rect", x: 700, y: 600, w: 100, h: 40 },
        { id: "a1", kind: "arrow", from: "intake", to: "rank", text: "then" },
        { id: "r1", kind: "arrow", from: "intake", to: "deliver", route: "auto" },
        { id: "r2", kind: "arrow", from: "far", to: "further", route: "auto" },
      ],
      selection,
    })
  /** The frames the live drag waits on, played by hand. */
  const framesByHand = () => {
    const waiting: (() => void)[] = []
    const frames = (callback: () => void) => {
      waiting.push(callback)
      return () => {
        const at = waiting.indexOf(callback)
        if (at >= 0) waiting.splice(at, 1)
      }
    }
    const play = () => {
      const due = waiting.splice(0)
      act(() => {
        for (const callback of due) callback()
      })
    }
    return { frames, play }
  }
  /** The board at 1:1, so a client point is a board point; each arrow the
   *  canvas routes is counted by id. */
  const mount = (record: BoardRecord) => {
    const it = world()
    const hand = framesByHand()
    const routed: string[] = []
    const counting = (arrow: Line, shapes: readonly BoardShape[]) => {
      routed.push(arrow.id)
      return routeArrow(arrow, shapes)
    }
    const view = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session({ plan: record })}
        initialCamera={{ x: 0, y: 0, scale: 1 }}
        liveFrames={hand.frames}
        routeArrow={counting}
      />,
    )
    return { ...it, view, svg: view.getByRole("img", { name: "live" }), routed, play: hand.play }
  }
  const rectOf = (svg: Element, id: string) => {
    const rect = svg.querySelector(`[data-shape="${id}"] rect`)!
    return { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")), w: Number(rect.getAttribute("width")), h: Number(rect.getAttribute("height")) }
  }
  /** Whether the element or anything in it is drawn dashed. */
  const dashed = (element: Element): boolean =>
    element.hasAttribute("stroke-dasharray") || element.querySelector("[stroke-dasharray]") !== null
  /** The two ends of an arrow as drawn. */
  const drawnEnds = (svg: Element, id: string) => {
    const group = svg.querySelector(`[data-shape="${id}"]`)!
    const line = group.querySelector(":scope > line")
    if (line !== null) {
      return { from: { x: Number(line.getAttribute("x1")), y: Number(line.getAttribute("y1")) }, to: { x: Number(line.getAttribute("x2")), y: Number(line.getAttribute("y2")) } }
    }
    const points = group.querySelector(":scope > polyline")!.getAttribute("points")!.split(" ").map((pair) => pair.split(",").map(Number))
    return { from: { x: points[0]![0]!, y: points[0]![1]! }, to: { x: points.at(-1)![0]!, y: points.at(-1)![1]! } }
  }
  /** Whether a point lies on a box's outline. */
  const onEdge = (point: { x: number; y: number }, box: { x: number; y: number; w: number; h: number }): boolean => {
    const within = (value: number, from: number, to: number) => value >= from - 1e-6 && value <= to + 1e-6
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
    return (
      ((near(point.x, box.x) || near(point.x, box.x + box.w)) && within(point.y, box.y, box.y + box.h)) ||
      ((near(point.y, box.y) || near(point.y, box.y + box.h)) && within(point.x, box.x, box.x + box.w))
    )
  }
  /** An arrow's shaft as drawn: a line's two ends, or a polyline's points. */
  const polylineOf = (svg: Element, id: string) => {
    const { from, to } = drawnEnds(svg, id)
    const shaft = svg.querySelector(`[data-shape="${id}"] > polyline:not([data-arrowhead])`)
    return shaft === null ? `${from.x},${from.y} ${to.x},${to.y}` : shaft.getAttribute("points")
  }
  const drawnRoute = (arrow: Line, shapes: readonly BoardShape[]) => {
    const byId = new Map(shapes.map((shape) => [shape.id, shape]))
    const points = routeArrow(arrow, shapes)
    const placed = { ...arrow, ...(points === undefined ? {} : { points }) } as Line
    const ends = arrowEnds(placed, byId)!
    return renderedArrowRoute(placed, ends.from, ends.to).map((point) => `${point.x},${point.y}`).join(" ")
  }
  const shapesWith = (record: BoardRecord, moved: Record<string, Partial<{ x: number; y: number; w: number; h: number }>>): BoardShape[] =>
    record.shapes.map((shape) => (moved[shape.id] === undefined ? shape : ({ ...shape, ...moved[shape.id] } as BoardShape)))

  test("mid-drag, the moved box is itself — solid, at the new x — and the arrow anchored to it ends on its edge", () => {
    const { svg, patches } = mount(live())
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 20, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 90, clientY: 50, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 130, clientY: 80, buttons: 1, pointerId: 1 })
    /* No pointerup: the drag stands. */
    expect(patches).toEqual([])
    expect(svg.querySelector("[data-preview]")).toBeNull()
    const intake = svg.querySelector('[data-shape="intake"]')!
    expect(dashed(intake)).toBe(false)
    expect(rectOf(svg, "intake")).toEqual({ x: 80, y: 60, w: 100, h: 40 })
    const ends = drawnEnds(svg, "a1")
    expect(onEdge(ends.from, { x: 80, y: 60, w: 100, h: 40 })).toBe(true)
    expect(onEdge(ends.to, { x: 300, y: 0, w: 100, h: 40 })).toBe(true)
    expect(ends.from.x).toBe(180)
  })

  test("the same holds for a corner resize", () => {
    const { svg, patches } = mount(live(["intake"]))
    const se = svg.querySelector('[data-handle="se"]:not([data-hit])')!
    fireEvent.pointerDown(se, { clientX: 100, clientY: 40, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 150, clientY: 80, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 160, clientY: 100, buttons: 1, pointerId: 1 })
    expect(patches).toEqual([])
    expect(svg.querySelector("[data-preview]")).toBeNull()
    expect(dashed(svg.querySelector('[data-shape="intake"]')!)).toBe(false)
    expect(rectOf(svg, "intake")).toEqual({ x: 0, y: 0, w: 160, h: 100 })
    const ends = drawnEnds(svg, "a1")
    expect(onEdge(ends.from, { x: 0, y: 0, w: 160, h: 100 })).toBe(true)
    expect(ends.from.x).toBe(160)
  })

  test("the same holds for a group resize of two boxes", () => {
    const { svg, patches } = mount(live(["intake", "rank"]))
    /* The pair's bounds are 0..400 × 0..40: its SE corner is (400, 40). */
    const se = svg.querySelector('[data-handle="se"]:not([data-hit])')!
    fireEvent.pointerDown(se, { clientX: 400, clientY: 40, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 440, clientY: 50, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 480, clientY: 60, buttons: 1, pointerId: 1 })
    expect(patches).toEqual([])
    expect(svg.querySelector("[data-preview]")).toBeNull()
    /* ×1.2 across and ×1.5 down, from the NW corner. */
    const intake = { x: 0, y: 0, w: 120, h: 60 }
    const rank = { x: 360, y: 0, w: 120, h: 60 }
    for (const [id, box] of [["intake", intake], ["rank", rank]] as const) {
      expect(dashed(svg.querySelector(`[data-shape="${id}"]`)!)).toBe(false)
      const drawn = rectOf(svg, id)
      for (const key of ["x", "y", "w", "h"] as const) expect(drawn[key]).toBeCloseTo(box[key], 6)
    }
    const ends = drawnEnds(svg, "a1")
    expect(ends.from.x).toBeCloseTo(120, 6)
    expect(ends.to.x).toBeCloseTo(360, 6)
    expect(ends.from.y).toBeCloseTo(30, 6)
  })

  test("during a drag only the routed arrows attached to what moved are re-routed, at most once a frame", () => {
    const record = live()
    const { svg, routed, play } = mount(record)
    const r1 = record.shapes.find((shape) => shape.id === "r1") as Line
    const r2Before = polylineOf(svg, "r2")
    const r1Before = polylineOf(svg, "r1")
    /* Both arrows bend: the routes are real. */
    expect(r1Before!.split(" ").length).toBeGreaterThan(2)
    expect(r2Before!.split(" ").length).toBeGreaterThan(2)
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 20, button: 0, buttons: 1, pointerId: 1 })
    expect(routed).toEqual([])
    /* Two moves inside one frame: no routing in either move. The frame
       routes the latest geometry once, before it is drawn, and paints it. */
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 60, buttons: 1, pointerId: 1, metaKey: true })
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 100, buttons: 1, pointerId: 1, metaKey: true })
    expect(routed).toEqual([])
    play()
    expect(routed).toEqual(["r1"])
    const atEighty = drawnRoute(r1, shapesWith(record, { intake: { y: 80 } }))
    expect(polylineOf(svg, "r1")).toBe(atEighty)
    /* A frame with nothing new routes nothing. */
    play()
    expect(routed).toEqual(["r1"])
    /* After that idle frame, a move and a second one coalesced into the
       next frame: still one routing in that frame, of the second. Until the
       frame, the arrow keeps the last frame's route, its end on the box
       where it stands now. */
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 70, buttons: 1, pointerId: 1, metaKey: true })
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 80, buttons: 1, pointerId: 1, metaKey: true })
    expect(routed).toEqual(["r1"])
    expect(polylineOf(svg, "r1")!.split(" ").slice(6)).toEqual(atEighty!.split(" ").slice(6))
    expect(onEdge(drawnEnds(svg, "r1").from, { x: 0, y: 60, w: 100, h: 40 })).toBe(true)
    play()
    expect(routed).toEqual(["r1", "r1"])
    expect(polylineOf(svg, "r1")).toBe(drawnRoute(r1, shapesWith(record, { intake: { y: 60 } })))
    /* Many moves within a frame are still one. */
    for (let step = 1; step <= 10; step += 1) fireEvent.pointerMove(svg, { clientX: 50 + step, clientY: 80, buttons: 1, pointerId: 1, metaKey: true })
    expect(routed).toEqual(["r1", "r1"])
    play()
    expect(routed).toEqual(["r1", "r1", "r1"])
    /* The arrow nothing moved is never routed and never repainted. */
    expect(routed).not.toContain("r2")
    expect(polylineOf(svg, "r2")).toBe(r2Before)
    expect(polylineOf(svg, "r1")).toBe(drawnRoute(r1, shapesWith(record, { intake: { x: 10, y: 60 } })))
    /* Released with a frame still waiting: the frame is dropped, and the
       next drag routes in a frame of its own — its first move is not left
       on the stored route with nothing coming to route it. */
    fireEvent.pointerMove(svg, { clientX: 70, clientY: 80, buttons: 1, pointerId: 1, metaKey: true })
    fireEvent.pointerUp(svg, { clientX: 70, clientY: 80, pointerId: 1, metaKey: true })
    play()
    expect(routed).toEqual(["r1", "r1", "r1"])
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 80, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 80, clientY: 120, buttons: 1, pointerId: 1, metaKey: true })
    expect(routed).toEqual(["r1", "r1", "r1"])
    play()
    expect(routed).toEqual(["r1", "r1", "r1", "r1"])
    expect(polylineOf(svg, "r1")).toBe(drawnRoute(r1, shapesWith(record, { intake: { x: 20, y: 100 } })))
    fireEvent.pointerUp(svg, { clientX: 80, clientY: 120, pointerId: 1 })
  })

  test("creation previews — a box, a line, an arrow — the rubber band and a carried card's footprint stay dashed", () => {
    const { view, svg } = mount(live())
    const draw = (title: string, from: { x: number; y: number }, to: { x: number; y: number }, check: () => void) => {
      fireEvent.click(view.getByRole("button", { name: title }))
      fireEvent.pointerDown(svg, { clientX: from.x, clientY: from.y, button: 0, buttons: 1, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: to.x, clientY: to.y, buttons: 1, pointerId: 1 })
      check()
      fireEvent.pointerUp(svg, { clientX: to.x, clientY: to.y, pointerId: 1 })
    }
    for (const [title, kind] of [["Rectangle", "rect"], ["Line", "line"], ["Arrow", "arrow"]] as const) {
      draw(title, { x: 500, y: 100 }, { x: 600, y: 160 }, () => {
        const preview = svg.querySelector(`[data-preview="${kind}"]`)!
        expect(preview.getAttribute("stroke-dasharray")).toBe("4 3")
      })
    }
    draw("Select", { x: 500, y: 300 }, { x: 600, y: 360 }, () => {
      expect(svg.querySelector("[data-marquee]")?.getAttribute("stroke-dasharray")).toBe("4 3")
    })
    const over = new window.Event("dragover", { bubbles: true, cancelable: true })
    Object.assign(over, {
      clientX: 100,
      clientY: 300,
      dataTransfer: { types: [BOARD_CARD_DRAG_TYPE, cardKindType("file")], getData: () => "", setData: () => {}, dropEffect: "none", effectAllowed: "none" },
    })
    fireEvent(svg, over)
    expect(view.container.querySelector("[data-board-drop-footprint]")?.getAttribute("stroke-dasharray")).toBe("6 4")
  })
})

describe("an arrow's ends are re-pointed by their handles, and the shape an end would bind to is outlined (BD-08)", () => {
  /* intake → rank by "then", along y = 20 from intake's right side to
     rank's left; deliver, an ellipse, and "gate", a diamond, below; the
     text "note" to the left. */
  const ends: BoardRecord = {
    name: "ends",
    revision: 2,
    shapes: [
      { id: "intake", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
      { id: "rank", kind: "rect", x: 300, y: 0, w: 100, h: 40, text: "rank" },
      { id: "deliver", kind: "ellipse", x: 300, y: 200, w: 100, h: 60, text: "deliver" },
      { id: "gate", kind: "diamond", x: 0, y: 200, w: 120, h: 80 },
      { id: "note", kind: "text", x: -200, y: 100, text: "model: sol" },
      { id: "a1", kind: "arrow", from: "intake", to: "rank", text: "then" },
    ],
    selection: ["a1"],
  }
  const mount = (scale = 1, record: BoardRecord = ends) => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: record })} initialCamera={{ x: 40, y: 30, scale }} />)
    const onScreen = (point: { x: number; y: number }) => ({ x: point.x * scale + 40, y: point.y * scale + 30 })
    return { ...it, view, svg: view.getByRole("img", { name: record.name ?? "" }), onScreen }
  }
  const halos = (svg: Element) => [...svg.querySelectorAll("[data-bind-target]")]
  const numberOf = (element: Element, name: string) => Number(element.getAttribute(name))

  test("the one selected arrow wears a round handle at each end, where its line is drawn, each with its zone; a line does too", () => {
    const { svg } = mount()
    const handles = [...svg.querySelectorAll("[data-endpoint]:not([data-hit])")]
    expect(handles.map((handle) => handle.getAttribute("data-endpoint"))).toEqual(["from", "to"])
    expect(handles.map((handle) => [numberOf(handle, "cx"), numberOf(handle, "cy")])).toEqual([[100, 20], [300, 20]])
    expect(svg.querySelectorAll("[data-endpoint][data-hit]")).toHaveLength(2)
    cleanup()
    const line = mount(1, { ...ends, shapes: ends.shapes.map((shape) => (shape.id === "a1" ? { id: "a1", kind: "line", from: "intake", to: { x: 250, y: 120 } } : shape)) })
    expect([...line.svg.querySelectorAll("[data-endpoint]:not([data-hit])")].map((handle) => handle.getAttribute("data-endpoint"))).toEqual(["from", "to"])
    cleanup()
    /* A box, or two shapes, wear none. */
    expect(mount(1, { ...ends, selection: ["intake"] }).svg.querySelector("[data-endpoint]")).toBeNull()
  })

  for (const scale of [1, 2]) {
    test(`at ${scale * 100} %, dragging "then"'s to handle outlines deliver — one halo, 2 screen px, in the selection colour, outside its rim — none over the sheet or over intake; the release binds it to deliver`, async () => {
      const { svg, patches, onScreen } = mount(scale)
      const handle = svg.querySelector('[data-endpoint="to"]:not([data-hit])')!
      const from = onScreen({ x: 300, y: 20 })
      fireEvent.pointerDown(handle, { clientX: from.x, clientY: from.y, button: 0, buttons: 1, pointerId: 1 })
      const over = (point: { x: number; y: number }) => {
        const at = onScreen(point)
        fireEvent.pointerMove(svg, { clientX: at.x, clientY: at.y, buttons: 1, pointerId: 1 })
      }
      over({ x: 350, y: 230 })
      const [halo, ...more] = halos(svg)
      expect(more).toEqual([])
      expect(halo!.getAttribute("data-bind-target")).toBe("deliver")
      expect(halo!.getAttribute("class")).toContain("stroke-board-selection")
      expect(halo!.getAttribute("class")).toContain("fill-none")
      expect(numberOf(halo!, "stroke-width") * scale).toBeCloseTo(2, 6)
      /* The stroke's inner edge stands 3 screen px outside the rim. */
      expect((numberOf(halo!, "rx") - numberOf(halo!, "stroke-width") / 2 - 50) * scale).toBeCloseTo(3, 6)
      expect((numberOf(halo!, "ry") - numberOf(halo!, "stroke-width") / 2 - 30) * scale).toBeCloseTo(3, 6)
      /* The handles stand down, and the arrow is drawn to deliver. */
      expect(svg.querySelector("[data-endpoint]")).toBeNull()
      expect(svg.querySelector("[data-preview]")).toBeNull()
      over({ x: 200, y: 140 })
      expect(halos(svg)).toEqual([])
      over({ x: 50, y: 20 })
      expect(halos(svg)).toEqual([])
      over({ x: 350, y: 230 })
      const up = onScreen({ x: 350, y: 230 })
      fireEvent.pointerUp(svg, { clientX: up.x, clientY: up.y, pointerId: 1 })
      await Promise.resolve()
      expect(halos(svg)).toEqual([])
      expect(patches.map((sent) => sent.ops)).toEqual([[{ op: "set", id: "a1", fields: { to: "deliver" } }]])
    })
  }

  test("a diamond's halo follows its facets; over the other end's shape there is none", () => {
    const { svg } = mount()
    const handle = svg.querySelector('[data-endpoint="from"]:not([data-hit])')!
    fireEvent.pointerDown(handle, { clientX: 140, clientY: 50, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 100, clientY: 300, buttons: 1, pointerId: 1 })
    const diamond = halos(svg)[0]!
    expect(diamond.tagName.toLowerCase()).toBe("polygon")
    expect(diamond.getAttribute("data-bind-target")).toBe("gate")
    /* The top vertex is above the diamond's, the facets moved 4 px out
       (the 3 px gap and half the halo) along their normals. */
    const [top] = diamond.getAttribute("points")!.split(" ").map((pair) => pair.split(",").map(Number))
    const grow = 1 + 4 * Math.hypot(1 / 60, 1 / 40)
    expect(top![0]).toBeCloseTo(60, 6)
    expect(top![1]).toBeCloseTo(240 - 40 * grow, 6)
    fireEvent.pointerMove(svg, { clientX: 390, clientY: 50, buttons: 1, pointerId: 1 })
    /* Over rank, the other end's shape — refused: no halo. */
    expect(halos(svg)).toEqual([])
    fireEvent.pointerUp(svg, { clientX: 390, clientY: 50, pointerId: 1 })
  })

  test.each([
    { name: "exactly", waypoint: { x: 100, y: 20 }, press: { x: 100, y: 20 }, pointerType: "mouse" },
    { name: "nearby", waypoint: { x: 103, y: 20 }, press: { x: 102, y: 20 }, pointerType: "pen" },
    { name: "nearby by touch", waypoint: { x: 103, y: 20 }, press: { x: 102, y: 20 }, pointerType: "touch" },
  ])("the visible endpoint wins over a hand waypoint $name ($pointerType)", async ({ waypoint, press, pointerType }) => {
    const arrow: BoardShape = { id: "a1", kind: "arrow", from: "intake", to: "rank", text: "then", points: [waypoint], route: "hand" }
    const record: BoardRecord = {
      ...ends,
      shapes: ends.shapes.map((shape) => shape.id === "a1" ? arrow : shape),
    }
    const { svg, patches, onScreen } = mount(1, record)
    const endpoint = svg.querySelector('[data-endpoint="from"]:not([data-hit])')!
    const from = onScreen(press)
    const to = onScreen({ x: 350, y: 230 })
    fireEvent.pointerDown(endpoint, { clientX: from.x, clientY: from.y, button: 0, buttons: 1, pointerId: 7, pointerType })
    fireEvent.pointerMove(svg, { clientX: to.x, clientY: to.y, buttons: 1, pointerId: 7, pointerType })
    fireEvent.pointerUp(svg, { clientX: to.x, clientY: to.y, pointerId: 7, pointerType })
    await Promise.resolve()
    expect(patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "a1", fields: { from: "deliver" } }]])
  })

  test.each([0.5, 2])("at %s×, a line and a zigzag path get a halo beside their stroke, not around their bounds", async (scale) => {
    const targets: Array<{ shape: BoardShape; at: { x: number; y: number }; points: string; ink: number }> = [
      { shape: { id: "diagonal", kind: "line", from: { x: 460, y: 180 }, to: { x: 540, y: 260 } }, at: { x: 500, y: 220 }, points: "460,180 540,260", ink: 1.5 },
      { shape: { id: "zigzag", kind: "path", points: [{ x: 460, y: 300 }, { x: 500, y: 340 }, { x: 540, y: 300 }], width: 2.5 }, at: { x: 500, y: 340 }, points: "460,300 500,340 540,300", ink: 2.5 },
    ]
    for (const { shape, at, points, ink } of targets) {
      const { view, svg, patches, onScreen } = mount(scale, { ...ends, shapes: [...ends.shapes, shape] })
      const handle = svg.querySelector('[data-endpoint="to"]:not([data-hit])')!
      const start = onScreen({ x: 300, y: 20 })
      const target = onScreen(at)
      fireEvent.pointerDown(handle, { clientX: start.x, clientY: start.y, button: 0, buttons: 1, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: target.x, clientY: target.y, buttons: 1, pointerId: 1 })
      const [halo, ...rest] = halos(svg)
      expect(rest).toEqual([])
      expect(halo?.getAttribute("data-bind-target")).toBe(shape.id)
      expect(halo?.tagName.toLowerCase()).toBe("g")
      const ring = halo!.querySelector("polyline")!
      expect(ring.getAttribute("points")).toBe(points)
      const maskId = halo!.querySelector("g[mask]")?.getAttribute("mask")?.match(/^url\(#(.+)\)$/)?.[1]
      expect(maskId).toBeDefined()
      const cut = document.getElementById(maskId!)!.querySelector("polyline")!
      expect(cut.getAttribute("points")).toBe(points)
      expect((Number(cut.getAttribute("stroke-width")) - ink) * scale / 2).toBeCloseTo(3, 6)
      expect((Number(ring.getAttribute("stroke-width")) - Number(cut.getAttribute("stroke-width"))) * scale / 2).toBeCloseTo(2, 6)
      fireEvent.pointerUp(svg, { clientX: target.x, clientY: target.y, pointerId: 1 })
      await Promise.resolve()
      expect(patches[0]?.ops).toEqual([{ op: "set", id: "a1", fields: { to: shape.id } }])
      expect(halos(svg)).toEqual([])
      view.unmount()
    }
  })

  test("mid-drag the re-pointed arrow is drawn on the route its release will get, routed once a frame", async () => {
    const it = world()
    const waiting: (() => void)[] = []
    const frames = (callback: () => void) => {
      waiting.push(callback)
      return () => void waiting.splice(waiting.indexOf(callback), 1)
    }
    /* "far" stands beyond rank: "then" re-pointed there is routed round rank. */
    const record: BoardRecord = { ...ends, shapes: [...ends.shapes, { id: "far", kind: "rect", x: 600, y: 0, w: 100, h: 40 }] }
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: record })} initialCamera={{ x: 40, y: 30, scale: 1 }} liveFrames={frames} />)
    const svg = view.getByRole("img", { name: "ends" })
    const handle = svg.querySelector('[data-endpoint="to"]:not([data-hit])')!
    fireEvent.pointerDown(handle, { clientX: 340, clientY: 50, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 690, clientY: 50, buttons: 1, pointerId: 1 })
    act(() => {
      for (const callback of waiting.splice(0)) callback()
    })
    const drawn = svg.querySelector('[data-shape="a1"] > polyline:not([data-arrowhead])')?.getAttribute("points")
    fireEvent.pointerUp(svg, { clientX: 690, clientY: 50, pointerId: 1 })
    await Promise.resolve()
    expect(it.patches[0]!.ops).toEqual([{ op: "set", id: "a1", fields: { to: "far" } }])
    const sent = applyOpsLocally(record, it.patches[0]!.ops as never)!
    const arrow = sent.shapes.find((shape) => shape.id === "a1") as Extract<BoardShape, { kind: "arrow" }>
    expect(arrow.route).toBe("auto")
    expect(arrow.points?.length ?? 0).toBeGreaterThan(0)
    const settled = arrowEnds(arrow, new Map(sent.shapes.map((shape) => [shape.id, shape])))!
    expect(drawn).toBe(renderedArrowRoute(arrow, settled.from, settled.to).map((point) => `${point.x},${point.y}`).join(" "))
  })

  test("Esc mid-drag drops the re-point: nothing is sent and the selection stays", async () => {
    const { svg, patches } = mount()
    const handle = svg.querySelector('[data-endpoint="to"]:not([data-hit])')!
    fireEvent.pointerDown(handle, { clientX: 340, clientY: 50, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 390, clientY: 260, buttons: 1, pointerId: 1 })
    expect(halos(svg)).toHaveLength(1)
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(halos(svg)).toEqual([])
    fireEvent.pointerMove(svg, { clientX: 395, clientY: 262, buttons: 1, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 395, clientY: 262, pointerId: 1 })
    await Promise.resolve()
    expect(patches).toEqual([])
    expect(svg.querySelectorAll("[data-endpoint]:not([data-hit])")).toHaveLength(2)
  })

  test("a finger holds the end through 8 screen px and lets it go at 12", async () => {
    const { svg, patches, onScreen } = mount(2)
    const drag = (px: number) => {
      const handle = svg.querySelector('[data-endpoint="to"]:not([data-hit])')!
      const from = onScreen({ x: 300, y: 20 })
      fireEvent.pointerDown(handle, { clientX: from.x, clientY: from.y, button: 0, buttons: 1, pointerId: 2, pointerType: "touch" })
      fireEvent.pointerMove(svg, { clientX: from.x - px, clientY: from.y, buttons: 1, pointerId: 2, pointerType: "touch" })
      fireEvent.pointerUp(svg, { clientX: from.x - px, clientY: from.y, pointerId: 2, pointerType: "touch" })
    }
    drag(8)
    await Promise.resolve()
    expect(patches).toEqual([])
    drag(12)
    await Promise.resolve()
    expect(patches.map((sent) => sent.ops)).toEqual([[{ op: "set", id: "a1", fields: { to: { x: 294, y: 20 } } }]])
  })

  test("while a new arrow is drawn, the shape under its end is outlined — a text label too, so a bind to it shows", () => {
    const { view, svg } = mount(1, { ...ends, selection: [] })
    fireEvent.click(view.getByRole("button", { name: "Arrow" }))
    fireEvent.pointerDown(svg, { clientX: 90, clientY: 50, button: 0, buttons: 1, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 390, clientY: 260, buttons: 1, pointerId: 1 })
    expect(halos(svg).map((halo) => halo.getAttribute("data-bind-target"))).toEqual(["deliver"])
    fireEvent.pointerMove(svg, { clientX: 500, clientY: 400, buttons: 1, pointerId: 1 })
    expect(halos(svg)).toEqual([])
    /* Over the text: it is the one outlined, so an accidental bind shows. */
    fireEvent.pointerMove(svg, { clientX: -150, clientY: 125, buttons: 1, pointerId: 1 })
    expect(halos(svg).map((halo) => halo.getAttribute("data-bind-target"))).toEqual(["note"])
    fireEvent.pointerUp(svg, { clientX: 500, clientY: 400, pointerId: 1 })
  })
})

describe("the Pencil probe (BD-42)", () => {
  const TABLET = { kind: "tablet", name: "iPad" } as const
  const pen = { pointerId: 7, pointerType: "pen", button: 0, buttons: 1 }
  const ink = (svg: Element) => {
    fireEvent.pointerDown(svg, { ...pen, clientX: 300, clientY: 300, pressure: 0.3, tiltX: 20, tiltY: 5 })
    fireEvent.pointerMove(svg, { ...pen, clientX: 330, clientY: 330, pressure: 0.6, tiltX: 25, tiltY: 5 })
    fireEvent.pointerMove(svg, { ...pen, clientX: 370, clientY: 340, pressure: 0.9, tiltX: 30, tiltY: 5 })
    fireEvent.pointerUp(svg, { ...pen, clientX: 370, clientY: 340, buttons: 0, pressure: 0 })
  }
  /** The probe's frames, played by hand. */
  const framesByHand = () => {
    let tick: ((t: number) => void) | null = null
    const frames = (onFrame: (t: number) => void) => {
      tick = onFrame
      return () => {
        tick = null
      }
    }
    const play = (count: number, from = 0, step = 1000 / 120) => {
      act(() => {
        for (let index = 0; index < count; index += 1) tick?.(from + index * step)
      })
    }
    return { frames, play }
  }
  const opened = (probe: "pen" | undefined, frames?: (onFrame: (t: number) => void) => () => void) => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TABLET} client={it.client} session={session({ plan: { ...board, selection: [] } })} companion="tablet" {...(probe === undefined ? {} : { probe })} {...(frames === undefined ? {} : { probeFrames: frames })} />)
    /* Two boards may stand in one document: every query is the view's own. */
    const own = within(view.container)
    fireEvent.click(own.getByRole("button", { name: TOOL_TITLE.pencil }))
    return { ...it, view, svg: own.getByRole("img", { name: "rollout" }) }
  }
  const probeLine = (view: ReturnType<typeof render>, key: string) => view.container.querySelector(`[data-probe="${key}"]`)?.textContent ?? null

  test("without the parameter the board is unchanged: nothing over the sheet, the same markup, and a pen stroke sends the same one patch", () => {
    const plain = opened(undefined)
    const probed = opened("pen", framesByHand().frames)
    expect(plain.view.container.querySelector("[data-pen-probe]")).toBeNull()
    expect(probed.view.container.querySelector("[data-pen-probe]")).not.toBeNull()
    expect(plain.svg.outerHTML).toBe(probed.svg.outerHTML)
    ink(plain.svg)
    ink(probed.svg)
    expect(plain.patches.length).toBe(1)
    const kinds = (patches: BoardPatchInput[]) => patches.map((patch) => patch.ops.map((op) => [op.op, (op as { shape?: { kind: string; points?: unknown } }).shape?.kind, (op as { shape?: { points?: unknown } }).shape?.points]))
    expect(kinds(probed.patches)).toEqual(kinds(plain.patches))
    /* The drawn path's id is minted fresh on each sheet; everything else is the same. */
    const minted = (svg: Element) => svg.outerHTML.replace(/data-shape="s-[a-z0-9-]+"/g, 'data-shape="s-minted"')
    expect(minted(plain.svg)).toBe(minted(probed.svg))
  })

  test("with the probe on, the summary stands over the sheet, takes no input, and fills in from what the window received while the board gets every event", () => {
    const hand = framesByHand()
    const it = opened("pen", hand.frames)
    const probe = it.view.container.querySelector("[data-pen-probe]")!
    expect(probe.className).toContain("pointer-events-none")
    expect(probeLine(it.view, "pointer-types")).toBe("none yet")
    expect(probeLine(it.view, "hover")).toBe("not seen")
    expect(probe.textContent).toContain("Handwriting")
    expect(probe.textContent).toContain("A pinch on the chrome")
    /* Handwriting: the pen's pressure and tilt, and the stroke reached the board. */
    ink(it.svg)
    expect(it.patches.length).toBe(1)
    expect(probeLine(it.view, "pointer-types")).toBe("pen")
    expect(probeLine(it.view, "pressure")).toBe("0.30 … 0.90")
    expect(probeLine(it.view, "tilt")).toBe("x 20 … 30° · y 5 … 5°")
    expect(probeLine(it.view, "moves-pen")).toContain("2 moves")
    /* Whether this DOM's pointer events carry the coalescing methods is read, never guessed. */
    const has = (method: string) => (typeof (createEvent.pointerMove(it.svg) as unknown as Record<string, unknown>)[method] === "function" ? "present" : "absent")
    expect(probeLine(it.view, "coalesced")).toBe(has("getCoalescedEvents"))
    expect(probeLine(it.view, "predicted")).toMatch(new RegExp(`^${has("getPredictedEvents")}`))
    /* Hover: a pen move with no button, printed on the next frames. */
    fireEvent.pointerMove(it.svg, { ...pen, buttons: 0, pressure: 0, clientX: 320, clientY: 320 })
    fireEvent.pointerMove(it.svg, { ...pen, buttons: 0, pressure: 0, clientX: 325, clientY: 320 })
    expect(probeLine(it.view, "hover")).toBe("not seen")
    hand.play(15)
    expect(probeLine(it.view, "hover")).toMatch(/^yes · .* 2 moves$/)
    expect(probeLine(it.view, "frame-hz")).toBe("120 Hz")
    /* A fingertip, then a palm; two taps and the dblclick the browser makes of them. */
    const finger = { pointerId: 3, pointerType: "touch", button: 0, buttons: 1, clientX: 80, clientY: 28 }
    fireEvent.pointerDown(it.svg, { ...finger, width: 8, height: 9 })
    fireEvent.pointerUp(it.svg, { ...finger, buttons: 0, width: 8, height: 9 })
    fireEvent.pointerDown(it.svg, { ...finger, width: 8, height: 9 })
    fireEvent.pointerUp(it.svg, { ...finger, buttons: 0, width: 8, height: 9 })
    fireEvent.dblClick(it.svg, { clientX: 80, clientY: 28 })
    fireEvent.pointerDown(it.svg, { ...finger, pointerId: 4, clientX: 500, clientY: 500, width: 40, height: 52 })
    fireEvent.pointerUp(it.svg, { ...finger, pointerId: 4, clientX: 500, clientY: 500, buttons: 0, width: 40, height: 52 })
    expect(probeLine(it.view, "fingertip")).toBe("8 × 9 px")
    expect(probeLine(it.view, "palm")).toBe("40 × 52 px · 3 contacts")
    expect(probeLine(it.view, "dblclick")).toBe("yes · 1 dblclick · 3 touch taps")
    expect(probeLine(it.view, "pinched")).toBe("no · scale 1.00")
    expect(probeLine(it.view, "gesture")).toBe("not seen")
    expect(probeLine(it.view, "rubber-band")).toBe("no · 0 px")
    /* This DOM has no visual viewport; the line says so rather than printing a fall of 0. */
    expect(probeLine(it.view, "viewport")).toBe("no visualViewport")
    /* That the probe hears nothing once unmounted is PenProbe.test.tsx's, through its sample seam. */
  })
})

/* BD-10: hit areas and handles are measured on the screen, whatever the
   zoom, and sized for what last pressed the sheet. */
describe("hit areas in screen pixels", () => {
  afterEach(() => setCoarsePointer(false))

  /** The visible squares a selection wears, and the invisible zones over
   *  them, each read back in screen pixels at the fitted camera. */
  const handlesOf = (root: Element) => ({
    squares: [...root.querySelectorAll("[data-handle]:not([data-hit]), [data-waypoint]:not([data-hit])")],
    hits: [...root.querySelectorAll("[data-hit]")],
  })
  const sideOf = (element: Element, scale: number) => Number(element.getAttribute("width")) * scale
  const centreOf = (element: Element) => ({
    x: Number(element.getAttribute("x")) + Number(element.getAttribute("width")) / 2,
    y: Number(element.getAttribute("y")) + Number(element.getAttribute("height")) / 2,
  })

  const picked: BoardRecord = { ...board, selection: ["intake"] }
  const camera = fitCamera(picked.shapes, { width: 800, height: 600 })
  /* Intake's centre on screen: a press there keeps the one selection. */
  const intake = { x: 50 * camera.scale + camera.x, y: 20 * camera.scale + camera.y }
  const pressWith = (svg: Element, pointerType: string, pointerId: number) => {
    fireEvent.pointerDown(svg, { clientX: intake.x, clientY: intake.y, button: 0, buttons: 1, pointerId, pointerType })
    fireEvent.pointerUp(svg, { clientX: intake.x, clientY: intake.y, button: 0, pointerId, pointerType })
  }

  test("a mouse's handles are 7 px squares; after a finger or a pen presses they are 12, and a mouse brings them back", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: picked })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    const sides = () => handlesOf(svg).squares.map((square) => Math.round(sideOf(square, camera.scale) * 100) / 100)
    expect(sides()).toEqual([7, 7, 7, 7])
    pressWith(svg, "touch", 2)
    expect(sides()).toEqual([12, 12, 12, 12])
    pressWith(svg, "mouse", 3)
    expect(sides()).toEqual([7, 7, 7, 7])
    pressWith(svg, "pen", 4)
    expect(sides()).toEqual([12, 12, 12, 12])
    /* Nothing was picked, moved or drawn by the presses themselves. */
    expect(it.patches).toEqual([])
  })

  test("the first render follows (pointer: coarse)", () => {
    setCoarsePointer(true)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: picked })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    expect(handlesOf(svg).squares.map((square) => Math.round(sideOf(square, camera.scale)))).toEqual([12, 12, 12, 12])
    pressWith(svg, "mouse", 1)
    expect(handlesOf(svg).squares.map((square) => Math.round(sideOf(square, camera.scale)))).toEqual([7, 7, 7, 7])
  })

  test("every resize handle carries a full transparent hit zone of its own name: 24 px for a mouse, 44 after a touch", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: picked })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    const check = (side: number) => {
      const { squares, hits } = handlesOf(svg)
      expect(hits.map((hit) => hit.getAttribute("data-handle"))).toEqual(squares.map((square) => square.getAttribute("data-handle")))
      const reach = side / camera.scale
      hits.forEach((hit, index) => {
        expect(hit.getAttribute("class")).toContain("fill-transparent")
        const corner = hit.getAttribute("data-handle")!
        const at = centreOf(squares[index]!)
        const x0 = Number(hit.getAttribute("x"))
        const y0 = Number(hit.getAttribute("y"))
        const x1 = x0 + Number(hit.getAttribute("width"))
        const y1 = y0 + Number(hit.getAttribute("height"))
        /* The whole square lies outward of the corner. Opposite zones
           cannot overlap or cover the selected box's body. */
        const west = corner.endsWith("w")
        const north = corner.startsWith("n")
        expect(west ? x0 : x1).toBeCloseTo(west ? at.x - reach : at.x + reach, 6)
        expect(north ? y0 : y1).toBeCloseTo(north ? at.y - reach : at.y + reach, 6)
        expect(west ? x1 : x0).toBeCloseTo(at.x, 6)
        expect(north ? y1 : y0).toBeCloseTo(at.y, 6)
        expect(sideOf(hit, camera.scale)).toBeCloseTo(side, 6)
        expect(Number(hit.getAttribute("height")) * camera.scale).toBeCloseTo(side, 6)
      })
    }
    check(24)
    pressWith(svg, "touch", 2)
    check(44)
  })

  test("every waypoint handle carries one too", () => {
    const routed: BoardRecord = {
      name: "routed",
      revision: 2,
      shapes: [
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 60 },
        { id: "b", kind: "rect", x: 400, y: 0, w: 100, h: 60 },
        { id: "a1", kind: "arrow", from: "a", to: "b", points: [{ x: 150, y: -60 }, { x: 350, y: -60 }], route: "auto" },
      ],
      selection: ["a1"],
    }
    const routedCamera = fitCamera(routed.shapes, { width: 800, height: 600 })
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: routed })} />)
    const svg = view.getByRole("img", { name: "routed" })
    const { squares } = handlesOf(svg)
    /* The arrow's two ends carry zones of their own besides (BD-08). */
    const hits = [...svg.querySelectorAll("[data-waypoint][data-hit]")]
    const endZones = [...svg.querySelectorAll("[data-endpoint][data-hit]")]
    expect(squares.map((square) => square.getAttribute("data-waypoint"))).toEqual(["0", "1"])
    expect(hits.map((hit) => hit.getAttribute("data-waypoint"))).toEqual(["0", "1"])
    expect(endZones.map((hit) => hit.getAttribute("data-endpoint"))).toEqual(["from", "to"])
    for (const square of squares) expect(sideOf(square, routedCamera.scale)).toBeCloseTo(7, 6)
    for (const hit of [...hits, ...endZones]) {
      expect(hit.getAttribute("class")).toContain("fill-transparent")
      expect(sideOf(hit, routedCamera.scale)).toBeCloseTo(24, 6)
    }
  })

  test("zoomed in past 400 %, a handle dragged 8 screen px resizes by that much, and a 2 px tap on it sends nothing", async () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: picked })} />)
    const svg = view.getByRole("img", { name: "rollout" })
    /* ⌘-wheel about intake's SE corner: the corner stays under the cursor. */
    const se = { x: 100 * camera.scale + camera.x, y: 40 * camera.scale + camera.y }
    const scaleNow = () => 800 / Number(svg.getAttribute("viewBox")!.split(" ")[2])
    for (let notch = 0; notch < 12 && scaleNow() < 4; notch += 1) {
      await act(async () => {
        /* The DOM under test drops a WheelEvent's modifier and pointer from
           its init, so they are set on the event itself. */
        const wheel = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100 })
        for (const [key, value] of Object.entries({ metaKey: true, clientX: se.x, clientY: se.y })) Object.defineProperty(wheel, key, { value })
        svg.dispatchEvent(wheel)
        await new Promise<void>((done) => requestAnimationFrame(() => done()))
      })
    }
    const scale = scaleNow()
    expect(scale).toBeGreaterThan(4)
    const handle = () => svg.querySelector('[data-handle="se"]:not([data-hit])')!
    /* Zoomed about it, the corner is still at `se` on screen. */
    const at = se
    /* 2 px is a tap: nothing is sent. */
    fireEvent.pointerDown(handle(), { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 2 })
    fireEvent.pointerMove(svg, { clientX: at.x + 2, clientY: at.y, buttons: 1, pointerId: 2 })
    fireEvent.pointerUp(svg, { clientX: at.x + 2, clientY: at.y, pointerId: 2 })
    expect(it.patches).toEqual([])
    /* 8 px is a drag: under 3 board units at this zoom, and still a resize. */
    fireEvent.pointerDown(handle(), { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 3 })
    fireEvent.pointerMove(svg, { clientX: at.x + 8, clientY: at.y, buttons: 1, pointerId: 3 })
    fireEvent.pointerUp(svg, { clientX: at.x + 8, clientY: at.y, pointerId: 3 })
    expect(8 / scale).toBeLessThan(3)
    const resized = it.patches[0]?.ops[0] as { op: string; id: string; fields: { w: number; h: number } }
    expect([resized.op, resized.id, resized.fields.w, resized.fields.h]).toEqual(["set", "intake", 100 + 8 / scale, 40])
  })

  test("zoomed out to 44 %, a click 5 screen px off an arrow's line picks the arrow", () => {
    /* A long arrow fits the 800 px fallback viewport at 44 %. */
    const wide: BoardRecord = {
      name: "wide",
      revision: 2,
      shapes: [
        { id: "far", kind: "rect", x: 0, y: 100, w: 100, h: 40 },
        { id: "long", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 720 / 0.44, y: 0 } },
      ],
      selection: [],
    }
    const wideCamera = fitCamera(wide.shapes, { width: 800, height: 600 })
    expect(wideCamera.scale).toBeCloseTo(0.44, 2)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: wide })} />)
    const svg = view.getByRole("img", { name: "wide" })
    const onLine = { x: 400 * wideCamera.scale + wideCamera.x, y: wideCamera.y }
    /* 7 px off, nothing is under the mouse; 5 px off, the arrow is. */
    press(svg, { x: onLine.x, y: onLine.y + 7 })
    expect(it.patches).toEqual([])
    press(svg, { x: onLine.x, y: onLine.y + 5 })
    expect(it.patches.at(-1)?.ops).toEqual([{ op: "select", ids: ["long"] }])
  })

  /** What a browser's hit test would give a screen point: the last rect
   *  in paint order with a painted fill that holds it — a handle's zone,
   *  its square, a card's door — else the sheet. Strokes are left out:
   *  the presses below land clear of any outline. */
  const hitAt = (svg: Element, cam: { x: number; y: number; scale: number }, at: { x: number; y: number }): Element => {
    const board = { x: (at.x - cam.x) / cam.scale, y: (at.y - cam.y) / cam.scale }
    const painted = [...svg.querySelectorAll("rect")].filter((rect) => {
      const style = rect.getAttribute("class") ?? ""
      return (style.includes("fill-transparent") || style.includes("fill-surface")) && !style.includes("pointer-events-none")
    })
    const holds = (rect: Element) => {
      const x = Number(rect.getAttribute("x"))
      const y = Number(rect.getAttribute("y"))
      return board.x >= x && board.x <= x + Number(rect.getAttribute("width")) && board.y >= y && board.y <= y + Number(rect.getAttribute("height"))
    }
    return painted.reverse().find(holds) ?? svg
  }
  const dragFrom = (
    svg: Element,
    cam: { x: number; y: number; scale: number },
    pointerType: string,
    from: { x: number; y: number },
    by: { x: number; y: number },
    target = hitAt(svg, cam, from),
  ) => {
    const to = { x: from.x + by.x, y: from.y + by.y }
    const who = { pointerId: 9, pointerType, button: 0 }
    fireEvent.pointerDown(target, { ...who, buttons: 1, clientX: from.x, clientY: from.y })
    fireEvent.pointerMove(svg, { ...who, buttons: 1, clientX: from.x + by.x / 2, clientY: from.y + by.y / 2 })
    fireEvent.pointerMove(svg, { ...who, buttons: 1, clientX: to.x, clientY: to.y })
    fireEvent.pointerUp(svg, { ...who, buttons: 0, clientX: to.x, clientY: to.y })
  }
  /** One box, selected, fitted at 44 %: a long line far below stretches
   *  the fit. */
  const zoomedOut = (box: { w: number; h: number }): BoardRecord => ({
    name: "far",
    revision: 2,
    shapes: [
      { id: "s", kind: "rect", x: 0, y: 0, ...box },
      { id: "long", kind: "line", from: { x: 0, y: 400 }, to: { x: 720 / 0.44, y: 400 } },
    ],
    selection: ["s"],
  })

  for (const pointerType of ["mouse", "pen", "touch"] as const) {
    test(`at 44 %, a ${pointerType} has full, separate corner zones even on a 20×12 box and grabs the intended opposite corner`, () => {
      if (pointerType !== "mouse") setCoarsePointer(true)
      const plan = zoomedOut({ w: 20, h: 12 })
      const cam = fitCamera(plan.shapes, { width: 800, height: 600 })
      expect(cam.scale).toBeCloseTo(0.44, 2)
      const side = pointerType === "mouse" ? 24 : 44
      const mount = () => {
        const it = world()
        const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan })} />)
        const svg = view.getByRole("img", { name: "far" })
        const zones = [...svg.querySelectorAll('[data-hit][data-handle]')]
        expect(zones.map((zone) => zone.getAttribute("data-handle"))).toEqual(["nw", "ne", "sw", "se"])
        for (const zone of zones) {
          expect(Number(zone.getAttribute("width")) * cam.scale).toBeCloseTo(side, 6)
          expect(Number(zone.getAttribute("height")) * cam.scale).toBeCloseTo(side, 6)
        }
        const boxOfZone = (zone: Element) => ({
          x0: Number(zone.getAttribute("x")), y0: Number(zone.getAttribute("y")),
          x1: Number(zone.getAttribute("x")) + Number(zone.getAttribute("width")),
          y1: Number(zone.getAttribute("y")) + Number(zone.getAttribute("height")),
        })
        for (let left = 0; left < zones.length; left += 1) for (let right = left + 1; right < zones.length; right += 1) {
          const a = boxOfZone(zones[left]!), b = boxOfZone(zones[right]!)
          expect(Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0)).toBe(false)
        }
        return { it, view, svg, zones }
      }
      for (const corner of ["nw", "se"] as const) {
        const { it, view, svg, zones } = mount()
        const on = { x: cam.x + (corner === "se" ? 20 * cam.scale : 0), y: cam.y + (corner === "se" ? 12 * cam.scale : 0) }
        const outward = corner === "nw" ? -10 : 10
        const from = { x: on.x + outward, y: on.y + outward }
        const target = zones.find((zone) => zone.getAttribute("data-handle") === corner)!
        dragFrom(svg, cam, pointerType, from, { x: outward, y: outward }, target)
        const grown = 10 / cam.scale
        expect(it.patches[0]?.ops).toMatchObject([{ op: "set", id: "s", fields: corner === "nw"
          ? { x: expect.closeTo(-grown, 6), y: expect.closeTo(-grown, 6), w: expect.closeTo(20 + grown, 6), h: expect.closeTo(12 + grown, 6) }
          : { x: 0, y: 0, w: expect.closeTo(20 + grown, 6), h: expect.closeTo(12 + grown, 6) } }])
        view.unmount()
      }
      {
        const { it, view, svg } = mount()
        const center = { x: cam.x + 10 * cam.scale, y: cam.y + 6 * cam.scale }
        const target = hitAt(svg, cam, center)
        dragFrom(svg, cam, pointerType, center, { x: 20, y: 0 }, target)
        expect(it.patches[0]?.ops).toMatchObject([{ op: "set", id: "s", fields: {
          x: expect.closeTo(20 / cam.scale, 6), y: 0,
        } }])
        expect((it.patches[0]?.ops[0] as { fields?: object } | undefined)?.fields).not.toHaveProperty("w")
        view.unmount()
      }
      if (pointerType === "touch") {
        const { it, view, svg } = mount()
        /* All four visible 12 px squares overlap on this 8.8×5.3 px box.
           Even if the browser hands us SE's topmost square, a press nearest
           NW must grab NW. */
        const covered = svg.querySelector('[data-handle="se"]:not([data-hit])')!
        dragFrom(svg, cam, pointerType, { x: cam.x + 1, y: cam.y + 1 }, { x: -10, y: -10 }, covered)
        const grown = 10 / cam.scale
        expect(it.patches[0]?.ops).toMatchObject([{ op: "set", id: "s", fields: { x: expect.closeTo(-grown, 6), y: expect.closeTo(-grown, 6), w: expect.closeTo(20 + grown, 6), h: expect.closeTo(12 + grown, 6) } }])
        view.unmount()
      }
    })
  }

  for (const [pointerType, box, onSquare] of [
    ["touch", { w: 160, h: 56 }, 5],
    ["pen", { w: 160, h: 56 }, 5],
    ["mouse", { w: 40, h: 40 }, 3],
  ] as const) {
    test(`zoomed out to 44 % with a ${pointerType}, a ${box.w}×${box.h} box's NW square grabs its own corner and its body still moves it`, () => {
      if (pointerType !== "mouse") setCoarsePointer(true)
      const plan = zoomedOut(box)
      const cam = fitCamera(plan.shapes, { width: 800, height: 600 })
      expect(cam.scale).toBeCloseTo(0.44, 2)
      const mount = () => {
        const it = world()
        const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan })} />)
        return { it, view, svg: view.getByRole("img", { name: "far" }) }
      }
      const nw = { x: cam.x, y: cam.y }
      /* The lower part of the NW square, just below the corner, dragged
         10 px up and out: the NW corner follows, the SE corner stays. */
      const grabbed = mount()
      dragFrom(grabbed.svg, cam, pointerType, { x: nw.x, y: nw.y + onSquare }, { x: -10, y: -10 })
      const out = 10 / cam.scale
      expect(grabbed.it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "s", fields: { x: -out, y: -out, w: box.w + out, h: box.h + out } }]])
      grabbed.view.unmount()
      /* Inside the box, off the squares, a press drags the box itself —
         however near a corner it lands, and at the box's very middle —
         whether the browser hands it the box or, where the box leaves
         its fill unpainted, the corner's zone. */
      for (const at of [
        { x: nw.x + 9, y: nw.y + 8 },
        { x: nw.x + (box.w / 2) * cam.scale, y: nw.y + (box.h / 2) * cam.scale },
      ]) {
        for (const through of ["box", "zone"] as const) {
          const { it, view, svg } = mount()
          const target = through === "box" ? hitAt(svg, cam, at) : svg.querySelector('[data-hit][data-handle="nw"]')!
          if (through === "box") expect(target.getAttribute("data-hit")).toBeNull()
          dragFrom(svg, cam, pointerType, at, { x: 20, y: 0 }, target)
          expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "s", fields: { x: expect.closeTo(20 / cam.scale, 6), y: 0 } }]])
          view.unmount()
        }
      }
    })
  }

  test("a selected corner's zone gives way to a neighbour under it, and to a linked card's own door", () => {
    /* "a" is picked; "b" stands 6 units right of it, inside the reach of
       a's NE zone; "w" is a linked card, picked in turn below. */
    const plan: BoardRecord = {
      name: "near",
      revision: 2,
      shapes: [
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
        { id: "b", kind: "rect", x: 106, y: 0, w: 100, h: 40 },
        { id: "w", kind: "rect", x: 0, y: 200, w: 100, h: 40, text: "worker", link: { session: "sess-w1" } },
      ],
      selection: ["a"],
    }
    const cam = fitCamera(plan.shapes, { width: 800, height: 600 })
    const onScreen = (x: number, y: number) => ({ x: x * cam.scale + cam.x, y: y * cam.scale + cam.y })
    const mount = (selection: string[]) => {
      const opened: string[] = []
      const it = world()
      const view = render(
        <BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: { ...plan, selection } })} resolveSession={it.resolveSession} onOpenSession={(id) => opened.push(id)} />,
      )
      return { it, opened, view, svg: view.getByRole("img", { name: "near" }) }
    }
    /* 8 px right of a's NE corner and 6 down: in its zone, off its square,
       on b. b's painted body lies over the zone, so the browser hands b the
       press; and where a neighbour's body is unpainted and the zone takes
       the press, the zone yields it all the same. Either way b is picked. */
    const onB = onScreen(100 + 8 / cam.scale, 6 / cam.scale)
    for (const through of ["b", "zone"] as const) {
      const { it, view, svg } = mount(["a"])
      const target = through === "zone" ? svg.querySelector('[data-hit][data-handle="ne"]')! : hitAt(svg, cam, onB)
      if (through === "b") expect(target.getAttribute("data-hit")).toBeNull()
      /* The up is the sheet's: the press captured the pointer, and the
         zones stand down mid-gesture. */
      fireEvent.pointerDown(target, { clientX: onB.x, clientY: onB.y, button: 0, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: onB.x, clientY: onB.y, pointerId: 1 })
      expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "select", ids: ["b"] }]])
      view.unmount()
    }
    /* The card picked, a click 8 px inside its NW corner — in the corner's
       zone, off its square — opens it and changes nothing. */
    const { it, opened, svg } = mount(["w"])
    const inCard = onScreen(8 / cam.scale, 200 + 8 / cam.scale)
    const door = hitAt(svg, cam, inCard)
    expect(door.closest("[data-glance]")?.getAttribute("data-glance")).toBe("w")
    press(door, inCard)
    fireEvent.click(door, { clientX: inCard.x, clientY: inCard.y })
    expect(opened).toEqual(["sess-w1"])
    expect(it.patches).toEqual([])
  })

  test("the island stands clear of the handles' zones: 16 px above the selection under a mouse, 22 under a finger", () => {
    /* One box mid-sheet, with room above it for the island. */
    const tall: BoardRecord = {
      name: "tall",
      revision: 2,
      shapes: [
        { id: "top", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
        { id: "mid", kind: "rect", x: 0, y: 300, w: 100, h: 40 },
        { id: "foot", kind: "rect", x: 0, y: 600, w: 100, h: 40 },
      ],
      selection: ["mid"],
    }
    const tallCamera = fitCamera(tall.shapes, { width: 800, height: 600 })
    const midTop = 300 * tallCamera.scale + tallCamera.y
    const at = { x: 50 * tallCamera.scale + tallCamera.x, y: 320 * tallCamera.scale + tallCamera.y }
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={it.client} session={session({ plan: tall })} />)
    const svg = view.getByRole("img", { name: "tall" })
    /* The island's foot, by its placed top and its (unmeasured) guessed height of 32. */
    const foot = () => Number.parseFloat((view.container.querySelector("[data-island]") as HTMLElement).style.top) + 32
    expect(midTop - foot()).toBeCloseTo(16, 6)
    fireEvent.pointerDown(svg, { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 2, pointerType: "touch" })
    fireEvent.pointerUp(svg, { clientX: at.x, clientY: at.y, button: 0, pointerId: 2, pointerType: "touch" })
    expect(midTop - foot()).toBeCloseTo(22, 6)
  })
})

test("two shapes with colliding UUID prefixes both remain on the board", async () => {
  const { applyBoardPatch } = await import("../../../../apps/daemon/src/sessions/session-boards")
  const { IdsContext } = await import("../platform/ids")
  const ids = ["12345678-0000-4000-8000-000000000001", "123456ab-0000-4000-8000-000000000002"]
  let nextId = 0
  const mint = () => {
    const id = ids[nextId++]
    if (id === undefined) throw new Error("The fixture holds only two shape ids.")
    return id
  }
  const initial: BoardRecord = { revision: 0, shapes: [] }
  let boards: Record<string, BoardRecord> | undefined = { plan: initial }
  const client = createFakeTendClient({ status: "ready", snapshot: { revision: 1, stations: [] }, settings: { appearance: "light", stationsDirectory: "/test/stations" } }, {
    patchBoard: async (input) => {
      boards = applyBoardPatch(boards, input.board, input.ops, () => true)
    },
  })
  const view = render(
    <IdsContext.Provider value={mint}>
      <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session({ plan: initial })} />
    </IdsContext.Provider>,
  )
  const svg = view.container.querySelector("svg[data-board]")!
  fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
  press(svg, { x: 300, y: 300 })
  await settleBoardRequests()
  fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
  press(svg, { x: 500, y: 300 })
  await settleBoardRequests()
  expect(boards?.plan?.shapes.map(shape => shape.id)).toEqual(ids.map(id => `s-${id}`))
  expect(view.container.querySelectorAll('[data-shape]')).toHaveLength(2)
  expect(view.queryByText(/already holds a shape/)).toBeNull()
})
