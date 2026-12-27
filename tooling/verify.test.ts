import { describe, expect, test } from "bun:test";

import { durationWords, failureExcerpt, summaryOf } from "./checks";
import { changedFiles, inferredSuites, optionsOf } from "./verify";

describe("what verify is asked for", () => {
  test("by itself it runs what the change touches", () => {
    expect(optionsOf([])).toEqual({
      scope: { kind: "touched" },
      verbose: false,
    });
  });

  test("it can run everything, the quick suite or only what a change reaches", () => {
    expect(optionsOf(["--all"])?.scope).toEqual({ kind: "all" });
    expect(optionsOf(["--fast", "--verbose"])).toEqual({
      scope: { kind: "fast" },
      verbose: true,
    });
    for (const [asked, since] of [
      [["--changed"], null],
      [["--changed", "--verbose"], null],
      [["--changed", "main"], "main"],
      [["--changed=main"], "main"],
    ] as const)
      expect(optionsOf(asked)?.scope).toEqual({ kind: "changed", since });
  });

  test("an option it does not know is refused, and help is not a run", () => {
    expect(() => optionsOf(["--auto"])).toThrow("Unknown verify option");
    expect(optionsOf(["--fast", "--help"])).toBeNull();
  });
});

describe("the suites a change needs", () => {
  test("infers shell, seal, and computer suites from touched paths", () => {
    expect(inferredSuites(["apps/daemon/src/main.ts"], "darwin")).toEqual({
      shell: false,
      seal: false,
      computer: false,
      words: false,
    });
    expect(inferredSuites(["native/shell/src/main.rs"], "darwin")).toEqual({
      shell: true,
      seal: false,
      computer: false,
      words: false,
    });
    expect(
      inferredSuites(
        ["apps/app/src/descriptions/region-kinds/framing.ts"],
        "darwin",
      ),
    ).toEqual({
      shell: false,
      seal: true,
      computer: false,
      words: false,
    });
    expect(inferredSuites(["native/shell/tauri.conf.json"], "darwin")).toEqual({
      shell: true,
      seal: true,
      computer: false,
      words: false,
    });
    expect(
      inferredSuites(["native/computer/Computer.swift"], "darwin"),
    ).toEqual({
      shell: false,
      seal: false,
      computer: true,
      words: false,
    });
    expect(inferredSuites(["native/computer/Computer.swift"], "linux")).toEqual(
      {
        shell: false,
        seal: false,
        computer: false,
        words: false,
      },
    );
  });

  test("infers the personal-words check from a changed file of a shipped role or toolkit, and not from its tests, its fixtures or an example", () => {
    const words = (file: string): boolean =>
      inferredSuites([file], "linux").words;
    expect(
      [
        "roles/fixer/skills.ts",
        "toolkits/pr/tender.ts",
        "toolkits/pr/tender.test.ts",
        "toolkits/pr/fixtures.ts",
        "tests/own/toolkits/greeting/index.ts",
        "docs/agents/landing.md",
      ].filter(words),
    ).toEqual(["roles/fixer/skills.ts", "toolkits/pr/tender.ts"]);
  });
});

describe("the files verify counts as changed", () => {
  const git =
    (answers: Record<string, string>) => async (args: readonly string[]) => {
      const output = answers[args.join(" ")];
      return output === undefined
        ? { code: 128, output: `fatal: bad revision in ${args.join(" ")}` }
        : { code: 0, output };
    };

  test("they are what was committed since the base, what is edited and what is new, each once", async () => {
    expect(
      await changedFiles(
        "main",
        git({
          "diff --name-only -z main...HEAD":
            "roles/fixer/skills.ts\0README.md\0toolkits/été court/feed.ts\0",
          "diff --name-only -z HEAD": "README.md\0",
          "ls-files -z --others --exclude-standard": "notes.md\0",
        }),
      ),
    ).toEqual([
      "roles/fixer/skills.ts",
      "README.md",
      "toolkits/été court/feed.ts",
      "notes.md",
    ]);
  });

  test("a base git cannot compare with stops the run by name, and never counts as nothing changed", async () => {
    await expect(
      changedFiles(
        "origin/mian",
        git({
          "diff --name-only -z HEAD": "",
          "ls-files -z --others --exclude-standard": "",
        }),
      ),
    ).rejects.toThrow("origin/mian");
  });
});

describe("verify output summaries", () => {
  test("aggregates pass, fail, skip, and file totals across suite and lane", () => {
    const sample = [
      " 16282 pass",
      " 1 skip",
      " 0 fail",
      "Ran 16292 tests across 1108 files. [45.10s]",
      "--- lane ---",
      " 53 pass",
      " 0 fail",
      "Ran 53 tests across 2 files. [8.20s]",
    ].join("\n");
    expect(summaryOf(sample, 0)).toBe(
      "16,335 pass, 0 fail, 1 skip (1,110 files)",
    );
  });

  test("adds up every Cargo test program, whatever the last one held", () => {
    const cargo = [
      "test result: ok. 41 passed; 0 failed; 0 ignored",
      "test result: ok. 0 passed; 0 failed; 0 ignored",
    ].join("\n");
    expect(summaryOf(cargo, 0)).toBe("41 passed, 0 failed");
  });

  test("summarizes seal outcomes and extracts failure excerpts", () => {
    const sealOut = [
      "## Summary",
      "mac: sealed",
      "layout: laid out",
      "force quit while frozen: kept",
    ].join("\n");
    expect(summaryOf(sealOut, 0)).toBe(
      "mac: sealed · layout: laid out · force quit while frozen: kept",
    );
    expect(durationWords(350)).toBe("350ms");
    expect(durationWords(12450)).toBe("12.45s");
    expect(
      failureExcerpt("line 1\n(fail) something broke\nline 3\n"),
    ).toContain("(fail) something broke");
  });
});

test("a step reads nothing from whoever started it, so it cannot eat a script's list or wait on a terminal", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { outputOf } from ${JSON.stringify(`${import.meta.dir}/checks.ts`)}; console.log(JSON.stringify(await outputOf(["cat"])))`,
    ],
    { stdin: Buffer.from("a list"), stdout: "pipe" },
  );
  expect(await new Response(child.stdout).json()).toEqual({
    code: 0,
    output: "",
  });
});

test("a check that does not exist is refused with the ones there are, and nothing runs", () => {
  const ran = Bun.spawnSync(
    [process.execPath, `${import.meta.dir}/checks.ts`, "types", "typos"],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect([ran.exitCode, ran.stdout.toString()]).toEqual([2, ""]);
  expect(ran.stderr.toString()).toContain("There is no check named typos");
  expect(ran.stderr.toString()).toContain("clippy");
});
