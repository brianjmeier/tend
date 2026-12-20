import {
  flag,
  json,
  list,
  pair,
  struct,
  text,
  union,
  whole,
  type Json,
} from "./decode";
import { answer, type Answer } from "./answer";
import { RoleId, TendyId } from "./ids";

export type RunLine = { readonly run: string; readonly what: string };

export const runLine = struct<RunLine>({ run: text, what: text });

export type RunOf = { readonly run: string };

export const runOf = struct<RunOf>({ run: text });

export type WorkflowRun = { readonly source: string; readonly args: Json };

export const workflowRun = struct<WorkflowRun>({ source: text, args: json });

export type WorkflowNodeState =
  | { readonly kind: "starting" }
  | { readonly kind: "started"; readonly tendy: TendyId }
  | { readonly kind: "replayed"; readonly tendy: TendyId }
  | { readonly kind: "refused"; readonly answer: Answer };

export type WorkflowPhase = {
  readonly name: string;
  readonly reached: boolean;
};

export type WorkflowNode = {
  readonly step: number;
  readonly role: RoleId;
  readonly state: WorkflowNodeState;
};

export type WorkflowShape = {
  readonly phases: readonly WorkflowPhase[];
  readonly nodes: readonly WorkflowNode[];
  readonly edges: readonly (readonly [number, number])[];
};

const nodeState = union<WorkflowNodeState>({
  starting: {},
  started: { tendy: TendyId },
  replayed: { tendy: TendyId },
  refused: { answer },
});

export const workflowShape = struct<WorkflowShape>({
  phases: list(struct<WorkflowPhase>({ name: text, reached: flag })),
  nodes: list(
    struct<WorkflowNode>({ step: whole, role: RoleId, state: nodeState }),
  ),
  edges: list(pair(whole, whole)),
});
