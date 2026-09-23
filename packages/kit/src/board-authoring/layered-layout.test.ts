import { expect, test } from "bun:test"
import { componentsOf, rankNodes } from "./layered-layout"

const edges = (...pairs: string[]) => pairs.map(pair => { const [from, to] = pair.split(">"); return { from: from!, to: to! } })
const ranks = (ids: string, ...pairs: string[]) => Object.fromEntries(rankNodes(ids.split(" "), edges(...pairs)).rank)

/* ————— BD-24: every source on the first rank; a join below all its parents ————— */

test("every source is on rank 0, however many a component has", () => {
  /* The guidance's SIGTERM example: two claims feed one question. */
  expect(ranks("tests why logs sup fix ok", "tests>why", "logs>why", "why>sup", "sup>fix", "fix>ok"))
    .toEqual({ tests: 0, why: 1, logs: 0, sup: 2, fix: 3, ok: 4 })
})

test("a join is one rank past the furthest of its parents, not the nearest", () => {
  expect(ranks("a b c d", "a>b", "b>c", "c>d", "a>d")).toEqual({ a: 0, b: 1, c: 2, d: 3 })
})

test("a cycle is broken at the edge that closes it, in source order", () => {
  const { rank, back } = rankNodes(["A", "B", "C", "D"], edges("A>B", "B>C", "B>D", "D>A"))
  expect(Object.fromEntries(rank)).toEqual({ A: 0, B: 1, C: 2, D: 2 })
  expect([...back]).toEqual([3])
})

test("a self-loop closes a cycle on its own node and ranks nothing", () => {
  const { rank, back } = rankNodes(["A", "B"], edges("A>A", "A>B"))
  expect(Object.fromEntries(rank)).toEqual({ A: 0, B: 1 })
  expect([...back]).toEqual([0])
})

test("a graph that is all cycle still ranks, from its first node", () => {
  expect(ranks("a b c", "a>b", "b>c", "c>a")).toEqual({ a: 0, b: 1, c: 2 })
})

test("components are found through edges either way, in source order", () => {
  expect(componentsOf(["a", "x", "b", "y", "z"], edges("a>b", "y>x"))).toEqual([["a", "b"], ["x", "y"], ["z"]])
})
