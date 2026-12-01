import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const WORK = [
  'root = Stack("stack", [work])',
  'work = Graph("Work", [cut, tests, page], [["cut", "tests", ""], ["tests", "cut", "red again"], ["cut", "page", "branch"]])',
  'cut = ["cut", "Cut the branch", "From main", ["merged", "good"], "Alder"]',
  'tests = ["tests", "Write the tests", "", ["blocked by Cedar", "warn"], "Alder"]',
  'page = ["page", "Wire the page", "", "", "Birch"]',
].join("\n")

const nodesOf = (view: ReturnType<typeof drawnFrom>) => [...view.container.querySelectorAll("[data-node]")].map((node) => [node.getAttribute("data-node"), node.querySelector("h4")?.textContent, node.querySelector("[data-state]")?.textContent ?? null, node.querySelector("[data-state]")?.getAttribute("data-tone") ?? null])

test("a Graph draws its name and each node as a box with its title, its line and its state as a word in its tone, with no problems", () => {
  const view = drawnFrom(WORK)
  expect(problemsOf(view)).toEqual([])
  expect(view.getByRole("heading", { name: "Work" })).toBeTruthy()
  expect(nodesOf(view)).toEqual([
    ["cut", "Cut the branch", "merged", "good"],
    ["tests", "Write the tests", "blocked by Cedar", "warn"],
    ["page", "Wire the page", null, null],
  ])
  expect(view.getByText("From main")).toBeTruthy()
})

test("each edge is a line ending in an arrowhead, its words beside it, the way back of a cycle included", () => {
  const view = drawnFrom(WORK)
  const edges = [...view.container.querySelectorAll("[data-edge]")]
  expect(edges.map((edge) => [edge.getAttribute("data-edge"), edge.getAttribute("marker-end")?.startsWith("url(#")])).toEqual([
    ["cut to tests", true],
    ["tests to cut", true],
    ["cut to page", true],
  ])
  expect([view.getByText("red again"), view.getByText("branch")].every(Boolean)).toBe(true)
})

test("a reader that cannot see the lines hears, in each box, what it comes after", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-node] [data-after]")].map((line) => line.textContent)).toEqual(["After Write the tests, red again", "After Cut the branch", "After Cut the branch, branch"])
})

test("lanes are drawn as bands named by their lane, and nodes in no lane draw no band", () => {
  expect([...drawnFrom(WORK).container.querySelectorAll("[data-band]")].map((band) => band.textContent)).toEqual(["Alder", "Birch"])
  cleanup()
  expect(drawnFrom('root = Stack("stack", [Graph("Work", [["a", "Cut", "", "", ""], ["b", "Ship", "", "", ""]], [["a", "b", ""]])])').container.querySelectorAll("[data-band]").length).toBe(0)
})

test("a Graph draws no legend: each state says itself", () => {
  expect(drawnFrom(WORK).queryByRole("list", { name: "What the colours mean" })).toBeNull()
})

test("each node takes a comment of its own, named by its title and its Graph", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-card]")].map((card) => card.getAttribute("data-card"))).toEqual(["Cut the branch in Work", "Write the tests in Work", "Wire the page in Work"])
  fireEvent.click(view.getByRole("heading", { name: "Wire the page" }))
  expect(view.getByRole("button", { name: "Comment on Wire the page in Work (M)" })).toBeTruthy()
})

const TENDIES = ['root = Stack("stack", [work])', 'work = Graph("Who does what", [["tendy", "t-moss", ""], ["review", "Review", "", "", ""], ["tendy", "t-gone", ""]], [["t-moss", "review", "hands to"], ["review", "t-gone", ""]])'].join("\n")

test("a Tendy in a Graph is drawn as its small card, with its name, its role and how it is, and pressing it opens the Tendy", () => {
  const { view, seen } = drawnLive(TENDIES, fixture())
  const moss = within(view.container.querySelector('[data-node="t-moss"]') as HTMLElement)
  expect([moss.getByRole("heading", { name: "Moss" }).textContent, moss.getByText("Builder").textContent]).toEqual(["Moss", "Builder"])
  fireEvent.click(moss.getByRole("button", { name: "Moss" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") } }])
})

test("a Tendy in a Graph that has since ended, or is not here, is drawn as a box that says so, with nothing to press", () => {
  const { view } = drawnLive(TENDIES, fixture())
  const gone = view.container.querySelector('[data-node="t-gone"]') as HTMLElement
  expect([gone.querySelector("h4")?.textContent, gone.querySelector("[data-state]")?.textContent, gone.querySelectorAll("button").length]).toEqual(["A Tendy no longer here", "ended", 0])
})
