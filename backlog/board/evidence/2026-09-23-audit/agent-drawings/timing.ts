const W = "/home/user/wt-board-audit"
const { routeBoard } = await import(`${W}/packages/boards/src/board-route.ts`)
const { layoutBoardText } = await import(`${W}/packages/boards/src/board-layout.ts`)
const { applyOpsLocally } = await import(`${W}/packages/renderer/src/boards/apply-ops.ts`)
const { mermaidFlowchart } = await import(`${W}/examples/board-authoring/mermaid-flowchart.ts`)
import { readFileSync } from "node:fs"
const S = process.argv[2]!
const time = (label: string, board: any, id: string) => {
  const box = board.shapes.find((s: any) => s.id === id)
  const t0 = performance.now(); let n = 0
  for (let i = 0; i < 20; i++) { applyOpsLocally(board, [{ op: "set", id, fields: { x: box.x + i * 3, y: box.y + i * 2 } }]); n++ }
  console.log(label, board.shapes.length, "shapes", ((performance.now() - t0) / n).toFixed(1), "ms per drag frame (applyOpsLocally)")
}
for (const n of ["03-flowchart-decision-loop", "05-architecture-td", "13-worker-lifecycle"]) {
  const b = JSON.parse(readFileSync(`${S}/${n}.json`, "utf8"))
  time(n, b, b.shapes.find((s: any) => s.kind !== "arrow").id)
}
// 60-node generated graph
let src = "flowchart TD\n"
for (let i = 1; i < 60; i++) src += `  n${i}[step ${i}] --> n${i + 1}[step ${i + 1}]\n` + (i % 4 === 0 ? `  n${i} --> n${Math.max(1, i - 3)}[step ${Math.max(1, i - 3)}]\n` : "")
const plan = mermaidFlowchart(src, { destination: { session: "a", board: "b" }, board: { revision: 0, shapes: [] }, namespace: "big", origin: { x: 0, y: 0 } })
let big: any = { revision: 0, shapes: [] }
const t0 = performance.now()
big = applyOpsLocally(big, plan.patch.ops)
console.log("insert 60-node", big.shapes.length, "shapes", (performance.now() - t0).toFixed(0), "ms")
time("big", big, "big:0:node:n30")
