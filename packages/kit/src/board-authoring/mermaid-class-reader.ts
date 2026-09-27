/* A deliberately bounded classDiagram reader. A source is accepted whole or
 * refused with its unsupported construct named. The graph is plain data; the
 * board converter in mermaid-class.ts is the only place that draws it. */

import { BOARD_MAX_TEXT_CHARS, type BoardLineHead } from "../../../boards/src/board-geometry"
import type { Direction } from "./mermaid-reader"

export type ClassNode = {
  id: string
  /** The class's first box line: declared label, or name with generic. */
  title: string
  annotation?: string
  members: string[]
  text: string
}
export type ClassRelation = {
  from: string
  to: string
  fromHead: BoardLineHead
  toHead: BoardLineHead
  dash?: true
  /** Canonical text drawn on the native arrow. */
  text?: string
}
export type ClassGraph = { direction: Direction; nodes: ClassNode[]; edges: ClassRelation[] }
export type ClassRead = { graphs: ClassGraph[]; unsaid: string[] }

const refuse = (detail: string): never => { throw new Error(`Class diagram: ${detail}`) }
const MAX_SOURCE = 32_768
const MAX_TEXT = BOARD_MAX_TEXT_CHARS
const CONTROL = /[\x00-\x1f\x7f]/u
const FORMATTING = /<\/?[A-Za-z][^<>]*>|&(?:[A-Za-z][A-Za-z0-9]+|#(?:\d+|x[0-9a-f]+));|`|\*\*|__|(?:^|[\s(])\*[^*\s][^*]*\*(?=$|[\s),.!?])|(?:^|[\s(])_[^_\s][^_]*_(?=$|[\s),.!?])/iu
const NAME = String.raw`([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)`
const NAME_ONLY = new RegExp(`^${NAME}$`, "u")
const RELATION = new RegExp(
  `^${NAME}\\s*(?:"([^"\\n]*)"\\s*)?((?:<\\||\\|>|[<*>o])?(?:--|\\.\\.)(?:<\\||\\|>|[<*>o])?)\\s*(?:"([^"\\n]*)"\\s*)?${NAME}(?:\\s*:\\s*(.*))?$`,
  "u",
)
const HEAD: Record<string, BoardLineHead> = {
  "<|": "triangle", "|>": "triangle", "*": "filled-diamond", o: "diamond", "<": "arrow", ">": "arrow",
}
/** A visible Board label cannot remember arbitrary quoted multiplicity
 * boundaries. Keep the documented one-token spellings that read back from
 * the first or last label token without guessing where spaces belong. */
export const classCardinality = /^(?:\d+|[01]\.\.(?:\d+|\*|n)|\*|many|n)$/u
const END = /^(<\||\|>|[<*>o])?(--|\.\.)(<\||\|>|[<*>o])?$/u
const DIRECTION: Record<string, Direction> = { TB: "TD", TD: "TD", BT: "BT", LR: "LR", RL: "RL" }

const titleOf = (node: ClassNode): string => [node.title, ...(node.annotation === undefined ? [] : [node.annotation]), ...node.members].join("\n")
const checkText = (text: string, what: string): void => {
  if (text.length > MAX_TEXT) refuse(`${what} runs past ${MAX_TEXT} characters.`)
  if (CONTROL.test(text.replaceAll("\n", ""))) refuse(`${what} contains a control character.`)
}
const checkFormatting = (text: string, what: string): void => {
  if (FORMATTING.test(text)) refuse(`${what} contains HTML or Markdown formatting that a native Board label would display literally.`)
}

/** The subset that remains spellable from a board box in the later read-back.
 * It takes field names, type/name pairs, `name : type`, and method signatures,
 * including generic types, visibility, and trailing classifiers. */
export function isClassMember(line: string): boolean {
  if (line.length === 0 || line !== line.trim() || CONTROL.test(line) || /[{};"`]|:::/u.test(line)) return false
  const body = line.replace(/^[+#~\-]/u, "")
  if (body.includes("(")) {
    return /^[\p{L}_][\p{L}\p{N}_~]*\([^()]*\)[$*]?(?:\s+[\p{L}\p{N}_~<>?.\[\]]+[$*]?)?$/u.test(body)
  }
  return /^[\p{L}_][\p{L}\p{N}_~<>?.\[\]]*[$*]?(?:\s+[\p{L}_][\p{L}\p{N}_~<>?.\[\]]*[$*]?)?(?:\s*:\s*[\p{L}_][\p{L}\p{N}_~<>?.\[\]]*)?$/u.test(body)
}

type Growing = { direction: Direction; nodes: Map<string, ClassNode>; edges: ClassRelation[] }
const nodeFor = (graph: Growing, id: string): ClassNode => {
  let node = graph.nodes.get(id)
  if (node === undefined) {
    node = { id, title: id, members: [], text: id }
    graph.nodes.set(id, node)
  }
  return node
}
const refresh = (node: ClassNode): void => {
  node.text = titleOf(node)
  checkText(node.text, `class ${node.id}'s box text`)
}

function define(graph: Growing, statement: string): { node: ClassNode; opens: boolean } {
  const declaration = /^class\s+(.+)$/u.exec(statement)!
  let body = declaration[1]!.trim()
  const opens = /\{\s*$/u.test(body)
  if (opens) body = body.replace(/\{\s*$/u, "").trim()
  if (body.includes(":::")) refuse(`styling ::: on "${statement}" cannot be drawn as native class shapes.`)
  if (body.includes("`")) refuse(`backtick class names in "${statement}" cannot be read back from native shape IDs.`)
  const annotated = /\s+(<<[^<>]+>>)\s*$/u.exec(body)
  if (annotated) body = body.slice(0, annotated.index).trim()
  const labelled = /^(.*?)\["([^"\n]*)"\]$/u.exec(body)
  let name = labelled ? labelled[1]!.trim() : body
  const label = labelled?.[2]
  if (label !== undefined) {
    if (label.length === 0) refuse(`class ${name}'s label is empty.`)
    checkText(label, `class ${name}'s label`)
    checkFormatting(label, `class ${name}'s label`)
  }
  let generic: string | undefined
  const genericMatch = /^(.*?)~(.+)~$/u.exec(name)
  if (genericMatch) { name = genericMatch[1]!; generic = genericMatch[2] }
  if (!NAME_ONLY.test(name)) refuse(`the class name "${name}" in "${statement}" is not in the supported alphanumeric, underscore and dash spelling.`)
  if (generic?.includes(",")) refuse(`generic class type in "${statement}" contains a comma, which Mermaid does not support.`)
  if (generic !== undefined) checkFormatting(generic, `class ${name}'s generic type`)
  const node = nodeFor(graph, name)
  const title = label ?? `${name}${generic === undefined ? "" : `~${generic}~`}`
  if (title !== name && node.title !== name && node.title !== title) refuse(`class ${name} has conflicting labels or generics.`)
  if (title !== name) node.title = title
  if (annotated) setAnnotation(node, annotated[1]!)
  refresh(node)
  return { node, opens }
}

function setAnnotation(node: ClassNode, annotation: string): void {
  if (!/^<<[\p{L}][\p{L}\p{N}_ -]*>>$/u.test(annotation)) refuse(`annotation "${annotation}" is not supported.`)
  if (node.annotation !== undefined && node.annotation !== annotation) refuse(`class ${node.id} has conflicting annotations.`)
  node.annotation = annotation
  refresh(node)
}

function member(node: ClassNode, written: string): void {
  checkFormatting(written, `class ${node.id}'s member`)
  if (!isClassMember(written)) refuse(`the member "${written}" of class ${node.id} is not in the supported member spelling.`)
  node.members.push(written)
  refresh(node)
}

function relation(graph: Growing, statement: string): boolean {
  if (/\(\)--|--\(\)/u.test(statement)) refuse(`lollipop interface relation in "${statement}" cannot be drawn as a native arrow.`)
  const matched = RELATION.exec(statement)
  if (!matched) return false
  const [, from, leftCard, written, rightCard, to, label] = matched
  for (const card of [leftCard, rightCard]) if (card !== undefined && !classCardinality.test(card))
    refuse(`cardinality "${card}" in "${statement}" cannot be read back from one native arrow label; use a documented one-token cardinality.`)
  const ends = END.exec(written!)
  if (!ends) return refuse(`relation "${written}" is not supported.`)
  // Mermaid treats %% outside a quoted token as the rest-of-line comment.
  // Refuse this spelling until the reader can report it in `unsaid`; drawing
  // it inside the relation label would silently change the diagram's meaning.
  if (label?.includes("%%")) refuse(`inline comment in relation "${statement}" cannot be preserved; put %% on its own line.`)
  if (label !== undefined && label.trim().length === 0) refuse(`relation label in "${statement}" is empty.`)
  const labelText = label?.trim()
  if (labelText !== undefined) checkFormatting(labelText, `relation ${from} to ${to}'s label`)
  if (labelText === undefined && (leftCard === undefined) !== (rightCard === undefined))
    refuse(`cardinality in "${statement}" needs a relation label or a cardinality at both ends for reversible native read-back.`)
  const first = /^\S+/u.exec(labelText ?? "")?.[0]
  const last = /\S+$/u.exec(labelText ?? "")?.[0]
  if ((leftCard === undefined && first !== undefined && classCardinality.test(first)) ||
    (rightCard === undefined && last !== undefined && classCardinality.test(last)))
    refuse(`relation label in "${statement}" is ambiguous with a cardinality at an unquoted end; quote a cardinality or change the label.`)
  const text = [leftCard, labelText, rightCard].filter(part => part !== undefined && part.length > 0).join(" ")
  checkText(text, `relation ${from} to ${to}'s label`)
  nodeFor(graph, from!)
  nodeFor(graph, to!)
  graph.edges.push({
    from: from!, to: to!,
    fromHead: HEAD[ends[1] ?? ""] ?? "none",
    toHead: HEAD[ends[3] ?? ""] ?? "none",
    ...(ends[2] === ".." ? { dash: true as const } : {}),
    ...(text === "" ? {} : { text }),
  })
  return true
}

/** Reads complete `classDiagram` blocks, preserving authored class and member
 * order. Any statement the native lens cannot carry refuses before drawing. */
export function readClassDiagram(source: string): ClassRead {
  if (source.length > MAX_SOURCE) refuse(`source exceeds ${MAX_SOURCE.toLocaleString("en-US")} characters.`)
  const graphs: Growing[] = []
  const unsaid: string[] = []
  let graph: Growing | undefined
  let block: ClassNode | undefined
  for (const raw of source.split(/\r\n|\r|\n/u)) {
    const line = raw.trim()
    if (line === "") continue
    if (line.startsWith("%%{")) refuse(`Mermaid directive "${line.slice(0, 100)}" cannot be drawn as native class shapes.`)
    if (line.startsWith("%%")) { unsaid.push(`not drawn: the comment ${line}`); continue }
    if (line === "---" && graph === undefined) refuse("front matter configuration cannot be drawn as native class shapes.")
    if (line === "classDiagram") {
      if (block) refuse(`class ${block.id} block is not closed before another classDiagram header.`)
      if (graphs.length > 0) refuse("multiple classDiagram blocks cannot be read back as one native namespace; insert each separately.")
      graph = { direction: "TD", nodes: new Map(), edges: [] }
      graphs.push(graph)
      continue
    }
    if (graph === undefined) return refuse(`start with classDiagram; found "${line.slice(0, 80)}".`)
    if (block) {
      if (line === "}") { block = undefined; continue }
      if (line.includes("}")) refuse(`class ${block.id} block contains an unsupported closing brace; put } on its own line.`)
      if (/^<<.*>>$/u.test(line)) setAnnotation(block, line)
      else member(block, line)
      continue
    }
    const unsupported = /^(namespace|note|click|link|callback|style|classDef|cssClass)\b/u.exec(line)
    if (unsupported) refuse(`${unsupported[1]} cannot be drawn as native class shapes.`)
    if (line.includes(":::")) refuse(`styling ::: in "${line}" cannot be drawn as native class shapes.`)
    if (/^direction\b/u.test(line)) {
      const direction = /^direction\s+(TB|TD|BT|LR|RL)$/u.exec(line)
      if (!direction) return refuse(`direction "${line}" is not supported; write direction TB, BT, LR or RL.`)
      graph.direction = DIRECTION[direction[1]!]!
      continue
    }
    if (/^class\s/u.test(line)) {
      const declaration = define(graph, line)
      if (declaration.opens) block = declaration.node
      continue
    }
    const annotation = /^(<<[^<>]+>>)\s+(.+)$/u.exec(line)
    if (annotation) {
      if (!NAME_ONLY.test(annotation[2]!)) refuse(`annotation target "${annotation[2]}" is not a supported class name.`)
      setAnnotation(nodeFor(graph, annotation[2]!), annotation[1]!)
      continue
    }
    if (relation(graph, line)) continue
    const added = new RegExp(`^${NAME}\\s*:\\s*(.+)$`, "u").exec(line)
    if (added) { member(nodeFor(graph, added[1]!), added[2]!.trim()); continue }
    if (/--|\.\.|\(\)/u.test(line)) refuse(`relation "${line}" is not in the supported <end>--<end> or <end>..<end> spelling.`)
    refuse(`statement "${line.slice(0, 100)}" cannot be drawn as native class shapes.`)
  }
  if (block) refuse(`class ${block.id} block is not closed.`)
  if (graphs.length === 0) refuse("start with classDiagram.")
  if (graphs.some(item => item.nodes.size === 0)) refuse("each classDiagram needs at least one class or relation.")
  return { graphs: graphs.map(item => ({ direction: item.direction, nodes: [...item.nodes.values()], edges: item.edges })), unsaid }
}
