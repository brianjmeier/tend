import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const WORK = [
  'root = Stack("stack", [work])',
  'work = Lanes("Work", [alder, birch])',
  'alder = ["Alder", [["Cut the branch", "From main", "good", []], ["Write the tests", "", "warn", ["Cut the branch"]], ["Open the draft", "", "plain", []]]]',
  'birch = ["Birch", [["Wire the page", "Needs the branch", "waits", ["Cut the branch"]]]]',
].join("\n")

const laneOf = (view: ReturnType<typeof drawnFrom>, name: string) => view.getByRole("list", { name })

const stepsOf = (lane: HTMLElement) => within(lane).getAllByRole("listitem").map((step) => [step.querySelector("h4")?.textContent, step.getAttribute("data-tone")])

test("Lanes draws its name and each lane in order as a list named by the lane, its steps in order with their tones, with no problems", () => {
  const view = drawnFrom(WORK)
  expect(problemsOf(view)).toEqual([])
  expect(view.getByRole("heading", { name: "Work" })).toBeTruthy()
  expect([stepsOf(laneOf(view, "Alder")), stepsOf(laneOf(view, "Birch"))]).toEqual([
    [
      ["Cut the branch", "good"],
      ["Write the tests", "warn"],
      ["Open the draft", "plain"],
    ],
    [["Wire the page", "waits"]],
  ])
  expect(within(laneOf(view, "Alder")).getByText("From main")).toBeTruthy()
})

test("an arrow stands between a step and the next only when the next names it, and naming an earlier step of its lane draws nothing more", () => {
  const view = drawnFrom(WORK.replace('["Open the draft", "", "plain", []]', '["Open the draft", "", "plain", ["Cut the branch"]]'))
  const arrowed = within(laneOf(view, "Alder"))
    .getAllByRole("listitem")
    .map((step) => step.hasAttribute("data-follows"))
  expect(arrowed).toEqual([false, true, false])
  expect(view.container.querySelectorAll("[data-arrow]").length).toBe(1)
})

test("a step that waits on a step of another lane says which under it, and a step coming after the one before it in its own lane says nothing more", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-waits]")].map((line) => line.textContent)).toEqual(["After Cut the branch, in Alder"])
  expect(within(laneOf(view, "Birch")).getByText("After Cut the branch, in Alder")).toBeTruthy()
})

test("each step takes a comment of its own, named by its title and its Lanes", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-card]")].map((card) => card.getAttribute("data-card"))).toEqual(["Cut the branch in Work", "Write the tests in Work", "Open the draft in Work", "Wire the page in Work"])
  fireEvent.click(within(laneOf(view, "Birch")).getByRole("heading", { name: "Wire the page" }))
  expect(view.getByRole("button", { name: "Comment on Wire the page in Work (M)" })).toBeTruthy()
})
