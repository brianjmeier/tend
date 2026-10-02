import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, type BoardShape } from "../../../boards/src/board-geometry"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { identifier, selfLoopPoints, type Destination } from "./mermaid-flowchart"
import { vacantExtent } from "./drawing-guards"
import { checkStateLine, mermaidState, readStateDiagram, stateTransitionId, type StateKind } from "./mermaid-state"
import { occupiedBy } from "./occupied-space"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Box = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
type Arrow = Extract<BoardShape, { kind: "arrow" }>
type StoredDirection = "TB" | "BT" | "LR" | "RL"
type Drawn = { direction: StoredDirection; nodes: Map<string, Box>; edges: Arrow[] }
type Drawing = Map<number, Drawn>
export type StateRevisionInput = { destination: Destination; board: BoardReadBoard; namespace: string }
export type StateRevisionSummary = { added: number; removed: number; changed: number; kept: number }

function refuse(detail: string): never { throw new Error(`State diagram: ${detail}`) }
const NODE_ID = /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/
const finite = (...values: number[]): boolean => values.every(Number.isFinite)
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
const nodePart = (shape: Box, prefix: string): { id: string; kind: StateKind } => {
  const rest = shape.id.slice(prefix.length)
  if (rest === "start" || rest === "end") return { id: `@${rest}`, kind: rest }
  const match = /^(node|choice|fork|join):(.+)$/.exec(rest)
  if (match === null || !NODE_ID.test(match[2]!) || match[2]!.length > 64) refuse(`${shape.id} has no state identity; change it with board.patch.`)
  return { id: match[2]!, kind: match[1] === "node" ? "state" : match[1] as StateKind }
}

const expectedBoxKind = (kind: StateKind): Box["kind"] =>
  kind === "choice" ? "diamond" : kind === "start" || kind === "end" ? "ellipse" : "rect"

/** Namespace/type/state/edge identities come only from the native shape IDs. */
function drawingOf(board: FullBoard, namespace: string): Drawing {
  const drawing: Drawing = new Map()
  const at = (index: number, direction: StoredDirection): Drawn => {
    const existing = drawing.get(index) ?? { direction, nodes: new Map(), edges: [] }
    if (existing.direction !== direction) refuse(`${namespace}:${index} mixes state directions in native IDs; change it with board.patch.`)
    drawing.set(index, existing)
    return existing
  }
  const pending: { index: number; direction: StoredDirection; shape: Arrow }[] = []
  for (const shape of board.shapes) {
    if (!shape.id.startsWith(`${namespace}:`)) continue
    const match = new RegExp(`^${namespace}:(0|[1-9]\\d*):state:(TB|BT|LR|RL):(.+)$`).exec(shape.id)
    if (match === null || !Number.isSafeInteger(Number(match[1]))) refuse(`${shape.id} is not a native state shape; change it with board.patch.`)
    const index = Number(match[1])
    const direction = match[2] as StoredDirection
    const prefix = `${namespace}:${index}:state:${direction}:`
    if (match[3]!.startsWith("edge:")) {
      if (shape.kind !== "arrow") refuse(`${shape.id} is not a state transition arrow; change it with board.patch.`)
      pending.push({ index, direction, shape })
      continue
    }
    if (shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond")
      refuse(`${shape.id} is not a state box; change it with board.patch.`)
    const node = nodePart(shape, prefix)
    if (shape.kind !== expectedBoxKind(node.kind)) refuse(`${shape.id} has the wrong native shape for ${node.kind}; change it with board.patch.`)
    if (node.kind === "state") stateText(node.id, shape.text, shape.id)
    else if (shape.text !== undefined) refuse(`${shape.id} is a ${node.kind} with unspellable text; change it with board.patch.`)
    if (at(index, direction).nodes.has(node.id)) refuse(`${shape.id} repeats a state; change it with board.patch.`)
    at(index, direction).nodes.set(node.id, shape)
  }
  for (const { index, direction, shape } of pending) {
    const drawn = at(index, direction)
    const from = localAnchor(shape.from, drawn, namespace, index, shape.id)
    const to = localAnchor(shape.to, drawn, namespace, index, shape.id)
    if (from === "@end" || to === "@start") refuse(`${shape.id} reverses a start or end; change it with board.patch.`)
    const prefix = `${namespace}:${index}:state:${direction}`
    const expected = stateTransitionId(prefix, { from, to, ordinal: 0 }).slice(0, -1)
    const ordinal = shape.id.slice(expected.length)
    if (!shape.id.startsWith(expected) || !/^(0|[1-9]\d*)$/.test(ordinal) || !Number.isSafeInteger(Number(ordinal)))
      refuse(`${shape.id} has no key for its bound state pair; change it with board.patch.`)
    if (shape.text !== undefined) eventText(shape.text, shape.id)
    drawn.edges.push(shape)
  }
  if (drawing.size === 0) refuse(`nothing is drawn under ${namespace}; insert a state diagram first.`)
  for (const [index, drawn] of drawing) if (drawn.nodes.size === 0)
    refuse(`${namespace}:${index} has transitions but no states; change it with board.patch.`)
  return drawing
}

function localAnchor(anchor: Arrow["from"], drawn: Drawn, namespace: string, index: number, arrowId: string): string {
  if (typeof anchor !== "string") refuse(`${arrowId} has a free endpoint; change it with board.patch.`)
  const prefix = `${namespace}:${index}:state:${drawn.direction}:`
  if (!anchor.startsWith(prefix)) refuse(`${arrowId} points outside its state diagram; change it with board.patch.`)
  const shape = [...drawn.nodes.values()].find(node => node.id === anchor)
  if (!shape) refuse(`${arrowId} points to a missing or foreign state; change it with board.patch.`)
  return nodePart(shape, prefix).id
}

function stateText(id: string, text: string | undefined, shapeId: string): { label: string; descriptions: string[] } {
  if (text === undefined) refuse(`${shapeId} has no state text; change it with board.patch.`)
  const [label, ...descriptions] = text.split("\n")
  const lines = [label, ...descriptions]
  for (const line of lines) {
    if (line !== line.trim()) refuse(`${shapeId} has state text Mermaid cannot spell; change it with board.patch.`)
    try { checkStateLine(line!, "state text") }
    catch { refuse(`${shapeId} has state text Mermaid cannot spell; change it with board.patch.`) }
  }
  if (label !== id && label!.includes('"')) refuse(`${shapeId} has a quoted display name Mermaid cannot spell; change it with board.patch.`)
  return { label: label!, descriptions }
}

function eventText(text: string, shapeId: string): string {
  if (text !== text.trim()) refuse(`${shapeId} has an event Mermaid cannot spell; change it with board.patch.`)
  try { checkStateLine(text, "transition event") }
  catch { refuse(`${shapeId} has an event Mermaid cannot spell; change it with board.patch.`) }
  return text
}

function sourceOfNode(id: string, shape: Box, namespace: string, index: number, direction: StoredDirection): string[] {
  const node = nodePart(shape, `${namespace}:${index}:state:${direction}:`)
  if (node.kind === "start" || node.kind === "end") return []
  if (node.kind !== "state") return [`state ${id} <<${node.kind}>>`]
  const { label, descriptions } = stateText(id, shape.text, shape.id)
  return [label === id ? `state ${id}` : `state "${label}" as ${id}`, ...descriptions.map(line => `${id} : ${line}`)]
}

const edgeSource = (edge: Arrow, drawn: Drawn, namespace: string, index: number): string => {
  const from = localAnchor(edge.from, drawn, namespace, index, edge.id)
  const to = localAnchor(edge.to, drawn, namespace, index, edge.id)
  const a = from === "@start" ? "[*]" : from
  const b = to === "@end" ? "[*]" : to
  return `${a} --> ${b}${edge.text === undefined ? "" : ` : ${eventText(edge.text, edge.id)}`}`
}

/** Canonical stateDiagram-v2 source from the actual native drawing. */
export function stateSource(board: BoardReadBoard, namespace: string): { source: string; unsaid: string[] } {
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const drawing = drawingOf(board, namespace)
  const blocks: string[] = []
  const unsaid: string[] = []
  for (const index of [...drawing.keys()].sort((a, b) => a - b)) {
    const drawn = drawing.get(index)!
    const lines = ["stateDiagram-v2", `  direction ${drawn.direction}`]
    const emitted = new Set<string>()
    const emitThrough = (last: Arrow) => {
      for (const edge of drawn.edges) {
        if (!emitted.has(edge.id)) {
          lines.push(`  ${edgeSource(edge, drawn, namespace, index)}`)
          emitted.add(edge.id)
        }
        if (edge.id === last.id) break
      }
    }
    for (const [id, box] of drawn.nodes) {
      if (id === "@start" || id === "@end") {
        const edge = drawn.edges.find(candidate => !emitted.has(candidate.id) &&
          (id === "@start" ? candidate.from === box.id : candidate.to === box.id))
        if (edge === undefined) refuse(`${box.id} has no transition to spell its ${id.slice(1)}; change it with board.patch.`)
        emitThrough(edge)
      } else lines.push(...sourceOfNode(id, box, namespace, index, drawn.direction).map(line => `  ${line}`))
      if (box.color !== undefined) unsaid.push(`${id.replace(/^@/, "")} is ${box.color}`)
      if (box.link !== undefined) unsaid.push(`${id.replace(/^@/, "")} is linked to session ${box.link.session}`)
    }
    for (const edge of drawn.edges) {
      if (!emitted.has(edge.id)) lines.push(`  ${edgeSource(edge, drawn, namespace, index)}`)
      const from = localAnchor(edge.from, drawn, namespace, index, edge.id)
      const to = localAnchor(edge.to, drawn, namespace, index, edge.id)
      if (edge.color !== undefined) unsaid.push(`${from} to ${to} is ${edge.color}`)
      if (edge.link !== undefined) unsaid.push(`${from} to ${to} is linked to session ${edge.link.session}`)
      const heads = lineHeadsOf(edge)
      if (heads.from !== "none" || heads.to !== "arrow") unsaid.push(`${from} to ${to} has ends ${heads.from} → ${heads.to}`)
      if (edge.dash === true) unsaid.push(`${from} to ${to} is dashed`)
      if (edge.route === "hand" && (from !== to || JSON.stringify(edge.points) !== JSON.stringify(selfLoopPoints(drawn.nodes.get(from)!))))
        unsaid.push(`${from} to ${to} is routed by hand`)
    }
    const source = lines.join("\n")
    try { readStateDiagram(source) }
    catch (error) { refuse(`native state drawing cannot be written in Mermaid: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
    blocks.push(source)
    // Relative to a fresh canonical layout, a common translation is the
    // placement origin. Outliers and hand sizing are the facts source omits.
    const fresh = mermaidState(source, { destination: { station: "source", board: "source" }, board: { revision: 0, shapes: [] }, namespace,
      origin: { x: 0, y: 0 } }).patch.ops.flatMap(op => op.op === "add" && (op.shape.kind === "rect" || op.shape.kind === "ellipse" || op.shape.kind === "diamond") ? [op.shape] : [])
    const byId = new Map(fresh.map(box => [box.id, box]))
    const shifts = [...drawn.nodes.values()].flatMap(box => {
      const original = byId.get(box.id)
      return original ? [{ x: box.x - original.x, y: box.y - original.y }] : []
    })
    if (shifts.length > 0) {
      const shift = { x: median(shifts.map(value => value.x)), y: median(shifts.map(value => value.y)) }
      for (const [id, box] of drawn.nodes) {
        const original = byId.get(box.id)
        if (!original) continue
        if (box.x !== original.x + shift.x || box.y !== original.y + shift.y) unsaid.push(`${id} was moved to (${box.x}, ${box.y})`)
        if (box.w !== original.w || box.h !== original.h) unsaid.push(`${id} was sized by hand to ${box.w} × ${box.h}`)
      }
    }
  }
  return { source: blocks.join("\n\n"), unsaid }
}

const pairOf = (shape: Arrow): string => `${shape.from}\0${shape.to}`
const signature = (shape: Arrow): string => shape.text ?? ""

/** Ordered signature matching keeps unchanged parallel transitions and hand
 * edits when a sibling is inserted or removed. A moved sibling is replaced. */
function matchEdges(oldEdges: readonly Arrow[], wantedEdges: readonly Arrow[]): Map<Arrow, Arrow> {
  const oldByPair = new Map<string, Arrow[]>()
  for (const edge of oldEdges) oldByPair.set(pairOf(edge), [...(oldByPair.get(pairOf(edge)) ?? []), edge])
  const wantedByPair = new Map<string, Arrow[]>()
  for (const edge of wantedEdges) wantedByPair.set(pairOf(edge), [...(wantedByPair.get(pairOf(edge)) ?? []), edge])
  const matched = new Map<Arrow, Arrow>()
  for (const [pair, after] of wantedByPair) {
    const before = oldByPair.get(pair) ?? []
    const prior = before.map(signature), next = after.map(signature)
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
  return matched
}

/** Patch only source changes, preserving existing native geometry and styling. */
export function reviseState(source: string, input: StateRevisionInput): {
  basedOnRevision: number; patch: BoardPatchInput; summary: StateRevisionSummary; unchanged: boolean; unsaid: string[]
} {
  const { board, destination, namespace } = input
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const owner = "station" in destination ? destination.station : destination.session
  if ((destination.station !== undefined) === (destination.session !== undefined) || !owner || !destination.board)
    refuse("select exactly one station or session and a board ID.")
  const current = drawingOf(board, namespace)
  const read = stateSource(board, namespace)
  const parsed = readStateDiagram(source)
  const fresh = mermaidState(source, { destination, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 } })
    .patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  const wantedNodes = new Map(fresh.filter((shape): shape is Box => shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond").map(shape => [shape.id, shape]))
  const wantedEdges = fresh.filter((shape): shape is Arrow => shape.kind === "arrow")
  const oldNodes = new Map([...current.values()].flatMap(drawn => [...drawn.nodes.values()]).map(shape => [shape.id, shape]))
  const oldEdges = [...current.values()].flatMap(drawn => drawn.edges)
  const summary: StateRevisionSummary = { added: 0, removed: 0, changed: 0, kept: 0 }
  const edgeRemovals: BoardOp[] = [], nodeRemovals: BoardOp[] = [], replacements: BoardOp[] = [], nodeAdditions: BoardOp[] = [], edgeAdditions: BoardOp[] = []
  const remove = (into: BoardOp[], id: string) => { into.push({ op: "remove", id }); summary.removed++ }
  for (const [id] of oldNodes) if (!wantedNodes.has(id)) remove(nodeRemovals, id)
  const staying = [...wantedNodes].filter(([id]) => oldNodes.has(id))
  const shift = staying.length > 0 ? {
    x: median(staying.map(([id, box]) => oldNodes.get(id)!.x - box.x)),
    y: median(staying.map(([id, box]) => oldNodes.get(id)!.y - box.y)),
  } : { x: Math.min(...[...oldNodes.values()].map(box => box.x)), y: Math.min(...[...oldNodes.values()].map(box => box.y)) }
  const surviving = new Set(staying.map(([id]) => id))
  const obstacles = occupiedBy(board.shapes.filter(shape => !shape.id.startsWith(`${namespace}:`) || surviving.has(shape.id)), board.shapes)
  const placed = new Map<string, Box>()
  for (const [id, box] of wantedNodes) {
    const old = oldNodes.get(id)
    if (old) {
      placed.set(id, old)
      if (old.kind === box.kind && old.text === box.text) summary.kept++
      else { replacements.push({ op: "replace", shape: { ...old, kind: box.kind, text: box.text } }); summary.changed++ }
    } else {
      const index = Number(id.split(":")[1])
      const direction = parsed.graphs[index]?.direction ?? "TD"
      const desired = { ...box, x: box.x + shift.x, y: box.y + shift.y }
      const clear = vacantExtent(desired, obstacles, direction, refuse)
      obstacles.push(clear)
      placed.set(id, clear)
      nodeAdditions.push({ op: "add", shape: clear })
      summary.added++
    }
  }
  const matched = matchEdges(oldEdges, wantedEdges)
  const used = new Set([...matched.values()].map(edge => edge.id))
  for (const edge of oldEdges) if (!used.has(edge.id)) remove(edgeRemovals, edge.id)
  const reserved = new Set(board.shapes.filter(shape => !oldEdges.some(edge => edge.id === shape.id) || used.has(shape.id)).map(shape => shape.id))
  const newEdges = new Map<Arrow, Arrow>()
  for (const edge of wantedEdges) {
    const old = matched.get(edge)
    if (old) {
      if (old.from !== edge.from || old.to !== edge.to) refuse(`${old.id} cannot keep a changed transition pair; change it with board.patch.`)
      if (old.text === edge.text) summary.kept++
      else {
        const { text: _text, ...rest } = old
        replacements.push({ op: "replace", shape: edge.text === undefined ? rest : { ...rest, text: edge.text } })
        summary.changed++
      }
    } else {
      const prefix = edge.id.slice(0, edge.id.lastIndexOf(":") + 1)
      let ordinal = 0
      while (reserved.has(`${prefix}${ordinal}`)) ordinal++
      const box = edge.from === edge.to && typeof edge.from === "string" ? placed.get(edge.from) : undefined
      const shape = box === undefined ? { ...edge, id: `${prefix}${ordinal}` } :
        { ...edge, id: `${prefix}${ordinal}`, route: "hand" as const, points: selfLoopPoints(box) }
      reserved.add(shape.id)
      newEdges.set(edge, shape)
      summary.added++
    }
  }
  const removed = new Set([...edgeRemovals, ...nodeRemovals].flatMap(op => op.op === "remove" ? [op.id] : []))
  const ordered = board.shapes.filter(shape => !removed.has(shape.id)).map(shape => shape.id)
  for (const op of nodeAdditions) if (op.op === "add") ordered.push(op.shape.id)
  for (const [index, edge] of wantedEdges.entries()) {
    const shape = newEdges.get(edge)
    if (!shape) continue
    const nextStanding = wantedEdges.slice(index + 1).find(candidate => matched.has(candidate))
    const at = nextStanding ? ordered.indexOf(matched.get(nextStanding)!.id) : ordered.length
    if (at < 0) refuse("a transition changed while revising; read the board again.")
    ordered.splice(at, 0, shape.id)
    edgeAdditions.push({ op: "add", shape, at })
  }
  const ops = [...edgeRemovals, ...nodeRemovals, ...replacements, ...nodeAdditions, ...edgeAdditions]
  if (ops.length > BOARD_MAX_OPS_PER_PATCH) refuse(`${ops.length} operations exceed the ${BOARD_MAX_OPS_PER_PATCH}-operation revision budget.`)
  if (board.shapes.length - summary.removed + summary.added > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  if (!finite(...nodeAdditions.flatMap(op => op.op === "add" && (op.shape.kind === "rect" || op.shape.kind === "ellipse" || op.shape.kind === "diamond")
    ? [op.shape.x, op.shape.y, op.shape.x + op.shape.w, op.shape.y + op.shape.h] : []))) refuse("layout coordinates overflow.")
  return { basedOnRevision: board.revision, patch: { ...destination, ops }, summary, unchanged: ops.length === 0,
    unsaid: [...read.unsaid, ...parsed.unsaid] }
}
