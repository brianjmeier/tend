import { isRecord, type Json } from "../../protocol/src/index";
import { graphOf } from "../../kit/src/parts/graph/graph";
import type { GraphRead } from "./index";

export type Graphed =
  | { readonly kind: "graph"; readonly view: GraphRead }
  | { readonly kind: "wrong"; readonly why: string };

const SHAPE =
  "a graph is { name, none, nodes, edges }: its name and the line it says with no nodes in words, its nodes and edges written as a Graph takes them";

const said = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

const emptied = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 0;

export const graphedOf = (value: Json): Graphed => {
  if (!isRecord(value) || !said(value.name) || !said(value.none))
    return { kind: "wrong", why: SHAPE };
  if (emptied(value.nodes) && emptied(value.edges))
    return {
      kind: "graph",
      view: { name: value.name, none: value.none, drawn: null },
    };
  const read = graphOf(value.nodes, value.edges);
  return read.kind === "read"
    ? {
        kind: "graph",
        view: { name: value.name, none: value.none, drawn: read.value },
      }
    : { kind: "wrong", why: read.reasons.join("; ") };
};
