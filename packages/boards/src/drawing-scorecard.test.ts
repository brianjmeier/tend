import { decodeBoardShape } from "./board-geometry"
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { BoardPoint, BoardRecord, BoardShape } from "./board-geometry"
import type { BoardLineShape } from "./board-fit"
import { boardShapeBounds } from "./board-layout"
import {
  DRAWING_SHEETS,
  scoreDrawing,
  scorecardLayout,
  type DrawingScore,
  type DrawingSheetName,
} from "./drawing-scorecard"

const board = (shapes: BoardShape[]): BoardRecord => ({ revision: 1, shapes })
const rect = (id: string, x: number, y: number, w = 100, h = 50, text?: string): BoardShape =>
  ({ id, kind: "rect", x, y, w, h, ...(text === undefined ? {} : { text }) })
const arrow = (id: string, from: string | BoardPoint, to: string | BoardPoint, extra: Partial<Extract<BoardShape, { kind: "arrow" }>> = {}): BoardShape =>
  decodeBoardShape({ id, kind: "arrow", from, to, ...extra }, "arrow", reason => { throw new Error(reason) })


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

  test("two arrows on one slanted line share it as an axis-aligned pair does", () => {
    const score = scoreDrawing(board([
      arrow("go", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("back", { x: 110, y: 110 }, { x: 20, y: 20 }),
    ]))
    expect(score.shared).toBe(1)
    expect(score.crossings).toBe(0)
    expect(scoreDrawing(board([
      arrow("go", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("back", { x: 108, y: 92 }, { x: 8, y: -8 }),
    ])).shared).toBe(0)
    expect(scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("b", { x: 100, y: 100 }, { x: 200, y: 200 }),
    ])).shared).toBe(0)
  })

  test("an arrowhead that lands where another arrow leaves the same box counts one clash", () => {
    const stack = [rect("a", 0, 0), rect("b", 0, 200), rect("c", 300, 400)]
    const loop = arrow("cb", "c", "b", { route: "auto", points: [{ x: 350, y: 300 }, { x: 50, y: 300 }] })
    expect(scoreDrawing(board([...stack, arrow("ab", "a", "b"), arrow("bc", "b", "c", { route: "auto", points: [{ x: 50, y: 425 }] }), loop])).clashes).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 0, 200), arrow("ab", "a", "b"), arrow("ba", "b", "a")])).clashes).toBe(2)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 200, 0), rect("j", 100, 200),
      arrow("aj", "a", "j", { route: "auto", points: [{ x: 50, y: 150 }, { x: 150, y: 150 }] }),
      arrow("bj", "b", "j", { route: "auto", points: [{ x: 250, y: 150 }, { x: 150, y: 150 }] })])).clashes).toBe(0)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 0, 200),
      arrow("ab", "a", "b", { route: "auto", points: [{ x: 30, y: 100 }] }),
      arrow("ba", "b", "a", { route: "auto", points: [{ x: 70, y: 100 }] })])).clashes).toBe(0)
  })

  test("an edge label that is not plainly its own arrow's counts one stray", () => {
    const lifted = [rect("a", 0, 0), rect("b", 130, 0), arrow("e", "a", "b", { text: "yes" })]
    const above = arrow("above", { x: 50, y: -30 }, { x: 200, y: -30 })
    const below = arrow("below", { x: 50, y: 80 }, { x: 200, y: 80 })
    const score = scoreDrawing(board([...lifted, above, below]))
    expect(score.leaders).toBe(1)
    expect(score.strays).toBe(1)
    const plain = [rect("a", 0, 0), rect("b", 400, 0), arrow("e", "a", "b", { text: "yes" })]
    const wide = [arrow("above", { x: 150, y: -30 }, { x: 350, y: -30 }), arrow("below", { x: 150, y: 80 }, { x: 350, y: 80 })]
    expect(scoreDrawing(board([...plain, ...wide])).strays).toBe(0)
    expect(scoreDrawing(board([...plain, arrow("beside", { x: 50, y: 37 }, { x: 450, y: 37 })])).strays).toBe(1)
  })

  test("an arrow through a box it does not bind counts once; its own ends do not", () => {
    const score = scoreDrawing(board([
      rect("a", 0, 0), rect("mid", 200, 0), rect("b", 400, 0),
      arrow("e", "a", "b"),
    ]))
    expect(score.through).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 400, 0), arrow("e", "a", "b")])).through).toBe(0)
  })

  test("through follows a diamond's facets and an ellipse's rim, not their bounding boxes", () => {
    for (const kind of ["diamond", "ellipse"] as const) {
      const shape: BoardShape = { id: "s", kind, x: 200, y: 0, w: 200, h: 100 }
      expect(scoreDrawing(board([shape, arrow("corner", { x: 190, y: 12 }, { x: 230, y: -8 })])).through).toBe(0)
      expect(scoreDrawing(board([shape, arrow("middle", { x: 150, y: 50 }, { x: 450, y: 50 })])).through).toBe(1)
    }
    expect(scoreDrawing(board([rect("r", 200, 0, 200, 100), arrow("corner", { x: 190, y: 12 }, { x: 230, y: -8 })])).through).toBe(1)
  })

  test("a label pushed off its shaft by a box counts one leader", () => {
    const score = scoreDrawing(board([
      rect("a", 0, 0), rect("b", 130, 0),
      arrow("e", "a", "b", { text: "yes" }),
    ]))
    expect(score.leaders).toBe(1)
    expect(score.labelOverlaps).toBe(0)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 400, 0), arrow("e", "a", "b", { text: "yes" })])).leaders).toBe(0)
  })

  test("two labels printed over each other count one overlap", () => {
    const score = scoreDrawing(board([
      rect("room", -50, -50, 300, 100),
      arrow("go", { x: 0, y: 0 }, { x: 200, y: 0 }, { text: "go" }),
      arrow("back", { x: 200, y: 0 }, { x: 0, y: 0 }, { text: "back" }),
    ]))
    expect(score.labelOverlaps).toBe(1)
    expect(score.leaders).toBe(0)
  })

  test("the diagonal share counts slanted segments, not the rounded corners of an elbow", () => {
    expect(scoreDrawing(board([arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 })])).diagonalPct).toBe(100)
    const elbow = scoreDrawing(board([
      rect("a", 0, 0), rect("b", 300, 200),
      arrow("e", "a", "b", { route: "auto", points: [{ x: 116, y: 25 }, { x: 250, y: 25 }, { x: 250, y: 225 }, { x: 284, y: 225 }] }),
    ]))
    expect(elbow.diagonalPct).toBe(0)
    const wrap = scoreDrawing(board([
      rect("last", 400, 0), rect("first", 0, 200),
      arrow("wrap", "last", "first", { route: "hand", points: [{ x: 450, y: 125 }, { x: 50, y: 125 }] }),
    ]))
    expect(wrap.diagonalPct).toBe(0)
    expect(wrap.through).toBe(0)
    const mixed = scoreDrawing(board([
      arrow("a", { x: 0, y: 0 }, { x: 100, y: 100 }),
      arrow("b", { x: 0, y: 200 }, { x: 100, y: 200 }),
    ]))
    expect(mixed.diagonalPct).toBe(50)
  })

  test("a second root on a later rank counts one misrank, in either direction", () => {
    const td = [rect("s1", 0, 0), rect("j", 0, 100), rect("s2", 0, 200), arrow("e1", "s1", "j"), arrow("e2", "s2", "j"), rect("k", 0, 300), arrow("e3", "j", "k")]
    expect(scoreDrawing(board(td)).misranks).toBe(1)
    const fixed = [rect("s1", 0, 0), rect("s2", 150, 0), rect("j", 75, 200), arrow("e1", "s1", "j"), arrow("e2", "s2", "j")]
    expect(scoreDrawing(board(fixed)).misranks).toBe(0)
    const lr = [rect("s1", 0, 0), rect("j", 200, 0), rect("k", 400, 0), rect("s2", 600, 100), arrow("e1", "s1", "j"), arrow("e2", "j", "k"), arrow("e3", "s2", "k")]
    expect(scoreDrawing(board(lr)).misranks).toBe(1)
  })

  test("a fan wider than it is deep still reads down, so its root is on the first rank", () => {
    const children = [0, 1, 2, 3, 4].map((n) => rect(`c${n}`, n * 150, 100))
    const fan = [
      rect("root", 300, 0), ...children, rect("join", 300, 200),
      ...children.map((child) => arrow(`r${child.id}`, "root", child.id)),
      ...children.map((child) => arrow(`${child.id}j`, child.id, "join")),
    ]
    expect(scoreDrawing(board(fan)).misranks).toBe(0)
    expect(scoreDrawing(board([...fan, rect("late", 300, 300), arrow("lj", "late", "c2")])).misranks).toBe(1)
  })

  test("a forward edge that runs against the reading direction counts one climb; a loop back does not", () => {
    const climbing = [rect("a", 0, 0), rect("b", 0, 100), rect("d", 150, 200), arrow("ab", "a", "b"), arrow("ad", "a", "d"), arrow("db", "d", "b")]
    expect(scoreDrawing(board(climbing)).climbs).toBe(1)
    expect(scoreDrawing(board(climbing)).misranks).toBe(0)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 0, 200), rect("d", 150, 100), arrow("ab", "a", "b"), arrow("ad", "a", "d"), arrow("db", "d", "b")])).climbs).toBe(0)
    expect(scoreDrawing(board([
      rect("r", 0, 0), rect("v", 0, 100), rect("x", 150, 200),
      arrow("rv", "r", "v"), arrow("vx", "v", "x"), arrow("xr", "x", "r"),
    ])).climbs).toBe(0)
  })

  test("a cycle's entry is its root; the loop back is not a second root", () => {
    expect(scoreDrawing(board([
      rect("a", 0, 0), rect("b", 0, 100), rect("d", 150, 200),
      arrow("ab", "a", "b"), arrow("bd", "b", "d"), arrow("da", "d", "a"),
    ])).misranks).toBe(0)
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

  test("a box, card or note drawn over an earlier shape covers it; one written inside an earlier box does not", () => {
    const scribble: BoardShape = { id: "ink", kind: "path", points: [{ x: 210, y: 60 }, { x: 260, y: 20 }, { x: 320, y: 70 }] }
    expect(scoreDrawing(board([scribble, rect("idea", 240, 0, 160, 90)])).covers).toBe(1)
    expect(scoreDrawing(board([scribble, rect("idea", 200, 0, 160, 90)])).covers).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0), rect("b", 50, 25)])).covers).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0), { id: "t", kind: "text", x: 80, y: 25, text: "a long note here" }])).covers).toBe(1)
    expect(scoreDrawing(board([rect("a", 0, 0),
      { id: "card", kind: "file", x: 50, y: 25, w: 200, h: 64, source: { machine: "m", root: "r", path: "p.ts" } }])).covers).toBe(1)
    expect(scoreDrawing(board([
      rect("frame", 0, 0, 400, 200), { id: "caption", kind: "text", x: 10, y: 20, text: "group" }, rect("in", 50, 50),
      { id: "circle", kind: "path", points: [{ x: 440, y: -10 }, { x: 620, y: -10 }, { x: 620, y: 70 }, { x: 440, y: 70 }] },
      rect("b", 460, 0), arrow("e", "in", "b"),
    ])).covers).toBe(0)
  })

  test("scoring is pure: the same board scores the same, and the board is untouched", () => {
    const input = board([rect("a", 0, 0), rect("b", 300, 0), arrow("e", "a", "b", { text: "x" })])
    const before = JSON.stringify(input)
    expect(scoreDrawing(input)).toEqual(scoreDrawing(input))
    expect(JSON.stringify(input)).toBe(before)
  })
})


type Origin = { by: "helper" } | { by: "hand" } | { by: "mixed"; user: readonly string[] }
const HELPER: Origin = { by: "helper" }
const HAND: Origin = { by: "hand" }
const OUTSIDE_AUDIT = ["15-class-inheritance"]

const CORPUS: Record<string, Origin> = {
  "01-guidance-sigterm-flowchart": HELPER,
  "02-guidance-sigterm-patch": HAND,
  "03-flowchart-decision-loop": HELPER,
  "04-architecture-lr": HELPER,
  "05-architecture-td": HELPER,
  "06-comparison-options": HELPER,
  "07-comparison-two-columns": HAND,
  "08-file-card-notes": HAND,
  "09-fanout-join-td": HELPER,
  "10-one-long-label": HELPER,
  "11-beside-user-drawing": { by: "mixed", user: ["u1", "u2", "ua", "scribble"] },
  "12-revised-flowchart": HELPER,
  "13-worker-lifecycle": HELPER,
  "14-two-diagrams": HELPER,
  "15-class-inheritance": HELPER,
}

const REROUTED = ["03-flowchart-decision-loop", "04-architecture-lr", "05-architecture-td", "09-fanout-join-td", "12-revised-flowchart", "13-worker-lifecycle"]
const REGENERATED: Record<string, string> = Object.fromEntries(
  Object.entries(CORPUS).filter(([name, origin]) => origin.by !== "hand" && !OUTSIDE_AUDIT.includes(name)).map(([name]) => [name, REROUTED.includes(name) ? "BD-28" : "BD-26"]))

const FIXTURES = join(import.meta.dir, "drawing-scorecard-fixtures")
const fixture = (name: string): BoardRecord => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as BoardRecord
const scored = new Map(Object.keys(CORPUS).map((name) => [name, scoreDrawing(fixture(name))]))

const helperScored = new Map(Object.entries(CORPUS).flatMap(([name, origin]) => {
  if (origin.by === "hand") return []
  if (origin.by === "helper") return [[name, scored.get(name)!] as const]
  const user = new Set(origin.user)
  const stored = fixture(name)
  return [[name, scoreDrawing({ ...stored, shapes: stored.shapes.filter((shape) => !user.has(shape.id)) })] as const]
}))

test("the corpus is exactly the committed fixture boards", () => {
  const files = readdirSync(FIXTURES).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5)).sort()
  expect(files).toEqual(Object.keys(CORPUS).sort())
})

test("a mixed fixture's user shapes are on its board, and its helper part keeps every helper box and arrow", () => {
  for (const [name, origin] of Object.entries(CORPUS)) {
    if (origin.by !== "mixed") continue
    const shapes = fixture(name).shapes
    expect(origin.user.filter((id) => !shapes.some((shape) => shape.id === id))).toEqual([])
    const whole = scored.get(name)!, part = helperScored.get(name)!
    const user = shapes.filter((shape) => origin.user.includes(shape.id))
    expect(part.nodes).toBe(whole.nodes - user.filter((shape) => shape.kind !== "arrow" && shape.kind !== "line" && shape.kind !== "path" && shape.kind !== "text").length)
    expect(part.edges).toBe(whole.edges - user.filter((shape) => shape.kind === "arrow" || shape.kind === "line").length)
  }
})

type Target = {
  says: string
  meets: (score: DrawingScore) => boolean
  reads: (name: string) => DrawingScore | undefined
  todo: Record<string, string>
}

const wholeBoard = (name: string) => scored.get(name)
const helperPart = (name: string) => helperScored.get(name)
const helperIn = (names: readonly string[], ticket: string) => Object.fromEntries(names.map((name) => [name, ticket]))

const TARGETS: Record<string, Target> = {
  shared: {
    says: "shares no collinear segment", meets: (s) => s.shared === 0, reads: wholeBoard,
    todo: {},
  },
  through: {
    says: "runs no arrow through a box", meets: (s) => s.through === 0, reads: wholeBoard,
    todo: {},
  },
  leaders: {
    says: "keeps every edge label on its arrow", meets: (s) => s.leaders === 0, reads: wholeBoard,
    todo: helperIn(["15-class-inheritance"], "BD-27"),
  },
  strays: {
    says: "keeps every edge label plainly its own arrow's", meets: (s) => s.strays === 0, reads: wholeBoard,
    todo: {},
  },
  labelOverlaps: {
    says: "prints no label over another", meets: (s) => s.labelOverlaps === 0, reads: wholeBoard,
    todo: {},
  },
  misranks: {
    says: "starts every source on the first rank", meets: (s) => s.misranks === 0, reads: wholeBoard,
    todo: {},
  },
  climbs: {
    says: "draws no forward arrow against the flow", meets: (s) => s.climbs === 0, reads: wholeBoard,
    todo: helperIn(["12-revised-flowchart"], "BD-38"),
  },
  clashes: {
    says: "lands no arrowhead where another arrow leaves", meets: (s) => s.clashes === 0, reads: wholeBoard,
    todo: {},
  },
  diagonal: {
    says: "draws no diagonal segment in its helper output", meets: (s) => s.diagonalPct === 0, reads: helperPart,
    todo: {
      ...helperIn(["01-guidance-sigterm-flowchart", "03-flowchart-decision-loop", "04-architecture-lr", "05-architecture-td", "06-comparison-options", "09-fanout-join-td", "11-beside-user-drawing", "12-revised-flowchart", "13-worker-lifecycle", "14-two-diagrams"], "BD-29"),
      ...helperIn(["15-class-inheritance"], "BD-29"),
    },
  },
  phonePx: {
    says: "reads at 9 px or more at Fit on a phone", meets: (s) => s.labelPx.phone >= 9,
    reads: (name) => { const score = scored.get(name)!; return CORPUS[name]!.by !== "hand" && score.nodes <= 12 ? score : undefined },
    todo: helperIn(["04-architecture-lr", "05-architecture-td", "09-fanout-join-td", "11-beside-user-drawing", "14-two-diagrams"], "BD-33"),
  },
  textFill: {
    says: "fills 15 % or more of its helper-drawn boxes with text", meets: (s) => s.textFillPct >= 15, reads: helperPart,
    todo: {},
  },
  covers: {
    says: "draws nothing over an earlier shape", meets: (s) => s.covers === 0, reads: wholeBoard,
    todo: {},
  },
}

describe("targets", () => {
  for (const [metric, target] of Object.entries(TARGETS)) {
    describe(metric, () => {
      for (const name of Object.keys(CORPUS)) {
        const score = target.reads(name)
        if (score === undefined) continue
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
        expect(target.reads(name)).toBeDefined()
      }
    }
  })

  test("each todo is still missed today; a met target must become an assertion", () => {
    const met = Object.entries(TARGETS).flatMap(([metric, target]) =>
      Object.entries(target.todo).filter(([name]) => target.meets(target.reads(name)!)).map(([name, owner]) => `${metric}: ${name} (${owner})`))
    expect(met).toEqual([])
  })
})


const BASELINE_FILE = join(import.meta.dir, "drawing-scorecard-baseline.json")
const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Record<string, DrawingScore>

const lowerIsBetter = ["crossings", "shared", "through", "diagonalPct", "leaders", "strays", "labelOverlaps", "misranks", "climbs", "clashes", "covers"] as const

const movedFrom = (before: Record<string, Partial<DrawingScore>>) => {
  const worse: string[] = [], better: string[] = []
  for (const [name, was] of Object.entries(before)) {
    const score = baseline[name]!
    const cell = (metric: string, from: number, to: number) => `${name} ${metric}: ${from} → ${to}`
    for (const metric of lowerIsBetter) {
      const from = was[metric]
      if (from === undefined) continue
      if (score[metric] > from) worse.push(cell(metric, from, score[metric]))
      if (score[metric] < from) better.push(cell(metric, from, score[metric]))
    }
    for (const sheet of Object.keys(DRAWING_SHEETS) as DrawingSheetName[]) {
      const from = was.labelPx?.[sheet]
      if (from === undefined) continue
      if (score.labelPx[sheet] < from) worse.push(cell(`labelPx.${sheet}`, from, score.labelPx[sheet]))
      if (score.labelPx[sheet] > from) better.push(cell(`labelPx.${sheet}`, from, score.labelPx[sheet]))
    }
    if (was.textFillPct !== undefined && score.textFillPct < was.textFillPct) worse.push(cell("textFillPct", was.textFillPct, score.textFillPct))
    if (was.textFillPct !== undefined && score.textFillPct > was.textFillPct) better.push(cell("textFillPct", was.textFillPct, score.textFillPct))
  }
  return { worse, better }
}

describe("baseline", () => {
  test("no fixture scores worse than its baseline on any metric", () => {
    const worse: string[] = []
    for (const [name, score] of scored) {
      const was = baseline[name]
      if (was === undefined) { worse.push(`${name}: no baseline`); continue }
      for (const metric of lowerIsBetter) if (score[metric] > was[metric]) worse.push(`${name} ${metric}: ${was[metric]} → ${score[metric]}`)
      for (const sheet of Object.keys(DRAWING_SHEETS) as DrawingSheetName[]) {
        if (score.labelPx[sheet] < was.labelPx[sheet]) worse.push(`${name} labelPx.${sheet}: ${was.labelPx[sheet]} → ${score.labelPx[sheet]}`)
      }
      if (score.textFillPct < was.textFillPct) worse.push(`${name} textFillPct: ${was.textFillPct} → ${score.textFillPct}`)
    }
    expect(worse).toEqual([])
  })

  test("the committed baseline is today's scores (re-record an improvement with `bun run board-scorecard:baseline`)", () => {
    expect(Object.fromEntries(scored)).toEqual(baseline)
  })

  const BEFORE_LAYOUT = JSON.parse(readFileSync(join(import.meta.dir, "drawing-scorecard-immediate-pre-313.json"), "utf8")) as Record<string, DrawingScore>
  const WORSE_THAN_BEFORE_LAYOUT: Record<string, string> = {
    "01-guidance-sigterm-flowchart diagonalPct: 0 → 40": "BD-29",
    "03-flowchart-decision-loop diagonalPct: 14 → 33": "BD-29",
    "04-architecture-lr diagonalPct: 29 → 50": "BD-29",
    "05-architecture-td diagonalPct: 9 → 56": "BD-29",
    "06-comparison-options diagonalPct: 10 → 100": "BD-29",
    "09-fanout-join-td diagonalPct: 7 → 18": "BD-29",
    "12-revised-flowchart diagonalPct: 6 → 20": "BD-29",
    "12-revised-flowchart climbs: 0 → 1": "BD-38",
    "14-two-diagrams diagonalPct: 25 → 50": "BD-29",
  }

  test("the immediate pre-#313 generated score baseline covers every fixture it predates", () => {
    expect(Object.keys(BEFORE_LAYOUT).sort()).toEqual(Object.keys(CORPUS).filter((name) => !OUTSIDE_AUDIT.includes(name)).sort())
  })

  test("measured from the helpers immediately before #313, only the recorded cells are worse, each a todo of its ticket", () => {
    expect(movedFrom(BEFORE_LAYOUT).worse).toEqual(Object.keys(WORSE_THAN_BEFORE_LAYOUT))
    for (const [cell, ticket] of Object.entries(WORSE_THAN_BEFORE_LAYOUT)) {
      const name = cell.split(" ")[0]!
      const metric = cell.split(" ")[1]!.slice(0, -1)
      const target = metric === "diagonalPct" ? TARGETS.diagonal : TARGETS[metric]
      expect({ cell, todo: target?.todo[name] }).toEqual({ cell, todo: ticket })
    }
  })

  const BEFORE_PORTS = JSON.parse(readFileSync(join(import.meta.dir, "drawing-scorecard-before-ports.json"), "utf8")) as Record<string, DrawingScore>
  const WORSE_THAN_BEFORE_PORTS: Record<string, string> = {
    "03-flowchart-decision-loop diagonalPct: 29 → 33": "BD-29",
    "12-revised-flowchart diagonalPct: 19 → 20": "BD-29",
    "13-worker-lifecycle diagonalPct: 8 → 9": "BD-29",
  }
  const WORSE_SINCE_DIAMOND_WORDS_FIT: Record<string, string> = {
    "01-guidance-sigterm-flowchart textFillPct: 23.2 → 22.5": "a decision diamond grows until its words sit inside it (1565b4a3f)",
    "06-comparison-options textFillPct: 18.4 → 17.6": "a decision diamond grows until its words sit inside it (1565b4a3f)",
    "11-beside-user-drawing textFillPct: 12.1 → 11.9": "a decision diamond grows until its words sit inside it (1565b4a3f)",
    "13-worker-lifecycle labelPx.desk: 8.9 → 8.8": "a decision diamond grows until its words sit inside it (1565b4a3f)",
    "13-worker-lifecycle labelPx.phone: 7.4 → 7.3": "a decision diamond grows until its words sit inside it (1565b4a3f)",
    "13-worker-lifecycle textFillPct: 19.6 → 19.1": "a decision diamond grows until its words sit inside it (1565b4a3f)",
  }

  test("measured from the baseline before BD-27 and BD-28, labels, shared runs and clashes improve, and only the recorded diagonal shares and the room diamonds gave their words are worse", () => {
    const { worse, better } = movedFrom(BEFORE_PORTS)
    expect(better).toEqual([
      "04-architecture-lr clashes: 1 → 0",
      "05-architecture-td shared: 1 → 0",
      "05-architecture-td clashes: 2 → 0",
      "06-comparison-options leaders: 2 → 0",
      "06-comparison-options strays: 2 → 0",
      "09-fanout-join-td clashes: 2 → 0",
      "12-revised-flowchart leaders: 1 → 0",
      "12-revised-flowchart strays: 1 → 0",
      "13-worker-lifecycle shared: 1 → 0",
      "13-worker-lifecycle leaders: 2 → 0",
      "13-worker-lifecycle strays: 2 → 0",
    ])
    expect([...worse].sort()).toEqual([...Object.keys(WORSE_THAN_BEFORE_PORTS), ...Object.keys(WORSE_SINCE_DIAMOND_WORDS_FIT)].sort())
    for (const [cell, ticket] of Object.entries(WORSE_THAN_BEFORE_PORTS)) {
      const name = cell.split(" ")[0]!
      expect({ cell, todo: TARGETS.diagonal!.todo[name] }).toEqual({ cell, todo: ticket })
    }
  })
})


type AuditRow = { nodes: number; edges: number; crossings: number; shared: number; through: number; diagPct: number; leaders: number; labelOverlaps: number; extent: string; pxDesk: number; pxIpadP: number; pxPhone: number; textFill: number }
const row = (...[nodes, edges, crossings, shared, through, diagPct, leaders, labelOverlaps, extent, pxDesk, pxIpadP, pxPhone, textFill]:
  [number, number, number, number, number, number, number, number, string, number, number, number, number]): AuditRow =>
  ({ nodes, edges, crossings, shared, through, diagPct, leaders, labelOverlaps, extent, pxDesk, pxIpadP, pxPhone, textFill })
const AUDIT: Record<string, AuditRow> = {
  "01-guidance-sigterm-flowchart": row(6, 5, 0, 0, 0, 27, 0, 0, "238x890", 11.1, 9.7, 8.4, 6),
  "02-guidance-sigterm-patch": row(4, 3, 0, 0, 0, 67, 0, 0, "420x380", 12, 12, 8.9, 17),
  "03-flowchart-decision-loop": row(4, 4, 1, 0, 0, 26, 1, 0, "420x410", 12, 12, 8.9, 5),
  "04-architecture-lr": row(12, 13, 1, 2, 0, 39, 0, 0, "2378x250", 3.2, 4.8, 1.6, 6),
  "05-architecture-td": row(10, 12, 3, 3, 0, 33, 0, 0, "665x890", 11.1, 9.7, 5.6, 7),
  "06-comparison-options": row(5, 4, 2, 4, 0, 26, 4, 1, "438x570", 12, 12, 8.5, 6),
  "07-comparison-two-columns": row(8, 1, 0, 0, 0, 0, 0, 0, "480x260", 12, 12, 7.8, 14),
  "08-file-card-notes": row(4, 3, 0, 0, 0, 38, 0, 0, "440x324", 12, 12, 8.5, 5),
  "09-fanout-join-td": row(7, 10, 0, 15, 0, 26, 0, 0, "1200x410", 6.4, 9.4, 3.1, 6),
  "10-one-long-label": row(4, 3, 0, 0, 0, 0, 0, 0, "373x570", 12, 12, 10, 3),
  "11-beside-user-drawing": row(9, 7, 0, 0, 0, 29, 2, 0, "860x540", 8.9, 12, 4.3, 5),
  "12-revised-flowchart": row(6, 7, 2, 1, 0, 32, 1, 0, "746x570", 10.3, 12, 5, 6),
  "13-worker-lifecycle": row(14, 16, 0, 6, 0, 30, 3, 0, "420x2010", 4.9, 4.3, 3.7, 6),
  "14-two-diagrams": row(6, 4, 0, 0, 0, 25, 1, 0, "1130x250", 6.8, 10, 3.3, 5),
}

const auditMeasure = {
  ends: (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>) => {
    const centre = (anchor: string | BoardPoint) => {
      if (typeof anchor !== "string") return anchor
      const shape = byId.get(anchor)
      const bounds = shape === undefined ? undefined : boardShapeBounds(shape)
      return bounds === undefined ? undefined : { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 }
    }
    const from = centre(shape.from), to = centre(shape.to)
    return from === undefined || to === undefined ? undefined : { from, to }
  },
  paintedCorners: true,
}

const auditPx = (extent: DrawingScore["extent"], sheet: { width: number; height: number }) =>
  Number((12 * Math.min(1, (sheet.width - 80) / extent.w, (sheet.height - 80) / extent.h)).toFixed(1))

const asAuditRow = (score: DrawingScore, px: { pxDesk: number; pxIpadP: number; pxPhone: number }, audit: AuditRow): AuditRow => ({
  nodes: score.nodes, edges: score.edges, crossings: score.crossings, shared: score.shared, through: score.through,
  diagPct: score.diagonalPct, leaders: score.leaders, labelOverlaps: score.labelOverlaps,
  extent: `${Math.round(score.extent.w)}x${Math.round(score.extent.h)}`, ...px,
  textFill: Math.abs(score.textFillPct - audit.textFill) <= 0.5 ? audit.textFill : score.textFillPct,
})

const DEPARTURES: Record<string, Partial<Record<keyof AuditRow, [number | string, number | string]>>> = {
  "08-file-card-notes": { diagPct: [38, 20], pxPhone: [8.5, 6] },
}

const isFrozen = (name: string) => REGENERATED[name] === undefined

describe("reconciliation with the audit", () => {
  const auditRowOf = (name: string, audit: AuditRow) => {
    const score = scoreDrawing(fixture(name), auditMeasure)
    const px = { pxDesk: auditPx(score.extent, { width: 720, height: 900 }), pxIpadP: auditPx(score.extent, { width: 1024, height: 800 }), pxPhone: auditPx(score.extent, { width: 390, height: 700 }) }
    return asAuditRow(score, px, audit)
  }

  test("measured the audit's way, the frozen fixtures reproduce every column of scorecard.txt", () => {
    for (const [name, audit] of Object.entries(AUDIT)) {
      if (!isFrozen(name)) continue
      expect({ name, ...auditRowOf(name, audit) }).toEqual({ name, ...audit })
    }
  })

  test("a regenerated fixture no longer reproduces its audit row, so it is listed as drawn again", () => {
    for (const [name, ticket] of Object.entries(REGENERATED)) {
      expect(ticket).toMatch(/^BD-\d+$/)
      expect({ name, same: JSON.stringify(auditRowOf(name, AUDIT[name]!)) === JSON.stringify(AUDIT[name]) }).toEqual({ name, same: false })
    }
  })

  test("the next patch's layout pass leaves every fixture as stored", () => {
    const moved = Object.keys(CORPUS).filter((name) => {
      const stored = fixture(name)
      return JSON.stringify(scorecardLayout(stored)) !== JSON.stringify(stored)
    })
    expect(moved).toEqual([])
  })

  test("BD-25: every helper fixture covers less area than the audit drew it, and grows wider only where a rank gained a box", () => {
    const wider: string[] = []
    for (const [name, origin] of Object.entries(CORPUS)) {
      if (origin.by === "hand") continue
      if (OUTSIDE_AUDIT.includes(name)) continue
      const [w, h] = AUDIT[name]!.extent.split("x").map(Number) as [number, number]
      const now = scored.get(name)!.extent
      expect({ name, smaller: now.w * now.h < w * h }).toEqual({ name, smaller: true })
      if (Math.round(now.w) > w) wider.push(name)
      expect({ name, lower: Math.round(now.h) <= h }).toEqual({ name, lower: true })
    }
    expect(wider).toEqual(["01-guidance-sigterm-flowchart", "11-beside-user-drawing"])
  })

  test("the committed baseline departs from scorecard.txt in exactly the recorded cells", () => {
    const departures: typeof DEPARTURES = {}
    for (const [name, audit] of Object.entries(AUDIT)) {
      if (!isFrozen(name)) continue
      const score = baseline[name]!
      const now = asAuditRow(score, { pxDesk: score.labelPx.desk, pxIpadP: score.labelPx.ipadPortrait, pxPhone: score.labelPx.phone }, audit)
      const cells = (Object.keys(audit) as (keyof AuditRow)[]).filter((column) => now[column] !== audit[column])
      if (cells.length > 0) departures[name] = Object.fromEntries(cells.map((column) => [column, [audit[column], now[column]]]))
    }
    expect(departures).toEqual(DEPARTURES)
  })
})
