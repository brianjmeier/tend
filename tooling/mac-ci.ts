import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
  readonly steps: readonly {
    readonly name?: string;
    readonly run?: string;
  }[];
};

const picksRust = (run: string): boolean => /\brustup default\b/.test(run);

/** The macOS jobs of ci.yml as commands: every shard in one, on the Rust that rust-toolchain.toml picks. */
export const macJobs = (workflow: string): readonly MacJob[] => {
  const { jobs } = Bun.YAML.parse(workflow) as {
    readonly jobs: Readonly<Record<string, WorkflowJob>>;
  };
  return JOBS.map((id) => {
    const job = jobs[id];
    if (job === undefined) throw new Error(`ci.yml has no ${id} job`);
    const steps = job.steps.flatMap(({ name, run }) => {
      if (run === undefined || picksRust(run)) return [];
      const command = run.replace("${{ matrix.shard }}", "1/1").trim();
      if (command.includes("${{"))
        throw new Error(
          `ci.yml's ${id} job uses an expression this Mac cannot fill in: ${command}`,
        );
      return [{ name: name ?? command, run: command }];
    });
    return { id, env: job.env ?? {}, steps };
  });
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

type Pull = { readonly number: number; readonly baseRefName: string };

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
      `[.[] | select(.head.sha == "${head}" and .head.repo.full_name == "${repository}") | {number, baseRefName: .base.ref}]`,
    ]),
  ) as readonly Pull[];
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

const runJob = async (
  job: MacJob,
  commit: string,
  scratch: string,
  cache: string,
  logs: string,
): Promise<string | null> => {
  const checkout = join(scratch, job.id);
  const temp = join(scratch, `${job.id}-temp`);
  mkdirSync(temp);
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
    ...withBunOnPath(),
    ...job.env,
    CI: "true",
    GIT_CONFIG_GLOBAL: join(temp, "gitconfig"),
    RUNNER_TEMP: temp,
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, "");
  try {
    for (const [at, step] of job.steps.entries()) {
      const log = join(logs, `${job.id}-${at + 1}.log`);
      const started = performance.now();
      const proc = Bun.spawn(["bash", "-e", "-o", "pipefail", "-c", step.run], {
        cwd: checkout,
        env,
        stdin: "ignore",
        stdout: Bun.file(log),
        stderr: Bun.file(`${log}.err`),
      });
      const code = await proc.exited;
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(
        `  ${code === 0 ? "PASS" : "FAIL"}  ${job.id.padEnd(9)} ${seconds.padStart(6)}s  ${step.name}`,
      );
      if (code !== 0) return log;
    }
    return null;
  } finally {
    if (existsSync(cargo)) renameSync(cargo, kept);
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
  mkdirSync(receipts, { recursive: true });
  const receipt = join(receipts, tree);
  console.log(
    `macOS checks · ${head.slice(0, 12)} merged into ${base} · tree ${tree.slice(0, 12)}${pull === null ? "" : ` · pull request ${pull.number}`}`,
  );
  let passed = existsSync(receipt);
  if (passed) console.log("  already passed here on this tree");
  else {
    if (pull !== null) await report(repository, head, "pending", tree);
    const scratch = mkdtempSync(join(cache, "run-"));
    const logs = join(REPO_ROOT, ".cache", "tend", "mac-ci", tree.slice(0, 12));
    rmSync(logs, { recursive: true, force: true });
    mkdirSync(logs, { recursive: true });
    try {
      const jobs = macJobs(
        await text(["git", "show", `${commit}:.github/workflows/ci.yml`]),
      );
      const failed = (
        await Promise.all(
          jobs.map((job) => runJob(job, commit, scratch, cache, logs)),
        )
      ).filter((log) => log !== null);
      passed = failed.length === 0;
      for (const log of failed) {
        const said = `${readFileSync(log, "utf8")}\n${readFileSync(`${log}.err`, "utf8")}`;
        console.log(
          `\n--- ${log}\n${said.trimEnd().split("\n").slice(-30).join("\n")}`,
        );
      }
      if (passed) writeFileSync(receipt, `${head} ${onto}\n`);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
      if (pull !== null)
        await report(repository, head, passed ? "success" : "failure", tree);
    }
  }
  if (passed && pull !== null) await report(repository, head, "success", tree);
  console.log(
    `${passed ? "PASSED" : "FAILED"} in ${((performance.now() - started) / 1000).toFixed(0)}s${pull === null ? " · not reported: push this commit to an open pull request, then run it again" : ""}`,
  );
  process.exitCode = passed ? 0 : 1;
}
