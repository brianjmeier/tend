import { expect, test } from "bun:test"
import { COORDINATE_PASSES, ORDER_SWEEPS, componentsOf, layeredLayout, rankNodes } from "./layered-layout"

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

/* ————— BD-26: the layered layout ————— */

const square = () => ({ w: 40, h: 40 })
const gaps = { rank: 20, node: 10, component: 30 }

test("LR is the TD layout transposed", () => {
  const ids = ["a", "b", "c", "d", "e"]
  const graph = edges("a>b", "a>c", "b>d", "c>d", "a>e")
  const down = layeredLayout({ ids, edges: graph, size: square, vertical: true, reversed: false, gaps })
  const across = layeredLayout({ ids, edges: graph, size: square, vertical: false, reversed: false, gaps })
  expect(Object.fromEntries([...across.at].map(([id, at]) => [id, { x: at.y, y: at.x }]))).toEqual(Object.fromEntries(down.at))
})

test("BT and RL run the ranks backwards", () => {
  const ids = ["a", "b"]
  const up = layeredLayout({ ids, edges: edges("a>b"), size: square, vertical: true, reversed: true, gaps })
  expect(up.at.get("b")!.y).toBe(0)
  expect(up.at.get("a")!.y).toBe(40 + 20)
})

test("barycenter sweeps untangle a crossing the source order draws", () => {
  /* Written so rank 1 comes out as [y, x] under [a, b]: a → x, b → y cross. */
  const layout = layeredLayout({ ids: ["a", "b", "y", "x"], edges: edges("a>x", "b>y"), size: square, vertical: true, reversed: false, gaps })
  const x = (id: string) => layout.at.get(id)!.x
  expect(x("a") < x("b")).toBe(x("x") < x("y"))
})

test("a long edge is ordered like any other: its dummy slots count its crossings", () => {
  /* b → d skips c's rank. Through its slot beside c, d is drawn on b's
     side of e; without the slot, d and e tie under c, keep source order,
     and b → d crosses c → e. */
  const layout = layeredLayout({ ids: ["a", "b", "c", "d", "e"], edges: edges("a>c", "c>d", "c>e", "b>d"), size: square, vertical: true, reversed: false, gaps })
  const x = (id: string) => layout.at.get(id)!.x
  expect(layout.rank.get("d")).toBe(2)
  expect(x("a") < x("b")).toBe(true)
  expect(x("e") < x("d")).toBe(true)
})

test("a loop back does not pull a parent off its only child", () => {
  /* d → a closes the cycle; turned round, it passes a dummy beside b and c
     that aims where they do. The chain still runs straight, and the edge
     passing by takes the slack. */
  const ids = ["a", "b", "c", "d"]
  const layout = layeredLayout({ ids, edges: edges("a>b", "b>c", "c>d", "d>a", "b>a", "c>a"), size: square, vertical: true, reversed: false, gaps })
  const centre = (id: string) => layout.at.get(id)!.x + 20
  expect(ids.map(centre)).toEqual(ids.map(() => centre("a")))
})

test("a long forward edge does not pull a parent off its only child either", () => {
  /* a → d skips b and c: its dummies share their ranks and aim at a and d. */
  const ids = ["a", "b", "c", "d"]
  const layout = layeredLayout({ ids, edges: edges("a>b", "b>c", "c>d", "a>d"), size: square, vertical: true, reversed: false, gaps })
  const centre = (id: string) => layout.at.get(id)!.x + 20
  expect(centre("b")).toBe(centre("c"))
})

test("a 40-node diagram lays out within the fixed iteration budget", () => {
  /* Four ranks of ten, every node wired to three in the next: crossings a
     barycenter cannot remove, so the budget, not a zero, stops it. */
  const ids = Array.from({ length: 40 }, (_, n) => `n${n}`)
  const graph = ids.flatMap((id, n) => n >= 30 ? [] : [1, 4, 7].map(step => ({ from: id, to: `n${10 * (Math.floor(n / 10) + 1) + (n + step) % 10}` })))
  const layout = layeredLayout({ ids, edges: graph, size: square, vertical: true, reversed: false, gaps })
  const [one, ...others] = layout.iterations
  /* One component, which the sweep budget stops, not a zero-crossing order. */
  expect(others).toEqual([])
  expect(one).toEqual({ orderSweeps: ORDER_SWEEPS, coordinatePasses: COORDINATE_PASSES })
  expect(ORDER_SWEEPS).toBeLessThanOrEqual(8)
  expect(COORDINATE_PASSES).toBeLessThanOrEqual(8)
  expect(layout.at.size).toBe(40)
})

test("the same graph always gives the same layout", () => {
  const ids = Array.from({ length: 12 }, (_, n) => `n${n}`)
  const graph = ids.slice(1).map((id, n) => ({ from: ids[Math.floor(n / 2)]!, to: id }))
  const once = layeredLayout({ ids, edges: graph, size: square, vertical: true, reversed: false, gaps })
  const twice = layeredLayout({ ids: [...ids], edges: graph.map(edge => ({ ...edge })), size: square, vertical: true, reversed: false, gaps })
  expect(twice).toEqual(once)
})
