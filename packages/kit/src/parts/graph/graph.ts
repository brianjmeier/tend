import { z } from "zod/v4";

import {
  all,
  thisOneIs,
  given,
  isTone,
  isToned,
  isWords,
  longWordIn,
  NAME_WORDS,
  read,
  WORD_CHARS,
  statedOf,
  STATE_WORDS,
  TONE_NAMES,
  wordsIn,
  wrong,
  type Read,
  type State,
} from "../../given";
import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./graph.signature";

export const GRAPH_NODES = 40;

export const GRAPH_EDGES = 80;

export const NODE_TITLE_WORDS = 8;

export const NODE_LINE_WORDS = 8;

export const EDGE_WORDS = 3;

export type WorkNode = {
  readonly kind: "work";
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly state: State | null;
  readonly lane: string | null;
  readonly address: string | null;
};

export type TendyNode = {
  readonly kind: "tendy";
  readonly id: string;
  readonly lane: string | null;
  readonly line: string | null;
};

export type Node = WorkNode | TendyNode;

export type Edge = {
  readonly from: string;
  readonly to: string;
  readonly words: string;
  readonly reached: string | null;
};

export type Drawn = {
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
};

const TENDY_WRITTEN =
  '["tendy", "its id", "lane"], its lane "" when it stands in none, or ["tendy", "its id", "lane", "one short line"] to say under its card where it stands';

const EDGE_WRITTEN =
  '["id it comes from", "id it goes to", "a few words"], its words "" when it has none, or written ["id it comes from", "id it goes to", "a few words", "a few words said on the node it goes to"] to say the edge on that node, before the other node\'s name, as "started by"';

const NODE_WRITTEN = `["id", "title", "one short line", "state", "lane", "web address"], its line "" when it has none, its state a few words or ["words", "tone"] or "" for none, its lane "" when it stands in none, and its web address an http or https address its title opens, or "" for none; a Tendy is written ${TENDY_WRITTEN}`;

const isSaid = (value: unknown): value is string =>
  isWords(value) && value.length > 0;

const stateOf = (value: unknown, id: string): Read<State | null> => {
  if (value === "") return read(null);
  if (isTone(value))
    return wrong(
      `the state of ${id} is ${value}, which is a tone and says nothing alone: write the state in words, with its tone if it has one, as ["merged", "good"]`,
    );
  if (isWords(value))
    return statedOf(value, "plain", `of ${id}`, "the node's line");
  if (isToned(value))
    return statedOf(value[0], value[1], `of ${id}`, "the node's line");
  return wrong(
    thisOneIs(
      `the state of ${id} is words, or words and a tone written ["merged", "good"] with a tone of ${TONE_NAMES}`,
      value,
    ),
  );
};

const laneOf = (lane: string): string | null => (lane === "" ? null : lane);

const WEB = ["http:", "https:"];

const addressOf = (value: unknown, id: string): Read<string | null> => {
  if (value === "") return read(null);
  if (
    isWords(value) &&
    URL.canParse(value) &&
    WEB.includes(new URL(value).protocol)
  )
    return read(value);
  return wrong(
    thisOneIs(
      `the web address of ${id} is an http or https address, or "" for none`,
      value,
    ),
  );
};

const laneWrong = (lane: string, id: string): readonly string[] => {
  if (wordsIn(lane) > NAME_WORDS)
    return [
      `a lane's name is at most ${NAME_WORDS} words, and the lane of ${id} holds ${wordsIn(lane)}`,
    ];
  return longWordIn(lane, `the lane of ${id} has`);
};

const idWrong = (id: string): readonly string[] =>
  longWordIn(id, "a node's id has");

const lineWrong = (line: string, id: string): readonly string[] => {
  if (wordsIn(line) > NODE_LINE_WORDS)
    return [
      `a node's line holds at most ${NODE_LINE_WORDS} words, and the line of ${id} holds ${wordsIn(line)}`,
    ];
  return longWordIn(line, `the line of ${id} has`);
};

type Fourth =
  | { readonly kind: "none" }
  | { readonly kind: "said"; readonly words: string }
  | { readonly kind: "wrong" };

const fourthOf = (value: readonly unknown[]): Fourth => {
  if (value.length === 3) return { kind: "none" };
  return value.length === 4 && isSaid(value[3])
    ? { kind: "said", words: value[3] }
    : { kind: "wrong" };
};

const saidOf = (fourth: Fourth): string | null =>
  fourth.kind === "said" ? fourth.words : null;

const tendyOf = (value: readonly unknown[]): Read<Node> => {
  const fourth = fourthOf(value);
  if (fourth.kind === "wrong" || !isSaid(value[1]) || !isWords(value[2]))
    return wrong(thisOneIs(`a Tendy is written ${TENDY_WRITTEN}`, value));
  const line = saidOf(fourth);
  const reasons = [
    ...idWrong(value[1]),
    ...laneWrong(value[2], value[1]),
    ...(line === null ? [] : lineWrong(line, value[1])),
  ];
  return reasons.length > 0
    ? wrong(...reasons)
    : read({ kind: "tendy", id: value[1], lane: laneOf(value[2]), line });
};

const nodeOf = (value: unknown): Read<Node> => {
  if (Array.isArray(value) && value[0] === "tendy" && value.length !== 6)
    return tendyOf(value);
  if (
    !Array.isArray(value) ||
    value.length !== 6 ||
    !isSaid(value[0]) ||
    !isSaid(value[1]) ||
    !isWords(value[2]) ||
    !isWords(value[4])
  )
    return wrong(thisOneIs(`a node is written ${NODE_WRITTEN}`, value));
  const [id, title, line, given, lane, web] = value as [
    string,
    string,
    string,
    unknown,
    string,
    unknown,
  ];
  if (wordsIn(title) > NODE_TITLE_WORDS)
    return wrong(
      `a node's title holds at most ${NODE_TITLE_WORDS} words, and the title of ${id} holds ${wordsIn(title)}`,
    );
  if (wordsIn(line) > NODE_LINE_WORDS)
    return wrong(
      `a node's line holds at most ${NODE_LINE_WORDS} words, and the line of ${id} holds ${wordsIn(line)}`,
    );
  const address = addressOf(web, id);
  const reasons = [
    ...idWrong(id),
    ...longWordIn(title, `the title of ${id} has`),
    ...longWordIn(line, `the line of ${id} has`),
    ...laneWrong(lane, id),
    ...(address.kind === "wrong" ? address.reasons : []),
  ];
  if (reasons.length > 0 || address.kind === "wrong") return wrong(...reasons);
  const state = stateOf(given, id);
  return state.kind === "read"
    ? read({
        kind: "work",
        id,
        title,
        line,
        state: state.value,
        lane: laneOf(lane),
        address: address.value,
      })
    : state;
};

export const nodesOf = (value: unknown): Read<readonly Node[]> => {
  if (!Array.isArray(value) || value.length === 0)
    return wrong("a Graph holds at least one node");
  if (value.length > GRAPH_NODES)
    return wrong(
      `a Graph holds at most ${GRAPH_NODES} nodes, and this one holds ${value.length}`,
    );
  const nodes = all(value.map(nodeOf));
  if (nodes.kind === "wrong") return nodes;
  const ids = nodes.value.map((node) => node.id);
  const twice = ids.find((id, at) => ids.indexOf(id) !== at);
  return twice === undefined
    ? nodes
    : wrong(
        `two nodes have the id ${twice}: give each node its own id, so an edge can name it`,
      );
};

const reachedWrong = (
  reached: string | null,
  from: string,
  to: string,
): readonly string[] => {
  if (reached === null) return [];
  if (wordsIn(reached) > EDGE_WORDS)
    return [
      `the words said on ${to} for the edge from ${from} are at most ${EDGE_WORDS}, and these have ${wordsIn(reached)}`,
    ];
  return longWordIn(
    reached,
    `the words said on ${to} for the edge from ${from} have`,
  );
};

const edgeOf = (value: unknown): Read<Edge> => {
  const fourth = Array.isArray(value)
    ? fourthOf(value)
    : ({ kind: "wrong" } as const);
  if (
    !Array.isArray(value) ||
    fourth.kind === "wrong" ||
    !isSaid(value[0]) ||
    !isSaid(value[1]) ||
    !isWords(value[2])
  )
    return wrong(thisOneIs(`an edge is written ${EDGE_WRITTEN}`, value));
  const [from, to, said] = value as [string, string, string];
  const reached = saidOf(fourth);
  if (from === to)
    return wrong(
      `the edge from ${from} goes back to ${from}: an edge joins two nodes`,
    );
  if (wordsIn(said) > EDGE_WORDS)
    return wrong(
      `the words on an edge are at most ${EDGE_WORDS}, and the edge from ${from} to ${to} has ${wordsIn(said)}`,
    );
  const long = [
    ...longWordIn(said, `the words on the edge from ${from} to ${to} have`),
    ...reachedWrong(reached, from, to),
  ];
  return long.length > 0
    ? wrong(...long)
    : read({ from, to, words: said, reached });
};

export const edgesOf = (value: unknown): Read<readonly Edge[]> => {
  if (!Array.isArray(value))
    return wrong(`edges are a list, each written ${EDGE_WRITTEN}`);
  if (value.length > GRAPH_EDGES)
    return wrong(
      `a Graph holds at most ${GRAPH_EDGES} edges, and this one holds ${value.length}`,
    );
  const edges = all(value.map(edgeOf));
  if (edges.kind === "wrong") return edges;
  const pairs = edges.value.map((edge) => JSON.stringify([edge.from, edge.to]));
  const twice = edges.value.find((_, at) => pairs.indexOf(pairs[at]!) !== at);
  return twice === undefined
    ? edges
    : wrong(
        `the edge from ${twice.from} to ${twice.to} is given twice: give each edge once`,
      );
};

const unnamed = (
  nodes: readonly Node[],
  edges: readonly Edge[],
): readonly string[] => {
  const ids = nodes.map((node) => node.id);
  return edges.flatMap((edge) =>
    [edge.from, edge.to]
      .filter((id) => !ids.includes(id))
      .map(
        (id) =>
          `has an edge from ${edge.from} to ${edge.to}, and no node has the id ${id}: the ids are ${ids.join(", ")}`,
      ),
  );
};

const unlaned = (nodes: readonly Node[]): readonly string[] => {
  const laned = nodes.find((node) => node.lane !== null);
  const loose = nodes.find((node) => node.lane === null);
  return laned === undefined || loose === undefined
    ? []
    : [
        `puts ${laned.id} in the lane ${laned.lane} and ${loose.id} in none: when one node stands in a lane, every node does`,
      ];
};

const disagreeing = (
  nodes: readonly Node[],
  edges: readonly Edge[],
): readonly string[] => [...unlaned(nodes), ...unnamed(nodes, edges)];

export const graphOf = (
  nodesGiven: unknown,
  edgesGiven: unknown,
): Read<Drawn> => {
  const nodes = nodesOf(nodesGiven);
  const edges = edgesOf(edgesGiven);
  if (nodes.kind === "wrong" || edges.kind === "wrong")
    return wrong(
      ...[nodes, edges].flatMap((one) =>
        one.kind === "wrong" ? one.reasons : [],
      ),
    );
  const reasons = disagreeing(nodes.value, edges.value);
  return reasons.length > 0
    ? wrong(...reasons)
    : read({ nodes: nodes.value, edges: edges.value });
};

export const Graph = part({
  name: "Graph",
  description: `Boxes joined by arrows, for how work moves or what waits on what: Tend places every box and draws every arrow. A node is ${NODE_WRITTEN}; a state is at most ${STATE_WORDS} words, as "merged", drawn on the node in its tone, with a tone of ${TONE_NAMES}, and a tone never stands alone; the waits tone is only for what the person must answer, beside the Ask that asks it or a Fact(id, label, "garden.ask", "ask=<its id>", "state") that shows it, and a note with a waits state and neither is refused. A Tendy kept here stands as a node written ${TENDY_WRITTEN}, drawn as its card, which opens it; edges name it by its id. An edge is ${EDGE_WRITTEN}, each at most ${EDGE_WORDS} words; where a Graph stands in one column it draws no lines and says each edge on the node it goes to, and in one column the nodes stand in the order given, so give what comes first first. Nodes that share a lane stand in one labelled band, a lane named in at most ${NAME_WORDS} words; edges may go back round, and each edge is given once. At most ${GRAPH_NODES} nodes and ${GRAPH_EDGES} edges; a title and a line at most ${NODE_TITLE_WORDS} words each, and a word at most ${WORD_CHARS} characters.`,
  props: z
    .object({
      name: words,
      nodes: given(nodesOf, '[["cut", "Cut the branch", "", "", "", ""]]'),
      edges: given(edgesOf, '[["cut", "tests", ""]]'),
    })
    .superRefine((props, context) => {
      const nodes = nodesOf(props.nodes);
      const edges = edgesOf(props.edges);
      if (nodes.kind === "read" && edges.kind === "read")
        disagreeing(nodes.value, edges.value).forEach((message) =>
          context.addIssue({ code: "custom", message }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    "work",
    'work = Graph("How the kitchen work moves", [cut, tests, review, draft, page, colours], edges)',
    'cut = ["cut", "Cut the branch", "From main at noon", ["done", "good"], "Alder", ""]',
    'tests = ["tests", "Write the tests", "Three suites, one still red", ["one red suite", "warn"], "Alder", ""]',
    'review = ["review", "Review", "", "", "Alder", ""]',
    'draft = ["draft", "Open the draft", "", "", "Alder", "https://example.com/pull/812"]',
    'page = ["page", "Wire the page", "Needs the new branch", "not started", "Birch", ""]',
    'colours = ["colours", "Choose the colours", "Two to pick from", ["not started", "plain"], "Birch", ""]',
    'edges = [["cut", "tests", ""], ["tests", "review", ""], ["review", "tests", "changes asked"], ["review", "draft", "approved"], ["cut", "page", "branch"], ["page", "colours", ""]]',
  ),
});

export const tendiesOf = (nodes: unknown): readonly string[] => {
  const read = nodesOf(nodes);
  return read.kind === "read"
    ? read.value.flatMap((node) => (node.kind === "tendy" ? [node.id] : []))
    : [];
};
