import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, type BoardShape } from "../../../boards/src/board-geometry"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { identifier, selfLoopPoints, type Destination, type Point } from "./mermaid-flowchart"
import { vacantExtent } from "./drawing-guards"
import { erPairKey, mermaidEr, readEr } from "./mermaid-er"
import { occupiedBy } from "./occupied-space"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Rect = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
type Stroke = Extract<BoardShape, { kind: "line" | "arrow" }>
type Drawn = { nodes: Map<string, Rect>; edges: Map<string, Stroke> }
type ErRevisionInput = { destination: Destination; board: BoardReadBoard; namespace: string }
export type ErRevisionSummary = { added: number; removed: number; changed: number; kept: number }

const refuse = (detail: string): never => { throw new Error(`ER diagram: ${detail}`) }
const NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u
const CARD = /^(0\.\.1|0\.\.\*|1\.\.\*|1) (.+) (0\.\.1|0\.\.\*|1\.\.\*|1)$/
const LEFT = { "0..1": "|o", "1": "||", "0..*": "}o", "1..*": "}|" } as const
const RIGHT = { "0..1": "o|", "1": "||", "0..*": "o{", "1..*": "|{" } as const
const finite = (...values: number[]) => values.every(Number.isFinite)

const say = (id: string): string => NAME.test(id) ? id : `"${id}"`
const entitySource = (id: string, text: string): string => {
  const [label, ...attributes] = text.split("\n")
  if (label === undefined || label === "") refuse(`entity ${id} has no name; change it with board.patch.`)
  const head = label === id ? say(id) : `${say(id)}["${label}"]`
  return attributes.length === 0 ? head : `${head} {\n${attributes.map(line => `    ${line}`).join("\n")}\n  }`
}

/** The ID scheme is the only custodian of entity identity: no sidecar state. */
function drawingOf(board: FullBoard, namespace: string): Drawn {
  const nodes = new Map<string, Rect>()
  const edges = new Map<string, Stroke>()
  const pending: Stroke[] = []
  for (const shape of board.shapes) {
    if (!shape.id.startsWith(`${namespace}:`)) continue
    const node = new RegExp(`^${namespace}:0:er:node:(.+)$`).exec(shape.id)
    const edge = new RegExp(`^${namespace}:0:er:edge:([a-f0-9]{16}):(\\d+)$`).exec(shape.id)
    if (node !== null && shape.kind === "rect") {
      let id: string
      try { id = decodeURIComponent(node[1]!) }
      catch { return refuse(`${shape.id} has an invalid entity ID; change it with board.patch.`) }
      if (id === "" || encodeURIComponent(id) !== node[1] || nodes.has(id)) refuse(`${shape.id} has ambiguous entity identity; change it with board.patch.`)
      if (shape.text === undefined) return refuse(`${shape.id} has no entity text; change it with board.patch.`)
      const body = entitySource(id, shape.text)
      try { readEr(`erDiagram\n  ${body}`) }
      catch (error) { refuse(`${shape.id} cannot be written as an ER entity: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
      nodes.set(id, shape)
    } else if (edge !== null && (shape.kind === "line" || shape.kind === "arrow")) pending.push(shape)
    else refuse(`${shape.id} is not a native ER shape; change it with board.patch.`)
  }
  for (const shape of pending) {
    const from = typeof shape.from === "string" ? shape.from : null
    const to = typeof shape.to === "string" ? shape.to : null
    const prefix = `${namespace}:0:er:node:`
    if (from === null || to === null || !from.startsWith(prefix) || !to.startsWith(prefix))
      return refuse(`${shape.id} does not join two ER entities; change it with board.patch.`)
    let a: string, b: string
    try { a = decodeURIComponent(from.slice(prefix.length)); b = decodeURIComponent(to.slice(prefix.length)) }
    catch { return refuse(`${shape.id} has an invalid entity anchor; change it with board.patch.`) }
    if (!nodes.has(a) || !nodes.has(b)) refuse(`${shape.id} points outside its ER diagram; change it with board.patch.`)
    const expected = `${namespace}:0:er:edge:${erPairKey(a, b)}:`
    const ordinal = shape.id.slice(expected.length)
    if (!shape.id.startsWith(expected) || !/^(0|[1-9]\d*)$/.test(ordinal) || !Number.isSafeInteger(Number(ordinal)))
      refuse(`${shape.id} has no ER relationship key; change it with board.patch.`)
    if (a === b ? shape.kind !== "arrow" : shape.kind !== "line")
      refuse(`${shape.id} has the wrong native stroke for its entities; change it with board.patch.`)
    if (shape.text === undefined || CARD.exec(shape.text) === null)
      refuse(`${shape.id} has a label that is not two cardinalities around a relationship; change it with board.patch.`)
    if (edges.has(shape.id)) refuse(`${shape.id} repeats a relationship; change it with board.patch.`)
    edges.set(shape.id, shape)
  }
  if (nodes.size === 0) refuse(`nothing is drawn under ${namespace}; insert an ER diagram first.`)
  return { nodes, edges }
}

const center = (box: Rect): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

/** Infer the direction from relationship votes, as the flowchart lens does. */
function directionOf(drawn: Drawn): "TB" | "BT" | "LR" | "RL" {
  let right = 0, left = 0, down = 0, up = 0
  for (const edge of drawn.edges.values()) {
    if (edge.from === edge.to) continue
    const from = drawn.nodes.get(decodeURIComponent((edge.from as string).split(":node:")[1]!))!
    const to = drawn.nodes.get(decodeURIComponent((edge.to as string).split(":node:")[1]!))!
    const a = center(from), b = center(to), dx = b.x - a.x, dy = b.y - a.y
    if (Math.abs(dx) > Math.abs(dy)) { if (dx > 0) right++; else left++ }
    else if (dy > 0) down++
    else if (dy < 0) up++
  }
  if (right + left === 0 && down + up === 0) {
    const boxes = [...drawn.nodes.values()]
    const xs = boxes.map(box => box.x), ys = boxes.map(box => box.y)
    // Disconnected components spread perpendicular to the rank direction:
    // TB/BT lay them across x, LR/RL down y. The reverse directions have
    // identical geometry without an edge, so use their canonical forward form.
    if (Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys)) return "TB"
    return Math.max(...ys) - Math.min(...ys) > 0 ? "LR" : "TB"
  }
  return right + left > down + up ? left > right ? "RL" : "LR" : up > down ? "BT" : "TB"
}

const relationshipOf = (shape: Stroke, namespace: string): { from: string; to: string; source: string } => {
  const prefix = `${namespace}:0:er:node:`
  const from = decodeURIComponent((shape.from as string).slice(prefix.length))
  const to = decodeURIComponent((shape.to as string).slice(prefix.length))
  const card = CARD.exec(shape.text!)!
  const first = card[1] as keyof typeof LEFT, second = card[3] as keyof typeof RIGHT
  const source = `${say(from)} ${LEFT[first]}${shape.dash ? ".." : "--"}${RIGHT[second]} ${say(to)} : ${card[2]!}`
  try { readEr(`erDiagram\n  ${source}`) }
  catch (error) { refuse(`${shape.id} cannot be written as an ER relationship: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
  return { from, to, source }
}

/** Read one namespace's actual native drawing as canonical ER source. */
export function erSource(board: BoardReadBoard, namespace: string): { source: string; unsaid: string[] } {
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const drawn = drawingOf(board, namespace)
  const lines = ["erDiagram", `  direction ${directionOf(drawn)}`]
  const unsaid: string[] = []
  for (const [id, box] of drawn.nodes) {
    lines.push(...entitySource(id, box.text!).split("\n").map(line => `  ${line}`))
    if (box.color !== undefined) unsaid.push(`${id} is ${box.color}`)
    if (box.link !== undefined) unsaid.push(`${id} is linked to session ${box.link.session}`)
  }
  for (const shape of drawn.edges.values()) {
    const { from, to, source } = relationshipOf(shape, namespace)
    lines.push(`  ${source}`)
    if (shape.color !== undefined) unsaid.push(`${from} to ${to} is ${shape.color}`)
    if (shape.link !== undefined) unsaid.push(`${from} to ${to} is linked to session ${shape.link.session}`)
    const heads = lineHeadsOf(shape)
    if (heads.from !== "none" || heads.to !== "none") unsaid.push(`${from} to ${to} has ends ${heads.from} → ${heads.to}`)
  }
  const source = lines.join("\n")
  const original = mermaidEr(source, {
    destination: { station: "source", board: "source" }, board: { revision: 0, shapes: [] }, namespace, origin: { x: 0, y: 0 },
  }).patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape] : [])
  const at = new Map(original.map(shape => [shape.id, shape]))
  const offsets = [...drawn.nodes.values()].flatMap(box => {
    const fresh = at.get(box.id)
    return fresh === undefined ? [] : [{ dx: box.x - fresh.x, dy: box.y - fresh.y }]
  })
  if (offsets.length > 0) {
    const dx = median(offsets.map(offset => offset.dx)), dy = median(offsets.map(offset => offset.dy))
    for (const [id, box] of drawn.nodes) {
      const fresh = at.get(box.id)
      if (fresh !== undefined && (box.x !== fresh.x + dx || box.y !== fresh.y + dy))
        unsaid.push(`${id} was moved to (${box.x}, ${box.y})`)
      if (fresh !== undefined && (box.w !== fresh.w || box.h !== fresh.h))
        unsaid.push(`${id} was sized by hand to ${box.w} × ${box.h}`)
    }
  }
  for (const shape of drawn.edges.values()) {
    if (shape.kind !== "arrow" || shape.points === undefined) continue
    const id = decodeURIComponent((shape.from as string).split(":node:")[1]!)
    const box = drawn.nodes.get(id)!
    if (JSON.stringify(shape.points) !== JSON.stringify(selfLoopPoints(box))) unsaid.push(`${id} to ${id} is routed by hand`)
  }
  return { source, unsaid }
}

/** Patch only the semantic difference, retaining native hand edits. */
export function reviseEr(source: string, input: ErRevisionInput): {
  basedOnRevision: number; patch: BoardPatchInput; summary: ErRevisionSummary; unchanged: boolean; unsaid: string[]
} {
  const { board, destination, namespace } = input
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const current = drawingOf(board, namespace)
  const read = erSource(board, namespace)
  const parsed = readEr(source)
  const fresh = mermaidEr(source, {
    destination, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 },
  }).patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  const wantedNodes = new Map(fresh.filter((shape): shape is Rect => shape.kind === "rect").map(shape => [shape.id, shape]))
  const wantedEdges = new Map(fresh.filter((shape): shape is Stroke => shape.kind === "line" || shape.kind === "arrow").map(shape => [shape.id, shape]))
  const oldNodes = new Map([...current.nodes.values()].map(shape => [shape.id, shape]))
  const oldEdges = current.edges
  const summary: ErRevisionSummary = { added: 0, removed: 0, changed: 0, kept: 0 }
  const edgeRemovals: BoardOp[] = [], nodeRemovals: BoardOp[] = [], replacements: BoardOp[] = [], additions: BoardOp[] = []
  const remove = (into: BoardOp[], id: string) => { into.push({ op: "remove", id }); summary.removed++ }
  for (const [id] of oldNodes) if (!wantedNodes.has(id)) remove(nodeRemovals, id)
  const staying = [...wantedNodes].filter(([id]) => oldNodes.has(id))
  const shift = staying.length > 0 ? {
    x: median(staying.map(([id, box]) => oldNodes.get(id)!.x - box.x)),
    y: median(staying.map(([id, box]) => oldNodes.get(id)!.y - box.y)),
  } : { x: Math.min(...[...oldNodes.values()].map(box => box.x)), y: Math.min(...[...oldNodes.values()].map(box => box.y)) }
  const surviving = new Set(staying.map(([id]) => id))
  const obstacles = occupiedBy(board.shapes.filter(shape => !shape.id.startsWith(`${namespace}:`) || surviving.has(shape.id)), board.shapes)
  const placed = new Map<string, Rect>()
  for (const [id, box] of wantedNodes) {
    const old = oldNodes.get(id)
    if (old !== undefined) {
      placed.set(id, old)
      if (old.text === box.text) summary.kept++
      else { replacements.push({ op: "replace", shape: { ...old, text: box.text } }); summary.changed++ }
    } else {
      const desired = { ...box, x: box.x + shift.x, y: box.y + shift.y }
      const clear = vacantExtent(desired, obstacles, parsed.graph.direction, refuse)
      obstacles.push(clear)
      placed.set(id, clear)
      additions.push({ op: "add", shape: clear })
      summary.added++
    }
  }
  const pairOf = (edge: Stroke) => `${edge.from}\u0000${edge.to}`
  const oldByPair = new Map<string, Stroke[]>()
  for (const edge of oldEdges.values()) oldByPair.set(pairOf(edge), [...(oldByPair.get(pairOf(edge)) ?? []), edge])
  const wantedByPair = new Map<string, Stroke[]>()
  for (const edge of wantedEdges.values()) wantedByPair.set(pairOf(edge), [...(wantedByPair.get(pairOf(edge)) ?? []), edge])
  const signature = (edge: Stroke): string => JSON.stringify([edge.text, edge.dash === true])
  const matched = new Map<Stroke, Stroke>()
  for (const [pair, after] of wantedByPair) {
    const before = oldByPair.get(pair) ?? []
    const prior = before.map(signature), next = after.map(signature)
    // Preserve the longest ordered run of semantically unchanged relations.
    // This keeps a hand-coloured survivor when an earlier sibling is removed
    // or reintroduced, while a reorder removes and adds only what moved.
    const lcs = Array.from({ length: prior.length + 1 }, () => Array<number>(next.length + 1).fill(0))
    for (let i = prior.length - 1; i >= 0; i--) for (let j = next.length - 1; j >= 0; j--)
      lcs[i]![j] = prior[i] === next[j] ? 1 + lcs[i + 1]![j + 1]! : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    const exact: [number, number][] = []
    let i = 0, j = 0
    while (i < prior.length && j < next.length) {
      if (prior[i] === next[j] && lcs[i]![j] === 1 + lcs[i + 1]![j + 1]!) { exact.push([i++, j++]); continue }
      if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) i++
      else j++
    }
    const anchors: [number, number][] = [[-1, -1], ...exact, [before.length, after.length]]
    for (let at = 1; at < anchors.length; at++) {
      const [fromOld, fromWanted] = anchors[at - 1]!
      const [toOld, toWanted] = anchors[at]!
      const relabels = Math.min(toOld - fromOld - 1, toWanted - fromWanted - 1)
      for (let offset = 1; offset <= relabels; offset++) matched.set(after[fromWanted + offset]!, before[fromOld + offset]!)
      if (toOld < before.length) matched.set(after[toWanted]!, before[toOld]!)
    }
  }
  const used = new Set([...matched.values()].map(edge => edge.id))
  const reserved = new Set(board.shapes.filter(shape => !oldEdges.has(shape.id) || used.has(shape.id)).map(shape => shape.id))
  const newEdges = new Map<Stroke, Stroke>()
  for (const edge of wantedEdges.values()) {
    const old = matched.get(edge)
    if (old !== undefined) {
      if (old.kind !== edge.kind || old.from !== edge.from || old.to !== edge.to)
        refuse(`${old.id} cannot keep a changed relationship identity; change it with board.patch.`)
      if (old.text === edge.text && old.dash === edge.dash) summary.kept++
      else {
        const { text: _text, dash: _dash, ...rest } = old
        replacements.push({ op: "replace", shape: { ...rest, text: edge.text, ...(edge.dash ? { dash: true as const } : {}) } })
        summary.changed++
      }
    } else {
      const prefix = `${edge.id.slice(0, edge.id.lastIndexOf(":") + 1)}`
      let ordinal = 0
      while (reserved.has(`${prefix}${ordinal}`)) ordinal++
      const nextId = `${prefix}${ordinal}`
      reserved.add(nextId)
      const shape = edge.kind === "arrow" ? { ...edge, id: nextId, points: selfLoopPoints(placed.get(edge.from as string)!) } : { ...edge, id: nextId }
      newEdges.set(edge, shape)
      summary.added++
    }
  }
  for (const [id] of oldEdges) if (!used.has(id)) remove(edgeRemovals, id)
  const removed = new Set([...edgeRemovals, ...nodeRemovals].flatMap(op => op.op === "remove" ? [op.id] : []))
  const ordered = board.shapes.filter(shape => !removed.has(shape.id)).map(shape => shape.id)
  for (const op of additions) if (op.op === "add") ordered.push(op.shape.id)
  const edgeAdditions: BoardOp[] = []
  const wantedOrder = [...wantedEdges.values()]
  for (const [index, edge] of wantedOrder.entries()) {
    const shape = newEdges.get(edge)
    if (shape === undefined) continue
    const nextStanding = wantedOrder.slice(index + 1).find(candidate => matched.has(candidate))
    const at = nextStanding === undefined ? ordered.length : ordered.indexOf(matched.get(nextStanding)!.id)
    if (at < 0) refuse(`a relationship changed while revising; read the board again.`)
    ordered.splice(at, 0, shape.id)
    edgeAdditions.push({ op: "add", shape, at })
  }
  // Remove bound strokes before their entities so each intermediate shape
  // set is valid if a writer validates operations sequentially.
  const ops = [...edgeRemovals, ...nodeRemovals, ...replacements, ...additions, ...edgeAdditions]
  if (ops.length > BOARD_MAX_OPS_PER_PATCH) refuse(`${ops.length} operations exceed the ${BOARD_MAX_OPS_PER_PATCH}-operation revision budget.`)
  if (board.shapes.length - summary.removed + summary.added > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  if (!finite(...additions.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape.x, op.shape.y, op.shape.x + op.shape.w, op.shape.y + op.shape.h] : [])))
    refuse("layout coordinates overflow.")
  return {
    basedOnRevision: board.revision,
    patch: { ...destination, ops }, summary, unchanged: ops.length === 0,
    unsaid: [...read.unsaid, ...parsed.unsaid],
  }
}
