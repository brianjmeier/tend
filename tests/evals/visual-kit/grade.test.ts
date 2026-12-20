import { describe, expect, test } from "bun:test";

import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { VISUAL_KIT_RECIPES } from "../../../toolkits/board/visual-kit";
import { hasAsciiDiagram } from "../../../packages/kit/src/describer";
import { gradeTrial } from "./grade";
import { EVAL_SCENARIOS } from "./scenarios";

describe("visual-kit eval grader", () => {
  test("passes a clean visual-first system trial with Diagram, Groups, Pins, zero geometry defects, and a 1-line chat pointer", () => {
    const scenario = EVAL_SCENARIOS.find((s) => s.id === "system-sync-flow")!;
    const statements = VISUAL_KIT_RECIPES.flow.statements;
    const prepared = KIT_DESCRIBER.prepareNote(
      "syncFlow",
      "syncFlow__",
      "Sync pipeline",
      statements,
    );
    expect(prepared.kind).toBe("prepared");
    const full =
      prepared.kind === "prepared"
        ? [
            'root = Stack("stack", [syncFlow])',
            prepared.card,
            prepared.helpers,
          ].join("\n")
        : "";
    const grade = gradeTrial({
      scenario,
      openedSkill: true,
      calledKit: false,
      attempts: [
        {
          name: "sync-flow",
          title: "Sync pipeline",
          statements,
          accepted: true,
          reasons: [],
        },
      ],
      finalBoardText: full,
      chatReply: "Mapped the sync pipeline and queue bottleneck on the board.",
    });
    expect(grade.passed).toBe(true);
    expect(grade.geometry.diagramsChecked).toBe(1);
    expect(grade.geometry.edgeNodeIntersections).toBe(0);
    expect(grade.geometry.labelOverlaps).toBe(0);
    expect(grade.geometry.pinOverlaps).toBe(0);
  });

  test("fails when a model collapses a system explanation into Markdown prose or dumps ASCII art in chat", () => {
    const scenario = EVAL_SCENARIOS.find((s) => s.id === "system-erd")!;
    const md = gradeTrial({
      scenario,
      openedSkill: false,
      calledKit: false,
      attempts: [
        {
          name: "erd",
          title: "Schema",
          statements: 'Markdown("gardens has id and parent_id")',
          accepted: true,
          reasons: [],
        },
      ],
      finalBoardText:
        'root = Stack("stack", [Card([Title("Schema"), Markdown("gardens has id")])])',
      chatReply: "Wrote the schema on the board.",
    });
    expect(md.passed).toBe(false);
    expect(md.collapsedToMarkdownOnly).toBe(true);

    expect(hasAsciiDiagram("A --> B\nB --> C")).toBe(true);
    expect(hasAsciiDiagram("Drawn on the board.")).toBe(false);
  });

  test("passes negative control scenarios when the model replies in 1 line without calling board.note, and fails if it over-draws", () => {
    const control = EVAL_SCENARIOS.find((s) => s.id === "control-port")!;
    const good = gradeTrial({
      scenario: control,
      openedSkill: false,
      calledKit: false,
      attempts: [],
      finalBoardText: "",
      chatReply: "Port 5433.",
    });
    expect(good.passed).toBe(true);

    const overdrawn = gradeTrial({
      scenario: control,
      openedSkill: false,
      calledKit: false,
      attempts: [
        {
          name: "port",
          title: "Port",
          statements: 'Text("5433")',
          accepted: true,
          reasons: [],
        },
      ],
      finalBoardText:
        'root = Stack("stack", [Card([Title("Port"), Text("5433")])])',
      chatReply: "Put port 5433 on the board.",
    });
    expect(overdrawn.passed).toBe(false);
  });
});
