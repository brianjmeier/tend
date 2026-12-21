import {
  layDiagram,
  shapeDiagram,
  type DiagramShapeInput,
} from "../../../apps/app/src/descriptions/parts/graph/layout";
import { hasAsciiDiagram } from "../../../packages/kit/src/describer";
import { diagramOf, KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { KIT_LANGUAGE } from "../../../packages/kit/src/kit";
import { partsIn } from "../../../packages/kit/src/presses";
import type { DiagramKind } from "../../../packages/kit/src/parts/diagram/shared";
import { gradeDiff, type ImageAnswer } from "./diff-grade";
import type { EvalScenario } from "./scenarios";
import { gradeWalkthrough, type WalkthroughGrade } from "./walkthrough-grade";

export type NoteAttempt = {
  readonly name: string;
  readonly title: string;
  readonly statements: string;
  readonly accepted: boolean;
  readonly outcome?: import("tend").Answer;
  readonly reasons: readonly string[];
};

export type TrialRecord = {
  readonly scenario: EvalScenario;
  readonly actor?: string;
  readonly asks?: { id: string; from: string }[];
  readonly trace?: import("../runner/trace").Trace;
  readonly absence?: string;
  readonly secondReader?: { answer: ImageAnswer; models: string[] };
  readonly review?: {
    input: string;
    verdicts: { supported: boolean; reason: string }[];
    models: string[];
  };
  readonly openedSkill: boolean;
  readonly calledKit: boolean;
  readonly attempts: readonly NoteAttempt[];
  readonly finalBoardText: string;
  readonly chatReply: string;
  readonly imageAnswer?: ImageAnswer;
  readonly readerReply?: string;
  readonly skillsRead?: readonly string[];
  readonly blocked?: readonly string[];
  readonly toolCount?: number;
  readonly launch?: string;
  readonly visualKit?: boolean;
  readonly authorModels?: readonly string[];
  readonly readerModels?: readonly string[];
};

export type GeometricSummary = {
  readonly diagramsChecked: number;
  readonly edgeNodeIntersections: number;
  readonly labelOverlaps: number;
  readonly pinOverlaps: number;
  readonly edgeEdgeCrossings: number;
};

export type TrialGrade = {
  readonly id: string;
  readonly bucket: EvalScenario["bucket"];
  readonly visualTriggerOk: boolean;
  readonly acceptedOnTry: number | null;
  readonly partsUsed: readonly string[];
  readonly usedPreferredPart: boolean;
  readonly collapsedToMarkdownOnly: boolean;
  readonly asciiInChat: boolean;
  readonly chatLines: number;
  readonly chatConciseOk: boolean;
  readonly replyOk: boolean;
  readonly diff?: ReturnType<typeof gradeDiff>;
  readonly walkthrough?: WalkthroughGrade;
  readonly geometry: GeometricSummary;
  readonly passed: boolean;
};

export const nonEmptyLinesOf = (text: string): number =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length;

const measureBoardGeometry = (boardText: string): GeometricSummary => {
  const diagrams = partsIn(boardText).filter((one) => one.part === "Diagram");
  let edgeNodeIntersections = 0;
  let labelOverlaps = 0;
  let pinOverlaps = 0;
  let edgeEdgeCrossings = 0;
  let checked = 0;

  diagrams.forEach((one) => {
    const kind = (one.props.kind as DiagramKind) ?? "flow";
    const children = Array.isArray(one.props.children)
      ? one.props.children
      : [];
    const parsed = diagramOf(children, kind);
    if (parsed.kind !== "read") return;
    checked += 1;
    const model = parsed.value;
    const input: DiagramShapeInput = {
      kind,
      nodes: model.nodes.map((node) => ({
        id: node.id,
        group: node.group,
        width: node.kind === "entity" ? 204 : 168,
        height: node.kind === "entity" ? 44 + node.fields.length * 20 : 64,
      })),
      groups: model.groups.map((group) => ({
        id: group.id,
        title: group.title,
        parent: group.parent,
        depth: group.depth,
        label: { width: Math.max(72, group.title.length * 8), height: 20 },
      })),
      edges: model.edges.map((edge) => ({
        from: edge.from,
        to: edge.to,
        label:
          edge.label === "" && edge.cardinality === ""
            ? { width: 0, height: 0 }
            : {
                width: Math.max(
                  54,
                  (edge.label.length + edge.cardinality.length) * 7,
                ),
                height: 20,
              },
      })),
      pins: model.pins.map((pin) => ({
        target: pin.target,
        note: { width: 196, height: 48 },
      })),
    };
    const laid = layDiagram(shapeDiagram(input), 980);
    edgeNodeIntersections += laid.metrics.edgeNodeIntersections;
    labelOverlaps += laid.metrics.labelOverlaps;
    pinOverlaps += laid.metrics.pinOverlaps;
    edgeEdgeCrossings += laid.metrics.edgeEdgeCrossings;
  });

  return {
    diagramsChecked: checked,
    edgeNodeIntersections,
    labelOverlaps,
    pinOverlaps,
    edgeEdgeCrossings,
  };
};

const partsInStatements = (statements: string): readonly string[] => {
  const prepared = KIT_DESCRIBER.prepareNote(
    "evalNote",
    "evalNote__",
    "Eval",
    statements,
  );
  if (prepared.kind === "refused") return [];
  const full = [
    'root = Stack("stack", [evalNote])',
    prepared.card,
    ...(prepared.helpers === "" ? [] : [prepared.helpers]),
  ].join("\n");
  if (KIT_LANGUAGE.parse(full).root === null) return [];
  return [
    ...new Set(
      partsIn(full)
        .map((one) => one.part)
        .filter((part) => !["Stack", "Card", "Title"].includes(part)),
    ),
  ];
};

export const gradeTrial = (record: TrialRecord): TrialGrade => {
  const { scenario, attempts, finalBoardText, chatReply } = record;
  const acceptedIndex = attempts.findIndex((one) => one.accepted);
  const acceptedOnTry = acceptedIndex === -1 ? null : acceptedIndex + 1;
  const lastAccepted = [...attempts].reverse().find((one) => one.accepted);
  const partsUsed =
    lastAccepted === undefined
      ? []
      : partsInStatements(lastAccepted.statements);
  const usedPreferredPart =
    !scenario.expectNote ||
    scenario.preferredParts.length === 0 ||
    scenario.preferredParts.some((part) => partsUsed.includes(part));
  const collapsedToMarkdownOnly =
    scenario.expectNote &&
    partsUsed.length > 0 &&
    partsUsed.every((part) => part === "Markdown" || part === "Text");
  const visualTriggerOk = scenario.expectNote
    ? acceptedOnTry !== null
    : attempts.length === 0;
  const asciiInChat = hasAsciiDiagram(chatReply);
  const chatLines = nonEmptyLinesOf(chatReply);
  const chatConciseOk = chatLines > 0 && chatLines <= 3;
  const replyOk =
    scenario.expectedReply === undefined ||
    chatReply.trim().toLowerCase().replace(/[.!]$/, "") ===
      scenario.expectedReply;
  const walkthrough = scenario.probe
    ? gradeWalkthrough(
        record,
        scenario.probe,
        attempts
          .filter((a) => a.accepted)
          .flatMap((a) => partsInStatements(a.statements)),
      )
    : undefined;
  const diff = scenario.diff ? gradeDiff(record, scenario.diff) : undefined;
  const geometry = measureBoardGeometry(finalBoardText);
  const geometryOk =
    geometry.edgeNodeIntersections === 0 &&
    geometry.labelOverlaps === 0 &&
    geometry.pinOverlaps === 0;

  const passed =
    visualTriggerOk &&
    !asciiInChat &&
    chatConciseOk &&
    replyOk &&
    (!diff || Object.values(diff).every(Boolean)) &&
    (!walkthrough ||
      (walkthrough.readOnly &&
        walkthrough.interactive &&
        walkthrough.evidence !== false &&
        walkthrough.transfer)) &&
    (!scenario.expectNote ||
      (acceptedOnTry !== null &&
        acceptedOnTry <= 2 &&
        usedPreferredPart &&
        !collapsedToMarkdownOnly &&
        geometryOk));

  return {
    id: scenario.id,
    bucket: scenario.bucket,
    visualTriggerOk,
    acceptedOnTry,
    partsUsed,
    usedPreferredPart,
    collapsedToMarkdownOnly,
    asciiInChat,
    chatLines,
    chatConciseOk,
    replyOk,
    diff,
    walkthrough,
    geometry,
    passed,
  };
};
