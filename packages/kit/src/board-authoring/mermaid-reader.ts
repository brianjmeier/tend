/* The flowchart reader (WB-03, BD-30): the Mermaid agents actually write,
   read into plain graphs — nodes, edges and a direction per diagram — and
   the canonical spelling `flowchartSource` writes back. Lenient where
   Mermaid is: `graph` and `flowchart` with any direction, chains and `&`,
   plain links, round, stadium, circle and cylinder nodes, quoted labels,
   bare-id targets and `%%` comments. Strict where the board cannot follow:
   styling, links, directives and alternate strokes refuse by name; each
   refusal names the construct it refused and the
   spelling that is accepted. Nothing here draws. */

/** Which way ranks run: down, across, and their reverses. */
export type Direction = "TD" | "LR" | "RL" | "BT"
export type Node = { id: string; text: string; kind: "rect" | "ellipse" | "diamond" }
/** A `---` link draws a line; every other link an arrow. */
export type Edge = { from: string; to: string; text?: string; line?: true }
export type Graph = { direction: Direction; nodes: Node[]; edges: Edge[] }

const refuse = (detail: string): never => { throw new Error(`Flowchart: ${detail}`) }

/** A node ID: letters, digits and underscores, with single hyphens between
 *  them, up to 64 characters. */
export const nodeIdentifier = /^(?=.{1,64}$)[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/
const NODE_ID = /[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*/y
const MAX_LABEL = 120
const CONTROL = /[\x00-\x1f\x7f]/

/** Nonvisual source comments the drawing cannot show. */
export type Unsaid = string[]

const DIRECTIONS: Record<string, Direction> = { TD: "TD", TB: "TD", LR: "LR", RL: "RL", BT: "BT" }
const DIRECTION_SPELLING = "flowchart TD, TB, BT, LR or RL (graph works too)"
/** Semantic lines with no lossless native Board representation. The guard
 *  keeps a node literally named `class` legal in `class --> B`. */
const UNSUPPORTED_LINE = /^(?:(?:style|classDef|class|click|linkStyle)\s+(?![\s\-=&<~])|(?:accTitle|accDescr)\s*[:{])/

type Section = { direction: Direction; statements: string[] }

/** Split one line on `;` outside quotes. */
export function statementsOf(line: string): string[] {
  const parts: string[] = []
  let start = 0
  let quoted = false
  for (let at = 0; at < line.length; at++) {
    if (line[at] === '"') quoted = !quoted
    else if (line[at] === ";" && !quoted) { parts.push(line.slice(start, at)); start = at + 1 }
  }
  parts.push(line.slice(start))
  return parts.map(part => part.trim()).filter(Boolean)
}

/** One source may hold several diagrams: every header starts a new one. */
function sections(source: string, unsaid: Unsaid): Section[] {
  if (source.length > 32_768) refuse("source exceeds 32,768 characters.")
  const found: Section[] = []
  for (const line of source.split(/\r?\n|\r/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith("%%{")) refuse(`the Mermaid directive "${trimmed.slice(0, 120)}" cannot be preserved as editable Board shapes; remove it.`)
    if (trimmed.startsWith("%%")) { unsaid.push(`not drawn: the comment ${trimmed}`); continue }
    for (const statement of statementsOf(trimmed)) {
      const header = /^(flowchart|graph)(?:\s+(\S+))?$/i.exec(statement)
      if (header !== null) {
        const written = header[2]
        const direction = written === undefined ? "TD" : DIRECTIONS[written.toUpperCase()]
        if (direction === undefined) refuse(`unknown direction "${written}" in "${statement}"; write ${DIRECTION_SPELLING}.`)
        found.push({ direction: direction!, statements: [] })
      } else if (/^(flowchart|graph)\b/i.test(statement)) {
        refuse(`the header "${statement}" says more than a direction; write ${DIRECTION_SPELLING}, alone on its line.`)
      } else if (found.length === 0) {
        const first = statement.split(/\s/)[0]!
        refuse(`only flowcharts are drawn, and "${first}" does not start one; start with flowchart TD or flowchart LR.`)
      } else found[found.length - 1]!.statements.push(statement)
    }
  }
  if (found.length === 0) refuse("start with flowchart TD or flowchart LR.")
  return found
}

/** Node shapes, longest opening first so `((` is not read as `(`. A cylinder
 *  draws as a rectangle, a circle and a stadium as an ellipse. */
const SHAPES = [
  { open: "(((", close: ")))", kind: "ellipse" },
  { open: "((", close: "))", kind: "ellipse" },
  { open: "([", close: "])", kind: "ellipse" },
  { open: "[(", close: ")]", kind: "rect" },
  { open: "[[", close: "]]", kind: "rect" },
  { open: "{{", close: "}}", kind: "diamond" },
  { open: "[", close: "]", kind: "rect" },
  { open: "(", close: ")", kind: "ellipse" },
  { open: "{", close: "}", kind: "diamond" },
] as const
const SHAPE_SPELLING = "A[box], A(round), A([stadium]), A((circle)), A[(cylinder)], A{decision} or A{{hexagon}}"

/** A cursor over one statement. */
class Reader {
  at = 0
  constructor(readonly statement: string) {}
  get rest(): string { return this.statement.slice(this.at) }
  skipSpace(): void { while (this.at < this.statement.length && /\s/.test(this.statement[this.at]!)) this.at++ }
  done(): boolean { this.skipSpace(); return this.at >= this.statement.length }

  /** A label as written, up to `close`: a quoted one holds any characters
   *  but a quote; an unquoted one plain text with balanced parentheses.
   *  `what` names the construct in a refusal. */
  label(close: string, what: string): string {
    this.skipSpace()
    if (this.statement[this.at] === '"') {
      const end = this.statement.indexOf('"', this.at + 1)
      if (end < 0) refuse(`the quoted label in "${this.statement}" has no closing quote; write ${what.replace("…", '"label"')}.`)
      const text = this.statement.slice(this.at + 1, end)
      this.at = end + 1
      this.skipSpace()
      if (!this.statement.startsWith(close, this.at)) refuse(`expected ${close} after the quoted label in "${this.statement}"; write ${what.replace("…", '"label"')}.`)
      this.at += close.length
      return checked(text, this.statement)
    }
    let depth = 0
    const start = this.at
    for (; this.at < this.statement.length; this.at++) {
      const char = this.statement[this.at]!
      if (depth === 0 && this.statement.startsWith(close, this.at)) {
        const text = this.statement.slice(start, this.at).trim()
        this.at += close.length
        return checked(text, this.statement)
      }
      if (char === "(") depth++
      else if (char === ")") {
        if (depth === 0) break
        depth--
      } else if (/[[\]{}"|<>]/.test(char)) {
        refuse(`the label in "${this.statement}" holds "${char}"; put it in quotes: ${what.replace("…", '"label"')}.`)
      }
    }
    return refuse(`the label in "${this.statement}" is not closed with ${close}${depth > 0 ? " (a parenthesis in it is not closed)" : ""}; write ${what.replace("…", "label")}.`)
  }
}

const checked = (text: string, statement: string): string => {
  if (text.trim().length === 0 || text.length > MAX_LABEL || CONTROL.test(text)) {
    refuse(`labels must hold 1–${MAX_LABEL} characters, without control characters, in "${statement}".`)
  }
  return text
}

type Link = { line: boolean; text?: string; style?: "dotted" | "thick" }

/** Links with their text inside, `-- text -->`; the text may not hold a
 *  quote unless all of it is quoted, and quoted text may hold a link. */
const TEXT_LINKS = [
  { pattern: /--(?![->])\s*("[^"]*"|.*?)\s*(-{2,}>|-{3,})/y, style: undefined },
  { pattern: /-\.(?![-.])\s*("[^"]*"|.*?)\s*(\.-+>|\.-+)/y, style: "dotted" },
  { pattern: /==(?![=>])\s*("[^"]*"|.*?)\s*(={2,}>|={3,})/y, style: "thick" },
] as const
const PLAIN_LINKS = [
  { pattern: /-{2,}>/y, line: false, style: undefined },
  { pattern: /-\.+->/y, line: false, style: "dotted" },
  { pattern: /={2,}>/y, line: false, style: "thick" },
  { pattern: /-{3,}/y, line: true, style: undefined },
  { pattern: /-\.+-/y, line: true, style: "dotted" },
  { pattern: /={3,}/y, line: true, style: "thick" },
] as const

/** The link at the reader, or a refusal naming what was written instead. */
function readLink(reader: Reader, after: string): Link {
  reader.skipSpace()
  const { at, statement } = reader
  const refused = /^(<-+>?|<=+>?|<-\.+->?|[ox]-+[ox]?|-+[ox]\b|=+[ox]\b|-\.+-[ox]\b|~~~)/.exec(statement.slice(at))
  if (refused !== null) {
    const spelling = refused[1] === "~~~" ? `leave the invisible link out` : `write ${after} --> B for an arrow or ${after} --- B for a line`
    refuse(`the link "${refused[1]}" in "${statement}" is not drawn; ${spelling}.`)
  }
  let link: Link | undefined
  for (const { pattern, style } of TEXT_LINKS) {
    pattern.lastIndex = at
    const match = pattern.exec(statement)
    if (match === null || match[1] === "") continue
    reader.at = pattern.lastIndex
    const raw = match[1]!
    const quoted = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')
    if (!quoted && /[[\]{}"|<>]/.test(raw)) refuse(`the link text in "${statement}" holds syntax; put it in quotes: ${after} -- "text" --> B.`)
    link = { line: !match[2]!.endsWith(">"), text: checked(quoted ? raw.slice(1, -1) : raw, statement), ...(style === undefined ? {} : { style }) }
    break
  }
  if (link === undefined) {
    for (const { pattern, line, style } of PLAIN_LINKS) {
      pattern.lastIndex = at
      if (pattern.exec(statement) === null) continue
      reader.at = pattern.lastIndex
      link = { line, ...(style === undefined ? {} : { style }) }
      break
    }
  }
  if (link === undefined) {
    const found = statement.slice(at).split(/\s/)[0]!
    return refuse(`expected a link after ${after} in "${statement}", found "${found}"; write ${after} --> B, ${after} --- B, or ${after} -->|text| B.`)
  }
  reader.skipSpace()
  if (statement[reader.at] === "|") {
    if (link.text !== undefined) refuse(`the link in "${statement}" has two texts; write ${after} -->|text| B.`)
    reader.at++
    link.text = reader.label("|", `${after} -->|…| B`)
  }
  return link
}

type Parsed = {
  nodes: Map<string, Node>
  /** Every ID in the order the source first names it, declared or bare —
   *  the order Mermaid gives its nodes, and so the order they are ranked in. */
  order: Set<string>
  edges: Edge[]
  pairs: Set<string>
}

/** One node reference: an ID, maybe a shape with its label, maybe a class. */
function readNode(reader: Reader, parsed: Parsed, budget: Budget): string {
  reader.skipSpace()
  NODE_ID.lastIndex = reader.at
  const match = NODE_ID.exec(reader.statement)
  if (match === null) {
    const found = reader.rest.split(/\s/)[0]!
    return refuse(`expected a node ID in "${reader.statement}", found "${found}"; IDs are letters, digits, underscores and single hyphens, like A or step-1.`)
  }
  const id = match[0]
  if (id.length > 64) refuse(`the node ID ${id.slice(0, 24)}… in "${reader.statement}" runs past 64 characters; shorten it.`)
  if (id === "subgraph" || id === "end") {
    refuse(`subgraph … end is not drawn yet in "${reader.statement}"; write its nodes and edges without it.`)
  }
  if (id === "direction") refuse(`direction belongs in the header in "${reader.statement}"; write ${DIRECTION_SPELLING}.`)
  reader.at = NODE_ID.lastIndex
  if (/^(?:>|@\{|\[[/\\])/.test(reader.rest)) {
    refuse(`the node shape in "${reader.statement}" is not drawn; write ${SHAPE_SPELLING}.`)
  }
  const shape = SHAPES.find(candidate => reader.statement.startsWith(candidate.open, reader.at))
  if (shape !== undefined) {
    reader.at += shape.open.length
    const text = reader.label(shape.close, `${id}${shape.open}…${shape.close}`)
    const node: Node = { id, text, kind: shape.kind }
    const previous = parsed.nodes.get(id)
    if (previous !== undefined && (previous.text !== node.text || previous.kind !== node.kind)) {
      refuse(`conflicting declaration for ${id} in "${reader.statement}"; give ${id} one label and shape.`)
    }
    if (previous === undefined) parsed.nodes.set(id, node)
  }
  if (!parsed.order.has(id)) {
    if (++budget.nodes > 80) refuse("at most 80 nodes are supported.")
    parsed.order.add(id)
  }
  const className = /^:::([A-Za-z0-9_-]+)/.exec(reader.rest)
  if (className !== null) {
    refuse(`the class ${className[1]} on ${id} cannot be preserved as an editable Board shape; remove it or apply Board colour after insertion.`)
  }
  return id
}

/** Nodes joined by `&`. */
function readGroup(reader: Reader, parsed: Parsed, budget: Budget): string[] {
  const group = [readNode(reader, parsed, budget)]
  for (reader.skipSpace(); reader.statement[reader.at] === "&"; reader.skipSpace()) {
    reader.at++
    group.push(readNode(reader, parsed, budget))
  }
  return group
}

type Budget = { nodes: number; edges: number }

/** An edge as the source spells it, ends and link; also its key, so a line and an arrow between the same nodes are two edges. */
export const spellEdge = (edge: Edge): string => `${edge.from} ${edge.line ? "---" : "-->"} ${edge.to}`

/** One diagram's statements; the budget spans the whole source, so the totals are its totals. */
function parseSection(section: Section, budget: Budget): Graph {
  const parsed: Parsed = { nodes: new Map(), order: new Set(), edges: [], pairs: new Set() }
  for (const statement of section.statements) {
    if (UNSUPPORTED_LINE.test(statement)) refuse(`the Mermaid statement "${statement}" cannot be preserved as editable Board shapes; remove it or make the equivalent Board edit after insertion.`)
    const reader = new Reader(statement)
    let group = readGroup(reader, parsed, budget)
    while (!reader.done()) {
      const link = readLink(reader, group[group.length - 1]!)
      if (link.style !== undefined) refuse(`the ${link.style} link in "${statement}" cannot be preserved as an editable Board connector; use a plain --> or --- link.`)
      const next = readGroup(reader, parsed, budget)
      for (const from of group) {
        for (const to of next) {
          const edge: Edge = { from, to, ...(link.text === undefined ? {} : { text: link.text }), ...(link.line ? { line: true as const } : {}) }
          if (edge.line && from === to) refuse(`the line ${from} --- ${to} joins ${from} to itself; write ${from} --> ${to} for a loop.`)
          const pair = spellEdge(edge)
          if (parsed.pairs.has(pair)) refuse(`duplicate edge ${pair}; write each edge once.`)
          parsed.pairs.add(pair)
          parsed.edges.push(edge)
          if (++budget.edges > 120) refuse("at most 120 edges are supported.")
        }
      }
      group = next
    }
  }
  if (parsed.order.size === 0) refuse("declare at least one labeled node.")
  /* A node named only by its ID is labelled with its ID. */
  const nodes = [...parsed.order].map((id): Node => parsed.nodes.get(id) ?? { id, text: id, kind: "rect" })
  return { direction: section.direction, nodes, edges: parsed.edges }
}

/** Every diagram in the source, or a refusal, with what the source said
 *  that the drawing will not show; the budget is the source's total. */
export function readFlowchart(source: string): { graphs: Graph[]; unsaid: Unsaid } {
  const budget: Budget = { nodes: 0, edges: 0 }
  const unsaid: Unsaid = []
  const graphs = sections(source, unsaid).map(section => parseSection(section, budget))
  return { graphs, unsaid }
}

/** A label as the reader takes it back: bare when it is plain, quoted when
 *  it holds syntax or edge space, nothing when it holds a quote. */
export function spellLabel(text: string): string | undefined {
  if (text.trim().length === 0 || text.length > MAX_LABEL || CONTROL.test(text) || text.includes('"')) return undefined
  /* A bare leading slash would open Mermaid's lean or trapezoid (`A[/…`), which the reader refuses. */
  const isBare = text === text.trim() && !text.startsWith("/") && !/[[\]{}()<>|;"\\]/.test(text)
  return isBare ? text : `"${text}"`
}
