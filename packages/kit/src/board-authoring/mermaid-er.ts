import type { BoardOp, BoardPatchInput } from "../../../tend/src/handle"
import {
  BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, BOARD_MAX_TEXT_CHARS,
} from "../../../boards/src/board-geometry"
import { MERMAID_HEADER_KEYWORDS } from "../../../boards/src/board-mermaid"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, boardTextColumns, fitBoxToText } from "../../../boards/src/board-text"
import { occupiedBy } from "./occupied-space"
import {
  checkDestination, COMPONENT_GAP, identifier, isVertical, NODE_GAP, RANK_GAP,
  reserverOver, selfLoopPoints, vacantExtent,
  type Box, type Extent, type FlowchartInput, type Point, type Shape,
} from "./mermaid-flowchart"
import { statementsOf, type Direction, type Graph } from "./mermaid-reader"
import { layeredLayout, rankNodes } from "./layered-layout"

/** The subset of Mermaid ER that has a lossless native box-and-relationship meaning. */
export type ErEntity = { id: string; label: string; attributes: string[] }
export type ErRelationship = {
  from: string; to: string; first: string; second: string; label: string; dash: boolean
}
export type ErGraph = { direction: Direction; entities: ErEntity[]; relationships: ErRelationship[] }
export type ErRead = { graph: ErGraph; unsaid: string[] }
export type ErInput = FlowchartInput

const refuse = (detail: string): never => { throw new Error(`ER diagram: ${detail}`) }
/** Shared geometry helpers speak Flowchart; an ER refusal should name ER. */
const reuse = <T>(work: () => T): T => {
  try { return work() }
  catch (error) {
    if (error instanceof Error && error.message.startsWith("Flowchart: ")) refuse(error.message.slice("Flowchart: ".length))
    throw error
  }
}
const CONTROL = /[\x00-\x1f\x7f]/
const MARKDOWN = /[`*<>]|__|_[^_]+_/
const NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u
const ATTRIBUTE_TYPE = /^[A-Za-z][A-Za-z0-9_\-[\]()]*\??$/
const ATTRIBUTE_NAME = /^\*?[A-Za-z][A-Za-z0-9_\-[\]()]*$/
const MAX_SOURCE = 32_768
const MAX_ENTITIES = 80
const MAX_LABEL = 120
const DIRECTIONS: Record<string, Direction> = { TB: "TD", BT: "BT", LR: "LR", RL: "RL" }

const cardinality = {
  "|o": "0..1", "o|": "0..1", "||": "1", "}o": "0..*", "o{": "0..*", "}|": "1..*", "|{": "1..*",
  "one or zero": "0..1", "zero or one": "0..1", "only one": "1", "1": "1",
  "zero or more": "0..*", "zero or many": "0..*", "many(0)": "0..*", "0+": "0..*",
  "one or more": "1..*", "one or many": "1..*", "many(1)": "1..*", "1+": "1..*",
} as const
const LEFT_SYMBOLS = ["|o", "||", "}o", "}|"] as const
const RIGHT_SYMBOLS = ["o|", "||", "o{", "|{"] as const
const CARD_ALIASES = Object.keys(cardinality)
  .filter(key => ![...LEFT_SYMBOLS, ...RIGHT_SYMBOLS, "1"].includes(key))
  .sort((a, b) => b.length - a.length)

const checkedLabel = (label: string, what: string, markdown = true): string => {
  if (label.length === 0 || label.length > MAX_LABEL || CONTROL.test(label)) refuse(`${what} must hold 1–${MAX_LABEL} visible characters.`)
  if (markdown && MARKDOWN.test(label)) refuse(`Markdown-formatted ${what} cannot become native text; use plain text.`)
  return label
}

/** A `%%` starts a comment only outside a quoted alias, attribute comment or relationship label. */
function withoutComment(line: string): { body: string; comment?: string } {
  let quoted = false
  for (let at = 0; at < line.length - 1; at++) {
    if (line[at] === '"') quoted = !quoted
    if (!quoted && line.slice(at, at + 2) === "%%") return { body: line.slice(0, at), comment: line.slice(at).trim() }
  }
  return { body: line }
}

type EntityToken = { id: string; label: string; aliased: boolean; rest: string }
/** Read one ER entity, including its optional display alias. */
function entityAt(input: string): EntityToken {
  const source = input.trimStart()
  let id: string
  let at = 0
  if (source[0] === '"') {
    const close = source.indexOf('"', 1)
    if (close < 0) refuse(`entity name in "${source}" has no closing quote.`)
    id = source.slice(1, close)
    at = close + 1
  } else {
    const match = /^[^\s\[\]{}:;"\p{C}]+/u.exec(source)
    if (match === null) return refuse(`expected an entity in "${source}"; write CUSTOMER or c["Customer Account"].`)
    id = match[0]
    at = id.length
    if (!NAME.test(id)) refuse(`entity "${id}" is not a plain name; quote a name with spaces or use letters, numbers, _ and -.`)
  }
  // An unquoted entity ID is identity, not formatted display text: underscores
  // in LINE_ITEM_CODE are legal even when two could resemble _emphasis_.
  checkedLabel(id, "entity name", source[0] === '"')
  let label = id
  let aliased = false
  if (source[at] === "[") {
    const close = source.indexOf("]", at + 1)
    if (close < 0) refuse(`entity alias in "${source}" has no closing ].`)
    const inside = source.slice(at + 1, close).trim()
    if (inside.startsWith('"')) {
      if (!/^"[^\"]+"$/.test(inside)) refuse(`quoted entity alias in "${source}" is incomplete; write a["Customer Account"].`)
      label = inside.slice(1, -1)
    } else {
      if (!NAME.test(inside)) refuse(`entity alias "${inside}" needs quotes; write a["Customer Account"].`)
      label = inside
    }
    checkedLabel(label, "entity alias")
    aliased = true
    at = close + 1
  }
  return { id, label, aliased, rest: source.slice(at) }
}

const startsWord = (source: string, word: string): boolean =>
  source.toLowerCase().startsWith(word) && (source.length === word.length || /\s/.test(source[word.length]!))

function cardAt(source: string, side: "left" | "right"): { value: string; rest: string } {
  const text = source.trimStart()
  for (const token of side === "left" ? LEFT_SYMBOLS : RIGHT_SYMBOLS) {
    if (text.startsWith(token)) return { value: cardinality[token], rest: text.slice(token.length) }
  }
  for (const alias of CARD_ALIASES) {
    if (startsWord(text, alias)) return { value: cardinality[alias as keyof typeof cardinality], rest: text.slice(alias.length) }
  }
  if (startsWord(text, "1")) return { value: "1", rest: text.slice(1) }
  return refuse(`unknown ${side} cardinality in "${source.trim()}"; write ||, |o, }o, }| or their word aliases.`)
}

function relationAt(source: string): { dash: boolean; rest: string } {
  const text = source.trimStart()
  if (text.startsWith("--")) return { dash: false, rest: text.slice(2) }
  if (text.startsWith("..")) return { dash: true, rest: text.slice(2) }
  if (startsWord(text, "optionally to")) return { dash: true, rest: text.slice("optionally to".length) }
  if (startsWord(text, "to")) return { dash: false, rest: text.slice(2) }
  return refuse(`unknown relationship in "${source.trim()}"; write --, .., to or optionally to.`)
}

function relationshipLabel(source: string): string {
  const text = source.trim()
  if (text.startsWith('"')) {
    if (!/^"[^\"]+"$/.test(text)) refuse(`relationship label "${text}" must end with one quote.`)
    return checkedLabel(text.slice(1, -1), "relationship label")
  }
  if (text.includes('"')) refuse(`relationship label "${text}" needs balanced quotes.`)
  return checkedLabel(text, "relationship label")
}

function attributeOf(source: string): string {
  const text = source.trim()
  const fields = /^(\S+)\s+(\S+)(?:\s+(.+))?$/.exec(text)
  if (fields === null || !ATTRIBUTE_TYPE.test(fields[1]!) || !ATTRIBUTE_NAME.test(fields[2]!))
    return refuse(`attribute "${text}" must read type name, with optional PK, FK or UK and a quoted comment.`)
  let tail = fields[3] ?? ""
  const comment = /(?:^|\s)"([^\"]*)"$/.exec(tail)
  if (comment !== null) {
    checkedLabel(comment[1]!, "attribute comment")
    tail = tail.slice(0, comment.index).trim()
  }
  if (tail !== "" && !/^(?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*$/.test(tail))
    refuse(`attribute "${text}" has unsupported keys or a malformed comment; write PK, FK or UK, then one quoted comment.`)
  if (text.length > BOARD_MAX_TEXT_CHARS) refuse(`attribute "${text.slice(0, 40)}" is too long for a native box.`)
  return text
}

/** Parse the whole ER source before any board shape is planned. */
export function readEr(source: string): ErRead {
  if (source.length > MAX_SOURCE) refuse(`source exceeds ${MAX_SOURCE} characters.`)
  // A later unsupported semantic line must win over an earlier syntax detail:
  // Mermaid's documented style example has unspaced relationship markers,
  // but the refusal should still name styling as the construct being lost.
  let inAttributes = false
  for (const raw of source.split(/\r?\n|\r/)) {
    const body = withoutComment(raw).body.trim()
    if (inAttributes) { if (body === "}") inAttributes = false; continue }
    for (const statement of statementsOf(body)) {
      if (/^(?:style|classDef|class)\b|:::/.test(statement)) refuse("styling cannot become native ER shapes; use board.patch after insertion.")
      if (/^subgraph\b|^end$/i.test(statement)) refuse("subgraph cannot become native ER boxes until frames are supported.")
      if (/\{\s*$/.test(statement)) inAttributes = true
    }
  }
  const entities = new Map<string, ErEntity & { aliasWasSet: boolean; blockWasSet: boolean }>()
  const relationships: ErRelationship[] = []
  const unsaid: string[] = []
  let header = false
  let direction: Direction = "TD"
  let directionWasSet = false
  let block: ErEntity | null = null
  const put = (token: EntityToken): ErEntity => {
    const standing = entities.get(token.id)
    if (standing !== undefined) {
      if (token.aliased && standing.aliasWasSet && standing.label !== token.label) refuse(`entity ${token.id} has conflicting aliases.`)
      if (token.aliased) { standing.label = token.label; standing.aliasWasSet = true }
      return standing
    }
    if (entities.size >= MAX_ENTITIES) refuse(`at most ${MAX_ENTITIES} entities can be converted at once.`)
    const entity = { id: token.id, label: token.label, attributes: [], aliasWasSet: token.aliased, blockWasSet: false }
    entities.set(token.id, entity)
    return entity
  }
  for (const raw of source.split(/\r?\n|\r/)) {
    if (raw.trimStart().startsWith("%%{")) refuse("init configuration cannot become native shapes; remove %%{init}%%.")
    const { body, comment } = withoutComment(raw)
    if (comment !== undefined) unsaid.push(`not drawn: the comment ${comment}`)
    for (const statement of statementsOf(body.trim())) {
      if (!header) {
        if (statement === "erDiagram") { header = true; continue }
        if (statement === "---") refuse("front matter configuration cannot become native shapes; remove the --- block.")
        refuse(`start with erDiagram; "${statement}" is not its header.`)
      }
      if (block !== null) {
        if (statement === "}") { block = null; continue }
        if (statement.includes("}")) refuse(`attribute block for ${block.id} must close with } on its own line.`)
        block.attributes.push(attributeOf(statement))
        if ([block.label, ...block.attributes].join("\n").length > BOARD_MAX_TEXT_CHARS) refuse(`entity ${block.id} exceeds ${BOARD_MAX_TEXT_CHARS} native text characters.`)
        continue
      }
      if (/^erDiagram\b/.test(statement)) refuse("a source has one erDiagram header; insert another diagram separately.")
      const otherHeader = MERMAID_HEADER_KEYWORDS.find(keyword => keyword !== "erDiagram" && keyword.toLowerCase() === statement.toLowerCase())
      if (otherHeader !== undefined) refuse(`${otherHeader} is another Mermaid diagram header; insert that type separately, or quote it as an ER entity name.`)
      if (/^subgraph\b|^end$/i.test(statement)) refuse("subgraph cannot become native ER boxes until frames are supported.")
      if (/^(?:style|classDef|class)\b|:::/.test(statement)) refuse("styling cannot become native ER shapes; use board.patch after insertion.")
      if (/^(?:accTitle|accDescr)\b/.test(statement)) refuse("accessibility configuration cannot become native ER shapes.")
      if (/^direction\b/.test(statement)) {
        const match = /^direction\s+(TB|BT|LR|RL)$/.exec(statement)
        if (match === null || directionWasSet) return refuse(`direction "${statement}" is unsupported; write one direction TB, BT, LR or RL.`)
        direction = DIRECTIONS[match[1]!]!
        directionWasSet = true
        continue
      }
      const left = entityAt(statement)
      const remaining = left.rest.trimStart()
      if (remaining === "") { put(left); continue }
      if (remaining === "{") {
        const entity = put(left)
        const owned = entities.get(entity.id)!
        if (owned.blockWasSet) refuse(`entity ${entity.id} repeats its attribute block.`)
        owned.blockWasSet = true
        block = entity
        continue
      }
      if (remaining.startsWith("{")) refuse(`attribute block for ${left.id} must open with { alone and close with } alone.`)
      const first = cardAt(remaining, "left")
      const relation = relationAt(first.rest)
      const second = cardAt(relation.rest, "right")
      const right = entityAt(second.rest)
      const labelPart = /^\s*:\s*(.*)$/.exec(right.rest)
      if (labelPart === null) return refuse(`relationship "${statement}" needs : label after the second entity.`)
      const label = relationshipLabel(labelPart[1]!)
      put(left)
      put(right)
      relationships.push({ from: left.id, to: right.id, first: first.value, second: second.value, label, dash: relation.dash })
    }
  }
  if (!header) refuse("start with erDiagram.")
  if (block !== null) refuse(`attribute block for ${block.id} has no closing }.`)
  if (entities.size === 0) refuse("add at least one entity to erDiagram.")
  return { graph: { direction, entities: [...entities.values()].map(({ id, label, attributes }) => ({ id, label, attributes })), relationships }, unsaid }
}

const finite = (...values: number[]) => values.every(Number.isFinite)
const encoded = (name: string): string => encodeURIComponent(name)
/** A stable pair key; a hash collision is refused by the ordinary ID reservation. */
export const erPairKey = (from: string, to: string): string => {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(`${from}\u0000${to}`)) hash = (hash ^ BigInt(byte)) * 0x100000001b3n & 0xffffffffffffffffn
  return hash.toString(16).padStart(16, "0")
}

/** ER attributes are records, not prose: each source attribute keeps one
 *  visual line. Use the same layered ranks and gaps as flowcharts, with a
 *  width measured from the longest complete record rather than the prose cap. */
function layoutErBoxes(graph: Graph, origin: Point, nodeId: (id: string) => string, reserve: (id: string) => string): Map<string, Box> {
  const ids = graph.nodes.map(node => node.id)
  const sizes = new Map(graph.nodes.map(node => {
    const columns = Math.max(...node.text.split("\n").map(boardTextColumns))
    const w = Math.max(96, columns * BOARD_LABEL_CHAR_PX + 2 * BOARD_BOX_TEXT_INSET_PX)
    const fitted = fitBoxToText({ id: node.id, kind: "rect", x: 0, y: 0, w, h: 44, text: node.text })
    return [node.id, { w: fitted.w, h: fitted.h }] as [string, { w: number; h: number }]
  }))
  const { rank } = rankNodes(ids, graph.edges)
  const rankHeight = new Map<number, number>()
  for (const [id, size] of sizes) rankHeight.set(rank.get(id)!, Math.max(rankHeight.get(rank.get(id)!) ?? 0, size.h))
  for (const [id, size] of sizes) size.h = rankHeight.get(rank.get(id)!)!
  const { at } = layeredLayout({
    ids, edges: graph.edges, size: id => sizes.get(id)!,
    vertical: isVertical(graph.direction), reversed: graph.direction === "BT" || graph.direction === "RL",
    gaps: { rank: RANK_GAP, node: NODE_GAP, component: COMPONENT_GAP },
  })
  return new Map(graph.nodes.map(node => {
    const size = sizes.get(node.id)!, place = at.get(node.id)!
    const x = origin.x + place.x, y = origin.y + place.y
    if (!finite(x, y, x + size.w, y + size.h)) refuse("layout coordinates overflow.")
    return [node.id, { id: reserve(nodeId(node.id)), kind: "rect", x, y, w: size.w, h: size.h, text: node.text } as Box]
  }))
}

const extentOf = (boxes: Shape[], bends: Point[]): Extent => {
  const bounds = boxes.flatMap(shape => boardShapeBounds(shape) ?? [])
  const xs = [...bounds.flatMap(bound => [bound.x0, bound.x1]), ...bends.map(point => point.x)]
  const ys = [...bounds.flatMap(bound => [bound.y0, bound.y1]), ...bends.map(point => point.y)]
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Plan one complete native ER drawing; unsupported input never yields an opaque diagram. */
export function mermaidEr(source: string, input: ErInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point; unsaid: string[]
} {
  const board = input.board
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) return refuse("invalid board revision.")
  reuse(() => checkDestination(input.destination))
  if (!identifier.test(input.namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (!finite(input.origin.x, input.origin.y)) refuse("origin must be finite.")
  const { graph, unsaid } = readEr(source)
  const drawn = graph.entities.length + graph.relationships.length
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`at most ${BOARD_MAX_OPS_PER_PATCH} native operations can be inserted at once.`)
  if (board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const sharedReserve = reserverOver(board.shapes.map(shape => shape.id))
  const reserve = (id: string) => reuse(() => sharedReserve(id))
  const prefix = `${input.namespace}:0:er`
  const nodeId = (id: string) => `${prefix}:node:${encoded(id)}`
  const flow: Graph = {
    direction: graph.direction,
    nodes: graph.entities.map(entity => ({ id: entity.id, kind: "rect", text: [entity.label, ...entity.attributes].join("\n") })),
    edges: graph.relationships.map(edge => ({ from: edge.from, to: edge.to })),
  }
  const boxes = layoutErBoxes(flow, input.origin, nodeId, reserve)
  const count = new Map<string, number>()
  const bends: Point[] = []
  const lines: Shape[] = graph.relationships.map(edge => {
    const pairIdentity = `${edge.from}\u0000${edge.to}`
    const pair = erPairKey(edge.from, edge.to)
    const index = count.get(pairIdentity) ?? 0
    count.set(pairIdentity, index + 1)
    const id = reserve(`${prefix}:edge:${pair}:${index}`)
    const text = `${edge.first} ${edge.label} ${edge.second}`
    if (edge.from !== edge.to) return {
      id, kind: "line", from: nodeId(edge.from), to: nodeId(edge.to), text, labelBeside: true,
      ...(edge.dash ? { dash: true as const } : {}),
    }
    // A line cannot carry bend points; a headless native arrow is the same
    // visible stroke and remains bound to its entity after hand moves.
    const points = selfLoopPoints(boxes.get(edge.from)!)
    bends.push(...points)
    return {
      id, kind: "arrow", from: nodeId(edge.from), to: nodeId(edge.to), fromHead: "none", toHead: "none",
      route: "hand", points, text, labelBeside: true, ...(edge.dash ? { dash: true as const } : {}),
    }
  })
  const boxShapes = [...boxes.values()]
  const extent = extentOf(boxShapes, bends)
  const clear = reuse(() => vacantExtent(extent, occupiedBy(board.shapes), graph.direction))
  const dx = clear.x - extent.x, dy = clear.y - extent.y
  const shifted: Shape[] = [
    ...boxShapes.map(box => ({ ...box, x: box.x + dx, y: box.y + dy })),
    ...lines.map(line => line.kind === "arrow" && line.points !== undefined
      ? { ...line, points: line.points.map(point => ({ x: point.x + dx, y: point.y + dy })) }
      : line),
  ]
  if (!finite(...shifted.flatMap(shape => shape.kind === "rect" ? [shape.x, shape.y, shape.x + shape.w, shape.y + shape.h]
    : shape.kind === "arrow" ? (shape.points ?? []).flatMap(point => [point.x, point.y]) : []))) refuse("layout coordinates overflow.")
  return {
    basedOnRevision: board.revision,
    patch: { ...input.destination, ops: shifted.map(shape => ({ op: "add", shape } as BoardOp)) },
    extent: clear, origin: { x: input.origin.x + dx, y: input.origin.y + dy }, unsaid,
  }
}
