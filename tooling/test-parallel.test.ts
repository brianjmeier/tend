import { describe, expect, test } from "bun:test";

import { batches, chosen, type Machine } from "./test-parallel";

const machine = (cores: number, minuteLoad: number): Machine => ({
  cores: () => cores,
  minuteLoad: () => minuteLoad,
  use: "shared",
});

test("hosted runners finish unit tests before starting the linked daemons and real git repositories", () => {
  const flags = [
    "--isolate=modules",
    "--path-ignore-patterns=**/*.lane.test.ts",
  ];
  const roots = [
    "./apps",
    "./packages",
    "./roles",
    "./toolkits",
    "./tests",
    "./tooling",
  ];
  const all = [...flags, ...roots];
  expect(batches("dedicated", all)).toEqual([
    [...flags, "./apps", "./packages", "./roles", "./toolkits", "./tooling"],
    [...flags, "./tests"],
  ]);
  expect(batches("shared", all)).toEqual([all]);
  expect(batches("dedicated", [".lane.test.ts"])).toEqual([[".lane.test.ts"]]);
  expect(batches("dedicated", ["./tests"])).toEqual([["./tests"]]);
  expect(
    batches("dedicated", [
      ...flags,
      "--path-ignore-patterns=**/tests/tracer/**",
      ...roots,
    ]),
  ).toEqual([
    [...flags, "--path-ignore-patterns=**/tests/tracer/**", ...roots],
  ]);
});

describe("the tests run as many at a time as the machine has cores free", () => {
  test("our own completed Rust build does not reduce a dedicated runner to one worker", () => {
    const runner: Machine = { ...machine(3, 4.2), use: "dedicated" };
    expect(chosen(runner, "suite").parallel).toBe(2);
  });
  test("the Mac runner leaves room for child processes even on a cold start", () => {
    expect([
      chosen(machine(3, 0), "suite").parallel,
      chosen(machine(3, 0.1), "suite").parallel,
      chosen(machine(1, 0), "suite").parallel,
    ]).toEqual([2, 2, 1]);
  });

  test("cores less the last minute's load, rounded down", () => {
    expect([
      chosen(machine(16, 10.4), "suite").parallel,
      chosen(machine(16, 12.9), "suite").parallel,
    ]).toEqual([5, 3]);
  });

  test("an idle machine runs the suite 8 at a time and the lane 2 at a time, and no more", () => {
    expect([
      chosen(machine(16, 0.5), "suite").parallel,
      chosen(machine(16, 0.5), "lane").parallel,
    ]).toEqual([8, 2]);
  });

  test("a machine loaded past its cores still runs one at a time", () => {
    expect([
      chosen(machine(16, 16), "suite").parallel,
      chosen(machine(16, 95.3), "lane").parallel,
    ]).toEqual([1, 1]);
  });

  test("says what it chose and from what", () => {
    expect(chosen(machine(16, 12.94), "suite").words).toBe(
      "bun test runs 3 at a time: 16 cores, 12.9 load over the last minute, at most 8 for the suite",
    );
  });
});

test("a hosted Linux suite runs browser tests once in isolation across all three shards", () => {
  const suite = [
    "--isolate=modules",
    "--path-ignore-patterns=**/tests/tracer/**",
    "./apps",
    "./packages",
    "./tests",
  ];
  const runs = [1, 2, 3].flatMap((n) =>
    batches("dedicated", [...suite, `--shard=${n}/3`]),
  );
  const browsers = runs.filter((args) => args.includes(".browser.test.ts"));
  expect(browsers).toEqual([[".browser.test.ts"]]);
  const rest = runs.filter((args) => args.includes("./apps"));
  expect(rest).toHaveLength(3);
  for (const args of rest)
    expect(args).toContain("--path-ignore-patterns=**/*.browser.test.ts");
});
