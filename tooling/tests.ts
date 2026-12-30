import { availableParallelism, cpus, loadavg, tmpdir } from "node:os";

import { isGitHubsMac } from "../tests/driver/where";
import { inRunFolder, type Start } from "./run-folder";
import { testSeal, testShell } from "./test-shell";
import { ensurePinnedBun, REPO_ROOT, run } from "./toolchain";
import {
  publishTimingsCache,
  seedTimingsCache,
  withCargoCache,
} from "./worktree-cache";

const TIMINGS = ".cache/tend/test-timings.json";

export type Machine = {
  readonly cores: () => number;
  readonly minuteLoad: () => number;
  readonly busyCores?: () => number | null;
  readonly use: "dedicated" | "shared";
};

export type Run = "suite" | "lane";

export const MOST: { readonly [R in Run]: number } = { suite: 12, lane: 2 };

export type Chosen = { readonly parallel: number; readonly words: string };

export const sampleBusyCores = async (
  windowMs: number = 80,
): Promise<number | null> => {
  const snap = () =>
    cpus().map((core) => ({
      total:
        core.times.user +
        core.times.nice +
        core.times.sys +
        core.times.idle +
        core.times.irq,
      idle: core.times.idle,
    }));
  const before = snap();
  if (before.length === 0) return null;
  await Bun.sleep(windowMs);
  const after = snap();
  if (after.length !== before.length) return null;
  let totalDelta = 0;
  let idleDelta = 0;
  for (let i = 0; i < before.length; i += 1) {
    totalDelta += after[i]!.total - before[i]!.total;
    idleDelta += after[i]!.idle - before[i]!.idle;
  }
  if (totalDelta <= 0) return null;
  const busyFraction = Math.max(0, Math.min(1, 1 - idleDelta / totalDelta));
  return busyFraction * before.length;
};

export const chosen = (machine: Machine, run: Run): Chosen => {
  const cores = machine.cores();
  const load = machine.minuteLoad();
  if (machine.use === "dedicated") {
    const parallel = Math.max(1, Math.min(MOST[run], cores - 1));
    return {
      parallel,
      words: `bun test runs ${parallel} at a time: ${cores} cores, ${load.toFixed(1)} load over the last minute, at most ${MOST[run]} for the ${run}`,
    };
  }
  const sampled = machine.busyCores?.() ?? null;
  if (sampled !== null) {
    const busy = Math.max(1, sampled);
    const floor =
      sampled < cores * 0.9
        ? Math.min(4, Math.max(1, Math.floor(cores / 4)))
        : 1;
    const parallel = Math.min(
      MOST[run],
      Math.max(floor, Math.floor(cores - busy)),
    );
    return {
      parallel,
      words: `bun test runs ${parallel} at a time: ${cores} cores, ${sampled.toFixed(1)} busy (${load.toFixed(1)} load), at most ${MOST[run]} for the ${run}`,
    };
  }
  const busy = Math.max(1, Math.ceil(load));
  const parallel = Math.max(1, Math.min(MOST[run], cores - busy));
  return {
    parallel,
    words: `bun test runs ${parallel} at a time: ${cores} cores, ${load.toFixed(1)} load over the last minute, at most ${MOST[run]} for the ${run}`,
  };
};

const NOT_LANE = "--path-ignore-patterns=**/*.lane.test.ts";
const NOT_TRACER = "--path-ignore-patterns=**/tests/tracer/**";
const BROWSER_TESTS = ".browser.test.ts";
const BROWSER_TIMEOUT = "--timeout=20000";

export const batches = (
  use: Machine["use"],
  args: readonly string[],
): readonly (readonly string[])[] => {
  const shard = args.find((arg) => arg.startsWith("--shard="));
  if (use === "shared" || shard === undefined || !args.includes("./apps"))
    return [args];
  const rest = [...args, `--path-ignore-patterns=**/*${BROWSER_TESTS}`];
  return shard.startsWith("--shard=1/")
    ? [[BROWSER_TIMEOUT, BROWSER_TESTS], rest]
    : [rest];
};

export const conciseArgs = (
  args: readonly string[],
  isTTY: boolean,
  isCI: boolean,
): readonly string[] => {
  const verbose = args.includes("--verbose");
  const cleaned = verbose ? args.filter((arg) => arg !== "--verbose") : args;
  if (verbose) return cleaned;
  const hasExplicitOutput = cleaned.some(
    (arg) =>
      arg === "--only-failures" ||
      arg === "--dots" ||
      arg === "--reporter" ||
      arg.startsWith("--reporter="),
  );
  return hasExplicitOutput || isTTY || isCI
    ? cleaned
    : ["--only-failures", ...cleaned];
};

const ROOTS = [
  ...["./apps", "./packages", "./roles", "./toolkits"],
  ...["./tests", "./tooling"],
];

export const BUN_SUITES = {
  suite: [NOT_LANE, NOT_TRACER, ...ROOTS],
  linux: [
    "./packages/pipe/src/ssh-options.probe.ts",
    "./packages/world/src/own-share.probe.ts",
    "./tests/journeys/own-browser.probe.ts",
  ],
  driver: ["./tests/driver/contract.probe.ts"],
  "first-open": ["./tests/tracer/first-open.probe.ts"],
  mac: [
    "./tests/tracer",
    "./tests/tracer/installed.probe.ts",
    "./tests/tracer/older-copy.probe.ts",
    "./tests/evals/computer-reach/page.probe.ts",
    "./packages/world/src/real-launch.probe.ts",
    "./apps/channel/src/real.test.ts",
    "./apps/install/src/real.test.ts",
    "./packages/world/src/real-terminal.test.ts",
    "./tooling/local-run.test.ts",
    "./tooling/release/ios-upgrade.test.ts",
  ],
  lane: [".lane.test.ts"],
} as const;

const OTHER_SUITES: Readonly<
  Record<string, (args: readonly string[]) => Promise<number>>
> = {
  shell: testShell,
  seal: testSeal,
  "seal-phone": (args) =>
    run([process.execPath, "tooling/seal-phone.ts", ...args]),
  computer: (args) =>
    run([process.execPath, "native/computer/check.ts", ...args]),
  journeys: (args) =>
    inRunFolder(
      tmpdir(),
      (start) =>
        start([process.execPath, "tests/journeys/main.ts", ...args], "inherit")
          .exited,
    ),
};

export type Plan = {
  readonly run: Run;
  readonly args: readonly string[];
  readonly timed: boolean;
  readonly lane: readonly string[] | null;
};

const OWN_PARALLEL = /^--parallel\b/;
const BY_NAME = /^(-t|--test-name-pattern)\b/;

const isPath = (arg: string, at: number, all: readonly string[]): boolean =>
  /^(?!-).*[./]/.test(arg) &&
  !(BY_NAME.test(all[at - 1] ?? "") || all[at - 1] === "--reporter-outfile");

export const planned = (argv: readonly string[]): Plan => {
  const [word, ...rest] = argv;
  const named =
    word !== undefined && Object.hasOwn(BUN_SUITES, word)
      ? (word as keyof typeof BUN_SUITES)
      : null;
  const given = named === null ? argv : rest;
  const isolated = given.some((arg) => /^--(no-)?isolate\b/.test(arg))
    ? []
    : ["--isolate=modules"];
  if (named === "lane")
    return {
      run: "lane",
      args: [...isolated, ...BUN_SUITES.lane, ...rest],
      timed: false,
      lane: null,
    };
  const folders = named === null ? [] : BUN_SUITES[named];
  if (given.some((arg) => /^--changed\b/.test(arg)))
    return {
      run: "suite",
      args: [...isolated, ...folders, ...given],
      timed: false,
      lane: null,
    };
  const everything = named === null && !argv.some(isPath);
  const withLane = everything && !argv.some((arg) => BY_NAME.test(arg));
  return {
    run: "suite",
    args: [
      ...isolated,
      `--timings=${TIMINGS}`,
      "--update-timings",
      ...folders,
      ...(withLane ? [NOT_LANE] : []),
      ...(everything ? ROOTS : []),
      ...given,
    ],
    timed: true,
    lane: withLane
      ? planned(["lane", ...given.filter((arg) => !OWN_PARALLEL.test(arg))])
          .args
      : null,
  };
};

const runBunTests = async (plan: Plan, start: Start): Promise<number> => {
  const use: Machine["use"] =
    process.env.RUNNER_ENVIRONMENT === "github-hosted" ? "dedicated" : "shared";
  const sampledBusy = use === "shared" ? await sampleBusyCores() : null;
  const machine: Machine = {
    cores: availableParallelism,
    minuteLoad: () => loadavg()[0]!,
    busyCores: () => sampledBusy,
    use,
  };
  const concise = (args: readonly string[]): readonly string[] =>
    conciseArgs(args, Boolean(process.stdout.isTTY), process.env.CI === "true");
  const { parallel, words } = chosen(machine, plan.run);
  const args = concise(plan.args);
  if (plan.timed) await seedTimingsCache(REPO_ROOT, TIMINGS);
  const hasOwnParallel = args.some((arg) => OWN_PARALLEL.test(arg));
  if (!hasOwnParallel) console.log(words);
  const runBatches = async (workers: number): Promise<number> => {
    for (const batch of batches(use, args)) {
      const count = batch.includes(BROWSER_TESTS) ? 1 : workers;
      const code = await start(
        [
          process.execPath,
          "test",
          ...(hasOwnParallel ? [] : [`--parallel=${count}`]),
          ...batch,
        ],
        "inherit",
      ).exited;
      if (code !== 0) return code;
    }
    return 0;
  };
  const runLane = async (files: readonly string[]): Promise<number> => {
    const workers = chosen(machine, "lane").parallel;
    const ran = start(
      [process.execPath, "test", `--parallel=${workers}`, ...concise(files)],
      "pipe",
    );
    const [out, err, code] = await Promise.all([
      new Response(ran.stdout).text(),
      new Response(ran.stderr).text(),
      ran.exited,
    ]);
    process.stdout.write(`\n--- lane ---\n${out}${err}`);
    return code;
  };
  const runAll = async (): Promise<number> => {
    if (plan.lane === null) return runBatches(parallel);
    if (parallel < 3) return (await runBatches(parallel)) || runLane(plan.lane);
    const [suite, lane] = await Promise.all([
      runBatches(parallel - 1),
      runLane(plan.lane),
    ]);
    return suite || lane;
  };
  const code =
    args.some((arg) => /^(\.\/)?tests\b/.test(arg)) &&
    !args.includes(NOT_TRACER)
      ? await withCargoCache(runAll, { lock: false })
      : await runAll();
  if (plan.timed) await publishTimingsCache(REPO_ROOT, TIMINGS);
  return code;
};

if (import.meta.main) {
  await ensurePinnedBun();
  const argv = process.argv.slice(2);
  const [word, ...rest] = argv;
  const other =
    word !== undefined && Object.hasOwn(OTHER_SUITES, word)
      ? OTHER_SUITES[word]
      : undefined;
  const isSuite = word !== undefined && Object.hasOwn(BUN_SUITES, word);
  if (
    (word === "driver" || word === "first-open") &&
    !isGitHubsMac(process.env, process.platform)
  ) {
    console.error(
      `The ${word} probe runs on GitHub's Macs only, never on a person's.`,
    );
    process.exitCode = 2;
  } else if (other !== undefined) process.exitCode = await other(rest);
  else if (word !== undefined && !isSuite && /^\w[\w-]*$/.test(word)) {
    console.error(
      `There is no suite named ${word}. Run bun run test, give it test files, or name one of: ${[...Object.keys(BUN_SUITES), ...Object.keys(OTHER_SUITES)].join(", ")}`,
    );
    process.exitCode = 2;
  } else
    process.exitCode = await inRunFolder(tmpdir(), (start) =>
      runBunTests(planned(argv), start),
    );
}
