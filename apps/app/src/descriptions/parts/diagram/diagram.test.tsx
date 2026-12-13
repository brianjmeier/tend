import "../../../../test-support/dom"

import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"

import { Branches } from "../../../../../../packages/kit/src/parts/branches/branches"
import { Code } from "../../../../../../packages/kit/src/parts/code/code"
import { Compare } from "../../../../../../packages/kit/src/parts/compare/compare"
import { Diagram } from "../../../../../../packages/kit/src/parts/diagram/diagram"
import { Split } from "../../../../../../packages/kit/src/parts/split/split"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnOnCanvas, pressingPorts, problemsOf } from "../../../../test-support/descriptions/seen"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"
import { windowFactsOn, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { fakeScroll } from "../../../../test-support/scroll"
import { Surface } from "../../description"
import { windowOf } from "../../window"

afterEach(cleanup)

describe("composable visual kit parts render cleanly", () => {
  test("Diagram renders groups, nodes, entities, edges, diff badges, and pins with zero problems", () => {
    const seen = drawnLive(Diagram.sample.text, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelector('[data-diagram="flow"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-diagram-group="daemon"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-diagram-node="queue"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-diagram-edge="watch->queue"]')).not.toBeNull()
    expect(seen.view.container.textContent).toContain("Sync pipeline")
    expect(seen.view.container.textContent).toContain("Unbounded memory growth under burst today.")
  })

  test("Diagram renders ERD entities with typed fields and key badges", () => {
    const erd = [
      'root = Stack("stack", [schema])',
      'schema = Diagram("Garden model", "erd", [gardens, asks, Edge("gardens", "asks", "raises", "solid", "1..*", "same")])',
      'gardens = Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"]], "", "same")',
      'asks = Entity("asks", "asks", [["id", "uuid", "PK"], ["tendy_id", "uuid", "FK"]], ["indexed", "good"], "changed")',
    ].join("\n")
    const seen = drawnLive(erd, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelector('[data-diagram="erd"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-diagram-entity="gardens"]')).not.toBeNull()
    expect(seen.view.container.textContent).toContain("PK")
    expect(seen.view.container.textContent).toContain("raises · 1..*")
  })

  test("Code renders line numbers, diff styling, and inline line annotations", () => {
    const seen = drawnLive(Code.sample.text, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelector('[data-code="diff"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-code-annotation="4"]')?.textContent).toContain("Caps memory growth under burst.")
  })

  test("Compare toggles between side-by-side and flip tabs", () => {
    const seen = drawnLive(Compare.sample.text, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelectorAll("[data-side]").length).toBe(2)
    fireEvent.click(seen.view.getByRole("button", { name: "Switch to Flip view" }))
    expect(seen.view.container.querySelectorAll('[role="tab"]').length).toBe(2)
    expect(seen.view.container.querySelectorAll("[data-side]").length).toBe(1)
    fireEvent.click(seen.view.getByRole("tab", { name: "After" }))
    expect(seen.view.container.querySelector('[data-side="After"]')).not.toBeNull()
  })

  test("Branches switches options, toggles side-by-side compare, and fires @Do presses", () => {
    const seen = drawnLive(Branches.sample.text, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelector('[data-branches="options"]')).not.toBeNull()
    fireEvent.click(seen.view.getByRole("button", { name: /Use Option A/ }))
    expect(seen.seen.said).toEqual(["Use Option A (bounded coalescing queue) for sync retries."])
    fireEvent.click(seen.view.getByRole("button", { name: "Compare two branches side by side" }))
    expect(seen.view.container.querySelectorAll("[data-branch]").length).toBe(2)
  })

  test("Split composes Diagram beside Code with zero problems", () => {
    const seen = drawnLive(Split.sample.text, fixture())
    expect(problemsOf(seen.view)).toEqual([])
    expect(seen.view.container.querySelector('[data-split="wide-left"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-diagram="flow"]')).not.toBeNull()
    expect(seen.view.container.querySelector('[data-code="pseudocode"]')).not.toBeNull()
  })
})

test("on a canvas, a Diagram lays out for the room beside the conversation, never for its own room", () => {
  const laidIn = (roomWidth: number) => {
    const view = drawnOnCanvas(Diagram.sample.text, { width: 1400, height: 800 }, (element) => (element.hasAttribute("data-diagram-room") ? { width: roomWidth, height: 0 } : { width: 360, height: 80 }))
    const room = view.container.querySelector("[data-diagram-room]")!
    const laid = [room.getAttribute("data-direction"), room.getAttribute("data-scale")]
    cleanup()
    return laid
  }
  expect(laidIn(300)).toEqual(laidIn(1200))
})

const NARROW = { width: 200, height: 900 }

const diagramRoomOf = (onCanvas: boolean) => {
  const scroll = fakeScroll()
  scroll.placeOf = (element) => (element.hasAttribute("data-diagram-room") ? { width: NARROW.width, height: 0 } : null)
  const view = onCanvas
    ? drawnOnCanvas(Diagram.sample.text, NARROW, scroll.placeOf)
    : render(<Surface text={Diagram.sample.text} ports={{ ...pressingPorts(() => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }) }} />)
  const room = view.container.querySelector<HTMLElement>("[data-diagram-room]")!
  const drawn = [Number(room.getAttribute("data-scale")) < 1, room.classList.contains("overflow-x-auto"), room.classList.contains("w-max")]
  cleanup()
  return drawn
}

test("in a narrow column a Diagram shrinks to fit and scrolls what still cannot, and on a canvas it is drawn at its own size so its card grows to hold it", () => {
  expect([diagramRoomOf(false), diagramRoomOf(true)]).toEqual([
    [true, true, false],
    [false, false, true],
  ])
})

const sizeContainedIn = (text: string, onCanvas: boolean): boolean => {
  const view = onCanvas ? drawnOnCanvas(text, NARROW, () => null) : render(<Surface text={text} ports={pressingPorts(() => {})} />)
  const holder = view.container.querySelector<HTMLElement>("[data-compare], [data-split], [data-branches]")!
  const contained = [...holder.classList].some((name) => name.startsWith("@container"))
  cleanup()
  return contained
}

test("a Compare, Split or Branches is sized by its room in a column and by what it holds on a canvas, so a wide diagram inside widens its card", () => {
  const holders = [Compare.sample.text, Split.sample.text, Branches.sample.text]
  expect(holders.map((text) => [sizeContainedIn(text, false), sizeContainedIn(text, true)])).toEqual([
    [true, false],
    [true, false],
    [true, false],
  ])
})
