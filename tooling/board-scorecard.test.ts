import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { BASELINE_FILE, baselineText, caption, loadCorpus, montageSvg, scoreCorpus, table } from "./board-scorecard"

test("the baseline it writes is the one committed beside the scorecard", () => {
  expect(baselineText(scoreCorpus(loadCorpus()))).toBe(readFileSync(BASELINE_FILE, "utf8"))
})

test("the table has one row per fixture under its header", () => {
  const scores = scoreCorpus(loadCorpus())
  const lines = table(scores).split("\n")
  expect(lines[0]).toMatch(/^case\s+nodes\s+edges\s+cross\s+shared/)
  expect(lines.slice(1).map((line) => line.split(/\s+/)[0])).toEqual(Object.keys(scores))
})

test("a montage lays cells in rows, each image fitted inside its cell under its caption", () => {
  const image = { data: "AAAA", width: 1120, height: 200 }
  const cell = { caption: ["01 · before", "cross 0 · shared <1>"], image }
  const { svg, width, height } = montageSvg([[cell, cell], [cell]], "Title & more")
  expect(width).toBe(16 + 2 * (560 + 16))
  expect(height).toBe(36 + 2 * (3 * 14 + 4 + 400 + 16))
  expect(svg.match(/<image /g)).toHaveLength(3)
  // A wide image shrinks to the cell's width and keeps its aspect.
  expect(svg).toContain(`width="560" height="100"`)
  expect(svg).toContain("Title &amp; more")
  expect(svg).toContain("cross 0 · shared &lt;1&gt;")
})

test("a caption carries every counted defect and the phone read", () => {
  const [score] = Object.values(scoreCorpus(loadCorpus().filter(({ name }) => name === "09-fanout-join-td")))
  expect(caption(score!).join(" ")).toBe("cross 0 · shared 6 · through 0 · diag 7% · misranks 0 leaders 0 · overlaps 0 · phone 3.1px · fill 6.4%")
})
