import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

test("a Legend draws each tone's mark beside what it means, in order, as one list", () => {
  const view = drawnFrom('root = Stack("stack", [Legend([["good", "Ready to land"], ["waits", "Waits on you"]])])')
  expect(problemsOf(view)).toEqual([])
  const legend = view.getByRole("list", { name: "What the colours mean" })
  expect(within(legend).getAllByRole("listitem").map((entry) => [entry.textContent, entry.querySelector("[data-tone]")?.getAttribute("data-tone")])).toEqual([
    ["Ready to land", "good"],
    ["Waits on you", "waits"],
  ])
})
