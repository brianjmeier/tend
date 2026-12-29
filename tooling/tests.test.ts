import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { isGitHubsMac } from "../tests/driver/where";
import { checkEnv } from "./local-run";
import {
  batches,
  BUN_SUITES,
  chosen,
  conciseArgs,
  MOST,
  type Machine,
  planned,
} from "./tests";

const machine = (
  cores: number,
  minuteLoad: number,
  busyCores?: number | null,
): Machine => ({
  cores: () => cores,
  minuteLoad: () => minuteLoad,
  ...(busyCores === undefined ? {} : { busyCores: () => busyCores }),
  use: "shared",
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

  test("cores less the last minute's load, rounded down, when CPU sampling is absent", () => {
    expect([
      chosen(machine(16, 10.4), "suite").parallel,
      chosen(machine(16, 12.9), "suite").parallel,
    ]).toEqual([5, 3]);
  });

  test("sampled CPU utilization ignores inflated macOS load averages while still throttling saturated CPUs", () => {
    expect(chosen(machine(16, 17.0, 3.0), "suite").parallel).toBe(MOST.suite);
    expect(chosen(machine(16, 14.0, 10.0), "suite").parallel).toBe(6);
    expect(chosen(machine(16, 20.0, 15.5), "suite").parallel).toBe(1);
    expect(chosen(machine(16, 8.0, 4.0), "lane").parallel).toBe(MOST.lane);
  });

  test("an idle machine runs the suite up to its cap and the lane 2 at a time, and no more", () => {
    expect([
      chosen(machine(16, 0.5), "suite").parallel,
      chosen(machine(16, 0.5), "lane").parallel,
    ]).toEqual([MOST.suite, 2]);
  });

  test("a machine loaded past its cores still runs one at a time", () => {
    expect([
      chosen(machine(16, 16), "suite").parallel,
      chosen(machine(16, 95.3), "lane").parallel,
    ]).toEqual([1, 1]);
  });

  test("says what it chose and from what", () => {
    expect(chosen(machine(16, 12.94), "suite").words).toBe(
      `bun test runs 3 at a time: 16 cores, 12.9 load over the last minute, at most ${MOST.suite} for the suite`,
    );
    expect(chosen(machine(16, 14.2, 3.4), "suite").words).toBe(
      `bun test runs ${MOST.suite} at a time: 16 cores, 3.4 busy (14.2 load), at most ${MOST.suite} for the suite`,
    );
  });
});

describe("non-TTY local runs default to concise failure-only output", () => {
  test("adds --only-failures when piped outside CI, unless verbose or custom reporter is requested", () => {
    expect(conciseArgs(["./apps"], false, false)).toEqual([
      "--only-failures",
      "./apps",
    ]);
    expect(conciseArgs(["./apps"], true, false)).toEqual(["./apps"]);
    expect(conciseArgs(["./apps"], false, true)).toEqual(["./apps"]);
    expect(conciseArgs(["--verbose", "./apps"], false, false)).toEqual([
      "./apps",
    ]);
    expect(conciseArgs(["--dots", "./apps"], false, false)).toEqual([
      "--dots",
      "./apps",
    ]);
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
  expect(batches("shared", [...suite, "--shard=1/3"])).toHaveLength(1);
  const browsers = runs.filter((args) => args.includes(".browser.test.ts"));
  expect(browsers).toEqual([["--timeout=20000", ".browser.test.ts"]]);
  const rest = runs.filter((args) => args.includes("./apps"));
  expect(rest).toHaveLength(3);
  for (const args of rest)
    expect(args).toContain("--path-ignore-patterns=**/*.browser.test.ts");
});

test("every native probe belongs to an explicit suite, never the ordinary run", () => {
  const all = [
    ...new Bun.Glob("{packages,tests,apps,tooling}/**/*.probe.ts").scanSync(
      resolve(import.meta.dir, ".."),
    ),
  ]
    .map((path) => `./${path}`)
    .sort();
  const probes = (suite: readonly string[]) =>
    suite.filter((path) => path.endsWith(".probe.ts"));
  const linux = probes(planned(["linux"]).args);
  const mac = probes(planned(["mac"]).args);
  const hosted = probes(planned(["first-open"]).args);
  expect(linux).toContain("./packages/pipe/src/ssh-options.probe.ts");
  expect(mac).toContain("./tests/tracer/installed.probe.ts");
  expect(hosted).toEqual(["./tests/tracer/first-open.probe.ts"]);
  expect(
    [...linux, ...mac, ...hosted, ...probes(planned(["driver"]).args)].sort(),
  ).toEqual(all);
  expect(probes(planned([]).args)).toEqual([]);
});

describe("the real driver starts on GitHub's Macs only", () => {
  const GITHUB = {
    CI: "true",
    GITHUB_ACTIONS: "true",
    RUNNER_ENVIRONMENT: "github-hosted",
  };
  const persons = checkEnv(GITHUB, "/Users/me", "/bun-cache", "/scratch");

  test("not on a person's Mac that checks a change for GitHub, their own runner, or GitHub's Linux", () => {
    expect(isGitHubsMac(GITHUB, "darwin")).toBe(true);
    for (const [env, platform] of [
      [{}, "darwin"],
      [persons, "darwin"],
      [{ ...GITHUB, RUNNER_ENVIRONMENT: "self-hosted" }, "darwin"],
      [GITHUB, "linux"],
    ] as const)
      expect(isGitHubsMac(env, platform)).toBe(false);
  });

  test.each(["driver", "first-open"])(
    "asked for anywhere else, %s fails and starts nothing, whatever the environment names",
    (suite) => {
      const { GITHUB_ACTIONS: _, ...env } = process.env;
      const ran = Bun.spawnSync([process.execPath, "tooling/tests.ts", suite], {
        cwd: resolve(import.meta.dir, ".."),
        env: { ...env, TEND_CUA_DRIVER: "/usr/bin/false" },
      });
      expect(ran.exitCode).toBe(2);
      expect(ran.stderr.toString()).toContain("GitHub's Macs only");
    },
  );
});

describe("what bun run test starts", () => {
  const TIMED = ["--timings=.cache/tend/test-timings.json", "--update-timings"];

  test("with no name every test runs, with the lane's own beside them", () => {
    const { args, lane } = planned([]);
    expect(lane).toEqual(["--isolate=modules", ".lane.test.ts"]);
    expect(args).toContain("./tests");
    expect(args).toContain("--path-ignore-patterns=**/*.lane.test.ts");
    expect(args.join()).not.toContain("tracer");
  });

  test("options narrow every test, and files or folders replace the usual ones", () => {
    expect(planned(["--bail", "--parallel=4"]).lane).toEqual([
      "--isolate=modules",
      ".lane.test.ts",
      "--bail",
    ]);
    for (const path of ["./packages/kit", "local-run.test.ts", "use-it/x.ts"])
      expect(planned([path, "--bail"])).toMatchObject({
        args: ["--isolate=modules", ...TIMED, path, "--bail"],
        lane: null,
      });
    expect(planned(["--no-isolate", "./apps/app"]).args).toEqual([
      ...TIMED,
      "--no-isolate",
      "./apps/app",
    ]);
  });

  test("a test asked for by name is looked for everywhere in one run, since bun fails a run with no match", () => {
    for (const name of ["wake", "messages.ask", "a/b"]) {
      const { args, lane } = planned(["-t", name]);
      expect(lane).toBeNull();
      expect(args).toContain("./tests");
      expect(args.join()).not.toContain("lane");
    }
  });

  test("a changed run leaves the files to Bun and does not touch the timings", () => {
    expect(planned(["--changed=main"])).toEqual({
      run: "suite",
      args: ["--isolate=modules", "--changed=main"],
      timed: false,
      lane: null,
    });
    expect(planned(["suite", "--changed=main"]).args).toEqual([
      "--isolate=modules",
      ...BUN_SUITES.suite,
      "--changed=main",
    ]);
  });

  test("the journeys run only when they are named", () => {
    for (const argv of [[], ["suite"], ["mac"], ["lane"]]) {
      const { args, lane } = planned(argv);
      expect([...args, ...(lane ?? [])].join(" ")).not.toContain("journeys");
    }
  });

  test("a name that is no suite is refused with the ones there are", () => {
    for (const name of ["sael", "seal-x", "constructor"]) {
      const ran = Bun.spawnSync(
        [process.execPath, `${import.meta.dir}/tests.ts`, name],
        { stderr: "pipe" },
      );
      expect(ran.exitCode).toBe(2);
      expect(ran.stderr.toString()).toContain(
        `There is no suite named ${name}`,
      );
      expect(ran.stderr.toString()).toContain("seal");
    }
  });
});
