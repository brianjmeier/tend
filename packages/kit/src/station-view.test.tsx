import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { StationView, type StationRender } from "./station-view"

afterEach(cleanup)

const DECIDED: StationRender = {
  note: "decided for you",
  plates: [
    { label: "Working", rowIds: ["r1", "missing", "r2"] },
    { label: "Later", rowIds: ["r3"] },
  ],
  rows: {
    r1: { state: "working", word: "working", name: "Alpha", attention: 1, needsYou: 0.2 },
    r2: {
      state: "needs",
      word: "needs you",
      name: "Bravo",
      second: "reviewer-beta asked you 3h ago",
      attention: 3,
      needsYou: 0.9,
      lead: { verb: "review", label: "Review" },
    },
    r3: { state: "resting", word: "resting", name: "Charlie", attention: 0, needsYou: 0.1 },
  },
}

describe("the fixed face of a decided render", () => {
  test("draws the note, the plates with their counts, and the rows inside them", () => {
    const view = render(<StationView render={DECIDED} />)
    expect(view.getByText("decided for you")).toBeTruthy()
    const working = view.getByText("Working").closest("button")!
    const later = view.getByText("Later").closest("button")!
    expect(working.textContent).toBe("Working2")
    expect(later.textContent).toBe("Later1")
  })

  test("a plate's rows are its own order, made stable by attention descending", () => {
    const view = render(<StationView render={DECIDED} />)
    expect([...view.container.querySelectorAll("[data-state]")].map((dot) => dot.getAttribute("data-state"))).toEqual([
      "needs",
      "working",
      "resting",
    ])
    const bravo = view.getByText("Bravo")
    const alpha = view.getByText("Alpha")
    const charlie = view.getByText("Charlie")
    expect(bravo.compareDocumentPosition(alpha) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(alpha.compareDocumentPosition(charlie) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  test("the needs-you chip stands on the row that needs you and nowhere else", () => {
    const view = render(<StationView render={DECIDED} />)
    const bravo = view.getByText("Bravo").closest(".group") as HTMLElement
    const alpha = view.getByText("Alpha").closest(".group") as HTMLElement
    expect(bravo.querySelector('[data-tone="amber"]')?.textContent).toBe("needs you")
    expect(alpha.querySelector('[data-tone="amber"]')).toBeNull()
  })

  test("a row's lead is a press that names its verb and calls back with the row", () => {
    const pressed: [string, string][] = []
    const view = render(<StationView render={DECIDED} onLead={(rowId, verb) => pressed.push([rowId, verb])} />)
    const lead = view.getByRole("button", { name: "Review" })
    fireEvent.click(lead)
    expect(pressed).toEqual([["r2", "review"]])
  })

  test("a row id the rows do not hold is not drawn", () => {
    const view = render(<StationView render={DECIDED} />)
    expect(view.queryByText("missing")).toBeNull()
  })
})
