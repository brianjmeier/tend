import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { mermaidState, readStateDiagram } from "./mermaid-state"
import { reviseState, stateSource } from "./mermaid-state-revision"
import docs from "./mermaid-state-doc-examples.json"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
const destination = { station: "design", board: "states" } as const
const source = `stateDiagram-v2
  [*] --> Draft
  Draft --> Review : submit
  state "Under review" as Review
  Review : wait for approval
  state Decision <<choice>>
  Review --> Decision
  Decision --> Draft : changes
  Decision --> Done : accept
  Done --> [*]`
const empty = (): FullBoard => ({ revision: 0, shapes: [{ id: "note", kind: "text", x: -500, y: 0, text: "Keep me" }] })
const inserted = (text = source): FullBoard => {
  const board = empty()
  const plan = mermaidState(text, { destination, board, namespace: "machine", origin: { x: 100, y: 200 } })
  return applyBoardPatch({ states: board }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
}
const own = (board: FullBoard) => board.shapes.filter(shape => shape.id.startsWith("machine:"))

test("native state readback canonicalizes the header, spells [*], and reparses to the same shapes", () => {
  for (const header of ["stateDiagram", "stateDiagram-v2"]) {
    const board = inserted(source.replace("stateDiagram-v2", header))
    const read = stateSource(board, "machine")
    expect(read.source.startsWith("stateDiagram-v2\n")).toBe(true)
    expect(read.source).toContain("[*] --> Draft")
    expect(read.source).toContain("Done --> [*]")
    expect(read.source).toContain('state "Under review" as Review')
    expect(read.source).toContain("Review : wait for approval")
    expect(readStateDiagram(read.source).graphs[0]?.nodes.map(node => [node.kind, node.text]))
      .toEqual(readStateDiagram(source).graphs[0]?.nodes.map(node => [node.kind, node.text]))
    const fresh = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
    const replayed = applyBoardPatch({ states: empty() }, "states", fresh.patch.ops, () => false, { artifacts: "agent" })!.states!
    expect(own(replayed)).toEqual(own(board))
    const unchanged = reviseState(read.source, { destination, board, namespace: "machine" })
    expect(unchanged.patch.ops).toEqual([])
    expect(unchanged.unchanged).toBe(true)
  }
})

test("direction readback reproduces disconnected layouts and reverse flows", () => {
  for (const direction of ["TB", "BT", "LR", "RL"] as const) {
    const text = `stateDiagram-v2\n  direction ${direction}\n  A --> B\n  B --> C`
    const board = inserted(text)
    const read = stateSource(board, "machine")
    expect(read.source).toContain(`direction ${direction}`)
    const plan = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
    const replayed = applyBoardPatch({ states: empty() }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
    expect(own(replayed)).toEqual(own(board))
  }
  for (const direction of ["TB", "LR"] as const) {
    const board = inserted(`stateDiagram-v2\n direction ${direction}\n A\n B\n C`)
    const read = stateSource(board, "machine")
    expect(read.source).toContain(`direction ${direction}`)
    expect(reviseState(read.source, { destination, board, namespace: "machine" }).unchanged).toBe(true)
  }
})

test("BT and RL two-state cycles keep their source direction and replay positions", () => {
  for (const direction of ["BT", "RL"] as const) {
    const board = inserted(`stateDiagram-v2\ndirection ${direction}\nA --> B\nB --> A`)
    const read = stateSource(board, "machine")
    expect(read.source).toContain(`direction ${direction}`)
    const plan = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
    const replayed = applyBoardPatch({ states: empty() }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
    expect(own(replayed)).toEqual(own(board))
  }
})

test("all four directions round trip across 255 small graph variants", () => {
  const pairs = ["A --> B", "B --> A", "B --> C", "C --> B", "C --> A", "A --> C", "C --> D", "D --> A"]
  for (const direction of ["TB", "BT", "LR", "RL"] as const) {
    for (let mask = 1; mask <= 255; mask++) {
      const edges = pairs.filter((_, index) => (mask & (1 << index)) !== 0)
      const source = `stateDiagram-v2\ndirection ${direction}\nA\nB\nC\nD\n${edges.join("\n")}`
      const board = inserted(source)
      const read = stateSource(board, "machine")
      expect(read.source, `${direction} graph ${mask}`).toContain(`direction ${direction}`)
      const plan = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
      const replayed = applyBoardPatch({ states: empty() }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
      expect(own(replayed), `${direction} graph ${mask}`).toEqual(own(board))
    }
  }
})

test("changing source direction replaces its direction-keyed native identities", () => {
  const board = inserted("stateDiagram-v2\ndirection TB\nA --> B")
  const plan = reviseState("stateDiagram-v2\ndirection BT\nA --> B", { destination, board, namespace: "machine" })
  expect(plan.summary).toMatchObject({ removed: 3, added: 3 })
  const after = applyBoardPatch({ states: board }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(stateSource(after, "machine").source).toContain("direction BT")
  expect(own(after).every(shape => shape.id.includes(":state:BT:"))).toBe(true)
  expect(after.shapes.find(shape => shape.id === "note")).toEqual(board.shapes.find(shape => shape.id === "note"))
})

test("every convertible pinned documentation example reads back to the same stored shapes", () => {
  for (const index of [1, 4, 5, 6, 7, 8, 9, 13, 14]) {
    const board = inserted(docs.examples[index]!.source)
    const read = stateSource(board, "machine")
    const plan = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
    const replayed = applyBoardPatch({ states: empty() }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
    expect(own(replayed), `fence ${index + 1}`).toEqual(own(board))
    expect(reviseState(read.source, { destination, board, namespace: "machine" }).unchanged, `fence ${index + 1}`).toBe(true)
  }
})

test("a box going to another board is reported as that board, never as a session", () => {
  const board = inserted()
  const edited = applyBoardPatch({ states: board }, "states", [
    { op: "link", id: "machine:0:state:TB:node:Review", to: { session: "sess-2", board: "b-explainer", shape: "intro" } },
  ], () => false, { artifacts: "agent", boardTarget: () => undefined })!.states!
  const read = stateSource(edited, "machine")
  expect(read.unsaid).toContain("Review is linked to board b-explainer shape intro on session sess-2")
  expect(read.unsaid.some(note => note.includes("linked to session"))).toBe(false)
})

test("hand position, size, colour, link and route survive an event rename and are reported", () => {
  const board = inserted()
  const transition = board.shapes.find(shape => shape.kind === "arrow" && shape.text === "changes")!
  if (transition.kind !== "arrow") throw new Error("expected transition")
  const edited = applyBoardPatch({ states: board }, "states", [
    { op: "set", id: "machine:0:state:TB:node:Review", fields: { x: 650, y: 80, w: 180, color: "green" } },
    { op: "link", id: "machine:0:state:TB:node:Review", session: "sess-1" },
    { op: "set", id: transition.id, fields: { color: "accent", points: [{ x: 700, y: 150 }, { x: 600, y: 170 }] } },
  ], session => session === "sess-1", { artifacts: "agent" })!.states!
  const read = stateSource(edited, "machine")
  expect(read.unsaid).toContain("Review is green")
  expect(read.unsaid).toContain("Review is linked to session sess-1")
  expect(read.unsaid.some(note => note.includes("Review was moved"))).toBe(true)
  expect(read.unsaid.some(note => note.includes("Review was sized"))).toBe(true)
  expect(read.unsaid.some(note => note.includes("routed by hand"))).toBe(true)
  const next = read.source.replace("Decision --> Draft : changes", "Decision --> Draft : revise")
  const plan = reviseState(next, { destination, board: edited, namespace: "machine" })
  expect(plan.summary.changed).toBe(1)
  const after = applyBoardPatch({ states: edited }, "states", plan.patch.ops, () => false, { artifacts: "agent" })!.states!
  const handRoute = edited.shapes.find(shape => shape.id === transition.id)
  expect(after.shapes.find(shape => shape.id === transition.id)).toMatchObject({ id: transition.id, color: "accent", points: handRoute?.kind === "arrow" ? handRoute.points : undefined, text: "revise" })
  expect(after.shapes.find(shape => shape.id === "machine:0:state:TB:node:Review"))
    .toMatchObject({ x: 650, y: 80, w: 180, color: "green", link: { session: "sess-1" } })
  expect(after.shapes.find(shape => shape.id === "note")).toEqual(board.shapes.find(shape => shape.id === "note"))
})

test("parallel transitions keep separate identities; reordering removes and adds one", () => {
  const text = "stateDiagram-v2\nA --> B : first\nA --> B : second"
  const board = inserted(text)
  const arrows = board.shapes.filter(shape => shape.kind === "arrow")
  const changed = reviseState(text.replace("first", "renamed"), { destination, board, namespace: "machine" })
  expect(changed.summary).toMatchObject({ changed: 1, added: 0, removed: 0 })
  const afterRename = applyBoardPatch({ states: board }, "states", changed.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(afterRename.shapes.filter(shape => shape.kind === "arrow").map(shape => shape.id)).toEqual(arrows.map(shape => shape.id))
  const reordered = reviseState("stateDiagram-v2\nA --> B : second\nA --> B : first", { destination, board, namespace: "machine" })
  expect(reordered.summary).toMatchObject({ added: 1, removed: 1 })
  const after = applyBoardPatch({ states: board }, "states", reordered.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(stateSource(after, "machine").source).toContain("A --> B : second\n  A --> B : first")
})

test("a hand-deleted first parallel transition reads back without losing the survivor", () => {
  const text = "stateDiagram-v2\nA --> B : first\nA --> B : second"
  const board = inserted(text)
  const first = board.shapes.find(shape => shape.kind === "arrow" && shape.text === "first")!
  const second = board.shapes.find(shape => shape.kind === "arrow" && shape.text === "second")!
  const withOne = applyBoardPatch({ states: board }, "states", [{ op: "remove", id: first.id }], () => false, { artifacts: "agent" })!.states!
  const read = stateSource(withOne, "machine")
  expect(read.source).toContain("A --> B : second")
  expect(reviseState(read.source, { destination, board: withOne, namespace: "machine" }).patch.ops).toEqual([])
  const restored = reviseState(text, { destination, board: withOne, namespace: "machine" })
  const after = applyBoardPatch({ states: withOne }, "states", restored.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(after.shapes.find(shape => shape.id === second.id)).toEqual(second)
})

test("new states and transitions add; removed ones do not touch foreign shapes", () => {
  const board = inserted()
  const newSource = `${source}\n  Done --> Archive : store\n  Archive --> [*]`
  const grown = reviseState(newSource, { destination, board, namespace: "machine" })
  expect(grown.summary.added).toBe(3)
  const after = applyBoardPatch({ states: board }, "states", grown.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(after.shapes.find(shape => shape.id === "machine:0:state:TB:node:Archive")).toMatchObject({ kind: "rect", text: "Archive" })
  const shrunk = reviseState(source, { destination, board: after, namespace: "machine" })
  const restored = applyBoardPatch({ states: after }, "states", shrunk.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(own(restored).map(shape => shape.id)).toEqual(own(board).map(shape => shape.id))
  expect(restored.shapes.find(shape => shape.id === "note")).toEqual(board.shapes.find(shape => shape.id === "note"))
})

test("a newly added self-loop bends around the state at its hand-moved position", () => {
  const board = inserted("stateDiagram-v2\nA")
  const moved = applyBoardPatch({ states: board }, "states", [
    { op: "set", id: "machine:0:state:TB:node:A", fields: { x: 800, y: 500 } },
  ], () => false, { artifacts: "agent" })!.states!
  const plan = reviseState("stateDiagram-v2\nA --> A : retry", { destination, board: moved, namespace: "machine" })
  const added = plan.patch.ops.find(op => op.op === "add" && op.shape.kind === "arrow")
  if (added?.op !== "add" || added.shape.kind !== "arrow") throw new Error("expected added loop")
  expect(added.shape.route).toBe("hand")
  expect(added.shape.points?.every(point => point.x > 800 && point.y < 550)).toBe(true)
})

test("several state diagrams read back as separate blocks and revise atomically", () => {
  const first = "stateDiagram-v2\nA --> B\nstateDiagram\nC --> D"
  const board = inserted(first)
  const read = stateSource(board, "machine")
  expect(read.source.match(/stateDiagram-v2/g)).toHaveLength(2)
  const replay = mermaidState(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "machine", origin: { x: 100, y: 200 } })
  expect(own(applyBoardPatch({ states: empty() }, "states", replay.patch.ops, () => false, { artifacts: "agent" })!.states!)).toEqual(own(board))
  const added = reviseState(`${read.source}\n\nstateDiagram-v2\nE`, { destination, board, namespace: "machine" })
  expect(added.summary.added).toBe(1)
  const grown = applyBoardPatch({ states: board }, "states", added.patch.ops, () => false, { artifacts: "agent" })!.states!
  expect(grown.shapes.find(shape => shape.id === "machine:2:state:TB:node:E")).toMatchObject({ kind: "rect", text: "E" })
  const removed = reviseState(read.source, { destination, board: grown, namespace: "machine" })
  expect(removed.summary.removed).toBe(1)
})

test("unspellable hand edits refuse by shape and point to board.patch", () => {
  const board = inserted()
  const arrow = board.shapes.find(shape => shape.kind === "arrow")!
  const foreign = applyBoardPatch({ states: board }, "states", [
    { op: "add", shape: { id: "foreign", kind: "rect", x: 900, y: 0, w: 100, h: 50, text: "Outside" } },
    { op: "set", id: arrow.id, fields: { to: "foreign" } },
  ], () => false, { artifacts: "agent" })!.states!
  expect(() => stateSource(foreign, "machine")).toThrow(arrow.id)
  expect(() => reviseState(source, { destination, board: foreign, namespace: "machine" })).toThrow("board.patch")
  const noName = applyBoardPatch({ states: board }, "states", [
    { op: "set", id: "machine:0:state:TB:node:Review", fields: { text: 'A "quoted" label' } },
  ], () => false, { artifacts: "agent" })!.states!
  expect(() => stateSource(noName, "machine")).toThrow("board.patch")
})
