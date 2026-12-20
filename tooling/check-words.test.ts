import { expect, test } from "bun:test";

import { addedIn, checkWords, type Judge } from "./check-words";

const DIFF = `diff --git a/toolkits/news/index.ts b/toolkits/news/index.ts
--- a/toolkits/news/index.ts
+++ b/toolkits/news/index.ts
@@ -3,0 +4,2 @@ export const a = 1
+export const owner = "Ask Dana Whitfield at Larkspur Labs first."
+export const kept = 2
diff --git a/toolkits/news/index.test.ts b/toolkits/news/index.test.ts
--- a/toolkits/news/index.test.ts
+++ b/toolkits/news/index.test.ts
@@ -1,0 +2 @@
+export const made = "Fern"
diff --git a/apps/app/src/page.ts b/apps/app/src/page.ts
--- a/apps/app/src/page.ts
+++ b/apps/app/src/page.ts
@@ -9 +9 @@
-export const old = 1
+export const elsewhere = "Dana"
diff --git a/roles/helper/skills.ts b/roles/helper/skills.ts
deleted file mode 100644
--- a/roles/helper/skills.ts
+++ /dev/null
@@ -1 +0,0 @@
-export const gone = "Dana"
`;

const NAMED = JSON.stringify({
  named: [
    {
      file: "toolkits/news/index.ts",
      line: 4,
      words: "Dana Whitfield at Larkspur Labs",
      why: "a person and the company she works for",
    },
  ],
});

const judged = (answer: Awaited<ReturnType<Judge>>) => {
  const asked: string[] = [];
  const judge: Judge = async (prompt) => {
    asked.push(prompt);
    return answer;
  };
  return { asked, judge };
};

test("only lines added to shipped roles and toolkits outside their tests and fixtures are read, each with its file and line", () => {
  expect(addedIn(DIFF)).toEqual([
    {
      file: "toolkits/news/index.ts",
      line: 4,
      text: `export const owner = "Ask Dana Whitfield at Larkspur Labs first."`,
    },
    { file: "toolkits/news/index.ts", line: 5, text: "export const kept = 2" },
  ]);
});

test("an added line that starts like a file header is read as a line, and so is every line after it", () => {
  const diff = `diff --git a/toolkits/news/index.ts b/toolkits/news/index.ts
--- a/toolkits/news/index.ts
+++ b/toolkits/news/index.ts
@@ -1,0 +2,3 @@
+++ b/apps/app/src/page.ts
+Ask Dana Whitfield first.
+-- done
`;
  expect(addedIn(diff)).toEqual([
    {
      file: "toolkits/news/index.ts",
      line: 2,
      text: "++ b/apps/app/src/page.ts",
    },
    {
      file: "toolkits/news/index.ts",
      line: 3,
      text: "Ask Dana Whitfield first.",
    },
    { file: "toolkits/news/index.ts", line: 4, text: "-- done" },
  ]);
});

test("a planted person and employer fails the check, naming the file, the line and the words", async () => {
  const { judge } = judged({ kind: "answered", text: `Here it is:\n${NAMED}` });
  expect(await checkWords(DIFF, judge)).toEqual({
    kind: "named",
    found: [
      {
        file: "toolkits/news/index.ts",
        line: 4,
        words: "Dana Whitfield at Larkspur Labs",
        why: "a person and the company she works for",
      },
    ],
  });
});

test("the judge, a model the check cannot run here, is shown each added line by its file and line, the only way it can name where a word is", async () => {
  const { asked, judge } = judged({ kind: "answered", text: NAMED });
  await checkWords(DIFF, judge);
  expect(asked.join("\n")).toContain(
    "toolkits/news/index.ts:4: export const owner",
  );
});

test("lines the judge finds nothing in pass, and a diff with no shipped lines asks no judge", async () => {
  const clean = judged({
    kind: "answered",
    text: JSON.stringify({ named: [] }),
  });
  const none = judged({ kind: "answered", text: NAMED });
  expect([
    await checkWords(DIFF, clean.judge),
    await checkWords("", none.judge),
  ]).toEqual([
    { kind: "clean", lines: 2 },
    { kind: "clean", lines: 0 },
  ]);
});

test("a judge that cannot be reached, or answers in no shape the check reads, leaves the lines unchecked, which fails", async () => {
  const gone = judged({ kind: "unreachable", why: "claude is not installed" });
  const garbled = judged({ kind: "answered", text: "Looks fine to me." });
  const wrong = judged({
    kind: "answered",
    text: JSON.stringify({ named: [{ file: "toolkits/news/index.ts" }] }),
  });
  expect([
    await checkWords(DIFF, gone.judge),
    await checkWords(DIFF, garbled.judge),
    await checkWords(DIFF, wrong.judge),
  ]).toEqual([
    { kind: "unchecked", why: "claude is not installed" },
    {
      kind: "unchecked",
      why: "the judge answered in no shape the check reads: Looks fine to me.",
    },
    {
      kind: "unchecked",
      why: `the judge answered in no shape the check reads: ${JSON.stringify({ named: [{ file: "toolkits/news/index.ts" }] })}`,
    },
  ]);
});
