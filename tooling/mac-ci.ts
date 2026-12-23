import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

import {
  allPassed,
  cloneAt,
  type LocalRun,
  said,
  startRun,
  tookWords,
} from "./local-run";
import {
  CONTEXT,
  describes,
  describesUpgrades,
  type State,
  UPGRADES,
} from "./mac-result";
import { askedOf, plannedFor, rehearsed } from "./rehearse";
import { ensurePinnedBun, withBunOnPath, REPO_ROOT } from "./toolchain";

const JOBS = ["mac-shell", "mac"] as const;

export type Step = { readonly name: string; readonly run: string };
export type MacJob = {
  readonly id: string;
  readonly env: Readonly<Record<string, string>>;
  readonly steps: readonly Step[];
};

type WorkflowJob = {
  readonly needs?: string | readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly steps: readonly Readonly<Record<string, unknown>>[];
};

const RUST_STEP = "Rust as mise.toml names it";

/** What this Mac runs as GitHub does, or need not. Anything else could change what the checks mean. */
const UNDERSTOOD = {
  workflow: ["name", "run-name", "on", "permissions", "concurrency", "jobs"],
  job: [
    ...["name", "needs", "if", "runs-on", "timeout-minutes", "strategy"],
    ...["env", "steps"],
  ],
  step: ["id", "if", "name", "run"],
  /** The clone, Bun and Rust's output are already here. */
  actions: ["actions/checkout@", "oven-sh/setup-bun@", "actions/cache@"],
} as const;

const refuseOthers = (
  what: string,
  held: Readonly<Record<string, unknown>>,
  known: readonly string[],
): void => {
  const strange = Object.keys(held).filter((key) => !known.includes(key));
  if (strange.length > 0)
    throw new Error(
      `this Mac cannot run ${what} as GitHub does (${strange.join(", ")})`,
    );
};

/** The macOS jobs of ci.yml as commands: every shard in one, on the Rust that rust-toolchain.toml picks. */
export const macJobs = (workflow: string): readonly MacJob[] => {
  const parsed = Bun.YAML.parse(workflow) as {
    readonly jobs: Readonly<Record<string, WorkflowJob>>;
  };
  refuseOthers("ci.yml", parsed, UNDERSTOOD.workflow);
  const { jobs } = parsed;
  for (const [id, { needs = [] }] of Object.entries(jobs))
    if ([needs].flat().includes("local-mac") && !JOBS.some((one) => one === id))
      throw new Error(
        `ci.yml skips its ${id} job on this Mac's word, and this Mac does not run it`,
      );
  return JOBS.map((id) => {
    const job = jobs[id];
    if (job === undefined) throw new Error(`ci.yml has no ${id} job`);
    refuseOthers(`ci.yml's ${id} job`, job, UNDERSTOOD.job);
    const steps = job.steps.flatMap((step) => {
      if (typeof step.run !== "string") {
        const action = String(step.uses);
        if (!UNDERSTOOD.actions.some((known) => action.startsWith(known)))
          throw new Error(
            `this Mac cannot run ${action} in ci.yml's ${id} job`,
          );
        return [];
      }
      if (step.name === RUST_STEP) return [];
      const command = step.run.replace("${{ matrix.shard }}", "1/1").trim();
      refuseOthers(
        `a step of ci.yml's ${id} job, ${command},`,
        step,
        UNDERSTOOD.step,
      );
      if (command.includes("${{"))
        throw new Error(
          `this Mac cannot fill in a step of ci.yml's ${id} job: ${command}`,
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

type Pull = {
  readonly number: number;
  readonly base: string;
  readonly from: string;
};

const openPull = async (
  repository: string,
  head: string,
): Promise<Pull | null> => {
  const open =
    (await $`gh api ${`repos/${repository}/pulls?state=open&per_page=100`}`
      .quiet()
      .json()) as readonly {
      readonly number: number;
      readonly head: {
        readonly sha: string;
        readonly repo: { readonly full_name: string } | null;
      };
      readonly base: { readonly ref: string };
    }[];
  const pulls = open
    .filter((pull) => pull.head.sha === head)
    .map((pull) => ({
      number: pull.number,
      base: pull.base.ref,
      from: pull.head.repo?.full_name ?? "a deleted fork",
    }));
  const foreign = pulls.find((pull) => pull.from !== repository);
  if (foreign !== undefined)
    throw new Error(
      `pull request ${foreign.number} comes from ${foreign.from}: its code would run as you on this Mac, so GitHub checks it instead`,
    );
  return pulls[0] ?? null;
};

export type Proof = {
  readonly context: string;
  readonly description: string;
  readonly run: () => Promise<boolean>;
};

/** Run each proof after the one before it passed. One that did not pass is left to GitHub. */
export const inTurn = async (
  proofs: readonly Proof[],
  report: (proof: Proof, state: State) => Promise<void>,
): Promise<boolean> => {
  const left = [...proofs];
  try {
    for (const proof of proofs) await report(proof, "pending");
    for (const proof of proofs) {
      if (!(await proof.run())) return false;
      await report(proof, "success");
      left.shift();
    }
    return true;
  } finally {
    for (const proof of left) await report(proof, "failure");
  }
};

/** The iPhone and iPad upgrades of a commit, or none where this Mac cannot run them. */
const upgradesOf = async (
  commit: string,
  tree: string,
): Promise<readonly Proof[]> => {
  try {
    for (const tool of ["xcodebuild", "xcodegen"])
      if (Bun.which(tool) === null) throw new Error(`${tool} is missing`);
    if (!(await said($`xcrun simctl list runtimes available`)).includes("iOS "))
      throw new Error("Xcode has no iOS simulator");
    const planned = await plannedFor(commit);
    return [
      {
        context: UPGRADES,
        description: describesUpgrades(tree, planned.current),
        run: async () => {
          const started = performance.now();
          const ended = await rehearsed(planned, askedOf(["--ios"]));
          console.log(
            `iPhone and iPad upgrades ${ended.toUpperCase()} in ${tookWords(performance.now() - started)}`,
          );
          return ended === "passed";
        },
      },
    ];
  } catch (error) {
    console.log(
      `GitHub will run the iPhone and iPad upgrades: ${(error as Error).message}`,
    );
    return [];
  }
};

const STEP_MS = 30 * 60_000;

const runJob = async (
  run: LocalRun,
  job: MacJob,
  commit: string,
  bunCache: string,
): Promise<void> => {
  const checkout = join(run.scratch, job.id);
  const temp = join(run.scratch, `${job.id}-temp`);
  mkdirSync(join(temp, "home"), { recursive: true });
  await cloneAt(commit, checkout);
  const kept = join(run.cache, `cargo-${job.id}`);
  const cargo = join(checkout, ".cache", "cargo");
  mkdirSync(join(checkout, ".cache"), { recursive: true });
  if (existsSync(kept)) renameSync(kept, cargo);
  const env = {
    ...checkEnv(withBunOnPath(), homedir(), bunCache, temp),
    ...job.env,
  };
  try {
    for (const step of job.steps)
      await run.step(
        job.id,
        step.name,
        ["bash", "-e", "-o", "pipefail", "-c", step.run],
        { cwd: checkout, env, limitMs: STEP_MS },
      );
  } finally {
    if (existsSync(cargo)) {
      rmSync(kept, { recursive: true, force: true });
      renameSync(cargo, kept);
    }
  }
};

if (import.meta.main) {
  await ensurePinnedBun();
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("the macOS checks need an Apple silicon Mac");
  const started = performance.now();
  const repository = await said(
    $`gh repo view --json nameWithOwner --jq .nameWithOwner`,
  );
  const head = await said($`git rev-parse HEAD`);
  const pull = await openPull(repository, head);
  const base = pull?.base ?? "main";
  await said($`git fetch --quiet origin refs/heads/${base}`);
  const onto = await said($`git rev-parse FETCH_HEAD`);
  const tree = await said($`git merge-tree --write-tree ${onto} ${head}`);
  const commit = await said(
    $`git -c user.name=${"Tend CI"} -c user.email=ci@tend.invalid commit-tree ${tree} -p ${onto} -p ${head} -m ${`${head} into ${onto}`}`,
  );
  const bunCache = await said($`${process.execPath} pm cache`);
  console.log(
    `macOS checks · ${head.slice(0, 12)} merged into ${base} · tree ${tree.slice(0, 12)}${pull === null ? "" : ` · pull request ${pull.number}`}`,
  );
  const jobs = macJobs(
    await said($`git show ${`${commit}:.github/workflows/ci.yml`}`),
  );
  const upgrades = pull?.base === "main" ? await upgradesOf(commit, tree) : [];
  const run = startRun(
    join(homedir(), ".cache", "tend-ci"),
    join(REPO_ROOT, ".cache", "tend", "mac-ci", tree.slice(0, 12)),
  );
  const checks: Proof = {
    context: CONTEXT,
    description: describes(tree),
    run: async () => {
      try {
        const passed =
          (await allPassed(
            jobs.map((job) => runJob(run, job, commit, bunCache)),
          )) && !run.isStopped();
        console.log(
          `macOS checks ${passed ? "PASSED" : run.isStopped() ? "STOPPED" : "FAILED"} in ${tookWords(performance.now() - started)}${pull === null ? " · not reported: push this commit to an open pull request, then run it again" : ""}`,
        );
        return passed;
      } finally {
        run.close();
      }
    },
  };
  const passed = await inTurn(
    [checks, ...upgrades],
    async ({ context, description }, state) => {
      if (pull !== null)
        await $`gh api --method POST repos/${repository}/statuses/${head} -f state=${state} -f context=${context} -f description=${description}`.quiet();
    },
  );
  process.exitCode = passed ? 0 : 1;
}
