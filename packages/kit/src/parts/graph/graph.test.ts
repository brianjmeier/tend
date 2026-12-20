import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { NAME_WORDS, STATE_WORDS, WORD_CHARS } from "../../given";
import { KIT_DESCRIBER } from "../../describer";
import {
  EDGE_WORDS,
  Graph,
  GRAPH_EDGES,
  GRAPH_NODES,
  graphOf,
  NODE_LINE_WORDS,
  NODE_TITLE_WORDS,
} from "./graph";

const graph = (nodes: string, edges: string) =>
  inStack(`Graph("How the work moves", ${nodes}, ${edges})`);

const words = (count: number): string =>
  Array.from({ length: count }, (_, at) => `w${at}`).join(" ");

const nodes = (count: number): string =>
  JSON.stringify(
    Array.from({ length: count }, (_, at) => [
      `n${at}`,
      `Node ${at}`,
      "",
      "",
      "",
      "",
    ]),
  );

const chain = (count: number): string =>
  JSON.stringify(
    Array.from({ length: count }, (_, at) => [
      `n${at % 10}`,
      `n${10 + Math.floor(at / 10)}`,
      "",
    ]),
  );

const PROBLEM = 'In root, Graph "nodes"';

const TENDY_FORMS =
  '["tendy", "its id", "lane"], its lane "" when it stands in none, or ["tendy", "its id", "lane", "one short line"] to say under its card where it stands';

const EDGE_REACHED =
  'written ["id it comes from", "id it goes to", "a few words", "a few words said on the node it goes to"] to say the edge on that node, before the other node\'s name, as "started by"';

describe("Graph", () => {
  test("takes nodes, each an id, a title, one short line or none, a state or none and a lane or none, and edges from one id to another with a few words or none", () => {
    expect(
      said(
        graph(
          '[["cut", "Cut the branch", "From main", ["merged", "good"], "", ""], ["test", "Write the tests", "", "in review", "", ""], ["ship", "Ship", "", "", "", ""]]',
          '[["cut", "test", "then"]]',
        ),
      ),
    ).toEqual([]);
  });

  test("takes nodes and edges as their own statements", () => {
    expect(
      said(
        [
          'root = Stack("stack", [g])',
          'g = Graph("Work", [cut, ship], [["cut", "ship", ""]])',
          'cut = ["cut", "Cut", "", ["done", "good"], "", ""]',
          'ship = ["ship", "Ship", "", "", "", ""]',
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test(`refuses a tone with no words, a tone given as the state, and a state past ${STATE_WORDS} words, since a colour never says a thing alone`, () => {
    expect(said(graph('[["a", "A", "", ["", "good"], "", ""]]', "[]"))).toEqual(
      [
        `${PROBLEM}: the state of a is a tone with no words: a tone stands only beside its state in words, as ["merged", "good"]`,
      ],
    );
    expect(said(graph('[["a", "A", "", "good", "", ""]]', "[]"))).toEqual([
      `${PROBLEM}: the state of a is good, which is a tone and says nothing alone: write the state in words, with its tone if it has one, as ["merged", "good"]`,
    ]);
    expect(
      said(
        graph(
          `[["a", "A", "", ["${words(STATE_WORDS + 1)}", "warn"], "", ""]]`,
          "[]",
        ),
      ),
    ).toEqual([
      `${PROBLEM}: a state is at most ${STATE_WORDS} words, as "waits on you", and the state of a holds ${STATE_WORDS + 1}: put longer words in the node's line`,
    ]);
  });

  test("takes a cycle, since work comes back round", () => {
    expect(
      said(
        graph(
          '[["a", "Write", "", "", "", ""], ["b", "Review", "", "", "", ""]]',
          '[["a", "b", ""], ["b", "a", "changes asked"]]',
        ),
      ),
    ).toEqual([]);
  });

  test("takes nodes in lanes, and refuses a node with no lane beside nodes with one", () => {
    expect(
      said(
        graph(
          '[["a", "Cut", "", "", "Alder", ""], ["b", "Wire", "", "", "Birch", ""]]',
          '[["a", "b", ""]]',
        ),
      ),
    ).toEqual([]);
    expect(
      said(
        graph(
          '[["a", "Cut", "", "", "Alder", ""], ["b", "Wire", "", "", "", ""]]',
          "[]",
        ),
      ),
    ).toEqual([
      "In root, Graph puts a in the lane Alder and b in none: when one node stands in a lane, every node does",
    ]);
  });

  test(`refuses more than ${GRAPH_NODES} nodes and more than ${GRAPH_EDGES} edges, saying how many`, () => {
    expect(said(graph(nodes(GRAPH_NODES), "[]"))).toEqual([]);
    expect(said(graph(nodes(GRAPH_NODES + 1), "[]"))).toEqual([
      `${PROBLEM}: a Graph holds at most ${GRAPH_NODES} nodes, and this one holds ${GRAPH_NODES + 1}`,
    ]);
    expect(said(graph(nodes(20), chain(GRAPH_EDGES)))).toEqual([]);
    expect(said(graph(nodes(20), chain(GRAPH_EDGES + 2)))).toEqual([
      `In root, Graph "edges": a Graph holds at most ${GRAPH_EDGES} edges, and this one holds ${GRAPH_EDGES + 2}`,
    ]);
  });

  test(`refuses a title of more than ${NODE_TITLE_WORDS} words, a line of more than ${NODE_LINE_WORDS} and an edge's words past ${EDGE_WORDS}, saying how many`, () => {
    expect(
      said(
        graph(
          `[["a", "${words(NODE_TITLE_WORDS)}", "${words(NODE_LINE_WORDS)}", "", "", ""], ["b", "B", "", "", "", ""]]`,
          `[["a", "b", "${words(EDGE_WORDS)}"]]`,
        ),
      ),
    ).toEqual([]);
    expect(
      said(
        graph(
          `[["a", "${words(NODE_TITLE_WORDS + 1)}", "", "", "", ""]]`,
          "[]",
        ),
      ),
    ).toEqual([
      `${PROBLEM}: a node's title holds at most ${NODE_TITLE_WORDS} words, and the title of a holds ${NODE_TITLE_WORDS + 1}`,
    ]);
    expect(
      said(
        graph(
          `[["a", "A", "${words(NODE_LINE_WORDS + 2)}", "", "", ""]]`,
          "[]",
        ),
      ),
    ).toEqual([
      `${PROBLEM}: a node's line holds at most ${NODE_LINE_WORDS} words, and the line of a holds ${NODE_LINE_WORDS + 2}`,
    ]);
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          `[["a", "b", "${words(EDGE_WORDS + 1)}"]]`,
        ),
      ),
    ).toEqual([
      `In root, Graph "edges": the words on an edge are at most ${EDGE_WORDS}, and the edge from a to b has ${EDGE_WORDS + 1}`,
    ]);
  });

  test("refuses an edge naming an id that is no node's, saying the ids there are, an edge from a node to itself, and two nodes of one id", () => {
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          '[["a", "c", ""]]',
        ),
      ),
    ).toEqual([
      "In root, Graph has an edge from a to c, and no node has the id c: the ids are a, b",
    ]);
    expect(
      said(graph('[["a", "A", "", "", "", ""]]', '[["a", "a", ""]]')),
    ).toEqual([
      'In root, Graph "edges": the edge from a goes back to a: an edge joins two nodes',
    ]);
    expect(
      said(
        graph('[["a", "A", "", "", "", ""], ["a", "B", "", "", "", ""]]', "[]"),
      ),
    ).toEqual([
      `${PROBLEM}: two nodes have the id a: give each node its own id, so an edge can name it`,
    ]);
  });

  test("refuses a node or an edge written another way, a tone the kit does not have, and no nodes", () => {
    expect(said(graph('[["a", "A", "good"]]', "[]"))).toEqual([
      `${PROBLEM}: a node is written ["id", "title", "one short line", "state", "lane", "web address"], its line "" when it has none, its state a few words or ["words", "tone"] or "" for none, its lane "" when it stands in none, and its web address an http or https address its title opens, or "" for none; a Tendy is written ${TENDY_FORMS}, and this one is ["a","A","good"]`,
    ]);
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          '[["a", "b"]]',
        ),
      ),
    ).toEqual([
      `In root, Graph "edges": an edge is written ["id it comes from", "id it goes to", "a few words"], its words "" when it has none, or ${EDGE_REACHED}, and this one is ["a","b"]`,
    ]);
    expect(
      said(graph('[["a", "A", "", ["done", "blue"], "", ""]]', "[]")),
    ).toEqual([
      `${PROBLEM}: the state of a is words, or words and a tone written ["merged", "good"] with a tone of plain, good, warn or waits, and this one is ["done","blue"]`,
    ]);
    expect(said(graph("[]", "[]"))).toEqual([
      `${PROBLEM}: a Graph holds at least one node`,
    ]);
  });
  test("takes a Tendy as a node, written with its id and its lane, which edges name by that id", () => {
    expect(
      said(
        graph(
          '[["tendy", "t-moss", "Alder"], ["review", "Review", "", "", "Alder", ""], ["tendy", "t-fern", "Birch"]]',
          '[["t-moss", "review", "hands to"], ["review", "t-fern", ""]]',
        ),
      ),
    ).toEqual([]);
    expect(
      said(
        graph(
          '[["tendy", "t-moss", ""], ["ship", "Ship", "", "", "", ""]]',
          '[["t-moss", "ship", ""]]',
        ),
      ),
    ).toEqual([]);
  });

  test(`takes a Tendy with one short line of where it stands, at most ${NODE_LINE_WORDS} words, drawn under its card`, () => {
    expect(
      graphOf([["tendy", "t-moss", "", "in review, round 2 of 3"]], []),
    ).toEqual({
      kind: "read",
      value: {
        nodes: [
          {
            kind: "tendy",
            id: "t-moss",
            lane: null,
            line: "in review, round 2 of 3",
          },
        ],
        edges: [],
      },
    });
    expect(graphOf([["tendy", "t-moss", "Alder"]], [])).toEqual({
      kind: "read",
      value: {
        nodes: [{ kind: "tendy", id: "t-moss", lane: "Alder", line: null }],
        edges: [],
      },
    });
    expect(said(graph('[["tendy", "t-moss", "", ""]]', "[]"))).toEqual([
      `${PROBLEM}: a Tendy is written ${TENDY_FORMS}, and this one is ["tendy","t-moss","",""]`,
    ]);
    expect(
      said(
        graph(
          `[["tendy", "t-moss", "", "${words(NODE_LINE_WORDS + 1)}"]]`,
          "[]",
        ),
      ),
    ).toEqual([
      `${PROBLEM}: a node's line holds at most ${NODE_LINE_WORDS} words, and the line of t-moss holds ${NODE_LINE_WORDS + 1}`,
    ]);
  });

  test(`takes an edge with a few words said on the node it goes to, at most ${EDGE_WORDS}, and none when it has three elements`, () => {
    expect(
      graphOf(
        [
          ["tendy", "t-moss", ""],
          ["tendy", "t-fern", ""],
        ],
        [["t-moss", "t-fern", "started", "started by"]],
      ),
    ).toEqual({
      kind: "read",
      value: {
        nodes: [
          { kind: "tendy", id: "t-moss", lane: null, line: null },
          { kind: "tendy", id: "t-fern", lane: null, line: null },
        ],
        edges: [
          {
            from: "t-moss",
            to: "t-fern",
            words: "started",
            reached: "started by",
          },
        ],
      },
    });
    expect(
      graphOf(
        [
          ["a", "A", "", "", "", ""],
          ["b", "B", "", "", "", ""],
        ],
        [["a", "b", ""]],
      ),
    ).toEqual({
      kind: "read",
      value: {
        nodes: [
          {
            kind: "work",
            id: "a",
            title: "A",
            line: "",
            state: null,
            lane: null,
            address: null,
          },
          {
            kind: "work",
            id: "b",
            title: "B",
            line: "",
            state: null,
            lane: null,
            address: null,
          },
        ],
        edges: [{ from: "a", to: "b", words: "", reached: null }],
      },
    });
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          `[["a", "b", "", "${words(EDGE_WORDS + 1)}"]]`,
        ),
      ),
    ).toEqual([
      `In root, Graph "edges": the words said on b for the edge from a are at most ${EDGE_WORDS}, and these have ${EDGE_WORDS + 1}`,
    ]);
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          '[["a", "b", "", ""]]',
        ),
      ),
    ).toEqual([
      `In root, Graph "edges": an edge is written ["id it comes from", "id it goes to", "a few words"], its words "" when it has none, or ${EDGE_REACHED}, and this one is ["a","b","",""]`,
    ]);
  });

  test("takes a work node with a web address its title opens, and refuses a sixth field that is not an http or https address and a work node of five fields, in words", () => {
    expect(
      graphOf(
        [
          [
            "pr-1",
            "#1 Add the tray API",
            "",
            "",
            "",
            "https://example.com/pull/1",
          ],
          ["pr-2", "#2 Docs", "", "", "", "http://example.com/pull/2"],
        ],
        [],
      ),
    ).toEqual({
      kind: "read",
      value: {
        nodes: [
          {
            kind: "work",
            id: "pr-1",
            title: "#1 Add the tray API",
            line: "",
            state: null,
            lane: null,
            address: "https://example.com/pull/1",
          },
          {
            kind: "work",
            id: "pr-2",
            title: "#2 Docs",
            line: "",
            state: null,
            lane: null,
            address: "http://example.com/pull/2",
          },
        ],
        edges: [],
      },
    });
    expect([
      said(graph('[["a", "A", "", "", "", "the pull request"]]', "[]")),
      said(graph('[["a", "A", "", "", "", "javascript:alert(1)"]]', "[]")),
      said(graph('[["a", "A", "", "", "", ["https://example.com"]]]', "[]")),
      said(graph('[["a", "A", "", "", ""]]', "[]")),
    ]).toEqual([
      [
        `${PROBLEM}: the web address of a is an http or https address, or "" for none, and this one is "the pull request"`,
      ],
      [
        `${PROBLEM}: the web address of a is an http or https address, or "" for none, and this one is "javascript:alert(1)"`,
      ],
      [
        `${PROBLEM}: the web address of a is an http or https address, or "" for none, and this one is ["https://example.com"]`,
      ],
      [
        `${PROBLEM}: a node is written ["id", "title", "one short line", "state", "lane", "web address"], its line "" when it has none, its state a few words or ["words", "tone"] or "" for none, its lane "" when it stands in none, and its web address an http or https address its title opens, or "" for none; a Tendy is written ${TENDY_FORMS}, and this one is ["a","A","","",""]`,
      ],
    ]);
  });

  test("a work node whose id is tendy reads as work, since it has six fields", () => {
    expect(graphOf([["tendy", "Tend the beds", "", "", "", ""]], [])).toEqual({
      kind: "read",
      value: {
        nodes: [
          {
            kind: "work",
            id: "tendy",
            title: "Tend the beds",
            line: "",
            state: null,
            lane: null,
            address: null,
          },
        ],
        edges: [],
      },
    });
  });

  test("refuses a Tendy with no id, and the same Tendy twice", () => {
    expect(said(graph('[["tendy", "", ""]]', "[]"))).toEqual([
      `${PROBLEM}: a Tendy is written ${TENDY_FORMS}, and this one is ["tendy","",""]`,
    ]);
    expect(
      said(graph('[["tendy", "t-moss", ""], ["tendy", "t-moss", ""]]', "[]")),
    ).toEqual([
      `${PROBLEM}: two nodes have the id t-moss: give each node its own id, so an edge can name it`,
    ]);
  });

  test("the kit names every Tendy a description's Graphs hold, once each, so the daemon can check them against the Tendies it keeps", () => {
    const text = [
      'root = Stack("stack", [work, more])',
      'work = Graph("Who does what", [["tendy", "t-moss", ""], ["review", "Review", "", "", "", ""], ["tendy", "t-fern", ""]], [])',
      'more = Graph("Again", [moss], [])',
      'moss = ["tendy", "t-moss", ""]',
    ].join("\n");
    expect([
      KIT_DESCRIBER.tendiesIn(text),
      KIT_DESCRIBER.tendiesIn('root = Stack("stack", [Title("Nothing here")])'),
    ]).toEqual([["t-moss", "t-fern"], []]);
  });
  test("refuses an edge given twice, as it refuses two nodes of one id", () => {
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          '[["a", "b", ""], ["a", "b", "again"]]',
        ),
      ),
    ).toEqual([
      'In root, Graph "edges": the edge from a to b is given twice: give each edge once',
    ]);
  });

  test(`refuses a lane's name past ${NAME_WORDS} words and a word past ${WORD_CHARS} characters in a title, a line, a state, an id or an edge's words`, () => {
    const long = "w".repeat(WORD_CHARS + 1);
    const fits = "w".repeat(WORD_CHARS);
    expect(
      said(
        graph(
          `[["${fits}", "${fits}", "${fits}", ["${fits}", "good"], "${words(NAME_WORDS)}", ""], ["b", "B", "", "", "${words(NAME_WORDS)}", ""]]`,
          `[["${fits}", "b", "${fits}"]]`,
        ),
      ),
    ).toEqual([]);
    expect(
      said(graph(`[["a", "A", "", "", "${words(NAME_WORDS + 1)}", ""]]`, "[]")),
    ).toEqual([
      `${PROBLEM}: a lane's name is at most ${NAME_WORDS} words, and the lane of a holds ${NAME_WORDS + 1}`,
    ]);
    expect(said(graph(`[["a", "A ${long}", "", "", "", ""]]`, "[]"))).toEqual([
      `${PROBLEM}: a word is at most ${WORD_CHARS} characters, and the title of a has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(said(graph(`[["a", "A", "${long}", "", "", ""]]`, "[]"))).toEqual([
      `${PROBLEM}: a word is at most ${WORD_CHARS} characters, and the line of a has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(
      said(graph(`[["a", "A", "", ["${long}", "good"], "", ""]]`, "[]")),
    ).toEqual([
      `${PROBLEM}: a word is at most ${WORD_CHARS} characters, and the state of a has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(said(graph(`[["${long}", "A", "", "", "", ""]]`, "[]"))).toEqual([
      `${PROBLEM}: a word is at most ${WORD_CHARS} characters, and a node's id has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(
      said(
        graph(
          '[["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]]',
          `[["a", "b", "${long}"]]`,
        ),
      ),
    ).toEqual([
      `In root, Graph "edges": a word is at most ${WORD_CHARS} characters, and the words on the edge from a to b have one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
  });
});

test("the Graph's description says that in one column the nodes stand in the order given", () => {
  expect(Graph.description).toContain(
    "in one column the nodes stand in the order given, so give what comes first first",
  );
});
