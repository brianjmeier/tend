import { availableParallelism, cpus, loadavg } from "node:os";
import { resolve } from "node:path";

import { ensurePinnedBun, withBunOnPath } from "./toolchain";
import {
  publishCargoCache,
  publishTimingsCache,
  seedCargoCache,
  seedTimingsCache,
} from "./worktree-cache";

const REPO_ROOT = resolve(import.meta.dir, "..");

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

export const chosen = (
  machine: Machine,
  run: Run,
  override?: number | null,
): Chosen => {
  const cores = machine.cores();
  const load = machine.minuteLoad();
  if (override !== undefined && override !== null && override >= 1) {
    const parallel = Math.max(1, Math.floor(override));
    return {
      parallel,
      words: `bun test runs ${parallel} at a time: overridden via TEND_TEST_PARALLEL (${cores} cores)`,
    };
  }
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

const runOf = (word: string | undefined): Run => {
  if (word === "suite" || word === "lane") return word;
  throw new Error(`the first word names the run, suite or lane, not ${word}`);
};

const BROWSER_TESTS = ".browser.test.ts";

export const batches = (
  use: Machine["use"],
  args: readonly string[],
): readonly (readonly string[])[] => {
  if (use === "shared" || !args.includes("./apps") || !args.includes("./tests"))
    return [args];
  if (args.includes("--path-ignore-patterns=**/tests/tracer/**")) {
    const shard = args.find((arg) => arg.startsWith("--shard="));
    if (!shard) return [args];
    const suite = [...args, `--path-ignore-patterns=**/*${BROWSER_TESTS}`];
    return shard.startsWith("--shard=1/") ? [[BROWSER_TESTS], suite] : [suite];
  }
  return [
    args.filter((arg) => arg !== "./tests"),
    args.filter((arg) => !arg.startsWith("./") || arg === "./tests"),
  ];
};

export const conciseArgs = (
  args: readonly string[],
  isTTY: boolean,
  env: Readonly<Record<string, string | undefined>> = process.env,
): readonly string[] => {
  const verbose = args.includes("--verbose");
  const cleaned = verbose ? args.filter((arg) => arg !== "--verbose") : args;
  if (verbose || env.TEND_TEST_VERBOSE === "1") return cleaned;
  const hasExplicitOutput = cleaned.some(
    (arg) =>
      arg === "--only-failures" ||
      arg === "--dots" ||
      arg === "--reporter" ||
      arg.startsWith("--reporter="),
  );
  if (hasExplicitOutput) return cleaned;
  if (env.TEND_TEST_QUIET === "1" || (!isTTY && env.CI !== "true")) {
    return ["--only-failures", ...cleaned];
  }
  return cleaned;
};

const flagValue = (args: readonly string[], flag: string): string | null => {
  const prefix = `${flag}=`;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
    if (arg === flag && i + 1 < args.length) return args[i + 1]!;
  }
  return null;
};

const parseOverride = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): number | null => {
  const raw = env.TEND_TEST_PARALLEL?.trim();
  if (raw === undefined || raw === "") return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
};

const runsTracer = (args: readonly string[]): boolean => {
  const ignoresTracer = args.some((arg) => arg.includes("tests/tracer"));
  if (ignoresTracer) return false;
  return args.some(
    (arg) =>
      arg === "./tests" ||
      arg === "tests" ||
      arg.startsWith("./tests/tracer") ||
      arg.startsWith("tests/tracer"),
  );
};

if (import.meta.main) {
  await ensurePinnedBun();
  const [word, ...rawArgs] = process.argv.slice(2);
  const run = runOf(word);
  const withLane = rawArgs.includes("--with-lane");
  const strippedArgs = withLane
    ? rawArgs.filter((arg) => arg !== "--with-lane")
    : rawArgs;
  const use: Machine["use"] =
    process.env.RUNNER_ENVIRONMENT === "github-hosted" ? "dedicated" : "shared";
  const sampledBusy = use === "shared" ? await sampleBusyCores() : null;
  const realMachine: Machine = {
    cores: availableParallelism,
    minuteLoad: () => loadavg()[0]!,
    busyCores: () => sampledBusy,
    use,
  };
  const { parallel, words } = chosen(realMachine, run, parseOverride());
  const finalArgs = conciseArgs(strippedArgs, Boolean(process.stdout.isTTY));
  const timingsPath = flagValue(finalArgs, "--timings");
  const updatesTimings = finalArgs.includes("--update-timings");
  const includesTracer = run === "suite" && runsTracer(finalArgs);

  const [, seededCargo] = await Promise.all([
    timingsPath !== null
      ? seedTimingsCache(REPO_ROOT, timingsPath)
      : Promise.resolve(false),
    includesTracer
      ? seedCargoCache(REPO_ROOT)
      : Promise.resolve({ seeded: false, ms: 0 }),
  ]);

  console.log(words);
  if (seededCargo.seeded) {
    console.log(
      `Seeded .cache/cargo from worktree cache via APFS clone (${(seededCargo.ms / 1000).toFixed(1)}s)`,
    );
  }

  const childEnv = withBunOnPath();
  const hasExplicitParallel = finalArgs.some(
    (arg) => arg === "--parallel" || arg.startsWith("--parallel="),
  );

  const runBatches = async (
    batchList: readonly (readonly string[])[],
    workersFor: (batch: readonly string[]) => number,
  ): Promise<number> => {
    for (const batch of batchList) {
      const workers = workersFor(batch);
      const parallelArgs = hasExplicitParallel ? [] : [`--parallel=${workers}`];
      const tests = Bun.spawn(
        [process.execPath, "test", ...parallelArgs, ...batch],
        { stdio: ["inherit", "inherit", "inherit"], env: childEnv },
      );
      const result = await tests.exited;
      if (result !== 0) return result;
    }
    return 0;
  };

  let exitCode = 0;
  if (withLane && run === "suite") {
    const laneWorkers = chosen(realMachine, "lane", null).parallel;
    const laneArgs = conciseArgs(
      ["--isolate=modules", ".lane.test.ts"],
      Boolean(process.stdout.isTTY),
    );
    const runLaneBuffered = async (): Promise<{
      readonly code: number;
      readonly output: string;
    }> => {
      const proc = Bun.spawn(
        [process.execPath, "test", `--parallel=${laneWorkers}`, ...laneArgs],
        { stdout: "pipe", stderr: "pipe", env: childEnv },
      );
      const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { code, output: `${out}${err}` };
    };
    if (parallel >= 3) {
      const suiteWorkers = Math.max(1, parallel - 1);
      const [suiteCode, laneResult] = await Promise.all([
        runBatches(batches(use, finalArgs), (batch) =>
          batch.includes(BROWSER_TESTS) ? 1 : suiteWorkers,
        ),
        runLaneBuffered(),
      ]);
      if (laneResult.output.trim() !== "") {
        process.stdout.write(`\n--- test:lane ---\n${laneResult.output}`);
      }
      exitCode = suiteCode !== 0 ? suiteCode : laneResult.code;
    } else {
      const suiteCode = await runBatches(batches(use, finalArgs), (batch) =>
        batch.includes(BROWSER_TESTS) ? 1 : parallel,
      );
      if (suiteCode !== 0) {
        exitCode = suiteCode;
      } else {
        const laneResult = await runLaneBuffered();
        if (laneResult.output.trim() !== "") {
          process.stdout.write(`\n--- test:lane ---\n${laneResult.output}`);
        }
        exitCode = laneResult.code;
      }
    }
  } else {
    exitCode = await runBatches(batches(use, finalArgs), (batch) =>
      batch.includes(BROWSER_TESTS) ? 1 : parallel,
    );
  }

  if (timingsPath !== null && updatesTimings) {
    await publishTimingsCache(REPO_ROOT, timingsPath);
  }
  if (exitCode === 0 && includesTracer) {
    await publishCargoCache(REPO_ROOT);
  }
  if (exitCode !== 0) process.exit(exitCode);
}
