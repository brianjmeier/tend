import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { BoardTabs, ZoomPill } from "./board"

afterEach(cleanup)

test("long board tabs retain complete names and native activation, with New and More outside their scroll area", () => {
  const boards = Array.from({ length: 4 }, (_, index) => ({ id: `board-${index}`, name: `A very long board name for investigation ${index}`, active: index === 3 }))
  const picked: string[] = []
  let added = 0
  const menus: string[] = []
  let carries = 0
  const view = render(<BoardTabs boards={boards} onSelect={(id) => picked.push(id)} onAdd={() => { added++ }} onMore={(id) => menus.push(id)} onPointerDown={() => { carries++ }} />)
  const tabs = view.getAllByRole("tab")
  for (const [index, tab] of tabs.entries()) expect(tab.getAttribute("title")).toBe(boards[index]!.name)
  tabs[3]!.focus()
  expect(document.activeElement).toBe(tabs[3]!)
  fireEvent.click(tabs[3]!, { detail: 0 })
  expect(picked).toEqual(["board-3"])
  const scroll = view.container.querySelector("[data-board-tabs-scroll]")!
  expect(scroll.contains(tabs[3]!)).toBe(true)
  expect(scroll.className).toContain("[scrollbar-width:none]")
  fireEvent.pointerDown(scroll)
  expect(carries).toBe(0)
  fireEvent.pointerDown(tabs[3]!)
  expect(carries).toBe(1)
  const add = view.getByRole("button", { name: "New board" })
  const more = view.getByRole("button", { name: `Board menu · ${boards[3]!.name}` })
  expect(scroll.contains(add)).toBe(false)
  expect(scroll.contains(more)).toBe(false)
  fireEvent.click(add)
  fireEvent.click(more)
  expect(added).toBe(1)
  expect(menus).toEqual(["board-3"])
})

test("renaming stays in the tab strip and Escape invokes only cancellation", () => {
  const calls: string[] = []
  const view = render(<BoardTabs boards={[{ id: "b1", name: "Original", active: true }]} renaming={{ id: "b1", value: "Uncommitted", onInput: () => {}, onCommit: () => calls.push("commit"), onCancel: () => calls.push("cancel") }} />)
  const field = view.getByRole("textbox", { name: "Board name" })
  fireEvent.keyDown(field, { key: "Escape" })
  expect(calls).toEqual(["cancel"])
})

test("touch tabs give New and More an in-flow row below Zoom without incidental board writes", () => {
  const boards = Array.from({ length: 4 }, (_, index) => ({ id: `long-${index}`, name: `A long board name with private review notes ${index}`, active: index === 0 }))
  const calls: string[] = []
  const view = render(<><BoardTabs boards={boards} touch onSelect={(id) => calls.push(`select:${id}`)} onAdd={() => calls.push("add")} onMore={(id) => calls.push(`more:${id}`)} /><ZoomPill zoom={123.45} onFit={() => calls.push("fit")} onActual={() => calls.push("actual")} onMenu={() => calls.push("zoom-menu")} /></>)
  const island = view.container.querySelector("[data-boards-island]") as HTMLElement
  const moreBox = view.container.querySelector("[data-boards-more]") as HTMLElement
  expect(island.className).toContain("top-[48px]")
  expect(moreBox.className).not.toContain("absolute")
  expect(moreBox.className).toContain("inline-flex")
  expect(moreBox.className).not.toContain("hidden")
  expect(island.style.maxWidth).toBe("calc(100% - 20px)")
  expect(calls).toEqual([])
  const scroll = view.container.querySelector("[data-board-tabs-scroll]")!
  expect(scroll.contains(view.getByRole("button", { name: "New board" }))).toBe(false)
  expect(scroll.contains(view.getByRole("button", { name: `Board menu · ${boards[0]!.name}` }))).toBe(false)
  fireEvent.click(view.getByRole("button", { name: `Board menu · ${boards[0]!.name}` }))
  fireEvent.click(view.getByRole("button", { name: "Zoom menu" }))
  fireEvent.click(view.getByRole("button", { name: "Fit the drawing" }))
  fireEvent.click(view.getByRole("button", { name: "Zoom to 100%" }))
  expect(calls).toEqual(["more:long-0", "zoom-menu", "fit", "actual"])
  fireEvent.click(view.getByRole("tab", { name: boards[3]!.name }), { detail: 0 })
  expect(calls.at(-1)).toBe("select:long-3")
  expect(calls).not.toContain("add")
  fireEvent.click(view.getByRole("button", { name: "New board" }))
  expect(calls.at(-1)).toBe("add")
})

test("desktop retains its original island position and ten-pixel edge beyond More", () => {
  const view = render(<BoardTabs boards={Array.from({ length: 4 }, (_, index) => ({ id: String(index), name: `A very long board label ${index}`, active: index === 0 }))} onMore={() => {}} />)
  const island = view.container.querySelector("[data-boards-island]") as HTMLElement
  const more = view.getByRole("button", { name: "Board menu · A very long board label 0" }) as HTMLButtonElement
  expect(island.className).toContain("top-[10px]")
  expect(view.container.querySelector("[data-boards-more]")!.className).toContain("absolute left-full")
  const reserve = Number(/calc\(100% - (\d+)px\)/.exec(island.style.maxWidth)?.[1])
  expect(Number.isFinite(reserve)).toBe(true)
  const buttonWidth = Number.parseFloat(more.style.width)
  expect(buttonWidth).toBe(24)
  for (const boardWidth of [268, 390, 560, 1280]) {
    expect(10 + boardWidth - reserve + 4 + buttonWidth).toBeLessThanOrEqual(boardWidth - 10)
  }
})
