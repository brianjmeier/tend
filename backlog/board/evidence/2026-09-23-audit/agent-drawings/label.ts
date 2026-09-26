import { readFileSync } from "node:fs"
const W = "/home/user/wt-board-audit"
const { boardArrowLabel } = await import(`${W}/packages/boards/src/board-layout.ts`)
const { renderedArrowRoute, routeMidpoint } = await import(`${W}/packages/boards/src/board-geometry.ts`)
const b = JSON.parse(readFileSync(process.argv[2]!, "utf8"))
const byId = new Map(b.shapes.map((s: any) => [s.id, s]))
const c = (id: string) => { const s: any = byId.get(id); return { x: s.x + s.w / 2, y: s.y + s.h / 2 } }
for (const a of b.shapes.filter((s: any) => s.kind === "arrow" && s.text)) {
  const route = renderedArrowRoute(a, c(a.from), c(a.to))
  const mid = routeMidpoint(route)
  const with_ = boardArrowLabel(a, mid, b.shapes)
  const without = boardArrowLabel(a, mid, b.shapes.filter((s: any) => s.kind !== "arrow" || s.id === a.id))
  console.log(a.text, "mid", Math.round(mid.y), "label y", Math.round(with_.y), "| ignoring other arrows:", Math.round(without.y))
}
