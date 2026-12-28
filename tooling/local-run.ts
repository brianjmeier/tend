import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { $ } from "bun";

import { REPO_ROOT } from "./toolchain";

export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Hold a cache folder for one run at a time. A lock left by a run that died is taken over. */
export const holdCache = (
  cache: string,
  pid: number,
  alive: (pid: number) => boolean,
): (() => void) => {
  const lock = join(cache, "running");
  const holder = existsSync(lock) ? Number(readFileSync(lock, "utf8")) : null;
  if (holder !== null && alive(holder))
    throw new Error(`already running here (pid ${holder})`);
  if (holder !== null) rmSync(lock);
  writeFileSync(lock, String(pid), { flag: "wx" });
  return () => rmSync(lock, { force: true });
};

const PASSED_ON = [
  "PATH",
  "USER",
  "LOGNAME",
  "LANG",
  "TMPDIR",
  "DEVELOPER_DIR",
] as const;

/** What checks whose result is posted see of the person's environment: tools and caches, no tokens and no HOME. */
export const checkEnv = (
  own: Readonly<Record<string, string | undefined>>,
  home: string,
  bunCache: string,
  temp: string,
): Record<string, string> => ({
  ...Object.fromEntries(
    PASSED_ON.flatMap((name) => {
      const value = own[name];
      return value === undefined ? [] : [[name, value]];
    }),
  ),
  CARGO_HOME: own.CARGO_HOME ?? join(home, ".cargo"),
  RUSTUP_HOME: own.RUSTUP_HOME ?? join(home, ".rustup"),
  BUN_INSTALL_CACHE_DIR: bunCache,
  CI: "true",
  HOME: join(temp, "home"),
  RUNNER_TEMP: temp,
  SHELL: "/bin/bash",
});

const LAST_LINES = 25;

/**
 * The end of a failed step's log, led by any earlier line where a release
 * script named its cause, since those scripts print their evidence after it.
 */
export const failureIn = (log: string): string => {
  const lines = log.trimEnd().split("\n");
  const last = lines.slice(-LAST_LINES);
  const causes = lines
    .slice(0, -LAST_LINES)
    .filter((line) => / (failed|refused): /.test(line));
  return [...causes, ...last].join("\n");
};

export const tookWords = (ms: number): string =>
  ms < 60_000
    ? `${(ms / 1000).toFixed(1)}s`
    : `${Math.floor(ms / 60_000)}m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`;

export type StepOptions = {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly limitMs: number;
};

export type LocalRun = {
  /** Kept between runs. */
  readonly cache: string;
  /** Removed when the run ends. */
  readonly scratch: string;
  readonly logs: string;
  /** Run one command into its own log, and throw if it does not succeed. */
  readonly step: (
    lane: string,
    name: string,
    command: readonly string[],
    options: StepOptions,
  ) => Promise<void>;
  /** Ask every step to stop. Asked again, kill them. */
  readonly stop: () => void;
  readonly isStopped: () => boolean;
  readonly close: () => void;
};

/** Signal a step and all it started, unless it has just ended. */
export const signalled = (pid: number, signal: "SIGTERM" | "SIGKILL"): void => {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    // macOS says EPERM for a group that has ended and is not yet collected.
    if (!["ESRCH", "EPERM"].includes((error as { code?: string }).code ?? ""))
      throw error;
  }
};

/** A stopped or overdue step gets this long to clean up; the phone scripts delete their device. */
const CLEAN_UP_MS = 240_000;

/** Ctrl-C, being told to end, and the terminal closing. */
export const STOPS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Start a run. Ctrl-C asks its steps to stop, and a second one kills them. */
export const startRun = (cache: string, logs: string): LocalRun => {
  mkdirSync(cache, { recursive: true });
  const release = holdCache(cache, process.pid, isAlive);
  for (const left of readdirSync(cache))
    if (left.startsWith("run-"))
      rmSync(join(cache, left), { recursive: true, force: true });
  const scratch = mkdtempSync(join(cache, "run-"));
  rmSync(logs, { recursive: true, force: true });
  mkdirSync(logs, { recursive: true });
  const running = new Set<number>();
  let stopped = false;
  const stop = (): void => {
    const signal = stopped ? "SIGKILL" : "SIGTERM";
    stopped = true;
    for (const pid of running) signalled(pid, signal);
  };
  for (const signal of STOPS) process.on(signal, stop);
  let count = 0;
  const step: LocalRun["step"] = async (lane, name, command, options) => {
    if (stopped) throw new Error("stopped");
    count += 1;
    const log = join(
      logs,
      `${String(count).padStart(2, "0")}-${lane}-${name.replace(/[^A-Za-z0-9.]+/g, "-").slice(0, 50)}.log`,
    );
    const out = openSync(log, "w");
    const started = performance.now();
    const child = Bun.spawn([...command], {
      cwd: options.cwd,
      env: { ...options.env },
      stdio: ["ignore", out, out],
      detached: true,
    });
    running.add(child.pid);
    let isLate = false;
    const timers = [
      setTimeout(() => {
        isLate = true;
        signalled(child.pid, "SIGTERM");
      }, options.limitMs),
      setTimeout(
        () => signalled(child.pid, "SIGKILL"),
        options.limitMs + CLEAN_UP_MS,
      ),
    ];
    const code = await child.exited;
    timers.forEach(clearTimeout);
    running.delete(child.pid);
    closeSync(out);
    if (stopped) throw new Error("stopped");
    const passed = code === 0 && !isLate;
    console.log(
      `  ${passed ? "PASS" : "FAIL"}  ${lane.padEnd(9)} ${tookWords(performance.now() - started).padStart(7)}  ${name}`,
    );
    if (!passed)
      throw new Error(
        `${lane}: ${name} ${isLate ? `ran out of its ${tookWords(options.limitMs)}` : `ended with ${child.signalCode ?? code}`} · ${log}\n${failureIn(readFileSync(log, "utf8"))}`,
      );
  };
  return {
    cache,
    scratch,
    logs,
    step,
    stop,
    isStopped: () => stopped,
    close: () => {
      rmSync(scratch, { recursive: true, force: true });
      release();
      for (const signal of STOPS) process.off(signal, stop);
    },
  };
};

/** Wait for every lane, so none loses files it still uses, then print what failed. */
export const allPassed = async (
  lanes: readonly Promise<unknown>[],
): Promise<boolean> => {
  const ended = await Promise.allSettled(lanes);
  const failed = ended.flatMap((one) =>
    one.status === "rejected" ? [String((one.reason as Error).message)] : [],
  );
  for (const why of failed) if (why !== "stopped") console.log(`\n--- ${why}`);
  return failed.length === 0;
};

/** Run lanes that are only worth passing together: the first to fail stops the rest. */
export const untilOneFails = async (
  run: LocalRun,
  lanes: readonly Promise<unknown>[],
): Promise<"passed" | "failed" | "stopped"> => {
  let hasFailed = false;
  const passed = await allPassed(
    lanes.map((lane) =>
      lane.catch((error: unknown) => {
        if (!run.isStopped()) {
          hasFailed = true;
          run.stop();
        }
        throw error;
      }),
    ),
  );
  if (hasFailed) return "failed";
  return passed && !run.isStopped() ? "passed" : "stopped";
};

const CACHE_TAG = "Signature: 8a477f597d28d172789f06886806bc55\n";

/**
 * Drop Tend's own builds from Cargo output that is kept between runs. Every run
 * clones Tend afresh, so Cargo builds it again and never uses them. What Tend
 * depends on stays.
 */
export const dropOwnBuilds = async (
  cargo: string,
  checkout: string,
  env: StepOptions["env"],
): Promise<void> => {
  if (!existsSync(cargo)) return;
  const tag = join(cargo, "CACHEDIR.TAG");
  if (!existsSync(tag)) writeFileSync(tag, CACHE_TAG);
  const triples = readdirSync(cargo)
    .filter((name) => name.includes("-"))
    .sort();
  for (const triple of ["", ...triples])
    for (const [folder, profile] of [
      ["debug", "dev"],
      ["release", "release"],
    ] as const)
      if (existsSync(join(cargo, triple, folder)))
        await $`cargo clean --quiet --offline --locked --package tend-window --manifest-path ${join(checkout, "native/shell/Cargo.toml")} --target-dir ${cargo} --profile ${profile} ${triple === "" ? [] : ["--target", triple]}`
          .env({ ...env })
          .quiet()
          .nothrow();
};

/** A throwaway clone of a repository at a commit. */
export const cloneAt = async (
  from: string,
  commit: string,
  to: string,
): Promise<void> => {
  await $`git clone --quiet --local --no-checkout ${from} ${to}`.quiet();
  await $`git fetch --quiet ${from} ${commit} && git checkout --quiet --detach ${commit}`
    .cwd(to)
    .quiet();
};

export const said = async (command: $.ShellPromise): Promise<string> =>
  (await command.cwd(REPO_ROOT).quiet().text()).trim();
