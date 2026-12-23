import { appendFileSync } from "node:fs";

import { repositoryReader } from "./release/protection";

/** The commit status by which the owner's Mac says it ran the macOS checks on a tree. */
export const CONTEXT = "local-mac";
export const describes = (tree: string): string => `tree ${tree}`;

/** The same for the iPhone and iPad upgrades, which start from the version everyone has. */
export const UPGRADES = "local-mac-upgrades";
export const describesUpgrades = (tree: string, from: string): string =>
  `${describes(tree)} from ${from}`;

export type State = "pending" | "success" | "failure";

type Status = {
  readonly state: string;
  readonly context: string;
  readonly description: string | null;
  readonly creator: { readonly login: string } | null;
  readonly created_at: string;
};
type Run = {
  readonly id: number;
  readonly head_sha: string;
  readonly display_title: string;
  readonly head_repository: { readonly full_name: string } | null;
  readonly head_commit: { readonly tree_id: string };
};
type Job = { readonly name: string; readonly conclusion: string | null };

export type GitHub = (path: string) => Promise<unknown>;

const WAIT_MS = 15 * 60_000;
const LOOK_AGAIN_MS = 10_000;

const treeOf = async (github: GitHub, commit: string): Promise<string> =>
  (
    (await github(`git/commits/${commit}`)) as {
      readonly tree: { readonly sha: string };
    }
  ).tree.sha;

/** What the owner last said on a commit under one name. GitHub lists the newest first. */
const saidBy = async (
  github: GitHub,
  owner: string,
  commit: string,
  context: string,
): Promise<Status | undefined> =>
  (
    (await github(
      `commits/${commit}/statuses?per_page=100`,
    )) as readonly Status[]
  ).find((one) => one.context === context && one.creator?.login === owner);

/** Whether the owner's Mac passed exactly this tree, waiting for it while it is running. */
export const passedOnMac = async (
  github: GitHub,
  sleep: (ms: number) => Promise<void>,
  at: {
    readonly owner: string;
    readonly tested: string;
    readonly head: string;
  },
): Promise<boolean> => {
  const tree = await treeOf(github, at.tested);
  for (let waited = 0; waited < WAIT_MS; waited += LOOK_AGAIN_MS) {
    const latest = await saidBy(github, at.owner, at.head, CONTEXT);
    if (latest?.description !== describes(tree)) return false;
    if (latest.state !== "pending") return latest.state === "success";
    await sleep(LOOK_AGAIN_MS);
  }
  return false;
};

type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

const UPGRADES_WAIT_MS = 5 * 60_000;
/** A Mac that has said it is running for longer than this has gone away. */
const UPGRADES_LAST_MS = 60 * 60_000;

/** Whether the owner's Mac ran the upgrades of exactly this tree before it landed. */
export const upgradedOnMac = async (
  github: GitHub,
  clock: Clock,
  at: {
    readonly repository: string;
    readonly owner: string;
    readonly commit: string;
    readonly from: string;
  },
): Promise<boolean> => {
  const pulls = (await github(`commits/${at.commit}/pulls`)) as readonly {
    readonly head: {
      readonly sha: string;
      readonly repo: { readonly full_name: string } | null;
    };
  }[];
  const head = pulls.find((one) => one.head.repo?.full_name === at.repository)
    ?.head.sha;
  if (head === undefined) return false;
  const wanted = describesUpgrades(await treeOf(github, at.commit), at.from);
  const end = clock.now() + UPGRADES_WAIT_MS;
  for (;;) {
    const latest = await saidBy(github, at.owner, head, UPGRADES);
    if (latest?.description !== wanted) return false;
    if (latest.state !== "pending") return latest.state === "success";
    const isGone =
      clock.now() - Date.parse(latest.created_at) > UPGRADES_LAST_MS;
    if (isGone || clock.now() >= end) return false;
    await clock.sleep(LOOK_AGAIN_MS);
  }
};

/**
 * Whether a pull request's run already tested this tree on this base. Its macOS jobs
 * passed, or were skipped because the owner's Mac passed the same tree.
 */
export const testedInPull = async (
  github: GitHub,
  at: {
    readonly repository: string;
    readonly owner: string;
    readonly tree: string;
    readonly base: string;
  },
): Promise<boolean> => {
  const { workflow_runs: runs } = (await github(
    "actions/workflows/ci.yml/runs?event=pull_request&status=success&per_page=100",
  )) as { readonly workflow_runs: readonly Run[] };
  const run = runs.find(
    (one) =>
      one.head_repository?.full_name === at.repository &&
      one.head_commit.tree_id === at.tree &&
      one.display_title.endsWith(` into main at ${at.base}`),
  );
  if (run === undefined) return false;
  const { jobs } = (await github(
    `actions/runs/${run.id}/jobs?per_page=100`,
  )) as { readonly jobs: readonly Job[] };
  const isMac = (job: Job) => job.name.endsWith("on macOS arm64");
  const unproven = jobs.filter((job) => job.conclusion !== "success");
  if (!jobs.some(isMac)) return false;
  if (unproven.length === 0) return true;
  if (!unproven.every((job) => isMac(job) && job.conclusion === "skipped"))
    return false;
  const latest = await saidBy(github, at.owner, run.head_sha, CONTEXT);
  return (
    latest?.state === "success" && latest.description === describes(at.tree)
  );
};

type Landed = {
  readonly event: string;
  readonly head_branch: string;
  readonly head_sha: string;
  readonly status: string;
  readonly conclusion: string | null;
};

const APPEARS_MS = 60_000;

/**
 * Whether main's own check of this commit passed, which reused its pull request's
 * run or ran CI itself. Waits for one that is running, since a landing starts it
 * together with the cut.
 */
export const provenOnMain = async (
  github: GitHub,
  sleep: (ms: number) => Promise<void>,
  commit: string,
): Promise<boolean> => {
  for (let waited = 0; ; waited += LOOK_AGAIN_MS) {
    const { workflow_runs: runs } = (await github(
      `actions/workflows/main.yml/runs?head_sha=${commit}&per_page=100`,
    )) as { readonly workflow_runs: readonly Landed[] };
    const ours = runs.filter(
      (run) =>
        run.event === "push" &&
        run.head_branch === "main" &&
        run.head_sha === commit,
    );
    if (ours.some((run) => run.conclusion === "success")) return true;
    const isRunning = ours.some((run) => run.status !== "completed");
    if (ours.length > 0 && !isRunning) return false;
    if (waited >= (isRunning ? WAIT_MS : APPEARS_MS)) return false;
    await sleep(LOOK_AGAIN_MS);
  }
};

if (import.meta.main) {
  const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === "")
      throw new Error(`${name} is not set`);
    return value;
  };
  const repository = env("GITHUB_REPOSITORY");
  const github = repositoryReader(repository);
  const answer = async (): Promise<boolean> => {
    if (process.argv[2] === "main")
      return testedInPull(github, {
        repository,
        owner: env("GITHUB_REPOSITORY_OWNER"),
        tree: env("TREE"),
        base: env("BASE"),
      });
    if (process.argv[2] === "cut")
      return provenOnMain(github, Bun.sleep, env("GITHUB_SHA"));
    if (process.argv[2] === "upgrades")
      return upgradedOnMac(
        github,
        { now: Date.now, sleep: Bun.sleep },
        {
          repository,
          owner: env("GITHUB_REPOSITORY_OWNER"),
          commit: env("GITHUB_SHA"),
          from: env("CURRENT"),
        },
      );
    return passedOnMac(github, Bun.sleep, {
      owner: env("GITHUB_REPOSITORY_OWNER"),
      tested: env("GITHUB_SHA"),
      head: env("HEAD_SHA"),
    });
  };
  const verified = await answer().catch((error: unknown) => {
    console.error(`${error}; GitHub will run the checks`);
    return false;
  });
  console.log(`verified=${verified}`);
  appendFileSync(env("GITHUB_OUTPUT"), `verified=${verified}\n`);
}
