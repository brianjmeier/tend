import {
  policiesOf,
  policyWords,
} from "../../../kit/src/parts/policies/policies";
import { KIT_LANGUAGE } from "../../../kit/src/kit";
import { risksOf, UNPREVENTED } from "../../../kit/src/parts/risks/risks";
import { placedIn, type Placed } from "../../../kit/src/language";
import {
  diagramOf,
  type DiagramModel,
} from "../../../kit/src/parts/diagram/diagram";
import { graphOf, type Drawn } from "../../../kit/src/parts/graph/graph";
import { chartOf } from "../../../kit/src/parts/chart/chart";
import { rowsOf } from "../../../kit/src/parts/table/table";
import { isVideo } from "../../../protocol/src/media";
import { pageIdsOf } from "../../../protocol/src/page-check";
import { noteNameOf } from "../../../tend/src/describe";
import type { BoardScope } from "../../../tend/src/tend";

type Group = {
  kind: "group";
  names: readonly string[];
  title: string;
  columns: boolean;
  children: readonly Block[];
};
type Chart = {
  kind: "chart";
  title: string;
  model: DiagramModel;
  nameOf: NameOf;
};
export type Block =
  | Group
  | Chart
  | { kind: "fragment"; text: string; ids: readonly string[] }
  | { kind: "page"; text: string; html: string }
  | {
      kind:
        "unread" | "title" | "text" | "code" | "markdown" | "html" | "badge";
      text: string;
    }
  | {
      kind: "table";
      columns: readonly string[];
      rows: readonly (readonly string[])[];
    };

type NameOf = (id: string) => string;

export const group = (
  names: readonly string[],
  title: string,
  children: readonly Block[],
  columns: boolean,
): Group => ({ kind: "group", names, title, children, columns });
export const text = (text: string): Block => ({ kind: "text", text });

export const graph = (title: string, drawn: Drawn, nameOf: NameOf): Chart => {
  const lanes = new Set(
    drawn.nodes.flatMap((node) => (node.lane === null ? [] : [node.lane])),
  );
  const model: DiagramModel = {
    groups: [...lanes].map((id) => ({
      id,
      title: id,
      parent: null,
      change: "same",
      depth: 1,
    })),
    nodes: drawn.nodes.map((node) => {
      if (node.kind === "tendy")
        return {
          kind: "tendy",
          id: node.id,
          line: node.line ?? "",
          group: node.lane,
        };
      return {
        kind: "node",
        id: node.id,
        title: node.title,
        lines: [node.line],
        state: node.state,
        change: "same",
        group: node.lane,
      };
    }),
    edges: drawn.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      label: edge.words,
      style: "solid",
      change: "same",
      cardinality: "",
    })),
    pins: [],
    looks: [],
  };
  return { kind: "chart", title, model, nameOf };
};

const words = (value: unknown): string =>
  typeof value === "string" ? value : "";
const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];
const line = (value: unknown): string => list(value).map(String).join(" · ");

const unread = (name: string, reasons: readonly string[]): Block[] => [
  { kind: "unread", text: `Tend cannot draw ${name}. ${reasons.join(" ")}` },
];

const blocksOf = (
  { part, props }: Placed,
  children: readonly Block[],
  nameOf: NameOf,
): readonly Block[] => {
  const name = words(props.name);
  switch (part) {
    case "Diagram": {
      const kind = props.kind;
      if (kind !== "flow" && kind !== "erd" && kind !== "map") return [];
      const model = diagramOf(list(props.children));
      if (model.kind === "wrong") return unread(name, model.reasons);
      return [{ kind: "chart", title: name, model: model.value, nameOf }];
    }
    case "Migration": {
      const left = list(props.undrawn).map((one) =>
        text(`Not drawn: ${words(one)}`),
      );
      if (list(props.children).length === 0)
        return [group([], name, left, false)];
      const model = diagramOf(list(props.children));
      if (model.kind === "wrong") return unread(name, model.reasons);
      return [
        { kind: "chart", title: name, model: model.value, nameOf },
        ...left,
      ];
    }
    case "Policies": {
      const tables = policiesOf(props.tables);
      if (tables.kind === "wrong") return unread("Policies", tables.reasons);
      return tables.value.map((one) =>
        group(
          [],
          [one.table, one.security && `row security ${one.security}`]
            .filter(Boolean)
            .join(" · "),
          one.rules.map((rule) => text(policyWords(rule))),
          false,
        ),
      );
    }
    case "Risks": {
      const read = risksOf(props.rows);
      if (read.kind === "wrong") return unread("Risks", read.reasons);
      return read.value.map(({ risk, prevention, state }) =>
        text(
          [
            risk,
            state === "prevented"
              ? `Prevention: ${prevention}`
              : [UNPREVENTED[state], prevention].filter(Boolean).join(": "),
          ].join("\n"),
        ),
      );
    }
    case "Graph": {
      const drawn = graphOf(props.nodes, props.edges);
      if (drawn.kind === "wrong") return unread(name, drawn.reasons);
      return [graph(name, drawn.value, nameOf)];
    }
    case "Table": {
      const read = rowsOf(props.rows);
      if (read.kind === "wrong") return unread(name, read.reasons);
      const sets =
        read.value.kind === "groups"
          ? read.value.groups
          : [{ name: "", rows: read.value.rows }];
      return [
        group(
          [],
          name,
          sets.map((set) =>
            group(
              [],
              set.name,
              [
                {
                  kind: "table",
                  columns: list(props.columns).map(words),
                  rows: set.rows.map((row) =>
                    row.cells.map((cell) => cell.words),
                  ),
                },
              ],
              false,
            ),
          ),
          false,
        ),
      ];
    }
    case "Chart": {
      const read = chartOf(props.columns, props.rows);
      if (read.kind === "wrong") return unread(name, read.reasons);
      return [
        group(
          [],
          name,
          [
            text(words(props.up)),
            {
              kind: "table",
              columns: [
                read.value.across,
                ...read.value.series.map((series) => series.name),
              ],
              rows: list(props.rows).map((row) => list(row).map(String)),
            },
          ],
          false,
        ),
      ];
    }
    case "Code":
      return [
        group(
          [],
          words(props.title),
          [
            { kind: "code", text: list(props.lines).join("\n") },
            ...list(props.annotations).map((one) => text(line(one))),
          ],
          false,
        ),
      ];
    case "CodeLine":
      return [{ kind: "code", text: words(props.code) }];
    case "Media":
      return [
        text(
          `${isVideo(words(props.source)) ? "Video" : "Image"}: ${words(props.caption)}`,
        ),
      ];
    case "Markdown":
      return [{ kind: "markdown", text: words(props.text) }];
    case "Title":
      return [{ kind: "title", text: words(props.words) }];
    case "Label":
    case "Badge":
      return [{ kind: "badge", text: words(props.words) }];
    case "Text":
      return [text(words(props.words))];
    case "Press":
      return [{ kind: "badge", text: words(props.word) }];
    case "Decision":
      return [text(words(props.ask))];
    case "Meter":
      return [text(`${words(props.words)} · ${props.done} / ${props.of}`)];
    case "Reading":
      return [
        group(
          [],
          name,
          [text(words(props.value)), text(words(props.note))],
          false,
        ),
      ];
    case "Banner":
      return [
        group(
          [],
          words(props.words),
          [text(words(props.says)), ...children],
          false,
        ),
      ];
    case "Explain": {
      const details = [
        "questions",
        "context",
        "uses",
        "change",
        "open",
        "risks",
        "untested",
        "decisions",
      ].flatMap((key) => {
        const items = list(props[key]).map((row) =>
          text(typeof row === "string" ? row : line(row)),
        );
        return items.length === 0
          ? []
          : [group([], key[0]!.toUpperCase() + key.slice(1), items, false)];
      });
      return [text(line(props.finding)), ...details];
    }
    case "Card": {
      const [first, ...rest] = children;
      if (first?.kind === "title" && rest.length > 0)
        return [group([], first.text, rest, false)];
      return [group([], "", children, false)];
    }
    case "Side":
      return [group([], words(props.label), children, false)];
    case "Branch": {
      const state = Array.isArray(props.state)
        ? words(props.state[0])
        : words(props.state);
      return [
        group(
          [],
          name,
          [
            ...[state, words(props.summary)].filter(Boolean).map(text),
            ...children,
          ],
          false,
        ),
      ];
    }
    case "Stack":
      return props.as === "stack" ? children : [group([], "", children, true)];
    case "Section":
      return [group([], name, children, props.as !== "stack")];
    case "Column":
    case "Tabs":
    case "Tab":
    case "Branches":
      return [group([], name, children, false)];
    case "Compare":
    case "Split":
    case "Board":
      return [group([], name, children, true)];
    default:
      return children;
  }
};

export const descriptionBlocks = (
  description: string,
  nameOf: NameOf,
): readonly Block[] => {
  const visit = (value: unknown): readonly Block[] => {
    const placed = placedIn(value);
    if (placed === null) return [];
    const children =
      placed.part === "Diagram" || placed.part === "Migration"
        ? []
        : list(placed.props.children).flatMap(visit);
    const blocks = blocksOf(placed, children, nameOf);
    if (
      blocks.length === 0 ||
      placed.statement === null ||
      placed.statement === "root"
    )
      return blocks;
    const names = [placed.statement];
    if (placed.part === "Card") names.push(noteNameOf(placed.statement));
    const [first] = blocks;
    if (
      blocks.length === 1 &&
      first?.kind === "group" &&
      first.names.length === 0
    )
      return [{ ...first, names }];
    return [group(names, "", blocks, false)];
  };
  return visit(KIT_LANGUAGE.parse(description).root);
};

const chartsIn = (block: Block): Chart[] => {
  if (block.kind === "chart") return [block];
  return block.kind === "group" ? block.children.flatMap(chartsIn) : [];
};

const subset = (chart: Chart, ids: ReadonlySet<string>): Chart => {
  const { groups, nodes, edges, pins, looks } = chart.model;
  const kept = nodes.filter((node) => ids.has(node.id));
  const parents = new Set(kept.map((node) => node.group));
  for (const group of [...groups].reverse())
    if (parents.has(group.id)) parents.add(group.parent);
  const containers = groups.filter((g) => parents.has(g.id));
  const targets = new Set(ids);
  for (const group of containers)
    if (!nodes.some((node) => node.id === group.id)) targets.add(group.id);
  const between = edges.filter(
    (edge) => targets.has(edge.from) && targets.has(edge.to),
  );
  for (const edge of between) targets.add(`${edge.from}->${edge.to}`);
  return {
    ...chart,
    model: {
      nodes: kept,
      edges: between,
      groups: containers,
      pins: pins.filter((pin) => targets.has(pin.target)),
      looks: looks.filter((target) => ids.has(target)),
    },
  };
};

type Selected =
  | { kind: "selected"; blocks: readonly Block[] }
  | { kind: "refused"; why: string };

const selected = (blocks: readonly Block[]): Selected => {
  const check = (block: Block): string[] => {
    if (block.kind === "group") return block.children.flatMap(check);
    return block.kind === "unread" ? [block.text] : [];
  };
  const [problem] = blocks.flatMap(check);
  return problem
    ? { kind: "refused", why: problem }
    : { kind: "selected", blocks };
};

export const selectBlocks = (
  blocks: readonly Block[],
  scope: BoardScope,
): Selected => {
  if (blocks.length === 0)
    return { kind: "refused", why: "Your board has no content to export." };
  if (scope.kind === "whole") return selected(blocks);
  const { elements } = scope;
  if (elements.length === 0)
    return {
      kind: "refused",
      why: 'Name at least one element, or export { kind: "whole" } for the whole board.',
    };
  const named = new Map<string, Set<Block>>();
  const add = (key: string, block: Block) => {
    const matches = named.get(key) ?? new Set<Block>();
    matches.add(block);
    named.set(key, matches);
  };
  const index = (block: Block) => {
    if (block.kind === "group" || block.kind === "chart") {
      if (block.title) add(block.title, block);
    }
    if (block.kind === "group") {
      for (const name of block.names) add(name, block);
      block.children.forEach(index);
    }
  };
  blocks.forEach(index);
  const whole = new Set<Block>();
  const parts = new Map<Block, Set<string>>();
  const include = (block: Block, id: string) => {
    const ids = parts.get(block) ?? new Set<string>();
    ids.add(id);
    parts.set(block, ids);
  };
  for (const element of elements) {
    const at = named.has(element) ? -1 : element.search(/[/#]/);
    const name = at === -1 ? element : element.slice(0, at);
    const matches = named.get(name);
    if (!matches || matches.size !== 1)
      return {
        kind: "refused",
        why: `${element} must identify one board element. Available names include ${[...named.keys()].slice(0, 40).join(", ")}.`,
      };
    const match = [...matches][0]!;
    if (at === -1) whole.add(match);
    else if (element[at] === "#") {
      const id = element.slice(at + 1);
      const page = match.kind === "group" ? match.children[0] : null;
      if (
        page?.kind !== "html" ||
        pageIdsOf(page.text).filter((one) => one === id).length !== 1
      ) {
        return {
          kind: "refused",
          why: `${element} must name one HTML element. Use the page name followed by # and its element id.`,
        };
      }
      include(page, id);
    } else {
      const id = element.slice(at + 1);
      const charts = chartsIn(match).filter((chart) =>
        chart.model.nodes.some((node) => node.id === id),
      );
      if (charts.length !== 1)
        return {
          kind: "refused",
          why: `${element} must identify one node. Use the diagram statement name followed by / and a node id.`,
        };
      include(charts[0]!, id);
    }
  }
  const pick = (block: Block): Block[] => {
    if (whole.has(block)) return [block];
    if (block.kind === "group") return block.children.flatMap(pick);
    const ids = parts.get(block);
    if (!ids) return [];
    if (block.kind === "html")
      return [{ kind: "fragment", text: block.text, ids: [...ids] }];
    return block.kind === "chart" ? [subset(block, ids)] : [];
  };
  return selected(blocks.flatMap(pick));
};
