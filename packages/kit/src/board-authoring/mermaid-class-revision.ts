import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, type BoardShape, type BoardLineHead } from "../../../boards/src/board-geometry"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { identifier, selfLoopPoints, type Destination } from "./mermaid-flowchart"
import { vacantExtent } from "./drawing-guards"
import { classRelationKey, mermaidClass } from "./mermaid-class"
import { classCardinality, isClassMember, readClassDiagram } from "./mermaid-class-reader"
import { occupiedBy } from "./occupied-space"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Box = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }> & { kind: "rect" }
type Arrow = Extract<BoardShape, { kind: "arrow" }>
type ClassDirection = "TB" | "BT" | "LR" | "RL"
type Drawn = { direction: ClassDirection; nodes: Map<string, Box>; arrows: Map<string, Arrow> }
type ClassRevisionInput = { destination: Destination; board: BoardReadBoard; namespace: string }
export type ClassRevisionSummary = { added: number; removed: number; changed: number; kept: number }

const refuse = (detail: string): never => { throw new Error(`Class diagram: ${detail}`) }
const NAME = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*$/u
const finite = (...values: number[]) => values.every(Number.isFinite)
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
const NODE_ROOT = (namespace: string) => `${namespace}:0:class:`
const NODE_PREFIX = (namespace: string, direction: ClassDirection) => `${NODE_ROOT(namespace)}${direction}:`
const RELATION_PREFIX = (namespace: string) => `${namespace}:0:relation:`

/** The class ID supplies its name. Every other visual line must be writable
 * by the class grammar, or the lens names the box and yields to board.patch. */
const classDeclaration = (id: string, text: string, shapeId = id): string => {
  const [title, ...rest] = text.split("\n")
  if (!title || /["\r\n]/u.test(title)) refuse(`${shapeId} has an unspellable class title; change it with board.patch.`)
  const generic = title.startsWith(`${id}~`) && title.endsWith("~") && title.length > id.length + 2
  const head = generic ? `class ${title}` : title === id ? `class ${id}` : `class ${id}["${title}"]`
  const [first, ...tail] = rest
  const annotation = first?.startsWith("<<") ? first : undefined
  const members = annotation === undefined ? rest : tail
  if (members.some(line => !isClassMember(line))) refuse(`${shapeId} has a box line that is not a member; change it with board.patch.`)
  const body = [...(annotation === undefined ? [] : [annotation]), ...members]
  const source = body.length === 0 ? head : `${head} {\n${body.map(line => `    ${line}`).join("\n")}\n  }`
  try { readClassDiagram(`classDiagram\n  ${source}`) }
  catch (error) { refuse(`${shapeId} cannot be written from its box: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
  return source
}

/** An arrow's visible text has one canonical parse. Documented cardinality
 * tokens at its edges become quotes; the untouched middle becomes its label.
 * Re-parsing yields the same native arrow text, including when a hand label
 * happens to begin or end with a cardinality token. */
const relationText = (text: string | undefined): { left?: string; label?: string; right?: string } => {
  if (text === undefined) return {}
  if (text.length === 0 || /[\r\n"\x00-\x1f\x7f]/u.test(text)) refuse(`relation text is not writable; change it with board.patch.`)
  let remaining = text
  let left: string | undefined, right: string | undefined
  const leading = /^(\S+)\s+(.+)$/u.exec(remaining)
  if (leading && classCardinality.test(leading[1]!)) { left = leading[1]; remaining = leading[2]! }
  if (left !== undefined && classCardinality.test(remaining)) { right = remaining; remaining = "" }
  else {
    const trailing = /^(.+)\s+(\S+)$/u.exec(remaining)
    if (trailing && classCardinality.test(trailing[2]!)) { remaining = trailing[1]!; right = trailing[2] }
  }
  return { ...(left === undefined ? {} : { left }), ...(remaining === "" ? {} : { label: remaining }), ...(right === undefined ? {} : { right }) }
}

const LEFT: Record<BoardLineHead, string> = { none: "", arrow: "<", triangle: "<|", diamond: "o", "filled-diamond": "*" }
const RIGHT: Record<BoardLineHead, string> = { none: "", arrow: ">", triangle: "|>", diamond: "o", "filled-diamond": "*" }

function drawingOf(board: FullBoard, namespace: string): Drawn {
  const nodes = new Map<string, Box>()
  const arrows = new Map<string, Arrow>()
  const pending: Arrow[] = []
  const nodeRoot = NODE_ROOT(namespace), relationPrefix = RELATION_PREFIX(namespace)
  let direction: ClassDirection | undefined
  for (const shape of board.shapes) {
    if (!shape.id.startsWith(`${namespace}:`)) continue
    if (shape.id.startsWith(nodeRoot) && shape.kind === "rect") {
      const identity = /^(TB|BT|LR|RL):(.+)$/u.exec(shape.id.slice(nodeRoot.length))
      if (identity === null) refuse(`${shape.id} has no recoverable class layout direction; change it with board.patch.`)
      const id = identity![2]!, written = identity![1]! as ClassDirection
      if (direction !== undefined && direction !== written)
        refuse(`${shape.id} disagrees with the other class directions under ${namespace}; change it with board.patch.`)
      direction = written
      if (!NAME.test(id) || nodes.has(id)) refuse(`${shape.id} has no unique class identity; change it with board.patch.`)
      if (shape.text === undefined) refuse(`${shape.id} has no class text; change it with board.patch.`)
      classDeclaration(id, shape.text!, shape.id)
      nodes.set(id, shape as Box)
    } else if (shape.id.startsWith(relationPrefix) && shape.kind === "arrow") pending.push(shape)
    else refuse(`${shape.id} is not a native class shape; change it with board.patch.`)
  }
  if (nodes.size === 0 || direction === undefined) refuse(`nothing is drawn under ${namespace}; insert a classDiagram first.`)
  const nodePrefix = NODE_PREFIX(namespace, direction!)
  for (const shape of pending) {
    const from = typeof shape.from === "string" ? shape.from : ""
    const to = typeof shape.to === "string" ? shape.to : ""
    if (!from.startsWith(nodePrefix) || !to.startsWith(nodePrefix))
      refuse(`${shape.id} does not join two classes in its namespace; change it with board.patch.`)
    const a = from.slice(nodePrefix.length), b = to.slice(nodePrefix.length)
    if (!nodes.has(a) || !nodes.has(b)) refuse(`${shape.id} points outside its class diagram; change it with board.patch.`)
    const match = /:([a-f0-9]{16}):(0|[1-9]\d*)$/u.exec(shape.id)
    if (!match || !Number.isSafeInteger(Number(match[2])) || shape.id !== `${relationPrefix}${classRelationKey(a, b, Number(match[2]))}`)
      refuse(`${shape.id} has no relation key for its ordered class pair; change it with board.patch.`)
    if (arrows.has(shape.id)) refuse(`${shape.id} repeats a class relation; change it with board.patch.`)
    const written = relationSource(shape, namespace, direction!)
    try { readClassDiagram(`classDiagram\n${written}`) }
    catch (error) { refuse(`${shape.id} cannot be written as a class relation: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
    arrows.set(shape.id, shape)
  }
  return { direction: direction!, nodes, arrows }
}

function relationSource(shape: Arrow, namespace: string, direction: ClassDirection): string {
  const prefix = NODE_PREFIX(namespace, direction)
  const from = (shape.from as string).slice(prefix.length), to = (shape.to as string).slice(prefix.length)
  const heads = lineHeadsOf(shape)
  const marker = `${LEFT[heads.from]}${shape.dash ? ".." : "--"}${RIGHT[heads.to]}`
  let parts: { left?: string; label?: string; right?: string } = {}
  try { parts = relationText(shape.text) }
  catch (error) { refuse(`${shape.id} has an unspellable relation label: ${error instanceof Error ? error.message : String(error)}`) }
  return `${from}${parts.left === undefined ? "" : ` "${parts.left}"`} ${marker}${parts.right === undefined ? "" : ` "${parts.right}"`} ${to}${parts.label === undefined ? "" : ` : ${parts.label}`}`
}

/** Read the actual shapes, not an insertion snapshot, as canonical source. */
export function classSource(board: BoardReadBoard, namespace: string): { source: string; unsaid: string[] } {
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const drawn = drawingOf(board, namespace)
  const lines = ["classDiagram", `  direction ${drawn.direction}`]
  const unsaid: string[] = []
  for (const [id, box] of drawn.nodes) {
    lines.push(...classDeclaration(id, box.text!, box.id).split("\n").map(line => `  ${line}`))
    if (box.color !== undefined) unsaid.push(`${id} is ${box.color}`)
    if (box.link !== undefined) unsaid.push(`${id} is linked to session ${box.link.session}`)
  }
  for (const shape of drawn.arrows.values()) {
    const from = (shape.from as string).slice(NODE_PREFIX(namespace, drawn.direction).length)
    const to = (shape.to as string).slice(NODE_PREFIX(namespace, drawn.direction).length)
    lines.push(`  ${relationSource(shape, namespace, drawn.direction)}`)
    if (shape.color !== undefined) unsaid.push(`${from} to ${to} is ${shape.color}`)
    if (shape.link !== undefined) unsaid.push(`${from} to ${to} is linked to session ${shape.link.session}`)
    if (shape.route === "hand" && (from !== to || JSON.stringify(shape.points) !== JSON.stringify(selfLoopPoints(drawn.nodes.get(from)!))))
      unsaid.push(`${from} to ${to} is routed by hand`)
  }
  const source = lines.join("\n")
  const original = mermaidClass(source, {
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
      if (fresh !== undefined && (box.x !== fresh.x + dx || box.y !== fresh.y + dy)) unsaid.push(`${id} was moved to (${box.x}, ${box.y})`)
      if (fresh !== undefined && (box.w !== fresh.w || box.h !== fresh.h)) unsaid.push(`${id} was sized by hand to ${box.w} × ${box.h}`)
    }
  }
  return { source, unsaid }
}

/** The source diff changes only semantic text/ends/dash. Surviving shapes
 * retain all hand geometry, colour, links and route points. */
export function reviseClass(source: string, input: ClassRevisionInput): {
  basedOnRevision: number; patch: BoardPatchInput; summary: ClassRevisionSummary; unchanged: boolean; unsaid: string[]
} {
  const { board, destination, namespace } = input
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const current = drawingOf(board, namespace)
  const read = classSource(board, namespace)
  const parsed = readClassDiagram(source)
  const fresh = mermaidClass(source, {
    destination, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 },
  }).patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  const wantedNodes = new Map(fresh.filter((shape): shape is Box => shape.kind === "rect").map(shape => [shape.id, shape]))
  const wantedArrows = new Map(fresh.filter((shape): shape is Arrow => shape.kind === "arrow").map(shape => [shape.id, shape]))
  const oldNodes = new Map([...current.nodes.values()].map(shape => [shape.id, shape]))
  const oldArrows = current.arrows
  const summary: ClassRevisionSummary = { added: 0, removed: 0, changed: 0, kept: 0 }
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
  const placed = new Map<string, Box>()
  for (const [id, box] of wantedNodes) {
    const old = oldNodes.get(id)
    if (old !== undefined) {
      placed.set(id, old)
      if (old.text === box.text) summary.kept++
      else { replacements.push({ op: "replace", shape: { ...old, text: box.text } }); summary.changed++ }
    } else {
      const desired = { ...box, x: box.x + shift.x, y: box.y + shift.y }
      const clear = vacantExtent(desired, obstacles, parsed.graphs[0]!.direction, refuse)
      obstacles.push(clear)
      placed.set(id, clear)
      additions.push({ op: "add", shape: clear })
      summary.added++
    }
  }
  const pairOf = (edge: Arrow) => `${edge.from}\u0000${edge.to}`
  const oldByPair = new Map<string, Arrow[]>()
  for (const edge of oldArrows.values()) oldByPair.set(pairOf(edge), [...(oldByPair.get(pairOf(edge)) ?? []), edge])
  const wantedByPair = new Map<string, Arrow[]>()
  for (const edge of wantedArrows.values()) wantedByPair.set(pairOf(edge), [...(wantedByPair.get(pairOf(edge)) ?? []), edge])
  const signature = (edge: Arrow) => JSON.stringify([edge.text, ...Object.values(lineHeadsOf(edge)), edge.dash === true])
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
      const [fromOld, fromWanted] = anchors[at - 1]!, [toOld, toWanted] = anchors[at]!
      const relabels = Math.min(toOld - fromOld - 1, toWanted - fromWanted - 1)
      for (let offset = 1; offset <= relabels; offset++) matched.set(after[fromWanted + offset]!, before[fromOld + offset]!)
      if (toOld < before.length) matched.set(after[toWanted]!, before[toOld]!)
    }
  }
  const used = new Set([...matched.values()].map(edge => edge.id))
  const reserved = new Set(board.shapes.filter(shape => !oldArrows.has(shape.id) || used.has(shape.id)).map(shape => shape.id))
  const newArrows = new Map<Arrow, Arrow>()
  for (const edge of wantedArrows.values()) {
    const old = matched.get(edge)
    if (old !== undefined) {
      if (old.from !== edge.from || old.to !== edge.to) refuse(`${old.id} changed its relation identity; change it with board.patch.`)
      if (signature(old) === signature(edge)) summary.kept++
      else {
        const { text: _text, dash: _dash, fromHead: _from, toHead: _to, ...rest } = old
        replacements.push({ op: "replace", shape: { ...rest, ...(edge.text === undefined ? {} : { text: edge.text }),
          fromHead: edge.fromHead, toHead: edge.toHead, ...(edge.dash ? { dash: true as const } : {}) } })
        summary.changed++
      }
    } else {
      const prefix = edge.id.slice(0, edge.id.lastIndexOf(":") + 1)
      let ordinal = 0
      while (reserved.has(`${prefix}${ordinal}`)) ordinal++
      const nextId = `${prefix}${ordinal}`
      reserved.add(nextId)
      const shape = edge.from === edge.to ? { ...edge, id: nextId, points: selfLoopPoints(placed.get(edge.from as string)!), route: "hand" as const } : { ...edge, id: nextId }
      newArrows.set(edge, shape)
      summary.added++
    }
  }
  for (const [id] of oldArrows) if (!used.has(id)) remove(edgeRemovals, id)
  const removed = new Set([...edgeRemovals, ...nodeRemovals].flatMap(op => op.op === "remove" ? [op.id] : []))
  const ordered = board.shapes.filter(shape => !removed.has(shape.id)).map(shape => shape.id)
  for (const op of additions) if (op.op === "add") ordered.push(op.shape.id)
  const edgeAdditions: BoardOp[] = []
  const wantedOrder = [...wantedArrows.values()]
  for (const [index, edge] of wantedOrder.entries()) {
    const shape = newArrows.get(edge)
    if (shape === undefined) continue
    const nextStanding = wantedOrder.slice(index + 1).find(candidate => matched.has(candidate))
    const at = nextStanding === undefined ? ordered.length : ordered.indexOf(matched.get(nextStanding)!.id)
    if (at < 0) refuse("a relation changed while revising; read the board again.")
    ordered.splice(at, 0, shape.id)
    edgeAdditions.push({ op: "add", shape, at })
  }
  const ops = [...edgeRemovals, ...nodeRemovals, ...replacements, ...additions, ...edgeAdditions]
  if (ops.length > BOARD_MAX_OPS_PER_PATCH) refuse(`${ops.length} operations exceed the ${BOARD_MAX_OPS_PER_PATCH}-operation revision budget.`)
  if (board.shapes.length - summary.removed + summary.added > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  if (!finite(...additions.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape.x, op.shape.y, op.shape.x + op.shape.w, op.shape.y + op.shape.h] : [])))
    refuse("layout coordinates overflow.")
  return { basedOnRevision: board.revision, patch: { ...destination, ops }, summary, unchanged: ops.length === 0, unsaid: [...read.unsaid, ...parsed.unsaid] }
}
