import { z } from "zod/v4";

import { read, wrong, type Read, type State, type Tone } from "../../given";
import { placedIn } from "../../language";
import { bothWidths, holdsNamed, part, words } from "../../part";
import { Edge } from "../edge/edge";
import { Entity } from "../entity/entity";
import { Group } from "../group/group";
import { Look } from "../look/look";
import { Node } from "../node/node";
import { Pin } from "../pin/pin";
import { TendyNode } from "../tendynode/tendynode";
import { SIGNED } from "./diagram.signature";
import {
  CHANGES,
  detailLinesOf,
  DIAGRAM_EDGES,
  DIAGRAM_FLAT_LIMIT,
  DIAGRAM_KINDS,
  DIAGRAM_MAX_DEGREE,
  DIAGRAM_MAX_DEPTH,
  DIAGRAM_NODES,
  DIAGRAM_PINS,
  diagramStateOf,
  EDGE_STYLES,
  entityFieldsOf,
  type ChangeKind,
  type DiagramKind,
  type EdgeStyle,
  type EntityField,
} from "./shared";

export type DiagramWorkNode = {
  readonly kind: "node";
  readonly id: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly state: State | null;
  readonly change: ChangeKind;
  readonly group: string | null;
};

export type DiagramEntityNode = {
  readonly kind: "entity";
  readonly id: string;
  readonly title: string;
  readonly fields: readonly EntityField[];
  readonly state: State | null;
  readonly change: ChangeKind;
  readonly group: string | null;
};

export type DiagramTendyNode = {
  readonly kind: "tendy";
  readonly id: string;
  readonly line: string;
  readonly group: string | null;
};

export type DiagramNode =
  DiagramWorkNode | DiagramEntityNode | DiagramTendyNode;

export type DiagramGroup = {
  readonly id: string;
  readonly title: string;
  readonly change: ChangeKind;
  readonly parent: string | null;
  readonly depth: number;
};

export type DiagramEdge = {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly style: EdgeStyle;
  readonly cardinality: string;
  readonly change: ChangeKind;
};

export type DiagramPin = {
  readonly target: string;
  readonly mark: string;
  readonly note: string;
  readonly tone: Tone;
};

export type DiagramModel = {
  readonly nodes: readonly DiagramNode[];
  readonly groups: readonly DiagramGroup[];
  readonly edges: readonly DiagramEdge[];
  readonly pins: readonly DiagramPin[];
  readonly looks: readonly string[];
};

const isChange = (value: unknown): value is ChangeKind =>
  (CHANGES as readonly unknown[]).includes(value);

const isEdgeStyle = (value: unknown): value is EdgeStyle =>
  (EDGE_STYLES as readonly unknown[]).includes(value);

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

type Collected = {
  readonly nodes: DiagramNode[];
  readonly groups: DiagramGroup[];
  readonly edges: DiagramEdge[];
  readonly pins: DiagramPin[];
  readonly looks: string[];
  readonly reasons: string[];
};

const collectChild = (
  child: unknown,
  group: string | null,
  depth: number,
  out: Collected,
): void => {
  const placed = placedIn(child);
  if (placed === null) return;
  if (placed.part === Node.name) {
    const id = textOf(placed.props.id);
    const title = textOf(placed.props.title);
    const detail = detailLinesOf(placed.props.lines);
    const state = diagramStateOf(placed.props.state, `of ${id}`);
    const change = isChange(placed.props.change) ? placed.props.change : "same";
    if (
      id !== "" &&
      title !== "" &&
      detail.kind === "read" &&
      state.kind === "read"
    ) {
      out.nodes.push({
        kind: "node",
        id,
        title,
        lines: detail.value,
        state: state.value,
        change,
        group,
      });
    }
    return;
  }
  if (placed.part === Entity.name) {
    const id = textOf(placed.props.id);
    const title = textOf(placed.props.title);
    const fields = entityFieldsOf(placed.props.fields);
    const state = diagramStateOf(placed.props.state, `of ${id}`);
    const change = isChange(placed.props.change) ? placed.props.change : "same";
    if (
      id !== "" &&
      title !== "" &&
      fields.kind === "read" &&
      state.kind === "read"
    ) {
      out.nodes.push({
        kind: "entity",
        id,
        title,
        fields: fields.value,
        state: state.value,
        change,
        group,
      });
    }
    return;
  }
  if (placed.part === TendyNode.name) {
    const id = textOf(placed.props.id);
    if (id !== "")
      out.nodes.push({
        kind: "tendy",
        id,
        line: textOf(placed.props.line),
        group,
      });
    return;
  }
  if (placed.part === Group.name) {
    const id = textOf(placed.props.id);
    const title = textOf(placed.props.title);
    const change = isChange(placed.props.change) ? placed.props.change : "same";
    if (depth > DIAGRAM_MAX_DEPTH) {
      out.reasons.push(
        `group "${id || title}" is nested ${depth} levels deep; a Diagram nests Groups at most ${DIAGRAM_MAX_DEPTH} levels deep`,
      );
      return;
    }
    if (id !== "" && title !== "")
      out.groups.push({ id, title, change, parent: group, depth });
    const inner = Array.isArray(placed.props.children)
      ? placed.props.children
      : [];
    inner.forEach((nested) =>
      collectChild(nested, id === "" ? group : id, depth + 1, out),
    );
    return;
  }
  if (placed.part === Edge.name) {
    const from = textOf(placed.props.from);
    const to = textOf(placed.props.to);
    const style = isEdgeStyle(placed.props.style)
      ? placed.props.style
      : "solid";
    const change = isChange(placed.props.change) ? placed.props.change : "same";
    if (from !== "" && to !== "")
      out.edges.push({
        from,
        to,
        label: textOf(placed.props.label),
        style,
        cardinality: textOf(placed.props.cardinality),
        change,
      });
    return;
  }
  if (placed.part === Pin.name) {
    const target = textOf(placed.props.target);
    const mark = textOf(placed.props.mark);
    const note = textOf(placed.props.note);
    const tone = textOf(placed.props.tone) as Tone;
    if (target !== "" && mark !== "" && note !== "")
      out.pins.push({ target, mark, note, tone });
    return;
  }
  if (placed.part === Look.name) {
    const target = textOf(placed.props.target);
    if (target !== "") out.looks.push(target);
  }
};

const duplicateIdsIn = (ids: readonly string[]): readonly string[] => {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  ids.forEach((id) => {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  });
  return [...dupes].map(
    (id) =>
      `two elements share the id "${id}": give every Node, Entity, TendyNode and Group its own id`,
  );
};

const duplicateTitlesIn = (
  nodes: readonly DiagramNode[],
): readonly string[] => {
  const seen = new Set<string>();
  const reasons: string[] = [];
  nodes.forEach((node) => {
    if (node.kind === "tendy") return;
    const key = `${node.group ?? ""}::${node.title.trim().toLowerCase()}`;
    if (seen.has(key))
      reasons.push(
        `two boxes in the same group share the title "${node.title}": give each a distinct concise name`,
      );
    seen.add(key);
  });
  return reasons;
};

const edgeProblemsIn = (
  edges: readonly DiagramEdge[],
  ids: readonly string[],
): readonly string[] => {
  const idSet = new Set(ids);
  const missing = edges.flatMap((edge) =>
    [edge.from, edge.to]
      .filter((id) => !idSet.has(id))
      .map(
        (id) =>
          `Edge from "${edge.from}" to "${edge.to}" names unknown id "${id}": valid ids are ${ids.join(", ")}`,
      ),
  );
  const seen = new Set<string>();
  const dupes: string[] = [];
  edges.forEach((edge) => {
    const key = `${edge.from}->${edge.to}::${edge.label}`;
    if (seen.has(key))
      dupes.push(
        `Edge from "${edge.from}" to "${edge.to}"${edge.label === "" ? "" : ` ("${edge.label}")`} is given twice`,
      );
    seen.add(key);
  });
  return [...missing, ...dupes];
};

const degreeProblemsIn = (edges: readonly DiagramEdge[]): readonly string[] => {
  const counts = new Map<string, number>();
  edges.forEach((edge) => {
    counts.set(edge.from, (counts.get(edge.from) ?? 0) + 1);
    if (edge.to !== edge.from)
      counts.set(edge.to, (counts.get(edge.to) ?? 0) + 1);
  });
  return [...counts.entries()]
    .filter(([, count]) => count > DIAGRAM_MAX_DEGREE)
    .map(
      ([id, count]) =>
        `"${id}" has ${count} edges (at most ${DIAGRAM_MAX_DEGREE}): group related nodes in Groups or split into focused Tabs or Branches so the diagram stays readable`,
    );
};

const pinProblemsIn = (
  pins: readonly DiagramPin[],
  ids: readonly string[],
  edges: readonly DiagramEdge[],
): readonly string[] => {
  const idSet = new Set(ids);
  const edgeKeys = new Set(edges.map((edge) => `${edge.from}->${edge.to}`));
  return pins
    .filter((pin) => !idSet.has(pin.target) && !edgeKeys.has(pin.target))
    .map(
      (pin) =>
        `Pin "${pin.mark}" targets "${pin.target}", which matches no element or edge ("from->to"): valid ids are ${ids.join(", ")}`,
    );
};

const lookProblemsIn = (
  looks: readonly string[],
  nodes: readonly DiagramNode[],
): readonly string[] => {
  const boxes = nodes
    .filter((node) => node.kind !== "tendy")
    .map((node) => node.id);
  const unknown = looks
    .filter((target) => !boxes.includes(target))
    .map(
      (target) =>
        `Look targets "${target}", which matches no Node or Entity: valid ids are ${boxes.join(", ")}`,
    );
  const twice = [
    ...new Set(looks.filter((target, at) => looks.indexOf(target) !== at)),
  ].map((target) => `"${target}" has two Looks: give each box at most one`);
  return [...unknown, ...twice];
};

export type DiagramFrom = "a writer" | "a schema";

const structuralProblemsIn = (
  out: Collected,
  kind: DiagramKind,
  from: DiagramFrom,
): readonly string[] => {
  const ids = [
    ...out.nodes.map((node) => node.id),
    ...out.groups.map((group) => group.id),
  ];
  const reasons: string[] = [...out.reasons];
  if (out.nodes.length === 0)
    reasons.push("a Diagram holds at least one Node, Entity or TendyNode");
  if (out.nodes.length > DIAGRAM_NODES)
    reasons.push(
      `a Diagram holds at most ${DIAGRAM_NODES} nodes, and this one holds ${out.nodes.length}`,
    );
  if (out.edges.length > DIAGRAM_EDGES)
    reasons.push(
      `a Diagram holds at most ${DIAGRAM_EDGES} edges, and this one holds ${out.edges.length}`,
    );
  if (out.pins.length > DIAGRAM_PINS)
    reasons.push(
      `a Diagram holds at most ${DIAGRAM_PINS} Pins, and this one holds ${out.pins.length}`,
    );
  if (
    from === "a writer" &&
    out.nodes.length >= DIAGRAM_FLAT_LIMIT &&
    out.edges.length === 0 &&
    out.groups.length === 0
  ) {
    reasons.push(
      `this ${kind} Diagram has ${out.nodes.length} nodes with no Edges and no Groups: a flat list belongs in a Table or Board, or join related items with Edges and Groups`,
    );
  }
  return [
    ...reasons,
    ...duplicateIdsIn(ids),
    ...(from === "a writer" ? duplicateTitlesIn(out.nodes) : []),
    ...edgeProblemsIn(out.edges, ids),
    ...(from === "a writer" ? degreeProblemsIn(out.edges) : []),
    ...pinProblemsIn(out.pins, ids, out.edges),
    ...lookProblemsIn(out.looks, out.nodes),
  ];
};

export const diagramOf = (
  children: readonly unknown[],
  kind: DiagramKind,
  from: DiagramFrom = "a writer",
): Read<DiagramModel> => {
  const out: Collected = {
    nodes: [],
    groups: [],
    edges: [],
    pins: [],
    looks: [],
    reasons: [],
  };
  children.forEach((child) => collectChild(child, null, 1, out));
  const reasons = structuralProblemsIn(out, kind, from);
  return reasons.length > 0
    ? wrong(...reasons)
    : read({
        nodes: out.nodes,
        groups: out.groups,
        edges: out.edges,
        pins: out.pins,
        looks: out.looks,
      });
};

export const Diagram = part({
  name: "Diagram",
  description:
    'A readable, auto-laid-out visual diagram ("flow", "erd" or "map") composed of Groups, Nodes, Entities, TendyNodes, Edges, anchored Pins and Looks the person can press on a box. Tend places every box, routes every arrow to minimize crossings, and places Pins clear of boxes.',
  props: z
    .object({
      name: words,
      kind: z.enum(DIAGRAM_KINDS),
      children: holdsNamed(
        Group.name,
        Node,
        Entity,
        TendyNode,
        Edge,
        Pin,
        Look,
      ),
    })
    .superRefine((props, context) => {
      const checked = diagramOf(props.children, props.kind);
      if (checked.kind === "wrong")
        checked.reasons.forEach((message) =>
          context.addIssue({ code: "custom", message }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "arch",
    'arch = Diagram("Sync pipeline", "flow", [daemon, remote, e1, e2, p1, p2])',
    'daemon = Group("daemon", "Daemon", "same", [watch, queue])',
    'watch = Node("watch", "File watcher", ["polls worktree", "emits paths"], ["live", "good"], "same")',
    'queue = Node("queue", "Sync queue", ["50 ms batch", "dedupes paths"], ["bottleneck", "warn"], "changed")',
    'remote = Group("remote", "Linked machine", "added", [recv])',
    'recv = Node("recv", "RPC receiver", ["verifies seal", "applies patch"], "", "added")',
    'e1 = Edge("watch", "queue", "paths", "solid", "", "same")',
    'e2 = Edge("queue", "recv", "sealed batch", "dashed", "", "added")',
    'p1 = Pin("queue", "1", "Unbounded memory growth under burst today.", "warn")',
    'p2 = Pin("queue->recv", "2", "New retry boundary with backoff.", "plain")',
  ),
});
