import { describe, expect, test } from "bun:test"

import { BOARD_FILE_NAME } from "../../../protocol/src/conversation-pages"
import type { BoardRecord } from "../../../boards/src/board-geometry"
import { TEND_BOARD_DELTA_HEADER } from "../../../tend/src/agent-guidance"
import {
  BOARD_DELTA_HEADER,
  boardDeltaDelivery,
  describeBoards,
  shapeLine,
  speakWithBoards,
  splitBoardDelta,
  withBoardDelta,
} from "./board-delta"


const plan = (revision: number, shapes: BoardRecord["shapes"], selection?: string[]): BoardRecord => ({
  name: "pipeline",
  revision,
  shapes,
  ...(selection === undefined ? {} : { selection }),
})

const rect = (id: string, x: number, text?: string) => ({
  id,
  kind: "rect" as const,
  x,
  y: 0,
  w: 140,
  h: 60,
  ...(text === undefined ? {} : { text }),
})

describe("describeBoards and Tend's questions page", () => {
  const page = (html: string) => ({ id: "tend-asks", kind: "html" as const, x: 0, y: 0, w: 480, h: 400, html })

  test("a redraw of the questions page alone says nothing, while a change to any other shape beside it is still told without it", () => {
    const first = describeBoards({ b: plan(1, [rect("a", 0), page("<p>one</p>")]) }, new Map(), "s")
    const redrawn = describeBoards({ b: plan(2, [rect("a", 0), page("<p>two</p>")]) }, first.next, "s")
    expect(redrawn.text).toBe("")
    expect(redrawn.rows).toEqual([{ board: "b", label: "pipeline", revision: 2, changes: 0, unchanged: true }])
    const moved = describeBoards({ b: plan(3, [rect("a", 10), page("<p>three</p>")]) }, redrawn.next, "s")
    expect(moved.text).toContain("a rect")
    expect(moved.text).not.toContain("tend-asks")
  })
})

describe("describeBoards", () => {
  test("a board link names its target by id, and by name only when the reader holds that board", () => {
    const index = plan(1, [
      { ...rect("a", 0), link: { to: { session: "sess-1", board: "notes", shape: "n1" } } },
      { ...rect("b", 200), link: { to: { session: "sess-w", board: "explainer" } } },
      { ...rect("c", 400), link: { to: { station: "prs", board: "queue" } } },
    ])
    const delta = describeBoards({ index, notes: { name: "Notes", revision: 1, shapes: [] } }, new Map(), "sess-1")
    expect(delta.text).toContain('a rect 0,0 140×60 link board notes "Notes" shape n1 on session sess-1')
    expect(delta.text).toContain("b rect 200,0 140×60 link board explainer on session sess-w")
    expect(delta.text).toContain("c rect 400,0 140×60 link board queue on station prs")
    expect(describeBoards({ index }, new Map(), "sess-w").text).toContain("a rect 0,0 140×60 link board notes shape n1 on session sess-1")
    expect(shapeLine({ ...rect("b", 200), link: { to: { session: "sess-w", board: "explainer" } } })).toBe(
      "b rect 200,0 140×60 link board explainer on session sess-w",
    )
  })

  test("a curved arrow names its intermediate route in the board delta", () => {
    expect(
      shapeLine({
        id: "curve",
        kind: "arrow",
        from: { x: 0, y: 0 },
        to: { x: 240, y: 0 },
        points: [{ x: 80, y: -40 }, { x: 160, y: 60 }],
      }),
    ).toBe("curve arrow 0,0 → 240,0 via 2 points")
  })

  test("a shape's group is named last on its line, and a grouping or an ungrouping is a change the delta prints (BD-22)", () => {
    expect(shapeLine({ ...rect("a", 0, "parse"), group: "g1" })).toBe('a rect 0,0 140×60 "parse" group g1')
    expect(shapeLine({ ...rect("a", 0), link: { session: "sess-w" }, group: "g1" })).toBe("a rect 0,0 140×60 link sess-w group g1")
    expect(shapeLine({ id: "ab", kind: "arrow", from: "a", to: "b", group: "g1" })).toBe("ab arrow a → b group g1")
    expect(shapeLine({ id: "p", kind: "path", points: [], group: "g1" })).toBe("p path 0 points group g1")
    const before = describeBoards({ plan: plan(1, [rect("a", 0), rect("b", 200)]) }, new Map(), "sess-1")
    const grouped = describeBoards({ plan: plan(2, [{ ...rect("a", 0), group: "g1" }, { ...rect("b", 200), group: "g1" }]) }, before.next, "sess-1")
    expect(grouped.text).toBe('[tend board]\nboard plan "pipeline" @2\na rect 0,0 140×60 group g1\nb rect 200,0 140×60 group g1')
    const ungrouped = describeBoards({ plan: plan(3, [rect("a", 0), rect("b", 200)]) }, grouped.next, "sess-1")
    expect(ungrouped.text).toBe('[tend board]\nboard plan "pipeline" @3\na rect 0,0 140×60\nb rect 200,0 140×60')
  })

  test("an arrow's or a line's ends and dash are named in its line, and only when it wears them (BD-58)", () => {
    expect(shapeLine({ id: "ab", kind: "arrow", from: "a", to: "b", fromHead: "diamond" })).toBe("ab arrow a → b ends diamond→arrow")
    expect(shapeLine({ id: "ab", kind: "arrow", from: "a", to: "b", toHead: "triangle", dash: true, text: "is a" })).toBe('ab arrow a → b ends none→triangle dashed "is a"')
    expect(shapeLine({ id: "l", kind: "line", from: "a", to: "b", dash: true })).toBe("l line a → b dashed")
    expect(shapeLine({ id: "l", kind: "line", from: "a", to: "b", toHead: "filled-diamond" })).toBe("l line a → b ends none→filled-diamond")
    expect(shapeLine({ id: "l", kind: "line", from: "a", to: "b" })).toBe("l line a → b")
    const before = describeBoards({ plan: plan(1, [{ id: "ab", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 9, y: 0 } }]) }, new Map(), "sess-1")
    const after = describeBoards({ plan: plan(2, [{ id: "ab", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 9, y: 0 }, toHead: "diamond" }]) }, before.next, "sess-1")
    expect(after.text).toContain("ab arrow 0,0 → 9,0 ends none→diamond")
  })

  test("a file card's line names the file and nothing else — it pins no lines and no revision (DK-04)", () => {
    expect(
      shapeLine({
        id: "fc",
        kind: "file",
        x: 40,
        y: 60,
        w: 220,
        h: 44,
        source: { machine: "devbox", root: "tend", path: "apps/dashboard/focus.ts" },
      }),
    ).toBe('fc file 40,60 220×44 "apps/dashboard/focus.ts"')
  })

  test("a Mermaid diagram's line names its type and title, never its source (BD-53)", () => {
    const diagram = { id: "flow", kind: "mermaid" as const, x: 0, y: 40, w: 640, h: 400 }
    expect(shapeLine({ ...diagram, source: "sequenceDiagram\n  title Patch flow\n  Agent->>Daemon: board.patch\n" })).toBe(
      'flow mermaid 0,40 640×400 "Mermaid sequenceDiagram — Patch flow"',
    )
    expect(shapeLine({ ...diagram, source: "notADiagram\n  Agent->>Daemon: x\n", link: { session: "s-1" } })).toBe(
      'flow mermaid 0,40 640×400 "Mermaid diagram" link s-1',
    )
  })

  test("the header is the daemon's; nothing seen lists the whole board, one line per shape", () => {
    expect(BOARD_DELTA_HEADER).toBe(TEND_BOARD_DELTA_HEADER)
    const delta = describeBoards(
      {
        pipeline: plan(
          1,
          [
            rect("a", 0, "intake"),
            { id: "ab", kind: "arrow", from: "a", to: { x: 300, y: 30 }, text: "then" },
            { id: "m", kind: "text", x: 0, y: 100, text: "model: luna" },
            { id: "p", kind: "path", points: [{ x: 0, y: 150 }, { x: 40, y: 130 }] },
            { id: "w", kind: "ellipse", x: 300, y: 0, w: 100, h: 50, link: { session: "sess-w" } },
          ],
          ["a"],
        ),
        scratch: { revision: 0, shapes: [] },
      },
      new Map(), "sess-1",
    )
    expect(delta.text).toBe(
      [
        "[tend board]",
        'board pipeline @1',
        'a rect 0,0 140×60 "intake"',
        'ab arrow a → 300,30 "then"',
        'm text 0,100 "model: luna"',
        "p path 2 points (bbox 0,130 40×20)",
        "w ellipse 300,0 100×50 link sess-w",
        "selection: a",
        "board scratch @0",
      ].join("\n"),
    )
    expect(delta.rows).toEqual([
      { board: "pipeline", label: "pipeline", revision: 1, changes: 5, unchanged: false },
      { board: "scratch", label: "scratch", revision: 0, changes: 0, unchanged: false },
    ])
    expect(withBoardDelta("draw it", delta)).toBe(`draw it\n\n${delta.text}`)
  })

  test("a named board prints its id beside its name, so the agent can pass the id back (WB-10)", () => {
    const delta = describeBoards(
      { "b-pgx7v8": { name: "Board 1", revision: 3, shapes: [rect("s-569vm8", 200)] } },
      new Map(), "sess-1",
    )
    expect(delta.text).toBe(["[tend board]", 'board b-pgx7v8 "Board 1" @3', "s-569vm8 rect 200,0 140×60"].join("\n"))
    expect(delta.rows).toEqual([{ board: "b-pgx7v8", label: "Board 1", revision: 3, changes: 1, unchanged: false }])
    expect(splitBoardDelta(withBoardDelta("add a box", delta)).summary).toBe("Board 1 @3 · 1 change")
    expect(splitBoardDelta("[tend board]\nboard Board 1 @3\nx rect 0,0 1×1").summary).toBe("Board 1 @3 · 1 change")
  })

  test("after a send, only what moved prints; an unmoved board appends nothing", () => {
    const first = describeBoards({ pipeline: plan(1, [rect("a", 0, "intake"), rect("b", 200)]) }, new Map(), "sess-1")
    const second = describeBoards(
      { pipeline: plan(2, [rect("a", 40, "intake"), rect("c", 400, "deliver")]) },
      first.next, "sess-1",
    )
    expect(second.text).toBe(
      ["[tend board]", "board pipeline @2", 'a rect 40,0 140×60 "intake"', 'c rect 400,0 140×60 "deliver"', "- b"].join("\n"),
    )
    expect(second.rows[0]?.changes).toBe(3)
    const third = describeBoards({ pipeline: plan(2, [rect("a", 40, "intake"), rect("c", 400, "deliver")]) }, second.next, "sess-1")
    expect(third.text).toBe("")
    expect(third.rows[0]?.unchanged).toBe(true)
    const none = describeBoards(undefined, third.next, "sess-1")
    expect(none.text).toBe("")
    expect(withBoardDelta("hello", none)).toBe("hello")
  })
})

describe("splitBoardDelta", () => {
  test("the words come apart from the block, and the summary counts the changes", () => {
    const text = "draw it\n\n[tend board]\nboard pipeline @2\na rect 0,0 140×60\n- b\nselection: a\nboard scratch @3 unchanged"
    expect(splitBoardDelta(text)).toEqual({
      words: "draw it",
      delta: "[tend board]\nboard pipeline @2\na rect 0,0 140×60\n- b\nselection: a\nboard scratch @3 unchanged",
      summary: "pipeline @2 · 2 changes · scratch @3 unchanged",
    })
    expect(splitBoardDelta("just words")).toEqual({ words: "just words", delta: null, summary: "" })
    expect(splitBoardDelta("[tend board]\nboard p @1\nx rect 0,0 1×1").words).toBe("")
  })
})

describe("speakWithBoards", () => {
  test("the delta rides the words; the memory moves only when remembered", () => {
    const memory = new Map()
    const boards = { pipeline: plan(1, [rect("a", 0, "intake")]) }
    const first = speakWithBoards(memory, "sess-1", boards, "draw it")
    expect(first.spoken).toBe('draw it\n\n[tend board]\nboard pipeline @1\na rect 0,0 140×60 "intake"')
    expect(speakWithBoards(memory, "sess-1", boards, "again").spoken).toBe(first.spoken.replace("draw it", "again"))
    first.remember()
    expect(speakWithBoards(memory, "sess-1", boards, "again").spoken).toBe("again")
    expect(speakWithBoards(memory, "sess-2", boards, "hi").spoken).toContain('a rect 0,0 140×60 "intake"')
    expect(speakWithBoards(memory, "sess-1", undefined, "no boards").spoken).toBe("no boards")
  })
})

test("an oversized first-seen Board rides as an exact state snapshot file", async () => {
  const delta = describeBoards({ huge: plan(7, Array.from({ length: 200 }, (_, index) => rect(`r${index}`, index * 2, `shape ${index}`))) }, new Map(), "sess-1")
  const delivery = boardDeltaDelivery("look here", delta)
  expect(delivery.kind).toBe("file")
  if (delivery.kind !== "file") return
  expect(delivery.spoken).toBe("look here")
  expect(delivery.note).toBe("The Board state snapshot. Read the complete file before acting on the Board.")
  expect(delivery.file.name).toBe(BOARD_FILE_NAME)
  expect(await delivery.file.text()).toBe(delta.text)
  expect(delta.text).toContain('board huge "pipeline" @7')
  expect(delta.text).toContain("r199 rect")
  expect(boardDeltaDelivery("look here", describeBoards({ small: plan(1, [rect("one", 0)]) }, new Map(), "sess-1")).kind).toBe("inline")
})

test("an oversized change to a Board already seen rides as a changes file whose note names it so", () => {
  const before = describeBoards({ huge: plan(7, [rect("first", 0)]) }, new Map(), "sess-1")
  const delta = describeBoards({ huge: plan(8, Array.from({ length: 200 }, (_, index) => rect(`r${index}`, index * 2, `shape ${index}`))) }, before.next, "sess-1")
  const delivery = boardDeltaDelivery("and now", delta)
  expect(delivery).toMatchObject({ kind: "file", spoken: "and now", note: "The Board changes. Read the complete file before acting on the Board." })
})

test("long user words do not turn a small Board delta into a file", () => {
  const words = "read this ".repeat(600)
  const delta = describeBoards({ small: plan(1, [rect("one", 0)]) }, new Map(), "sess-1")
  expect(boardDeltaDelivery(words, delta)).toEqual({ kind: "inline", spoken: `${words}\n\n${delta.text}` })
})
