import { expect, test } from "bun:test";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { problemsIn } from "../../../packages/kit/src/check";
import { VISUAL_KIT_RECIPES } from "../../../toolkits/board/visual-kit";
import { gradeTrial, type TrialRecord } from "./grade";
import { gradeDiff, visualPlan } from "./diff-grade";
import { questionsOf } from "./visual-reader";
import { VISUAL_DIFF_SCENARIOS } from "./visual-diffs";

const scenario = VISUAL_DIFF_SCENARIOS[0]!;
const patch = scenario.diff!;
const anchor =
  'Code("Supporting code", "diff", ["  format", "+ git diff --quiet && exit 0"], [[2, "PRIVATE ANNOTATION", "good"]])';
const route = (from: string, to: string, key = "a") =>
  `Diagram("Route", "flow", [Node("${key}1", "${from}", [], "", "same"), Node("${key}2", "${to}", [], "", "same"), Edge("${key}1", "${key}2", "", "solid", "", "same")])`;
const old = route("First pass", "Second pass");
const now = route("First pass", "Done");
const cases = (a = old, b = now, label = "After") =>
  `Tabs("Switch", [Tab("Before", [${a}]), Tab("${label}", [${b}])])`;
const trial = (...parts: string[]): TrialRecord => {
  const statements = `root = Stack("stack", [${parts.join(", ")}])`;
  const prepared = KIT_DESCRIBER.prepareNote(
    "diff",
    "diff__",
    "PRIVATE TITLE",
    statements,
  );
  if (prepared.kind !== "prepared")
    throw new Error(prepared.reasons.join("\n"));
  return {
    scenario,
    attempts: [
      {
        name: "diff",
        title: "PRIVATE TITLE",
        statements,
        accepted: true,
        reasons: [],
      },
    ],
    openedSkill: true,
    calledKit: false,
    chatReply: "PRIVATE CHAT",
    finalBoardText: [
      'root = Stack("stack", [diff])',
      prepared.card,
      prepared.helpers,
    ].join("\n"),
    imageAnswer: {
      choices: patch.checks.map(([, answer]) => answer),
      from: "First pass",
      to: "Done",
      explanation: "A clean run stops.",
    },
  };
};

test("an answer must name a visible directed edge and predict the old, new and unchanged cases", () => {
  const note = trial(cases(), anchor);
  expect(gradeTrial(note).passed).toBe(true);
  const reader = note.imageAnswer!;
  for (const [i, key] of (
    ["before", "after", "unchanged"] as const
  ).entries()) {
    const choices = [...reader.choices];
    choices[i] = "?";
    const result = gradeTrial({ ...note, imageAnswer: { ...reader, choices } });
    expect(result.diff?.[key]).toBe(false);
    expect(result.passed).toBe(false);
  }
  expect(
    gradeDiff(
      { ...note, imageAnswer: { ...reader, from: reader.to, to: reader.from } },
      patch,
    ).relation,
  ).toBe(false);
  expect(gradeTrial({ ...note, imageAnswer: undefined }).passed).toBe(false);
});

test("reader isolation excludes code, free text, private instructions, actions, pins and answer keys", () => {
  const secret =
    'Text("PRIVATE TEXT"), Markdown("PRIVATE MARKDOWN"), CodeLine("PRIVATE SOURCE","Copy"), Press("PRIVATE ACTION","play",@Do("PRIVATE INSTRUCTION"))';
  const withPin =
    now.slice(0, -2) + ', Pin("a1", "1", "PRIVATE PIN", "plain")])';
  const record = trial(cases(old, withPin), secret, anchor);
  const drawing = visualPlan(record, patch).drawing!;
  expect(drawing).toContain("Second pass");
  expect(drawing).toContain("Done");
  expect(drawing).not.toContain("PRIVATE");
  expect(drawing).not.toContain("Code");
  expect(drawing).not.toContain("git diff");
  expect(problemsIn(drawing)).toEqual([]);
  const blind = questionsOf({
    ...patch,
    patch: "PRIVATE PATCH",
    checks: [["What changed?", "PRIVATE ANSWER"]],
  });
  expect(blind).not.toContain("PRIVATE");
  expect(blind).toContain("What changed?");
});

test("static prose, interactive prose and code-only panes all fail with the code covered", () => {
  for (const content of [
    'Text("First pass to Done.")',
    cases('Text("First pass to second pass")', 'Text("First pass to Done")'),
    cases(anchor, 'CodeLine("return Done", "Copy")'),
  ]) {
    const note = trial(content, anchor);
    expect(visualPlan(note, patch).drawing).toBeNull();
    expect(gradeTrial(note).passed).toBe(false);
  }
});

test("pane labels, hidden identifiers and code changes cannot turn a repeated diagram into a visual diff", () => {
  const repeated = route("First pass", "Done", "different");
  expect(gradeDiff(trial(cases(now, repeated), anchor), patch).contrast).toBe(
    false,
  );
  const hidden = trial(cases(old, now, "Before"), anchor);
  expect(visualPlan(hidden, patch).drawing).not.toContain("Done");
  expect(gradeTrial(hidden).passed).toBe(false);
  expect(
    gradeDiff(
      trial(cases(old, route("Second pass", "First pass")), anchor),
      patch,
    ).contrast,
  ).toBe(true);
});

test("source is separate support, grounded in a changed line", () => {
  const visuals = cases();
  expect(gradeDiff(trial(anchor, visuals), patch).visualFirst).toBe(false);
  for (const bad of [
    anchor.replace("[[2,", "[[1,"),
    anchor.replace("exit 0", "exit 1"),
    anchor.replace("+ git diff", "- git diff"),
    anchor.replace('"diff"', '"pseudocode"'),
    'Text("git diff --quiet && exit 0")',
  ]) {
    const note = trial(visuals, bad);
    expect(gradeDiff(note, patch).evidence).toBe(false);
    expect(gradeTrial(note).passed).toBe(false);
  }
});

test("the shipped diff recipe explains the change without exposing its code", () => {
  const record = trial('Text("placeholder")');
  const recipe = VISUAL_KIT_RECIPES.diff;
  const prepared = KIT_DESCRIBER.prepareNote(
    "diff",
    "diff__",
    recipe.title,
    recipe.statements,
  );
  if (prepared.kind !== "prepared")
    throw new Error(prepared.reasons.join("\n"));
  const plan = visualPlan(
    {
      ...record,
      finalBoardText: [
        'root = Stack("stack", [diff])',
        prepared.card,
        prepared.helpers,
      ].join("\n"),
    },
    patch,
  );
  expect(plan.first && plan.changed).toBe(true);
  expect(plan.drawing).not.toContain("loadVan");
  expect(problemsIn(plan.drawing!)).toEqual([]);
});

test("masked labels and unchanged arrows provide no evidence of a changed route", () => {
  const labelled = (name: string) =>
    now.replace(', "", "solid"', ', "' + name + '", "solid"');
  const same = trial(cases(labelled("runA()"), labelled("runB()")), anchor);
  expect(visualPlan(same, patch).drawing).not.toContain("runA");
  expect(gradeDiff(same, patch).contrast).toBe(false);
  const shared = trial(cases(now, now), old, anchor);
  expect(gradeDiff(shared, patch).contrast).toBe(true);
  const onlyShared = (to: string) =>
    now.slice(0, -2) +
    ', Node("end", "' +
    to +
    '", [], "", "same"), Edge("a2", "end", "", "solid", "", "same")])';
  const mixed = gradeDiff(
    trial(cases(onlyShared("Send"), onlyShared("Hold")), anchor),
    patch,
  );
  expect(mixed.contrast).toBe(true);
  expect(mixed.relation).toBe(false);
});

test("graph links cannot leak URLs into a reader image or invalidate the remaining graph", () => {
  const graph =
    'Graph("Route", [["a", "First pass", "start", "", "", "https://example.com"], ["b", "Done", "stop", "", "", ""]], [["a", "b", "clean"]])';
  const plan = visualPlan(trial(cases(old, graph), anchor), patch);
  expect(plan.drawing).toContain("Graph(");
  expect(plan.drawing).not.toContain("example.com");
  expect(plan.changed).toBe(true);
});

import { digest } from "../runner/files";
import { gradeVisual } from "./v2";

test("a true line and the same reader answers cannot rescue a reversed claim or a confounded comparison", () => {
  const before = trial(
    cases(),
    anchor.replace("PRIVATE ANNOTATION", "Clean formatting stops early."),
  );
  const answer = {
    ...before.imageAnswer!,
    sameInput: true,
    distinctRules: true,
  };
  const review = {
    input: digest({
      patch: patch.patch,
      claims: visualPlan(before, patch).claims,
    }),
    models: ["reader"],
    verdicts: [{ supported: true, reason: "Early exit" }],
  };
  const good = {
    ...before,
    imageAnswer: answer,
    secondReader: { models: ["reader"], answer },
    review,
  };
  expect(gradeVisual(good).passed).toBe(true);
  const reversed = {
    ...good,
    finalBoardText: good.finalBoardText.replace(
      "Clean formatting stops early.",
      "Clean formatting always runs twice.",
    ),
  };
  expect(gradeTrial(reversed).passed).toBe(true);
  expect(gradeVisual(reversed).passed).toBe(false);
  expect(
    gradeVisual({
      ...good,
      review: {
        ...review,
        verdicts: [{ supported: false, reason: "Contradiction" }],
      },
    }).passed,
  ).toBe(false);
  for (const change of [
    { sameInput: false },
    { distinctRules: false },
    { choices: ["?", "A", "B"] },
  ]) {
    const other = { ...good.secondReader, answer: { ...answer, ...change } };
    expect(gradeVisual({ ...good, secondReader: other }).passed).toBe(false);
  }
});
