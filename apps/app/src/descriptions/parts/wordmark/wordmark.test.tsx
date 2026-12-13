import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark"
import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const SPROUT = "M8 13.5V8M8 8c0-2.5-1.8-4-4.5-4C3.5 6.7 5.3 8 8 8zM8 9.5c0-2 1.6-3.5 4.5-3.5 0 2.4-1.8 3.5-4.5 3.5z"

const hidden = (node: Node): boolean => node instanceof Element && node.getAttribute("aria-hidden") === "true"

const heard = (node: Node): string => {
  if (hidden(node)) return ""
  if (node.nodeType === node.TEXT_NODE) return node.textContent ?? ""
  return [...node.childNodes].map(heard).join("")
}

const markOf = (view: ReturnType<typeof drawnFrom>) => view.container.querySelector<HTMLElement>("[data-wordmark]")!

test("a Wordmark with its glyph beside draws the glyph and then its words in the wordmark face, and a reader hears only the words", () => {
  const mark = markOf(drawnFrom('root = Stack("stack", [Wordmark("Tend", "sprout", "beside")])'))
  const shown = [...mark.children]
  expect(shown.map((one) => [one.getAttribute("aria-hidden"), one.querySelector("path")?.getAttribute("d") ?? null, one.textContent])).toEqual([
    ["true", SPROUT, ""],
    [null, null, "Tend"],
  ])
  expect(shown[1]!.className).toContain("type-wordmark")
  expect(heard(mark)).toBe("Tend")
})

test("a Wordmark with its glyph as the initial draws the glyph in place of the first letter and the rest in the wordmark face, and a reader hears the whole words, not the rest", () => {
  const view = drawnFrom('root = Stack("stack", [Wordmark("Tend", "sprout", "initial")])')
  const mark = markOf(view)
  const seen = mark.querySelector<HTMLElement>('[aria-hidden="true"]')!
  expect(seen.className).toContain("type-wordmark")
  expect([seen.firstElementChild?.tagName.toLowerCase(), seen.textContent]).toEqual(["svg", "end"])
  expect(heard(mark)).toBe("Tend")
  expect(view.getByText("Tend")).toBeTruthy()
  expect(view.queryByRole("button")).toBeNull()
})

test("any of the kit's glyphs can stand in for a first letter, and words of one letter leave nothing after it", () => {
  const view = drawnFrom('root = Stack("stack", [Wordmark("Harbour", "home", "initial"), Wordmark("T", "sprout", "initial")])')
  const [harbour, one] = [...view.container.querySelectorAll<HTMLElement>("[data-wordmark]")]
  expect([heard(harbour!), harbour!.querySelector('[aria-hidden="true"]')!.textContent, harbour!.querySelector('[aria-hidden="true"] svg') !== null]).toEqual(["Harbour", "arbour", true])
  expect([heard(one!), one!.querySelector('[aria-hidden="true"]')!.textContent]).toEqual(["T", ""])
})

test("the kit page's sample draws one Wordmark of each placement", () => {
  const view = drawnFrom(Wordmark.sample.text)
  expect([...view.container.querySelectorAll<HTMLElement>("[data-wordmark]")].map((mark) => [mark.dataset.glyphAt, heard(mark)])).toEqual([
    ["beside", "Tend"],
    ["initial", "Tend"],
  ])
})

test("a Wordmark given a glyph the kit lacks is reported and left out, and the rest still draws", () => {
  const view = drawnFrom('root = Stack("stack", [Wordmark("Tend", "tulip", "beside"), Text("And this")])')
  expect(problemsOf(view).some((problem) => problem.startsWith("In root, Wordmark"))).toBe(true)
  expect(view.container.querySelector("[data-wordmark]")).toBeNull()
  expect(view.getByText("And this")).toBeTruthy()
})
