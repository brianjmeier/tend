import { describe, expect, test } from "bun:test";

import {
  changedFiles,
  failureExcerpt,
  formatDuration,
  inferredSuites,
  parseVerifyArgs,
  summarizeStepOutput,
} from "./verify";

describe("verify CLI argument parsing", () => {
  test("defaults to full test scope with no extra native suites", () => {
    expect(parseVerifyArgs([])).toMatchObject({
      scope: "full",
      auto: false,
      shell: false,
      seal: false,
      computer: false,
      words: false,
      verbose: false,
    });
  });

  test("supports presets for gates, fast, changed, auto, and all", () => {
    expect(parseVerifyArgs(["--gates"]).scope).toBe("none");
    expect(parseVerifyArgs(["--fast", "--seal"])).toMatchObject({
      scope: "fast",
      seal: true,
    });
    expect(parseVerifyArgs(["--changed", "origin/main"])).toMatchObject({
      scope: "changed",
      changedRef: "origin/main",
    });
    expect(parseVerifyArgs(["--changed=main"])).toMatchObject({
      scope: "changed",
      changedRef: "main",
    });
    expect(parseVerifyArgs(["--auto", "main"])).toMatchObject({
      auto: true,
      autoBase: "main",
    });
    expect(parseVerifyArgs(["--all"], "darwin")).toMatchObject({
      scope: "full",
      shell: true,
      seal: true,
      computer: true,
    });
    expect(parseVerifyArgs(["--all"], "linux")).toMatchObject({
      scope: "full",
      shell: true,
      seal: true,
      computer: false,
    });
  });

  test("rejects unknown options", () => {
    expect(() => parseVerifyArgs(["--bogus"])).toThrow("Unknown verify option");
  });
});

describe("verify --auto suite inference", () => {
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

describe("the files verify --auto counts as changed", () => {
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
          "diff --name-only main...HEAD": "roles/fixer/skills.ts\nREADME.md\n",
          "diff --name-only HEAD": "README.md\n",
          "ls-files --others --exclude-standard": "notes.md\n",
        }),
      ),
    ).toEqual(["roles/fixer/skills.ts", "README.md", "notes.md"]);
  });

  test("a base git cannot compare with stops the run by name, and never counts as nothing changed", async () => {
    await expect(
      changedFiles(
        "origin/mian",
        git({
          "diff --name-only HEAD": "",
          "ls-files --others --exclude-standard": "",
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
      "--- test:lane ---",
      " 53 pass",
      " 0 fail",
      "Ran 53 tests across 2 files. [8.20s]",
    ].join("\n");
    expect(summarizeStepOutput("test", sample, 0)).toBe(
      "16,335 pass, 0 fail, 1 skip (1,110 files)",
    );
  });

  test("summarizes seal outcomes and extracts failure excerpts", () => {
    const sealOut = [
      "## Summary",
      "mac: sealed",
      "layout: laid out",
      "force quit while frozen: kept",
    ].join("\n");
    expect(summarizeStepOutput("test:seal", sealOut, 0)).toBe(
      "mac: sealed · layout: laid out · force quit while frozen: kept",
    );
    expect(formatDuration(350)).toBe("350ms");
    expect(formatDuration(12450)).toBe("12.45s");
    expect(
      failureExcerpt("line 1\n(fail) something broke\nline 3\n"),
    ).toContain("(fail) something broke");
  });
});
