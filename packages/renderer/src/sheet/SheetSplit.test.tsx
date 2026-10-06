
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "../../test-support/render"

import { DRAWN_SHEET_SHARE, draggedShare, EQUAL_SHEET_SHARE } from "./divider"
import { SheetSplit } from "./SheetSplit"

afterEach(cleanup)

describe("the sheet split", () => {
  test("a wide pane stands the sheet beside the chat; a narrow one stacks it above (h4: under 900px)", () => {
    const wide = render(<SheetSplit fixedWidth={1196} sheet={<div data-the-sheet="" />} chat={<div data-the-chat="" />} />)
    const split = wide.container.querySelector("[data-sheet-split]")!
    expect(split.getAttribute("data-orientation")).toBe("row")
    expect(split.querySelector("[data-sheet-side] [data-the-sheet]")).not.toBeNull()
    expect(split.querySelector("[data-chat-side] [data-the-chat]")).not.toBeNull()
    expect(split.querySelector("[data-chat-side]")?.className).toContain("overflow-hidden")
    expect(wide.getByRole("separator", { name: "Sheet divider" }).getAttribute("aria-orientation")).toBe("vertical")
    expect((split.querySelector("[data-sheet-side]") as HTMLElement).style.width).toBe(`${Math.round(DRAWN_SHEET_SHARE * (1196 - 8))}px`)
    cleanup()
    const narrow = render(<SheetSplit fixedWidth={595} sheet={<div />} chat={<div />} />)
    expect(narrow.container.querySelector("[data-sheet-split]")?.getAttribute("data-orientation")).toBe("column")
    expect(narrow.getByRole("separator", { name: "Sheet divider" }).getAttribute("aria-orientation")).toBe("horizontal")
  })

  test("the divider drags the share, double-click is sheet 60 / chat 40, the arrows step it", () => {
    const shares: number[] = []
    const view = render(<SheetSplit fixedWidth={1000} share={DRAWN_SHEET_SHARE} onShare={(share) => shares.push(share)} sheet={<div />} chat={<div />} />)
    const divider = view.getByRole("separator", { name: "Sheet divider" })
    fireEvent.pointerDown(divider, { button: 0, clientX: 600, pointerId: 1 })
    fireEvent.pointerMove(divider, { clientX: 700, pointerId: 1 })
    fireEvent.pointerUp(divider, { clientX: 700, pointerId: 1 })
    expect(shares[0]).toBeCloseTo(draggedShare(Math.round(DRAWN_SHEET_SHARE * 992) / 992, 100, 992), 6)
    fireEvent.pointerDown(divider, { button: 0, clientX: 600, pointerId: 2 })
    fireEvent.pointerMove(divider, { clientX: 5000, pointerId: 2 })
    expect(Math.round(shares.at(-1)! * 992)).toBe(992)
    fireEvent.pointerUp(divider, { clientX: 5000, pointerId: 2 })
    fireEvent.dblClick(divider)
    expect(shares.at(-1)).toBe(EQUAL_SHEET_SHARE)
    fireEvent.keyDown(divider, { key: "ArrowRight" })
    expect(shares.at(-1)).toBeCloseTo(DRAWN_SHEET_SHARE + 0.02, 6)
    fireEvent.keyDown(divider, { key: "ArrowLeft", shiftKey: true })
    expect(shares.at(-1)).toBeCloseTo(DRAWN_SHEET_SHARE - 0.1, 6)
  })

  test("with the sheet out the pane is the chat and the dock: its tooltip on hover, its press the way back", () => {
    let back = 0
    const view = render(
      <SheetSplit
        fixedWidth={1196}
        sheet={null}
        chat={<div data-the-chat="" />}
        dock={{ name: "diagram-proof", tooltip: "diagram-proof · Display 2 · click to bring back", onBringBack: () => (back += 1) }}
      />,
    )
    expect(view.container.querySelector("[data-sheet-split]")?.getAttribute("data-orientation")).toBeNull()
    expect(view.queryByRole("separator")).toBeNull()
    const dock = view.container.querySelector("[data-dock]")!
    expect(dock.className).toContain("w-10")
    expect(view.queryByRole("tooltip")).toBeNull()
    const press = view.getByRole("button", { name: "diagram-proof · Display 2 · click to bring back" })
    fireEvent.pointerEnter(press.parentElement!)
    expect(view.getByRole("tooltip").textContent).toBe("diagram-proof · Display 2 · click to bring back")
    fireEvent.pointerLeave(press.parentElement!)
    expect(view.queryByRole("tooltip")).toBeNull()
    fireEvent.click(press)
    expect(back).toBe(1)
  })
})

for (const drawer of [undefined, { open: false }, { open: true }]) {
  test(`board-only hides chat without unmounting it and restores the split (${JSON.stringify(drawer)})`, () => {
    let share = 0
    const props = { fixedWidth: 1196, sheet: <div>Board</div>, chat: <input aria-label="Draft" defaultValue="Keep me" />, onShare: (next: number) => { share = next }, ...(drawer === undefined ? {} : { drawer }) }
    const view = render(<SheetSplit {...props} share={0.65} />)
    const draft = view.getByRole("textbox") as HTMLInputElement
    view.rerender(<SheetSplit {...props} share={1} />)
    expect(view.queryByRole("textbox")).toBeNull()
    expect(view.container.querySelector("input")).toBe(draft)
    fireEvent.click(view.getByRole("button", { name: "Show chat" }))
    expect(share).toBe(0.65)
    view.rerender(<SheetSplit {...props} share={share} />)
    expect(view.getByRole("textbox")).toBe(draft)
  })
}


test("drawer measurements stop when the sheet leaves and ignore queued observer callbacks", () => {
  const OriginalObserver = globalThis.ResizeObserver
  const originalRect = HTMLElement.prototype.getBoundingClientRect
  const changes: number[] = []
  let measuredHeight = 181
  let queued: (() => void) | undefined
  let disconnected = 0
  class DrawerObserver {
    constructor(callback: ResizeObserverCallback) { queued = () => callback([], this as unknown as ResizeObserver) }
    observe() {}
    unobserve() {}
    disconnect() { disconnected++ }
  }
  globalThis.ResizeObserver = DrawerObserver as unknown as typeof ResizeObserver
  HTMLElement.prototype.getBoundingClientRect = function () {
    const rect = originalRect.call(this)
    return this.hasAttribute("data-chat-side") ? { ...rect, height: measuredHeight, toJSON: () => ({}) } : rect
  }
  try {
    const onDrawerHeight = (height: number) => changes.push(height)
    const view = render(<SheetSplit fixedWidth={390} sheet={<div>Board</div>} chat={<input aria-label="Draft" />} drawer={{ open: false }} onDrawerHeight={onDrawerHeight} />)
    expect(changes).toEqual([181])
    act(() => queued!())
    expect(changes).toEqual([181])
    measuredHeight = 220
    act(() => queued!())
    expect(changes).toEqual([181, 220])
    const stale = queued!
    view.rerender(<SheetSplit fixedWidth={390} sheet={null} chat={<input aria-label="Draft" />} drawer={{ open: false }} onDrawerHeight={onDrawerHeight} />)
    expect(changes).toEqual([181, 220, 0])
    expect(disconnected).toBe(1)
    measuredHeight = 300
    act(stale)
    expect(changes).toEqual([181, 220, 0])
    view.unmount()
    act(stale)
    expect(changes).toEqual([181, 220, 0])
  } finally {
    cleanup()
    globalThis.ResizeObserver = OriginalObserver
    HTMLElement.prototype.getBoundingClientRect = originalRect
  }
})
