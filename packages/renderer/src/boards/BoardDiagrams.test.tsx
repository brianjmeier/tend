/**
 * A Mermaid diagram on the Board, from the outside (BD-53): drawn once
 * from an injected renderer and never again for a move, a resize, a pan
 * or a pinch; drawn once more for a flip of appearance; a result that
 * lands mid-gesture held until the hand is still; the faces for a broken
 * source, for ZenUML and for a Mermaid that would not load, with its
 * Retry; and the source editor — opened by a double-click or Enter,
 * redrawing as the draft rests, committing one `set` on ⌘Enter, nothing
 * for an unchanged draft, the draft dropped by Esc, a draft the wire
 * cannot carry refused in words and kept whole.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import { mermaidDigest } from "../../../boards/src/board-mermaid"
import type { BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { REQUEST_BODY_BOUND } from "../../../protocol/src/request-limits"
import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry"
import { diagramThemeOf } from "../../../kit/src/board-diagram-theme"
import { BoardCanvas, DIAGRAM_DRAFT_MS, type DiagramTimers } from "./BoardCanvas"
import { DiagramCache, renderTokenOf } from "./diagram-cache"
import { DIAGRAM_EDITOR_LABEL, DIAGRAM_EMPTY_REFUSAL } from "./MermaidEditor"
import { DIAGRAM_BROKEN_TITLE, DIAGRAM_RETRY_LABEL, MermaidFace } from "./MermaidShape"
import { MERMAID_LOAD_FAILURE, mermaidRenderer, SOURCE_TOO_LONG, ZENUML_REFUSAL, type DiagramRenderer, type DiagramResult } from "./mermaid-render"

afterEach(cleanup)
afterEach(() => {
  document.documentElement.removeAttribute("data-appearance")
})

const SOURCE = "sequenceDiagram\n  Agent->>Daemon: board.patch\n"
const diagram: BoardShape = { id: "flow", kind: "mermaid", x: 0, y: 0, w: 400, h: 300, source: SOURCE }
const flat = { x: 0, y: 0, scale: 1 }

const session = (board: BoardRecord): TendBoardSession => ({
  id: "sess-plan",
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: { plan: board },
  } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

/* No <style> here: happy-dom's parser swallows what follows one. The
   real drawing's scoped style is proved in Chromium by the gate. */
const svgFor = (id: string) => `<svg id="${id}" width="100%" viewBox="0 0 800 300"><g class="actor"><marker id="${id}_arrow"/><rect width="800" height="300"/></g></svg>`

/** A renderer that records every ask and answers as told: at once by
 *  `answer`, or later by hand when `answer` gives nothing. */
const recording = (answer: (source: string) => DiagramResult | undefined = (source) => ({ svg: svgFor(renderTokenOf(mermaidDigest(source))) })) => {
  const calls: { id: string; source: string; appearance: string; settle: (result: DiagramResult) => void }[] = []
  const renderer: DiagramRenderer = {
    render: (id, source, theme) =>
      new Promise((resolve) => {
        calls.push({ id, source, appearance: theme.appearance, settle: resolve })
        const now = answer(source)
        if (now !== undefined) resolve(now)
      }),
    parse: () => Promise.resolve(undefined),
    registered: () => Promise.resolve([]),
  }
  return { calls, renderer }
}

/** A clock and a scheduler driven by hand. */
const timers = () => {
  let time = 1000
  const queued: { fn: () => void; at: number }[] = []
  const held: DiagramTimers = {
    now: () => time,
    schedule: (fn, ms) => {
      const entry = { fn, at: time + ms }
      queued.push(entry)
      return () => {
        const index = queued.indexOf(entry)
        if (index !== -1) queued.splice(index, 1)
      }
    },
  }
  return {
    held,
    pending: () => queued.length,
    advance: (ms: number) => {
      time += ms
      for (const entry of [...queued].sort((a, b) => a.at - b.at)) {
        if (entry.at > time) break
        queued.splice(queued.indexOf(entry), 1)
        entry.fn()
      }
    },
  }
}

const world = () => {
  const patches: BoardPatchInput[] = []
  const client = createFakeTendClient({ status: "ready" } as never, {
    patchBoard: (input) => {
      patches.push(input)
      return Promise.resolve()
    },
  })
  return { client, patches }
}

const settle = () => act(async () => {})

/** The sheet with the select tool in hand. */
const open = (it: ReturnType<typeof world>, renderer: DiagramRenderer, board: BoardRecord = { revision: 2, shapes: [diagram] }, extra: Record<string, unknown> = {}) => {
  const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={session(board)} initialCamera={flat} diagrams={renderer} {...extra} />)
  fireEvent.click(view.getByRole("button", { name: "Select" }))
  return view
}

const drawing = (view: ReturnType<typeof render>, id = "flow") => view.container.querySelector(`[data-shape="${id}"] [data-diagram-drawing]`)
const face = (view: ReturnType<typeof render>, id = "flow") => view.container.querySelector(`[data-shape="${id}"] [data-diagram-face]`)
const source = (view: ReturnType<typeof render>) => view.queryByRole("textbox", { name: DIAGRAM_EDITOR_LABEL }) as HTMLTextAreaElement | null

describe("a Mermaid diagram on the Board", () => {
  test("warns that deleting a saved block clears the whole Undo history", async () => {
    const it = world()
    const previous = window.confirm
    const messages: string[] = []
    let allow = false
    window.confirm = (message) => { messages.push(String(message)); return allow }
    try {
      const view = open(it, recording().renderer, { revision: 2, shapes: [diagram], selection: ["flow"] })
      const svg = view.getByRole("img", { name: "plan" })
      fireEvent.pointerDown(svg, { clientX: 200, clientY: 150, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      await settle()
      expect((view.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(false)
      fireEvent.keyDown(window, { key: "Delete" })
      expect(messages).toEqual(["Delete this older Mermaid block? This clears the board's entire Undo and Redo history; this removal cannot be undone."])
      expect(it.patches).toHaveLength(1)
      expect((view.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(false)
      allow = true
      fireEvent.keyDown(window, { key: "Delete" })
      await settle()
      expect(it.patches.at(-1)?.ops).toEqual([{ op: "remove", id: "flow" }])
      expect((view.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true)
    } finally {
      window.confirm = previous
    }
  })

  test("a refused legacy deletion keeps earlier Undo history and restores the block", async () => {
    const previous = window.confirm
    window.confirm = () => true
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        patches.push(input)
        return input.ops.some((op) => op.op === "remove" && op.id === "flow")
          ? Promise.reject(new Error("deletion refused"))
          : Promise.resolve()
      },
    })
    try {
      const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={client} session={session({ revision: 2, shapes: [diagram], selection: ["flow"] })} initialCamera={flat} diagrams={recording().renderer} />)
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      const svg = view.getByRole("img", { name: "plan" })
      fireEvent.pointerDown(svg, { clientX: 200, clientY: 150, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      await settle()
      const undo = view.getByRole("button", { name: "Undo" }) as HTMLButtonElement
      expect(undo.disabled).toBe(false)
      fireEvent.keyDown(window, { key: "Delete" })
      await settle()
      expect(view.getByRole("status").textContent).toBe("deletion refused")
      expect(view.container.querySelector('[data-shape="flow"]')).not.toBeNull()
      expect(undo.disabled).toBe(false)
      fireEvent.click(undo)
      expect(patches.at(-1)?.ops).toEqual([{ op: "replace", shape: diagram }])
    } finally {
      window.confirm = previous
    }
  })

  test("a stroke made while legacy deletion is pending keeps its Undo after acceptance", async () => {
    const previous = window.confirm
    window.confirm = () => true
    let acceptDeletion!: () => void
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        patches.push(input)
        return input.ops.some((op) => op.op === "remove" && op.id === "flow")
          ? new Promise<void>((resolve) => { acceptDeletion = resolve })
          : Promise.resolve()
      },
    })
    try {
      const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={client} session={session({ revision: 2, shapes: [diagram], selection: ["flow"] })} initialCamera={flat} diagrams={recording().renderer} />)
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      const svg = view.getByRole("img", { name: "plan" })
      fireEvent.pointerDown(svg, { clientX: 200, clientY: 150, button: 0, pointerId: 1 })
      fireEvent.pointerMove(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      fireEvent.pointerUp(svg, { clientX: 260, clientY: 190, pointerId: 1 })
      await settle()
      fireEvent.keyDown(window, { key: "Delete" })
      expect(patches.at(-1)?.ops).toEqual([{ op: "remove", id: "flow" }])
      fireEvent.click(view.getByRole("button", { name: "Rectangle" }))
      fireEvent.pointerDown(svg, { clientX: 500, clientY: 80, button: 0, pointerId: 2 })
      fireEvent.pointerMove(svg, { clientX: 550, clientY: 120, pointerId: 2 })
      fireEvent.pointerUp(svg, { clientX: 550, clientY: 120, pointerId: 2 })
      await settle()
      const newStroke = patches.at(-1)?.ops
      expect(newStroke?.[0]).toMatchObject({ op: "add", shape: { kind: "rect" } })
      await act(async () => { acceptDeletion() })
      const undo = view.getByRole("button", { name: "Undo" }) as HTMLButtonElement
      expect(undo.disabled).toBe(false)
      fireEvent.click(undo)
      expect(patches.at(-1)?.ops).toEqual([{ op: "remove", id: (newStroke![0] as { shape: { id: string } }).shape.id }])
      await settle()
      expect((view.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true)
    } finally {
      window.confirm = previous
    }
  })

  test("is drawn once, fitted in its box under the shape's own id, and a move, a resize, a pan and a pinch never draw it again", async () => {
    const it = world()
    const draws = recording()
    const view = open(it, draws.renderer, { revision: 2, shapes: [diagram], selection: ["flow"] })
    expect(face(view)?.textContent).toBe("Mermaid sequenceDiagram")
    await settle()
    expect(draws.calls).toHaveLength(1)
    expect(draws.calls[0]!.source).toBe(SOURCE)
    expect(draws.calls[0]!.id).toBe(renderTokenOf(mermaidDigest(SOURCE)))
    const drawn = drawing(view)!
    /* The drawing's viewport is the box inside its 12px inset, and clips. */
    expect([drawn.getAttribute("x"), drawn.getAttribute("y"), drawn.getAttribute("width"), drawn.getAttribute("height")]).toEqual(["12", "12", "376", "276"])
    expect(drawn.getAttribute("overflow")).toBe("hidden")
    expect(drawn.getAttribute("pointer-events")).toBe("none")
    /* The shape's own stroke never reaches the drawing: SVG's initial
       paint is restored at the viewport. */
    expect((drawn as unknown as { style: CSSStyleDeclaration }).style.stroke).toBe("none")
    expect((drawn as unknown as { style: CSSStyleDeclaration }).style.fill).toBe("#000")
    const mount = drawn.querySelector("[data-diagram-mount]")!
    expect(mount.getAttribute("id")).toBe("tend-mmd-flow")
    expect(mount.innerHTML).toContain('id="tend-mmd-flow_arrow"')
    expect(mount.innerHTML).not.toContain(renderTokenOf(mermaidDigest(SOURCE)))
    /* 800×300 into 376×276: scale 376/800, centred down the viewport. */
    expect(mount.getAttribute("transform")).toBe("translate(0 67.5) scale(0.47)")
    expect(face(view)).toBeNull()
    const svg = view.getByRole("img", { name: "plan" })
    /* A move draws the same shape live under its own id; the up sends one
       set of x and y. */
    fireEvent.pointerDown(svg, { clientX: 200, clientY: 150, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 260, clientY: 190, pointerId: 1 })
    expect(drawing(view)).not.toBeNull()
    expect(drawing(view)?.querySelector("[data-diagram-mount]")?.getAttribute("id")).toBe(mount.getAttribute("id"))
    expect(view.container.querySelectorAll('[id="tend-mmd-flow"]')).toHaveLength(1)
    fireEvent.pointerUp(svg, { clientX: 260, clientY: 190, pointerId: 1 })
    await settle()
    expect(it.patches.at(-1)!.ops).toEqual([{ op: "set", id: "flow", fields: { x: 60, y: 40 } }])
    /* A resize by the corner handle. */
    const handle = view.container.querySelector('[data-handle="se"]')!
    fireEvent.pointerDown(handle, { clientX: 460, clientY: 340, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 560, clientY: 300, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 560, clientY: 300, pointerId: 1 })
    await settle()
    expect(it.patches.at(-1)!.ops).toEqual([{ op: "set", id: "flow", fields: { x: 60, y: 40, w: 500, h: 260 } }])
    /* A pan by the middle button, and a pinch. */
    const before = svg.getAttribute("viewBox")
    fireEvent.pointerDown(svg, { clientX: 600, clientY: 500, button: 1, pointerId: 2 })
    fireEvent.pointerMove(svg, { clientX: 640, clientY: 540, pointerId: 2 })
    fireEvent.pointerUp(svg, { clientX: 640, clientY: 540, pointerId: 2 })
    expect(svg.getAttribute("viewBox")).not.toBe(before)
    fireEvent.pointerDown(svg, { clientX: 500, clientY: 500, pointerId: 11, pointerType: "touch", button: 0 })
    fireEvent.pointerDown(svg, { clientX: 600, clientY: 500, pointerId: 12, pointerType: "touch", button: 0 })
    fireEvent.pointerMove(svg, { clientX: 650, clientY: 500, pointerId: 12, pointerType: "touch" })
    fireEvent.pointerUp(svg, { clientX: 650, clientY: 500, pointerId: 12, pointerType: "touch" })
    fireEvent.pointerUp(svg, { clientX: 500, clientY: 500, pointerId: 11, pointerType: "touch" })
    await settle()
    expect(draws.calls).toHaveLength(1)
    expect(drawing(view)).not.toBeNull()
  })

  test("a flip of appearance draws once more, in the other appearance, and flipping back finds the first drawing", async () => {
    const it = world()
    const draws = recording()
    const view = open(it, draws.renderer)
    await settle()
    expect(draws.calls.map((call) => call.appearance)).toEqual(["light"])
    await act(async () => {
      document.documentElement.setAttribute("data-appearance", "dark")
    })
    await settle()
    expect(draws.calls.map((call) => call.appearance)).toEqual(["light", "dark"])
    expect(drawing(view)).not.toBeNull()
    await act(async () => {
      document.documentElement.setAttribute("data-appearance", "light")
    })
    await settle()
    expect(draws.calls).toHaveLength(2)
    expect(drawing(view)).not.toBeNull()
  })

  test("a drawing that lands mid-gesture waits until the hand is still", async () => {
    const it = world()
    const draws = recording(() => undefined)
    const view = open(it, draws.renderer)
    await settle()
    expect(draws.calls).toHaveLength(1)
    expect(face(view)?.getAttribute("data-diagram-face")).toBe("drawing")
    const svg = view.getByRole("img", { name: "plan" })
    fireEvent.pointerDown(svg, { clientX: 200, clientY: 150, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 230, clientY: 150, pointerId: 1 })
    await act(async () => {
      draws.calls[0]!.settle({ svg: svgFor(draws.calls[0]!.id) })
    })
    await settle()
    /* Landed, but the hand is moving: the live shape still shows the face. */
    expect(face(view)?.getAttribute("data-diagram-face")).toBe("drawing")
    expect(view.container.querySelector("[data-diagram-drawing]")).toBeNull()
    fireEvent.pointerUp(svg, { clientX: 230, clientY: 150, pointerId: 1 })
    await settle()
    expect(drawing(view)).not.toBeNull()
    expect(draws.calls).toHaveLength(1)
  })

  test("a source Mermaid could not draw keeps its box in a brick frame and says where, whole in its title", async () => {
    const it = world()
    const draws = recording(() => ({ error: { line: 2, message: "Expecting 'NEWLINE', got 'TXT' and a great deal more that will not fit inside the box" } }))
    const view = open(it, draws.renderer)
    await settle()
    const shape = view.container.querySelector('[data-shape="flow"]')!
    expect(shape.querySelector("rect")?.getAttribute("class")).toContain("stroke-board-brick")
    expect(shape.querySelector("rect")?.getAttribute("width")).toBe("400")
    const lines = [...shape.querySelectorAll("[data-diagram-face] tspan")].map((line) => line.textContent)
    expect(lines[0]).toBe(DIAGRAM_BROKEN_TITLE)
    expect(lines[1]!.startsWith("line 2: Expecting 'NEWLINE'")).toBe(true)
    expect(lines[1]!.endsWith("…")).toBe(true)
    expect(shape.querySelector("title")?.textContent).toBe(`${DIAGRAM_BROKEN_TITLE}\nline 2: Expecting 'NEWLINE', got 'TXT' and a great deal more that will not fit inside the box`)
    expect(drawing(view)).toBeNull()
    /* No Mermaid error graphic anywhere on the sheet. */
    expect(view.container.querySelector(".error-icon, .error-text")).toBeNull()
  })

  test("ZenUML is refused in Brian's words by the real door, without loading Mermaid", async () => {
    const it = world()
    const view = open(it, mermaidRenderer, { revision: 2, shapes: [{ ...diagram, source: "zenuml\n  A->B: hi\n" }] })
    await settle()
    const shape = view.container.querySelector('[data-shape="flow"]')!
    expect(shape.querySelector("rect")?.getAttribute("class")).toContain("stroke-board-brick")
    expect([...shape.querySelectorAll("[data-diagram-face] tspan")].map((line) => line.textContent)).toEqual([DIAGRAM_BROKEN_TITLE, ZENUML_REFUSAL])
  })

  test("a Mermaid that would not load says so with a Retry that asks the loader again", async () => {
    const it = world()
    let loads = 0
    const draws = recording(() => ((loads += 1) === 1 ? { failed: true } : undefined))
    const view = open(it, draws.renderer)
    await settle()
    expect(face(view)?.textContent).toBe(MERMAID_LOAD_FAILURE)
    const retry = view.getByRole("button", { name: DIAGRAM_RETRY_LABEL })
    fireEvent.pointerDown(retry, { clientX: 200, clientY: 170, button: 0, pointerId: 1 })
    fireEvent.pointerUp(retry, { clientX: 200, clientY: 170, pointerId: 1 })
    fireEvent.click(retry)
    await settle()
    expect(draws.calls).toHaveLength(2)
    /* The press was the pill's own: no pick, no patch. */
    expect(it.patches).toEqual([])
    await act(async () => {
      draws.calls[1]!.settle({ svg: svgFor(draws.calls[1]!.id) })
    })
    await settle()
    expect(drawing(view)).not.toBeNull()
    expect(view.queryByRole("button", { name: DIAGRAM_RETRY_LABEL })).toBeNull()
  })

  test("the Retry pill is in the tab order, and Enter or Space presses it", async () => {
    const it = world()
    let loads = 0
    const draws = recording(() => ((loads += 1) < 3 ? { failed: true } : undefined))
    const view = open(it, draws.renderer)
    await settle()
    const retry = view.getByRole("button", { name: DIAGRAM_RETRY_LABEL })
    expect(retry.getAttribute("tabindex")).toBe("0")
    fireEvent.keyDown(retry, { key: "Enter" })
    await settle()
    expect(draws.calls).toHaveLength(2)
    /* The load failed again: the pill stands. A letter is not a press;
       Space is, and asks once more (this ask is left unanswered, drawing). */
    fireEvent.keyDown(view.getByRole("button", { name: DIAGRAM_RETRY_LABEL }), { key: "a" })
    await settle()
    expect(draws.calls).toHaveLength(2)
    fireEvent.keyDown(view.getByRole("button", { name: DIAGRAM_RETRY_LABEL }), { key: " " })
    await settle()
    expect(draws.calls).toHaveLength(3)
    expect(view.queryByRole("button", { name: DIAGRAM_RETRY_LABEL })).toBeNull()
    /* No key reached the sheet: nothing was picked, deleted or sent. */
    expect(it.patches).toEqual([])
  })

  test("a drawing the cache let go stays on the sheet and is not drawn again; only a new mount of that source asks", async () => {
    const draws = recording()
    /* A cache of one: the second diagram's ask lets the first's go, mid-flight. */
    const cache = new DiagramCache(draws.renderer, 1)
    const surface = { cache, theme: diagramThemeOf({}, "light"), settled: true, onScreen: true }
    const a: Extract<BoardShape, { kind: "mermaid" }> = { ...diagram, id: "a", source: "pie\n  \"A\" : 1\n" }
    const b: Extract<BoardShape, { kind: "mermaid" }> = { ...diagram, id: "b", x: 500, source: "pie\n  \"B\" : 1\n" }
    const sheet = (shapes: readonly Extract<BoardShape, { kind: "mermaid" }>[]) => (
      <svg>
        {shapes.map((shape) => (
          <g key={shape.id} data-shape={shape.id}>
            <MermaidFace shape={shape} surface={surface} />
          </g>
        ))}
      </svg>
    )
    const view = render(sheet([a, b]))
    await settle()
    expect(draws.calls.map((call) => call.source)).toEqual([a.source, b.source])
    expect(cache.size).toBe(1)
    expect(drawing(view, "a")).not.toBeNull()
    expect(drawing(view, "b")).not.toBeNull()
    expect(view.container.querySelectorAll('[data-diagram="drawing"]')).toHaveLength(0)
    /* The sheet renders again (a pan): neither asks, both stand. */
    view.rerender(sheet([a, b]))
    await settle()
    expect(draws.calls).toHaveLength(2)
    expect(drawing(view, "a")).not.toBeNull()
    expect(drawing(view, "b")).not.toBeNull()
    /* A third shape with the first's source is a new mount: the cache
       forgot that drawing, so it is asked for once more. */
    view.rerender(sheet([a, b, { ...a, id: "c", y: 400 }]))
    await settle()
    expect(draws.calls).toHaveLength(3)
    expect(draws.calls[2]!.source).toBe(a.source)
    expect(drawing(view, "c")).not.toBeNull()
    expect(view.container.querySelectorAll('[data-diagram="drawing"]')).toHaveLength(0)
  })

  test("a diagram outside the camera's view asks for no drawing, so a board with none on screen loads nothing; it asks the moment it comes in", async () => {
    const it = world()
    const draws = recording()
    /* A box in view and a diagram just past the fallback 800×600 viewport at 1:1. */
    const box: BoardShape = { id: "note", kind: "rect", x: 40, y: 40, w: 160, h: 56, text: "here" }
    const far: BoardShape = { ...diagram, x: 1200, y: 0 }
    const view = open(it, draws.renderer, { revision: 2, shapes: [box, far] })
    await settle()
    expect(draws.calls).toEqual([])
    expect(view.container.querySelector('[data-shape="flow"] rect[data-diagram]')?.getAttribute("data-diagram")).toBe("drawing")
    expect(drawing(view)).toBeNull()
    /* A pan by the middle button brings it in: asked for once, and drawn. */
    const svg = view.getByRole("img", { name: "plan" })
    fireEvent.pointerDown(svg, { clientX: 600, clientY: 300, button: 1, pointerId: 2 })
    fireEvent.pointerMove(svg, { clientX: 100, clientY: 300, pointerId: 2 })
    fireEvent.pointerUp(svg, { clientX: 100, clientY: 300, pointerId: 2 })
    await settle()
    expect(draws.calls.map((call) => call.source)).toEqual([SOURCE])
    expect(drawing(view)).not.toBeNull()
    /* Panned back out: the drawing it holds stands, and nothing more is asked. */
    fireEvent.pointerDown(svg, { clientX: 100, clientY: 300, button: 1, pointerId: 2 })
    fireEvent.pointerMove(svg, { clientX: 600, clientY: 300, pointerId: 2 })
    fireEvent.pointerUp(svg, { clientX: 600, clientY: 300, pointerId: 2 })
    await settle()
    expect(svg.getAttribute("viewBox")).toBe("0 0 800 600")
    expect(draws.calls).toHaveLength(1)
    expect(drawing(view)).not.toBeNull()
  })

  test("while a source draws, no element on the sheet wears its render id, whatever the shapes are called", async () => {
    const it = world()
    /* Answered by hand, so the first drawing is on the sheet while the second is still drawing. */
    const draws = recording(() => undefined)
    const sequence = "sequenceDiagram\n  A->>B: hi\n"
    const token = renderTokenOf(mermaidDigest(sequence))
    /* A shape named after the sequence source's digest, holding a pie; the sequence source on a second shape. */
    const named: BoardShape = { ...diagram, id: `src-${mermaidDigest(sequence).slice(0, 8)}`, source: "pie\n  \"A\" : 1\n" }
    const second: BoardShape = { ...diagram, id: "b", x: 500, source: sequence }
    const view = open(it, draws.renderer, { revision: 2, shapes: [named, second] })
    await settle()
    expect(draws.calls.map((call) => call.source)).toEqual([named.source, sequence])
    draws.calls[0]!.settle({ svg: svgFor(draws.calls[0]!.id) })
    await settle()
    expect(drawing(view, named.id)).not.toBeNull()
    /* Mermaid finds its drawing with a document-wide id selector: while
       the sequence draws, nothing on the sheet answers to its token. */
    expect(document.querySelector(`[id="${token}"]`)).toBeNull()
    expect(document.querySelectorAll('[id^="tend-mmd_"]')).toHaveLength(0)
    draws.calls[1]!.settle({ svg: svgFor(token) })
    await settle()
    expect(drawing(view, "b")?.querySelector("[data-diagram-mount]")?.getAttribute("id")).toBe("tend-mmd-b")
    expect(drawing(view, named.id)?.querySelector("[data-diagram-mount]")?.getAttribute("id")).toBe(`tend-mmd-${named.id}`)
    expect(document.querySelector(`[id="${token}"]`)).toBeNull()
  })

  test("the island's swatches recolour what beside the diagram can wear a colour, and never ask the daemon to paint the diagram", async () => {
    const it = world()
    const box: BoardShape = { id: "box", kind: "rect", x: 500, y: 0, w: 120, h: 60, text: "beside" }
    const both = open(it, recording().renderer, { revision: 2, shapes: [diagram, box], selection: ["flow", "box"] })
    await settle()
    const island = both.getByRole("toolbar", { name: "Selection" })
    expect(island.textContent).toContain("2 selected")
    fireEvent.click(within(island).getByRole("button", { name: "green" }))
    expect(it.patches.map((sent) => sent.ops)).toEqual([[{ op: "set", id: "box", fields: { color: "green" } }]])
    cleanup()
    /* A diagram alone wears no swatches: there is nothing to paint. */
    const alone = open(it, recording().renderer, { revision: 2, shapes: [diagram], selection: ["flow"] })
    await settle()
    const its = alone.getByRole("toolbar", { name: "Selection" })
    expect(its.textContent).toContain("1 selected")
    expect(within(its).queryByRole("group", { name: "Colour" })).toBeNull()
    expect(within(its).getByRole("button", { name: "Duplicate" })).toBeTruthy()
    expect(it.patches).toHaveLength(1)
  })
})

describe("the source editor", () => {
  test("a double-click opens it on the exact source; the draft redraws once it rests; ⌘Enter commits one set", async () => {
    const it = world()
    const clock = timers()
    const draws = recording((text) => (text.includes("broken") ? { error: { line: 3, message: "Expecting an arrow" } } : { svg: svgFor(renderTokenOf(mermaidDigest(text))) }))
    const view = open(it, draws.renderer, undefined, { diagramTimers: clock.held })
    await settle()
    fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
    const editor = source(view)!
    expect(editor.value).toBe(SOURCE)
    expect(editor.getAttribute("class")).toContain("font-mono")
    /* A long line wraps in the panel, so its start never scrolls out of view. */
    expect(editor.style.whiteSpace).toBe("pre-wrap")
    expect(editor.style.overflowWrap).toBe("anywhere")
    /* The line under the textarea describes it, and announces its changes. */
    const note = () => view.container.querySelector(`#${editor.getAttribute("aria-describedby")!}`)
    expect(note()?.getAttribute("role")).toBe("status")
    expect(note()?.textContent).toBe("Draws as you type.")
    expect(view.container.querySelector("[data-diagram-editor]")?.getAttribute("data-diagram-editor")).toBe("panel")
    /* Typing draws nothing until the draft rests. */
    fireEvent.input(editor, { target: { value: `${SOURCE}  broken\n` } })
    expect(editor.value).toBe(`${SOURCE}  broken\n`)
    expect(draws.calls).toHaveLength(1)
    await act(async () => clock.advance(DIAGRAM_DRAFT_MS - 1))
    expect(draws.calls).toHaveLength(1)
    await act(async () => clock.advance(1))
    await settle()
    expect(draws.calls).toHaveLength(2)
    expect(draws.calls[1]!.source).toBe(`${SOURCE}  broken\n`)
    /* The broken draft clears the drawing and prints its line under the textarea. */
    expect(drawing(view)).toBeNull()
    expect(view.container.querySelector("[data-diagram-error]")?.textContent).toBe("line 3: Expecting an arrow")
    expect(it.patches).toEqual([])
    /* A broken draft can still be committed: one set, the bytes typed. */
    fireEvent.keyDown(editor, { key: "Enter", metaKey: true })
    await settle()
    expect(it.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "flow", fields: { source: `${SOURCE}  broken\n` } }] }])
    expect(source(view)).toBeNull()
    /* Undo is one replace of the prior shape, whole. */
    fireEvent.keyDown(window, { key: "z", metaKey: true })
    await settle()
    expect(it.patches[1]!.ops).toEqual([{ op: "replace", shape: diagram }])
  })

  test("Enter opens it on the selected diagram, a typed letter does not, Esc drops the draft and the cached drawing returns", async () => {
    const it = world()
    const clock = timers()
    const draws = recording()
    const view = open(it, draws.renderer, { revision: 2, shapes: [diagram], selection: ["flow"] }, { diagramTimers: clock.held })
    await settle()
    fireEvent.keyDown(document.body, { key: "x" })
    expect(source(view)).toBeNull()
    fireEvent.keyDown(document.body, { key: "Enter" })
    const editor = source(view)!
    fireEvent.input(editor, { target: { value: "pie\n  \"A\" : 1\n" } })
    await act(async () => clock.advance(DIAGRAM_DRAFT_MS))
    await settle()
    expect(draws.calls).toHaveLength(2)
    expect(drawing(view)?.innerHTML).toContain("tend-mmd-flow")
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(source(view)).toBeNull()
    await settle()
    expect(it.patches).toEqual([])
    expect(draws.calls).toHaveLength(2)
    expect(drawing(view)).not.toBeNull()
    /* An unchanged draft commits nothing. */
    fireEvent.keyDown(document.body, { key: "Enter" })
    fireEvent.keyDown(source(view)!, { key: "Enter", ctrlKey: true })
    await settle()
    expect(source(view)).toBeNull()
    expect(it.patches).toEqual([])
  })

  test("a blur commits, and a draft the wire cannot carry is refused in words and kept whole", async () => {
    const it = world()
    const clock = timers()
    const draws = recording()
    const view = open(it, draws.renderer, undefined, { diagramTimers: clock.held })
    await settle()
    fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
    const editor = source(view)!
    /* 40,000 quotes stay under the source bound, and escape to twice that on the wire. */
    const heavy = `pie\n${'"'.repeat(40_000)}`
    fireEvent.input(editor, { target: { value: heavy } })
    fireEvent.keyDown(editor, { key: "Enter", metaKey: true })
    await settle()
    expect(it.patches).toEqual([])
    const refusal = view.getByRole("alert")
    expect(refusal.textContent).toContain(`the board takes up to ${REQUEST_BODY_BOUND.toLocaleString("en-US")}`)
    expect(source(view)!.value).toBe(heavy)
    /* Shortened, the blur sends it. */
    fireEvent.input(editor, { target: { value: "pie\n  \"A\" : 1\n" } })
    expect(view.queryByRole("alert")).toBeNull()
    fireEvent.blur(editor)
    await settle()
    expect(it.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "flow", fields: { source: "pie\n  \"A\" : 1\n" } }] }])
    expect(clock.pending()).toBe(0)
  })

  test("an emptied draft, and one over the source bound that still fits the wire, are refused in words and kept — never sent for the daemon to refuse", async () => {
    const it = world()
    const draws = recording()
    const view = open(it, draws.renderer, undefined, { diagramTimers: timers().held })
    await settle()
    fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
    const editor = source(view)!
    fireEvent.input(editor, { target: { value: "" } })
    fireEvent.blur(editor)
    await settle()
    expect(it.patches).toEqual([])
    expect(view.getByRole("alert").textContent).toBe(DIAGRAM_EMPTY_REFUSAL)
    expect(source(view)!.value).toBe("")
    /* 50,001 ASCII characters: under the 64 KiB wire, over what a diagram keeps. */
    const long = `pie\n${"%".repeat(BOARD_MAX_MERMAID_CHARS - 3)}`
    expect(long.length).toBe(BOARD_MAX_MERMAID_CHARS + 1)
    fireEvent.input(editor, { target: { value: long } })
    expect(view.queryByRole("alert")).toBeNull()
    fireEvent.keyDown(editor, { key: "Enter", metaKey: true })
    await settle()
    expect(it.patches).toEqual([])
    expect(view.getByRole("alert").textContent).toContain(SOURCE_TOO_LONG)
    expect(source(view)!.value).toBe(long)
    /* One character fewer is the bound itself, and it goes. */
    fireEvent.input(editor, { target: { value: long.slice(0, -1) } })
    fireEvent.keyDown(editor, { key: "Enter", metaKey: true })
    await settle()
    expect(it.patches).toHaveLength(1)
    expect(source(view)).toBeNull()
  })

  test("on a phone the editor is a sheet at the foot with Apply and Cancel, and the camera brings the shape into the upper half", async () => {
    const it = world()
    const draws = recording()
    const far: BoardShape = { ...diagram, x: 2000, y: 2000 }
    const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={session({ revision: 2, shapes: [far] })} initialCamera={flat} diagrams={draws.renderer} companion="phone" viewer={{ kind: "phone", name: "iPhone" }} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    await settle()
    fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
    expect(view.container.querySelector("[data-diagram-editor]")?.getAttribute("data-diagram-editor")).toBe("sheet")
    /* The strip gives the sheet its foot. */
    expect(view.queryByRole("button", { name: "Select" })).toBeNull()
    const svg = view.getByRole("img", { name: "plan" })
    const [x, y] = svg.getAttribute("viewBox")!.split(" ").map(Number)
    /* The fallback viewport is 800×600: the shape's centre (2200, 2150)
       sits at screen (400, 162). */
    expect(2200 - x!).toBe(400)
    expect(2150 - y!).toBe(162)
    fireEvent.input(source(view)!, { target: { value: "pie\n" } })
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    await settle()
    expect(source(view)).toBeNull()
    expect(it.patches).toEqual([])
    fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
    fireEvent.input(source(view)!, { target: { value: "pie\n" } })
    fireEvent.click(view.getByRole("button", { name: "Apply" }))
    await settle()
    expect(it.patches).toEqual([{ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "flow", fields: { source: "pie\n" } }] }])
  })

  test("the open phone editor follows visual viewport resize and scroll without a parent render, then releases its listeners", async () => {
    const prior = Object.getOwnPropertyDescriptor(window, "visualViewport")
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>()
    const visual = {
      height: 700,
      offsetTop: 0,
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        const handlers = listeners.get(type) ?? new Set<EventListenerOrEventListenerObject>()
        handlers.add(listener)
        listeners.set(type, handlers)
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        listeners.get(type)?.delete(listener)
      },
      dispatch(type: string) {
        const event = new Event(type)
        for (const listener of listeners.get(type) ?? []) {
          if (typeof listener === "function") listener(event)
          else listener.handleEvent(event)
        }
      },
    }
    Object.defineProperty(window, "visualViewport", { configurable: true, value: visual })
    try {
      const it = world()
      const draws = recording()
      const view = render(<BoardCanvas fitting="whole" prefersReducedMotion={() => true} client={it.client} session={session({ revision: 2, shapes: [diagram] })} initialCamera={flat} diagrams={draws.renderer} companion="phone" viewer={{ kind: "phone", name: "iPhone" }} />)
      const sheet = view.container.querySelector('[data-sheet] > div')!
      Object.defineProperty(sheet, "getBoundingClientRect", { value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 }) })
      fireEvent.click(view.getByRole("button", { name: "Select" }))
      await settle()
      fireEvent.dblClick(view.container.querySelector('[data-shape="flow"] rect')!)
      const editor = view.container.querySelector<HTMLElement>("[data-diagram-editor]")!
      expect(editor.style.height).toBe("270px")
      expect(editor.style.bottom).toBe("0px")
      expect(listeners.get("resize")?.size).toBe(1)
      expect(listeners.get("scroll")?.size).toBe(1)

      visual.height = 300
      act(() => visual.dispatch("resize"))
      expect(editor.style.height).toBe("135px")
      expect(editor.style.bottom).toBe("300px")

      visual.offsetTop = 100
      act(() => visual.dispatch("scroll"))
      expect(editor.style.bottom).toBe("200px")

      fireEvent.click(view.getByRole("button", { name: "Cancel" }))
      expect(listeners.get("resize")?.size).toBe(0)
      expect(listeners.get("scroll")?.size).toBe(0)
    } finally {
      if (prior === undefined) Reflect.deleteProperty(window, "visualViewport")
      else Object.defineProperty(window, "visualViewport", prior)
    }
  })
})
