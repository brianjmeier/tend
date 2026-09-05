/**
 * The sheet beside the chat on the divider (h4): a container rule on the
 * pane decides row or column; the divider drags, double-clicks to 60/40,
 * steps by key; the dock stands for a sheet out in a window.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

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
    expect(wide.getByRole("separator", { name: "Sheet divider" }).getAttribute("aria-orientation")).toBe("vertical")
    /* The drawn share of the pane's width, less the 8px divider. */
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
    expect(shares[0]).toBeCloseTo(draggedShare(DRAWN_SHEET_SHARE, 100, 992), 6)
    /* Past the end the chat keeps its narrow column: never board-only. */
    fireEvent.pointerDown(divider, { button: 0, clientX: 600, pointerId: 2 })
    fireEvent.pointerMove(divider, { clientX: 5000, pointerId: 2 })
    expect(Math.round(shares.at(-1)! * 992)).toBe(992 - 280)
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
