import { expect, test } from "bun:test";
import { sourceIssues } from "./source-policy";

const marker = "TO" + "DO";
const names = (file: string, source: string) =>
  sourceIssues(file, source).map(({ line, problem }) => [line, problem]);

test("untracked work markers fail in source, documentation and configuration", () => {
  for (const file of [
    "app.ts",
    "backlog/ticket.md",
    ".github/workflows/a.yml",
    "config.json",
    "README",
  ]) {
    expect(names(file, `Title\n${marker}: finish it`)).toEqual([
      [2, "record unfinished work in backlog"],
    ]);
  }
  expect(
    names("guide.md", `- ${marker.toLowerCase()}(me): later`),
  ).toHaveLength(1);
});

test("a deferred test fails even with a computed method or a renamed test function", () => {
  for (const expression of [
    "test.todo",
    "it ['todo']",
    "describe?.todo",
    "test.todo.each([])",
  ]) {
    expect(
      names("behavior.test.ts", expression + "('answer', () => {})"),
    ).toEqual([[1, "run the test"]]);
  }
});

test("the first comment on each line explains why lint failed", () => {
  for (const [file, source] of [
    ["thing.ts", "const x = 1; // later"],
    ["thing.tsx", "const x = <p>{/* later */}</p>"],
    ["thing.js", "/** later */ export function f() {}"],
    ["thing.swift", "let x = 1 /* later */"],
    ["thing.rs", 'let x = r#"https://site"#; // later'],
    ["thing.kt", "val x = 2 // later"],
    ["thing.css", "p { color: red; } /* later */"],
    ["thing.py", "x = 2 # later"],
    ["thing.nix", "a = 3; # later"],
    ["thing.toml", "version = 1 # later"],
    ["thing.yml", "name: build # later"],
    ["thing.sh", "echo ok # later"],
    ["thing.html", "<!-- later -->"],
    ["thing.html", "<script>const a = 1; // later\n</script>"],
    ["thing.html", "<style>/* later */</style>"],
    ["Dockerfile", "# later"],
  ] as const) {
    expect(names(file, "\n" + source)).toEqual([[2, "remove the comment"]]);
  }
});

test("data with comment punctuation and saved workflow state stay valid", () => {
  for (const [file, source] of [
    [
      "example.ts",
      'const url = "https://site/a"; const rendered = `/* text */`; const glob = /a\\/\\//;',
    ],
    ["example.tsx", 'const link = <a href="//site">home</a>'],
    ["example.js", 'const code = "it.todo()"; const state = "todo";'],
    ["example.swift", 'let path = "https://site/path"'],
    ["lib.rs", 'let path = r#"/*text*/"#;'],
    ["task.yml", 'name: "Title #2"'],
    ["tools/run", '#!/bin/bash\necho "$#"'],
    ["thing.md", "# A heading\nRead [the docs](https://site)."],
    ["thing.html", '<script>const hint = "//text";</script>'],
    ["thing.css", 'a::before {content: "/*"}'],
  ] as const)
    expect(names(file, source)).toEqual([]);
});

test("type assertions are confined to compile-time rejection tests", () => {
  expect(names("check.test.ts", "// @ts-expect-error\nbad()")).toEqual([]);
  for (const source of [
    "// @ts-ignore",
    "// @ts-expect-error",
    "// eslint-disable",
    "// @ts-nocheck",
  ]) {
    expect(names("app.ts", source)).toEqual([[1, "remove the comment"]]);
  }
});

test("platform guards and disabled test registrations cannot hide a missing case", () => {
  for (const example of [
    "test.skip('works', check)",
    "it.skipIf(!installed)('works', check)",
    "describe.if(onThisMachine)('works', check)",
    "test.only('works', check)",
    "import { test as verify } from 'bun:test'; verify.skip('works', check)",
  ])
    expect(names("part.test.ts", example)).toEqual([[1, "run the test"]]);
  expect(names("part.ts", "const steps = workflow.skip(2)")).toEqual([]);
});

test("raw strings, executable directives and markup markers in prose stay intact", () => {
  expect(names("command.swift", '#"{"word":"done"}"#\n// remove')).toEqual([
    [2, "remove the comment"],
  ]);
  expect(names("build.gradle", "url='https://site' // remove")).toEqual([
    [1, "remove the comment"],
  ]);
  expect(names("docs.md", "The marker is `<!-- -->`.")).toEqual([]);
  expect(names("build.yml", "uses: action@sha # reminder")).toEqual([
    [1, "remove the comment"],
  ]);
});

test("the test runner cannot be disabled by aliasing or chaining it", () => {
  for (const text of [
    "import * as b from 'bun:test'; b.test['skip']('case', check)",
    "import {describe as group} from 'bun:test'; group.concurrent.only('x', check)",
    "import {test as run} from 'bun:test'; run?.todo('x')",
    "it.concurrent.skip('x', check)",
    "test[ `skipIf` ](flag)('x', check)",
  ])
    expect(names("suite.test.ts", text)).toEqual([[1, "run the test"]]);
  expect(names("board.ts", "const next = columns.todo; status.skip()")).toEqual(
    [],
  );
});

test("comments after quotes and raw strings are still reported at their source line", () => {
  for (const [file, source] of [
    ["a.py", "x='abc'# note"],
    ["a.toml", "key=1# note"],
    ["a.nix", "x = 0; /* note */"],
    ["a.yml", "name: John's build # note"],
    ["a.swift", 'let x = #"https://site"# // note'],
    ["a.rs", "fn f<'a>(s: &'a str) {} // note"],
    ["a.tsx", "const a = <b>☀</b>; /* note */"],
    ["a.css", "a { background: url(//example/x); } /* note */"],
  ] as const)
    expect(names(file, "\n" + source)).toEqual([[2, "remove the comment"]]);
});

test("hashes inside data, executable headers and tool input are not notes", () => {
  for (const [file, source] of [
    ["a.nix", "value = ''a # literal'';"],
    ["a.py", 'doc = """a " # literal"""'],
    ["a.sh", 'echo "# hi" ${value#prefix}'],
    ["a.rs", 'let x = r##"x " // literal"##;'],
    ["a.kt", 'val text = """x " // literal"""'],
    [
      "native/shell/Cargo.lock",
      "# This file is automatically @generated by Cargo.\n# It is not intended for manual editing.",
    ],
    ["a.ts", '/// <reference lib="esnext.temporal" />'],
    ["other.md", "Use `<!-- text -->` in a template."],
  ] as const)
    expect(names(file, source)).toEqual([]);
});

test("a local alias of a test runner still has to run the test", () => {
  for (const source of [
    "const run = test as typeof test;\nrun.skip('case', check)",
    "const browserTest = test;\nbrowserTest.skip('case', check)",
    "import {test as browserTest} from 'bun:test';\nbrowserTest.skip('case', check)",
    "import {test as run} from 'bun:test'; const browserTest = run;\nbrowserTest['only']('case', check)",
    "import * as b from 'bun:test'; const first = b.test; const run = first;\nrun.todo('case')",
  ])
    expect(names("page.test.ts", source)).toEqual([[2, "run the test"]]);
  expect(
    names(
      "page.test.ts",
      "const browserTest = test; browserTest('case', check)",
    ),
  ).toEqual([]);
  expect(
    names(
      "page.ts",
      "{ const step = test; step('case', check) } const step = workflow; step.skip()",
    ),
  ).toEqual([]);
});

test("Rust placeholders fail but quoted examples are data", () => {
  for (const macro of ["todo!()", 'std::todo ! {"finish"}', 'todo!["later"]'])
    expect(names("lib.rs", `fn run() {\n  ${macro}\n}`)).toEqual([
      [2, "record unfinished work in backlog"],
    ]);
  expect(
    names("lib.rs", 'let a = "todo!()"; let b = r#"todo!("later")"#;'),
  ).toEqual([]);
});

test("notes in text fail even when the same word names a workflow state", () => {
  const state = "Todo";
  for (const [file, text] of [
    [
      "page.ts",
      `const x = { ${state}: 1 };\nconst note = '${state}: finish this'`,
    ],
    ["page.tsx", `const x = <p>\n${state}: finish this</p>`],
    ["guide.md", `# Notes\n- **${state}**: finish this`],
    ["guide.md", `# Notes\n- __${state}__: finish this`],
    ["guide.md", `# Notes\n- ${state}(owner): finish this`],
  ] as const)
    expect(names(file, text)).toEqual([
      [2, "record unfinished work in backlog"],
    ]);
  expect(
    names(
      "page.ts",
      `type Counts = { ${state}: number }; const counts = { ${state} : 1 }; const label = '${state}'`,
    ),
  ).toEqual([]);
  expect(names("guide.md", `Move from \`${state}\` to Done.`)).toEqual([]);
});

test("capitalization does not exempt a work note", () => {
  for (const word of ["To" + "do", "Fi" + "xMe", marker.toLowerCase()])
    expect(names("notes.md", word + ": 123")).toEqual([
      [1, "record unfinished work in backlog"],
    ]);
});
