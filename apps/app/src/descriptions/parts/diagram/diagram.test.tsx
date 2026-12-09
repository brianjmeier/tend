import "../../../../test-support/dom"

import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"

import { Branches } from "../../../../../../packages/kit/src/parts/branches/branches"
import { Code } from "../../../../../../packages/kit/src/parts/code/code"
import { Compare } from "../../../../../../packages/kit/src/parts/compare/compare"
import { Diagram } from "../../../../../../packages/kit/src/parts/diagram/diagram"
import { Split } from "../../../../../../packages/kit/src/parts/split/split"
import { fixture } from "../../../../../../packages/view/src/fake"
import { Surface } from "../../description"
import { CanvasSeatContext } from "../../selection"
import { windowOf } from "../../window"
import { windowFactsOn, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { seatWith } from "../../../../test-support/descriptions/seat"
import { pressingPorts, problemsOf } from "../../../../test-support/descriptions/seen"
import { fakeScroll } from "../../../../test-support/scroll"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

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

test("on a canvas, a Diagram lays out for the room beside the conversation, never for its own room, which its card sizes to the drawing", () => {
  const laidIn = (roomWidth: number) => {
    const scroll = fakeScroll()
    scroll.placeOf = (element) => (element.hasAttribute("data-diagram-room") ? { width: roomWidth, height: 0 } : { width: 360, height: 80 })
    const view = render(
      <CanvasSeatContext.Provider value={seatWith({ layer: document.createElement("div"), room: { width: 1400, height: 800 }, scale: 1 })}>
        <Surface text={Diagram.sample.text} ports={{ ...pressingPorts(() => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }) }} />
      </CanvasSeatContext.Provider>,
    )
    const room = view.container.querySelector("[data-diagram-room]")!
    const laid = [room.getAttribute("data-direction"), room.getAttribute("data-scale")]
    cleanup()
    return laid
  }
  expect(laidIn(300)).toEqual(laidIn(1200))
})
