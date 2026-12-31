import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  addedIn,
  checkWords,
  reviewedBy,
  wordsWords,
  reviewRequest,
  promptOf,
  shippingDiff,
  type Judge,
} from "./check-words";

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
  const { judge } = judged({ kind: "answered", text: NAMED });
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
  const gone = judged({ kind: "unreachable", why: "no reviewer" });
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
    { kind: "unchecked", why: "no reviewer" },
    {
      kind: "unchecked",
      why: "The reviewer returned an invalid privacy report.",
    },
    {
      kind: "unchecked",
      why: "The reviewer returned an invalid privacy report.",
    },
  ]);
});

const prompt = promptOf(addedIn(DIFF)!);
const request = reviewRequest(prompt);
const envelope = (verdict: string, model = "active-model") =>
  JSON.stringify({ model, request: request.id, verdict: JSON.parse(verdict) });

const review = (report: string, model = "active-model") =>
  reviewedBy(model, async () => report);

test("the current model can report a finding or a clean review without a provider-specific program", async () => {
  for (const model of ["active-model", "another-model"]) {
    expect(
      (await checkWords(DIFF, review(envelope(NAMED, model), model))).kind,
    ).toBe("named");
    expect(
      await checkWords(DIFF, review(envelope('{"named":[]}', model), model)),
    ).toEqual({ kind: "clean", lines: 2 });
  }
  expect(request.prompt).toContain("Dana Whitfield");
  expect(request.prompt).not.toContain("elsewhere");
  expect(request.schema.required).toEqual(["named"]);
});

test("changing a shipping line invalidates the review even if the line count stays the same", async () => {
  const judge = review(envelope('{"named":[]}'));
  const changed = DIFF.replace("kept = 2", "kept = 3");
  expect((await checkWords(changed, judge)).kind).toBe("unchecked");
});

test("a missing model, a different model or an unreadable report cannot approve shipping lines", async () => {
  for (const judge of [
    review(envelope('{"named":[]}', "another-model")),
    review(envelope('{"named":[]}', ""), ""),
    reviewedBy(undefined, async () => envelope(NAMED)),
    reviewedBy("active-model", async () => {
      throw new Error("DO NOT ECHO");
    }),
  ]) {
    const result = await checkWords(DIFF, judge);
    expect(result.kind).toBe("unchecked");
    expect(JSON.stringify(result)).not.toContain("DO NOT ECHO");
  }
});

test("garbled, partial or failed verdicts do not pass", async () => {
  for (const value of [
    `prefix ${envelope('{"named":[]}')}`,
    `${envelope('{"named":[]}')} trailing`,
    envelope('{"named":[],"error":"failed"}'),
    envelope('{"named":[{"file":"f","line":0,"words":"","why":""}]}'),
    envelope("{}"),
    envelope("null"),
    '{"named":[]}',
    envelope('{"named":[]}').replace('"verdict"', '"result"'),
    envelope('{"named":[]}').replace('{"model"', '{"error":true,"model"'),
    "null",
    "",
  ]) {
    expect((await checkWords(DIFF, review(value))).kind).toBe("unchecked");
  }
});

test("a finding must quote a supplied line", async () => {
  const judge = review(
    envelope(NAMED.replace("Dana Whitfield", "Other words")),
  );
  expect((await checkWords(DIFF, judge)).kind).toBe("unchecked");
});

test("a spaced filename leaves the fixture filter and reported path intact", () => {
  const spaced = DIFF.replaceAll("news/", "éditions du jour/").replaceAll(
    /^(\+\+\+ b\/toolkits\/.*)$/gm,
    "$1\t",
  );
  expect(addedIn(spaced)?.map(({ file }) => file)).toEqual([
    "toolkits/éditions du jour/index.ts",
    "toolkits/éditions du jour/index.ts",
  ]);
});

test("an unexpected path prefix cannot silently turn a privacy check green", async () => {
  const clean = judged({ kind: "answered", text: '{"named":[]}' });
  expect(
    (await checkWords(DIFF.replaceAll("+++ b/", "+++ "), clean.judge)).kind,
  ).toBe("unchecked");
  expect(clean.asked).toEqual([]);
});

test("Git supplies shipped lines even when the file exceeds core.bigFileThreshold", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "tend-words-"));
  const file = "roles/news.ts";
  try {
    await mkdir(join(cwd, "roles"));
    await writeFile(join(cwd, file), "one\ntwo\n");
    const result = Bun.spawnSync(
      [
        "git",
        "-c",
        "core.bigFileThreshold=1",
        ...shippingDiff,
        "--no-index",
        "--",
        "/dev/null",
        file,
      ],
      { cwd },
    );
    expect(result.exitCode).toBe(1);
    expect(addedIn(result.stdout.toString())).toEqual([
      { file, line: 1, text: "one" },
      { file, line: 2, text: "two" },
    ]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a binary notice cannot pass as zero additions or hide behind other shipped lines", async () => {
  const clean = judged({ kind: "answered", text: '{"named":[]}' });
  const binary =
    "diff --git a/roles/news.ts b/roles/news.ts\nBinary files /dev/null and b/roles/news.ts differ\n";
  for (const diff of [
    binary,
    DIFF + binary,
    binary.replace(/Binary files .+/, "GIT binary patch"),
  ])
    expect((await checkWords(diff, clean.judge)).kind).toBe("unchecked");
  expect(clean.asked).toEqual([]);
});

test("NUL bytes in shipped additions stop review before any source is sent", async () => {
  const clean = judged({ kind: "answered", text: '{"named":[]}' });
  const nul = DIFF.replace("kept = 2", "kept = 2\0");
  expect((await checkWords(nul, clean.judge)).kind).toBe("unchecked");
  expect(clean.asked).toEqual([]);
  const excluded = DIFF.replace("Fern", "F\0ern");
  for (const diff of [
    excluded,
    excluded.replaceAll("index.test.ts", "fixtures.ts"),
  ])
    expect(await checkWords(diff, clean.judge)).toEqual({
      kind: "clean",
      lines: 2,
    });
  expect(clean.asked.join("")).not.toContain("\0");
});

test("verification logs point to findings without disclosing the source or reviewer’s explanation", async () => {
  const result = await checkWords(DIFF, review(envelope(NAMED)));
  const output = wordsWords(result);
  expect(output).toContain("toolkits/news/index.ts:4");
  expect(output).not.toContain("Dana");
  expect(output).not.toContain("company");
});
