import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { drawnFrom, problemsOf } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const WORK = [
  'root = Stack("stack", [work])',
  'work = Graph("Work", [cut, tests, page], [["cut", "tests", ""], ["tests", "cut", "red again"], ["cut", "page", "branch"]], [["good", "Done"], ["warn", "Held by a check"]])',
  'cut = ["cut", "Cut the branch", "From main", "good", "Alder"]',
  'tests = ["tests", "Write the tests", "", "warn", "Alder"]',
  'page = ["page", "Wire the page", "", "plain", "Birch"]',
].join("\n")

const nodesOf = (view: ReturnType<typeof drawnFrom>) => [...view.container.querySelectorAll("[data-node]")].map((node) => [node.getAttribute("data-node"), node.querySelector("h4")?.textContent, node.getAttribute("data-tone")])

test("a Graph draws its name and each node as a box with its title, its line and its tone, with no problems", () => {
  const view = drawnFrom(WORK)
  expect(problemsOf(view)).toEqual([])
  expect(view.getByRole("heading", { name: "Work" })).toBeTruthy()
  expect(nodesOf(view)).toEqual([
    ["cut", "Cut the branch", "good"],
    ["tests", "Write the tests", "warn"],
    ["page", "Wire the page", "plain"],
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

test("lanes are drawn as bands named by their lane, and the tones as the Graph's legend", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-band]")].map((band) => band.textContent)).toEqual(["Alder", "Birch"])
  expect(within(view.getByRole("list", { name: "What the colours mean" })).getAllByRole("listitem").map((entry) => entry.textContent)).toEqual(["Done", "Held by a check"])
})

test("a Graph with no tones said draws no legend, and nodes in no lane draw no band", () => {
  const view = drawnFrom('root = Stack("stack", [Graph("Work", [["a", "Cut", "", "plain", ""], ["b", "Ship", "", "plain", ""]], [["a", "b", ""]], [])])')
  expect([view.queryByRole("list", { name: "What the colours mean" }), view.container.querySelectorAll("[data-band]").length]).toEqual([null, 0])
})

test("each node takes a comment of its own, named by its title and its Graph", () => {
  const view = drawnFrom(WORK)
  expect([...view.container.querySelectorAll("[data-card]")].map((card) => card.getAttribute("data-card"))).toEqual(["Cut the branch in Work", "Write the tests in Work", "Wire the page in Work"])
  fireEvent.click(view.getByRole("heading", { name: "Wire the page" }))
  expect(view.getByRole("button", { name: "Comment on Wire the page in Work (M)" })).toBeTruthy()
})
