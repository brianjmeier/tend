
import { setCoarsePointer } from "../../test-support/test-dom"
import { CANVAS_TEST_PROPS, shownBoardText } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"
import { compile } from "tailwindcss"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { installScreenMark } from "../../../kit/src/screen"
import { setScreenWidth } from "../../test-support/test-dom"
import { BoardCanvas, fitCamera, pathWidthOf } from "./BoardCanvas"
import { DOUBLE_TAP_MS } from "./double-tap"
import { DIAGRAM_EDITOR_LABEL } from "./MermaidEditor"
import type { DiagramRenderer } from "./mermaid-render"

const TEST_HAND = { kind: "tablet", name: "iPad" } as const

afterEach(cleanup)

const session = (): TendBoardSession => ({
  id: "sess-1",
  callsign: "called-sess-1",
  identityRevision: 0,
  displayName: "Notifications rollout",
  alive: true,
  machine: "local",
  terminal: "pi",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0, asks: { waiting: 0, open: 0 },
    boards: {
      plan: {
        name: "rollout",
        revision: 2,
        shapes: [{ id: "intake", kind: "rect", x: 40, y: 60, w: 160, h: 56, text: "intake" }],
      },
    },
  },
})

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

const pen = (pointerId = 7) => ({ pointerId, pointerType: "pen", button: 0, buttons: 1 })
const finger = (pointerId: number) => ({ pointerId, pointerType: "touch", button: 0, buttons: 1 })

const open = (it: ReturnType<typeof world>) => {
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={session()} companion="tablet" />)
  fireEvent.click(view.getByRole("button", { name: "Pencil" }))
  return { view, svg: view.getByRole("img", { name: "rollout" }) }
}

const stroke = (svg: HTMLElement, who: ReturnType<typeof pen>, extra: Record<string, unknown> = {}) => {
  fireEvent.pointerDown(svg, { ...who, clientX: 300, clientY: 300, ...extra })
  fireEvent.pointerMove(svg, { ...who, clientX: 330, clientY: 330, ...extra })
  fireEvent.pointerMove(svg, { ...who, clientX: 370, clientY: 340, ...extra })
  fireEvent.pointerUp(svg, { ...who, clientX: 370, clientY: 340, buttons: 0, pressure: 0 })
}

const zoomOf = (view: ReturnType<typeof render>) =>
  Number(view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom"))

describe("a path's width from a pen's pressure", () => {
  test("half pressure is today's stroke and writes nothing; light is thin, full is twice", () => {
    expect(pathWidthOf([0.5, 0.5])).toBeUndefined()
    expect(pathWidthOf([])).toBeUndefined()
    expect(pathWidthOf([0, 0])).toBeUndefined()
    expect(pathWidthOf([0.2, 0.2])).toBe(0.5)
    expect(pathWidthOf([1, 1])).toBe(2.5)
    expect(pathWidthOf([0.8, 0.4])).toBe(1.5)
  })
})

describe("before any pen has been seen", () => {
  test("one finger draws with the pencil, as it always did", () => {
    const it = world()
    const { svg } = open(it)
    stroke(svg, finger(1))
    expect(it.patches.length).toBe(1)
    expect((it.patches[0]!.ops[0] as { shape: { kind: string } }).shape.kind).toBe("path")
  })

  test("smart draw is in the phone palette and a finger can sketch a shape", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={session()} companion="phone" />)
    fireEvent.click(view.getByRole("button", { name: "Smart draw" }))
    const svg = view.getByRole("img", { name: "rollout" })
    fireEvent.pointerDown(svg, { ...finger(1), clientX: 300, clientY: 300 })
    fireEvent.pointerMove(svg, { ...finger(1), clientX: 350, clientY: 301 })
    fireEvent.pointerUp(svg, { ...finger(1), clientX: 400, clientY: 300, buttons: 0 })
    expect((it.patches[0]!.ops[0] as { shape: { kind: string } }).shape.kind).toBe("line")
  })
})

describe("a page under a finger", () => {
  const withPage = (): TendBoardSession => {
    const held = session()
    const plan = held.conversation!.boards!.plan!
    return { ...held, conversation: { ...held.conversation!, boards: { plan: { ...plan, shapes: [...plan.shapes, { id: "page", kind: "html", x: 300, y: 200, w: 600, h: 400, html: "<h1>Page</h1>" }] } } } }
  }

  test("takes no input on a touch board: a finger drag over it is the board's, as over any shape, and a pinch over it zooms the board", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withPage()} companion="tablet" initialCamera={{ x: 0, y: 0, scale: 1 }} />)
    const svg = view.getByRole("img", { name: "rollout" })
    const frame = view.getByTitle("HTML page")
    expect(frame.className.split(" ")).toContain("pointer-events-none")
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    expect(frame.className.split(" ")).toContain("pointer-events-none")
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    stroke(svg, pen())
    const written = it.patches.length
    fireEvent.pointerDown(svg, { ...finger(1), clientX: 500, clientY: 300 })
    fireEvent.pointerMove(svg, { ...finger(1), clientX: 540, clientY: 330 })
    fireEvent.pointerUp(svg, { ...finger(1), clientX: 540, clientY: 330 })
    expect(it.patches.slice(written).map((patch) => patch.ops)).toEqual([[{ op: "set", id: "page", fields: { x: 335, y: 230 } }]])
    expect(zoomOf(view)).toBe(100)
    fireEvent.pointerDown(svg, { ...finger(2), clientX: 500, clientY: 300 })
    fireEvent.pointerDown(svg, { ...finger(3), clientX: 600, clientY: 300 })
    fireEvent.pointerMove(svg, { ...finger(2), clientX: 450, clientY: 300 })
    fireEvent.pointerMove(svg, { ...finger(3), clientX: 650, clientY: 300 })
    fireEvent.pointerUp(svg, { ...finger(2), clientX: 450, clientY: 300 })
    fireEvent.pointerUp(svg, { ...finger(3), clientX: 650, clientY: 300 })
    expect(zoomOf(view)).toBeGreaterThan(100)
  })
})

describe("once a pen has been seen", () => {
  test("a finger on empty sheet pans instead of drawing, and a tap there lets the selection go", () => {
    const it = world()
    const { view, svg } = open(it)
    stroke(svg, pen())
    expect(it.patches.length).toBe(1)
    const before = shownBoardText(svg)
    fireEvent.pointerDown(svg, { ...finger(1), clientX: 500, clientY: 500 })
    fireEvent.pointerMove(svg, { ...finger(1), clientX: 560, clientY: 540 })
    fireEvent.pointerUp(svg, { ...finger(1), clientX: 560, clientY: 540 })
    expect(it.patches.length).toBe(1)
    expect(shownBoardText(svg)).not.toBe(before)
    expect(zoomOf(view)).toBe(100)
  })

  test("a finger tapping a shape picks it, whatever tool the pen holds", () => {
    const it = world()
    const { svg } = open(it)
    stroke(svg, pen())
    fireEvent.pointerDown(svg, { ...finger(2), clientX: 380, clientY: 292 })
    fireEvent.pointerUp(svg, { ...finger(2), clientX: 380, clientY: 292 })
    const last = it.patches.at(-1)!.ops
    expect(last).toEqual([{ op: "select", ids: ["intake"] }])
  })

  test("the palm beside a pen that is down is nobody: one path, no pinch", () => {
    const it = world()
    const { view, svg } = open(it)
    stroke(svg, pen())
    const zoomBefore = zoomOf(view)
    fireEvent.pointerDown(svg, { ...pen(9), clientX: 300, clientY: 300 })
    fireEvent.pointerDown(svg, { ...finger(3), clientX: 380, clientY: 420 })
    fireEvent.pointerMove(svg, { ...pen(9), clientX: 340, clientY: 330 })
    fireEvent.pointerDown(svg, { ...finger(4), clientX: 420, clientY: 440 })
    fireEvent.pointerMove(svg, { ...finger(4), clientX: 520, clientY: 440 })
    fireEvent.pointerMove(svg, { ...pen(9), clientX: 380, clientY: 350 })
    fireEvent.pointerUp(svg, { ...finger(3), clientX: 380, clientY: 420 })
    fireEvent.pointerUp(svg, { ...finger(4), clientX: 520, clientY: 440 })
    fireEvent.pointerUp(svg, { ...pen(9), clientX: 380, clientY: 350, buttons: 0, pressure: 0 })
    expect(it.patches.length).toBe(2)
    expect((it.patches[1]!.ops[0] as { shape: { kind: string } }).shape.kind).toBe("path")
    expect(zoomOf(view)).toBe(zoomBefore)
  })

  test("a finger that landed before the pen came down is dropped with it", () => {
    const it = world()
    const { svg } = open(it)
    stroke(svg, pen())
    fireEvent.pointerDown(svg, { ...finger(5), clientX: 500, clientY: 500 })
    fireEvent.pointerDown(svg, { ...pen(9), clientX: 300, clientY: 300 })
    fireEvent.pointerMove(svg, { ...pen(9), clientX: 340, clientY: 330 })
    fireEvent.pointerUp(svg, { ...finger(5), clientX: 500, clientY: 500 })
    fireEvent.pointerMove(svg, { ...pen(9), clientX: 380, clientY: 350 })
    fireEvent.pointerUp(svg, { ...pen(9), clientX: 380, clientY: 350, buttons: 0, pressure: 0 })
    expect(it.patches.length).toBe(2)
    expect((it.patches[1]!.ops[0] as { shape: { kind: string; points: unknown[] } }).shape.points.length).toBeGreaterThan(2)
  })
})

describe("the pen's pressure and its hover", () => {
  test("a full-pressure stroke carries width 2.5; a mouse-like one carries none", () => {
    const it = world()
    const { svg } = open(it)
    stroke(svg, pen(), { pressure: 1 })
    stroke(svg, pen(), { pressure: 0.5 })
    const heavy = (it.patches[0]!.ops[0] as { shape: { width?: number } }).shape
    const plain = (it.patches[1]!.ops[0] as { shape: { width?: number } }).shape
    expect(heavy.width).toBe(2.5)
    expect(plain.width).toBeUndefined()
  })

  test("a pen in the air over the pencil leaves a mark, gone when it leaves the sheet", () => {
    const it = world()
    const { svg } = open(it)
    fireEvent.pointerMove(svg, { pointerId: 7, pointerType: "pen", buttons: 0, clientX: 200, clientY: 200 })
    expect(svg.closest("[data-sheet]")?.querySelector("[data-pen-hover]")).not.toBeNull()
    fireEvent.pointerLeave(svg)
    expect(svg.closest("[data-sheet]")?.querySelector("[data-pen-hover]")).toBeNull()
  })

  test("an uncertain smart stroke keeps the pen's pressure when it remains freehand", () => {
    const it = world()
    const { view, svg } = open(it)
    fireEvent.click(view.getByRole("button", { name: "Smart draw" }))
    stroke(svg, pen(), { pressure: 1 })
    const shape = (it.patches[0]!.ops[0] as { shape: { kind: string; width?: number } }).shape
    expect(shape.kind).toBe("path")
    expect(shape.width).toBe(2.5)
  })
})

describe("picking a drawing tool lets the selection go", () => {
  afterEach(cleanup)
  const selected = (): TendBoardSession => {
    const it = session()
    const plan = it.conversation!.boards!.plan!
    return {
      ...it,
      conversation: {
        ...it.conversation!,
        boards: { plan: { ...plan, selection: ["intake"], selectedBy: "user" } },
      },
    }
  }
  const opsOf = (patches: readonly BoardPatchInput[]) => patches.map((patch) => patch.ops)

  test("the pencil clears a standing selection, once", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={selected()} companion="tablet" />)
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    expect(opsOf(it.patches)).toEqual([[{ op: "select", ids: [] }]])
  })

  test("select and hand keep it; a pencil over nothing sends nothing", () => {
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={selected()} companion="tablet" />)
    fireEvent.click(view.getByRole("button", { name: "Hand" }))
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    expect(it.patches).toHaveLength(0)
    cleanup()
    const bare = world()
    const again = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={bare.client} session={session()} companion="tablet" />)
    fireEvent.click(again.getByRole("button", { name: "Pencil" }))
    expect(bare.patches).toHaveLength(0)
  })
})

describe("the Ends control under a finger (BD-58)", () => {
  const withArrow = (selection: readonly string[] = ["ab"]): TendBoardSession => {
    const it = session()
    const plan = it.conversation!.boards!.plan!
    return {
      ...it,
      conversation: {
        ...it.conversation!,
        boards: {
          plan: {
            ...plan,
            shapes: [
              ...plan.shapes,
              { id: "ab", kind: "arrow", from: { x: 40, y: 200 }, to: { x: 200, y: 200 } },
              { id: "cd", kind: "line", from: { x: 40, y: 260 }, to: { x: 200, y: 260 }, fromHead: "diamond" },
            ],
            selection: [...selection],
            selectedBy: "user",
          },
        },
      },
    }
  }

  const compiledFor = async (elements: readonly Element[]): Promise<string> => {
    const base = join(import.meta.dir, "../../../kit/src")
    const compiler = await compile(readFileSync(join(base, "design-system.css"), "utf8"), {
      base,
      loadStylesheet: async (id: string, from: string) => ({ path: id, base: from, content: readFileSync(Bun.resolveSync(id, from), "utf8") }),
    })
    return compiler.build([...new Set(elements.flatMap((element) => [...element.classList]))])
  }

  const minBoxOf = (css: string, element: Element): { height: number; width: number } => {
    const spacing = Number(/--spacing:\s*([\d.]+)px/.exec(css)?.[1])
    const px = (value: string): number => {
      const calc = /calc\(var\(--spacing\)\s*\*\s*([\d.]+)\)/.exec(value)
      if (calc !== null) return spacing * Number(calc[1])
      const plain = /^([\d.]+)px$/.exec(value.trim())
      return plain === null ? 0 : Number(plain[1])
    }
    const reaches = (selector: string): boolean => {
      const variant = /^(.*?):is\((.*)\)$/.exec(selector)
      if (variant === null) return element.matches(selector)
      return variant[2]!.split(",").some((arm) => element.matches(`${arm.trim().replace(/\s*\*$/, "")} ${variant[1]}`))
    }
    const box = { height: 0, width: 0 }
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector!.trim().startsWith(".") || !reaches(selector!.trim())) continue
      for (const [, property, value] of body!.matchAll(/(min-height|min-width):\s*([^;]+);/g)) {
        if (property === "min-height") box.height = Math.max(box.height, px(value!))
        else box.width = Math.max(box.width, px(value!))
      }
    }
    return box
  }

  test("under a finger the stylesheet gives every key of the control a 44 px hit area — an iPad in landscape, wide as a desk, too — and at the desk it does not", async () => {
    for (const [screen, width, height, companion, hitArea] of [
      ["iPad landscape", 1366, 1024, "tablet", 44],
      ["iPad portrait", 1024, 1366, "tablet-portrait", 44],
      ["phone", 390, 844, "phone", 44],
      ["desk", 1440, 900, undefined, 0],
    ] as const) {
      setScreenWidth(width, height)
      const unmark = installScreenMark()
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withArrow()} {...(companion === undefined ? {} : { companion })} />)
      const ends = within(view.getByRole("toolbar", { name: "Selection" })).getByRole("group", { name: "Ends" })
      const island = view.getByRole("toolbar", { name: "Selection" })
      expect({ screen, fixedRow: island.classList.contains("h-8") }).toEqual({ screen, fixedRow: hitArea === 0 })
      const keys = [...ends.querySelectorAll("button, select")]
      expect(keys.map((key) => key.getAttribute("aria-label"))).toEqual(["From end", "Swap ends", "To end", "Dash"])
      const css = await compiledFor(keys)
      for (const key of keys) {
        const box = minBoxOf(css, key)
        expect({ screen, key: key.getAttribute("aria-label"), height: box.height >= 44, width: box.width >= 44 })
          .toEqual({ screen, key: key.getAttribute("aria-label"), height: hitArea === 44, width: hitArea === 44 })
      }
      unmark()
      cleanup()
    }
    setScreenWidth(1440)
  })

  test("a finger's tap on a key is one patch for the one arrow selected, and one patch for every line of a selection of several", () => {
    for (const companion of ["tablet", "phone"] as const) {
      const it = world()
      const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withArrow()} companion={companion} />)
      const tap = (name: string) => {
        const key = within(within(view.getByRole("toolbar", { name: "Selection" })).getByRole("group", { name: "Ends" })).getByRole("button", { name })
        fireEvent.pointerDown(key, finger(3))
        fireEvent.pointerUp(key, { ...finger(3), buttons: 0 })
        fireEvent.click(key)
      }
      tap("Dash")
      expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "ab", fields: { dash: true } }]])
      view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withArrow(["ab", "cd", "intake"])} companion={companion} />)
      tap("Swap ends")
      expect(it.patches.map((patch) => patch.ops)[1]).toEqual([
        { op: "set", id: "ab", fields: { fromHead: "arrow", toHead: "none" } },
        { op: "set", id: "cd", fields: { fromHead: "none", toHead: "diamond" } },
      ])
      tap("Dash")
      expect(it.patches.map((patch) => patch.ops)[2]).toEqual([
        { op: "set", id: "ab", fields: { dash: true } },
        { op: "set", id: "cd", fields: { dash: true } },
      ])
      expect(it.patches).toHaveLength(3)
      cleanup()
    }
  })
})

describe("the board pills under a finger", () => {
  test("stand 40px tall on a tablet or phone (h7), and keep the drawn 24px otherwise", () => {
    const it = world()
    const { view } = open(it)
    const tab = view.getByRole("tab", { name: "rollout" })
    expect(tab.className).toContain("h-10")
    expect(tab.className).not.toContain("h-6")
    cleanup()
    const desktop = render(
      <BoardCanvas {...CANVAS_TEST_PROPS}
        client={it.client}
        session={session()}
        resolveSession={() => undefined}
        stations={[]}
      />,
    )
    const row = desktop.getByRole("tab", { name: "rollout" })
    expect(row.className).toContain("h-6")
  })
})

describe("a finger on a handle", () => {
  afterEach(() => setCoarsePointer(false))

  const picked = (): TendBoardSession => {
    const it = session()
    const plan = it.conversation!.boards!.plan!
    return { ...it, conversation: { ...it.conversation!, boards: { plan: { ...plan, selection: ["intake"], selectedBy: "user" } } } }
  }
  const camera = fitCamera(session().conversation!.boards!.plan!.shapes, { width: 800, height: 600 })
  const toScreen = (x: number, y: number) => ({ x: x * camera.scale + camera.x, y: y * camera.scale + camera.y })
  const underFinger = (svg: Element, at: { x: number; y: number }): Element => {
    const zones = [...svg.querySelectorAll("[data-hit]")].reverse()
    const holds = (zone: Element) => {
      const from = toScreen(Number(zone.getAttribute("x")), Number(zone.getAttribute("y")))
      const side = Number(zone.getAttribute("width")) * camera.scale
      const tall = Number(zone.getAttribute("height")) * camera.scale
      return at.x >= from.x && at.x <= from.x + side && at.y >= from.y && at.y <= from.y + tall
    }
    return zones.find(holds) ?? svg
  }
  const seSquare = (svg: Element) => {
    const square = svg.querySelector('[data-handle="se"]:not([data-hit])')!
    const from = toScreen(Number(square.getAttribute("x")), Number(square.getAttribute("y")))
    return { right: from.x + Number(square.getAttribute("width")) * camera.scale, bottom: from.y + Number(square.getAttribute("height")) * camera.scale }
  }
  const drag = (svg: Element, id: number, from: { x: number; y: number }, by: { x: number; y: number }) => {
    const to = { x: from.x + by.x, y: from.y + by.y }
    fireEvent.pointerDown(underFinger(svg, from), { ...finger(id), clientX: from.x, clientY: from.y })
    fireEvent.pointerMove(svg, { ...finger(id), clientX: from.x + by.x / 2, clientY: from.y + by.y / 2 })
    fireEvent.pointerMove(svg, { ...finger(id), clientX: to.x, clientY: to.y })
    fireEvent.pointerUp(svg, { ...finger(id), clientX: to.x, clientY: to.y, buttons: 0 })
  }

  test("a touch 10 px outside the SE square resizes intake", () => {
    setCoarsePointer(true)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={picked()} companion="tablet" />)
    const svg = view.getByRole("img", { name: "rollout" })
    const square = seSquare(svg)
    drag(svg, 1, { x: square.right + 10, y: square.bottom + 10 }, { x: 40, y: 20 })
    expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "intake", fields: { x: 40, y: 60, w: 200, h: 76 } }]])
  })

  test("a still tap in the SE zone sends nothing and keeps the pick", () => {
    setCoarsePointer(true)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={picked()} companion="tablet" />)
    const svg = view.getByRole("img", { name: "rollout" })
    const square = seSquare(svg)
    drag(svg, 1, { x: square.right + 10, y: square.bottom + 10 }, { x: 0, y: 0 })
    expect(it.patches).toEqual([])
    expect(svg.querySelectorAll("[data-handle]:not([data-hit])")).toHaveLength(4)
  })

  test("so does one once a pen has been seen, when fingers pick and pan", () => {
    setCoarsePointer(true)
    const it = world()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={picked()} companion="tablet" />)
    const svg = view.getByRole("img", { name: "rollout" })
    fireEvent.pointerMove(svg, { pointerId: 7, pointerType: "pen", buttons: 0, clientX: 600, clientY: 500 })
    const square = seSquare(svg)
    drag(svg, 2, { x: square.right + 10, y: square.bottom + 10 }, { x: 40, y: 20 })
    expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "set", id: "intake", fields: { x: 40, y: 60, w: 200, h: 76 } }]])
  })

  test("a finger reaches a line 11 screen px away, where a mouse's reach stops at 6", () => {
    const it = world()
    const lined = session()
    const plan = lined.conversation!.boards!.plan!
    const withLine = { ...lined, conversation: { ...lined.conversation!, boards: { plan: { ...plan, shapes: [...plan.shapes, { id: "rule", kind: "line", from: { x: 40, y: 20 }, to: { x: 200, y: 20 } }] } } } } as TendBoardSession
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withLine} companion="tablet" />)
    const svg = view.getByRole("img", { name: "rollout" })
    const lineCamera = fitCamera(withLine.conversation!.boards!.plan!.shapes, { width: 800, height: 600 })
    const at = { x: 120 * lineCamera.scale + lineCamera.x, y: 20 * lineCamera.scale + lineCamera.y + 11 }
    fireEvent.pointerDown(svg, { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: at.x, clientY: at.y })
    fireEvent.pointerUp(svg, { pointerId: 1, pointerType: "mouse", button: 0, clientX: at.x, clientY: at.y })
    expect(it.patches).toEqual([])
    fireEvent.pointerDown(svg, { ...finger(3), clientX: at.x, clientY: at.y })
    fireEvent.pointerUp(svg, { ...finger(3), clientX: at.x, clientY: at.y, buttons: 0 })
    expect(it.patches.map((patch) => patch.ops)).toEqual([[{ op: "select", ids: ["rule"] }]])
  })
})

describe("a double-tap on a diagram", () => {
  const withDiagram = (): TendBoardSession => {
    const held = session()
    return {
      ...held,
      conversation: {
        ...held.conversation!,
        boards: {
          plan: {
            name: "rollout",
            revision: 2,
            shapes: [{ id: "flow", kind: "mermaid", x: 40, y: 60, w: 400, h: 300, source: "pie\n  \"A\" : 1\n" }],
          },
        },
      },
    }
  }
  const diagrams: DiagramRenderer = {
    render: () => Promise.resolve({ svg: '<svg viewBox="0 0 10 10"><g/></svg>' }),
    parse: () => Promise.resolve(undefined),
    registered: () => Promise.resolve([]),
  }
  const clock = () => {
    let time = 0
    return {
      tick: (ms: number) => {
        time += ms
      },
      timers: { now: () => time, schedule: () => () => {} },
    }
  }
  const tap = (svg: HTMLElement, who: Record<string, unknown>, at: { x: number; y: number }) => {
    fireEvent.pointerDown(svg, { ...who, clientX: at.x, clientY: at.y })
    fireEvent.pointerUp(svg, { ...who, clientX: at.x, clientY: at.y, buttons: 0 })
  }

  test("two finger taps within the time and the slop open the source editor; slow ones pick twice", () => {
    const it = world()
    const time = clock()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withDiagram()} companion="tablet" initialCamera={{ x: 0, y: 0, scale: 1 }} diagrams={diagrams} diagramTimers={time.timers} />)
    fireEvent.click(view.getByRole("button", { name: "Select" }))
    const svg = view.getByRole("img", { name: "rollout" })
    tap(svg, finger(1), { x: 200, y: 200 })
    time.tick(DOUBLE_TAP_MS + 1)
    tap(svg, finger(1), { x: 200, y: 200 })
    expect(view.queryByRole("textbox", { name: DIAGRAM_EDITOR_LABEL })).toBeNull()
    time.tick(DOUBLE_TAP_MS + 1)
    tap(svg, finger(1), { x: 210, y: 195 })
    time.tick(DOUBLE_TAP_MS)
    tap(svg, finger(1), { x: 200, y: 200 })
    const editor = view.getByRole("textbox", { name: DIAGRAM_EDITOR_LABEL }) as HTMLTextAreaElement
    expect(editor.value).toBe("pie\n  \"A\" : 1\n")
    expect(it.patches.every((patch) => patch.ops.every((op) => op.op === "select"))).toBe(true)
  })

  test("a pen in the pencil inks over the diagram and never opens it; so does a finger before a pen was seen", () => {
    const it = world()
    const time = clock()
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} viewer={TEST_HAND} client={it.client} session={withDiagram()} companion="tablet" initialCamera={{ x: 0, y: 0, scale: 1 }} diagrams={diagrams} diagramTimers={time.timers} />)
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    const svg = view.getByRole("img", { name: "rollout" })
    tap(svg, finger(1), { x: 200, y: 200 })
    time.tick(50)
    tap(svg, finger(1), { x: 200, y: 200 })
    expect(view.queryByRole("textbox", { name: DIAGRAM_EDITOR_LABEL })).toBeNull()
    tap(svg, pen(), { x: 200, y: 200 })
    time.tick(50)
    tap(svg, pen(), { x: 200, y: 200 })
    expect(view.queryByRole("textbox", { name: DIAGRAM_EDITOR_LABEL })).toBeNull()
    expect(it.patches.every((patch) => patch.ops.every((op) => op.op !== "set"))).toBe(true)
    tap(svg, finger(2), { x: 260, y: 200 })
    time.tick(50)
    tap(svg, finger(2), { x: 260, y: 200 })
    expect(view.getByRole("textbox", { name: DIAGRAM_EDITOR_LABEL })).not.toBeNull()
  })
})
