/* A strict stateDiagram lens. It accepts a whole diagram or refuses it by
 * construct before boardMermaid writes any native shape. */
import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_ID_CHARS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, BOARD_MAX_TEXT_CHARS } from "../../../boards/src/board-geometry"
import { MERMAID_HEADER_KEYWORDS } from "../../../boards/src/board-mermaid"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, boardTextColumns, fitBoxToText } from "../../../boards/src/board-text"
import { layeredLayout } from "./layered-layout"
import { occupiedBy } from "./occupied-space"
import { isVertical, selfLoopPoints, vacantExtent, type Destination, type Extent, type Point, type Shape } from "./mermaid-flowchart"
import type { Direction } from "./mermaid-reader"

export type StateKind = "state" | "start" | "end" | "choice" | "fork" | "join"
export type StateNode = { id: string; kind: StateKind; text?: string }
export type StateTransition = { from: string; to: string; text?: string; ordinal: number }
export type StateGraph = { direction: Direction; nodes: StateNode[]; edges: StateTransition[] }
export type StateInput = {
  destination: Destination
  board: BoardReadBoard
  namespace: string
  origin: Point
}

type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }>
type Arrow = Extract<Shape, { kind: "arrow" }>
type MutableNode = { id: string; kind: StateKind; label?: string; descriptions: string[] }
type Section = { direction: Direction; statements: string[] }
type Budget = { nodes: number; edges: number }

const refuse = (detail: string): never => { throw new Error(`State diagram: ${detail}`) }
const IDENTIFIER = /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/
const NAMESPACE = /^[A-Za-z][A-Za-z0-9_]{0,23}$/
const TOKEN = "[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*"
const END = `(?:\\[\\*\\]|${TOKEN})`
const TRANSITION = new RegExp(`^(${END})\\s*-->\\s*(${END})(?:\\s*:\\s*(.+))?$`)
const ALIAS = new RegExp(`^state\\s+"([^"]+)"\\s+as\\s+(${TOKEN})$`)
const STEREOTYPE = new RegExp(`^state\\s+(${TOKEN})\\s+<<([^>]+)>>$`)
const PLAIN_STATE = new RegExp(`^state\\s+(${TOKEN})$`)
const DESCRIPTION = new RegExp(`^(${TOKEN})\\s*:\\s*(.+)$`)
const DIRECTIONS: Record<string, Direction> = { TB: "TD", TD: "TD", BT: "BT", LR: "LR", RL: "RL" }
const MAX_SOURCE = 32_768
const MAX_STATES = 80
const MAX_TRANSITIONS = 120
const MAX_LINE = 120

const checkedId = (id: string): string => {
  if (!IDENTIFIER.test(id) || id.length > 64) refuse(`state ID "${id.slice(0, 32)}" must use letters, digits, underscores or single hyphens, at most 64 characters.`)
  return id
}
/** A single spellability rule for insertion and native readback. Semicolons
 * split statements and %% starts a comment, even inside several Mermaid
 * spellings, so neither can be kept as editable native text. */
export const checkStateLine = (line: string, name: string): string => {
  const text = line.trim()
  if (!text || text.length > MAX_LINE || /[\x00-\x1f\x7f;]/.test(text) || text.includes("%%"))
    refuse(`${name} must hold 1–${MAX_LINE} printable characters without semicolons or %% comment syntax.`)
  return text
}

/** The first %% outside quotes starts a comment, including after a statement. */
function withoutComment(line: string): { statement: string; comment?: string } {
  let quoted = false
  for (let at = 0; at < line.length - 1; at++) {
    if (line[at] === '"') quoted = !quoted
    if (!quoted && line.slice(at, at + 2) === "%%") {
      return { statement: line.slice(0, at).trim(), comment: line.slice(at).trim() }
    }
  }
  return { statement: line.trim() }
}

/** State syntax allows semicolon separated statements; quoted aliases keep theirs. */
function statementsOf(line: string): string[] {
  const statements: string[] = []
  let quoted = false, from = 0
  for (let at = 0; at < line.length; at++) {
    if (line[at] === '"') quoted = !quoted
    if (!quoted && line[at] === ";") { statements.push(line.slice(from, at).trim()); from = at + 1 }
  }
  statements.push(line.slice(from).trim())
  return statements.filter(Boolean)
}

function sections(source: string, unsaid: string[]): Section[] {
  if (!source || source.length > MAX_SOURCE) refuse(`source must hold 1–${MAX_SOURCE} characters.`)
  if (/^\s*---(?:\r?\n|\r)/.test(source)) refuse("front matter configuration cannot be preserved as native shapes; keep this source as a diagram.")
  const found: Section[] = []
  for (const line of source.split(/\r?\n|\r/)) {
    const trimmed = line.trim()
    if (line.includes("%%{")) refuse("Mermaid directive cannot be preserved as native shapes; keep this source as a diagram.")
    const { statement, comment } = withoutComment(line)
    if (comment) unsaid.push(`not drawn: the comment ${comment}`)
    for (const part of statementsOf(statement)) {
      if (/^stateDiagram(?:-v2)?$/.test(part)) { found.push({ direction: "TD", statements: [] }); continue }
      if (/^stateDiagram\b/.test(part)) refuse(`header "${part}" must be stateDiagram-v2 or stateDiagram alone.`)
      if (found.length === 0) refuse("start with stateDiagram-v2 or stateDiagram.")
      found[found.length - 1]!.statements.push(part)
    }
  }
  if (found.length === 0) refuse("start with stateDiagram-v2 or stateDiagram.")
  return found
}

function namedRefusal(statement: string): void {
  if (/^state\b.*\{/.test(statement) || statement === "}" || statement === "{") refuse(`composite state in "${statement}" needs a frame; keep this source as a diagram.`)
  if (statement === "--") refuse("concurrency separator -- inside a composite state cannot become native shapes.")
  if (/^note\b|^end\s+note\b/i.test(statement)) refuse(`note in "${statement}" cannot be preserved as native shapes.`)
  if (/^classDef\b/i.test(statement)) refuse(`classDef styling in "${statement}" cannot be preserved as native shapes.`)
  if (/^class\b/i.test(statement)) refuse(`class styling in "${statement}" cannot be preserved as native shapes.`)
  if (/^style\b/i.test(statement)) refuse(`style in "${statement}" cannot be preserved as native shapes.`)
  if (statement.includes(":::")) refuse(`inline style ::: in "${statement}" cannot be preserved as native shapes.`)
  if (/^accTitle\s*:/.test(statement)) refuse("accTitle metadata cannot be preserved as native shapes.")
  if (/^accDescr\s*:/.test(statement)) refuse("accDescr metadata cannot be preserved as native shapes.")
  if (/^title\s*:/.test(statement)) refuse("title metadata cannot be preserved as native shapes.")
  if (/^%%\{/.test(statement)) refuse("Mermaid directive cannot be preserved as native shapes.")
}

function parseSection(section: Section, budget: Budget): StateGraph {
  const nodes = new Map<string, MutableNode>()
  const edges: StateTransition[] = []
  const pairs = new Map<string, number>()
  let direction = section.direction
  let directionSeen = false
  const node = (id: string, kind: StateKind = "state"): MutableNode => {
    const previous = nodes.get(id)
    if (previous) {
      if (kind !== "state" && previous.kind !== "state" && previous.kind !== kind) refuse(`state ${id} has conflicting stereotypes.`)
      if (kind !== "state") previous.kind = kind
      return previous
    }
    if (++budget.nodes > MAX_STATES) refuse(`at most ${MAX_STATES} states are supported.`)
    const made = { id, kind, descriptions: [] }
    nodes.set(id, made)
    return made
  }
  for (const statement of section.statements) {
    namedRefusal(statement)
    const otherHeader = MERMAID_HEADER_KEYWORDS.find(keyword => keyword !== "stateDiagram" && keyword !== "stateDiagram-v2" && keyword.toLowerCase() === statement.toLowerCase())
    if (otherHeader !== undefined) refuse(`${otherHeader} is another Mermaid diagram header; insert it separately, or declare a literal state with "state ${otherHeader}".`)
    const directionMatch = /^direction\s+(\S+)$/.exec(statement)
    if (directionMatch) {
      if (directionSeen) refuse("only one direction statement is supported per state diagram.")
      const given = DIRECTIONS[directionMatch[1]!.toUpperCase()]
      if (!given) refuse(`unknown direction "${directionMatch[1]}"; write TB, BT, LR or RL.`)
      direction = given
      directionSeen = true
      continue
    }
    if (/^direction\b/.test(statement)) refuse(`direction "${statement}" must be TB, BT, LR or RL.`)
    const alias = ALIAS.exec(statement)
    if (alias) {
      const id = checkedId(alias[2]!)
      const label = checkStateLine(alias[1]!, `alias for ${id}`)
      const item = node(id)
      if (item.kind !== "state") refuse(`special state ${id} cannot have a text alias.`)
      if (item.label !== undefined && item.label !== label) refuse(`conflicting alias for state ${id}.`)
      item.label = label
      continue
    }
    const stereotype = STEREOTYPE.exec(statement)
    if (stereotype) {
      const id = checkedId(stereotype[1]!)
      const kind = stereotype[2]!
      if (kind !== "choice" && kind !== "fork" && kind !== "join") refuse(`stereotype <<${kind}>> is not supported; use <<choice>>, <<fork>> or <<join>>.`)
      const item = node(id, kind as "choice" | "fork" | "join")
      if (item.label || item.descriptions.length) refuse(`special state ${id} cannot have descriptive text.`)
      continue
    }
    const plain = PLAIN_STATE.exec(statement)
    if (plain) { node(checkedId(plain[1]!)); continue }
    const transition = TRANSITION.exec(statement)
    if (transition) {
      const from = transition[1] === "[*]" ? "@start" : checkedId(transition[1]!)
      const to = transition[2] === "[*]" ? "@end" : checkedId(transition[2]!)
      if (from === "@start" && to === "@end") refuse("a transition from [*] to [*] has no state to pass through.")
      node(from, from === "@start" ? "start" : "state")
      node(to, to === "@end" ? "end" : "state")
      const event = transition[3] === undefined ? undefined : checkStateLine(transition[3], "transition event")
      const pair = `${from}\0${to}`
      const ordinal = pairs.get(pair) ?? 0
      pairs.set(pair, ordinal + 1)
      edges.push({ from, to, ordinal, ...(event === undefined ? {} : { text: event }) })
      if (++budget.edges > MAX_TRANSITIONS) refuse(`at most ${MAX_TRANSITIONS} transitions are supported.`)
      continue
    }
    const description = DESCRIPTION.exec(statement)
    if (description) {
      const id = checkedId(description[1]!)
      const item = node(id)
      if (item.kind !== "state") refuse(`special state ${id} cannot have descriptive text.`)
      item.descriptions.push(checkStateLine(description[2]!, `description for ${id}`))
      continue
    }
    if (IDENTIFIER.test(statement)) { node(checkedId(statement)); continue }
    if (/^state\b/.test(statement)) refuse(`state declaration "${statement}" must be state ID, state "label" as ID, or state ID <<choice|fork|join>>.`)
    if (statement.includes("-->")) refuse(`transition "${statement}" must be A --> B or A --> B : event.`)
    refuse(`unsupported state statement "${statement}"; keep this source as a diagram.`)
  }
  if (nodes.size === 0) refuse("declare at least one state or transition.")
  return {
    direction,
    nodes: [...nodes.values()].map(item => {
      if (item.kind !== "state") return { id: item.id, kind: item.kind }
      const text = [item.label ?? item.id, ...item.descriptions].join("\n")
      if (text.length > BOARD_MAX_TEXT_CHARS) refuse(`state ${item.id} text exceeds ${BOARD_MAX_TEXT_CHARS} characters.`)
      return { id: item.id, kind: "state", text }
    }),
    edges,
  }
}

/** Parse every section before any shape is drawn. */
export function readStateDiagram(source: string): { graphs: StateGraph[]; unsaid: string[] } {
  const unsaid: string[] = []
  const budget = { nodes: 0, edges: 0 }
  return { graphs: sections(source, unsaid).map(section => parseSection(section, budget)), unsaid }
}

/** Type and special-node meaning are encoded in IDs; no sidecar stores them. */
export function stateNodeId(prefix: string, node: StateNode): string {
  if (node.kind === "start" || node.kind === "end") return `${prefix}:${node.kind}`
  return `${prefix}:${node.kind === "state" ? "node" : node.kind}:${node.id}`
}

/** Ordered pair plus ordinal: event renames keep the arrow identity. */
export function stateTransitionId(prefix: string, transition: StateTransition): string {
  const pair = `${transition.from}\0${transition.to}`
  let hash = 0xcbf29ce484222325n
  for (let at = 0; at < pair.length; at++) {
    hash ^= BigInt(pair.charCodeAt(at))
    hash = BigInt.asUintN(64, hash * 0x100000001b3n)
  }
  return `${prefix}:edge:${hash.toString(16).padStart(16, "0")}:${transition.ordinal}`
}

/** The original layout direction travels with every native identity. Cycles
 * can have identical geometry in opposite directions, so geometry cannot
 * recover this fact after source is discarded. */
export function stateDiagramPrefix(namespace: string, index: number, direction: Direction): string {
  return `${namespace}:${index}:state:${direction === "TD" ? "TB" : direction}`
}

const finite = (...values: number[]): boolean => values.every(Number.isFinite)
const RANK_GAP = 56, NODE_GAP = 48, COMPONENT_GAP = 96, BLOCK_GAP = 120
const BOX_MIN = { w: 96, h: 44 }

function sizeOf(node: StateNode, direction: Direction): { w: number; h: number } {
  if (node.kind === "start" || node.kind === "end") return { w: 20, h: 20 }
  if (node.kind === "choice") return { w: 44, h: 44 }
  if (node.kind === "fork" || node.kind === "join") return isVertical(direction) ? { w: 80, h: 12 } : { w: 12, h: 80 }
  const text = node.text!
  const line = Math.max(...text.split("\n").map(part => boardTextColumns(part))) * BOARD_LABEL_CHAR_PX
  const w = Math.max(BOX_MIN.w, Math.ceil(Math.min(line, 200 - 2 * BOARD_BOX_TEXT_INSET_PX)) + 2 * BOARD_BOX_TEXT_INSET_PX)
  const fitted = fitBoxToText({ id: node.id, kind: "rect", x: 0, y: 0, w, h: BOX_MIN.h, text })
  return { w: fitted.w, h: fitted.h }
}

const boxKind = (node: StateNode): Box["kind"] => node.kind === "choice" ? "diamond" : node.kind === "start" || node.kind === "end" ? "ellipse" : "rect"
const nodeKey = (node: StateNode): string => node.id

function layoutDiagram(graph: StateGraph, origin: Point, prefix: string, reserve: (id: string) => string): { shapes: Shape[]; extent: Extent } {
  const sizes = new Map(graph.nodes.map(node => [nodeKey(node), sizeOf(node, graph.direction)]))
  const placed = layeredLayout({
    ids: graph.nodes.map(nodeKey), edges: graph.edges,
    size: id => sizes.get(id)!, vertical: isVertical(graph.direction),
    reversed: graph.direction === "BT" || graph.direction === "RL",
    gaps: { rank: RANK_GAP, node: NODE_GAP, component: COMPONENT_GAP },
  })
  const boxes = new Map<string, Box>()
  for (const node of graph.nodes) {
    const size = sizes.get(node.id)!
    const at = placed.at.get(node.id)!
    const x = origin.x + at.x, y = origin.y + at.y
    if (!finite(x, y, x + size.w, y + size.h)) refuse("layout coordinates overflow.")
    boxes.set(node.id, { id: reserve(stateNodeId(prefix, node)), kind: boxKind(node), x, y, ...size,
      ...(node.text === undefined ? {} : { text: node.text }) })
  }
  const arrows: Arrow[] = []
  const bends: Point[] = []
  for (const edge of graph.edges) {
    const from = boxes.get(edge.from)!, to = boxes.get(edge.to)!
    const loop = edge.from === edge.to
    const points = loop ? selfLoopPoints(from) : undefined
    if (points) bends.push(...points)
    arrows.push({ id: reserve(stateTransitionId(prefix, edge)), kind: "arrow", from: from.id, to: to.id,
      route: loop ? "hand" : "auto", ...(points ? { points } : {}), ...(edge.text ? { text: edge.text } : {}) })
  }
  const bounds = [...boxes.values()].flatMap(box => boardShapeBounds(box) ?? [])
  const xs = [...bounds.flatMap(bound => [bound.x0, bound.x1]), ...bends.map(point => point.x)]
  const ys = [...bounds.flatMap(bound => [bound.y0, bound.y1]), ...bends.map(point => point.y)]
  const x = Math.min(...xs), y = Math.min(...ys)
  return { shapes: [...boxes.values(), ...arrows], extent: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } }
}

function reserveOver(taken: readonly string[]): (id: string) => string {
  const ids = new Set(taken)
  return id => {
    if (id.length > BOARD_MAX_ID_CHARS) refuse(`shape ID ${id} exceeds ${BOARD_MAX_ID_CHARS} characters; shorten the namespace or state ID.`)
    if (ids.has(id)) refuse(`shape ID collision: ${id}; choose another namespace.`)
    ids.add(id)
    return id
  }
}

const cover = (a: Extent, b: Extent): Extent => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/** Plan additions for every state diagram in one atomic board.patch. */
export function mermaidState(source: string, input: StateInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point; unsaid: string[]
} {
  const board = input.board
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  const { destination, namespace, origin } = input
  const owner = "station" in destination ? destination.station : destination.session
  if ((destination.station !== undefined) === (destination.session !== undefined) || !owner || !destination.board || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse(`select exactly one station or session and a board ID of 1–${BOARD_MAX_ID_CHARS} characters.`)
  }
  if (!NAMESPACE.test(namespace)) refuse("namespace must start with a letter and hold at most 24 letters, digits or underscores.")
  if (!finite(origin.x, origin.y)) refuse("origin must be finite.")
  const { graphs, unsaid } = readStateDiagram(source)
  const drawn = graphs.reduce((count, graph) => count + graph.nodes.length + graph.edges.length, 0)
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`insertion would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch.`)
  if (board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const reserve = reserveOver(board.shapes.map(shape => shape.id))
  const occupied = occupiedBy(board.shapes)
  const shapes: Shape[] = []
  let at = { ...origin }
  let firstOrigin = { ...origin }
  let extent: Extent | undefined
  for (const [index, graph] of graphs.entries()) {
    const laid = layoutDiagram(graph, at, stateDiagramPrefix(namespace, index, graph.direction), reserve)
    const clear = vacantExtent(laid.extent, occupied, graph.direction)
    const dx = clear.x - laid.extent.x, dy = clear.y - laid.extent.y
    for (const shape of laid.shapes) {
      if (shape.kind === "arrow") shapes.push({ ...shape, ...(shape.points ? { points: shape.points.map(point => ({ x: point.x + dx, y: point.y + dy })) } : {}) })
      else if (shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond") shapes.push({ ...shape, x: shape.x + dx, y: shape.y + dy })
    }
    occupied.push(clear)
    at = { x: at.x + dx, y: at.y + dy }
    if (index === 0) firstOrigin = at
    extent = extent ? cover(extent, clear) : clear
    at = isVertical(graph.direction) ? { x: at.x, y: clear.y + clear.h + BLOCK_GAP } : { x: clear.x + clear.w + BLOCK_GAP, y: at.y }
  }
  return { basedOnRevision: board.revision, patch: { ...destination, ops: shapes.map((shape): BoardOp => ({ op: "add", shape })) },
    extent: extent!, origin: firstOrigin, unsaid }
}
