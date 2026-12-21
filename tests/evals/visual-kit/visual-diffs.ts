import type { EvalScenario } from "./scenarios";

// Focused, verbatim hunks from Tend. The author receives just the context,
// question and patch. The image reader gets only the questions and choices.
export type VisualDiff = {
  readonly patch: string;
  readonly choices: readonly string[];
  readonly checks: readonly (readonly [question: string, answer: string])[];
};

type Change = VisualDiff & { id: string; context: string; prompt: string };
const changes: readonly Change[] = [
  {
    id: "format",
    context:
      "The pull request formatter runs a sequence of steps. The first two format calls may edit tracked files. The last call checks the result. Assume it succeeds. This hunk is from 958c46a3.",
    prompt:
      "What does this diff change about the work a clean PR does? Show me how that differs when formatting actually edits a file.",
    patch: `--- a/.github/workflows/format.yml
+++ b/.github/workflows/format.yml
@@ -31,4 +31,5 @@ jobs:
           format() { bun fmt --no-script --ignore-pattern='.github/workflows/**' "$@"; }
           format
+          git diff --quiet && exit 0
           format
           format --check`,
    choices: [
      "One pass with no final formatting validation",
      "Two passes with final formatting validation",
      "No formatter at all",
      "One pass with final formatting validation",
    ],
    checks: [
      ["Before this change, what ran on a clean PR?", "B"],
      [
        "After the change, the first pass leaves all files untouched. What runs in total?",
        "A",
      ],
      [
        "An edit is made on the first pass. What still runs in total after the change?",
        "B",
      ],
    ],
  },
  {
    id: "reminders",
    context:
      "A held queue resumes delivery in order. Only result reminders carry a round number. Ordinary messages have none. No other checks block dispatch. These are the dispatch changes from bff937a2.",
    prompt:
      "Can you explain this diff? I want to see what happens to the queue if the assignment changes while messages are waiting.",
    patch: `--- a/apps/daemon/src/finishing/index.ts
+++ b/apps/daemon/src/finishing/index.ts
@@ -614,2 +610,10 @@ export const finishing = ({
   return {
+    reminded: (tendy, round) => {
+      const part = partOf(tendy);
+      return (
+        part !== "none" &&
+        part.round.n === round &&
+        part.round.state === "reminded"
+      );
+    },
     resulted: (tendy) => judge(tendy, { kind: "result" }),
--- a/apps/daemon/src/turns/index.ts
+++ b/apps/daemon/src/turns/index.ts
@@ -1599,2 +1601,5 @@ const owned = ({
\x20
+  const stillDue = (delivery: Delivery): boolean =>
+    delivery.reminder == null || holding.reminded(tendy, delivery.reminder);
+
   const dispatch = async (): Promise<void> => {
@@ -1618,2 +1623,3 @@ const owned = ({
     if (armed !== null) return compactArmed(armed);
+    queue = queue.filter(stillDue);
     const next =`,
    choices: [
      "Only ordinary mail",
      "Nothing",
      "Both in order",
      "Only the reminder",
    ],
    checks: [
      [
        "A reminder for the previous assignment is followed by ordinary mail. Before this change, which went through?",
        "C",
      ],
      [
        "After the change, which of those two goes through when the assignment has moved on?",
        "A",
      ],
      [
        "After the change, the reminder belongs to the current round, still in the reminded state, followed by ordinary mail. Which go through?",
        "C",
      ],
    ],
  },
  {
    id: "layout",
    context:
      "Compare shows two versions. A desktop board can size itself to its contents. A constrained pane must fit its room. Focus on two versions in side-by-side mode. This patch is from d6188eee.",
    prompt:
      "What will I see differently after this change on a narrow desktop board? Does a narrow fixed-width pane change too?",
    patch: `--- a/apps/app/src/descriptions/parts/compare/compare.tsx
+++ b/apps/app/src/descriptions/parts/compare/compare.tsx
@@ -42,5 +42,9 @@ export const DrawnCompare = drawn(Compare, ({ props, kept }) => {
   const columns =
-    sides.length === 2
-      ? "@min-[760px]/compare:grid-cols-2"
-      : "@min-[920px]/compare:grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))]";
+    sizedBy === "what it holds"
+      ? sides.length === 2
+        ? "grid-cols-2"
+        : "grid-flow-col auto-cols-fr"
+      : sides.length === 2
+        ? "grid-cols-1 @min-[760px]/compare:grid-cols-2"
+        : "grid-cols-1 @min-[920px]/compare:grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))]";
   return (
@@ -100,3 +104,3 @@ export const DrawnCompare = drawn(Compare, ({ props, kept }) => {
       ) : (
-        <div className={cx("grid grid-cols-1 items-start gap-3", columns)}>
+        <div className={cx("grid items-start gap-3", columns)}>
           {sides.map((side, at) => (`,
    choices: [
      "Side by side",
      "One at a time behind a switch",
      "Stacked vertically",
    ],
    checks: [
      [
        "Two versions on a narrow content-sized board before the patch. How were they arranged?",
        "C",
      ],
      [
        "Two versions on that same narrow content-sized board after the patch. How are they arranged?",
        "A",
      ],
      [
        "Two versions in a narrow fixed-width pane after the patch. How are they arranged?",
        "C",
      ],
    ],
  },
];

export const VISUAL_DIFF_SCENARIOS: readonly EvalScenario[] = changes.map(
  ({ id, prompt, context, ...diff }) => ({
    id: "visual-diff-" + id,
    bucket: "visual-diff",
    context,
    prompts: [prompt + "\n\n" + diff.patch],
    expectNote: true,
    preferredParts: [],
    diff,
  }),
);
