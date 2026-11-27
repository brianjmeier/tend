import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Wordmark draws its words in the wordmark face beside its glyph, which a reader does not hear", () => {
  const view = drawnFrom('root = Stack("stack", [Wordmark("Tend", "leaf")])')
  const mark = view.container.querySelector<HTMLElement>("[data-wordmark]")!
  expect(mark.textContent).toBe("Tend")
  expect(view.getByText("Tend").className).toContain("type-wordmark")
  expect(mark.querySelector('[aria-hidden="true"] svg')).not.toBeNull()
  expect(view.queryByRole("button")).toBeNull()
})

test("a Wordmark given a glyph the kit lacks is reported and left out, and the rest still draws", () => {
  const view = drawnFrom('root = Stack("stack", [Wordmark("Tend", "tulip"), Text("And this")])')
  expect(problemsOf(view).some((problem) => problem.startsWith("In root, Wordmark"))).toBe(true)
  expect(view.container.querySelector("[data-wordmark]")).toBeNull()
  expect(view.getByText("And this")).toBeTruthy()
})
