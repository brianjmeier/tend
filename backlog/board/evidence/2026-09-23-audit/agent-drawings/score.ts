/* A geometric scorecard for agent drawings — the half of ST-09 a machine can count. */
import { readFileSync, readdirSync } from "node:fs"
const W = "/home/user/wt-board-audit"
const { boardArrowLabel, boardShapeBounds } = await import(`${W}/packages/boards/src/board-layout.ts`)
const { renderedArrowRoute, routeMidpoint } = await import(`${W}/packages/boards/src/board-geometry.ts`)
const { fitCamera } = await import(`${W}/packages/renderer/src/boards/BoardCanvas.tsx`).catch(() => ({ fitCamera: undefined }))
const dir = process.argv[2]!
type P = { x: number; y: number }
const cross = (a: P, b: P, c: P, d: P) => { const s = (p: P, q: P, r: P) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); const d1 = s(a, b, c), d2 = s(a, b, d), d3 = s(c, d, a), d4 = s(c, d, b); return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6)) }
const inside = (p: P, r: any, m = 1) => p.x > r.x0 + m && p.x < r.x1 - m && p.y > r.y0 + m && p.y < r.y1 - m
const segThrough = (a: P, b: P, r: any) => { for (let t = 0.02; t < 1; t += 0.02) if (inside({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, r, 2)) return true; return false }
const rows: any[] = []
for (const f of readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
  const b = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))
  const byId = new Map(b.shapes.map((s: any) => [s.id, s]))
  const boxes = b.shapes.filter((s: any) => ["rect", "ellipse", "diamond", "file"].includes(s.kind))
  const center = (a: any) => typeof a === "string" ? (() => { const r = boardShapeBounds(byId.get(a)); return r && { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 } })() : a
  const arrows = b.shapes.filter((s: any) => (s.kind === "arrow" || s.kind === "line") && center(s.from) && center(s.to))
  const routes = arrows.map((a: any) => {
    const r = renderedArrowRoute(a, center(a.from), center(a.to))
    // clip ends to the boxes they bind (approx: drop portions inside endpoint boxes)
    return { a, r }
  })
  let shared = 0, crossings = 0, through = 0, diagonal = 0, segments = 0, leaders = 0, labelOverlaps = 0
  const labelRects: any[] = []
  for (let i = 0; i < routes.length; i++) {
    const { a, r } = routes[i]
    for (let k = 1; k < r.length; k++) {
      segments++
      if (Math.abs(r[k].x - r[k - 1].x) > 1 && Math.abs(r[k].y - r[k - 1].y) > 1) diagonal++
      for (const box of boxes) {
        if (box.id === a.from || box.id === a.to) continue
        if (segThrough(r[k - 1], r[k], boardShapeBounds(box))) { through++; break }
      }
    }
    for (let j = i + 1; j < routes.length; j++) {
      const o = routes[j].r
      for (let k = 1; k < r.length; k++) for (let m = 1; m < o.length; m++) {
        if (cross(r[k - 1], r[k], o[m - 1], o[m])) crossings++
        const A = r[k - 1], B = r[k], C = o[m - 1], D = o[m]
        const hz = (p: P, q: P) => Math.abs(p.y - q.y) < 1, vt = (p: P, q: P) => Math.abs(p.x - q.x) < 1
        const ov = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1))
        if (hz(A, B) && hz(C, D) && Math.abs(A.y - C.y) < 3 && ov(A.x, B.x, C.x, D.x) > 20) shared++
        if (vt(A, B) && vt(C, D) && Math.abs(A.x - C.x) < 3 && ov(A.y, B.y, C.y, D.y) > 20) shared++
      }
    }
    if (a.text) {
      const l = boardArrowLabel(a, routeMidpoint(r), b.shapes)
      if (l.leader) leaders++
      const rect = { x0: l.x - l.width / 2, x1: l.x + l.width / 2, y0: l.y - l.height / 2, y1: l.y + l.height / 2 }
      if (labelRects.some(o => rect.x0 < o.x1 && o.x0 < rect.x1 && rect.y0 < o.y1 && o.y0 < rect.y1)) labelOverlaps++
      labelRects.push(rect)
    }
  }
  const all = boxes.map((s: any) => boardShapeBounds(s))
  const x0 = Math.min(...all.map((r: any) => r.x0)), x1 = Math.max(...all.map((r: any) => r.x1)), y0 = Math.min(...all.map((r: any) => r.y0)), y1 = Math.max(...all.map((r: any) => r.y1))
  const w = x1 - x0, h = y1 - y0
  // effective label px at fit (FIT margin ~ 40, zoom max 1) in three sheet sizes
  const px = (vw: number, vh: number) => (12 * Math.min(1, (vw - 80) / w, (vh - 80) / h)).toFixed(1)
  // ink density: text area / box area
  const textArea = boxes.filter((s: any) => s.text).reduce((n: number, s: any) => n + s.text.length * 6.5 * 14, 0)
  const boxArea = boxes.reduce((n: number, s: any) => n + Math.abs(s.w * s.h), 0)
  rows.push({ case: f.replace(".json", ""), nodes: boxes.length, edges: arrows.length, crossings, shared, through, diagPct: segments ? Math.round(100 * diagonal / segments) : 0, leaders, labelOverlaps, extent: `${Math.round(w)}x${Math.round(h)}`, pxDesk: px(720, 900), pxIpadP: px(1024, 800), pxPhone: px(390, 700), textFill: (100 * textArea / boxArea).toFixed(0) + "%" })
}
console.table(rows)
