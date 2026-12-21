import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { ensurePinnedBun, withBunOnPath } from "./toolchain";

export const CONTEXT = "local-mac";
const JOBS = ["mac-shell", "mac"] as const;
const REPO_ROOT = resolve(import.meta.dir, "..");

export type Step = { readonly name: string; readonly run: string };
export type MacJob = {
  readonly id: string;
  readonly env: Readonly<Record<string, string>>;
  readonly steps: readonly Step[];
};

type WorkflowJob = {
  readonly env?: Readonly<Record<string, string>>;
  readonly steps: readonly Readonly<Record<string, unknown>>[];
};

const RUST_STEP = "Rust as mise.toml names it";
const UNDERSTOOD = new Set(["id", "if", "name", "run"]);

/** The macOS jobs of ci.yml as commands: every shard in one, on the Rust that rust-toolchain.toml picks. */
export const macJobs = (workflow: string): readonly MacJob[] => {
  const { jobs } = Bun.YAML.parse(workflow) as {
    readonly jobs: Readonly<Record<string, WorkflowJob>>;
  };
  return JOBS.map((id) => {
    const job = jobs[id];
    if (job === undefined) throw new Error(`ci.yml has no ${id} job`);
    const steps = job.steps.flatMap((step) => {
      if (typeof step.run !== "string" || step.name === RUST_STEP) return [];
      const command = step.run.replace("${{ matrix.shard }}", "1/1").trim();
      const strange = Object.keys(step).filter((key) => !UNDERSTOOD.has(key));
      if (strange.length > 0 || command.includes("${{"))
        throw new Error(
          `this Mac cannot run a step of ci.yml's ${id} job as GitHub does${strange.length > 0 ? ` (${strange.join(", ")})` : ""}: ${command}`,
        );
      return [{ name: String(step.name ?? command), run: command }];
    });
    return { id, env: job.env ?? {}, steps };
  });
};

const PASSED_ON = [
  "PATH",
  "USER",
  "LOGNAME",
  "LANG",
  "TMPDIR",
  "DEVELOPER_DIR",
] as const;

/** What the checks see of the person's environment: tools and caches, no tokens and no HOME. */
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

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Hold the cache for one run at a time. A lock left by a run that died is taken over. */
export const holdCache = (
  cache: string,
  pid: number,
  alive: (pid: number) => boolean,
): (() => void) => {
  const lock = join(cache, "running");
  const holder = existsSync(lock) ? Number(readFileSync(lock, "utf8")) : null;
  if (holder !== null && alive(holder))
    throw new Error(
      `the macOS checks are already running here (pid ${holder})`,
    );
  if (holder !== null) rmSync(lock);
  writeFileSync(lock, String(pid), { flag: "wx" });
  return () => rmSync(lock, { force: true });
};

const text = async (
  cmd: readonly string[],
  cwd: string = REPO_ROOT,
): Promise<string> => {
  const proc = Bun.spawn([...cmd], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0)
    throw new Error(`${cmd.join(" ")} exited ${code}: ${err.trim()}`);
  return out.trim();
};

type Pull = {
  readonly number: number;
  readonly baseRefName: string;
  readonly from: string | null;
};

const openPull = async (
  repository: string,
  head: string,
): Promise<Pull | null> => {
  const pulls = JSON.parse(
    await text([
      "gh",
      "api",
      `repos/${repository}/pulls?state=open&per_page=100`,
      "--jq",
      `[.[] | select(.head.sha == "${head}") | {number, baseRefName: .base.ref, from: .head.repo.full_name}]`,
    ]),
  ) as readonly Pull[];
  const foreign = pulls.find((pull) => pull.from !== repository);
  if (foreign !== undefined)
    throw new Error(
      `pull request ${foreign.number} comes from ${foreign.from}: its code would run as you on this Mac, so GitHub checks it instead`,
    );
  return pulls[0] ?? null;
};

export type State = "pending" | "success" | "failure";

const report = async (
  repository: string,
  head: string,
  state: State,
  tree: string,
): Promise<void> => {
  await text([
    "gh",
    "api",
    "--method",
    "POST",
    `repos/${repository}/statuses/${head}`,
    "-f",
    `state=${state}`,
    "-f",
    `context=${CONTEXT}`,
    "-f",
    `description=tree ${tree}`,
  ]);
};

const running = new Set<number>();
let stopped = false;
const stop = (): void => {
  const signal = stopped ? "SIGKILL" : "SIGTERM";
  stopped = true;
  for (const pid of running) process.kill(-pid, signal);
};

const runJob = async (
  job: MacJob,
  commit: string,
  scratch: string,
  cache: string,
  bunCache: string,
  logs: string,
): Promise<string | null> => {
  const checkout = join(scratch, job.id);
  const temp = join(scratch, `${job.id}-temp`);
  mkdirSync(join(temp, "home"), { recursive: true });
  await text([
    "git",
    "clone",
    "--quiet",
    "--local",
    "--no-checkout",
    REPO_ROOT,
    checkout,
  ]);
  await text(["git", "fetch", "--quiet", REPO_ROOT, commit], checkout);
  await text(["git", "checkout", "--quiet", "--detach", commit], checkout);
  const kept = join(cache, `cargo-${job.id}`);
  const cargo = join(checkout, ".cache", "cargo");
  mkdirSync(join(checkout, ".cache"), { recursive: true });
  if (existsSync(kept)) renameSync(kept, cargo);
  const env = {
    ...checkEnv(withBunOnPath(), homedir(), bunCache, temp),
    ...job.env,
  };
  try {
    for (const [at, step] of job.steps.entries()) {
      if (stopped) return "stopped";
      const log = join(logs, `${job.id}-${at + 1}.log`);
      const started = performance.now();
      const proc = Bun.spawn(["bash", "-e", "-o", "pipefail", "-c", step.run], {
        cwd: checkout,
        env,
        stdin: "ignore",
        stdout: Bun.file(log),
        stderr: Bun.file(`${log}.err`),
        detached: true,
      });
      running.add(proc.pid);
      const code = await proc.exited;
      running.delete(proc.pid);
      if (stopped) return "stopped";
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(
        `  ${code === 0 ? "PASS" : "FAIL"}  ${job.id.padEnd(9)} ${seconds.padStart(6)}s  ${step.name}`,
      );
      if (code !== 0) return log;
    }
    return null;
  } finally {
    if (existsSync(cargo)) {
      rmSync(kept, { recursive: true, force: true });
      renameSync(cargo, kept);
    }
    const timings = join(checkout, ".cache", "tend", "test-timings.json");
    if (existsSync(timings))
      copyFileSync(timings, join(logs, `${job.id}-timings.json`));
  }
};

if (import.meta.main) {
  await ensurePinnedBun();
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("the macOS checks need an Apple silicon Mac");
  const started = performance.now();
  const repository = await text([
    "gh",
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "--jq",
    ".nameWithOwner",
  ]);
  const head = await text(["git", "rev-parse", "HEAD"]);
  const pull = await openPull(repository, head);
  const base = pull?.baseRefName ?? "main";
  await text(["git", "fetch", "--quiet", "origin", `refs/heads/${base}`]);
  const onto = await text(["git", "rev-parse", "FETCH_HEAD"]);
  const tree = await text(["git", "merge-tree", "--write-tree", onto, head]);
  const commit = await text([
    "git",
    "-c",
    "user.name=Tend CI",
    "-c",
    "user.email=ci@tend.invalid",
    "commit-tree",
    tree,
    "-p",
    onto,
    "-p",
    head,
    "-m",
    `${head} into ${onto}`,
  ]);
  const cache = join(homedir(), ".cache", "tend-ci");
  const receipts = join(cache, "passed");
  const bunCache = await text([process.execPath, "pm", "cache"]);
  mkdirSync(receipts, { recursive: true });
  const tools = await Promise.all([
    text(["sw_vers", "-buildVersion"]),
    text(["xcodebuild", "-version"]),
    text(["rustc", "--version"]),
  ]);
  const receipt = join(
    receipts,
    `${tree}-${Bun.hash([Bun.version, ...tools].join("\n")).toString(16)}`,
  );
  console.log(
    `macOS checks · ${head.slice(0, 12)} merged into ${base} · tree ${tree.slice(0, 12)}${pull === null ? "" : ` · pull request ${pull.number}`}`,
  );
  let passed = existsSync(receipt) && !process.argv.includes("--again");
  if (passed) {
    console.log("  already passed here on this tree and these tools");
    if (pull !== null) await report(repository, head, "success", tree);
  } else {
    const jobs = macJobs(
      await text(["git", "show", `${commit}:.github/workflows/ci.yml`]),
    );
    const release = holdCache(cache, process.pid, isAlive);
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    for (const left of readdirSync(cache))
      if (left.startsWith("run-"))
        rmSync(join(cache, left), { recursive: true, force: true });
    const scratch = mkdtempSync(join(cache, "run-"));
    const logs = join(REPO_ROOT, ".cache", "tend", "mac-ci", tree.slice(0, 12));
    rmSync(logs, { recursive: true, force: true });
    mkdirSync(logs, { recursive: true });
    try {
      if (pull !== null) await report(repository, head, "pending", tree);
      const ended = await Promise.allSettled(
        jobs.map((job) => runJob(job, commit, scratch, cache, bunCache, logs)),
      );
      passed =
        !stopped &&
        ended.every((one) => one.status === "fulfilled" && one.value === null);
      for (const one of ended) {
        if (one.status === "rejected") console.log(`\n${one.reason}`);
        else if (one.value !== null && one.value !== "stopped") {
          const said = `${readFileSync(one.value, "utf8")}\n${readFileSync(`${one.value}.err`, "utf8")}`;
          console.log(
            `\n--- ${one.value}\n${said.trimEnd().split("\n").slice(-30).join("\n")}`,
          );
        }
      }
      if (passed) writeFileSync(receipt, `${head} ${onto}\n`);
    } finally {
      if (pull !== null)
        await report(repository, head, passed ? "success" : "failure", tree);
      rmSync(scratch, { recursive: true, force: true });
      release();
    }
  }
  console.log(
    `${passed ? "PASSED" : stopped ? "STOPPED" : "FAILED"} in ${((performance.now() - started) / 1000).toFixed(0)}s${pull === null ? " · not reported: push this commit to an open pull request, then run it again" : ""}`,
  );
  process.exitCode = passed ? 0 : 1;
}
