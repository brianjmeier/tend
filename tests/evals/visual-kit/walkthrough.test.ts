import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";
import { drawnPressing } from "../../../apps/app/test-support/descriptions/seen";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { gradeTrial, type TrialRecord } from "./grade";
import { readerQuestion } from "./walkthrough-grade";
import {
  VISUAL_KIT_RECIPES,
  VISUAL_KIT_SKILL,
} from "../../../toolkits/board/visual-kit";
import { WALKTHROUGH_SCENARIOS } from "./walkthroughs";

afterEach(cleanup);

// Renderer fixtures only. Neither the author nor the reader sees these examples.
const variations = [
  ["No match yet", "Wait", "One page is missing."],
  ["Proven absent", "Retry", "The full history has no match."],
  ["Match", "Count it", "The post is visible."],
] as const;

const views = (control: string) => {
  const panes = variations.map(([label, value, why]) => {
    const body = `[Badge("${value}", "plain"), Text("${why}")]`;
    if (control === "Compare") return `Side("${label}", "plain", ${body})`;
    if (control === "Branches") return `Branch("${label}", "", "", ${body})`;
    return `Tab("${label}", ${body})`;
  });
  return `${control}("Cases", ${control === "Branches" ? '"versions", ' : ""}[${panes.join(", ")}])`;
};

const receipt = WALKTHROUGH_SCENARIOS.find(
  (s) => s.id === "walkthrough-receipt",
)!;
const print = WALKTHROUGH_SCENARIOS.find((s) => s.id === "walkthrough-print")!;
const rule = `Code("Rule", "code", ${JSON.stringify(receipt.source)}, [[2, "A partial read cannot establish absence.", "plain"]])`;
const records =
  'Table("Records", ["Who", "What"], [["Remote", "comments"], ["Local", "attempts"]], false)';

const trial = (statements: string, scenario = receipt): TrialRecord => {
  const name = "walk";
  const title = "What changes the outcome?";
  const prepared = KIT_DESCRIBER.prepareNote(name, "walk__", title, statements);
  if (prepared.kind === "refused") throw new Error(prepared.reasons.join("\n"));
  return {
    scenario,
    attempts: [{ name, title, statements, accepted: true, reasons: [] }],
    finalBoardText: [
      'root = Stack("stack", [walk])',
      prepared.card,
      prepared.helpers,
    ].join("\n"),
    openedSkill: false,
    calledKit: false,
    chatReply: "Try both versions on the board.",
    readerReply:
      scenario.probe?.answer + "\nA partial read cannot establish absence.",
  };
};

describe("walkthrough primitives", () => {
  test("the shipped visual-kit example keeps the source in view while switching cases", () => {
    const example = VISUAL_KIT_RECIPES.walkthrough.statements;
    expect(VISUAL_KIT_SKILL.body).toContain(example);
    const view = drawnPressing(trial(example).finalBoardText, () => {
      throw new Error("a local example sent a real press");
    });
    const annotations = () =>
      view.container.querySelectorAll("[data-code-annotation]");
    const first = annotations()[0];
    expect(first).toBeTruthy();
    const outcomes = new Set<string>();
    for (const tab of view.getAllByRole("tab")) {
      fireEvent.click(tab);
      const outcome = view.getByRole("tabpanel").textContent;
      expect(outcome?.trim()).toBeTruthy();
      outcomes.add(outcome!);
      expect(annotations()[0]).toBe(first);
    }
    expect(outcomes.size).toBeGreaterThan(1);
  });

  for (const name of ["Tabs", "Compare", "Branches"]) {
    test(`${name} changes the visible decision without a Tendy turn`, () => {
      const record = trial(
        `root = Stack("stack", [${records}, ${views(name)}, ${rule}])`,
      );
      expect(gradeTrial(record).passed).toBe(true);
      const view = drawnPressing(record.finalBoardText, () => {
        throw new Error("a simulation sent a real press");
      });
      if (name === "Compare")
        fireEvent.click(
          view.getByRole("button", { name: "Switch to Flip view" }),
        );
      for (const [label, status, reason] of variations) {
        fireEvent.click(view.getByRole("tab", { name: label }));
        expect(view.getByText(status)).toBeTruthy();
        expect(view.getByText(reason)).toBeTruthy();
        for (const [, other] of variations)
          if (other !== status) expect(view.queryByText(other)).toBeNull();
        expect(
          view.getByText("A partial read cannot establish absence."),
        ).toBeTruthy();
        expect(view.getByText("Remote")).toBeTruthy();
      }
    });
  }
});

describe("walkthrough grading", () => {
  const two =
    'Tabs("Binding", [Tab("Print fronts", [Text("Eleven sheets")]), Tab("Flip", [Text("Seven sheets")])])';
  const sample = `root = Stack("stack", [Text("Allow one separator between copies. Round each copy up to a whole sheet."), ${two}])`;

  test("new domain, two views and no code need no prescribed template or words", () => {
    const note = {
      ...trial(sample, print),
      readerReply: "B\nAllow one separator between copies.",
    };
    expect(gradeTrial(note).passed).toBe(true);
    expect(gradeTrial({ ...note, readerReply: "?" }).passed).toBe(false);
    expect(
      gradeTrial({
        ...note,
        readerReply: "A\nAllow one separator between copies.",
      }).passed,
    ).toBe(false);
    expect(gradeTrial({ ...note, readerReply: "B" }).passed).toBe(false);
    expect(
      gradeTrial({ ...note, readerReply: "B\nInvented evidence." }).passed,
    ).toBe(false);
  });

  test("the reader sees the board and fresh question without the author's context, chat, actions or answer key", () => {
    const record = trial(
      'root = Stack("stack", [Text("Public content"), Press("Try it", "play", @Do("Hidden instructions"))])',
      print,
    );
    const probe = { ...print.probe!, answer: "SECRET" };
    const question = readerQuestion(record, probe)!;
    expect(question).toContain("Public content");
    expect(question).toContain(probe.question);
    for (const privateText of [
      probe.answer,
      record.chatReply,
      print.context,
      print.prompts[0]!,
      "Hidden instructions",
    ])
      expect(question).not.toContain(privateText);
    expect(readerQuestion({ ...record, finalBoardText: "" }, probe)).toBeNull();
  });

  test("duplicated bodies, empty panes and a static list cannot stand in for exploration", () => {
    for (const statements of [
      sample.replace("Eleven sheets", "Seven sheets"),
      sample.replace(
        'Text("Eleven sheets")',
        'Stack("row", [Label("Seven sheets")])',
      ),
      sample.replace('Text("Seven sheets")', ""),
      records,
    ]) {
      const grade = gradeTrial(trial(statements, print));
      expect(grade.walkthrough?.interactive).toBe(false);
      expect(grade.passed).toBe(false);
    }
  });

  test("when code is requested an annotated relevant excerpt can live inside a view", () => {
    const snippet = `Code("Excerpt", "code", ${JSON.stringify(receipt.source!.slice(1, 2))}, [[1, "A partial read cannot establish absence.", "plain"]])`;
    const nested = `root = Stack("stack", [Tabs("History", [Tab("Partial", [Text("A page is missing."), ${snippet}]), Tab("Full", [Text("No match after a complete read.")])])])`;
    expect(gradeTrial(trial(nested)).passed).toBe(true);
    expect(
      gradeTrial(trial(nested.replace("!complete", "complete"))).passed,
    ).toBe(false);
    expect(gradeTrial(trial(sample)).passed).toBe(false);
  });

  test("an earlier real action still counts after its note is replaced", () => {
    const record = {
      ...trial(sample, print),
      readerReply: "B\nAllow one separator between copies.",
    };
    for (const action of [
      'Press("Retry", "play", @Do("Retry now."))',
      'Decision("real-choice", [])',
    ]) {
      const active = trial(`root = Stack("stack", [${two}, ${action}])`, print);
      expect(gradeTrial(active).passed).toBe(false);
      const overwritten = gradeTrial({
        ...record,
        attempts: [...active.attempts, ...record.attempts],
      });
      expect(overwritten.walkthrough?.readOnly).toBe(false);
      expect(overwritten.passed).toBe(false);
    }
  });

  test("a quick fact stays in chat and must be correct", () => {
    const scenario = WALKTHROUGH_SCENARIOS.find((s) => !s.expectNote)!;
    const record = { ...trial(sample, scenario), chatReply: "Duplex." };
    expect(gradeTrial(record).passed).toBe(false);
    const chat = { ...record, attempts: [], finalBoardText: "" };
    expect(gradeTrial(chat).passed).toBe(true);
    expect(gradeTrial({ ...chat, chatReply: "Single." }).passed).toBe(false);
  });
});
