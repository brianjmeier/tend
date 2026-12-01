import "../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { createLibrary, Renderer, type OpenUIError } from "@openuidev/react-lang"

import { Do, KIT_ROOT } from "../../../../../packages/kit/src/index"
import { Badge } from "../../../../../packages/kit/src/parts/badge/badge"
import { KIT_DRAWN } from "../drawn"
import { drawn, DrawnFrom } from "./drawing"

afterEach(cleanup)

const brokenBadge = () => {
  const seen = { tries: 0 }
  const Broken = drawn(Badge, () => {
    seen.tries += 1
    throw new Error("the badge broke")
  })
  const library = createLibrary({ root: KIT_ROOT, components: [...Object.values(KIT_DRAWN.tend.components).filter((one) => one.name !== Badge.name), Broken], actions: [Do] })
  const caught: OpenUIError[] = []
  const drawnAt = (text: string) => (
    <DrawnFrom.Provider value={0}>
      <Renderer response={text} library={library} isStreaming={false} publishObservability={false} onError={(errors) => caught.push(...errors)} />
    </DrawnFrom.Provider>
  )
  return { seen, caught, drawnAt }
}

const BOARD = (words: string): string => `root = Stack("stack", [Badge("${words}", "good"), Text("After the badge")])`

test("a kit part that throws every time says it could not draw once, the library's own boundary never catches it, and the rest of the description draws", () => {
  const { seen, caught, drawnAt } = brokenBadge()
  const view = render(drawnAt(BOARD("Going")))
  const first = seen.tries
  Array.from({ length: 10 }).forEach(() => view.rerender(drawnAt(BOARD("Going"))))

  expect(seen.tries).toBe(first)
  expect(view.getAllByRole("alert").map((alert) => alert.textContent)).toEqual(["Badge could not draw: the badge broke"])
  expect(view.getByText("After the badge")).toBeTruthy()
  expect(caught.filter((error) => error.source !== "parser")).toEqual([])
})

test("a kit part that could not draw gets one new try when what it is given changes by value", () => {
  const { seen, drawnAt } = brokenBadge()
  const view = render(drawnAt(BOARD("Going")))
  const first = seen.tries
  view.rerender(drawnAt(BOARD("Gone")))
  const changed = seen.tries
  Array.from({ length: 10 }).forEach(() => view.rerender(drawnAt(BOARD("Gone"))))

  expect([first > 0, changed > first, seen.tries]).toEqual([true, true, changed])
  expect(view.getAllByRole("alert").map((alert) => alert.textContent)).toEqual(["Badge could not draw: the badge broke"])
})
