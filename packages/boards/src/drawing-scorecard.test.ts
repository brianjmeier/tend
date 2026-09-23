/**
 * BD-23 — the geometric scorecard for agent drawings.
 *
 * Three layers, in this order:
 *  1. the scorer on tiny boards: each metric counts the one thing it names;
 *  2. the targets over the corpus (the audit's 14 boards, re-laid out by the
 *     boards package's own pass): a target met today is a hard assertion, one
 *     not yet met is a `test.todo` naming the BD ticket whose PR turns it on;
 *  3. the baseline: no fixture scores worse than its committed numbers, the
 *     committed numbers are today's (an improvement re-records them with
 *     `bun run board-scorecard:baseline`), and they reconcile with the
 *     audit's `scorecard.txt`.
 *
 * The fixture set and the targets live here, in one place, and are easy to
 * change.
 */
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { BoardPoint, BoardRecord, BoardShape } from "./board-geometry"
import { boardShapeBounds } from "./board-layout"
import {
  DRAWING_SHEETS,
  scoreDrawing,
  scorecardLayout,
  type DrawingScore,
} from "./drawing-scorecard"

const board = (shapes: BoardShape[]): BoardRecord => ({ revision: 1, shapes })
const rect = (id: string, x: number, y: number, w = 100, h = 50, text?: string): BoardShape =>
  ({ id, kind: "rect", x, y, w, h, ...(text === undefined ? {} : { text }) })
const arrow = (id: string, from: string | BoardPoint, to: string | BoardPoint, extra: Partial<Extract<BoardShape, { kind: "arrow" }>> = {}): BoardShape =>
  ({ id, kind: "arrow", from, to, ...extra })

/* ————— 1. the scorer on tiny boards ————— */

describe("the scorer counts each defect once", () => {
  test("two arrows that cross count one crossing", () => {
    const score = scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("b", { x: 0, y: 100 }, { x: 100, y: 0 }),
    ]))
    expect(score.crossings).toBe(1)
    expect(score.shared).toBe(0)
  })

  test("arrows that meet only at a shared end do not cross", () => {
    expect(scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("b", { x: 100, y: 100 }, { x: 200, y: 0 }),
    ])).crossings).toBe(0)
  })

  test("two arrows running along one line count one shared segment, and no crossing", () => {
    const score = scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 0 }),
      arrow("b", { x: 30, y: 1 }, { x: 150, y: 1 }),
    ]))
    expect(score.shared).toBe(1)
    expect(score.crossings).toBe(0)
  })

  test("parallel arrows a channel apart share nothing", () => {
    expect(scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 0 }),
      arrow("b", { x: 0, y: 8 }, { x: 100, y: 8 }),
    ])).shared).toBe(0)
  })

  test("an arrow through a box it does not bind counts once; its own ends do not", () => {
    const score = scoreDrawing(board([
      rect("a", 0, 0), rect("mid", 200, 0), rect("b", 400, 0),
      arrow("e", "a", "b"),
    ]))
    expect(score.through).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 400, 0), arrow("e", "a", "b")])).through).toBe(0)
  })

  test("a label pushed off its shaft by a box counts one leader", () => {
    const score = scoreDrawing(board([
      rect("a", 0, 0), rect("mid", 200, 0), rect("b", 400, 0),
      arrow("e", "a", "b", { text: "yes" }),
    ]))
    expect(score.leaders).toBe(1)
    expect(score.labelOverlaps).toBe(0)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 400, 0), arrow("e", "a", "b", { text: "yes" })])).leaders).toBe(0)
  })

  test("two labels printed over each other count one overlap", () => {
    /* A pair in opposite directions: each label steps off the other's shaft
       to the same spot. */
    const score = scoreDrawing(board([
      arrow("go", { x: 0, y: 0 }, { x: 200, y: 0 }, { text: "go" }),
      arrow("back", { x: 200, y: 0 }, { x: 0, y: 0 }, { text: "back" }),
    ]))
    expect(score.labelOverlaps).toBe(1)
  })

  test("the diagonal share counts slanted segments, not the rounded corners of an elbow", () => {
    expect(scoreDrawing(board([arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 })])).diagonalPct).toBe(100)
    const elbow = scoreDrawing(board([
      rect("a", 0, 0), rect("b", 300, 200),
      arrow("e", "a", "b", { route: "auto", points: [{ x: 116, y: 25 }, { x: 250, y: 25 }, { x: 250, y: 225 }, { x: 284, y: 225 }] }),
    ]))
    expect(elbow.diagonalPct).toBe(0)
    const mixed = scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("b", { x: 0, y: 200 }, { x: 100, y: 200 }),
    ]))
    expect(mixed.diagonalPct).toBe(50)
  })

  test("a second root on a later rank counts one misrank, in either direction", () => {
    /* TD: two sources feed a join, but the second sits below the join. */
    const td = [rect("s1", 0, 0), rect("j", 0, 100), rect("s2", 0, 200), arrow("e1", "s1", "j"), arrow("e2", "s2", "j"), rect("k", 0, 300), arrow("e3", "j", "k")]
    expect(scoreDrawing(board(td)).misranks).toBe(1)
    const fixed = [rect("s1", 0, 0), rect("s2", 150, 0), rect("j", 75, 200), arrow("e1", "s1", "j"), arrow("e2", "s2", "j")]
    expect(scoreDrawing(board(fixed)).misranks).toBe(0)
    /* LR: the same story across. */
    const lr = [rect("s1", 0, 0), rect("j", 200, 0), rect("k", 400, 0), rect("s2", 600, 100), arrow("e1", "s1", "j"), arrow("e2", "j", "k"), arrow("e3", "s2", "k")]
    expect(scoreDrawing(board(lr)).misranks).toBe(1)
  })

  test("a cycle's entry is its root; the loop back is not a second root", () => {
    /* Receive → Valid? → Revise → Receive: no node lacks an incoming edge,
       and the first in stack order roots the cycle. */
    expect(scoreDrawing(board([
      rect("a", 0, 0), rect("b", 0, 100), rect("d", 150, 200),
      arrow("ab", "a", "b"), arrow("bd", "b", "d"), arrow("da", "d", "a"),
    ])).misranks).toBe(0)
    /* The same graph with its first-stacked node declared as an entry that
       a loop re-enters later: still one root. */
    expect(scoreDrawing(board([
      rect("a", 0, 0), rect("b", 0, 100), rect("c", 0, 200),
      arrow("ab", "a", "b"), arrow("bc", "b", "c"), arrow("cb", "c", "b"),
    ])).misranks).toBe(0)
  })

  test("text fill is the label's ink over the box's area", () => {
    const score = scoreDrawing(board([rect("a", 0, 0, 100, 50, "abcd")]))
    expect(score.textFillPct).toBeCloseTo((100 * 4 * 6.5 * 14) / (100 * 50), 1)
  })

  test("extent is the boxes' span; label px is 12 px scaled by each sheet's Fit", () => {
    const wide = scoreDrawing(board([rect("a", 0, 0), rect("b", 1900, 0)]))
    expect(wide.extent).toEqual({ w: 2000, h: 50 })
    expect(wide.labelPx.phone).toBeCloseTo(12 * (DRAWING_SHEETS.phone.width - 80) / 2000, 1)
    expect(wide.labelPx.desk).toBeCloseTo(12 * (DRAWING_SHEETS.desk.width - 80) / 2000, 1)
    expect(scoreDrawing(board([rect("a", 0, 0)])).labelPx).toEqual({ desk: 12, ipadPortrait: 12, phone: 12 })
  })

  test("nodes are boxes and cards; edges are lines whose ends resolve", () => {
    const score = scoreDrawing(board([
      rect("a", 0, 0),
      { id: "card", kind: "file", x: 0, y: 100, w: 200, h: 64, source: { machine: "m", root: "r", path: "p.ts" } },
      { id: "t", kind: "text", x: 300, y: 0, text: "note" },
      arrow("e", "a", "card"), arrow("dangling", "a", "gone"),
    ]))
    expect(score.nodes).toBe(2)
    expect(score.edges).toBe(1)
  })

  test("scoring is pure: the same board scores the same, and the board is untouched", () => {
    const input = board([rect("a", 0, 0), rect("b", 300, 0), arrow("e", "a", "b", { text: "x" })])
    const before = JSON.stringify(input)
    expect(scoreDrawing(input)).toEqual(scoreDrawing(input))
    expect(JSON.stringify(input)).toBe(before)
  })
})

/* ————— 2. the corpus and its targets ————— */

/** Where a fixture came from. The diagonal-share and text-fill targets are
 *  for helper output; a hand-placed board is the author's own geometry. */
type Origin = "helper" | "hand" | "mixed"

/** The audit's 14 boards (2026-09-23, `backlog/board/evidence/2026-09-23-audit/agent-drawings/`):
 *  the real helpers and `applyBoardPatch` at 615df5b3, frozen until BD-24
 *  points the generator at `tend/kit`. The ST-09 RLS registry drawing joins
 *  when its source is available; today it exists only in a recording. */
const CORPUS: Record<string, Origin> = {
  "01-guidance-sigterm-flowchart": "helper",
  "02-guidance-sigterm-patch": "hand",
  "03-flowchart-decision-loop": "helper",
  "04-architecture-lr": "helper",
  "05-architecture-td": "helper",
  "06-comparison-options": "helper",
  "07-comparison-two-columns": "hand",
  "08-file-card-notes": "hand",
  "09-fanout-join-td": "helper",
  "10-one-long-label": "helper",
  "11-beside-user-drawing": "mixed",
  "12-revised-flowchart": "helper",
  "13-worker-lifecycle": "helper",
  "14-two-diagrams": "helper",
}

const FIXTURES = join(import.meta.dir, "drawing-scorecard-fixtures")
const fixture = (name: string): BoardRecord => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as BoardRecord
const scored = new Map(Object.keys(CORPUS).map((name) => [name, scoreDrawing(scorecardLayout(fixture(name)))]))

test("the corpus is exactly the committed fixture boards", () => {
  const files = readdirSync(FIXTURES).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5)).sort()
  expect(files).toEqual(Object.keys(CORPUS).sort())
})

type Target = {
  /** What the target asks, for the test's name. */
  says: string
  meets: (score: DrawingScore) => boolean
  appliesTo: (name: string, score: DrawingScore) => boolean
  /** Fixtures that miss the target today, each with the ticket whose PR
   *  turns its todo into an assertion. */
  todo: Record<string, string>
}

const everyFixture = () => true
const helperOutput = (name: string) => CORPUS[name] === "helper"

const TARGETS: Record<string, Target> = {
  shared: {
    says: "shares no collinear segment", meets: (s) => s.shared === 0, appliesTo: everyFixture,
    todo: { "05-architecture-td": "BD-28", "06-comparison-options": "BD-28", "09-fanout-join-td": "BD-28", "13-worker-lifecycle": "BD-28" },
  },
  through: {
    says: "runs no arrow through a box", meets: (s) => s.through === 0, appliesTo: everyFixture,
    todo: {},
  },
  leaders: {
    says: "keeps every edge label on its arrow", meets: (s) => s.leaders === 0, appliesTo: everyFixture,
    todo: { "03-flowchart-decision-loop": "BD-27", "06-comparison-options": "BD-27", "11-beside-user-drawing": "BD-27", "12-revised-flowchart": "BD-27", "13-worker-lifecycle": "BD-27", "14-two-diagrams": "BD-27" },
  },
  labelOverlaps: {
    says: "prints no label over another", meets: (s) => s.labelOverlaps === 0, appliesTo: everyFixture,
    todo: { "06-comparison-options": "BD-27" },
  },
  misranks: {
    says: "starts every source on the first rank", meets: (s) => s.misranks === 0, appliesTo: everyFixture,
    todo: { "01-guidance-sigterm-flowchart": "BD-24", "04-architecture-lr": "BD-24", "05-architecture-td": "BD-24" },
  },
  diagonal: {
    says: "draws no diagonal segment", meets: (s) => s.diagonalPct === 0, appliesTo: helperOutput,
    todo: { "03-flowchart-decision-loop": "BD-29", "04-architecture-lr": "BD-29", "05-architecture-td": "BD-29", "06-comparison-options": "BD-29", "09-fanout-join-td": "BD-29", "12-revised-flowchart": "BD-29", "13-worker-lifecycle": "BD-29", "14-two-diagrams": "BD-29" },
  },
  phonePx: {
    says: "reads at 9 px or more at Fit on a phone", meets: (s) => s.labelPx.phone >= 9,
    appliesTo: (_name, score) => score.nodes <= 12,
    /* A long flow wraps into rows (BD-33); a compact one shrinks with its
       boxes (BD-25). A hand-placed board keeps its author's geometry, so
       only a larger label size lifts it (BD-35), as it does fixture 09. */
    todo: {
      "02-guidance-sigterm-patch": "BD-35", "03-flowchart-decision-loop": "BD-25", "04-architecture-lr": "BD-33",
      "05-architecture-td": "BD-25", "06-comparison-options": "BD-25", "07-comparison-two-columns": "BD-35",
      "08-file-card-notes": "BD-35", "09-fanout-join-td": "BD-35", "11-beside-user-drawing": "BD-25",
      "12-revised-flowchart": "BD-25", "14-two-diagrams": "BD-33",
    },
  },
  textFill: {
    says: "fills 15 % or more of its boxes with text", meets: (s) => s.textFillPct >= 15, appliesTo: helperOutput,
    todo: Object.fromEntries(Object.entries(CORPUS).filter(([, origin]) => origin === "helper").map(([name]) => [name, "BD-25"])),
  },
}

describe("targets", () => {
  for (const [metric, target] of Object.entries(TARGETS)) {
    describe(metric, () => {
      for (const [name, score] of scored) {
        if (!target.appliesTo(name, score)) continue
        const owner = target.todo[name]
        const holds = () => expect(target.meets(score)).toBe(true)
        if (owner !== undefined) test.todo(`${owner}: ${name} ${target.says}`, holds)
        else test(`${name} ${target.says}`, holds)
      }
    })
  }

  test("every todo names a fixture the target applies to and a BD ticket", () => {
    for (const target of Object.values(TARGETS)) {
      for (const [name, owner] of Object.entries(target.todo)) {
        expect(owner).toMatch(/^BD-\d+$/)
        expect(scored.has(name)).toBe(true)
        expect(target.appliesTo(name, scored.get(name)!)).toBe(true)
      }
    }
  })

  test("each todo is still missed today; a met target must become an assertion", () => {
    const met = Object.entries(TARGETS).flatMap(([metric, target]) =>
      Object.entries(target.todo).filter(([name]) => target.meets(scored.get(name)!)).map(([name, owner]) => `${metric}: ${name} (${owner})`))
    expect(met).toEqual([])
  })
})

/* ————— 3. the baseline ————— */

const BASELINE_FILE = join(import.meta.dir, "drawing-scorecard-baseline.json")
const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Record<string, DrawingScore>

/** Which way is better, per metric. */
const lowerIsBetter = ["crossings", "shared", "through", "diagonalPct", "leaders", "labelOverlaps", "misranks"] as const

describe("baseline", () => {
  test("no fixture scores worse than its baseline on any metric", () => {
    const worse: string[] = []
    for (const [name, score] of scored) {
      const was = baseline[name]
      if (was === undefined) { worse.push(`${name}: no baseline`); continue }
      for (const metric of lowerIsBetter) if (score[metric] > was[metric]) worse.push(`${name} ${metric}: ${was[metric]} → ${score[metric]}`)
      for (const sheet of Object.keys(DRAWING_SHEETS) as (keyof typeof DRAWING_SHEETS)[]) {
        if (score.labelPx[sheet] < was.labelPx[sheet]) worse.push(`${name} labelPx.${sheet}: ${was.labelPx[sheet]} → ${score.labelPx[sheet]}`)
      }
      if (score.textFillPct < was.textFillPct) worse.push(`${name} textFillPct: ${was.textFillPct} → ${score.textFillPct}`)
    }
    expect(worse).toEqual([])
  })

  test("the committed baseline is today's scores (re-record an improvement with `bun run board-scorecard:baseline`)", () => {
    expect(Object.fromEntries(scored)).toEqual(baseline)
  })
})

/* ————— reconciliation with the audit's scorecard.txt ————— */

/** The audit's table (`scorecard.txt`), columns crossings, shared, through,
 *  diagPct, leaders, labelOverlaps, extent, textFill. Its label-px columns
 *  used other sheets and a boxes-only extent, so they are not carried. */
const AUDIT: Record<string, [number, number, number, number, number, number, string, number]> = {
  "01-guidance-sigterm-flowchart": [0, 0, 0, 27, 0, 0, "238x890", 6],
  "02-guidance-sigterm-patch": [0, 0, 0, 67, 0, 0, "420x380", 17],
  "03-flowchart-decision-loop": [1, 0, 0, 26, 1, 0, "420x410", 5],
  "04-architecture-lr": [1, 2, 0, 39, 0, 0, "2378x250", 6],
  "05-architecture-td": [3, 3, 0, 33, 0, 0, "665x890", 7],
  "06-comparison-options": [2, 4, 0, 26, 4, 1, "438x570", 6],
  "07-comparison-two-columns": [0, 0, 0, 0, 0, 0, "480x260", 14],
  "08-file-card-notes": [0, 0, 0, 38, 0, 0, "440x324", 5],
  "09-fanout-join-td": [0, 15, 0, 26, 0, 0, "1200x410", 6],
  "10-one-long-label": [0, 0, 0, 0, 0, 0, "373x570", 3],
  "11-beside-user-drawing": [0, 0, 0, 29, 2, 0, "860x540", 5],
  "12-revised-flowchart": [2, 1, 0, 32, 1, 0, "746x570", 6],
  "13-worker-lifecycle": [0, 6, 0, 30, 3, 0, "420x2010", 6],
  "14-two-diagrams": [0, 0, 0, 25, 1, 0, "1130x250", 5],
}

/** The audit's route: centre to centre through the waypoints, corners
 *  rounded as painted. */
const auditMeasure = {
  ends: (shape: Extract<BoardShape, { kind: "arrow" | "line" }>, byId: ReadonlyMap<string, BoardShape>) => {
    const centre = (anchor: string | BoardPoint) => {
      if (typeof anchor !== "string") return anchor
      const shape = byId.get(anchor)
      const bounds = shape === undefined ? undefined : boardShapeBounds(shape)
      return bounds === undefined ? undefined : { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 }
    }
    const from = centre(shape.from), to = centre(shape.to)
    return from === undefined || to === undefined ? undefined : { from, to }
  },
  roundedCorners: true,
}

describe("reconciliation with the audit", () => {
  test("measured the audit's way, the committed fixtures reproduce scorecard.txt", () => {
    for (const [name, [crossings, shared, through, diagPct, leaders, labelOverlaps, extent, textFill]] of Object.entries(AUDIT)) {
      const score = scoreDrawing(fixture(name), auditMeasure)
      expect({ name, crossings: score.crossings, shared: score.shared, through: score.through, diagPct: score.diagonalPct, leaders: score.leaders, labelOverlaps: score.labelOverlaps, extent: `${Math.round(score.extent.w)}x${Math.round(score.extent.h)}`, textFillWithinRounding: Math.abs(score.textFillPct - textFill) <= 0.5 })
        .toEqual({ name, crossings, shared, through, diagPct, leaders, labelOverlaps, extent, textFillWithinRounding: true })
    }
  })

  test("the layout pass leaves every fixture as the audit froze it, except the revised flowchart", () => {
    /* Fixture 12 was revised in place; routing it afresh, as the next
       `applyBoardPatch` would, moves its arrows. */
    const moved = Object.keys(CORPUS).filter((name) => {
      const frozen = fixture(name)
      return JSON.stringify(scorecardLayout(frozen)) !== JSON.stringify(frozen)
    })
    expect(moved).toEqual(["12-revised-flowchart"])
  })

  test("the baseline differs from the audit only where the scorecard measures what is painted", () => {
    /* The deliberate differences, and nothing else:
       - crossings, shared and diagonal run on the painted route between
         clipped ends, so a trunk hidden inside a box is not a shared segment;
       - an elbow's rounded corner is not a diagonal segment;
       - fixture 12 is scored as the layout pass re-routes it (above). */
    for (const [name, [crossings, shared, through, diagPct, leaders, labelOverlaps, extent, textFill]] of Object.entries(AUDIT)) {
      const score = scored.get(name)!
      expect({ name, through: score.through, labelOverlaps: score.labelOverlaps, extent: `${Math.round(score.extent.w)}x${Math.round(score.extent.h)}`, textFillWithinRounding: Math.abs(score.textFillPct - textFill) <= 0.5 })
        .toEqual({ name, through, labelOverlaps, extent, textFillWithinRounding: true })
      expect(score.shared).toBeLessThanOrEqual(shared)
      expect(score.diagonalPct).toBeLessThanOrEqual(diagPct)
      if (name === "12-revised-flowchart") continue
      expect({ name, crossings: score.crossings, leaders: score.leaders }).toEqual({ name, crossings, leaders })
    }
    const revised = scored.get("12-revised-flowchart")!
    expect({ crossings: revised.crossings, leaders: revised.leaders }).toEqual({ crossings: 1, leaders: 2 })
  })
})
