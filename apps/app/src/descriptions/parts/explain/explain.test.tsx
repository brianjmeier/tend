import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const FULL = [
  'root = Stack("stack", [orchard])',
  "orchard = Explain(finding, questions, context, uses, change, open, risks, untested, decisions)",
  'finding = ["Nets in Orchard are now ordered before they are hung.", "tested"]',
  'questions = [["Does Fern see the change?", "Only in the order of her rows.", "read in code"]]',
  'context = [["Orchard hung nets in the order they arrived.", "read in code"], ["Two crews saw rows out of turn.", "assumed"]]',
  'uses = [["A crew hangs rows top to bottom in the order shown.", "tested"]]',
  'change = [["Rows hung as they arrived.", "Rows hung by their number.", "tested"]]',
  'open = ["Whether the phone list follows the same order."]',
  'risks = [["A crew on an old app", "Rows show in the old order until it updates.", "unseen", "assumed"], ["Fern", "A row with no number hangs last.", "seen", "read in code"]]',
  'untested = ["A garden of more than forty rows."]',
  'decisions = [["Ship it now or wait for the phone list?", "Ship it now.", "The phone list reads the same order."]]',
].join("\n")

const THREE = ['root = Stack("stack", [orchard])', 'orchard = Explain(["Nets in Orchard are now ordered before they are hung.", "tested"], [], [], [], [], ["Whether the phone list follows the same order."], [], [], [["Ship it now?", "Ship it now.", "The phone list reads the same order."]])'].join("\n")

const headingsOf = (view: ReturnType<typeof drawnFrom>) => [...view.container.querySelectorAll("[data-explain] h3, [data-explain] h4")].map((heading) => heading.textContent)

const marksOf = (view: ReturnType<typeof drawnFrom>) => [...view.container.querySelectorAll("[data-mark]")].map((mark) => [mark.closest("[data-claim]")?.getAttribute("data-claim"), mark.textContent])

test("an Explain draws the finding first and each field under a heading that says what it holds, in the order written, with no problems", () => {
  const view = drawnFrom(FULL)
  expect(problemsOf(view)).toEqual([])
  expect(headingsOf(view)).toEqual(["Nets in Orchard are now ordered before they are hung.", "Your questions", "Context", "What it does for a user", "Before and after", "Still open", "Risks", "Not tested", "Yours to decide"])
})

test("every claim says in words how it is known, on the claim itself, and nothing on the card explains the marks", () => {
  const view = drawnFrom(FULL)
  expect(marksOf(view)).toEqual([
    ["finding", "tested"],
    ["question 1", "read in code"],
    ["context 1", "read in code"],
    ["context 2", "assumed"],
    ["use 1", "tested"],
    ["change 1", "tested"],
    ["risk 1", "assumed"],
    ["risk 2", "read in code"],
  ])
  expect(view.container.textContent?.toLowerCase().includes("legend")).toBe(false)
  expect([...view.container.querySelectorAll("[data-mark]")].every((mark) => mark.getAttribute("data-tone") !== null)).toBe(true)
})

test("a question stands beside its answer, a change shows before and after, a risk says who meets it, what happens and whether it would be seen, a decision its recommendation and why", () => {
  const view = drawnFrom(FULL)
  const text = (selector: string) => view.container.querySelector(selector)?.textContent
  expect(text('[data-claim="question 1"]')).toBe("Does Fern see the change?Only in the order of her rows.read in code")
  expect(text('[data-claim="change 1"]')).toBe("BeforeRows hung as they arrived.AftertestedRows hung by their number.")
  expect(text('[data-claim="risk 1"]')).toBe("A crew on an old appRows show in the old order until it updates.would go unseenassumed")
  expect(text('[data-claim="risk 2"]')).toBe("FernA row with no number hangs last.would be seenread in code")
  expect(text('[data-decision="1"]')).toBe("Ship it now or wait for the phone list?Recommended: Ship it now.Why: The phone list reads the same order.")
})

test("a field written [] is left out of the drawing, heading and all", () => {
  const view = drawnFrom(THREE)
  expect(problemsOf(view)).toEqual([])
  expect(headingsOf(view)).toEqual(["Nets in Orchard are now ordered before they are hung.", "Still open", "Yours to decide"])
})

test("every line wraps anywhere, so a phone never scrolls sideways and no word is cut, and the Explain has no press of its own", () => {
  const view = drawnFrom(FULL)
  const lines = [...view.container.querySelectorAll("[data-explain] h3, [data-explain] p, [data-explain] li, [data-explain] dd")]
  expect(lines.length).toBeGreaterThan(10)
  expect(lines.filter((line) => !line.className.includes("[overflow-wrap:anywhere]")).map((line) => line.textContent)).toEqual([])
  expect(view.container.querySelectorAll("[data-explain] button").length).toBe(0)
})

test("a risk's two marks stand together in one group that wraps as one, so they never split across rows", () => {
  const view = drawnFrom(FULL)
  const groups = [...view.container.querySelectorAll('[data-claim^="risk"]')].map((risk) => {
    const seen = risk.querySelector("[data-seen]")
    const mark = risk.querySelector("[data-mark]")
    return [seen?.parentElement === mark?.parentElement, seen?.parentElement?.hasAttribute("data-marks"), seen?.parentElement?.className.includes("shrink-0")]
  })
  expect(groups).toEqual([
    [true, true, true],
    [true, true, true],
  ])
})

test("every claim's marks stand in one group that wraps as one, and a change's mark stands in its After box, by the change it marks", () => {
  const view = drawnFrom(FULL)
  const marks = [...view.container.querySelectorAll("[data-mark]")]
  expect(marks.length).toBe(8)
  expect(marks.filter((mark) => !mark.parentElement?.hasAttribute("data-marks")).map((mark) => mark.closest("[data-claim]")?.getAttribute("data-claim"))).toEqual([])
  expect(view.container.querySelector('[data-claim="change 1"] [data-side="after"] [data-mark]')?.textContent).toBe("tested")
})

test("a mark is drawn with the kit's own chip, the one a Badge draws", () => {
  const badge = drawnFrom('root = Stack("row", [Badge("tested", "good")])').getByText("tested").className
  cleanup()
  const mark = drawnFrom(FULL).container.querySelector('[data-claim="finding"] [data-mark]')
  expect(mark?.className).toBe(badge)
})
