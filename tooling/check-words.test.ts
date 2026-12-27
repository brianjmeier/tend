import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Command } from "../packages/world/src/index";
import {
  addedIn,
  checkWords,
  opusJudge,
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
      why: "Opus returned an invalid privacy report.",
    },
    {
      kind: "unchecked",
      why: "Opus returned an invalid privacy report.",
    },
  ]);
});

const envelope = (verdict: string, usage = '{"claude-opus-5-6":{}}') =>
  `{"type":"result","is_error":false,"modelUsage":${usage},"structured_output":${verdict}}`;

const cli = (code: number, output: string) => {
  const calls: Command[] = [];
  const signal = new AbortController().signal;
  const judge = opusJudge(
    {
      run: async (request, abort) => {
        expect(abort).toBe(signal);
        calls.push(request);
        return {
          exit: { kind: "code", code },
          stdout: new TextEncoder().encode(output),
          stderr: new TextEncoder().encode("DO NOT ECHO THE SOURCE"),
        };
      },
    },
    "/temporary-review",
    [
      ["PATH", "/bin"],
      ["CLAUDE_CODE_DISABLE_ATTACHMENTS", "0"],
    ],
    () => signal,
  );
  return { calls, judge };
};

test("Opus checks the diff on stdin with no tools, no personal setup and no saved session", async () => {
  const { calls, judge } = cli(0, envelope(NAMED));
  expect((await checkWords(DIFF, judge)).kind).toBe("named");
  expect(calls).toHaveLength(1);
  const call = calls[0]!;
  const after = (flag: string) => call.args[call.args.indexOf(flag) + 1];
  expect(call.program).toBe("claude");
  expect(call.cwd).toBe("/temporary-review");
  expect(call.args).toContain("-p");
  expect(after("--model")).toBe("opus");
  expect(after("--tools")).toBe("");
  expect(call.args).toContain("--safe-mode");
  expect(call.args).toContain("--strict-mcp-config");
  expect(call.args).toContain("--no-session-persistence");
  expect(JSON.parse(after("--json-schema")!)).toMatchObject({
    required: ["named"],
  });
  expect(call.args.join(" ")).not.toContain("Dana");
  expect(new TextDecoder().decode(call.stdin)).toContain("Dana Whitfield");
});

test("a line that mentions a file with @ cannot make Claude read that file into the request", async () => {
  const { calls, judge } = cli(0, envelope('{"named":[]}'));
  await checkWords(DIFF, judge);
  expect(Object.fromEntries(calls[0]!.env ?? [])).toEqual({
    PATH: "/bin",
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  });
});

test("a verdict from another model, or from none that is named, does not pass", async () => {
  for (const usage of [
    '{"claude-haiku-5-5":{}}',
    '{"claude-opus-5-6":{},"claude-haiku-5-5":{}}',
    "{}",
    "null",
  ]) {
    const { judge } = cli(0, envelope('{"named":[]}', usage));
    expect((await checkWords(DIFF, judge)).kind).toBe("unchecked");
  }
});

test("a clean verdict passes", async () => {
  const { judge } = cli(0, envelope('{"named":[]}'));
  expect(await checkWords(DIFF, judge)).toEqual({ kind: "clean", lines: 2 });
});

test("a failed process cannot pass with clean-looking output or echo source in logs", async () => {
  const result = await checkWords(DIFF, cli(1, envelope('{"named":[]}')).judge);
  expect(result.kind).toBe("unchecked");
  expect(JSON.stringify(result)).not.toContain("DO NOT ECHO");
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
    envelope('{"named":[]}').replace("structured_output", "result"),
    envelope('{"named":[]}').replace('"is_error":false', '"is_error":true'),
    envelope('{"named":[]}').replace('"is_error":false,', ""),
    "null",
    "",
  ]) {
    expect((await checkWords(DIFF, cli(0, value).judge)).kind).toBe(
      "unchecked",
    );
  }
});

test("a finding must quote a supplied line", async () => {
  const cliResult = cli(
    0,
    envelope(NAMED.replace("Dana Whitfield", "Other words")),
  );
  expect((await checkWords(DIFF, cliResult.judge)).kind).toBe("unchecked");
});

test("timeout cannot turn into success even with an eventual answer", async () => {
  const judge = opusJudge(
    {
      run: async () => ({
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(envelope('{"named":[]}')),
        stderr: new Uint8Array(),
      }),
    },
    "/tmp",
    [],
    () => AbortSignal.abort(),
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
