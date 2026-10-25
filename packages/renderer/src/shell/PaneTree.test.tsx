import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

import type { WorkspaceTree } from "../boards/workspace-layout"
import { PaneTree, type PaneTreeHandlers } from "./PaneTree"

afterEach(cleanup)

const noop = () => {}
const handlersWith = (over: Partial<PaneTreeHandlers>): PaneTreeHandlers => ({
  tabOf: (tabId) => ({ label: tabId, kind: "session" }),
  renderBody: (tabId) => <p>{tabId}</p>,
  navOf: () => ({ back: null, forward: null, onBack: noop, onForward: noop }),
  closable: true,
  onFocus: noop, onSelectTab: noop, onKeepTab: noop, onCloseTab: noop, onAdd: noop, onSplit: noop,
  onMore: noop, paneMenu: () => [], onTabPointerDown: noop, onTabContextMenu: noop, onAdjust: noop, onEqualize: noop,
  ...over,
})

const split = (direction: "row" | "column"): WorkspaceTree => ({
  kind: "split",
  direction,
  children: [
    { node: { kind: "tile", tabs: ["left"], active: "left" }, ratio: 1 },
    { node: { kind: "tile", tabs: ["right"], active: "right" }, ratio: 1 },
  ],
})

const mount = (direction: "row" | "column", over: Partial<PaneTreeHandlers>) => {
  const view = render(<PaneTree tree={split(direction)} focusedPath={null} menuPath={null} handlers={handlersWith(over)} />)
  const divider = view.getByRole("separator")
  const parent = divider.parentElement as HTMLElement
  parent.getBoundingClientRect = () => ({ width: 1000, height: 800 }) as DOMRect
  return divider
}

describe("the split divider", () => {
  test("a row split's divider is a vertical hairline that drags the split across and is held while dragged", () => {
    const adjusted: number[] = []
    const divider = mount("row", { onAdjust: (_path, _index, delta) => adjusted.push(delta) })
    expect(divider.getAttribute("aria-orientation")).toBe("vertical")
    expect(divider.className).toContain("w-px")
    expect(divider.className).toContain("bg-line-strong")
    expect(divider.hasAttribute("data-held")).toBe(false)
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500, clientY: 400 })
    expect(divider.hasAttribute("data-held")).toBe(true)
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 600, clientY: 400 })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 600, clientY: 400 })
    expect(divider.hasAttribute("data-held")).toBe(false)
    expect(adjusted).toEqual([0.2])
  })

  test("a column split's divider is a horizontal hairline that drags down the column", () => {
    const adjusted: number[] = []
    const divider = mount("column", { onAdjust: (_path, _index, delta) => adjusted.push(delta) })
    expect(divider.getAttribute("aria-orientation")).toBe("horizontal")
    expect(divider.className).toContain("h-px")
    fireEvent.pointerDown(divider, { button: 0, pointerId: 2, clientX: 500, clientY: 400 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 900, clientY: 480 })
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 900, clientY: 480 })
    expect(adjusted).toEqual([0.2])
  })

  test("a release the split never hears (over a board's frame) still lets go when the divider loses the pointer", () => {
    const adjusted: number[] = []
    const divider = mount("row", { onAdjust: (_path, _index, delta) => adjusted.push(delta) })
    fireEvent.pointerDown(divider, { button: 0, pointerId: 3, clientX: 500, clientY: 400 })
    fireEvent.lostPointerCapture(divider, { pointerId: 3 })
    expect(divider.hasAttribute("data-held")).toBe(false)
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 600, clientY: 400 })
    expect(adjusted).toEqual([])
  })

  test("a double-click evens the split", () => {
    const evened: (readonly number[])[] = []
    const divider = mount("row", { onEqualize: (path) => evened.push(path) })
    fireEvent.doubleClick(divider)
    expect(evened).toEqual([[]])
  })
})

describe("the tab strip", () => {
  const scrollIntoView = HTMLElement.prototype.scrollIntoView
  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = scrollIntoView
  })
  const scrolledInto = (): string[] => {
    const calls: string[] = []
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      calls.push(this.getAttribute("data-tab-id") ?? "")
    }
    return calls
  }
  const splitWith = (leftActive: string): WorkspaceTree => ({
    kind: "split",
    direction: "row",
    children: [
      { node: { kind: "tile", tabs: ["a", "b"], active: leftActive }, ratio: 1 },
      { node: { kind: "tile", tabs: ["right"], active: "right" }, ratio: 1 },
    ],
  })
  const tree = (leftActive: string, handlers: PaneTreeHandlers) => (
    <PaneTree tree={splitWith(leftActive)} focusedPath={null} menuPath={null} handlers={handlers} />
  )

  test("re-rendering a split pane with the same active tab leaves the strip where the user scrolled it", () => {
    const calls = scrolledInto()
    const view = render(tree("a", handlersWith({})))
    expect(calls.sort()).toEqual(["a", "right"])
    calls.length = 0
    view.rerender(tree("a", handlersWith({})))
    view.rerender(tree("a", handlersWith({})))
    expect(calls).toEqual([])
  })

  test("changing the active tab scrolls the new tab into view once", () => {
    const calls = scrolledInto()
    const view = render(tree("a", handlersWith({})))
    calls.length = 0
    view.rerender(tree("b", handlersWith({})))
    expect(calls).toEqual(["b"])
  })

  test("scrolling the strip hides the tooltip of the tab under the pointer until the pointer moves again", () => {
    const view = render(tree("a", handlersWith({})))
    const tab = view.getAllByRole("tab").find((element) => element.getAttribute("data-tab-id") === "b")!
    const strip = tab.closest("[data-pane-tabs]") as HTMLElement
    fireEvent.pointerMove(tab)
    expect(tab.getAttribute("title")).toBe("b")
    fireEvent.scroll(strip)
    expect(tab.hasAttribute("title")).toBe(false)
    fireEvent.pointerMove(tab)
    expect(tab.getAttribute("title")).toBe("b")
  })
})
