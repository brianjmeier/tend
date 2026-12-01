import { describe, expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"
import { EDGE_WORDS, GRAPH_EDGES, GRAPH_NODES, NODE_LINE_WORDS, NODE_TITLE_WORDS } from "./graph"

const graph = (nodes: string, edges: string, tones = "[]") => inStack(`Graph("How the work moves", ${nodes}, ${edges}, ${tones})`)

const words = (count: number): string => Array.from({ length: count }, (_, at) => `w${at}`).join(" ")

const nodes = (count: number): string => JSON.stringify(Array.from({ length: count }, (_, at) => [`n${at}`, `Node ${at}`, "", "plain", ""]))

const chain = (count: number): string => JSON.stringify(Array.from({ length: count }, (_, at) => [`n${at % 3}`, `n${(at + 1) % 3}`, ""]))

const PROBLEM = 'In root, Graph "nodes"'

describe("Graph", () => {
  test("takes nodes, each an id, a title, one short line or none, a tone and a lane or none, and edges from one id to another with a few words or none", () => {
    expect(said(graph('[["cut", "Cut the branch", "From main", "good", ""], ["test", "Write the tests", "", "warn", ""]]', '[["cut", "test", "then"]]'))).toEqual([])
  })

  test("takes what each tone means, drawn as its legend, and nodes and edges as their own statements", () => {
    expect(said(['root = Stack("stack", [g])', 'g = Graph("Work", [cut, ship], [["cut", "ship", ""]], [["good", "Done"]])', 'cut = ["cut", "Cut", "", "good", ""]', 'ship = ["ship", "Ship", "", "plain", ""]'].join("\n"))).toEqual([])
  })

  test("takes a cycle, since work comes back round", () => {
    expect(said(graph('[["a", "Write", "", "plain", ""], ["b", "Review", "", "plain", ""]]', '[["a", "b", ""], ["b", "a", "changes asked"]]'))).toEqual([])
  })

  test("takes nodes in lanes, and refuses a node with no lane beside nodes with one", () => {
    expect(said(graph('[["a", "Cut", "", "plain", "Alder"], ["b", "Wire", "", "plain", "Birch"]]', '[["a", "b", ""]]'))).toEqual([])
    expect(said(graph('[["a", "Cut", "", "plain", "Alder"], ["b", "Wire", "", "plain", ""]]', "[]"))).toEqual(["In root, Graph puts a in the lane Alder and b in none: when one node stands in a lane, every node does"])
  })

  test(`refuses more than ${GRAPH_NODES} nodes and more than ${GRAPH_EDGES} edges, saying how many`, () => {
    expect(said(graph(nodes(GRAPH_NODES), "[]"))).toEqual([])
    expect(said(graph(nodes(GRAPH_NODES + 1), "[]"))).toEqual([`${PROBLEM}: a Graph holds at most ${GRAPH_NODES} nodes, and this one holds ${GRAPH_NODES + 1}`])
    expect(said(graph(nodes(3), chain(GRAPH_EDGES)))).toEqual([])
    expect(said(graph(nodes(3), chain(GRAPH_EDGES + 2)))).toEqual([`In root, Graph "edges": a Graph holds at most ${GRAPH_EDGES} edges, and this one holds ${GRAPH_EDGES + 2}`])
  })

  test(`refuses a title of more than ${NODE_TITLE_WORDS} words, a line of more than ${NODE_LINE_WORDS} and an edge's words past ${EDGE_WORDS}, saying how many`, () => {
    expect(said(graph(`[["a", "${words(NODE_TITLE_WORDS)}", "${words(NODE_LINE_WORDS)}", "good", ""], ["b", "B", "", "plain", ""]]`, `[["a", "b", "${words(EDGE_WORDS)}"]]`))).toEqual([])
    expect(said(graph(`[["a", "${words(NODE_TITLE_WORDS + 1)}", "", "good", ""]]`, "[]"))).toEqual([`${PROBLEM}: a node's title holds at most ${NODE_TITLE_WORDS} words, and the title of a holds ${NODE_TITLE_WORDS + 1}`])
    expect(said(graph(`[["a", "A", "${words(NODE_LINE_WORDS + 2)}", "good", ""]]`, "[]"))).toEqual([`${PROBLEM}: a node's line holds at most ${NODE_LINE_WORDS} words, and the line of a holds ${NODE_LINE_WORDS + 2}`])
    expect(said(graph('[["a", "A", "", "plain", ""], ["b", "B", "", "plain", ""]]', `[["a", "b", "${words(EDGE_WORDS + 1)}"]]`))).toEqual([`In root, Graph "edges": the words on an edge are at most ${EDGE_WORDS}, and the edge from a to b has ${EDGE_WORDS + 1}`])
  })

  test("refuses an edge naming an id that is no node's, saying the ids there are, an edge from a node to itself, and two nodes of one id", () => {
    expect(said(graph('[["a", "A", "", "plain", ""], ["b", "B", "", "plain", ""]]', '[["a", "c", ""]]'))).toEqual(["In root, Graph has an edge from a to c, and no node has the id c: the ids are a, b"])
    expect(said(graph('[["a", "A", "", "plain", ""]]', '[["a", "a", ""]]'))).toEqual(['In root, Graph "edges": the edge from a goes back to a: an edge joins two nodes'])
    expect(said(graph('[["a", "A", "", "plain", ""], ["a", "B", "", "plain", ""]]', "[]"))).toEqual([`${PROBLEM}: two nodes have the id a: give each node its own id, so an edge can name it`])
  })

  test("refuses a node or an edge written another way, a tone the kit does not have, no nodes, and a tone said twice in its legend", () => {
    expect(said(graph('[["a", "A", "good"]]', "[]"))).toEqual([`${PROBLEM}: a node is written ["id", "title", "one short line", "tone", "lane"], its line "" when it has none and its lane "" when it stands in none, and this one is ["a","A","good"]`])
    expect(said(graph('[["a", "A", "", "plain", ""], ["b", "B", "", "plain", ""]]', '[["a", "b"]]'))).toEqual(['In root, Graph "edges": an edge is written ["id it comes from", "id it goes to", "a few words"], its words "" when it has none, and this one is ["a","b"]'])
    expect(said(graph('[["a", "A", "", "blue", ""]]', "[]"))).toEqual([`${PROBLEM}: the tone of a is blue, and a tone is plain, good, warn or waits`])
    expect(said(graph("[]", "[]"))).toEqual([`${PROBLEM}: a Graph holds at least one node`])
    expect(said(graph('[["a", "A", "", "good", ""]]', "[]", '[["good", "Done"], ["good", "Landed"]]'))).toEqual(['In root, Graph "tones": the tone good is said twice: say once what each tone means'])
  })
})
