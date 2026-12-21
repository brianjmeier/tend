import { problemsIn } from "../../../packages/kit/src/check";
import { partsIn } from "../../../packages/kit/src/presses";
import { partNamed } from "../../../packages/kit/src/kit";
import { placedIn, type Placed } from "../../../packages/kit/src/language";
import {
  codeAnnotationsOf,
  codeLinesOf,
} from "../../../packages/kit/src/parts/code/code";
import { diagramOf } from "../../../packages/kit/src/parts/diagram/diagram";
import { graphOf } from "../../../packages/kit/src/parts/graph/graph";
import type { TrialRecord } from "./grade";
import { notesOf } from "./walkthrough-grade";
import type { VisualDiff } from "./visual-diffs";

export type ImageAnswer = {
  choices: string[];
  from: string;
  to: string;
  explanation: string;
  sameInput?: boolean;
  distinctRules?: boolean;
};

const clean = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const sourceLine = (line: string) => line.trim().replace(/^([+-])\s*/, "$1");
const changes = (patch: string) =>
  patch
    .split("\n")
    .filter((line) => /^[+-](?![+-])/.test(line))
    .map(sourceLine)
    .filter((line) => /[a-zA-Z]{2}/.test(line));

const supported = (code: Placed, lines: string[]) => {
  const shown = codeLinesOf(code.props.lines);
  const marks = codeAnnotationsOf(code.props.annotations);
  return (
    code.props.kind === "diff" &&
    shown.kind === "read" &&
    marks.kind === "read" &&
    marks.value.some(({ line }) =>
      lines.includes(sourceLine(shown.value[line - 1] ?? "")),
    )
  );
};

type Route = { from: string; to: string; label: string; change: string };
function routesOf({ part, props }: Placed): Route[] {
  const names = new Map<string, string>();
  if (part === "Diagram" && Array.isArray(props.children)) {
    const m = diagramOf(
      props.children,
      props.kind === "map" ? "map" : props.kind === "erd" ? "erd" : "flow",
    );
    if (m.kind !== "read") return [];
    for (const item of [...m.value.groups, ...m.value.nodes])
      if ("title" in item) names.set(item.id, item.title);
    return m.value.edges.map(({ from, to, label, change }) => ({
      from: names.get(from) ?? "",
      to: names.get(to) ?? "",
      label,
      change,
    }));
  }
  const g = graphOf(props.nodes, props.edges);
  if (g.kind !== "read") return [];
  for (const item of g.value.nodes)
    if (item.kind === "work") names.set(item.id, item.title);
  return g.value.edges.map(({ from, to, words }) => ({
    from: names.get(from) ?? "",
    to: names.get(to) ?? "",
    label: words,
    change: "same",
  }));
}

// Rebuild only diagram primitives. No board title, prose, code, annotation,
// action, pin or statement name crosses the image boundary.
const looksLikeCode = (v: string) =>
  /(?:[`{};]|[!=]=|=>|&&|\|\||\w+\.\w+|\w+\(|--[a-z]|\breturn\s+\w+[;(])/i.test(
    v,
  );
const draw = (
  item: Placed,
  mask: (key: string, v: unknown) => unknown,
): string => {
  const args = partNamed(item.part)!.signed.map(([key]) => {
    const value = item.props[key];
    if (["id", "from", "to"].includes(key)) return JSON.stringify(value);
    if (item.part === "Graph" && key === "nodes" && Array.isArray(value)) {
      // Graph work nodes have an optional URL, which does not appear in the image.
      return JSON.stringify(
        value.map((row) =>
          Array.isArray(row) && row.length === 6
            ? [...row.slice(0, 5), ""]
            : row,
        ),
        mask,
      );
    }
    if (key !== "children" || !Array.isArray(value))
      return JSON.stringify(value, mask);
    return (
      "[" +
      value
        .flatMap((child: unknown) => {
          const next = placedIn(child);
          return next && ["Group", "Node", "Entity", "Edge"].includes(next.part)
            ? [draw(next, mask)]
            : [];
        })
        .join(",") +
      "]"
    );
  });
  return item.part + "(" + args.join(",") + ")";
};

export function visualPlan(record: TrialRecord, diff: VisualDiff) {
  const lines = changes(diff.patch);
  const hidden = new Map<string, string>();
  const mask = (_key: string, v: unknown) => {
    if (
      typeof v !== "string" ||
      (!looksLikeCode(v) && !lines.some((line) => v.includes(line.slice(1))))
    )
      return v;
    if (!hidden.has(v)) hidden.set(v, "… " + (hidden.size + 1));
    return hidden.get(v);
  };
  let first: "visual" | "source" | undefined;
  let evidence = false;
  const claims: { line: string; note: string; signed: boolean }[] = [];
  const walk = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(walk);
    const item = placedIn(value);
    if (!item) return [];
    const { part, props } = item;
    if (part === "Code" || part === "CodeLine") {
      first ??= "source";
      if (part === "Code") {
        if (supported(item, lines)) evidence = true;
        const shown = codeLinesOf(props.lines),
          marks = codeAnnotationsOf(props.annotations);
        if (shown.kind === "read" && marks.kind === "read")
          for (const mark of marks.value) {
            const line = shown.value[mark.line - 1] ?? "";
            claims.push({
              line,
              note: mark.note,
              signed: props.kind === "diff" && lines.includes(sourceLine(line)),
            });
          }
      }
      return [];
    }
    if (part === "Diagram" || part === "Graph") {
      const routes = routesOf(item).filter(
        (r) => r.from && r.to && r.from !== r.to,
      );
      if (!routes.length) return [];
      first ??= "visual";
      return [draw(item, mask)];
    }
    const panes = props.children;
    if (!Array.isArray(panes)) return [];
    // A tab is selected by name in the app. A later duplicate is unreachable.
    const seen = new Set<unknown>();
    const children = panes.flatMap((child) => {
      if (part === "Tabs") {
        const name = placedIn(child)?.props.name;
        if (seen.has(name)) return [];
        seen.add(name);
      }
      return walk(child);
    });
    if (!children.length) return [];
    if (
      ["Compare", "Tabs", "Branches"].includes(part) &&
      children.length === 2 &&
      !children.some((child) => child.includes("Split("))
    )
      return ['Split("equal",[' + children.join(",") + "])"];
    if (["Tab", "Branch", "Side"].includes(part)) {
      const label = JSON.stringify(props.label ?? props.name, mask);
      return ["Card([Title(" + label + ")," + children.join(",") + "])"];
    }
    return children;
  };
  const diagrams = notesOf(record).flatMap((note) => walk(note.props.children));
  const view = diagrams.length
    ? 'root = Stack("stack", [' + diagrams.join(",") + "])"
    : null;
  // Omitted dynamic nodes can leave an edge dangling. Fail that trial
  // without sending a renderer error message to the reader.
  const drawing = view && !problemsIn(view).length ? view : null;
  const paths = drawing
    ? partsIn(drawing)
        .filter((p) => p.part === "Diagram" || p.part === "Graph")
        .map((p) =>
          routesOf(p).filter(
            (r) =>
              r.from &&
              r.to &&
              !r.from.startsWith("…") &&
              !r.to.startsWith("…"),
          ),
        )
        .filter((path) => path.length > 0)
    : [];
  const signature = (r: Route) =>
    JSON.stringify(
      [r.from, r.label.startsWith("…") ? "" : r.label, r.to].map(clean),
    );
  const all = paths.flat();
  const added = all.filter((r) => r.change === "added");
  const removed = all.filter((r) => r.change === "removed");
  const routes = all.filter((edge) => {
    const missingInAnotherView = paths.some(
      (path) => !path.some((other) => signature(other) === signature(edge)),
    );
    const opposite =
      edge.change === "removed"
        ? added
        : edge.change === "added"
          ? removed
          : [];
    return (
      missingInAnotherView ||
      opposite.some((other) => signature(other) !== signature(edge))
    );
  });
  return {
    claims,
    drawing,
    routes,
    changed: routes.length > 0,
    evidence,
    first: first === "visual",
  };
}

export const gradeDiff = (record: TrialRecord, diff: VisualDiff) => {
  const plan = visualPlan(record, diff);
  const reader = record.imageAnswer;
  const correct = diff.checks.map(
    ([, answer], i) => reader?.choices[i] === answer,
  );
  const relation =
    !!reader &&
    plan.routes.some(
      (edge) =>
        clean(reader.from) === clean(edge.from) &&
        clean(reader.to) === clean(edge.to),
    );
  return {
    visualFirst: plan.first,
    contrast: plan.changed,
    before: correct[0] === true,
    after: correct[1] === true,
    unchanged: correct[2] === true,
    relation,
    evidence: plan.evidence,
  };
};
