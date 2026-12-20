import { describe, expect, test } from "bun:test";

import {
  hunksOf,
  splitReview,
  wordsWith,
  type Patch,
  type Split,
} from "./findings";

const KETTLE: Patch = {
  path: "src/kettle.ts",
  patch:
    "@@ -10,4 +10,5 @@ export const boil = () => {\n const cold = 1\n-const hot = 2\n+const hot = 3\n+const dry = 4\n return hot\n }",
};

const TIMER: Patch = { path: "src/timer.ts", patch: "@@ -1 +1 @@\n-off\n+on" };

const BINARY: Patch = {
  path: "assets/kettle.png",
  patch:
    "GitHub sends no patch for this file: it is binary, renamed without changes, or too large to show.",
};

const PATCHES = [KETTLE, TIMER, BINARY];

const shape = (split: Split): readonly unknown[] =>
  split.kind === "split"
    ? split.findings.map((one) => [one.path, one.line, one.words])
    : [split.words, split.wrong];

const typed = (path: string, line: number, body: string) => ({
  path,
  line,
  body,
});

describe("a review's typed findings, each on a changed line of the pull request", () => {
  test.each([
    ["no findings split into none", [], []],
    [
      "each finding keeps its path, line and body, in order",
      [
        typed("src/kettle.ts", 12, "hot is 3 where the doc says 2."),
        typed("src/timer.ts", 1, "never turns off."),
      ],
      [
        ["src/kettle.ts", 12, "hot is 3 where the doc says 2."],
        ["src/timer.ts", 1, "never turns off."],
      ],
    ],
    [
      "a path written from the checkout's root counts",
      [typed("./src/kettle.ts", 11, "dries.")],
      [["src/kettle.ts", 11, "dries."]],
    ],
    [
      "a hunk's context lines are inside it",
      [typed("src/kettle.ts", 14, "returns the old value.")],
      [["src/kettle.ts", 14, "returns the old value."]],
    ],
  ] as const)("%s", (_name, findings, expected) => {
    expect(shape(splitReview(findings, PATCHES))).toEqual(expected as never);
  });

  test.each([
    [
      "a finding on a path the pull request does not change",
      [typed("src/stove.ts", 3, "is hot.")],
      ["is hot.", { kind: "unchanged path", path: "src/stove.ts" }],
    ],
    [
      "a finding on a line no hunk holds",
      [typed("src/kettle.ts", 40, "leaks.")],
      ["leaks.", { kind: "unchanged line", path: "src/kettle.ts", line: 40 }],
    ],
    [
      "a finding on a file GitHub shows no patch of",
      [typed("assets/kettle.png", 1, "is blurry.")],
      [
        "is blurry.",
        { kind: "unchanged line", path: "assets/kettle.png", line: 1 },
      ],
    ],
    [
      "the first wrong finding, after a right one",
      [
        typed("src/timer.ts", 1, "never turns off."),
        typed("src/kettle.ts", 9, "leaks."),
        typed("src/stove.ts", 1, "is hot."),
      ],
      ["leaks.", { kind: "unchanged line", path: "src/kettle.ts", line: 9 }],
    ],
  ] as const)("%s is wrong, and named", (_name, findings, expected) => {
    expect(shape(splitReview(findings, PATCHES))).toEqual(expected as never);
  });

  test("a file's patch cut across pages is one patch again", () => {
    const halves = [
      { path: "src/kettle.ts", patch: KETTLE.patch.slice(0, 40) },
      TIMER,
      { path: "src/kettle.ts", patch: KETTLE.patch.slice(40) },
    ];
    expect(
      shape(splitReview([typed("src/kettle.ts", 13, "dries.")], halves)),
    ).toEqual([["src/kettle.ts", 13, "dries."]]);
  });

  test("the lines of a finding are cut from the hunk by code: its line marked, each kept line numbered, a removed line unnumbered", () => {
    const split = splitReview(
      [typed("src/kettle.ts", 12, "hot is 3.")],
      PATCHES,
    );
    const lines =
      split.kind === "split" ? split.findings.map((one) => one.lines) : [];
    expect(lines).toEqual([
      "src/kettle.ts, line 12:\n  10   const cold = 1\n     - const hot = 2\n  11 + const hot = 3\n> 12 + const dry = 4\n  13   return hot\n  14   }",
    ]);
  });

  test("a long hunk is cut to six rows each side of the finding's line", () => {
    const body = Array.from({ length: 40 }, (_, at) => ` line ${at + 1}`).join(
      "\n",
    );
    const split = splitReview(
      [typed("src/long.ts", 20, "here.")],
      [{ path: "src/long.ts", patch: `@@ -1,40 +1,40 @@\n${body}` }],
    );
    const rows =
      split.kind === "split"
        ? (split.findings[0]?.lines.split("\n").slice(1) ?? [])
        : [];
    expect([rows.length, rows[0], rows[6], rows[12]]).toEqual([
      13,
      "  14   line 14",
      "> 20   line 20",
      "  26   line 26",
    ]);
  });

  test("a review reads as its summary, then one path:line finding a line, in their order", () => {
    expect(
      wordsWith("abc1234", [
        typed("src/a.ts", 1, "a"),
        typed("src/b.ts", 2, "b"),
      ]),
    ).toBe("abc1234\nsrc/a.ts:1 a\nsrc/b.ts:2 b");
  });
});

describe("every line a hunk spans on the new side takes a finding, and no other line is", () => {
  const seeded = (seed: number) => {
    const state = { at: seed };
    return (below: number): number => {
      state.at = (state.at * 1103515245 + 12345) % 2147483648;
      return state.at % below;
    };
  };

  test("for a hundred generated patches", () => {
    const wrongs = Array.from({ length: 100 }, (_, seed) => {
      const next = seeded(seed + 1);
      const spans = Array.from({ length: 1 + next(3) }, (_one, at) => ({
        first: 1 + at * 50 + next(20),
        count: 1 + next(8),
      }));
      const patch = spans
        .map((span) =>
          [
            `@@ -${span.first},${span.count} +${span.first},${span.count} @@`,
            ...Array.from({ length: span.count }, (_line, at) =>
              at % 2 === 0 ? `+added ${at}` : ` kept ${at}`,
            ),
          ].join("\n"),
        )
        .join("\n");
      const inside = (line: number): boolean =>
        spans.some(
          (span) => line >= span.first && line < span.first + span.count,
        );
      return Array.from({ length: 160 }, (_line, at) => at + 1).filter(
        (line) =>
          (splitReview(
            [typed("src/a.ts", line, "x")],
            [{ path: "src/a.ts", patch }],
          ).kind ===
            "split") !==
          inside(line),
      );
    });
    expect(wrongs.flat()).toEqual([]);
  });

  test("a hunk that only removes lines spans the line before the removal", () => {
    expect(
      hunksOf("@@ -5,2 +4,0 @@\n-gone\n-gone too").map((one) => [
        one.first,
        one.last,
      ]),
    ).toEqual([[4, 4]]);
  });
});
